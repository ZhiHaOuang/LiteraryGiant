import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {findSummary,checkSummarySource} from '../src/summary-lookup.js'

function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES('project_id','fixture');
    CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id,title,parent_id INTEGER);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);
    INSERT INTO documents VALUES(1,'chapter','accepted',1,10,'第一章',NULL);
    INSERT INTO document_versions VALUES(10,1,'accepted','仅供合成测试的段落。');
    PRAGMA query_only=ON;`)
  return (section,name,titles,text='请更新'+name+(section==='plot'?'的情节。':'的环境设定。'))=>{
    const agent={id:'test',session:{snapshotEvents:()=>[{type:'user/message',data:{
      id:'turn',source:{kind:'user'},content:[{type:'text',text}]
    }}]}}
    const records=[titles].flat().map((title,i)=>({id:'r'+i,title,type:section==='plot'?'event':'world_rule',
      approval:'candidate',freshness:'current',related_changed:[],evidence:[{document_id:1,version_id:10}]}))
    const books={readState:(_,read)=>read(db),narrativeRecordsAt:()=>records}
    let source
    const result=findSummary(books,'book',agent,{section,name},{source:(_,s)=>{source=s;return 'source'}})
    function registerHeading(){
      const proof={document_id:1,version_id:10,sha256:createHash('sha256').update('仅供合成测试的段落。').digest('hex')}
      db.exec(`PRAGMA query_only=OFF;
        CREATE TABLE lg_outline_heads(id,module,revision);
        CREATE TABLE lg_outline_revisions(id,module,revision,section,item);
        INSERT INTO lg_outline_heads VALUES('r0','core@1.summary',1);`)
      db.prepare("INSERT INTO lg_outline_revisions VALUES('r0','core@1.summary',1,?,?)")
        .run(section,JSON.stringify({title:result.title,evidence:[proof]}))
      db.exec('PRAGMA query_only=ON')
    }
    return {result,source,records,registerHeading,check:commit=>checkSummarySource(books,'book',agent,source,commit)}
  }
}

const permission='请核实进入内城所需的通行证规则，登记到环境档案。'
const meeting='请整理沈枝在北岸初次见到林澈的情节，把核实的内容登记到情节档案里。'

test('choosing a unique plot or setting does not override a pending author decision',t=>{
  const lookup=fixture(t)
  for(const [section,title,label] of [['plot','渡船停航','情节'],['world','过桥所需凭证','环境设定']]){
    for(const [prefix,suffix,allowed] of [
      ['档案编号 r0，','',true],['档案编号 other，','',false],['','。档案编号 other',false],
      ['先跟我确认，再','',false],['','，先出个提案',false],['','。这句是台词',false],
      ['','。发给我审核',false],['','，附上来源',true],['','，完成后给我看结果',true]
    ]){
      const text=prefix+'更新'+title+'的'+label+suffix+'。'
      const {result,check}=lookup(section,title,title,text)
      assert.equal(result.can_commit,allowed,text)
      check(false)
      if(allowed)check(true)
      else assert.throws(()=>check(true),/未明确/,text)
    }
  }
})

test('a verified reading cutoff can precede one topic, but cannot silently drop title qualifiers',t=>{
  const lookup=fixture(t)
  for(const [section,name,label] of [['plot','渡船停航','情节'],['world','只有守卫可以过桥','环境设定']]){
    const topic=name+'的'+label
    for(const text of ['请更新截至第1章'+topic+'。','请更新截止到第一章的'+topic+'。',
      '截至第１章请帮我更新'+topic+'。','请把前 1 章的'+topic+'更新到档案。',
      '请梳理截至第1章的'+topic+'，核实后更新到档案。','请梳理'+topic+'，截至第1章，核实后更新到档案。']){
      const {result,source,check}=lookup(section,name,name,text)
      assert.equal(result.can_commit,true,text)
      assert.equal(result.title,name)
      assert.equal(source.through_chapter,1)
      check(true)
    }
    for(const text of ['请梳理'+topic+'，对照另一艘船，截至第1章，更新到档案。',
      '请更新截至第1章新增的'+topic+'。','请更新截至第1章的'+topic+'，等作者审核。',
      '请梳理'+topic+'，截至第1章，更新到人物档案。']){
      const {result,check}=lookup(section,name,name,text)
      assert.equal(result.can_commit,false,text)
      assert.throws(()=>check(true),text)
    }
    const {result}=lookup(section,name,[name,'前一章'+name],'请更新前一章'+topic+'。')
    assert.notEqual(result.can_commit,true)
  }
})

test('a verified filing refers to one named event or rule, never an intervening subject',t=>{
  const lookup=fixture(t)
  for(const [section,title,label] of [['plot','渡船停航','情节'],['world','过桥所需凭证','环境']]){
    for(const [bridge,allowed] of [
      ['核实后',true],['核对原文后',true],['核实并',true],['先查证再',true],
      ['核对船夫的说法后',false],['核实时间后',false],['等我批准后',false],['经作者审核通过后',false],
      ['核实后不要',false],['核实后顺便',false],['确认后',false]
    ]){
      const text='请梳理'+title+'的'+label+'，'+bridge+'登记到'+label+'档案。'
      const {result,check}=lookup(section,title,title,text)
      assert.equal(result.can_commit,allowed,text)
      check(false)
      if(allowed)check(true)
      else assert.throws(()=>check(true),text)
    }
  }
})

test('discontinuous name matches remain readable but cannot authorize a different assertion',t=>{
  const lookup=fixture(t)
  for(const item of [
    ['plot','东港封锁','东港守军阻止西港封锁'],
    ['world','东港禁航','东港以外水域禁航'],
    ['world','东港禁航','东港解除禁航'],
    ['world','通行证','进入内城须由无权者签发通行证',permission],
    ['world','通行证','进入内城免于出示通行证',permission],
    ['plot','沈枝在北岸','沈枝在北岸桥头见到假药师林澈',meeting],
    ['plot','东港封锁','东港并未封锁'],
    ['plot','林澈摔伤','林澈见到木匠摔伤'],
    ['world','涨潮熄灭','涨潮时禁止熄灭'],
    ['world','通行证','进入内城不需要任何通行证',permission],
    ['plot','沈枝在北岸','沈枝在北岸未曾见到林澈',meeting],
    ['plot','沈枝在北岸','沈枝在北岸见到假扮林澈',meeting]
  ]){
    const {result,check}=lookup(...item)
    assert.equal(result.title,item[2])
    assert.equal(result.can_commit,false,item[2])
    check(false)
    assert.throws(()=>check(true),/未明确/)
  }
})

test('an exact heading or a single supported shorthand retains the author heading',t=>{
  const lookup=fixture(t)
  for(const [section,name,title,expected,text] of [
    ['world','东港禁航','东港禁航','东港禁航'],
    ['plot','东港封锁','东港的封锁','东港的封锁'],
    ['world','涨潮熄灭','涨潮时灯塔熄灭','涨潮熄灭'],
    ['world','通行证','进入内城须由城主或守卫签发通行证','进入内城所需的通行证',permission],
    ['plot','沈枝在北岸','沈枝在北岸最上层见到药师林澈','沈枝在北岸初次见到林澈',meeting],
    ['world','通行证','进入内城须有领主签发的通行证','进入内城所需的通行证',permission],
    ['plot','沈枝在北岸','沈枝在北岸码头见到船工林澈','沈枝在北岸初次见到林澈',meeting]
  ]){
    const {result,check}=lookup(section,name,title,text)
    assert.equal(result.title,expected)
    assert.equal(result.can_commit,true,title)
    check(true)
  }
})

test('a competing description cannot be resolved by its search rank',t=>{
  const {result,source}=fixture(t)('world','东港禁航',['东港禁航','东港以外水域禁航'])
  assert.equal(result.status,'ambiguous')
  assert.equal(source,undefined)
})

test('the same short heading cannot hide a different source title, but remains valid after its own registration',t=>{
  const {check,records,registerHeading}=fixture(t)('world','涨潮熄灭','涨潮时灯塔熄灭')
  check(true)
  records[0].title='涨潮时桥灯熄灭'
  assert.throws(()=>check(true),/重新定位/)
  records[0].title='涨潮时灯塔熄灭'
  registerHeading()
  check(true)
  records[0].title='涨潮时桥灯熄灭'
  assert.throws(()=>check(true),/重新定位/)
})

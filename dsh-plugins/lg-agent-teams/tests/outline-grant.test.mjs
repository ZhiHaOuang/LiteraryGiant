import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {importStoryData} from '../../lg-books/src/story-data/store.js'
import {digest,contractHash} from '../../lg-books/src/story-data/validate.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {assertNamedProposal,checkNamedWrite} from '../src/belief-scope.js'
import {checkManualGrant} from '../src/outline-grant.js'
import {checkHolderEvidence} from '../src/outline-passages.js'
import {hash} from '../src/contracts.js'
import {grantedTitle} from '../src/summary-lookup.js'
import {runOutlineCase} from './outline-host.mjs'

const books={readState:(path,read)=>read({prepare:()=>({get:()=>undefined})})}
const outline=createOutline(books)
const agent=text=>({session:{snapshotEvents:()=>[{type:'user/message',data:{id:'a',source:{kind:'user'},content:[{type:'text',text}]}}]}})
const persona=(title,facet)=>({id:title,section:'people',module:'core@2.profile',title,entries:[{key:facet,facet}]})
const summary=(title,section)=>({id:title,section,module:'core@1.summary',title})
const grant=(brief,after,opts={})=>checkManualGrant(books,outline,agent(brief),
  {path:'book',brief,through_chapter:1,chapters:[{number:1}]},
  {changes:[{before:opts.before,after}],approved:opts.approved,review_items:opts.items})

test('read clauses do not contribute authorized names, fields or domains',()=>{
  const two='核对沈枝的外貌，登记林澈的职业到人物档案。'
  grant(two,persona('林澈','identity'))
  for(const who of ['林澈','沈枝'])assert.throws(()=>grant(two,persona(who,'appearance')),/未|没有/)
  assert.throws(()=>grant(two,persona('沈枝','identity')))
  const ports='核对东港封锁情节，更新西港开船情节。'
  grant(ports,summary('西港开船','plot'))
  assert.throws(()=>grant(ports,summary('东港封锁','plot')))
  assert.throws(()=>grant('只登记沈枝的职业到人物档案。',summary('沈枝','people')))
  assert.throws(()=>grant('请登记沈枝的职业和林澈的外貌。',persona('沈枝','appearance')))
  assert.throws(()=>grant('请更新东港封锁的情节。',summary('封锁','plot')))
  const separate='核对沈枝的外貌后只登记林澈的职业到人物档案。'
  grant(separate,persona('林澈','identity'))
  assert.throws(()=>grant(separate,persona('沈枝','appearance')))
  assert.throws(()=>grant('请把沈枝的外貌登记到情节档案。',persona('沈枝','appearance')))
  assert.throws(()=>grant('在正文里更新沈枝的外貌和性格。',persona('沈枝','appearance')))
  assert.throws(()=>grant('在正文里更新封港情节。',summary('封港','plot')))
})

test('naming one skill or relationship never grants the rest of its facet',()=>{
  const skill=name=>({...persona('沈枝','skill'),module:'core@2.ability',
    entries:[{key:'one',facet:'skill',structured:{name}}],operations:[{op:'update',key:'one'}]})
  const text='只登记沈枝的开锁技能到人物档案。'
  grant(text,skill('开锁'))
  assert.throws(()=>grant(text,skill('潜水')))
  assert.throws(()=>grant(text,skill('开锁'),{before:skill('潜水')}))
  assert.throws(()=>grant(text,{...skill('潜水'),entries:[],operations:[{op:'retire',key:'one'}]},{before:skill('潜水')}))
  const bond=target=>({...persona('沈枝','bond'),module:'core@2.relation',
    entries:[{key:'one',facet:'bond',structured:{target,kind:'师徒'}}]})
  grant('登记沈枝与林澈的关系。',bond('林澈'))
  assert.throws(()=>grant('登记沈枝与林澈的关系。',bond('陆南')))
  assert.throws(()=>grant('登记沈枝与林澈的债务关系。',bond('林澈')))
})

function relationshipBook(duplicate=false,extra='',{passage,sharedAlias=false}={}){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-relation-'))),path=join(root,'book')
  const {db}=createBook(path)
  const people=[['writer','曲明','船夫'],['mentor','沈枝','女医'],['other',duplicate?'沈枝':'陆南','木匠']]
  if(sharedAlias)people[2]=['other','陆南','沈枝']
  if(passage)people.push(['witness','陆南','账房'])
  const text=people.map(([,name,alias])=>name+'（'+alias+'）到了渡口。').join('\n')+'\n曲明拜沈枝（女医）为师。'+extra
  db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(text)
  db.close()
  const page={document_id:1,version_id:1,sha256:digest(text)}
  const records=people.map(([id,name,alias],i)=>({expected_revision:null,record:{
    schema_version:'1.0.0',id,type:'entity',title:name,summary:alias,basis:'text',
    scope:{kind:'book',description:'渡口',targets:[]},story_time:{kind:'unknown',label:'未知',after_event:null,before_event:null},
    evidence:[{...page,paragraph:i+1,quote:name+'（'+alias+'）'}],author_note:'',links:[],
    payload:{entity_kind:'character',name,aliases:[alias],description:alias}
  }}))
  if(passage)records.push({expected_revision:null,record:{...records[0].record,id:'teacher',type:'relation',
    title:'拜师',summary:'师徒',evidence:[{...page,paragraph:text.split('\n').length,quote:passage}],
    payload:{subject:'writer',object:'mentor',relation:'师徒',description:'曲明拜沈枝为师。',trigger_event:null}}})
  importStoryData(path,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',
    operation:'test:manual',run:{id:'test:manual',producer:'author',method:'合成回归'},records,
    coverage:[{...page,status:'complete',note:'测试'}]})
  return {path,state:join(root,'team')}
}
const bondCase=(duplicate,target_id,target='沈枝')=>({...relationshipBook(duplicate),ids:[{id:'writer',module:'core@2.relation'}],
 brief:'请登记曲明与'+target+'的关系。',outline_target:{id:'writer',module:'core@2.relation',title:'曲明'},
 propose(){return {beat:'拜师',changes:[{operations:[{key:'mentor',op:'create',facet:'bond',structured:{target,kind:'师徒'},...target_id&&{target_id},sources:[1]}],
  evidence:[{chapter:1,paragraph:4,quote:'曲明拜沈枝（女医）为师。'}]}]}},
 review(){return {items:[{ref:'r1',decision:'approved',reason:'拜师的原文。'}]}}
})

function aliasCase(brief,aliases=['船夫'],primary='曲明',paragraph=1,fixture=relationshipBook(false,'\n曲明被称作曲先生。')){
 const quote=paragraph===1?'曲明（船夫）到了渡口。':'陆南（木匠）到了渡口。'
 return {...fixture,ids:[{id:'writer',module:'core@2.profile'}],brief,
    outline_target:{id:'writer',module:'core@2.profile',title:'曲明'},
    propose(){return {beat:'称谓',changes:[{operations:[{key:'name',op:'create',facet:'names',structured:{primary,aliases},sources:[1]}],
      evidence:[{chapter:1,paragraph,quote}]}]}},
    review(){return {items:[{ref:'r1',decision:'approved',reason:'合成书独立审查输入。'}]}}
 }
}

test('a quoted call name is a value, not permission for a different alias, primary name or profile',async()=>{
  const direct='请登记曲明的称谓“船夫”。'
  for(const [brief,write,aliases,primary,paragraph] of [
    [direct,true],
    ['请在曲明的简介中登记“船夫”这个称呼。',true],
    ['给曲明的人物简介添加别名「船夫」。',true],
    ['请登记曲明的称谓，别名船夫。',true],
    ['请登记曲明的称谓：船夫。',true],
    ['请登记曲明的别名船夫到人物档案。',true],
    ['请登记曲明的主称谓。',false],
    ...['称谓：船夫','称谓为船夫','称谓（船夫）','别名船夫到人物档案'].map(s=>['请登记曲明的'+s+'。',false,['木匠'],'曲明',3]),
    [direct,false,['木匠']],
    [direct,false,['船夫'],'陆南'],
    [direct,false,['船夫','船长']],
    [direct,false,['船夫'],'曲明',3],
    ['请登记曲明的称谓，不要改正文。',false,['木匠'],'曲明',3],
    ['请登记曲明的称谓。',false,['木匠']],
    ['请登记曲明的称谓。',true],
    ['请在陆南的简介中登记“船夫”这个称呼。',false],
    ['请先预览，别登记曲明的称谓“船夫”。',false],
    ['请登记曲明的称谓“船夫”，等我确认后再提交。',false],
    ['“请登记曲明的称谓”只是对白。',false],
    ['请登记曲明的称谓“船夫”和“船长”。',false],
    ['请登记曲明的称谓“船夫”。请先给我看。',false],
  ]){
    const result=await runOutlineCase({...aliasCase(brief,aliases,primary,paragraph),commit:write})
    assert.equal(result.main.total,Number(write),brief)
    if(write)assert.deepEqual(result.main.items[0].entries[0].structured,{primary:'曲明',aliases:['船夫']})
  }
})

test('one new call name extends the reviewed list instead of replacing earlier names or their evidence',async()=>{
  const first=aliasCase('给曲明的简介添加别名「船夫」。')
  await runOutlineCase(first)
  for(const [op,accepted] of [['update',false],['extend',true]]){
    const second={...first,state:first.state+'-'+op,commit:accepted,brief:'请在曲明的简介中登记“曲先生”这个称呼。',
      scan(){return {previous:[{ref:'p1',action:'keep',reason:'船夫是先前的称呼，仍然保留。'}],findings:[]}},
      propose(){return {beat:'新称呼',changes:[{operations:[{op,key:'name',structured:{aliases:['曲先生']},sources:[1]}],
        evidence:[{chapter:1,paragraph:5,quote:'曲明被称作曲先生。'}]}]}}}
    const result=await runOutlineCase(second)
    const row=result.main.items[0]
    assert.equal(row.revision,accepted?2:1)
    assert.deepEqual(row.entries[0].structured,{primary:'曲明',aliases:accepted?['船夫','曲先生']:['船夫']})
    if(accepted)assert.deepEqual(result.diff.changes[0].after.entryMeta[0].fields.aliases,[1,2])
  }
})

function teacherCase(id,alias,quote,write,sharedAlias){
 const module='core@2.relation',title='沈枝'
 const name=alias?title+'（'+alias+'）':title
 return {...relationshipBook(true,'',{sharedAlias}),ids:[{id,module}],commit:write,
  brief:'请登记'+name+'与曲明的关系。',outline_target:{id,module,title},
  propose(){return {beat:'入门',changes:[{operations:[{op:'create',key:'pupil',facet:'bond',
   structured:{target:'曲明',kind:'师徒'},target_id:'writer',sources:[1]}],evidence:[{chapter:1,paragraph:4,quote}]}]}},
  review(){return {items:[{ref:'r1',decision:'approved',reason:'入门的原引。'}]}}
 }
}

test('a qualified relationship holder and the cited teacher must agree in the selected chapters',async()=>{
 const line='曲明拜沈枝（女医）为师。'
 for(const [id,alias,quote,write,sharedAlias] of [
   ['mentor','女医',line,true],
   ['mentor','女医',line,false,true],
   ['other','女医',line,false],
   ['other','木匠',line,false],
   ['mentor','木匠',line,false],
   ['mentor','女医','曲明拜沈枝',false],
   ['mentor','女医','为师。',false],
   ['mentor','船夫',line,false],
   ['mentor',null,line,false]
 ]){
   const result=await runOutlineCase(teacherCase(id,alias,quote,write,sharedAlias))
   assert.equal(result.main.total,Number(write))
   if(write)assert.equal(result.main.items[0].id,'mentor')
 }
})

test('a qualified relationship needs the same two people in the extracted passage even without a target ID',async()=>{
 const line='曲明拜沈枝为师，陆南在旁。'
 for(const [target,write] of [['曲明',true],['船夫',true],['陆南',false],['路人',false]]){
   const module='core@2.relation',id='mentor'
   const result=await runOutlineCase({...relationshipBook(true,'\n'+line,{passage:line}),
     brief:'请登记沈枝（女医）与'+target+'的关系。',ids:[{id,module}],commit:write,
     outline_target:{id,module,title:'沈枝'},
     propose(){return {beat:'入门',changes:[{operations:[{op:'create',key:'pupil',facet:'bond',
       structured:{target,kind:'师徒'},sources:[1]}],evidence:[{chapter:1,paragraph:6,quote:line}]}]}},
     review(){return {items:[{ref:'r1',decision:'approved',reason:'同一段。'}]}}
   })
   assert.equal(result.main.total,Number(write),target)
 }
})

test('a named bond requires agreement of the author’s visible name and the actual endpoint after review',async()=>{
  for(const [same,target_id,name,accepted] of [
    [false,'mentor','沈枝',true],
    [false,'other','沈枝',false],
    [true,undefined,'沈枝',false],
    [true,'other','沈枝',false],
    [true,'mentor','女医',true],
    [true,'other','女医',false],
    [false,undefined,'沈枝',true],
  ]){
    const result=await runOutlineCase({...bondCase(same,target_id,name),commit:accepted})
    assert.equal(result.main.total,Number(accepted))
    if(accepted){
      const entry=result.main.items[0].entries[0]
      assert.equal(entry.structured.target,name)
      assert.equal(entry.target_id,target_id)
    }else{
      assert.equal(result.diff.status,'approved')
      assert.ok(result.errors.some(e=>e.name==='lg_team_outline_commit'&&e.content.some(p=>p.type==='text'&&/关系对象/.test(p.text))))
    }
  }
})

test('a pending legacy diff cannot add or remove links in the final commit check',()=>{
  const text='截至第1章，请更新渡口停航情节。'
  const item=summary('渡口停航','plot')
  const linked={...item,links:['unknown']}
  assert.throws(()=>grant(text,linked,{before:item}),/关联/)
  assert.throws(()=>grant(text,item,{before:linked}),/关联/)
  grant(text,linked,{before:linked})
})

test('approved operations are scoped individually, including retire and non-item replacement',()=>{
  const brief='据原文登记林澈的主称谓。'
  const before=persona('林澈','appearance'),name=persona('林澈','names')
  assert.throws(()=>grant(brief,name,{before}))
  const after={...name,operations:[{op:'create',key:'names'},{op:'retire',key:'appearance'}]}
  const items=after.operations.map(({key},i)=>({id:name.id,module:name.module,key,ref:'r'+i}))
  assert.throws(()=>grant(brief,after,{before,items,approved:['r0','r1']}))
  grant(brief,after,{before,items,approved:['r0']})
  for(const s of ['据原文登记主称谓。','在场状态按事项更新。','只登记当前处境。','审查并更新林澈的两个模块。']){
    assert.throws(()=>grant(s,name),s)
  }
})

test('similarity may rank a topic, never replace an explicit modifier, action or section',()=>{
  const can=(text,name,section,title,others=[])=>{
    const item={id:'one',title},matches=[item,...others.map(title=>({id:'other',title}))]
    return Boolean(grantedTitle(section,text,name,item,matches))
  }
  const title='东港冬季潮汐禁令'
  assert.equal(can('请更新东港夏季潮汐禁令的环境设定。','潮汐禁令','world',title),false)
  assert.equal(can('请核对东港封锁情节并更新西港开船的情节。','东港封锁','plot','东港封锁'),false)
  assert.equal(can('核对渡口环境后更新封港情节。','渡口','world','渡口'),false)
  assert.equal(can('请更新东港潮汐禁令的环境设定。','东港潮汐禁令','world',title,['东港夏季潮汐禁令']),false)
  assert.equal(can('请更新东港冬季潮汐禁令的环境设定。','潮汐禁令','world',title),true)
  assert.equal(can('请核实进入内城所需的通行证规则，登记到环境档案。','通行证','world','进入内城须有领主签发的通行证'),true)
  assert.equal(can('请整理沈枝在北岸初次见到林澈的情节，把核实的内容登记到情节档案里。','沈枝在北岸','plot','沈枝在北岸码头见到船工林澈'),true)
  assert.equal(can('请整理沈枝在北岸初次见到林澈的情节，把核实的内容登记到情节档案里。','沈枝在北岸','plot','沈枝在北岸再次见到林澈'),false)
  const candidate={id:'a',title:'进入内城须有领主签发的通行证'}
  const heading=directory=>grantedTitle('world','请核实进入内城所需的通行证规则，登记到环境档案。','通行证',candidate,directory)
  assert.equal(heading([candidate]),'进入内城所需的通行证')
  assert.equal(heading([{...candidate,registered:true}]),candidate.title)
  assert.equal(heading([candidate,{id:'b',title:'北门',aliases:['进入内城所需的通行证']}]),undefined)
  const winter={id:'b',title:'东港冬季潮汐禁令',aliases:['东港夏季潮汐禁令'],registered:true}
  assert.equal(grantedTitle('world','请更新东港夏季潮汐禁令的环境设定。','潮汐禁令',winter,[winter]),undefined)
  for(const [text,wrong] of [['核对封港情节，更新封港环境。','plot'],['核对封港环境，更新封港事件。','world']]){
    assert.equal(can(text,'封港',wrong,'封港'),false)
    assert.equal(can(text,'封港',wrong==='plot'?'world':'plot','封港'),true)
  }
})

test('even an approved joint proposal stays a preview without a named target in the native loop',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-scope-'))),path=join(root,'book')
  createBook(path).db.close()
  const run=await runOutlineCase({path,state:join(root,'team'),ids:['lin','lamp'],brief:'关灯后更新人物和情节。',commit:false,
    propose(){
      const source={basis:'text',evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'}],links:[]}
      return {beat:'关灯',changes:[{...source,id:'lin',title:'林澈',section:'people',text:'他关上了灯。'},
        {...source,id:'lamp',title:'熄灯',section:'plot',text:'码头的灯熄灭。'}]}
    },review(){return {decision:'approved',reason:'确认段落依据。',
      plot_scope:{stage:'已发生',scope:'切题',focus:'熄灯',at:'c1p1',quote:'林澈关上灯'}}}})
  assert.equal(run.diff.status,'approved')
  assert.equal(run.main.total,0)
  assert.ok(run.errors.some(e=>e.name==='lg_team_outline_commit'))
})

test('a manual chapter tells each reader which namesake to check and permits a corrected citation once',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-names-'))),path=join(root,'book')
  const {db}=createBook(path)
  const text='沈枝（女医）亲眼看见林澈回来了。\n沈枝（木匠）坚信林澈已死。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(text)
  db.close()
  const page={document_id:1,version_id:1,sha256:digest(text)}
  const records=['女医','木匠'].map((alias,i)=>({expected_revision:null,record:{
    schema_version:'1.0.0',id:'person:p'+i,type:'entity',title:'沈枝',summary:alias,basis:'text',
    scope:{kind:'book',description:'合成样例',targets:[]},story_time:{kind:'unknown',label:'未知',after_event:null,before_event:null},
    evidence:[{...page,paragraph:i+1,quote:'沈枝（'+alias+'）'}],author_note:'',links:[],
    payload:{entity_kind:'character',name:'沈枝',aliases:[alias],description:alias}
  }}))
  importStoryData(path,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',
    operation:'test:manual',run:{id:'test:manual',producer:'author',method:'合成回归'},records,
    coverage:[{...page,status:'complete',note:'测试'}]})
  let attempts=0
  const run=await runOutlineCase({path,state:join(root,'team'),brief:'请更新沈枝（女医）对林澈的认知。',replay:true,
    outline_target:{id:'person:p0',module:'core@2.state',title:'沈枝',subject:'林澈'},sync(step,data){
      assert.equal(data.holder_alias,'女医')
      assert.deepEqual(data.namesake_paragraphs,['c1p2'])
      if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'林澈生死',stance:'相信'}}}
      if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'有依据'}},coverage:{f1:{match:'r1',reason:'相同命题'}}}
      if(step==='lg-team-belief-discover'&&!attempts++)return {previous:[],premise:{claim:'林澈已死',method:'推断',cite:'c1p2'}}
      return {previous:[],premise:{claim:'林澈回来了',method:'亲见',cite:'c1p1'}}
    }})
  assert.equal(attempts,2)
  assert.deepEqual(run.errors.map(e=>e.name),['lg_outline_scan'])
  assert.equal(run.diff.status,'committed')
  assert.deepEqual(run.diff.changes[0].after.evidence.map(e=>e.paragraph),[1])
  assert.deepEqual(run.receipts.map(r=>r.revision),[1,1])
  assert.equal(run.main.total,1)
})

test('final namesake check resolves only newly approved sources, including scene offsets',()=>{
  const own='沈枝（女医）亲眼看见林澈回来了。',other='沈枝（木匠）坚信林澈已死。'
  const source={chapters:[{number:2,scenes:[
    {document_id:1,version_id:4,count:2,offset:0},{document_id:2,version_id:7,count:3,offset:2}]}]}
  const conflicts=[{chapter:2,paragraph:3,allow:[hash(own)]},{chapter:2,paragraph:4,allow:[]}]
  const quote=(paragraph,quote)=>({document_id:2,version_id:7,paragraph,quote})
  const id='person:p0',module='core@2.state'
  const after={id,module,evidence:[
    {...quote(1,other),version_id:6},quote(2,other),quote(1,own),quote(3,'林澈在渡口。')]}
  const review_items=[{id,module,ref:'r1',sources:[2]},{id,module,ref:'r2',sources:[3,4]}]
  const check=(approved=['r2'])=>checkHolderEvidence(source,{approved,review_items,changes:[{after}]},conflicts)
  assert.doesNotThrow(()=>check())
  assert.throws(()=>check(['r2','r1']),/同名/)
  assert.throws(()=>check(['r3']),/无法核对/)
  for(const row of [quote(1,other),quote(1,own+other),quote(1,'林澈回来了。'),quote(2,own),
    quote(4,own),after.evidence[0],undefined]){
    after.evidence[2]=row
    assert.throws(()=>check(),/同名/)
  }
})

test('a named update checks the reviewed operation and resolves sibling evidence through each revision',()=>{
  const holder={id:'h',module:'core@2.state',title:'沈枝',subject:'林澈'}
  const selected={key:'life',topic:'生死'}
  const binding={belief_item:selected,allowed:true,selection_id:'origin'}
  const source={author_request:binding,outline_target:holder}
  const observed={key:'life',facet:'knowledge',structured:{topic:'生死',target:'林澈',conclusion:'林澈仍健在'},sources:[1]}
  const other={key:'job',facet:'knowledge',structured:{topic:'职业',target:'林澈',conclusion:'林澈当过水手'},sources:[1]}
  const quote={version_id:5,paragraph:1,quote:'林澈是水手。'}
  const before={id:'h',module:holder.module,title:'沈枝',section:'people',entries:[observed,other],
    evidence:[quote],entryMeta:[{key:'job',revision:1,fields:{topic:[1]}}]}
  const after={...before,operations:[{op:'update',key:'life'}],entries:[observed,{...other,sources:[2]}],
    evidence:[{version_id:8,paragraph:2,quote:'林澈还活着。'},quote],
    entryMeta:[{key:'job',revision:1,fields:{topic:[2]}}]}
  const diff={approved:['r1'],review_items:[{op:'update',key:'life',ref:'r1'}],changes:[{before,after}]}
  const check=d=>checkNamedWrite(source,d)
  assert.doesNotThrow(()=>check(diff))
  assert.throws(()=>checkNamedWrite(source,diff,{...after,entries:[observed]}))
  for(const mutate of [
    d=>d.approved.push('r2'),d=>d.review_items[0].key='job',
    d=>d.changes[0].after.operations[0].op='retire',
    d=>d.changes[0].after.operations.push({op:'update',key:'job'}),
    d=>d.changes[0].after.entries[0]={...observed,target_id:'another'},
    d=>d.changes[0].after.entries[0]={...observed,structured:{...observed.structured,topic:'身份'}},
    d=>d.changes[0].after.entries[0]={...observed,structured:{...observed.structured,conclusion:other.structured.conclusion}},
    d=>d.changes[0].after.entries[1].sources=[1],
    d=>d.changes[0].after.entryMeta[0].fields.topic=[1],
    d=>d.changes[0].after.evidence[1]={...quote,version_id:6}
  ]){
    const d=structuredClone(diff)
    mutate(d)
    assert.throws(()=>check(d))
  }
  for(const op of ['create','retire','support']){
    assert.throws(()=>assertNamedProposal(source,before,[{...selected,op}]))
  }
})

test('a destination is not a second person when selecting two profile fields',()=>{
  const profile={...persona('林澈','age'),entries:[{key:'age',facet:'age'},{key:'appearance',facet:'appearance'}]}
  grant('请登记林澈的年龄和外貌到人物档案。',profile)
  assert.throws(()=>grant('请登记林澈的年龄和沈枝的外貌到人物档案。',profile))
})

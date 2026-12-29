import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {digest} from '../../lg-storydata/src/contracts.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {locateSummaries,summaryDirectory} from '../src/summary-locator.js'
import {grantedTitle} from '../src/summary-lookup.js'

const ref=id=>({document_id:id,version_id:id+40})
const row=(id,type,title,extra={})=>({id,type,title,summary:'禁止传给成员',display:{title:'不得匹配展示摘要'},
  payload:{},approval:'candidate',freshness:'current',related_changed:[],evidence:[ref(10)],...extra})
function fixture(t,records){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE project_meta(key TEXT PRIMARY KEY,value TEXT)')
  db.exec("INSERT INTO project_meta VALUES ('project_id','book')")
  db.exec('CREATE TABLE documents(id INTEGER PRIMARY KEY,kind TEXT,state TEXT,active_version_id INTEGER,sequence INTEGER,parent_id INTEGER)')
  db.exec('CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT)')
  for(const [i,state] of ['draft','candidate','accepted','final','archived','rejected'].entries()){
    db.prepare("INSERT INTO documents VALUES(?,'chapter',?,?,?,NULL)").run(10+i,state,50+i,i)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft','禁止发送原文')").run(50+i,10+i)
  }
  const calls=[]
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db),
    narrativeRecordsAt(path,cutoff){calls.push({path,cutoff});return records}}
  const query=(name,section='plot',through_chapter)=>locateSummaries(books,'book',{name,section,through_chapter})
  return {query,calls,db,books}
}

test('display pagination cannot hide a competing grant or leak directory entries',t=>{
  const name='进入内城所需的通行证'
  const records=[row('a','world_rule',name),...Array.from({length:12},(_,i)=>row('r'+i,'world_rule',name+'复本'+i))]
  const {query,books}=fixture(t,records)
  function grant(){
    const result=query(name,'world')
    assert.equal(result.matches.length,8)
    assert.equal('directory' in result,false)
    const {directory}=summaryDirectory(books,'book',{name,section:'world'})
    assert.equal(directory.length,records.length)
    return grantedTitle('world','请核实进入内城所需的通行证规则，登记到环境档案。',name,result.matches[0],directory)
  }
  assert.equal(grant(),name)
  records.push(row('hidden','world_rule','进入内城必须出示城主签发的通行证'))
  assert.equal(query(name,'world').matches.some(m=>m.id==='hidden'),false)
  assert.equal(grant(),undefined)
})

test('a competing place alias blocks automatic registration even against an exact title',t=>{
  const place=(id,name,aliases=[])=>row(id,'entity',name,{payload:{entity_kind:'place',name,aliases}})
  const {books}=fixture(t,[place('a','归月亭'),place('b','玉仙台',['归月亭'])])
  const {directory}=summaryDirectory(books,'book',{name:'归月亭',section:'world'})
  assert.equal(grantedTitle('world','请登记归月亭的环境档案。','归月亭',directory[0],directory),undefined)
})

test('section and title filtering never return extracted prose, answers or character identities',t=>{
  const records=[row('e','event','海港停航'),row('t','thread','海港去向',{approval:'confirmed'}),
    row('a','analysis','海港判断'),row('p','plan','海港后文'),row('s','scene','海港夜景'),row('r','world_rule','海港潮汐'),
    ...['group','place','object','concept','character','person','unknown'].map(kind=>
      row(kind,'entity','海港泛称',{payload:{entity_kind:kind,name:'海港'+kind,aliases:['北渡口']}}))]
  const {query}=fixture(t,records)
  const plot=query('海港')
  assert.deepEqual(plot,{matches:[{id:'e',title:'海港停航',kind:'event',chapters:[1]},
    {id:'t',title:'海港去向',kind:'thread',chapters:[1]}],through_chapter:3,total:2})
  const ids=res=>res.matches.map(m=>m.id).sort()
  assert.deepEqual(ids(query('海港','world')),['concept','group','object','place','r','s'])
  assert.deepEqual(ids(query('北渡口','world')),['concept','group','object','place'])
  assert.equal(query('展示摘要').total,0)
  assert.equal(query('禁止传给成员').total,0)
  assert.equal(query('禁止发送原文').total,0)
})

test('all citations use visible active versions and the same chapter cutoff as Story Data',t=>{
  const records=[
    row('good','event','渡口停航',{evidence:[ref(12),ref(10),ref(12)]}),
    ...[11,13,14,15].map(id=>row('e'+id,'event','渡口后续',{evidence:[ref(10),ref(id)]})),
    ...[{approval:'withdrawn'},{approval:'rejected'},{freshness:'unavailable'},{freshness:'stale'},{related_changed:['x']},
      {evidence:[]},{evidence:[{document_id:12,version_id:50}]}].map((extra,i)=>row('bad'+i,'event','渡口候选',extra))
  ]
  const {query,calls,db}=fixture(t,records)
  assert.equal(query('渡口','plot',1).total,0)
  assert.deepEqual(query('渡口','plot',2),{matches:[{id:'good',title:'渡口停航',kind:'event',chapters:[1,2]}],
    through_chapter:2,total:1})
  assert.deepEqual(calls,[{path:'book',cutoff:1},{path:'book',cutoff:2}])
  db.exec("UPDATE document_versions SET state='candidate' WHERE id=52")
  assert.equal(query('渡口','plot',2).total,0)
})

test('only a visible and current same-ID Main title can replace the extracted label',t=>{
  const {query,books,db}=fixture(t,[row('wind','world_rule','潮汐变化'),row('other','world_rule','潮汐变化')])
  const outline=createOutline(books)
  const {token}=outline.propose('book',{schema:'lg.outline.change.v1',book_id:'book',beat:'风浪',
    changes:[{section:'world',id:'wind',title:'海风规则',module:'core@1.summary',expected_revision:0,
      text:'摘要不能泄露',basis:'text',links:[],evidence:[{...ref(12),paragraph:1,quote:'禁止发送原文',sha256:digest('禁止发送原文')}]}]},'agent')
  outline.review('book',token,{decision:'approved',reason:'核对过'},'reviewer')
  outline.commit('book',token)
  assert.equal(query('海风','world',1).total,0)
  assert.deepEqual(query('潮汐','world',1).matches.map(r=>r.title),['潮汐变化','潮汐变化'])
  assert.deepEqual(query('海风','world',2).matches,[{id:'wind',kind:'world_rule',title:'海风规则',chapters:[1,2]}])
  assert.deepEqual(query('潮汐','world',2).matches.map(r=>r.title),['潮汐变化','海风规则'])
  assert.equal(query('摘要不能泄露','world').total,0)
  db.exec("UPDATE document_versions SET content='内容已经重写' WHERE id=52")
  assert.equal(query('海风','world').total,0)
  db.exec("UPDATE document_versions SET content='禁止发送原文' WHERE id=52")
  assert.equal(query('海风','world').total,1)
  db.exec("UPDATE documents SET active_version_id=NULL WHERE id=12")
  assert.equal(query('海风','world').total,0)
  assert.deepEqual(query('潮汐','world').matches.map(r=>r.title),['潮汐变化','潮汐变化'])
})

test('short queries, unrelated topics, invalid boundaries and too many extraction records fail safely',t=>{
  const {query,books}=fixture(t,[row('last','event','渡船停航'),
    ...Array.from({length:10},(_,i)=>row('row'+i,'event','大雾时渡船停航'+i))])
  const result=query('渡船停航')
  assert.equal(result.total,11)
  assert.equal(result.matches.length,8)
  assert.equal(result.matches[0].id,'last')
  for(const q of ['雾','！','渡口靠岸','荒地'])assert.equal(query(q).total,0)
  assert.throws(()=>query('渡船','people'),/板块/)
  assert.throws(()=>query('渡船','plot',0),/截止/)
  assert.throws(()=>query('渡船','plot',4),/超出/)
  assert.throws(()=>locateSummaries(books,'book',{section:'plot',name:'渡船',path:'other'}),/板块/)
  books.narrativeRecordsAt=()=>{throw Error('故事时间查询超过 5000 条')}
  assert.throws(()=>query('渡船'),/5000/)
})

test('an exclusive rule must not authorize a weaker title with the leading restriction stripped',()=>{
  for(const name of ['只有持印者能见到城门','只能凭令牌开城门','只许守卫出入城门','只剩北面城门']){
    const exact=row('one','world_rule',name)
    const weaker=row('two','world_rule',name.slice(1))
    const request='请核实'+name+'的设定，登记到环境档案。'
    for(const term of [name,'城门']){
      assert.equal(grantedTitle('world',request,term,exact,[exact]),name)
      assert.equal(grantedTitle('world',request,term,exact,[weaker,exact]),name)
      assert.equal(grantedTitle('world',request,term,weaker,[weaker]),undefined)
      assert.equal(grantedTitle('world',request,term,weaker,[weaker,exact]),undefined)
      assert.equal(grantedTitle('world',request,term,exact,[exact,{...exact,id:'other'}]),undefined)
      assert.equal(grantedTitle('world','请核实'+name+'的设定。',term,exact,[exact]),undefined)
      assert.equal(grantedTitle('plot',request,term,exact,[exact]),undefined)
    }
    assert.equal(grantedTitle('world','请只登记'+name+'的环境档案。',name,exact,[exact]),name)
  }
})

test('the host title index retains late contenders and never retries a failed read on a wider surface',t=>{
  const name='城门禁令'
  const {query,books,calls}=fixture(t,[])
  const rows=Array.from({length:5001},(_,i)=>row('p'+i,'world_rule',i===5000?name:'岭南河道'+i))
  books.summaryIndexAt=(path,cutoff)=>{assert.equal(path,'book');assert.equal(cutoff,1);return rows}
  assert.deepEqual(query(name,'world',1).matches.map(m=>m.id),['p5000'])
  const request='请登记城门禁令的环境档案。'
  const initial=summaryDirectory(books,'book',{name,section:'world',through_chapter:1})
  assert.equal(grantedTitle('world',request,name,rows[5000],initial.directory),name)
  rows.push(row('other','entity','别名',{payload:{entity_kind:'concept',name:'内城约定',aliases:[name]}}))
  const {directory}=summaryDirectory(books,'book',{name,section:'world',through_chapter:1})
  assert.equal(directory.length,5002)
  assert.equal(grantedTitle('world',request,name,rows[5000],directory),undefined)
  books.summaryIndexAt=()=>{throw Error('索引读取失败')}
  assert.throws(()=>query(name,'world',1),/索引读取失败/)
  assert.deepEqual(calls,[])
})

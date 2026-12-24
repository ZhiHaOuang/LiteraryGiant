import test from 'node:test'
import assert from 'node:assert/strict'
import {projectNarrative,continuationImpact} from '../src/narrative-context.js'
import {prepareContinuation} from '../src/planning-context.js'
import {planningBasis,planningSource,verifySource} from '../src/context.js'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {readNarrativeRecords} from '../../lg-books/src/story-data/queries.js'
import {continuationTarget} from '../src/chapter-selection.js'

const rows=Array.from({length:100},(_,i)=>({id:i+1,version_id:100+i+1,bytes:30}))
test('latest slot requires a positive continuation request and no narrower reading boundary',()=>{
  for(const request of ['接着本书最新一章，规划后续剧情','从最后一章之后规划剧情']){
    assert.equal(continuationTarget(request,null,()=>100),100)
  }
  for(const request of ['只按章卡，接着最新一章，规划剧情','不要读正文，接着最新一章，规划剧情','“从最后一章之后规划”','接着最新一章，参考第9章']){
    assert.equal(continuationTarget(request,null,()=>assert.fail('无授权定位')),null)
  }
})
test('only explicit confirmed author plans may lack evidence, and remain intentions',()=>{
  const plan={...idea,approval:'confirmed',basis:'author',evidence:[]}
  const v=projectNarrative([plan,{...plan,id:'proposal',approval:'candidate'},{...plan,id:'ghost',type:'event'}],rows,[])
  assert.deepEqual(v.records.map(r=>[r.id,r.layer,r.chapters]),[['idea','author',[]]])
})
const recent=[{number:98,paragraphs:['阿芙用半枚铜铃抵住门。']}]
function r(id,type,n,payload,extra={}){
  return {id,type,payload,approval:'confirmed',revision:id+'-v1',freshness:'current',related_changed:[],
    evidence:[{document_id:n,version_id:100+n,paragraph:2}],...extra}
}
const person=r('af','entity',1,{entity_kind:'character',name:'阿芙'})
const early=r('house','state',1,{subject:'af',facet:'住处',value:'桥北'})
const late=r('dock','state',51,{subject:'af',facet:'住处',value:'渔港',previous_record:'house'})
const event=r('father','event',4,{actors:['af'],action:'父亲渡河',outcome:'仍活着'})
const belief=r('belief','knowledge',5,{holder:'af',proposition:'父亲已死',stance:'believes'})
const seen=r('glimpse','revelation',7,{presentation:'hint',proposition:'水上有人影。'})
const idea=r('idea','plan',8,{level:'arc',objective:'推迟相认'},{approval:'candidate'})
const clue=r('bell','thread',2,{progress:'open',thread_kind:'foreshadowing',question:'谁收着另外半枚铜铃？',setup_records:['father']},{dependencies:['father']})

test('the four perspectives coexist without upgrading beliefs, reader hints, earlier states or proposed plans',()=>{
  const a=projectNarrative([person,early,late,event,belief,seen,idea],rows,recent)
  const get=id=>a.records.find(e=>e.id===id)
  assert.equal(get('house').validity,'superseded')
  assert.equal(get('dock').validity,'last_observed')
  assert.equal(get('father').layer,'world')
  assert.equal(get('belief').layer,'character')
  assert.equal(get('belief').stance,'believes')
  assert.equal(get('glimpse').layer,'reader')
  assert.equal(get('glimpse').presentation,'hint')
  assert.equal(get('idea').layer,'author')
  assert.equal(get('idea').approval,'candidate')
  const b=projectNarrative([person,{...early,story_time:{kind:'all'}},{...late,approval:'candidate'}],rows,recent)
  assert.equal(b.records.find(e=>e.id==='house').validity,'all')
  assert.equal(b.records.find(e=>e.id==='dock').validity,'last_observed')
})
test('a distant related setup wins a crowded slot without treating planned payoff as fact or leaking future evidence',()=>{
  const other=Array.from({length:23},(_,i)=>r('o'+i,'thread',70+i,{thread_kind:'foreshadowing',question:'下一班车去哪里？',progress:'open'}))
  const v=projectNarrative([...other,person,clue,event,
    r('future','event',101,{action:'未授权后文'}),{...idea,id:'back',dependencies:['future']},
    {...seen,id:'old',freshness:'stale'},{...idea,id:'indirect',dependencies:['back']},
    {...idea,id:'changed',dependencies:['old']},{...idea,id:'wrong',evidence:[{document_id:2,version_id:1}]}],rows,recent)
  assert.equal(v.records.find(r=>r.type==='thread').id,'bell')
  assert.equal(v.coverage.threads,10)
  assert.equal(v.coverage.omitted,14)
  for(const id of ['future','back','old','indirect','changed','wrong'])assert.ok(!v.records.some(r=>r.id===id))
  const tight=projectNarrative(other,rows,recent,512)
  assert.ok(tight.coverage.omitted>0&&tight.records.length>0)
  assert.equal(tight.coverage.bytes,Buffer.byteLength(JSON.stringify(tight.records)))
  assert.ok(tight.coverage.bytes<=512)
  assert.throws(()=>projectNarrative([],rows,recent,0))
})
test('non-displayed dependencies are versioned, stale chains close, valid cycles terminate',()=>{
  const root={...person,dependencies:['father']},linked={...event,dependencies:['af']}
  const build=person=>projectNarrative([clue,linked,person],rows,recent)
  const before=build(root),after=build({...root,revision:'changed'})
  assert.deepEqual(before.records,after.records)
  const snapshot=a=>({contextReceipt:a.receipt,chapters:[]})
  assert.deepEqual(continuationImpact(snapshot(before),snapshot(after)).records.sort(),['bell','father'])
  assert.deepEqual(build({...root,freshness:'stale'}).records,[])
})
test('continuation revalidates the admitted graph and holds private receipts out of the Main prompt',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT)")
  for(const row of rows){
    db.prepare("INSERT INTO documents VALUES(?,'chapter','draft',?,?,?)").run(row.id,row.id,row.version_id,'章')
    db.prepare('INSERT INTO document_versions VALUES(?,?,?)').run(row.version_id,row.id,row.id===100?'':'渡口')
  }
  let root=person
  const book={id:'b',path:'/test'},chat={read:()=>({revision:2})}
  const books={list:()=>[book],readState:(_,fn)=>fn(db),narrativeRecordsAt:(_p,n)=>{
    assert.equal(n,100)
    return [root,{...event,dependencies:['af']},clue]
  }}
  const continuation=prepareContinuation(books,book,100,chat)
  const source=planningSource(books,book,'m',{brief:'规划100章之后',revision:2,chapters:[],steps:[],board:{},contract:{checks:[]},continuation})
  assert.ok(source.contextReceipt.length)
  assert.ok(!Object.hasOwn(planningBasis(source,{evidence:[]}),'contextReceipt'))
  assert.equal(verifySource(books,source,chat),true)
  root={...root,revision:'next'}
  assert.throws(()=>verifySource(books,source,chat),/第 2、4 章.*第 1 章前置依据/)
  root=person
  db.exec("UPDATE documents SET active_version_id=999 WHERE id=1")
  assert.throws(()=>verifySource(books,source,chat),/已变化/)
})

test('a million Han characters: bounded prose window, remote provenance and no future manuscript',t=>{
  const path=mkdtempSync(join(tmpdir(),'lg-long-context-'))
  createStoryFixture(path)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  t.after(()=>db.close())
  const prose='林澈在潮声里重新系上灯罩。'.repeat(90)
  assert.ok(prose.match(/\p{Script=Han}/gu).length*999>1_000_000)
  const insert=db.prepare("INSERT INTO documents(id,kind,slug,title,state,sequence,active_version_id,created_at,updated_at) VALUES (?,'chapter',?,?,'accepted',?,?,'now','now')")
  const version=db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (?,?,?,'accepted',?,'synthetic','now')")
  db.exec('BEGIN')
  for(let n=4;n<=1004;n++){
    const id=n+100
    insert.run(id,'chapter-'+n,'第'+n+'章',id,id)
    version.run(id,id,1,n===1004?'FUTURE_SENTINEL':n===1003?'':prose+'第'+n+'处。')
  }
  db.exec('COMMIT')
  const book={id:'test-book',path},chat={read:()=>({revision:1})}
  const books={list:()=>[book],readState:(_path,fn)=>fn(db),narrativeRecordsAt:readNarrativeRecords}
  const continuation=prepareContinuation(books,book,1003)
  const source=planningSource(books,book,'m',{brief:'规划第1003章之后',revision:1,chapters:[],
    steps:[],board:{},contract:{checks:[]},continuation})
  const member=planningBasis(source,{evidence:[]})
  assert.deepEqual(member.chapters.map(c=>c.number),[1000,1001,1002])
  assert.deepEqual(member.narrative.missing,[1003])
  assert.equal(member.narrative.anchorAvailable,false)
  assert.ok(member.records.some(r=>r.chapters.includes(1)))
  assert.doesNotMatch(JSON.stringify(member),/FUTURE_SENTINEL|contextReceipt/)
  assert.equal(verifySource(books,source,chat),true)
  version.run(2000,1,3,'改变第一章正文。')
  db.exec('UPDATE documents SET active_version_id=2000 WHERE id=1')
  assert.throws(()=>verifySource(books,source,chat),/已变化/)
})

import test from 'node:test'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {continuationTarget,requestedChapters} from '../src/chapter-selection.js'
import {checkBindings} from '../src/planning-evidence.js'
import {prepareContinuation,planningHistory} from '../src/planning-context.js'
import {planningSource,planningBasis,verifySource} from '../src/context.js'
import {validateArtifact,planningMetrics} from '../src/contracts.js'

const brief='帮我规划一下100章之后的内容'
const book={id:'fixture',path:'/book'}
function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT,state TEXT DEFAULT 'accepted')")
  const missing=[48,96,97,99,100]
  for(let i=1;i<=102;i++){
    db.prepare("INSERT INTO documents VALUES(?,'chapter','draft',?,?,?)").run(i,i,i,'第'+i+'章')
    db.prepare('INSERT INTO document_versions(id,document_id,content) VALUES(?,?,?)').run(i,i,missing.includes(i)?'':i>100?'后文秘密':'旧船在雾里。第'+i+'次。')
  }
  const state={id:'s',type:'state',revision:'v1',payload:{subject:'p',facet:'位置',value:'城门外'},approval:'candidate',freshness:'current',related_changed:[],evidence:[{document_id:20,version_id:20}]}
  const records=[state,
    {...state,id:'p',type:'entity',payload:{entity_kind:'character',name:'守卫'}},
    {...state,id:'g',type:'entity',payload:{entity_kind:'group',name:'港务处'}},
    {...state,id:'groupState',payload:{subject:'g',value:'正在整修'}},
    {...state,id:'knowledge',type:'knowledge',payload:{holder:'p',proposition:'他以为船已离岸',stance:'believes'}},
    {...state,id:'future',payload:{value:'后文秘密'},evidence:[{document_id:101}]},
    {...state,id:'stale',freshness:'stale'},
    {...state,id:'withdrawn',approval:'withdrawn'},
    {...state,id:'wrong-version',evidence:[{document_id:20,version_id:19}]},
    {...state,id:'dependency',related_changed:['changed']},
    ...['open','possible','resolved','abandoned'].map(progress=>({...state,id:progress,type:'thread',payload:{question:'谁开了门？',thread_kind:'foreshadowing',progress}}))
  ]
  const books={list:()=>[book],readState:(_p,f)=>f(db),storyRecordsAt:(_p,n)=>{assert.equal(n,100);return records}}
  const outline={from:101,to:130,approval:'candidate',sha256:'a'}
  const chat={read:()=>({revision:3}),readContinuation:()=>outline}
  const prepare=()=>prepareContinuation(books,book,100,chat)
  const source=()=>planningSource(books,book,'parent',{brief,chapters:[],revision:3,steps:['取证','规划','写卡'],contract:{optionCount:3,checks:['船在哪里？']},board:{beats:[],tasks:[]},continuation:prepare()})
  return {books,db,chat,state,outline,source}
}

test('continuation is narrowly inferred, never from quotations, chapter counts, board-only or denied prose',()=>{
  for(const text of [brief,'在第 一百 章之后的内容，做一个规划','请规划第100章以后','第100章后，规划下一幕'])assert.equal(continuationTarget(text),100,text)
  for(const text of ['规划第101章','写三章','重新安排第100章后半段','“规划第100章之后”','请规划第99章之后，或第100章之后','只按章卡规划第100章之后','不要读取第98章，规划100章之后','仅用对话规划第100章以后','【作者答复 q】\n规划第100章之后？\n决定：先讨论'])assert.equal(continuationTarget(text),null,text)
  assert.deepEqual(requestedChapters(brief),[])
})

test('only a linked panel decision resumes the prior boundary and a fresh restriction takes precedence',()=>{
  const decision='【作者答复 direction】\n下一卷怎么安排？\n决定：'
  assert.equal(continuationTarget(decision+'先不公开',100),100)
  assert.equal(continuationTarget(decision+'先不公开'),null)
  assert.equal(continuationTarget('先不公开',100),null)
  assert.equal(continuationTarget(decision+'只按章卡讨论',100),null)
  assert.equal(continuationTarget(decision+'不要审读前文',100),null)
  assert.equal(continuationTarget(decision+'改为第 50 章之后',100),50)
  assert.equal(continuationTarget(decision+'只参考第 50 章',100),null)
})

test('look-back keeps chapter gaps, evidence horizon, candidate status and reader boundary separate',t=>{
  const {source,books,chat}=fixture(t),s=source()
  assert.deepEqual(s.narrative.missing,[48,96,97,99,100])
  assert.deepEqual(s.chapters.map(c=>c.number),[94,95,98])
  assert.equal(s.narrative.latest,98)
  assert.equal(s.narrative.next,101)
  assert.equal(s.narrative.priorPlan.approval,'candidate')
  assert.equal(s.narrative.coverage.stateThrough,20)
  assert.equal(s.narrative.coverage.availableThreads,2)
  assert.equal(s.narrative.coverage.openClues,1)
  assert.equal(s.narrative.coverage.possibleClues,1)
  assert.deepEqual(s.records.map(r=>r.id),['s','knowledge','open','possible'])
  assert.equal(s.records[0].name,'守卫')
  assert.equal(s.records[1].stance,'believes')
  assert.equal(s.records[0].approval,'candidate')
  assert.ok(!JSON.stringify(s).includes('后文秘密'))
  assert.equal(verifySource(books,JSON.parse(JSON.stringify(s)),chat),true)
  for(const bad of [0,-1,null,undefined,1.5])assert.throws(()=>prepareContinuation(books,book,bad,chat),/截止章/)
  const unknown=prepareContinuation(books,book,110,chat)
  assert.deepEqual(unknown.chapters,[])
  assert.equal(unknown.narrative.outOfRange,true)
})
test('stale inputs stop use after a bridge, earlier evidence, prior proposal or selected prose changes',t=>{
  const {source,books,chat,db,outline,state}=fixture(t)
  const stale=s=>assert.throws(()=>verifySource(books,s,chat),/已变化/)
  let s=source()
  db.exec("UPDATE document_versions SET content='作者新补的一章' WHERE id=100")
  stale(s);s=source()
  assert.equal(s.narrative.latest,100)
  db.exec("UPDATE document_versions SET content='已经移动' WHERE id=98")
  stale(s);s=source()
  state.payload.value='港口'
  stale(s);s=source()
  const frozen=structuredClone(s)
  outline.sha256='b'
  stale(frozen)
})

test('contracted planner may return an observable shortage but cannot forge quoted evidence, duplicate work or weaken ordinary assignments',t=>{
  const s=fixture(t).source()
  const a={id:'a',title:'晨雾',premise:'旧船没有离岸',beats:['守卫追向船头'],tradeoffs:['慢一拍']}
  const plan={summary:'一条路线',alternatives:[a],open_questions:[],constraints:[]}
  const result=validateArtifact('planning',plan,s,3)
  assert.deepEqual(planningMetrics(s,result),{received:1,expected:3,checked:0,checks:1,missing:100,tradeoffs:true,status:'partial'})
  assert.throws(()=>validateArtifact('planning',plan,{chapters:[]},3),/3 个方案/)
  assert.throws(()=>validateArtifact('planning',plan,s,1),/数量/)
  const e={check:1,chapter:98,paragraph:1,quote:'旧船在雾里'}
  for(const bad of [{...e,chapter:100},{...e,paragraph:2},{...e,quote:'伪造'},{...e,check:2}])
    assert.throws(()=>validateArtifact('planning',{...plan,evidence:[bad]},s,3),/核实/)
  const checked=validateArtifact('planning',{...plan,evidence:[e],alternatives:[a,{...a,id:'b',title:'换名'}]},s,3)
  assert.equal(planningMetrics(s,checked).checked,1)
  assert.equal(planningMetrics(s,checked).received,1)
})

test('one question can require several distinct passages without inflating question coverage',t=>{
  const s=fixture(t).source()
  s.plan.contract.checks.push('旧船是否在雾里？')
  const a={id:'a',title:'晨雾',premise:'旧船没有离岸',beats:['守卫追向船头'],tradeoffs:['慢一拍']}
  const plan={summary:'一条路线',alternatives:[a],open_questions:[],constraints:[]}
  const one={check:1,chapter:94,paragraph:1,quote:'旧船在雾里'}
  const two={...one,chapter:98}
  const validate=evidence=>validateArtifact('planning',{...plan,evidence},s,3)
  const checked=validate([one,two])
  const metrics=planningMetrics(s,checked)
  assert.equal(metrics.checked,1)
  assert.equal(metrics.checks,2)
  const basis=planningBasis(s,checked)
  assert.deepEqual(basis.checks.map(c=>c.citations),[[one,two],[]])
  for(const q of ['核对第98章结尾的人物位置','第九十八章的原文如何描述旧船？']){
    s.plan.contract.checks[0]=q
    const indirect=validate([one])
    assert.equal(planningMetrics(s,indirect).checked,0)
    assert.deepEqual(planningBasis(s,indirect).checks[0],{question:q,citations:[one],missingChapter:98})
    assert.equal(planningMetrics(s,checked).checked,1)
  }
  for(const q of ['94、98章中有哪些变化？','第94章、第九十八章的原文里有什么？','94章开头和98章结束时有什么差别？']){
    s.plan.contract.checks[0]=q
    const misplaced=validate([one,{...two,check:2}])
    assert.equal(planningMetrics(s,misplaced).checked,1)
    assert.equal(planningBasis(s,misplaced).checks[0].missingChapter,98)
    assert.equal(planningMetrics(s,validate([one,two,{...two,check:2}])).checked,2)
  }
  s.plan.contract.checks[0]='94、95、98章中有哪些变化？'
  assert.deepEqual(planningBasis(s,validate([one])).checks[0].missingChapters,[95,98])
  s.plan.contract.checks[0]='第94—98章中有什么线索？'
  assert.equal(planningMetrics(s,validate([one])).checked,1)
  s.plan.contract.checks[0]='第20章之后旧船如何移动？'
  assert.equal(planningMetrics(s,validate([one])).checked,1)
  assert.throws(()=>validate([one,one]),/重复/)
  assert.throws(()=>validate([one,{...two,chapter:101}]),/引文/)
  assert.throws(()=>validate([one,{...two,quote:'编造'}]),/引文/)
  assert.throws(()=>validate(['旧','船','在','雾','里'].map(quote=>({...one,quote}))),/过多/)
})

test('an authentic quote is not proof of a different passage or subject',t=>{
  const s=fixture(t).source()
  const paragraphs=Array.from({length:40},(_,i)=>i===39?'天上有只白鸟。':'港口停着旧船。')
  s.chapters.find(c=>c.number===98).paragraphs=paragraphs
  const check=(q,n)=>{
    s.plan.contract.checks=[q]
    const result={evidence:[{check:1,chapter:98,paragraph:n,quote:paragraphs[n-1]}],alternatives:[]}
    const [row]=planningBasis(s,result).checks
    assert.deepEqual(row.citations,result.evidence)
    assert.equal(planningMetrics(s,result).checked,row.issue||row.missingChapter?0:1)
    return row
  }
  assert.match(check('第98章末旧船停在哪里？',14).issue,/章末/)
  assert.match(check('第九十八章的结尾旧船停在哪里？',40).topicHint,/核对原意/)
  assert.match(check('98章开头写了什么？',38).issue,/章首/)
  assert.match(check('谁见到旁观者？',10).topicHint,/核对原意/)
  assert.match(check('第98章收束的疑问',10).issue,/章末/)
  assert.equal(check('第98章中是否明确了双方关系或矛盾？',24).issue,undefined)
  assert.equal(check('第98章末白鸟飞到哪里？',40).issue,undefined)
  assert.equal(check('第95章白鸟飞到哪里？',40).missingChapter,95)
  assert.equal(check('第98章旧船停在哪里？',10).issue,undefined)
})

test('target chapters, missing manuscript and current question references stay distinct',t=>{
  const s=fixture(t).source()
  const checks=['核对第98章结尾的局面，确认第101章故事如何接续','核对第94、95章的未尽承诺','第98章的人物状态']
  s.plan.contract={optionCount:1,checks,cards:{from:101,to:130,total:30}}
  const cited=(check,chapter)=>({check,chapter,paragraph:1,quote:'旧船在雾里'})
  const artifact={alternatives:[],evidence:[cited(1,98),cited(2,94),cited(2,95),cited(3,98)]}
  assert.equal(planningMetrics(s,artifact).checked,3)
  const first=q=>planningBasis({...s,plan:{contract:{...s.plan.contract,checks:[q]}}},artifact).checks[0]
  assert.equal(first('核对第98章和第100章，确认第101章的承接').missingChapter,100)
  assert.equal(first('核对第98章结尾与第131章的关联').missingChapter,131)
  assert.match(first('第101章里谁在船上').issue,/续写目标/)
  s.plan.previous={checks:[checks[0],checks[2],checks[1]],locations:[cited(1,98),cited(2,98),cited(3,95),cited(3,94)]}
  const bound=checkBindings(s)
  assert.deepEqual(bound[0].sourceChapters,[98])
  assert.deepEqual(bound[0].draftChapters,[101])
  assert.deepEqual(bound.map(c=>c.priorLocations.map(e=>e.chapter)),[[98],[95,94],[98]])
  s.plan.contract.checks[1]='第94章是否有人下船'
  assert.deepEqual(checkBindings(s)[1].priorLocations,[])
  delete s.plan.contract.cards
  assert.equal(first(checks[0]).missingChapter,101)
})

test('ranges in an evidence question bind every source and split later deliverables without reading them',t=>{
  const s=fixture(t).source()
  const checks=['核实第94—95章的约定，第98章之后是否有效','第九十四章至第九十五章、第98章的约定',
    '第98—102章的衔接','第9—1000000章的约定']
  s.plan.contract={checks,cards:{from:101,to:111,total:11}}
  const bound=checkBindings(s)
  assert.deepEqual(bound[0].sourceChapters,[94,95])
  assert.deepEqual(bound[1].sourceChapters,[94,95,98])
  assert.deepEqual(bound[2].sourceChapters,[98,99,100])
  assert.deepEqual(bound[2].draftChapters,[101,102])
  assert.match(bound[3].issue,/上限/u)
  const basis=planningBasis(s,{evidence:[{check:1,chapter:95,paragraph:1,quote:'旧船在雾里'}]})
  assert.equal(basis.checks[0].missingChapter,94)
  const sample={...s,plan:{contract:{checks:['第94—95章中有什么线索？','第94—95章中有什么变化？']}}}
  assert.equal(checkBindings(sample)[0].anyWithinRange,true)
  assert.equal(checkBindings(sample)[1].anyWithinRange,undefined)
  const misplaced=planningBasis(sample,{evidence:[{check:1,chapter:98,paragraph:1,quote:'旧船在雾里'}]})
  assert.match(misplaced.checks[0].issue,/区间内/u)
  assert.deepEqual(basis.checks[2].missingChapters,[98,99,100])
  assert.match(basis.checks[3].issue,/上限/u)
})

test('a deadline reported in one source can extend beyond another chapter without using it as a citation',()=>{
  const s={through_chapter:30,plan:{contract:{cards:{from:31,to:33},checks:[
    '第7章是否提到跨过第12章的时限、工期或承诺？',
    '第七章的结尾有没有提及跨越第十二章的承诺？',
    '检查第 7 章是否写明跨第 12 章的最后期限。',
    '第7章提到跨过第12章的期限，核对第12章当时是否兑现。',
    '对照第7、12章的约定。',
    '第7章的安排跨过第12章了吗？',
    '第7章是否提到跨过第12—14章的约定？',
    '第7章是否提到跨过第31章的时限？',
    '第7章是否提到跨过第12章的承诺，并核对第31章的承接。',
    '第7章提到跨过第12章的承诺。第12章结尾是否履约？',
    '第7章是否提到跨过第12、13章的安排？',
    '请核对第12章的工期与约定。',
  ]}}}
  const bound=checkBindings(s)
  assert.deepEqual(bound.map(b=>b.sourceChapters),[[7],[7],[7],[7,12],[7,12],[7,12],[7,12,13,14],[7],[7],[7,12],[7,12,13],[12]])
  assert.deepEqual(bound[7].draftChapters,[])
  assert.deepEqual(bound[8].draftChapters,[31])
})

test('directly asking a later source still requires evidence even when a deadline is cited',()=>{
  const s={through_chapter:30,chapters:[{number:7,paragraphs:['昨日商队许诺了一个月后抵达。']}],
    plan:{contract:{checks:['第7章提到跨过第12章的期限吗？','第7章与第12章的期限有冲突吗？']}}}
  const first={chapter:7,paragraph:1,quote:s.chapters[0].paragraphs[0]}
  const results=planningBasis(s,{evidence:[{...first,check:1},{...first,check:2}]}).checks
  assert.equal(results[0].missingChapter,undefined)
  assert.equal(results[1].missingChapter,12)
})

test('continuation keeps parent ordinals, scene order and the visible cutoff across candidate chapters',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE documents(id INTEGER PRIMARY KEY,parent_id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT);
    INSERT INTO documents VALUES (1,NULL,'chapter','draft',1,1,'起'),
      (2,NULL,'chapter','candidate',2,2,'备选'),(3,NULL,'chapter','draft',3,NULL,'承'),
      (4,3,'scene','accepted',2,4,'后场'),(5,3,'scene','draft',1,5,'前场'),
      (6,1,'scene','draft',3,6,'旧场'),(7,3,'scene','draft',3,7,'未采用'),
      (8,NULL,'chapter','accepted',NULL,8,'窗外');
    INSERT INTO document_versions VALUES (1,1,'draft','父章正文'),(2,2,'candidate','候选章'),
      (4,4,'accepted','第二场'),(5,5,'draft','第一场'||char(10)||'紧接着'),
      (6,6,'draft','被覆盖'),(7,7,'candidate','候选版本'),(8,8,'accepted','未来章');`)
  const event=(id,n)=>({id,type:'thread',revision:'one',payload:{question:'谁动了船？',progress:'open'},
    approval:'candidate',freshness:'current',evidence:[{document_id:n,version_id:n,paragraph:1}]})
  let through
  const books={list:()=>[book],readState:(_,fn)=>fn(db),narrativeRecordsAt:(_,n)=>{
    through=n
    return [event('ok',4),event('hidden',6),event('draft',7),event('future',8),event('other',2)]
  }}
  const chat={read:()=>({revision:1})}
  const prepare=()=>prepareContinuation(books,book,2,chat)
  const continuation=prepare()
  assert.deepEqual(continuation.chapters.map(c=>c.paragraphs),[['父章正文'],['第一场','紧接着','第二场']])
  assert.equal(through,2)
  assert.deepEqual(continuation.narrative.missing,[])
  assert.equal(continuation.narrative.anchorAvailable,true)
  assert.deepEqual(continuation.records.map(r=>[r.id,r.chapters]),[['ok',[2]]])
  const s=planningSource(books,book,'lead',{brief:'规划第二章之后',chapters:[],steps:[],revision:1,
    board:{},contract:{checks:[]},continuation})
  assert.equal(verifySource(books,s,chat),true)
  assert.deepEqual(s.chapters[1].scenes.map(p=>p.document_id),[5,4])
  const publicText=planningBasis(s,{evidence:[]}).chapters[1]
  assert.equal(publicText.scenes,undefined)
  assert.deepEqual(publicText.paragraphs[2],{paragraph:3,text:'第二场'})
  // The same two scenes in a selected chapter must keep distinct source
  // digests, even though both are at local paragraph 1.
  db.exec("CREATE TABLE project_meta(key TEXT,value TEXT); INSERT INTO project_meta VALUES('project_id','fixture')")
  const sceneRecords=[['第一场\n紧接着',5],['第二场',4]].map(([raw,id])=>({
    ...event('s'+id,id),related_changed:[],display:{title:'附加展示'.repeat(5600)},
    evidence:[{document_id:id,version_id:id,paragraph:1,quote:raw.split('\n')[0],
      sha256:createHash('sha256').update(raw).digest('hex')}]
  }))
  const scoped={...books,chapterRecordsAt:(_p,n,docs)=>{
    assert.equal(n,2)
    assert.deepEqual(docs,[5,4])
    return sceneRecords
  }}
  const selected=planningSource(scoped,book,'lead',{brief:'核对第二章',chapters:[2],steps:[],revision:1,board:{},contract:{checks:[]}})
  const packet=planningBasis(selected,{evidence:[]})
  assert.deepEqual(packet.chapters[0].scenes,s.chapters[1].scenes)
  assert.deepEqual(packet.chapters[0].evidence_documents,sceneRecords.map(r=>{
    const {document_id,version_id,sha256}=r.evidence[0]
    return {document_id,version_id,sha256}
  }))
  assert.deepEqual(packet.records.map(r=>r.evidence[0].quote),['第一场','第二场'])
  assert.ok(verifySource(scoped,selected,chat))
  // A larger packet uses shared quotes. Each scene keeps its own local p1.
  for(const record of sceneRecords)record.evidence=Array(1040).fill(record.evidence[0])
  const packed=planningSource(scoped,book,'lead',{brief:'核对第二章',chapters:[2],steps:[],revision:1,board:{},contract:{checks:[]}})
  const basis=planningBasis(packed,{evidence:[]})
  assert.match(basis.notice,/evidence_documents.*quotes/)
  const documents=basis.chapters[0].evidence_documents
  assert.equal(documents.length,2)
  for(const [i,row] of basis.records.entries()){
    const {quotes,...meta}=documents[i]
    assert.equal(Object.keys(quotes).length,1)
    assert.deepEqual(row.evidence.map(({ref})=>({...meta,...quotes[ref]})),sceneRecords[i].evidence)
  }
  assert.ok(verifySource(scoped,packed,chat))
  documents[0].quotes[basis.records[0].evidence[0].ref].paragraph=2
  assert.throws(()=>verifySource(scoped,packed,chat),/来源/)
  db.exec('UPDATE documents SET sequence=0 WHERE id=4')
  assert.throws(()=>verifySource(books,s,chat),/已变化/)
  db.exec("INSERT INTO document_versions VALUES(3,3,'draft','　'); UPDATE documents SET active_version_id=3 WHERE id=3")
  assert.equal(prepare().chapters.at(-1).paragraphs[0],'第二场')
  db.exec("UPDATE document_versions SET content='合并后的章' WHERE id=3")
  assert.deepEqual(prepare().chapters.at(-1).paragraphs,['合并后的章'])
  assert.deepEqual(prepare().records,[])
  db.exec("UPDATE document_versions SET state='candidate' WHERE id=3")
  assert.deepEqual(prepare().narrative.missing,[2])
  db.exec("UPDATE document_versions SET state='draft',content='' WHERE id=3")
  db.prepare('UPDATE document_versions SET content=? WHERE id=4').run('海'.repeat(22000))
  const big=prepare()
  assert.deepEqual(big.narrative.omitted,[2])
  assert.equal(big.chapters.length,0)
})

test('when numbering many short lines would exceed the window, keep the chapter whole and flag it',t=>{
  const {db,source}=fixture(t)
  db.prepare('UPDATE document_versions SET content=? WHERE id=98').run('潮\n'.repeat(4500))
  const s=source()
  assert.deepEqual(s.narrative.omitted,[98])
  assert.equal(s.chapters.length,0)
})

test('author planning prefers the compact index at the exact cutoff and keeps the same dependency receipt',t=>{
  const {books,chat}=fixture(t)
  const expected=prepareContinuation(books,book,100,chat,{brief})
  const index=books.storyRecordsAt
  const calls=[]
  const forbidden=()=>assert.fail('unexpected full record read')
  const compact={...books,narrativeRecordsAt:forbidden,storyRecordsAt:forbidden,
    planningIndexAt:(path,n)=>{calls.push([path,n]);return index(path,n)}}
  assert.deepEqual(prepareContinuation(compact,book,100,chat,{brief}),expected)
  assert.deepEqual(calls,[[book.path,100]])
})

test('only positive, unquoted author requests can prioritize a person in the planning index',t=>{
  const {books}=fixture(t)
  const seen=[]
  const storyData={
    continuationHints(_path,{brief:text,people}){
      assert.deepEqual(people.map(p=>p.id),['p'])
      seen.push(text)
      return {named:['p'],pending:[{holder:'hidden-test',sources:[]}]}
    },
  }
  const task=brief+'，写守卫去看河，别写船夫，原句是“旧王认出了他”。'
  const result=prepareContinuation(books,book,100,null,{brief:task,storyData})
  assert.equal(seen.length,1)
  for(const text of seen){
    assert.match(text,/守卫/)
    assert.doesNotMatch(text,/船夫|旧王/)
  }
  assert.doesNotMatch(JSON.stringify(result),/hidden-test|aliases|continuationHints/)
  prepareContinuation(books,book,100,null,{brief:brief+'，用守卫视角',storyData})
  assert.equal(seen.length,1)
})

test('a manuscript-only continuation never reads extra sources or opportunistic history',t=>{
  const {books}=fixture(t)
  const forbidden=()=>assert.fail('read excluded material')
  const chat={read:()=>({revision:1}),readContinuation:forbidden}
  const raw={...books,planningIndexAt:forbidden,narrativeRecordsAt:forbidden,storyRecordsAt:forbidden,storyData:forbidden,storyTimeProjection:forbidden}
  const storyData={continuationReferences:forbidden,continuationHints:forbidden}
  assert.equal(continuationTarget(brief+'，别从资料里找。'),100)
  for(const suffix of ['别从资料里找','别加入人物档案','之前的资料先放一边','不带 Main','别参考任何资料档案']){
    const task=brief+'，'+suffix
    const continuation=prepareContinuation(raw,book,100,chat,{storyData,brief:task})
    const s=planningSource(raw,book,'main',{brief:task,chapters:[],revision:1,board:{},steps:[],contract:{checks:[]},continuation})
    assert.deepEqual(s.chapters.map(c=>c.number),[94,95,98])
    assert.equal(s.manuscript_only,true)
    assert.equal(s.narrative.manuscriptOnly,true)
    assert.equal(s.narrative.priorPlan,null)
    assert.equal(s.characterHistory,undefined)
    assert.deepEqual(s.records,[])
    assert.equal(verifySource(raw,s,chat,1,storyData),true)
    assert.deepEqual(planningHistory({readState:forbidden},s,[],['林澈亲自上船。']),[])
  }
})

test('hard viewpoint bounds are distinct from author planning and quoted story dialogue',t=>{
  const {books}=fixture(t)
  for(const limit of ['只允许引用阿芙知道的事情','限于人物本人所知','仅以守灯人此时的认知为准','不得超出她的认知范围',
    '严格限知','只使用他当时知道的情报','仅依据读者已知的信息','信息限定为他的所知',
    '你只允许查看当事人的认知','不能看到守卫不知道的内容','角色所不知道的内容不能提供给你']){
    assert.throws(()=>prepareContinuation({readState:()=>assert.fail('should not open manuscript')},book,100,null,{
      brief:brief+'，'+limit}),/限知|读者已知/,limit)
  }
  for(const normal of ['安排阿芙视角的重逢','对白写“只允许引用阿芙知道的事情”','不要只根据人物所知做规划','分析阿芙在场时知道了什么']){
    const c=prepareContinuation(books,book,100,null,{brief:brief+'，'+normal})
    assert.ok(c.records.length>0)
  }
  assert.deepEqual(requestedChapters('请只看第13章的原文，规划第14章。'),[13])
  assert.deepEqual(requestedChapters('请看看第13章章卡，规划第14章。'),[])
  assert.deepEqual(requestedChapters('仅使用第13章正文，规划第14章。'),[13])
  assert.deepEqual(requestedChapters('仅以第13章的原文为依据，规划第14章。'),[13])
  assert.deepEqual(requestedChapters('使用第13章的讨论内容，规划第14章。'),[])
  assert.deepEqual(requestedChapters('请只看第13章的章卡，规划第14章。'),[])
})

test('evidence limits cover character knowledge and what readers have been shown',t=>{
  const {books}=fixture(t)
  const block={readState:()=>assert.fail('must not open the manuscript')}
  for(const [problem,examples] of [
    [/人物推演/,['只用他当时掌握的线索','限守卫本人当时知道的事','严格按阿芙所知来规划','只能用守灯人已经听说的内容',
      '仅凭她到这里为止的见闻','材料限阿芙此刻所知','仅凭阿芙的所见所闻','只使用她听见的对白',
      '只能引用他亲眼看见的东西','只能用她当时能接触到的信息','资料请限制在阿芙知情的部分','不得越过他的认知','仅用她视野内的信息',
      '只能引用她看到和听到的事情','仅凭阿芙读过的信件','只用原文中她当时知道的部分','只用第2章和她当时知道的线索']],
    [/读者已知/,['只根据已向读者揭示的信息','限制为读者目前读到的范围','只按读者看到的内容来写','只能使用已给读者看过的材料',
      '仅参考到目前为止已经告诉读者的信息','只从读者已看过的内容中取材']]
  ])for(const instruction of examples)
    assert.throws(()=>prepareContinuation(block,book,100,null,{brief:brief+'，'+instruction}),problem,instruction)
  for(const instruction of ['安排守卫视角的对白','只让读者看到一个背影','守卫目前只知道她已经出港',
    '守卫只知道自己亲眼见过的事','阿芙只掌握读者知道的几件事','他对自己的认知仅限于身份',
    '先不告诉读者她听见的内容','不用只按她的认知来写','不限于阿芙的所知','不要限制在她的认知范围',
    '对白写“只用他当时掌握的线索”','不要只依据读者已知的信息','只用现有提纲，分析他知道的事情']){
    const c=prepareContinuation(books,book,100,null,{brief:brief+'，'+instruction})
    assert.ok(c.records.length>0,instruction)
  }
  assert.deepEqual(requestedChapters('只参考我刚刚看过的第2章，再规划第3章'),[2])
  const prose=prepareContinuation(books,book,100,null,{brief:brief+'，只读正文，分析他知道的事情'})
  assert.equal(prose.manuscript_only,true)
})

test('following chapter N reads the same pre-anchor material as after N, excluding the proposed next chapter',t=>{
  const {books,chat}=fixture(t)
  const request='请接着第100章规划下一章，衔接「石工匠响应招募被带入行宫」这条情节。'
  const anchor=continuationTarget(request)
  assert.equal(anchor,100)
  const plan=prepareContinuation(books,book,anchor,chat,{brief:request})
  assert.deepEqual(plan,prepareContinuation(books,book,100,chat,{brief}))
  assert.deepEqual(plan.narrative.recent,[94,95,98])
  assert.doesNotMatch(JSON.stringify(plan),/后文秘密/)
})

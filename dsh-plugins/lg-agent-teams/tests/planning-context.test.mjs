import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {continuationTarget,requestedChapters} from '../src/chapter-selection.js'
import {checkBindings} from '../src/planning-evidence.js'
import {prepareContinuation} from '../src/planning-context.js'
import {planningSource,planningBasis,verifySource} from '../src/context.js'
import {validateArtifact,planningMetrics} from '../src/contracts.js'

const brief='帮我规划一下100章之后的内容'
const book={id:'fixture',path:'/book'}
function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT)")
  const missing=[48,96,97,99,100]
  for(let i=1;i<=102;i++){
    db.prepare("INSERT INTO documents VALUES(?,'chapter','draft',?,?,?)").run(i,i,i,'第'+i+'章')
    db.prepare('INSERT INTO document_versions VALUES(?,?,?)').run(i,i,missing.includes(i)?'':i>100?'后文秘密':'旧船在雾里。第'+i+'次。')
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

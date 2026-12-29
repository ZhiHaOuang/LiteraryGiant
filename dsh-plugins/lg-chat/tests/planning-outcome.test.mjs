import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard} from '../src/board.js'
import {planningContract,optionRange} from '../src/planning-contract.js'
import {assessPlanning,recordPreparation} from '../src/planning-outcome.js'
import {teamSnapshot,projectReminders,workFeed} from '../src/activity.js'
import {renderChapterReply} from '../src/chapter-work.js'

const titles=['盘点第100章前已立的线索、伏笔与不可逆定局','提出第100章后主线走向的2—3个候选，并标出各自代价','按作者的取舍，把后段切分为若干阶段单元并排定先后','确定第一个单元的开篇落点，写成章节卡']
const intent={optionCount:1}
const contract=planningContract(intent,titles)
const prepared={after:100,anchorAvailable:false,latest:98,recent:[94,95,98],missing:[48,96,97,99,100],omitted:[],
  coverage:{stateThrough:20,threadThrough:20,threads:7,availableThreads:14},priorPlan:{from:101,to:130}}
const steps=titles.map(title=>({title,status:'done'}))
const before=emptyBoard()
const after={...emptyBoard(),beats:[{id:'a',title:'风声',chapters:[{id:'ch101',title:'试探',number:101,note:'待核实的条件性安排。'}]}],
  tasks:[{id:'choice',kind:'author_review',status:'waiting',title:'确认补桥吗？'}]}
const metrics={status:'partial',received:1,expected:3,missing:100,checks:1,checked:0,tradeoffs:true}
const work={contract,candidate:{metrics,source:{chapters:[{number:98}]}}}

test('the promise of 2–3 options survives old Main titles, while explicit author quantities override Main',()=>{
  assert.equal(contract.optionCount,3)
  assert.deepEqual(contract.checks,[titles[0]])
  assert.deepEqual(contract.deliverables.map(d=>d.kind),['evidence','options','choice','cards'])
  assert.deepEqual(contract.deliverables.map(d=>d.title),titles)
  for(const label of ['第一卷分为三章','只规划第 101–110 章','三个阶段','第 2 章的方案','102个备选'])assert.equal(optionRange(label),undefined,label)
  const explicit={optionCount:2,checks:['守卫是否看到信？'],stepKinds:['evidence','options','choice','cards']}
  assert.equal(planningContract(intent,titles,explicit).optionCount,2)
  const one=planningContract({...intent,optionRange:optionRange('只要一个方案')},titles,explicit)
  assert.equal(one.optionCount,1)
  assert.deepEqual(one.checks,explicit.checks)
  assert.throws(()=>planningContract(intent,titles,{...explicit,stepKinds:['cards']}))
  assert.throws(()=>planningContract(intent,titles,{...explicit,optionCount:8}))
})

test('legacy failure replay: successful tool and board save do not erase missing material, short delivery or author choice',()=>{
  const {steps:shown,outcome}=assessPlanning(work,steps,before,after)
  assert.deepEqual(shown.map(s=>s.status),['missing','partial','waiting','partial'])
  assert.equal(outcome.status,'waiting')
  assert.equal(outcome.pending,1)
  const reply=renderChapterReply({revision:7,board:after},before,null,outcome)
  assert.match(reply,/第 100 章未取得正文/)
  assert.match(reply,/1 \/ 3 个独立候选/)
  assert.match(reply,/Waiting/)
  assert.ok(reply.includes(after.beats[0].chapters[0].note))
  assert.ok(steps.every(s=>s.status==='done'),'execution receipts must remain independent of published delivery')
  const intermediate=assessPlanning(work,steps.map((s,i)=>i<2?s:{...s,status:i===2?'running':'queued'}))
  assert.deepEqual(intermediate.steps.map(s=>s.status),['missing','partial','running','queued'])
  const opening=assessPlanning({contract,planning:{prepared}},steps.map((s,i)=>({...s,status:i?'queued':'running'})))
  assert.deepEqual(JSON.parse(JSON.stringify(opening)),opening)
  assert.equal(opening.outcome.missing,100)
})

test('context is identified as preparation, survives the work feed, and omits raw prose',()=>{
  let event
  recordPreparation({record:(_id,row)=>event=row},'session','message',prepared)
  assert.equal(event.status,'missing')
  assert.match(event.summary,/第 100 章缺正文.*98/)
  assert.match(event.detail,/20 章/)
  assert.match(event.detail,/101–130/)
  assert.equal(workFeed([],[],[event])[0].source,'context')
})

test('member lifecycle remains completed while its linked task shows an incomplete delivery',()=>{
  const [member]=teamSnapshot([{id:'m',role:'planning',status:'completed',metrics,artifact:{summary:'初步结果'}}])
  assert.equal(member.status,'completed')
  assert.equal(member.delivery.status,'partial')
  const [row]=projectReminders([{teamTaskId:'m',kind:'planning',status:'done'}],[member])
  assert.equal(row.status,'partial')
  assert.equal(row.awaitingAuthor,false)
})

test('one actual chapter cannot close a three-card promise, or a different chapter',()=>{
  const receipts=['准备选项','写出第 101–103 章卡'].map(title=>({title,status:'done'}))
  const short={contract:planningContract(intent,receipts.map(s=>s.title)),candidate:{metrics:{received:1,tradeoffs:true}}}
  const result=assessPlanning(short,receipts,before,{...after,tasks:[]})
  assert.equal(result.outcome.expectedCards,3)
  assert.equal(result.outcome.matchedCards,1)
  assert.equal(result.outcome.status,'partial')
  assert.match(renderChapterReply({revision:1,board:after},before,null,result.outcome),/目标章卡 1 \/ 3/)
  short.contract=planningContract(intent,['构思','写入第 102 章卡'])
  assert.equal(assessPlanning(short,receipts,before,after).outcome.matchedCards,0)
  assert.equal(planningContract({...intent,brief:'参考第 1–3 章，规划第101章之后'},['构思','写卡']).cards,undefined)
})

test('unrelated older questions do not block a complete delivery, empty cards cannot produce Done',()=>{
  const ready={...work,authorAnswer:'暂不公开',candidate:{source:work.candidate.source,metrics:{...metrics,missing:null,received:3,checked:1}}}
  const present=assessPlanning(ready,steps,{...before,tasks:after.tasks},after)
  assert.ok(present.steps.every(s=>s.status==='done'))
  assert.equal(present.outcome.status,'done')
  const unchanged=assessPlanning(ready,steps,after,after)
  assert.equal(unchanged.steps.at(-1).status,'partial')
  assert.equal(unchanged.outcome.status,'partial')
})

test('the preparation log distinguishes unqueried records from missing records',()=>{
 let event
 recordPreparation({record:(_id,row)=>event=row},'session','message',{...prepared,manuscriptOnly:true,priorPlan:null})
 assert.match(event.detail,/未查/)
 assert.doesNotMatch(event.detail,/暂无有效|未找到|资料只到|线索记录截至/)
})

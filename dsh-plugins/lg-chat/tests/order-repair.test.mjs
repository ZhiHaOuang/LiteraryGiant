import assert from 'node:assert/strict'
import test from 'node:test'
import {beginReview,completeReview,applyReviews,reviewRequest} from '../src/event-review.js'
import {repairNumbers,stageEdits} from '../src/planning-batches.js'
import {reviewView,continueDraft} from '../src/plan-review.js'
import {emptyBoard} from '../src/board.js'

const rows=[
  {number:5,title:'先行',note:'船队进入暗礁区。'},
  {number:6,title:'候潮',note:'港务员记下风向。'},
  {number:7,title:'灯塔',note:'守塔人点亮信号灯。'}
]
const check={kind:'check',version:'v1',from:5,to:7,order:'before',expected:'船队进入暗礁区。在此之前，守塔人点亮信号灯。'}
const before={chapter:7,passage:'守塔人点亮信号灯'}
const judgment={index:1,verdict:'changed',reason:'点灯晚于船队入礁。',chapter:5,passage:'船队进入暗礁区',before}
function review(j,chapterRows=rows){
  const work={step:1,staged:{rows:chapterRows}}
  const comparison={findings:[{...check}]}
  const request=beginReview(work,comparison,2)
  work.step++
  const {findings}=completeReview(work,{...request,judgments:[j]})
  const restored=applyReviews(comparison,JSON.parse(JSON.stringify(work.assessments)))
  assert.deepEqual(restored.findings,findings)
  return findings
}

test('a confirmed reversal and a possible flashback expose just the two cited endpoints',()=>{
  for(const verdict of ['changed','unclear','same']){
    const findings=review({...judgment,verdict})
    assert.deepEqual(findings[0].before,before)
    assert.equal(findings[0].verdict,verdict==='same'?'unclear':verdict)
    assert.deepEqual(repairNumbers(findings,rows),[5,7])
    const state={kind:'drift',findings,rows}
    assert.deepEqual(reviewView(state).findings[0].editNumbers,[5,7])
    assert.deepEqual(reviewView({...state,focus:{number:5}}).findings[0].editNumbers,[])
  }
})

test('invalid, stale, unrelated or out-of-scope evidence cannot grant another chapter',()=>{
  assert.throws(()=>review({...judgment,before:{chapter:7,passage:'灯塔坍塌'}}),/两处/)
  const [f]=review(judgment)
  for(const patch of [{order:undefined},{kind:'declared'},{explicit:true},{verdict:undefined},
    {to:6},{proposal:'船队还在港内'},{before:{chapter:7,passage:'灯塔坍塌'}}]){
    assert.deepEqual(repairNumbers([{...f,...patch}],rows),[5])
  }
  for(const n of [5,7]){
    const revised=rows.map(c=>c.number===n?{...c,note:'暴雨阻断了航道。'}:c)
    assert.deepEqual(repairNumbers([f],revised),[5])
  }
})

test('other changes, correct order and a same-card reversal remain single-card repairs',()=>{
  assert.deepEqual(repairNumbers(review({...judgment,before:undefined}),rows),[5])
  const forward={...judgment,chapter:7,passage:before.passage,before:{chapter:5,passage:judgment.passage}}
  assert.deepEqual(repairNumbers(review(forward),rows),[7])
  assert.deepEqual(review({...forward,verdict:'same'}),[])
  const local=rows.map((c,i)=>i?c:{...c,note:c.note+rows[2].note})
  const single=review({...judgment,before:{...before,chapter:5}},local)
  assert.deepEqual(repairNumbers(single,local),[5])
})

test('keeping the original order after resume allows both endpoints but never the middle card',()=>{
  const task={id:'drift:1',title:'先后顺序',status:'waiting',choices:['保留原安排','按此调整继续']}
  const work={delivery:'chapter_plan',batchMode:true,planning:{brief:'拟章卡'},candidate:{revision:2},
    contract:{checks:[],optionCount:1,deliverables:[{kind:'cards'}],cards:{from:5,to:7,total:3}},
    plan:[{title:'拟卡',status:'running'}],staged:{rows:[{...rows[0],plot:'入港'},...rows.slice(1)]}}
  const state={kind:'drift',id:task.id,findings:review(judgment),work}
  const store={read:()=>({revision:3,board:{...emptyBoard(),tasks:[task]}}),progress:()=>structuredClone(state),
    record(){},update:()=>({revision:4})}
  const decide=choice=>continueDraft(store,{checkPlan(){}},{id:'main'},['',task.id,task.title,choice],2,1,'reply')
  assert.equal(decide(task.choices[1]).edit,undefined)
  const next=decide(task.choices[0])
  assert.deepEqual(next.edit.numbers,[5,7])
  assert.deepEqual(next.decisions.at(-1).changes[0].before,before)
  const edits=[{number:5,note:rows[2].note,title:rows[2].title},{number:7,note:rows[0].note,title:rows[0].title}]
  assert.throws(()=>stageEdits(next,emptyBoard(),[edits[0],{number:6,note:'跳过潮位。'}]))
  stageEdits(next,emptyBoard(),edits)
  assert.deepEqual(next.staged.rows[1],rows[1])
  assert.deepEqual(next.staged.rows.map(c=>c.note),rows.map(c=>c.note).reverse())
})

const connecting={chapter:6,passage:'港务员记下风向',status:'independent',reason:'这里没有用到灯光和进港消息。'}
function multi(j,chapterRows=rows,extra={}){
  const work={step:1,staged:{rows:chapterRows},batchMode:true,...extra}
  const request=beginReview(work,{findings:[{...check}]},2)
  const options=reviewRequest({tools:[{name:'lg_chat_update'}]},work)
  if(!extra.singleChapter){
    assert.ok(options.tools[0].parameters.properties.judgments.items.properties.between)
    assert.match(options.system,/中间章/)
  }
  work.step++
  const {findings}=completeReview(work,{...request,judgments:[j]})
  return findings
}
const related={chapter:6,passage:'根据船队进入的回报批准次日点灯',status:'dependent',reason:'引用到达回报且尚未点灯，交换两端需要同时改动。'}
const affected=rows.map(c=>c.number===6?{...c,note:related.passage+'。'}:c)
test('a multi-card order review must include the actual intervening evidence',()=>{
  assert.throws(()=>multi(judgment),/between/)
  for(const row of [{...connecting,chapter:5},{...connecting,passage:'环境属于晴天'},
    {...connecting,status:'accept'},{...connecting,reason:''}])
    assert.throws(()=>multi({...judgment,between:[row]}),/between/)
  assert.deepEqual(repairNumbers(multi({...judgment,between:[connecting]}),rows),[5,7])
  const f=multi({...judgment,between:[related]},affected)
  assert.deepEqual(repairNumbers(f,affected),[5,6,7])
  assert.deepEqual(repairNumbers(f,rows),[5,7])
  assert.deepEqual(reviewView({kind:'drift',findings:f,rows:affected}).findings[0].editNumbers,[5,6,7])
  assert.deepEqual(reviewView({kind:'drift',findings:f,rows:affected,focus:{number:6}}).findings[0].editNumbers,[])
  assert.throws(()=>multi({...judgment,between:[related]},affected,{singleChapter:5}),/中间章/)
})
test('already ordered endpoints cannot hide an intervening causal conflict',()=>{
  const corrected=affected.map((c,i)=>i===1?c:{...c,note:rows[2-i].note})
  const forward={...judgment,verdict:'same',before:{chapter:5,passage:before.passage},chapter:7,
    passage:judgment.passage,between:[{...related,status:'conflict'}]}
  const findings=multi(forward,corrected)
  assert.equal(findings[0].verdict,'changed')
  assert.deepEqual(repairNumbers(findings,corrected),[6])
  assert.deepEqual(multi({...forward,between:[connecting]},corrected.map((r,i)=>i===1?rows[i]:r)),[])
})

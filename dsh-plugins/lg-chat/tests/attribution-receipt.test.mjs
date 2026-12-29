import test from 'node:test'
import assert from 'node:assert/strict'
import {auditDraft,auditReceipt,auditScope,completeAudit} from '../src/chapter-audit.js'
import {checkedConflicts} from '../src/story-continuity.js'
import {createBoardStore} from '../src/store.js'
import {draftComparison,continueDraft,suspendDraft} from '../src/plan-review.js'
import {projectPlots} from '../src/plot-synopsis.js'

const order='卢笙命人核算染料用量，并问“还有多少蓝靛？”'
const first='船夫运来三桶蓝靛，账房递上收条；'+order+'。'
const claim='沈砚认定木匠是卢笙派来的'
const second='脚印只通往染坊。'+claim+'。'
const narrow={earlier:3,chapter:5,prior:order,passage:claim,reason:'沈砚如何得知派遣人？仍缺获知渠道。'}
const wide={...narrow,prior:first,passage:second,reason:'未交代沈砚获知渠道，何以确定主使？'}
const accept='按此调整继续'
const notes=['潮退了。','河面结冰。',first+'杯子破了。','小贩离场。',second+'木匠交出银秤。','笛声响起。','船只回港。','夜色深了。','灯火通明。']
const rows=w=>w.pending.board.beats[0].chapters
const report=(w,issues)=>draftComparison({...w,conflicts:checkedConflicts(issues,rows(w))},w.pending.board,true).findings
const submit=(w,issues=[],patch={})=>completeAudit(w,{candidateId:w.pending.id,conflicts:issues,
  coverage:rows(w).filter(c=>auditScope(w).numbers.includes(c.number)).map(({number,note})=>({
    chapter:number,passage:note.slice(0,10),check:'核实本章角色何时获得消息。',...number===5?{links:[3],...patch}:{}}))})
function start({initial=narrow,answer=accept,change={},patch={},other=[]}={}){
  const chapters=notes.map((text,i)=>({number:i+1,note:change[i+1]??text,title:'书页'+i,id:'c'+i}))
  const board=projectPlots({beats:[{id:'p',title:'染坊',chapters}]})
  const w={candidate:{source:{fingerprint:'s1'},task_id:'plan',basis:{}},pending:{id:'draft',board,revision:1},contract:{checks:[]}}
  const result=submit(w,[initial,...other],patch)
  assert.ok(result.audited)
  const findings=report(w,result.complete.conflicts)
  w.audit=auditReceipt(w,result.audited,findings)
  w.decisions=findings.map(({version,...f})=>({versions:[version],changes:[f],answer:f.chapter===5?answer:'保留原安排'}))
  w.pending.id='resume'
  w.pending.revision++
  return JSON.parse(JSON.stringify(w))
}
const again=(w,incoming,initial=narrow)=>report(w,[initial,incoming])
const confirmed=w=>{
  const data={draft:{},basis:{}}
  auditDraft(w,data)
  return data.draft.confirmed
}
test('a question mark inside the cited dialogue cannot erase an attribution receipt',()=>{
  const w=start()
  assert.ok(w.audit.issues[0].attribution)
  assert.deepEqual(confirmed(w),[{chapter:5,earlier:3,index:1}])
  assert.equal(submit(w).audited.coverage.length,9)
  assert.deepEqual(submit(w,[],{links:[]}).retry?.numbers,[5])
})
test('an author vote on the same named gap survives leading context on both quotations and a restart',()=>{
  for(const [a,b]of [[narrow,wide],[wide,narrow],[narrow,{...wide,prior:order}],[narrow,{...wide,passage:claim}]]){
    const w=start({initial:a})
    const result=submit(w,[b])
    assert.ok(result.audited)
    assert.deepEqual(again(w,b,a),[])
    assert.deepEqual(report(w,[b]),[])
  }
})
test('keep, anonymous, unbound and stale replies cannot cover a wider excerpt',()=>{
  for(const mutate of [w=>w.decisions[0].answer='保留原安排',w=>w.decisions[0].versions[0]='stale',
    w=>w.audit.seal='stale',w=>w.candidate.source.fingerprint='s2',w=>w.candidate.task_id='other',
    w=>w.candidate.basis.records=[{revision:2}],w=>w.decisions[0].changes[0].proposal='别人说的。']){
    const w=start()
    mutate(w)
    assert.equal(report(w,[wide]).length,1)
  }
  const initial={...narrow,passage:'木匠是卢笙派来的'}
  assert.equal(start({initial}).audit.issues[0].attribution,undefined)
})
test('a question about a different event, ownership or later action on those cards still needs a vote',()=>{
  const w=start()
  for(const other of [{...wide,passage:second+'木匠交出银秤。',reason:'谁准许木匠交出银秤？'},
    {...wide,prior:first+'杯子破了。',reason:'杯子为何会摔坏？'},
    {...wide,reason:'这张收条应归何人所有？'},
    {...wide,prior:'账房递上收条',passage:'木匠交出银秤',reason:'银秤为何能抵债？'}]){
    assert.deepEqual(again(w,other).map(f=>f.reason),[other.reason])
  }
})
test('a contextual order never proves that the observer learned who sent someone',()=>{
  const w=start()
  for(const [chapter,passage] of [[3,order],[5,claim]]){
    const patch={proofs:[{index:1,verdict:'explained',chapter,passage,reason:'此前已记录此人的相关活动。'}]}
    assert.deepEqual(submit(structuredClone(w),[],patch).retry?.numbers,[5])
  }
})
test('one vote cannot excuse a second observer or an ambiguous double quote',()=>{
  const other='梁宁认定木匠是卢笙派来的'
  const w=start({change:{5:other+'。'+second},other:[{...narrow,passage:other,reason:'梁宁何以确定主使？'}]})
  w.decisions=w.decisions.slice(0,1)
  assert.deepEqual(confirmed(w),[{chapter:5,earlier:3,index:2}])
  assert.deepEqual(submit(w).retry?.numbers,[5])
  assert.equal(report(w,[{...wide,passage:other+'。'+second}]).length,1)
})
test('a changed witness, evidence link or premise invalidates an earlier vote but unrelated edits do not',()=>{
  for(const [chapter,linked,valid] of [[4,false,false],[9,true,false],[9,false,true]]){
    const other={earlier:chapter-1,chapter,prior:notes[chapter-2],passage:notes[chapter-1],reason:'为何没有交代变化缘由？'}
    const w=start({other:[other],patch:{links:linked?[3,9]:[3]}})
    rows(w)[chapter-1].note='店主另交一份说明。'
    w.pending.board=projectPlots(w.pending.board)
    assert.equal(!!confirmed(w),valid)
    assert.equal(report(w,[wide]).length,valid?0:1)
  }
})
test('changing the subject, negation or added evidence cannot turn an old vote into a new one',()=>{
  for(const [a,b] of [[first,'许勤认定木匠是卢笙派来的。'],
    [first,'沈砚并未认定木匠是卢笙派来的。'],[first,'叶恒交出新信。'+second],
    ['另一户人家送来染料。'+first,second]]){
    const w=start()
    rows(w)[2].note=a
    rows(w)[4].note=b
    w.pending.board=projectPlots(w.pending.board)
    assert.equal(confirmed(w),undefined)
    assert.equal(report(w,[{...wide,prior:a,passage:b}]).length,1)
  }
})
test('a second review cannot silently transfer a vote to a new source, object or question',()=>{
  const w=start()
  for(const reason of ['第8章另有交接，沈砚如何得知新的委派人？','主使何时接管了仓库？','梁宁何以得知主使？','主使何以得知银秤的下落？','沈砚是否知道银秤的买主？','沈砚得知银秤归属的凭据在哪里？']){
    assert.deepEqual(again(w,{...wide,reason}).map(f=>f.reason),[reason])
  }
})
test('a later audit receipt does not discard the vote on a separate, unchanged question',()=>{
  let w=start()
  const other={earlier:7,chapter:8,prior:notes[6],passage:notes[7],reason:'渡船受阻后何时靠岸？'}
  const result=submit(w,[wide,other])
  assert.ok(result.audited)
  const issues=report(w,[narrow,...result.complete.conflicts])
  assert.deepEqual(issues.map(f=>f.chapter),[8])
  w.audit=auditReceipt(w,result.audited,issues)
  const [{version,...change}]=issues
  w.decisions.push({answer:accept,versions:[version],changes:[change]})
  w=JSON.parse(JSON.stringify(w))
  assert.deepEqual(report(w,[narrow,wide,other]),[])
  w.candidate.source.fingerprint='revised'
  assert.equal(report(w,[wide]).length,1)
})
test('a full short review still requires coverage, but extending the same citations adds no vote',()=>{
  const w=start()
  w.pending.board.beats[0].chapters=rows(w).slice(2,5)
  w.pending.board=projectPlots(w.pending.board)
  delete w.audit
  w.decisions=[]
  const result=submit(w,[narrow])
  const issues=report(w,[narrow])
  w.audit=auditReceipt(w,result.audited,issues)
  const [{version,...change}]=issues
  w.decisions.push({answer:accept,versions:[version],changes:[change]})
  assert.equal(auditScope(w).mode,'full')
  assert.deepEqual(again(w,wide),[])
  assert.throws(()=>completeAudit(w,{candidateId:w.pending.id,coverage:[],conflicts:[wide]}),/coverage/)
})
test('the first claim appears once; a second named judgment in quotation context is never approved with it',()=>{
  const companion='梁宁认定木匠是卢笙派来的'
  const w=start({change:{5:companion+'。'+second},other:[{...narrow,passage:companion,reason:'梁宁如何得知委派者？'}]})
  const one=w.decisions[0]
  w.decisions=[one]
  const broad={...wide,passage:companion+'。'+second}
  assert.deepEqual(report(w,[broad]).map(f=>f.proposal),[broad.passage])
  assert.deepEqual(report(w,[{...wide,passage:companion}]).map(f=>f.proposal),[companion])
})
test('verbatim re-quotes cannot bypass a changed manuscript fingerprint or an invalidated receipt',()=>{
  for(const mutate of [w=>w.candidate.source.fingerprint='other',w=>w.audit.seal='other',
    w=>w.candidate.task_id='other',w=>w.candidate.basis.chapters=[{number:1,version_id:2}]]){
    const w=start()
    assert.equal(report(w,[narrow]).length,0)
    mutate(w)
    assert.equal(report(w,[narrow]).length,1)
  }
})
test('a quoted point remains attributable across a second receipt, but a changed intervening card reopens it',()=>{
  const w=start()
  const other={earlier:3,chapter:4,prior:order,passage:notes[3],reason:'为什么小贩离场？'}
  const result=submit(w,[other])
  const issues=report(w,[narrow,other])
  assert.deepEqual(issues.map(f=>f.chapter),[4])
  w.audit=auditReceipt(w,result.audited,issues)
  const [{version,...change}]=issues
  w.decisions.push({answer:'保留原安排',versions:[version],changes:[change]})
  rows(w)[3].note='账房托学徒另送纸条。'
  w.pending.board=projectPlots(w.pending.board)
  assert.equal(confirmed(w),undefined)
  assert.equal(report(w,[wide]).length,1)
  assert.equal(report(w,[narrow]).length,1)
})
test('same wording with a new explicit chapter dependency still needs separate review',()=>{
  const w=start()
  const reportWithReference={...narrow,reason:'第8章另有消息，沈砚如何得知派遣人？'}
  assert.equal(report(w,[reportWithReference]).length,1)
})
test('a real board decision resumes one review and a wider checked quote creates no second question',t=>{
  const w=start(),store=createBoardStore(':memory:'),agent={id:'walk'}
  t.after(()=>store.close())
  w.decisions=[]
  w.audit=undefined
  Object.assign(w,{delivery:'chapter_plan',step:1,planning:{brief:'染坊的秘密'},anchors:[],batchMode:true,
    plan:[{title:'拟章',status:'running'}],conflicts:[narrow]})
  Object.assign(w.contract,{cards:{from:1,to:9,total:9},optionCount:1,deliverables:[{kind:'cards'}]})
  w.pending.changed=rows(w)
  const first=submit(w,[narrow])
  const comparison=draftComparison(w,w.pending.board,true)
  w.audit=auditReceipt(w,first.audited,comparison.findings)
  assert.equal(suspendDraft(store,agent.id,w,store.read(agent.id),comparison,'test').waiting,true)
  const task=store.read(agent.id).board.tasks.find(t=>t.status==='waiting')
  const resumed=continueDraft(store,{checkPlan(){}},agent,['',task.id,task.title,accept],2,1,'choice')
  assert.deepEqual(confirmed(resumed),[{chapter:5,earlier:3,index:1}])
  const next=submit(resumed,[wide])
  assert.equal(next.audited.coverage.length,9)
  assert.deepEqual(next.complete.conflicts,[wide])
  assert.deepEqual(report(resumed,[...resumed.conflicts,...next.complete.conflicts]),[])
  assert.equal(store.read(agent.id).board.tasks.some(t=>t.status==='waiting'),false)
  assert.deepEqual(store.read(agent.id).board.beats,[])
})

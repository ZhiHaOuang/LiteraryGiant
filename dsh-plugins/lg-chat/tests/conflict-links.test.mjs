import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard} from '../src/board.js'
import {createBoardStore} from '../src/store.js'
import {checkedConflicts,continuityFindings} from '../src/story-continuity.js'
import {completeAudit} from '../src/chapter-audit.js'
import {stageBatch,stageEdits} from '../src/planning-batches.js'
import {draftComparison,suspendDraft,continueDraft,reviewFocusedEdit,reviewView} from '../src/plan-review.js'

const cards=(...notes)=>notes.map((note,i)=>({number:10+i,title:'场'+i,note}))
const board=chapters=>({beats:[{chapters}],tasks:[]})
const pair=cards('铜钥匙被熔化。木舟被焚毁。','他用铜钥匙打开门。他乘木舟渡江。')
const key={earlier:10,prior:'铜钥匙被熔化',chapter:11,passage:'铜钥匙打开门',reason:'何时重铸了钥匙？'}
const boat={earlier:10,prior:'木舟被焚毁',chapter:11,passage:'木舟渡江',reason:'木舟已烧毁，谁再造？'}
const again={...key,prior:'铜钥匙被熔化。',passage:'他用铜钥匙打开门。',reason:'开门前拿到了新钥匙吗？'}
const history=[{name:'陆青',status:'death',evidence:[{kind:'death',chapter:3,paragraph:8,
  document_id:7,version_id:9,quote:'验伤时确认陆青当场身亡。'}]}]
const older={earlier:3,paragraph:8,prior:'陆青当场身亡',chapter:11,passage:'陆青抢过船票',reason:'何时证实生还？'}
const flow=()=>({turn:1,step:1,candidate:{task_id:'p',source:{fingerprint:'v1'},revision:0,basis:{chapters:[],characterHistory:history}},
  batchMode:true,delivery:'chapter_plan',planning:{brief:'过江'},plan:[{title:'拟卡',status:'running'}],anchors:[],
  contract:{cards:{from:10,to:11,total:2},optionCount:1,checks:[],deliverables:[{kind:'cards'}]}})
const batch=(w,chapters,conflicts)=>stageBatch(w,emptyBoard(),{from:10,chapters,plot:'夜渡',conflicts}).draft
const coverage=rows=>rows.map(c=>({chapter:c.number,passage:c.note,check:'核实本章情节'}))

test('两项独立问题在同一对章节，扩引、重报和末审不能盖掉其中一项',()=>{
  const issues=checkedConflicts([key,again,boat],pair)
  const first=continuityFindings(pair,issues)
  assert.deepEqual(first.map(f=>f.proposal),[key.passage,boat.passage])
  const both=draftComparison({conflicts:issues},board(pair),true).findings
  assert.notEqual(both[0].version,both[1].version)
  const decisions=[{answer:'按此调整继续',versions:[both[0].version],changes:[both[0]]}]
  assert.deepEqual(draftComparison({conflicts:issues,decisions},board(pair),true).findings,[both[1]])
  const paragraph={chapter:11,earlier:6,paragraph:2}
  const parallel=[key,boat].map(f=>({...f,...paragraph}))
  assert.equal(continuityFindings(pair,parallel).length,2)
})

test('较早章卡的依据或原方案不能冒充发生过的事件',()=>{
  const fake=cards('他丢掉了钥匙。\n【依据】铜钥匙被熔化。',pair[1].note)
  assert.throws(()=>checkedConflicts([key],fake),/连续原句/)
})

test('冻结人物史可供草案与末审指出风险，不能扩大原文核实范围',()=>{
  const cases=cards('车夫回到渡口。','陆青抢过船票，跳进船中。')
  const w=flow(),snapshot=structuredClone(w.candidate.basis)
  const draft=batch(w,cases,[older])
  assert.deepEqual(w.staged.conflicts,[older])
  w.pending={id:'first',board:draft,revision:0}
  const done=completeAudit(w,{candidateId:'first',coverage:coverage(cases),conflicts:[older]})
  assert.deepEqual(done.complete.conflicts,[older])
  assert.deepEqual(w.candidate.basis,snapshot)
  assert.equal(done.audited.evidence.length,0)
  const [risk]=draftComparison(w,draft,true).findings
  assert.deepEqual([risk.kind,risk.earlier,risk.paragraph,risk.chapter],['source',3,8,11])
  const validate=(risk,chapters=[],past=history)=>checkedConflicts([risk],cases,undefined,chapters,past)
  for(const change of [{earlier:4},{paragraph:7},{prior:'另一个人受伤'},{prior:'验伤时'},{passage:'跳进船中'}]){
    assert.throws(()=>validate({...older,...change}),/连续原句/)
  }
  for(const status of ['witness','reported','conditional']){
    assert.throws(()=>validate(older,[],[{...history[0],status}]),/连续原句/)
  }
  const current=[{number:3,paragraphs:Array.from({length:8},(_,i)=>({paragraph:i+1,text:'另一版章节。'}))}]
  assert.throws(()=>validate(older,current),/连续原句/)
  const changed=structuredClone(history)
  delete changed[0].evidence[0].version_id
  assert.throws(()=>validate(older,[],changed),/连续原句/)
})

test('定稿前重查只修正的单章时，早章条件已变化不可复用旧授权',()=>{
  const before=board(cards('守卫禁止陈松出城。','陈松前往城外哨所。'))
  const after=board(cards('守卫终身禁止陈松出城。','陈松前往城外哨所。'))
  const states=[]
  const store={update(id,v,board,actor,state){states.push(state);return {revision:v+1}},record(){}}
  const result=reviewFocusedEdit(store,'w',{focus:{number:10}},{revision:1,board:before},after,'once')
  assert.equal(result?.waiting,true)
  assert.equal(states[0].focus.number,10)
  assert.deepEqual(states[0].findings.map(f=>f.expected),['守卫终身禁止陈松出城'])
})

test('补核时重复的旧问题不能挤占六项名额',()=>{
  const list=Array.from({length:6},(_,i)=>({...key,prior:'抛弃物品'+i,passage:'找回物品'+i}))
  const chapter=cards(list.map(c=>c.prior).join('。'),list.map(c=>c.passage).join('。'))
  const w=flow(),draft=batch(w,chapter)
  w.pending={id:'first',board:draft,revision:0}
  const all=coverage(chapter)
  const first=completeAudit(w,{candidateId:'first',coverage:[{...all[0],passage:'抄错'},all[1]],conflicts:list})
  assert.deepEqual(first.retry.numbers,[10])
  const done=completeAudit(w,{candidateId:'first',coverage:[all[0]],conflicts:[{...list[0],reason:'后来找回了吗？'}]})
  assert.deepEqual(done.complete.conflicts,list)
})

for(const firstAnswer of ['按此调整继续','保留原安排']){
  test('同章两个问题可以分别决定，只退回一次章卡，首个答复为'+firstAnswer,t=>{
    const agent={id:'case'},store=createBoardStore(':memory:')
    t.after(()=>store.close())
    const w=flow(),draft=batch(w,pair,[key,boat,again])
    w.pending={id:'first',board:draft,revision:0,changed:w.staged.rows}
    const findings=draftComparison(w,draft,true)
    const versions=findings.findings.map(f=>f.version)
    suspendDraft(store,agent.id,w,store.read(agent.id),findings,'first-call')
    const task=()=>{
      const {revision,board}=store.read(agent.id)
      const active=board.tasks.filter(t=>t.status==='waiting')
      assert.equal(active.length,1)
      const view=reviewView(store.progress(agent.id,revision))
      assert.equal(view.findings.length,1)
      assert.deepEqual(view.findings[0].editNumbers,[11])
      return [active[0],view.findings[0]]
    }
    const reply=(item,answer)=>continueDraft(store,{checkPlan(){}},agent,['',item.id,item.title,answer],2,1,'author')
    const [one,a]=task()
    assert.equal(a.proposal,key.passage)
    assert.ok(reply(one,firstAnswer).waitingNotice)
    const [two,b]=task()
    assert.notEqual(one.id,two.id)
    assert.equal(b.proposal,boat.passage)
    assert.equal(reply(one,firstAnswer),undefined)
    const secondAnswer=firstAnswer==='保留原安排'?'按此调整继续':'保留原安排'
    const work=reply(two,secondAnswer)
    assert.deepEqual(work.decisions.map(d=>d.versions),versions.map(v=>[v]))
    assert.deepEqual(work.decisions.map(d=>d.answer),[firstAnswer,secondAnswer])
    assert.deepEqual(work.edit.numbers,[11])
    assert.equal(work.staged.rows.length,2)
    assert.equal(store.read(agent.id).board.beats.length,0)
    const note=firstAnswer==='保留原安排'?'他找铁匠重铸后打开门。他乘木舟渡江。':'他用铜钥匙打开门。他找船夫另借木筏。'
    const revised=stageEdits(work,emptyBoard(),[{number:11,note}])
    assert.equal(revised.draft.beats[0].chapters[0].note,pair[0].note)
    assert.equal(revised.draft.beats[0].chapters[1].note,note)
    assert.equal(revised.next,null)
  })
}

test('同一对章节的第二个冲突不能因为存在一个跨句宽引而消失',()=>{
  const broad={...key,prior:pair[0].note,passage:pair[1].note}
  const found=continuityFindings(pair,[broad,boat])
  assert.equal(found.length,2)
})

test('授权随原句而非孤立短语，扩引不再问，换人、改肯否或换前因仍重问',()=>{
  const old=cards('铜钥匙已丢失。','陆英捡起铜钥匙开门。')
  const report={earlier:10,chapter:11,prior:'钥匙已丢失',passage:'捡起铜钥匙开门',reason:'何时找回？'}
  const {version,...f}=draftComparison({conflicts:[report]},board(old)).findings[0]
  const decisions=[{answer:'按此调整继续',versions:[version],changes:[f]}]
  function remaining(a,b,r=report){
    const rows=cards(a,b)
    const conflicts=checkedConflicts([r],rows)
    return draftComparison({decisions,conflicts},board(rows)).findings.length
  }
  assert.equal(remaining(old[0].note,old[1].note),0)
  assert.equal(remaining(old[0].note,old[1].note,{...report,prior:'铜钥匙已丢失。',passage:'陆英捡起铜钥匙开门。'}),0)
  assert.equal(remaining(old[0].note+'天亮了。',old[1].note+'室内空无一人。'),0)
  assert.equal(remaining(old[0].note,'沈冰捡起铜钥匙开门。'),1)
  assert.equal(remaining(old[0].note,'陆英不曾捡起铜钥匙开门。'),1)
  assert.equal(remaining('相邻客栈的铜钥匙已丢失。',old[1].note),1)
  assert.equal(remaining(old[0].note,'陆英想捡起铜钥匙开门。',{...report,passage:'陆英想捡起铜钥匙开门。'}),1)
})

test('短引文出现多次时，不能以较长一处同时代替两个主体',()=>{
  const rows=cards('铜钥匙被熔化。','他用铜钥匙打开门。陆英用铜钥匙打开门。')
  const issues=[key,{...key,passage:'陆英用铜钥匙打开门'}]
  assert.equal(continuityFindings(rows,checkedConflicts(issues,rows)).length,2)
})

test('同一对原句里的两个物件疑点仍能分别授权',()=>{
  const rows=cards('银票和文书都烧掉了。','陆青出示银票和文书。')
  const issues=['银票','文书'].map(item=>({...key,prior:item,passage:item}))
  const result=draftComparison({conflicts:issues},board(rows))
  assert.equal(result.findings.length,2)
  const {version,...f}=result.findings[0]
  const decisions=[{answer:'按此调整继续',versions:[version],changes:[f]}]
  assert.deepEqual(draftComparison({conflicts:issues,decisions},board(rows)).findings,[result.findings[1]])
})

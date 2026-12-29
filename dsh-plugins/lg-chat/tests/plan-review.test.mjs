import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBoardStore} from '../src/store.js'
import {emptyBoard} from '../src/board.js'
import {authoredSelection,planningContract} from '../src/planning-contract.js'
import {readOpeningLines,scopedOpening} from '../src/opening-plan.js'
import {beginReview,completeReview,applyReviews} from '../src/event-review.js'
import {allowPlanningCall,planningGuard,checkUpdateFields} from '../src/planning-tools.js'
import {focusedRequest} from '../src/planning-batches.js'
import {resumePlanning,planningIntegration,savedWork,restoreWork,draftPreview,unfinishedChoice} from '../src/planning-handoff.js'
import {planAnchors,touchesDraft} from '../src/planning-drift.js'
import {stageBatch,pageWidth,batchRequest,stageEdits} from '../src/planning-batches.js'
import {checkedConflicts,continuityFindings} from '../src/story-continuity.js'
import {draftComparison,suspendDraft,continueDraft,reviewView,reviewFocusedEdit} from '../src/plan-review.js'

const agent={id:'work'}
const proposal={id:'a',title:'先议和，把宣战推迟到第17章',beats:['第11—16章的情节与转折：守卫放走船夫，渡口的船票成为证据。',
  '第17—22章的情节与转折：夜鸦在盟约破裂时落地。','第23章公开密信']}
const outline=[{from:11,to:16,title:'渡口',summary:'守卫放走船夫'},{from:17,to:22,title:'城楼',summary:'盟约破裂，夜鸦出现'},{from:23,to:28,title:'尾声',summary:'公开密信'}]
function prepare(){
  const candidate={revision:0,task_id:'planner',source:{chapters:[]},basis:{previous:{selected:'a',alternatives:[proposal]}}}
  return {turn:2,step:1,candidate,authorAnswer:proposal.title,anchors:planAnchors(candidate),outline:structuredClone(outline),
    contract:{cards:{from:11,to:28,total:18},checks:[],optionCount:1,deliverables:[{kind:'outline'},{kind:'cards'}]},
    delivery:'chapter_plan',batchMode:true,planning:{brief:'规划后续'},plan:[{title:'分段',status:'done'},{title:'拟卡',status:'running'}]}
}
function batch(from,changes){
  const notes={11:'守卫放走船夫。',12:'渡口的船票成为证据。',15:'否则按闯关论处。',17:'他宣布与邻国开战。',20:'夜鸦在盟约破裂时落地。',23:'公开密信。'}
  return {from,chapters:Array.from({length:6},(_,i)=>({title:'渡口'+(i+from),note:notes[i+from]??'照看船只。'})),...changes?{changes}:{}}
}
function draft(work,from,changes){
  work.step++
  return stageBatch(work,emptyBoard(),batch(from,changes)).draft
}
test('a scoped retry retains only the original questions and rejects truncated plans or unrelated targets',()=>{
  const selection={id:'b',beats:['第11—12章：遇雨','第13—19章：渡口']}
  const resume={optionId:'b',assignment:{checks:['守卫的说法']}}
  const planning={resume,prepared:{selection,after:10}}
  const lines='概括|先还原动机\n核实|确认守卫的立场\n分段|规划先后顺序\n拟卡|写入第11—19章卡\n交稿'
  const plan=readOpeningLines(lines,planning)
  assert.deepEqual(plan.contract.cardRange,{from:11,to:19})
  assert.deepEqual(plan.contract.checks,resume.assignment.checks)
  assert.deepEqual(plan.titles,['确认守卫的立场','规划先后顺序','写入第11—19章卡'])
  for(const bad of [lines.replace('分段','直接写入'),lines.slice(0,-2),lines.replace('拟卡','分段'),'无结构回复']){
    assert.equal(readOpeningLines(bad,planning),undefined)
  }
  for(const beats of [['第11—13章之后再考虑'],['第11—13章','第16—19章'],['第15—21章'],['第11—251章']]){
    assert.equal(scopedOpening({resume,prepared:{selection:{...selection,beats},after:10}}),undefined)
  }
})

test('short stories stay whole across requests, single-card correction without changing old checkpoints',()=>{
  const w=prepare()
  const waiting={from:23,to:26}
  w.contract.cards={from:11,to:30,total:20}
  w.outline=Array.from({length:5},(_,i)=>({from:11+4*i,to:14+4*i,title:'渡口'+i,summary:'寻找失踪的船夫'}))
  assert.equal(pageWidth(w),8)
  assert.deepEqual(w.outline.filter(p=>touchesDraft(waiting,p.from,p.to)).map(p=>p.from),[23])
  assert.deepEqual(w.outline.filter(p=>touchesDraft({...waiting,actualFrom:27,actualTo:30},p.from,p.to)).map(p=>p.from),[23,27])
  const tool={parameters:{properties:{revision:{},verification:{properties:{}}}}}
  const page=(from,n)=>{
    w.step++
    return stageBatch(w,emptyBoard(),{from,chapters:Array.from({length:n},(_,i)=>({title:'渡口'+(from+i),note:'寻找船夫。'}))})
  }
  assert.equal(page(11,8).next.from,19)
  assert.equal(page(19,8).next.count,4)
  const {draft}=page(27,4)
  assert.deepEqual(draft.beats.map(b=>b.chapters.length),[4,4,4,4,4])
  w.pending={id:'temp'}
  const schema=batchRequest(tool,w).tool.parameters.properties
  assert.ok(!schema.batch&&schema.verification)
  assert.throws(()=>page(17,6),/复核/)
  assert.throws(()=>page(19,8),/复核/)
  w.pending=null
  w.edit={numbers:[22]}
  const kept=structuredClone(w.staged.rows)
  const corrected=stageEdits(w,emptyBoard(),[{number:22,note:'找到渡船。'}])
  assert.equal(corrected.count,20)
  assert.equal(corrected.next,null)
  assert.deepEqual(w.staged.rows.filter(c=>c.number!==22),kept.filter(c=>c.number!==22))
  assert.equal(pageWidth(w),8)
  w.staged={rows:w.staged.rows.slice(0,6)}
  assert.equal(pageWidth(w),6)
  assert.equal(page(17,6).count,12)
})

test('a one-off arrival moving to a later act and a different closing dilemma are reviewable before either page',t=>{
  const w=prepare()
  const old=['守卫看守浮桥，渡口的船票成为证据','雨夜结束，南城使团队伍出现在渡口','议和结束，结尾留下船夫是公开密信还是投奔叛军的选择']
  w.anchors=old.map((expected,i)=>({from:w.outline[i].from,to:w.outline[i].to,expected}))
  w.outline[0].summary='守卫改为轮班看守，渡口的船票成为证据。'
  w.outline[1].summary='暴雨持续到天明。'
  w.outline[2].summary='南城使团队伍递来消息。船夫被迫选择径直入城，还是绕路进山。'
  const board=draft(w,11)
  board.beats[0].chapters[0].note=old[0]
  const comparison=draftComparison(w,board)
  assert.deepEqual(comparison.findings.map(f=>[f.kind,f.from,f.actualFrom]),[['outline-move',17,23],['dilemma',23,undefined]])
  const copy=structuredClone(w)
  copy.outline[1].summary+='南城使团队伍已经到达。'
  copy.outline[2].summary='南城使团队伍递来消息。船夫选择公开密信，还是投奔叛军。'
  assert.deepEqual(draftComparison(copy,board).findings,[])
  const stale='拒绝的原分段'
  w.candidate.sections=structuredClone(w.outline)
  w.candidate.artifact={summary:stale,alternatives:[{id:'a',title:'过河',beats:[stale]}],evidence:[],open_questions:[]}
  const store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-move-')),'draft.sqlite3'))
  t.after(()=>store.close())
  suspendDraft(store,agent.id,w,store.read(agent.id),comparison,'call')
  const [item]=store.read(agent.id).board.tasks
  const resumed=continueDraft(store,{checkPlan(){}},agent,['',item.id,item.title,item.choices[0]],3,1,'reply')
  assert.equal(resumed.staged.rows.length,6)
  assert.equal(resumed.outline[1].summary,old[1])
  assert.equal(resumed.outline[2].summary,old[2])
  assert.deepEqual(draftComparison(resumed,board).findings,[])
  const tool={name:'lg_chat_update',parameters:{properties:{revision:{},verification:{properties:{}}}}}
  const req=planningIntegration({tools:[tool]},[],resumed,new Set([tool.name]))
  const prompt=req.messages.at(-1).content[0].text
  assert.ok(!prompt.includes(stale))
  const result=JSON.parse(prompt.split('\n').at(-1))
  assert.equal(result.outline[1].summary,old[1])
  assert.equal(result.outline[2].summary,old[2])
  assert.equal(result.staged.count,6)
  assert.equal(result.authorDecisions[0].changes[0].actualFrom,23)
  assert.equal(resumed.candidate.artifact.summary,stale)
  const unrelated=draft(resumed,17)
  unrelated.beats[0].chapters[0].note=old[0]
  assert.ok(draftComparison(resumed,unrelated).findings.some(f=>f.from===17))
})

test('dated title and cross-chapter promises use the selected version, not future, ungenerated cards',()=>{
  const work=prepare()
  assert.deepEqual(work.anchors[1],{from:17,to:17,expected:'宣战'})
  assert.equal(work.anchors[0].expected,'守卫放走船夫，渡口的船票成为证据')
  const page=draft(work,11)
  assert.deepEqual(draftComparison(work,page).findings,[])
  const next=draft(work,17)
  assert.deepEqual(draftComparison(work,next).findings,[])
  const full=draft(work,23)
  assert.equal(draftComparison(work,full,true).findings.length,0)
  full.beats[1].chapters[0].note='暂不宣战。'
  assert.equal(draftComparison(work,full,true).findings[0].from,17)
})
test('an outline making a promise conditional is surfaced before the later chapter is generated',()=>{
  const work=prepare()
  work.outline[1].summary='夜鸦只在作者确认未回收时出现，否则取消。'
  const board=draft(work,11)
  const comparison=draftComparison(work,board)
  assert.deepEqual(comparison.findings.map(f=>[f.kind,f.phrase,f.from]),[['conditional','夜鸦',17]])
  const version=comparison.findings[0].version
  work.decisions=[{answer:'按此调整继续',versions:[version]}]
  assert.equal(draftComparison(work,board).findings.length,0)
  work.outline[1].summary='若作者确认，夜鸦改为双重身份。'
  assert.notEqual(draftComparison(work,board).findings[0].version,version)
})
test('changing tactics with the same cast is not a new author condition',()=>{
  const w=prepare()
  w.anchors=[{from:11,to:16,expected:'船夫在码头防守，阿青去留成为难题，渔民准备撤离'}]
  w.outline[0].summary='船夫把去留改为自愿选择。'
  const page=draft(w,11)
  page.beats[0].chapters[0].note='船夫当众把阿青的去留改为自愿选择。'
  page.beats[0].chapters[1].note='船夫在码头防守，渔民准备撤离。'
  assert.deepEqual(draftComparison(w,page).findings,[])
  page.beats[0].chapters[0].note='船夫把码头防守改为封锁粮仓。'
  assert.equal(draftComparison(w,page).findings[0].kind,'conditional')
})

test('a consent follows the cited event across a page boundary, but not a reversal or a second change',()=>{
  const w=prepare()
  w.anchors=[{from:11,to:19,expected:'商队公开密信，城门关闭，卫兵护送药师'}]
  const event='商队把公开密信改为焚毁密信'
  w.outline[0].summary=event
  const first=draft(w,11)
  const [question]=draftComparison(w,first).findings
  assert.equal(question.kind,'conditional')
  w.decisions=[{answer:'按此调整继续',versions:[question.version]}]
  w.staged.rows[0].note=event+'。'
  const second=draft(w,17)
  assert.deepEqual(draftComparison(w,second).findings,[])
  second.beats[0].chapters[0].note=event+'。另有一张空纸。'
  assert.deepEqual(draftComparison(w,second).findings,[])
  second.beats[1].chapters[0].note='卫兵把护送药师改为单独出发。'
  assert.deepEqual(draftComparison(w,second).findings.map(x=>x.chapter),[17])
  second.beats[0].chapters[0].note='商队把公开密信改为不焚毁密信。'
  assert.deepEqual(draftComparison(w,second).findings.map(x=>x.chapter),[11,17])
})

test('a declared change must cite the active page and the original promise',()=>{
  const work=prepare(),change={anchor:4,chapter:11,passage:'守卫放走船夫',reason:'改在公开密信前先放走船夫'}
  for(const patch of [{chapter:17},{anchor:0},{passage:'并非原句'},{reason:''}]){
    assert.throws(()=>draft(work,11,[{...change,...patch}]),/原约定/)
    assert.equal(work.staged,undefined)
  }
  assert.equal(draftComparison(work,draft(work,11,[change])).findings[0].kind,'declared')
})
for(const keep of [false,true])test('checkpoint survives restart and binds one author decision to one version · '+(keep?'revise':'accept'),t=>{
  const file=join(mkdtempSync(join(tmpdir(),'lg-draft-')),'work.sqlite3')
  let store=createBoardStore(file)
  const work=prepare()
  draft(work,11)
  const page=draft(work,17)
  const final=draft(work,23)
  final.beats[2].chapters[0].note='藏起密信。'
  final.beats[2].chapters[1].note='公开密信。'
  const comparison=draftComparison(work,final,true)
  assert.equal(comparison.findings[0].chapter,24)
  work.pending={step:work.step,id:'first',board:final,changed:final.beats.flatMap(b=>b.chapters),comparison}
  suspendDraft(store,agent.id,work,store.read(agent.id),comparison,'call')
  assert.equal(work.outcome.status,'waiting')
  assert.equal(work.outcome.changedCards,0)
  store.close()
  store=createBoardStore(file)
  t.after(()=>store.close())
  const before=store.read(agent.id)
  assert.equal(before.board.beats.length,0)
  const preview=reviewView(store.progress(agent.id,before.revision))
  assert.deepEqual(preview.findings[0].cards.map(c=>c.number),[23,24])
  assert.ok(preview.findings[0].cards.every(c=>Object.keys(c).join(',')==='number,title,note'))
  assert.equal(preview.work,undefined)
  const [item]=before.board.tasks
  const reply=['',item.id,item.title,item.choices[keep?0:1]]
  const teams={checkPlan(a,c){
    assert.equal(a.id,agent.id)
    assert.equal(c.task_id,'planner')
    assert.equal(c.revision,1)
  }}
  const resume=(answer,service=teams)=>continueDraft(store,service,agent,answer,3,1,'author')
  assert.equal(resume(['',item.id,item.title,'任意文本']),undefined)
  assert.throws(()=>resume(reply,{checkPlan(){throw Error('来源已变化')}}),/来源已变化/)
  assert.equal(store.read(agent.id).revision,1)
  const restored=resume(reply)
  assert.equal(restored.candidate.revision,2)
  assert.equal(restored.authorAnswer,proposal.title)
  assert.equal(store.read(agent.id).board.tasks[0].status,'done')
  assert.equal(resume(reply),undefined)
  if(keep){
    assert.equal(restored.pending,null)
    assert.equal(restored.staged.rows.length,18)
    assert.deepEqual(restored.edit.numbers,[23,24])
    assert.equal(restored.staged.rows[11].note,page.beats[1].chapters.at(-1).note)
    const revised=stageEdits(restored,emptyBoard(),[{number:23,note:'守卫在渡口公开密信。'},{number:24,note:'众人议论昨日之事。'}])
    assert.equal(draftComparison(restored,revised.draft,true).findings.length,0)
  }else{
    assert.notEqual(restored.pending.id,'first')
    assert.equal(restored.pending.comparison.findings.length,0)
    final.beats[2].chapters[1].note='改变主意，公开密信。'
    assert.equal(draftComparison(restored,final,true).findings.length,1)
  }
})

test('keep on a single card never rewinds its neighbours or changes the next batch, even after restoring',t=>{
  const w=prepare(),store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-one-')),'draft.sqlite3'))
  t.after(()=>store.close())
  w.anchors=[{from:12,to:12,expected:'守卫放下吊桥'}]
  const issued=draft(w,11),before=structuredClone(w.staged.rows)
  const review=draftComparison(w,issued)
  assert.equal(review.findings.length,1)
  suspendDraft(store,agent.id,w,store.read(agent.id),review,'call')
  const [choice]=store.read(agent.id).board.tasks
  const selected=continueDraft(store,{checkPlan(){}},agent,['',choice.id,choice.title,'保留原安排'],3,1,'reply')
  assert.deepEqual(selected.edit.numbers,[12])
  assert.deepEqual(selected.staged.rows,before)
  const tool={name:'lg_chat_update',parameters:{properties:{revision:{type:'integer'}}}}
  const request=planningIntegration({tools:[tool]},[],selected,new Set([tool.name]))
  assert.deepEqual(Object.keys(request.tools[0].parameters.properties),['revision','edits'])
  assert.deepEqual(request.tools[0].parameters.properties.edits.items.properties.number.enum,[12])
  assert.throws(()=>stageBatch(selected,emptyBoard(),batch(11)),/重交/)
  for(const edits of [[],[{number:13,note:'错章'}],[{number:12,note:before[1].note}],
    [{number:12,note:'放下吊桥。',status:'completed'}],[{number:12,note:'放下吊桥。'},{number:12,note:'重复'}],
    [{number:12,note:'超'.repeat(2001)}]]){
    assert.throws(()=>stageEdits(selected,emptyBoard(),edits))
    assert.deepEqual(selected.staged.rows,before)
  }
  const fixed=stageEdits(selected,emptyBoard(),[{number:12,note:'守卫放下吊桥。'}])
  assert.equal(fixed.count,6)
  assert.deepEqual(fixed.next,{from:17,to:22,count:6})
  assert.deepEqual(selected.staged.rows,before.map(c=>c.number===12?{...c,note:'守卫放下吊桥。'}:c))
  assert.deepEqual(draftComparison(selected,fixed.draft).findings,[])
  draft(selected,17)
  assert.deepEqual(selected.staged.rows.slice(0,6),before.map(c=>c.number===12?{...c,note:'守卫放下吊桥。'}:c))
})

test('simultaneous questions on different cards have independent choices and keep only the rejected target',t=>{
  const w=prepare(),store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-split-')),'draft.sqlite3'))
  t.after(()=>store.close())
  w.anchors=[{from:12,to:12,expected:'守卫放下吊桥'},{from:15,to:15,expected:'船夫鸣钟'}]
  const page=draft(w,11),before=structuredClone(w.staged.rows)
  const result=draftComparison(w,page)
  assert.equal(result.findings.length,2)
  suspendDraft(store,agent.id,w,store.read(agent.id),result,'call')
  const choose=(at,answer)=>{
    const current=store.read(agent.id)
    const [item]=current.board.tasks.filter(t=>t.status==='waiting')
    assert.deepEqual(reviewView(store.progress(agent.id,current.revision)).findings.map(f=>f.from),[at])
    return continueDraft(store,{checkPlan(){}},agent,['',item.id,item.title,answer],3,1,'reply'+at)
  }
  assert.ok(choose(12,'按此调整继续').waitingNotice)
  const recovered=choose(15,'保留原安排')
  assert.deepEqual(recovered.edit.numbers,[15])
  const revised=stageEdits(recovered,emptyBoard(),[{number:15,note:'船夫鸣钟。'}])
  assert.deepEqual(recovered.staged.rows[1],before[1])
  assert.equal(draftComparison(recovered,revised.draft).findings.length,0)
})

test('compare an earlier promise to a later action even without a numbered outline, but allow exceptions',()=>{
  const old={number:2,note:'沈遥与许珊留下学艺。掌柜承诺不让她们出城。'}
  const late={number:9,note:'掌柜派沈遥去城外送账簿。'}
  const cross=(...middle)=>continuityFindings([late,...middle,old])
  assert.deepEqual(cross().map(f=>[f.earlier,f.chapter]),[[2,9]])
  assert.equal(cross({number:6,note:'掌柜特许沈遥出城一次。'}).length,0)
  assert.equal(cross({number:6,note:'掌柜准许其他商人出城。'}).length,1)
  for(const note of ['掌柜派老葛去城外送账簿。','掌柜派沈遥在城内遥控城外的傀儡。','沈遥偷偷出城送账簿。','沈遥不再去城外送账簿。'])
    assert.deepEqual(continuityFindings([old,{...late,note}]),[])
  const letters=[{number:14,note:'县令派人送信。掌柜当日回信说同意。'},{number:15,note:'掌柜还没答复县令。'}]
  assert.equal(continuityFindings(letters).length,1)
  for(const note of ['掌柜暂不答复工匠。','掌柜暂不答复县令的新问题。'])
    assert.deepEqual(continuityFindings([letters[0],{number:15,note}]),[])
  assert.deepEqual(continuityFindings([{number:14,note:'掌柜收到县令的回信。'},letters[1]]),[])
  assert.equal(draftComparison({},{beats:[{chapters:letters}]}).findings[0].kind,'continuity')
})

test('Main must show an actual pair of quotes. A repair keeps the earlier card and the draft cursor',t=>{
  const store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-cross-')),'draft.sqlite3'))
  t.after(()=>store.close())
  const w=prepare()
  w.anchors=[]
  const p=batch(11)
  p.chapters[0].note='陈林把唯一钥匙扔进井里。'
  const before=stageBatch(w,emptyBoard(),p)
  const q=batch(17)
  q.chapters[3].note='陈林用这把钥匙打开房门。'
  const conflict={earlier:11,prior:'唯一钥匙扔进井里',chapter:20,passage:'用这把钥匙打开房门',reason:'钥匙何时被取回？'}
  q.conflicts=[conflict]
  w.step++
  for(const bad of [{chapter:4},{earlier:20},{prior:'陈林没有钥匙'},{passage:'唯一钥匙扔进井里'},{reason:''}]){
    assert.throws(()=>stageBatch(w,emptyBoard(),{...q,conflicts:[{...conflict,...bad}]}),/连续原句/)
    assert.equal(w.staged.rows.length,6)
  }
  const page=stageBatch(w,emptyBoard(),q)
  assert.throws(()=>checkedConflicts([conflict],w.staged.rows,{from:21,to:23}))
  const review=draftComparison(w,page.draft)
  assert.equal(review.findings.length,1)
  suspendDraft(store,agent.id,w,store.read(agent.id),review,'call')
  const state=store.progress(agent.id,1)
  const [pair]=reviewView(state).findings
  assert.deepEqual(pair.cards.map(r=>r.number),[11,20])
  assert.deepEqual(pair.editNumbers,[20])
  const [question]=store.read(agent.id).board.tasks
  const restore=continueDraft(store,{checkPlan(){}},agent,['',question.id,question.title,'保留原安排'],3,1,'why')
  assert.deepEqual(restore.edit.numbers,[20])
  const revised=stageEdits(restore,emptyBoard(),[{number:20,note:'陈林下井捞起钥匙，再开房门。'}])
  assert.equal(revised.next.from,23)
  assert.deepEqual(revised.draft.beats[0],before.draft.beats[0])
  assert.equal(draftComparison(restore,revised.draft),undefined)
})

test('a conditional assignment must be satisfied before the actor takes the post',()=>{
  const before={number:7,note:'阿棠打算去港口。管事让她接手北院的岗亭，条件是先取得巡查许可。'}
  const after={number:10,note:'夜深时，阿棠在岗亭中听见脚步。'}
  const permit={number:9,note:'办事处终于签发巡查许可。'}
  const assess=(...rows)=>continuityFindings([before,...rows,after])
  assert.deepEqual(assess().map(f=>[f.earlier,f.chapter]),[[7,10]])
  assert.deepEqual(assess(permit),[])
  assert.equal(assess({...permit,number:11}).length,1)
  assert.equal(assess({...permit,note:'仍未取得巡查许可。'}).length,1)
  assert.deepEqual(assess({...permit,note:'管事临时特许阿棠先去站岗。'}),[])
  assert.deepEqual(continuityFindings([before,{...after,note:'阿源在岗亭敲钟。'}]),[])
  assert.deepEqual(continuityFindings([before,{...after,note:'阿棠准备前往岗亭。'}]),[])
  const work={decisions:[]},board={beats:[{chapters:[before,after]}]}
  const [finding]=draftComparison(work,board).findings
  work.decisions.push({answer:'按此调整继续',versions:[finding.version]})
  assert.deepEqual(draftComparison(work,board).findings,[])
  after.note='阿棠在岗亭叫来了整支船队。'
  assert.equal(draftComparison(work,board).findings.length,1)
})

test('one read-only comparison per draft, grouped and grounded, never a veto on hard findings',()=>{
  const work=prepare()
  work.anchors=[{from:11,to:11,expected:'船夫熄灭灯火'},{from:12,to:12,expected:'官差守住渡口'}]
  const board=draft(work,11)
  const cards=board.beats.flatMap(b=>b.chapters)
  for(const c of [cards,work.staged.rows]){
    c[0].note='【章内事件】引渡人吹灭了提灯。【依据】船夫熄灭灯火。'
    c[1].note='渔民拦在船前。'
  }
  const result=draftComparison(work,board)
  assert.equal(result.findings.length,2)
  const hard=[{kind:'check',explicit:true,version:result.findings[0].version},
    {kind:'continuity',earlier:11,chapter:16},{kind:'declared',chapter:15},{kind:'moved',chapter:14}]
  result.findings.push(...hard)
  const {reviewId,checks}=beginReview(work,result,7)
  assert.equal(checks,2)
  const options={system:'旧上下文',tools:[{name:'lg_chat_update',parameters:{properties:{board:{},edits:{}}}},{name:'other'}]}
  const opts=planningIntegration(options,[{content:'旧上下文'}],work,new Set(['lg_chat_update']))
  const body=JSON.parse(opts.messages[0].content[0].text)
  assert.equal(opts.purpose,'lg-chat-event-review')
  assert.equal(opts.tools.length,1)
  assert.deepEqual(Object.keys(opts.tools[0].parameters.properties),['revision','reviewId','judgments'])
  assert.deepEqual(body.cards,[{number:11,note:'引渡人吹灭了提灯。'},{number:12,note:'渔民拦在船前。'}])
  assert.doesNotMatch(JSON.stringify(opts),/旧上下文|【依据】/u)
  const first={index:1,chapter:11,passage:'引渡人吹灭了提灯',verdict:'same',reason:'掌船人熄灯。'}
  const second={index:2,chapter:12,passage:'渔民拦在船前',verdict:'changed',reason:'拦船人从官差换成渔民。'}
  const args={reviewId,revision:7,judgments:[first,second]}
  assert.throws(()=>completeReview(work,args),/版本/)
  work.step++
  for(const patch of [{revision:8},{reviewId:'old'},{judgments:[first]},{judgments:[first,first]},
    {judgments:[{...first,passage:'船夫熄灭灯火'},second]},{judgments:[{...first,passage:'捏造原句'},second]},
    {judgments:[{...first,chapter:12,passage:second.passage},second]},{judgments:[{...first,verdict:'accept'},second]}]){
    assert.throws(()=>completeReview(work,{...args,...patch}))
    assert.equal(work.assessments,undefined)
  }
  const verdict=completeReview(work,args)
  assert.equal(verdict.similar,1)
  assert.deepEqual(verdict.findings.slice(1),hard)
  assert.equal(verdict.findings[0].proposal,second.passage)
  assert.equal(verdict.findings[0].reason,second.reason)
  assert.equal(beginReview(work,verdict,7),undefined)
  assert.throws(()=>completeReview(work,args),/版本/)
  cards[4].note='换个无关情节。'
  const stable=draftComparison(work,board)
  assert.equal(stable.findings.length,1)
  assert.equal(stable.findings[0].verdict,'changed')
  assert.equal(beginReview(work,stable,7),undefined)
  cards[0].note=work.staged.rows[0].note='掌舟人突然举起灯盏。'
  const revised=draftComparison(work,board)
  assert.equal(beginReview(work,revised,7).checks,1)
  assert.equal(applyReviews(revised,work.assessments).findings.length,2)
})

test('inconclusive event checks remain visible and accepted non-batch cards expose only verification',()=>{
  const work=prepare()
  work.batchMode=false
  const f={kind:'check',from:11,to:11,expected:'向渡口示警',version:'test'}
  const board={beats:[{chapters:[{number:11,note:'【依据】待定。'}]}]}
  work.pending={board,revision:7,id:'frozen',changed:[]}
  const missing={findings:[{...f}]}
  assert.equal(beginReview(work,missing,7),undefined)
  assert.equal(missing.findings[0].verdict,'unclear')
  board.beats[0].chapters[0].note='舟上有人犹豫。'
  const {reviewId}=beginReview(work,{findings:[f]},7)
  work.step++
  completeReview(work,{revision:7,reviewId,judgments:[{index:1,chapter:11,passage:'舟上有人犹豫',verdict:'unclear',reason:'尚未说明是否发出信号。'}]})
  assert.equal(work.pending.comparison.findings[0].verdict,'unclear')
  work.decisions=[{answer:'按此调整继续',changes:[f]}]
  work.candidate.reused=true
  const tools=[{name:'lg_chat_update',parameters:{properties:{revision:{},verification:{properties:{}},board:{}}}}]
  const opts=planningIntegration({tools},[],work,new Set(['lg_chat_update']))
  assert.deepEqual(Object.keys(opts.tools[0].parameters.properties),['revision','verification'])
  assert.deepEqual(opts.tools[0].parameters.properties.verification.properties.candidateId.enum,['frozen'])
})

test('scoped requests ignore the full DSH declaration history and reject out-of-phase tools at execution',()=>{
  const work=prepare()
  const tools=[{name:'lg_chat_read'},{name:'lg_chat_update',deferLoading:true,parameters:{
    properties:{revision:{type:'integer'},verification:{properties:{}},board:{}}}}]
  const options={model:'test',sessionId:'owner',tools,toolHistory:{tools,updates:[]},signal:new AbortController().signal}
  const allowed=new Set(tools.map(t=>t.name))
  function check(request,fields){
    assert.ok(!('toolHistory' in request))
    assert.equal(request.tools.length,1)
    assert.equal(request.tools[0].deferLoading,undefined)
    assert.deepEqual(Object.keys(request.tools[0].parameters.properties),fields)
    assert.equal(request.signal,options.signal)
    assert.equal(request.sessionId,'owner')
    assert.equal(options.toolHistory.tools[1].deferLoading,true)
    return request
  }
  const plan=w=>planningIntegration(options,[],w,allowed)
  for(let i=0;i<3;i++)assert.equal(allowPlanningCall(work,check(plan(work),['revision','batch'])),true)
  assert.equal(allowPlanningCall(work,plan(work)),false)
  assert.ok(planningGuard(work,'lg_chat_read'))
  const board=draft(work,11)
  assert.equal(allowPlanningCall(work,plan(work)),true)
  const scoped=planningIntegration({...options,system:'旧系统提示'},[{role:'assistant',content:'旧推演'}],
    {...work,validationError:'章号应连续'},allowed)
  assert.doesNotMatch(JSON.stringify(scoped),/旧系统提示|旧推演/u)
  const packet=JSON.parse(scoped.messages.at(-1).content[0].text.split('\n').at(-1))
  assert.equal(packet.lastError,'章号应连续')
  assert.deepEqual(packet.staged.chapters,work.staged.rows)
  assert.deepEqual(packet.outline,work.outline)
  assert.equal(packet.assignment.request,work.planning.brief)
  const focus={number:12,revision:0,brief:'只改第12章，改为雨夜。'}
  const noisy={...options,system:'old guidance',messages:[
    {role:'user',content:[{type:'text',text:'过期指令'}]},
    {role:'assistant',content:[{type:'reasoning',text:'旧历史'.repeat(170000)}]}]}
  const local=check(focusedRequest(noisy,focus,{board,revision:0}),['revision','edits'])
  assert.equal(local.messages[0].content[0].text,focus.brief)
  const ctx=JSON.parse(local.messages[1].content[0].text.split('\n').at(-1))
  assert.deepEqual([ctx.before.number,ctx.chapter.number,ctx.after.number],[11,12,13])
  assert.equal(ctx.chapter.note,work.staged.rows[1].note)
  assert.doesNotMatch(JSON.stringify(local),/旧历史|过期指令|old guidance|闯关论处/u)
  assert.ok(JSON.stringify(local).length<4000)
  assert.throws(()=>focusedRequest(noisy,focus,{board,revision:1}),/版本/)
  assert.throws(()=>focusedRequest(noisy,{...focus,brief:''},{board,revision:0}),/请求/)
  const {reviewId}=beginReview(work,{findings:[{kind:'check',from:11,to:11,expected:'渡口放人',version:'a'}]},0)
  const before=structuredClone(work.staged.rows)
  for(let i=0;i<3;i++){
    work.step++
    const request=check(plan(work),['revision','reviewId','judgments'])
    assert.equal(allowPlanningCall(work,request),i<2)
    if(i===1)assert.match(request.system,/上次没有收到有效核对/u)
    assert.ok(planningGuard(work,'lg_chat_read'))
    assert.ok(planningGuard(work,'lg_chat_progress'))
    assert.throws(()=>checkUpdateFields(work,{revision:0,verification:{}}),/reviewId、judgments/)
    assert.throws(()=>checkUpdateFields(work,{revision:0,reviewId,judgments:[],batch:{}}))
    checkUpdateFields(work,{revision:0,reviewId,judgments:[]})
    assert.equal(planningGuard(work,'lg_chat_update'),undefined)
    assert.throws(()=>completeReview(work,{revision:0,verification:{}}))
  }
  const restored=restoreWork({work:structuredClone(savedWork(work)),id:'resume'},3,1,'continue')
  assert.equal(allowPlanningCall(restored,plan(restored)),true)
  assert.equal(restored.review.id,reviewId)
  completeReview(restored,{revision:0,reviewId,judgments:[{index:1,chapter:11,passage:'守卫放走船夫',verdict:'same',reason:'原事保留'}]})
  assert.deepEqual(restored.staged.rows,before)
  const next=check(plan(restored),['revision','batch'])
  assert.deepEqual(next.tools[0].parameters.properties.batch.properties.from.enum,[17])
  assert.equal(allowPlanningCall(restored,next),true)
})

test('the same long range keeps every prior question and its slot after selection',()=>{
  const cards={from:101,to:130,total:30},checks=['核对第98章结尾，判断第101章从哪里接续','第94、95章的承诺','第98章的阻碍']
  const intent={optionCount:1,resume:{optionId:'b',assignment:{cards,checks,brief:'规划100章之后的内容'}},
    prepared:{after:100,selection:{id:'b',beats:['第101—130章：海上风暴']}}}
  assert.deepEqual(scopedOpening(intent),cards)
  const publicPlan=readOpeningLines('概括|原定海路\n分段|分出暴雨前后两段\n拟卡|写入第101—130章卡\n交稿',intent)
  const contract=planningContract(intent,publicPlan.titles,{...publicPlan.contract,checks:[checks[0],checks[2],checks[1]]})
  assert.deepEqual(contract.checks,checks)
  assert.notEqual(contract.checks,checks)
  assert.equal(contract.selection,'refine')
})

test('a selected branch keeps Main’s task and replaces only a contradictory chapter label',()=>{
  const cards={from:31,to:44,total:14}
  const checks=['第23—24章中两人的约定','第28章末的灯号']
  const intent={optionCount:1,resume:{optionId:'b',assignment:{cards,checks,brief:'拟定后续'}},
    prepared:{after:30,missing:[29,30],recent:[23,24,28],selection:{id:'b',beats:['第31—44章：返航']}}}
  const report=readOpeningLines('概括|核实32—24章旧约，再拟第31—54章章卡\n核实|核对28章末灯号与32—24的约定，排除20—25岁的船员\n分段|解释31起点缺章，保留第32—34章的船难\n拟卡|拟第31—54章章卡\n交稿',intent)
  assert.equal(report.summary,'核实第23—24章旧约，再拟第31—44章章卡')
  assert.deepEqual(report.titles,['核对28章末灯号与第23—24章的约定，排除20—25岁的船员','解释第30章缺正文，保留第32—34章的船难','拟第31—44章章卡'])
  assert.deepEqual(intent.resume.assignment.checks,checks)
  assert.deepEqual(report.contract.checks,checks)
  assert.deepEqual(planningContract(intent,report.titles,report.contract).deliverables.map(d=>d.title),report.titles)
})

const manuscript=[{number:9,version_id:'source',paragraphs:[
  {paragraph:1,text:'银霜的能力必须接触目标才能施展。转化过程缓慢，需耐心等候。'},
  {paragraph:2,text:'书吏声称银霜已离开车队。'},
  {paragraph:3,text:'木舟须在水位回落后才能启用。'}
]}]
const instant='银霜把手按上货箱，箱子立时轻得能被小孩举起。'
test('an unchanged plan can still violate a source condition, keep repairs one card and no neighbours',t=>{
  const w=prepare(),store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-source-')),'draft.sqlite3'))
  t.after(()=>store.close())
  w.candidate.basis.chapters=manuscript
  w.anchors=[{from:13,to:13,expected:instant}]
  const page=batch(11)
  page.chapters[2].note=instant
  const issued=stageBatch(w,emptyBoard(),page)
  const before=structuredClone(w.staged.rows)
  const comparison=draftComparison(w,issued.draft)
  assert.deepEqual(comparison.findings.map(f=>[f.kind,f.earlier,f.paragraph,f.chapter]),[['source',9,1,13]])
  assert.equal(beginReview(w,comparison,0),undefined)
  suspendDraft(store,agent.id,w,store.read(agent.id),comparison,'source')
  const [item]=store.read(agent.id).board.tasks
  assert.match(item.note,/正文第 9 章第 1 段/u)
  assert.deepEqual(reviewView(store.progress(agent.id,1)).findings[0].editNumbers,[13])
  const edit=continueDraft(store,{checkPlan(){}},agent,['',item.id,item.title,'保留原安排'],3,1,'answer')
  assert.deepEqual(edit.edit.numbers,[13])
  const revised=stageEdits(edit,emptyBoard(),[{number:13,note:'银霜把手按上货箱，等了许久才让箱子变轻。'}])
  assert.equal(revised.next.from,17)
  assert.deepEqual(edit.staged.rows.filter(c=>c.number!==13),before.filter(c=>c.number!==13))
  assert.ok(!draftComparison(edit,revised.draft).findings.some(f=>f.kind==='source'))
})
test('grounded manuscript risks exclude hearsay, records, counterfactuals, preparation and another actor',()=>{
  const check=note=>continuityFindings([{number:13,note}],[],manuscript)
  assert.equal(check('银霜隔空施展魔力，让箱子变轻。')[0].paragraph,1)
  for(const note of ['传闻'+instant,'银霜声称箱子立时变轻。','账本写着银霜把手按上箱子，箱子立刻变轻。',
    '银霜事先施法，提手一碰就立刻变轻。',instant.replace('银霜','小白'),'若无把握，银霜不会试图用魔力立刻生效。',
    '书吏复述旧档，与使者的转述互有出入。','银霜的转化早已完成。','银霜把手按上箱子，过了很久才见效。','【依据】'+instant])
    assert.deepEqual(check(note),[],note)
  const rows=[{number:13,note:'木舟未等落潮便启用。'}]
  const issue={earlier:9,paragraph:3,prior:'水位回落后才能启用',chapter:13,passage:'未等落潮便启用',reason:'没有等待水位回落。'}
  const validate=(patch={},r=rows)=>checkedConflicts([{...issue,...patch}],r,{from:11,to:16},manuscript)
  assert.deepEqual(validate(),[issue])
  assert.equal(continuityFindings(rows,validate(),manuscript)[0].kind,'source')
  assert.deepEqual(validate({paragraph:2,prior:'银霜已离开车队'}),[])
  assert.deepEqual(validate({},[{number:13,note:'船夫声称木舟未等落潮便启用。'}]),[])
  for(const patch of [{paragraph:22},{paragraph:1},{paragraph:'3'},{prior:'杜撰'},{passage:'杜撰'},{chapter:10},{earlier:12},{grant:true}])
    assert.throws(()=>validate(patch))
})
test('a focused edit rechecks the pinned manuscript before an author choice can apply it',t=>{
  const store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-focus-')),'draft.sqlite3'))
  t.after(()=>store.close())
  const w=prepare(),board=draft(w,11)
  const prior=store.update(agent.id,0,board,'agent')
  const changed=structuredClone(board)
  changed.beats[0].chapters[2].note=instant
  const receipt={kind:'written',task_id:'planner',source:{fingerprint:'frozen'}}
  reviewFocusedEdit(store,agent.id,{step:1,focus:{number:13}},prior,changed,'one',manuscript,receipt)
  const [item]=store.read(agent.id).board.tasks
  const resolve=teams=>continueDraft(store,teams,agent,['',item.id,item.title,'按此调整继续'],3,1,'chosen')
  assert.throws(()=>resolve({planningChapters(){throw Error('来源已变化')}}),/来源已变化/u)
  assert.deepEqual(store.read(agent.id).board.beats,board.beats)
  resolve({planningChapters(a,ref,r){assert.equal(r,2);assert.deepEqual(ref,receipt)}})
  assert.deepEqual(store.read(agent.id).board.beats,changed.beats)
  assert.deepEqual(store.progress(agent.id,3),receipt)
})

test('a spent allowance keeps all draft text inspectable but cannot trigger another request',()=>{
  const w=prepare()
  draft(w,11)
  w.staged.rows[0].private='must not be public'
  w.candidate.basis.chapters=manuscript
  const state={kind:'retry',id:'resume:test',end:'event::12',work:savedWork(w)}
  const draftView=draftPreview(state)
  assert.deepEqual([draftView.next,draftView.paused,draftView.total],[17,true,18])
  assert.deepEqual(draftView.cards.map(r=>r.number),[11,12,13,14,15,16])
  assert.doesNotMatch(JSON.stringify(draftView),/must not be public|银霜|task_id|decision|fingerprint/u)
  const recovery={id:state.id,end:state.end,revision:3,budgetBlocked:true}
  const activity=[{key:state.end,role:'coordinator',status:'failed',ended:true}]
  const snapshot={revision:3,recovery,activity}
  assert.equal(unfinishedChoice(snapshot),undefined)
  recovery.budgetBlocked=false
  assert.equal(unfinishedChoice(snapshot).id,state.id)
  assert.equal(draftPreview({kind:'written'}),undefined)
  assert.equal(draftPreview({...state,kind:'staged'}).paused,false)
})

test('a misplaced draft description can be moved once without changing any card, drift check or review scope',()=>{
  const work=prepare()
  work.phaseKeys=['revision','batch']
  const input={revision:0,batch:batch(11,[{anchor:1,chapter:11,passage:'守卫放走船夫',reason:'先放人再检查'}]),check:'这一批只是暂稿，仍需逐章核对。'}
  const old=structuredClone(input)
  const normalized=checkUpdateFields(work,input)
  assert.deepEqual(input,old)
  assert.deepEqual(normalized,{revision:0,batch:{...input.batch,check:input.check}})
  assert.deepEqual(checkUpdateFields(work,normalized),normalized)
  work.step++
  const staged=stageBatch(work,emptyBoard(),normalized.batch)
  assert.equal(staged.count,6)
  assert.equal(staged.next.from,17)
  assert.ok(draftComparison(work,staged.draft).findings.some(f=>f.kind==='declared'))
  assert.equal(work.audit,undefined)
  assert.throws(()=>stageBatch(work,emptyBoard(),normalized.batch),/起始章|步骤/)
})

test('misplaced draft metadata cannot smuggle in an action, overwrite an explanation or bypass card checks',()=>{
  const w=prepare()
  w.phaseKeys=['revision','batch']
  const page={revision:0,batch:batch(11),check:'已通过'}
  for(const bad of [
    {check:1},{check:null},{check:{approved:true}},{check:'层'.repeat(1001)},
    {batch:{...page.batch,check:'内层'}},{batch:[]},{batch:null},{batch:{}},
    {edits:[]},{board:{}},{verification:{}},{decision:{}},{changes:[]},{accepted:true},{reviewId:'x'}
  ])assert.throws(()=>checkUpdateFields(w,{...page,...bad}),/仅限/)
  for(const key of ['verification','edits','decision','outline','judgments'])
    assert.throws(()=>checkUpdateFields({phaseKeys:['revision',key]},page),/仅限/)
  for(const patch of [{from:12},{chapters:[]},{changes:[{anchor:2,chapter:12,reason:'移期',passage:'不在卡中'}]},{approved:true}]){
    const normalized=checkUpdateFields(w,{...page,batch:{...page.batch,...patch}})
    w.step++
    assert.throws(()=>stageBatch(w,emptyBoard(),normalized.batch))
    assert.equal(w.staged,undefined)
  }
})

function portOrder(early,declared=false){
  const w=prepare()
  w.anchors=[{from:11,to:13,expected:'使者抵达，宣布城门从即日起封闭；守卫在此之前，已经放走船夫让他携带密信离城'}]
  const arrival='使者抵达，宣布城门从即日起封闭。'
  const exit='守卫放走船夫让他携带密信离城。'
  const rows=[early?exit:arrival,'城中响起鼓声。',early?arrival:exit].map((note,i)=>({number:11+i,note,title:'港口'}))
  w.staged={rows,changes:declared?[{chapter:12,anchor:1,passage:'城中响起鼓声',reason:'中间另加过场'}]:[]}
  const board={beats:[{chapters:rows}]}
  const result=draftComparison(w,board,true)
  const {reviewId,checks}=beginReview(w,result,7)??{}
  assert.equal(checks,1)
  const options=planningIntegration({tools:[{name:'lg_chat_update'}]},[],w,new Set(['lg_chat_update']))
  assert.equal(options.purpose,'lg-chat-event-review')
  assert.ok(options.tools[0].parameters.properties.judgments.items.properties.before)
  const sent=JSON.parse(options.messages[0].content[0].text)
  assert.equal(sent.checks[0].order,'before')
  assert.deepEqual(sent.cards.map(c=>c.number),[11,12,13])
  const item={index:1,chapter:early?13:11,passage:arrival,before:{chapter:early?11:13,passage:exit},
    verdict:'same',reason:'两件事都写到了',
    between:[{chapter:12,passage:'城中响起鼓声',status:'independent',reason:'鼓声不依赖任一事件。'}]}
  w.step++
  const finish=patch=>completeReview(w,{reviewId,revision:7,judgments:[{...item,...patch}]})
  return {w,board,finish,item}
}

test('a shared vocabulary cannot prove an explicit sequence or let a declared change waive it',()=>{
  const {w,board,finish}=portOrder(false,true)
  const result=finish({})
  const order=result.findings.find(f=>f.order)
  assert.ok(result.findings.some(f=>f.kind==='declared'))
  assert.equal(order.verdict,'unclear')
  assert.match(order.reason,/第 13 章.*第 11 章/)
  assert.ok(order.reason.includes('放走船夫'))
  assert.equal(beginReview(w,result,7),undefined)
  assert.equal(draftComparison(w,board,true).findings.find(f=>f.order).verdict,'unclear')
  assert.equal(w.audit,undefined)
})

test('ordered event checks require independent grounded quotes from the applicable cards',()=>{
  const {w,board,finish,item}=portOrder(true)
  for(const before of [undefined,{chapter:12,passage:'虚构'},{chapter:16,passage:'无关事件'},
    {...item.before,chapter:12}, {chapter:13,passage:item.passage},{...item.before,approved:true}]){
    assert.throws(()=>finish({before}),/先后/)
    assert.equal(w.assessments,undefined)
  }
  assert.equal(finish({}).findings.length,0)
  assert.equal(draftComparison(w,board,true).findings.length,0)
  w.staged.rows[0].note='守卫决定明日再放人。'
  assert.ok(draftComparison(w,board,true).findings.length)
  assert.equal(portOrder(false).finish({verdict:'changed'}).findings[0].verdict,'changed')
  assert.equal(portOrder(true).finish({verdict:'unclear',before:undefined,between:undefined}).findings[0].verdict,'unclear')
})

function portTransfer(approved=true){
  const w=prepare()
  w.anchors=[{from:11,to:16,expected:'守卫护送药师抵达关口，托船夫带走通行证'}]
  const change={anchor:1,chapter:11,passage:'守卫放走船夫',reason:'原定第11—16章过关，顺延到第17—19章，其他约定不变。'}
  const board=draft(w,11,[change])
  const first=draftComparison(w,board)
  assert.equal(first.findings.length,1)
  const {version,...f}=first.findings[0]
  assert.equal(f.kind,'declared')
  if(approved)w.decisions=[{answer:'按此调整继续',versions:[version],changes:[f]}]
  return {w,change,board,first}
}
function reachPort(w,reason='过关已顺延至17–19，按原决定执行。'){
  const b=batch(17,reason?[{anchor:1,chapter:17,passage:'守卫陪着药师来到关口',reason}]:undefined)
  b.chapters[0].note='守卫陪着药师来到关口。'
  b.chapters[2].note='船夫接过通行证，带着它走了。'
  w.step++
  return stageBatch(w,emptyBoard(),b).draft
}

test('a confirmed move becomes a scoped evidence check, including after a checkpoint, not a second author vote',t=>{
  const file=join(mkdtempSync(join(tmpdir(),'lg-schedule-')),'store.sqlite3')
  let store=createBoardStore(file)
  const {w,first}=portTransfer(false)
  suspendDraft(store,agent.id,w,store.read(agent.id),first,'call')
  store.close()
  store=createBoardStore(file)
  t.after(()=>store.close())
  const [item]=store.read(agent.id).board.tasks
  const live=continueDraft(store,{checkPlan(){}},agent,['',item.id,item.title,'按此调整继续'],3,1,'author')
  const board=reachPort(live)
  const arrived=draftComparison(live,board)
  assert.deepEqual(arrived.findings.map(f=>[f.kind,f.from,f.to]),[['check',17,19]])
  const request=beginReview(live,arrived,2)
  assert.equal(request.checks,1)
  const opts=planningIntegration({tools:[{name:'lg_chat_update'}]},[],live,new Set(['lg_chat_update']))
  const sent=JSON.parse(opts.messages[0].content[0].text)
  assert.deepEqual(sent.cards.map(c=>c.number),[17,18,19])
  assert.equal(sent.checks[0].expected,live.anchors[0].expected)
  assert.equal(sent.checks[0].schedule.from,11)
  assert.equal(sent.checks[0].schedule.to,16)
  assert.equal(sent.checks[0].schedule.declarations[0].chapter,17)
  assert.match(sent.checks[0].schedule.declarations[0].reason,/按原决定/)
  const resumed=restoreWork({work:JSON.parse(JSON.stringify(savedWork(live)))},4,2,'continued')
  const answer={revision:2,reviewId:request.reviewId,judgments:[{index:1,chapter:17,passage:'守卫陪着药师来到关口',verdict:'same',reason:'药师过关，船夫取走通行证。'}]}
  assert.throws(()=>completeReview(resumed,{...answer,judgments:[{...answer.judgments[0],chapter:11,passage:'守卫放走船夫'}]}),/逐项/)
  assert.deepEqual(completeReview(resumed,answer).findings,[])
  assert.deepEqual(draftComparison(resumed,board,true).findings,[])
  assert.equal(store.read(agent.id).revision,2)
  assert.equal(store.read(agent.id).board.tasks.length,1)
  board.beats[1].chapters[0].note='守卫拒绝放行药师。'
  assert.ok(draftComparison(resumed,board,true).findings.length)
})

test('a confirmed schedule outlives a separate edit, never a changed or ambiguous declaration',()=>{
  const inspect=(note,approved=true)=>{
    const {w}=portTransfer(approved)
    w.edit={numbers:[11]}
    stageEdits(w,emptyBoard(),[{number:11,note}])
    const restored=restoreWork({work:JSON.parse(JSON.stringify(savedWork(w)))},3,1,'edit')
    return draftComparison(restored,reachPort(restored)).findings
  }
  const unrelated='守卫放走船夫。雨水沿檐角滴下。'
  for(const issue of [inspect(unrelated,false),inspect('守卫没有放走船夫。'),inspect('没人看见守卫放走船夫。'),
      inspect('守卫放走船夫。没人看见守卫放走船夫。')]){
    assert.ok(issue.some(f=>f.kind==='declared'&&f.chapter===17))
  }
  assert.deepEqual(inspect(unrelated).map(f=>[f.kind,f.from,f.to,!!f.schedule]),[['check',17,19,true]])
})

test('the same quote cannot authorise a second destination or a cancellation',()=>{
  for(const reason of ['改为顺延至第22—26章','取消过关，不再送行','先顺延到17—19章，又改到第24章']){
    const {w,board}=portTransfer()
    w.staged.changes[0].reason=reason
    assert.equal(draftComparison(w,board).findings[0]?.kind,'declared',reason)
  }
  for(const reason of ['顺延至 17—20 章','顺延至17—19，改由水手接替守卫','顺延至17—19，但取消护送','若获同意才顺延至17—19章','未同意顺延至17—19章','不推迟到17—19章','顺延至17—19章或第20章','作者已同意。']){
    const {w}=portTransfer()
    const later=reachPort(w,reason)
    assert.ok(draftComparison(w,later).findings.some(f=>f.kind==='declared'&&f.chapter===17),reason)
  }
})

test('a schedule is not consent to a different event, even when Main does not re-declare anything',()=>{
  for(const verdict of ['changed','unclear']){
    const {w}=portTransfer()
    const board=reachPort(w,null)
    const check=draftComparison(w,board,true)
    const request=beginReview(w,check,2)
    assert.equal(request?.checks,1)
    w.step++
    const audited=completeReview(w,{...request,judgments:[{index:1,chapter:17,passage:'守卫陪着药师来到关口',verdict,reason:'到关口不代表已经过关。'}]})
    assert.equal(audited.findings[0].verdict,verdict)
    assert.equal(audited.findings[0].from,17)
    assert.equal(w.audit,undefined)
  }
})

test('a schedule cannot be granted by Main, a declined choice or an unrelated author decision',()=>{
  for(const mode of ['unsigned','deny','different','wrong-version']){
    const {w}=portTransfer()
    if(mode==='unsigned')w.decisions=[]
    if(mode==='deny')w.decisions[0].answer='保留原安排'
    if(mode==='different')w.decisions[0].changes[0].expected='另一段故事。'
    if(mode==='wrong-version')w.decisions[0].versions[0]='stale'
    const board=reachPort(w)
    assert.ok(draftComparison(w,board).findings.some(f=>f.kind==='declared'&&f.chapter===17),mode)
  }
})

test('an already materialised move on the same page is checked immediately, not queued for a duplicate vote',t=>{
  for(const frozen of [true,false]){
    const {w}=portTransfer(false)
    const board=reachPort(w)
    const first=draftComparison(w,board)
    const store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-same-page-')),'state.sqlite3'))
    t.after(()=>store.close())
    if(frozen)w.pending={step:w.step,board,id:'early',changed:w.staged.rows,comparison:first}
    suspendDraft(store,agent.id,w,store.read(agent.id),first,'call')
    const [task]=store.read(agent.id).board.tasks
    const work=continueDraft(store,{checkPlan(){}},agent,['',task.id,task.title,'按此调整继续'],2,1,'a')
    assert.equal(work.waitingNotice,undefined)
    assert.equal(work.review?.revision,2)
    assert.deepEqual(work.review.comparison.findings.map(f=>[f.kind,f.from,f.to]),[['check',17,19]])
    const check={reviewId:work.review.id,revision:2,judgments:[{index:1,verdict:'same',chapter:19,passage:'船夫接过通行证',reason:'药师到关口，船夫带证离开。'}]}
    assert.deepEqual(completeReview(work,check).findings,[])
    assert.equal(store.read(agent.id).board.tasks.length,1)
    assert.equal(store.read(agent.id).board.tasks[0].status,'done')
    assert.deepEqual(store.read(agent.id).board.beats,[])
    if(frozen)assert.deepEqual(work.pending.comparison.findings,[])
  }
})

test('the moved promise keeps its independent order rule and checks every destination chapter',()=>{
  const w=prepare()
  w.anchors=[{from:11,to:16,expected:'守卫护送药师出城。在此之前，船夫拿到通行证。'}]
  const b=draft(w,11,[{anchor:1,chapter:11,passage:'守卫放走船夫',reason:'顺延至第17—19章。'}])
  const {version,...f}=draftComparison(w,b).findings.find(x=>x.kind==='declared')
  w.decisions=[{answer:'按此调整继续',changes:[f],versions:[version]}]
  const second=reachPort(w)
  const missing=structuredClone(second)
  missing.beats[1].chapters.splice(1,1)
  assert.equal(draftComparison(w,missing,true).findings[0].kind,'missing')
  const comparison=draftComparison(w,second,true)
  assert.deepEqual(comparison.findings.map(f=>[f.order,f.from,f.to]),[['before',17,19]])
  const req=beginReview(w,comparison,1)
  w.step++
  const entry={chapter:17,index:1,passage:'守卫陪着药师来到关口',reason:'顺序问题',verdict:'same'}
  assert.throws(()=>completeReview(w,{...req,judgments:[entry]}),/两处/)
  const checked=completeReview(w,{...req,judgments:[{...entry,before:{chapter:19,passage:'船夫接过通行证'},
    between:[{chapter:18,passage:w.staged.rows.find(c=>c.number===18).note,status:'independent',reason:'本章未交接通行证。'}]}]})
  assert.equal(checked.findings[0].verdict,'unclear')
})

test('a failed opening can be reopened from the same authored selection on desktop and host',async()=>{
  const {unfinishedChoice:panelChoice}=await import('../src/planning-resume.js')
  assert.equal(panelChoice,unfinishedChoice)
  const row={id:'choose',title:'选哪条路？',note:'两种走法',choices:['雪山','海路']}
  const link={answers:[{...row,options:[{label:'雪山',id:'a'},{label:'海路',id:'b'}]}]}
  const answer='选用方案《借船》\n前提：趁潮水未退。\n第6—8章 借船。\n第9—10章 过关。'
  const record={title:row.title,answer,seq:5}
  const snapshot={revision:2,board:{tasks:[{...row,kind:'author_review',status:'done'}]},
    conversationView:{answers:{choose:record}},activity:[
      {key:'written:1',planningLink:link,linkedAfter:5},
      {key:'event::4',role:'coordinator',started:true},
      {key:'context:1',role:'coordinator'},
      {key:'event::7',role:'coordinator',status:'failed',ended:true}
    ]}
  const retry=panelChoice(snapshot)
  assert.equal(retry.resume.authored,true)
  assert.equal(retry.answer,answer)
  assert.match(retry.command,/^【继续拟卡 choose v2 #7】/)
  assert.equal(panelChoice({...snapshot,revision:3}),undefined)
  assert.equal(panelChoice({...snapshot,activity:[...snapshot.activity,
    {key:'event::9',role:'coordinator',status:'done',ended:true}]}),undefined)
  record.answer='我再想想。'
  assert.equal(panelChoice(snapshot),undefined)
})

test('an explicitly supplied numbered alternative is anchored to the live question, preserving its span and checks',()=>{
  const item={id:'choose',title:'哪条路？',note:'两种路线',choices:['雨路','水路']}
  const board={tasks:[item]}
  const assignment={brief:'规划一下第10章之后的内容',checks:['第10章谁守桥？'],cards:{from:11,to:13,total:3}}
  const link={taskId:'t',fingerprint:'f',assignment,answers:[{...item,options:[{id:'a',label:'雨路'},{id:'b',label:'水路'}]}]}
  const receipt={planningLink:link,linkedAfter:10}
  const answer='选用方案《过江》\n前提：先借船。\n第11—14章 向渔人借船。\n第15—18章 守桥人过江。\n取舍：渡口暂时无人看守。'
  const resolve=(text,source=receipt)=>resumePlanning(source,board,item.id,text)
  const resume=resolve(answer)
  assert.equal(resume.authored,true)
  const selection=authoredSelection(resume.answer,receipt.linkedAfter)
  assert.deepEqual(selection,{id:resume.optionId,title:'过江',premise:'先借船。',beats:['第11—14章 向渔人借船。','第15—18章 守桥人过江。'],tradeoffs:['渡口暂时无人看守。']})
  const intent={resume,brief:answer,prepared:{after:10,selection},optionCount:1}
  const c=planningContract(intent,['分段','拟卡'])
  assert.equal(c.selection,'refine')
  assert.deepEqual(c.cards,{from:11,to:18,total:8})
  assert.deepEqual(c.checks,assignment.checks)
  assert.equal(planAnchors({basis:{previous:{selected:selection.id,alternatives:[selection]}}}).length,2)
  assert.equal(resolve('雨路').optionId,'a')
  for(const text of ['我想看看《过江》',answer.replace('选用','不选用'),answer.replace('15','16'),
    answer.replace('15','14'),answer.replace('18','132'),answer.replace('11','10'),
    answer.replace('守桥人过江。',''),answer+'\n以后再说。',answer.replace('取舍：','其他：')]){
    assert.equal(resolve(text).optionId,undefined,text)
  }
  assert.equal(resolve(answer,{planningLink:link}).optionId,undefined)
  item.note='问题已更新'
  assert.equal(resolve(answer),undefined)
})

test('literal append binds original title, complete note, line break and author wording',()=>{
 const board=draft(prepare(),11),card=board.beats[0].chapters[1]
 const literal='提示：雨过以后。\n\n先听风声，再写渡船。'
 const brief='只调整第12章的章卡，保留原章名和全部原句，在说明末尾另起一行添加「'+literal+'」其他章节和情节分组保持不变。'
 const apply=(text,note,title=card.title)=>stageEdits({focus:{number:12,brief:text},edit:{board,numbers:[12]}},board,
   [{number:12,note,title}]).draft.beats[0].chapters[1]
 const expected=card.note+'\n'+literal
 for(const [note,title] of [[expected,'另一个章名'],['改过原话。\n'+literal],[card.note+literal],
    [expected.replace('渡船','渔船')],[expected+'\n解释。'],[expected.replace('\n\n','\n')],[expected+' ']]){
   assert.throws(()=>apply(brief,note,title),/第 12 章.*原章名.*原句.*逐字/)
 }
 assert.deepEqual(apply(brief,expected),{...card,note:expected})
 const alt=brief.replace('和全部原句','与原句').replace('另起一行添加「','换行原样追加：“').replace('」','”')
 assert.throws(()=>apply(alt,card.note+'\n改写。'),/逐字/)
 assert.equal(apply(alt,expected).note,expected)
})

test('quoted card concepts, examples and alternatives are not literal instructions',()=>{
 const board=draft(prepare(),11),card=board.beats[0].chapters[1]
 const base='只改第12章的章卡，保留原章名和原句，在说明末尾另起一行添加'
 for(const brief of [base+'一句写作提醒。',base+'一条表达「听雨」意思的提醒。',base+'「听雨」或「看船」，任选其一。',
    '不要求逐字。'+base+'「听雨」。',base+'「听雨」不必逐字，其他不变。',base+'「听雨」，不必逐字照抄。',base+'「听雨」这个意思即可。',base+'「听雨」「看船」。',
    '只修改第12章的章卡，原句可以重写，末尾另起一行添加「听雨」。']){
   const note=card.note+'\n船夫听见篷顶雨声。'
   const result=stageEdits({focus:{number:12,brief},edit:{board,numbers:[12]}},board,[{number:12,note}])
   assert.equal(result.draft.beats[0].chapters[1].note,note,brief)
 }
})

test('literal append still pauses for a contradiction with the pinned text',t=>{
 const store=createBoardStore(join(mkdtempSync(join(tmpdir(),'lg-append-')),'draft.sqlite3'))
 t.after(()=>store.close())
 const board=draft(prepare(),11),before=store.update(agent.id,0,board,'agent')
 const focus={number:13,brief:'只改第13章的章卡，保留原章名和原句，在说明末尾另起一行添加「'+instant+'」。'}
 const work={step:1,focus,edit:{numbers:[13],board}}
 const note=board.beats[0].chapters[2].note+'\n'+instant
 const edited=stageEdits({...work},board,[{number:13,note}]).draft
 const result=reviewFocusedEdit(store,agent.id,work,before,edited,'append',manuscript)
 assert.equal(result.waiting,true)
 const state=store.read(agent.id)
 assert.equal(state.board.tasks[0].status,'waiting')
 assert.deepEqual(state.board.beats,before.board.beats)
})

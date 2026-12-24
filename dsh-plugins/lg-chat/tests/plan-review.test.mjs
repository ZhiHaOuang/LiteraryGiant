import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBoardStore} from '../src/store.js'
import {emptyBoard} from '../src/board.js'
import {readOpeningLines,scopedOpening} from '../src/opening-plan.js'
import {beginReview,completeReview,applyReviews} from '../src/event-review.js'
import {planningIntegration} from '../src/planning-handoff.js'
import {planAnchors,touchesDraft} from '../src/planning-drift.js'
import {stageBatch,pageWidth,batchRequest,stageEdits} from '../src/planning-batches.js'
import {checkedConflicts,continuityFindings} from '../src/story-continuity.js'
import {draftComparison,suspendDraft,continueDraft,reviewView} from '../src/plan-review.js'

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

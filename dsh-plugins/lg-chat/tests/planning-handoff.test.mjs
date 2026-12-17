import test from 'node:test'
import assert from 'node:assert/strict'
import {initialView,foldEvent} from '../src/conversation.js'
import {parseChapterPlan} from '../src/plan-file.js'
import {chapterNoteLimit,emptyBoard,validateBoard} from '../src/board.js'
import {panelProgress,projectReminders,teamActivity,turnMembers,workFeed,publicEvent} from '../src/activity.js'
import {plotStatus} from '../src/plot-status.js'
import {reportChapterStep,requireWriteStep,renderChapterReply} from '../src/chapter-work.js'
import {assessPlanning} from '../src/planning-outcome.js'
import {receivePlan,decisionBoard,branchOptions,waitingSteps,planningLink,resumePlanning,singleCardBoard} from '../src/planning-handoff.js'

function assignment(){
 const deliverables=['evidence','options','choice','outline','cards'].map((kind,i)=>({kind,title:['核对桥头','比较两个方向','交作者决定','组织转折','写入章卡'][i]}))
 const alternatives=['沿河找人','等守卫回来'].map((title,i)=>({title,id:'opt-'+i,premise:title,tradeoffs:['时间'],beats:[title+'，把信收好。']}))
 return {openingAccepted:true,reportStep:1,step:2,delivery:'chapter_plan',planning:{brief:'规划第 100 章之后的内容'},
   contract:{optionCount:2,deliverables,checks:['守卫在哪']},
   candidate:{task_id:'p',source:{fingerprint:'fp',chapters:[{number:98}]},artifact:{alternatives},metrics:{received:2,tradeoffs:true,checked:0,missing:100}}}
}

test('a receipt immediately updates evidence and options without granting a write, author action or invented chapter',()=>{
 const work=assignment(),handoff=receivePlan(work),before=emptyBoard()
 assert.deepEqual(handoff.steps.map(s=>s.status),['missing','done','running','queued','queued'])
 assert.equal(handoff.outcome.checked,0)
 assert.equal(handoff.outcome.changedCards,0)
 assert.deepEqual(handoff.outcome.kinds,['evidence','options','choice','outline','cards'])
 const intent=waitingSteps(work)
 reportChapterStep(work,intent)
 assert.equal(assessPlanning(work,intent).steps[2].status,'running','no Waiting until there is something to act on')
 assert.throws(()=>requireWriteStep(work))
 work.step++
 assert.throws(()=>reportChapterStep(work,intent.map(s=>({...s,status:'done'}))))
 const board=validateBoard(decisionBoard(work,before,{title:'走哪条线？',note:'两种侧重'},'dir'))
 const choices=[{id:'dir',title:'走哪条线？'}]
 const link=planningLink(work,choices,board)
 const projection=assessPlanning(work,waitingSteps(work),before,board)
 assert.deepEqual(projection.steps.map(s=>s.status),['missing','done','waiting','queued','queued'])
 assert.equal(projection.outcome.status,'waiting')
 const snapshot={board,activity:[handoff,{...projection,role:'coordinator',plannedChoices:choices}]}
 for(const running of [false,true]){
   const p=panelProgress(snapshot,{running})
   assert.equal(p.status,'waiting')
   assert.equal(p.active.status,'waiting')
   assert.equal(plotStatus(snapshot,null,{running}).status,p.status)
 }
 const reply=renderChapterReply({board,revision:1},before,null,projection.outcome,work.candidate.artifact.alternatives)
 assert.match(reply,/沿河找人，.*把信收好/)
 assert.match(reply,/待选定方向后再写章卡/)
 assert.doesNotMatch(reply,/已写入|第 101 章/)
 assert.equal(board.beats.length,0)
 assert.equal(resumePlanning({planningLink:link},board,'dir','等守卫回来').optionId,'opt-1')
 assert.equal(resumePlanning({planningLink:link},board,'dir','我还想看看别的').optionId,undefined)
 board.tasks[0].choices.reverse()
 assert.equal(resumePlanning({planningLink:link},board,'dir','沿河找人'),undefined)
 board.tasks[0].status='done'
 assert.equal(panelProgress(snapshot).status,'missing')
 assert.equal(panelProgress(snapshot).pendingCount,0)
})

test('native question suspends the same live step and reminders, resume and interruption are visible across both views',()=>{
 const work=assignment()
 const snapshot={board:emptyBoard(),activity:[receivePlan(work)]}
 const options={running:true,pending:true}
 const p=panelProgress(snapshot,options)
 assert.equal(p.status,'waiting')
 assert.equal(p.steps[2].status,'waiting')
 assert.equal(p.steps.filter(s=>s.status==='running').length,0)
 const strip=plotStatus(snapshot,null,options)
 assert.equal(strip.status,'waiting')
 assert.equal(strip.step.title,p.active.title)
 assert.equal(strip.live,false)
 assert.equal(projectReminders([{status:'running'}],[],{running:true,pending:p.waiting})[0].status,'waiting')
 assert.equal(panelProgress(snapshot,{running:true}).active.status,'running')
 assert.equal(panelProgress(snapshot,{running:true,stale:true}).status,'unknown')
 snapshot.activity.push({ended:true,role:'coordinator',status:'failed'})
 assert.equal(panelProgress(snapshot).active.status,'failed')
 snapshot.activity.push({role:'coordinator',summary:'开始处理作者任务'})
 assert.equal(panelProgress(snapshot,{running:true}).steps.length,0)
})

test('labels never turn a short or duplicated result into two alternatives',()=>{
 const w=assignment()
 w.candidate.metrics.received=1
 assert.deepEqual(branchOptions(w),[])
 assert.throws(()=>decisionBoard(w,emptyBoard(),{title:'选一个'},'q'))
 assert.equal(receivePlan(w).steps[1].status,'partial')
 w.candidate.metrics.received=2
 for(const option of w.candidate.artifact.alternatives)option.title='门'.repeat(100)
 const options=branchOptions(w)
 assert.equal(new Set(options.map(o=>o.label)).size,2)
 assert.ok(options.every(o=>o.label.length<=80))
})

test('a compact single-card submission can never invent the target number or replace a previous plot',()=>{
 const board=emptyBoard(),card={plot:'渡口',summary:'藏信',title:'过河',note:'把信收到袖里。'}
 const saved=validateBoard(singleCardBoard(board,3,card))
 assert.equal(saved.beats[0].chapters[0].number,3)
 assert.throws(()=>singleCardBoard(board,undefined,card))
 assert.throws(()=>singleCardBoard(board,3,{...card,number:4}))
 assert.throws(()=>singleCardBoard(board,3,{...card,note:''}))
 assert.throws(()=>singleCardBoard(saved,3,card))
})

test('long chapter notes survive parsing, storage and rendering without changing reminder or beat limits',()=>{
 const board=emptyBoard(),card={plot:'晨雾',summary:'核对时间。',title:'来客',note:''}
 for(const n of [1058,1252,chapterNoteLimit]){
   const note='渡'.repeat(n-2)+'灯灭'
   const draft=validateBoard(singleCardBoard(board,7,{...card,note}))
   assert.equal(draft.beats[0].chapters[0].note,note)
   assert.ok(renderChapterReply({board:draft,revision:2},board).includes(note))
   const imported=parseChapterPlan('## 第一幕 晨雾（7—8章）\n|章号|章名|章节内容|\n|7|来客|'+note+'|',7)
   assert.equal(imported[0].chapters[0].note,note)
 }
 const draft=singleCardBoard(board,7,{...card,note:'渡'.repeat(chapterNoteLimit+1)})
 assert.throws(()=>validateBoard(draft),/第 7 章说明共 2001 字符，上限 2000/)
 assert.throws(()=>validateBoard(singleCardBoard(board,7,{...card,note:'渡',summary:'灯'.repeat(1001)})))
 assert.throws(()=>validateBoard({...board,tasks:[{id:'a',title:'检查',kind:'review',note:'灯'.repeat(1001),status:'queued'}]}))
})

test('the panel explains known provider errors without copying private error messages',()=>{
 const reason=error=>publicEvent({type:'turn/end',seq:5,time:7000,data:{reason:{kind:'error',error}}})
 const malformed=reason({code:'MALFORMED_RESPONSE',message:'private request'})
 assert.equal(malformed.status,'failed')
 assert.match(malformed.summary,/返回格式无效/)
 assert.doesNotMatch(JSON.stringify(malformed),/private/)
 assert.match(reason({code:'UNKNOWN',message:'本轮模型请求额度已耗尽'}).summary,/额度已耗尽/)
 assert.doesNotMatch(reason({code:'UNKNOWN',message:'private'}).summary,/private/)
})

test('an explicit reuse is visible without carrying over an old failed role badge',()=>{
 const failed={id:'old',role:'planning',inputs:[],status:'failed',created_at:'1',updated_at:'2'}
 const begin={key:'event::4',role:'coordinator',source:'execution',started:true,at:'3'}
 const reuse={key:'reuse:plan',role:'coordinator',source:'execution',summary:'按已选方向继续',at:'4'}
 const members=[failed],activity=[...teamActivity(members),begin,reuse]
 const {thisTurn}=panelProgress({board:emptyBoard(),activity},{running:true})
 assert.deepEqual(turnMembers(members,thisTurn),[])
 assert.deepEqual(workFeed(members,activity,thisTurn).map(e=>e.key),['reuse:plan','member:old'])
 const active={id:'new',role:'planning',status:'running'}
 assert.deepEqual(turnMembers([...members,active],thisTurn),[active])
 assert.deepEqual(turnMembers(members,teamActivity(members)),members)
})

test('a rendered choice with chapter-shaped examples cannot create fallback cards or duplicate questions',()=>{
 const v=initialView()
 const msg='第一幕：暴雨\n第 101 章 雨至\n请作者确认：先过桥吗？'
 const assistant=text=>({type:'assistant/message',seq:7,data:{message:{role:'assistant',content:[{type:'text',text}]}}})
 foldEvent(v,assistant('情节规划草案 · 工作板 v1\n\n'+msg))
 assert.deepEqual(v.outline,[])
 assert.deepEqual(v.questions,[])
 foldEvent(v,assistant(msg))
 assert.equal(v.outline[0].chapters[0].number,101)
 assert.equal(v.questions.length,1)
})

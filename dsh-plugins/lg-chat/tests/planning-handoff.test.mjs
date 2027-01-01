import test from 'node:test'
import assert from 'node:assert/strict'
import {initialView,foldEvent} from '../src/conversation.js'
import {stageBatch,stageEdits} from '../src/planning-batches.js'
import {parseChapterPlan} from '../src/plan-file.js'
import {chapterNoteLimit,emptyBoard,validateBoard} from '../src/board.js'
import {panelProgress,projectReminders,teamActivity,turnMembers,workFeed,publicEvent} from '../src/activity.js'
import {plotStatus} from '../src/plot-status.js'
import {reportChapterStep,requireWriteStep,renderChapterReply} from '../src/chapter-work.js'
import {assessPlanning,coverageCorrection,outcomeLines} from '../src/planning-outcome.js'
import {allowPlanningCall,planningGuard,checkUpdateFields} from '../src/planning-tools.js'
import {updateSchema} from '../src/board.js'
import {receivePlan,planningIntegration,choiceBeforeCards,savedWork,restoreWork,decisionBoard,branchOptions,waitingSteps,planningLink,resumePlanning,singleCardBoard} from '../src/planning-handoff.js'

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

test('Main prepares the choice until the corresponding author action exists',()=>{
 const work=assignment(),handoff=receivePlan(work),before=emptyBoard()
 const snapshot={board:before,activity:[handoff]}
 const report=structuredClone(handoff)
 const p=panelProgress(snapshot,{running:true})
 assert.equal(p.status,'running')
 assert.equal(p.active.title,'Main 整理候选与取舍')
 assert.equal(p.pendingCount,0)
 assert.equal(p.waiting,false)
 assert.equal(p.steps.some(s=>s.title==='交作者决定'&&s.status==='running'),false)
 assert.equal(plotStatus(snapshot,null,{running:true}).step.title,p.active.title)
 assert.deepEqual(p.steps.slice(0,2).map(s=>s.status),['missing','done'])
 assert.equal(p.report.outcome.received,2)
 assert.deepEqual(handoff,report)
 assert.equal(work.plan[2].title,'交作者决定')
 const board=decisionBoard(work,before,{title:'走哪条线？',note:'两种侧重'},'dir')
 const projection=assessPlanning(work,waitingSteps(work),before,board)
 const saved={...projection,role:'coordinator',plannedChoices:[{id:'dir',title:'走哪条线？'}]}
 const ready=panelProgress({board,activity:[handoff,saved]},{running:true})
 assert.equal(ready.active.title,'交作者决定')
 assert.equal(ready.active.status,'waiting')
 assert.equal(ready.pendingCount,1)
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

test('an explicit false chapter gap is flagged against the frozen reading list',()=>{
 const p={recent:[94,95,98],missing:[96,97,99,100]}
 for(const s of ['按计划推进。稿98/99/100缺失','缺第 98、99、100 章','第98章缺正文','第96—100章缺失','缺第 96 章至第 100 章'])assert.match(coverageCorrection(s,p),/已读取第 94、95、98 章正文。缺第 96、97、99、100 章/)
 assert.equal(coverageCorrection('已读94、95、98，缺第96、97、99、100章。',p),undefined)
 assert.equal(coverageCorrection('第98章结尾留下了线索。',p),undefined)
 assert.equal(coverageCorrection('第96—100章部分缺失。',p),undefined)
})

test('public review keeps the full note apart from the draft quote and from verified source evidence',()=>{
 const review={chapter:3,passage:'收起了信',check:'取舍。'.repeat(90)}
 const events=[
  {key:'verified:3',source:'agent',summary:'核对第 3 章与作者选择',review},
  {key:'board:3:scene',source:'board',summary:'已更新渡口'},
  {key:'written:3',source:'board',summary:'工作板 v3',status:'partial'}
 ]
 const [entry]=workFeed([],events,events)
 assert.deepEqual(entry.review,review)
 assert.deepEqual(entry.lines,['已更新渡口'])
 assert.equal(entry.status,'partial')
 assert.equal(entry.material,undefined)
})

test('a changed question keeps the original selected beats and old locations visible, without false credit',()=>{
 const work=assignment()
 const [first,other]=work.candidate.artifact.alternatives
 work.candidate.basis={chapters:[],checks:[],previous:{
   selected:other.id,alternatives:[first,other],checks:['巡夜人去哪里'],locations:[{check:1,chapter:95,paragraph:2}]
 }}
 work.candidate.reused=true
 const reuse=receivePlan(work)
 assert.equal(reuse.outcome.checked,0)
 assert.deepEqual(reuse.material.selection,{title:other.title,beats:other.beats,
   earlier:[{question:'巡夜人去哪里',locations:[{check:1,chapter:95,paragraph:2}]}]})
 assert.ok(!JSON.stringify(reuse.material).includes(first.title))
 assert.deepEqual(workFeed([], [reuse], [reuse])[0].material,reuse.material)
})

test('the staging cursor rejects stale pages, gaps, missing content and attempts to replace an existing plot',()=>{
 const w={step:1,contract:{cards:{from:101,to:108,total:8}}}
 const b=emptyBoard(),rows=Array.from({length:6},(_,i)=>({title:'渡口'+i,note:'查验旧信。'}))
 const first={from:101,chapters:rows}
 assert.throws(()=>stageBatch(w,b,first),/情节名/)
 assert.equal(w.staged,undefined)
 rows[0].plot='晚渡'
 assert.throws(()=>stageBatch(w,b,{from:101,chapters:rows.slice(0,4)}),/6 项/)
 const page=stageBatch(w,b,first)
 assert.equal(page.next.from,107)
 assert.equal(b.beats.length,0)
 const final={from:107,chapters:rows.slice(2,4)}
 assert.throws(()=>stageBatch(w,b,final),/步骤/)
 w.step++
 assert.throws(()=>stageBatch(w,b,first),/步骤/)
 assert.throws(()=>stageBatch(w,b,{...final,from:108}),/步骤/)
 assert.throws(()=>stageBatch(w,page.draft,final),/步骤/)
 assert.throws(()=>stageBatch(w,b,{...final,chapters:[rows[1],{...rows[2],note:''}]}),/108 章/)
 assert.equal(w.staged.rows.length,6)
 const result=stageBatch(w,b,final)
 assert.equal(result.next,null)
 assert.equal(result.draft.beats[0].chapters.length,8)
 w.pending={id:'old'}
 w.step++
 assert.throws(()=>stageBatch(w,b,{...first,chapters:[{...rows[0],note:'只读旧信。'},...rows.slice(1)]}),/不能重交/)
 w.pending=null
 w.edit={numbers:[101]}
 const revised=stageEdits(w,b,[{number:101,note:'只读旧信。'}])
 assert.equal(revised.draft.beats[0].chapters[0].note,'只读旧信。')
 assert.equal(result.draft.beats[0].chapters[0].note,'查验旧信。')
 assert.deepEqual(revised.draft.beats[0].chapters.slice(1),result.draft.beats[0].chapters.slice(1))
 assert.deepEqual(b,emptyBoard())
})

test('page metadata and redundant fields must agree with the exact chapter positions and content',()=>{
 const page={from:11,plot:'渡口',summary:'等雨停。',chapters:[{number:11,title:'伞',note:'看伞。'},{number:12,title:'船',note:'留船。'}]}
 const run=batch=>stageBatch({step:1,contract:{cards:{from:11,to:12,total:2}}},emptyBoard(),batch).draft
 const [{number,title,note},last]=page.chapters
 const enriched={number,title,note,name:title,content:note,plot:page.plot,summary:page.summary}
 const expected=run(page)
 assert.deepEqual(run({...page,chapters:[enriched,last]}),expected)
 assert.deepEqual(run({from:11,chapters:[{...enriched},last]}),expected)
 assert.equal(expected.beats[0].title,page.plot)
 assert.deepEqual(expected.beats[0].chapters.map(c=>c.number),[11,12])
 for(const changes of [{number:10},{number:'11'},{name:'另一个标题'},{content:'没过河。'},{summary:'换一个梗概'},{plot:'甲板'},{status:'completed'}]){
   assert.throws(()=>run({...page,chapters:[{...enriched,...changes},last]}),/第 11 章/)
 }
 assert.throws(()=>run({...page,tasks:[]}),/batch/)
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

test('source screening and Main review are separate and missing evidence always wins',()=>{
 const w=assignment()
 const citations=[{check:1,chapter:98,paragraph:1,quote:'守卫敲门'}]
 w.candidate.basis={checks:[{question:w.contract.checks[0],citations}],chapters:[]}
 w.candidate.metrics={...w.candidate.metrics,missing:null,checked:1}
 const project=()=>assessPlanning(w,w.contract.deliverables.map(d=>({title:d.title,status:'done'})))
 assert.equal(project().outcome.supported,0)
 const response={index:1,verdict:'supported',reason:'守卫正在门口敲门',passage:'守卫敲门'}
 for(const passage of ['臆造引文',undefined,'敲']){
   w.evidenceReview=[{...response,passage}]
   assert.equal(project().outcome.supported,0)
 }
 w.evidenceReview=[response]
 assert.equal(project().outcome.supported,1)
 assert.equal(project().steps[0].status,'done')
 w.evidenceReview=[{...response,verdict:'partial',reason:'只知敲门，不知哪道门'}]
 assert.equal(project().steps[0].status,'partial')
 w.evidenceReview=[response,response]
 assert.equal(project().outcome.supported,0)
 w.evidenceReview=[response]
 w.candidate.basis.checks[0].issue='未引第 98 章末段落'
 assert.equal(project().outcome.supported,0)
 assert.match(renderChapterReply({revision:1,board:emptyBoard()},emptyBoard(),null,project().outcome),/待核实 · 守卫在哪.*未引第 98 章末/)
})

test('a promised choice must work before other deliverables; do not expose a writable board',()=>{
 const work=assignment()
 work.delivery='continue'
 work.planning.brief='规划接下来十章，等我选定再试写片段'
 work.candidate.basis={checks:[{question:'守卫在哪',citations:[]}],chapters:[]}
 receivePlan(work)
 const tools=['lg_chat_progress','lg_chat_read','lg_chat_update','ask_user_question']
   .map(name=>({name,parameters:name==='lg_chat_update'?updateSchema:{}}))
 const config={sessionId:'same',tools,reasoningEffort:'max'}
 const author={id:'earlier',role:'user',source:{kind:'user'},content:[{type:'text',text:'别让守卫知道暗号。'}]}
 const request=planningIntegration(config,[author,{role:'assistant',content:'拒收的旧稿'}],work,new Set(tools.map(t=>t.name)))
 assert.ok(choiceBeforeCards(work))
 assert.deepEqual(request.tools.map(t=>t.name),['lg_chat_update'])
 const schema=request.tools[0].parameters
 assert.deepEqual(Object.keys(schema.properties),['revision','decision'])
 assert.ok(schema.properties.decision.properties.evidenceReview)
 assert.equal(request.reasoningEffort,'max')
 assert.ok(allowPlanningCall(work,request))
 assert.ok(planningGuard(work,'lg_chat_read'))
 assert.throws(()=>checkUpdateFields(work,{revision:0,board:emptyBoard(),decision:{}}))
 assert.ok(!JSON.stringify(request.messages).includes('拒收的旧稿'))
 assert.deepEqual(request.messages[0],author)
 const board=decisionBoard(work,emptyBoard(),{title:'从哪里走？',note:'等候或追赶'},'id')
 const link=planningLink(work,[{id:'id',title:'从哪里走？'}],board)
 assert.equal(link.assignment.delivery,'continue')
 assert.equal(link.assignment.brief,work.planning.brief)
 assert.equal(link.answers[0].options.length,2)
 const restored=restoreWork({id:'retry',work:savedWork(work,{retry:true})},2,1,'retry')
 assert.ok(choiceBeforeCards(restored))
 work.authorAnswer='沿河找人'
 assert.ok(!choiceBeforeCards(work))
 work.authorAnswer=null
 work.contract.deliverables=work.contract.deliverables.filter(s=>s.kind!=='choice')
 assert.deepEqual(branchOptions(work),[])
})

test('unproductive integration cannot rotate tools or fresh pending ids forever',()=>{
 const tools=[{name:'lg_chat_update',parameters:updateSchema},{name:'lg_chat_read'}]
 const work=assignment(),request={tools,purpose:'lg-chat-plan-integration'}
 for(let i=0;i<5;i++){
   work.step++
   assert.equal(allowPlanningCall(work,{...request,tools:[...tools].reverse()}),i<3)
 }
 // A genuine transition to verification gets a new allowance, not each retry id.
 for(let i=0;i<4;i++){
   work.pending={id:'candidate-'+i,changed:[{number:8,note:'同一份稿'}]}
   assert.equal(allowPlanningCall(work,request),i<3)
 }
 const retry=restoreWork({id:'new',work:savedWork(work,{retry:true})},1,1,'again')
 assert.ok(allowPlanningCall(retry,request))
 assert.ok(allowPlanningCall({},{tools:[{name:'unrelated'}]}))
})

test('a checked archive is distinguished from missing manuscript text without adopting an option',()=>{
 const work=assignment()
 Object.assign(work.candidate,{basis:{archive_domain:'world',chapters:[],records:[],checks:[]},source:{chapters:[]},
   metrics:{received:2,tradeoffs:true,checked:0,checks:0,archive:{domain:'world',cited:1,hit:false}}})
 const receipt=receivePlan(work)
 assert.equal(receipt.steps[0].status,'done')
 assert.match(receipt.summary,/已审环境档案 · 分析引用 1 项 · 未核正文/)
 assert.doesNotMatch(outcomeLines(receipt.outcome).join(' '),/引文定位|缺材料/)
 assert.equal(receipt.outcome.changedCards,0)
 assert.equal(receipt.outcome.checked,0)
 work.candidate.metrics.archive={domain:'plot',cited:0,hit:true}
 assert.match(receivePlan(work).summary,/已审情节档案 · 规划检索命中/)
 work.candidate.metrics.archive.hit=false
 const missing=receivePlan(work)
 assert.match(missing.summary,/未取得匹配事项/)
 assert.equal(missing.steps[0].status,'partial')
})

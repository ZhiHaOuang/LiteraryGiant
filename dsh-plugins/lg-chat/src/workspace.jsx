import React,{useState,useEffect,useRef,useId} from 'react'
import {PlotTrail} from './PlotTrail.jsx'
import {orderedBeats} from './board.js'
import {RunList} from './RunList.tsx'
import {TrialReview} from './TrialReview.jsx'
import {CharacterStudy} from './CharacterStudy.jsx'
import {unfinishedChoice} from './planning-resume.js'
import {driftLabel,anchorLabel} from './planning-drift.js'
import {panelProgress,projectReminders,authorRuns,isWorkBeat,roleNames} from './activity.js'
import {Relay} from './Relay.jsx'
import {usePanelSizes} from './PanelSizing.jsx'
import {CurrentPlot} from './StatusStrip.jsx'
import {goalRuns} from './plot-status.js'
import {PlanEditor,GoalEditor} from './PlanEditor.jsx'
import {IconButton,StatusBadge} from './ui.jsx'
import {MessageSquare,BookOpen,RefreshCw,X,SlidersHorizontal} from 'lucide-react'

const gapKey='lg-chat.panel-gap.v1',defaultGap=6,minGap=4,maxGap=16
function readGap(){
 try{
  const value=Number(localStorage.getItem(gapKey))
  if(Number.isInteger(value)&&value>=minGap&&value<=maxGap)return value
 }catch{} // Storage may be restricted in an embedded view.
 return defaultGap
}

function PanelSpacing({gap,onChange,layout}){
 const id=useId()
 return <>
  <IconButton label="调整模块间距" popovertarget={id}><SlidersHorizontal/></IconButton>
  <div id={id} className="lgc-gap-popover" popover="auto">
   <div><label htmlFor={id+'-range'}>模块间距</label><output htmlFor={id+'-range'}>{gap} px</output></div>
   <input id={id+'-range'} type="range" min={minGap} max={maxGap} value={gap} aria-valuetext={gap+' 像素'} onChange={e=>onChange(e.target.valueAsNumber)}/>
   {layout.custom&&<button className="lgc-link" type="button" onClick={layout.reset}>重置面板尺寸</button>}
   <div><span>紧凑</span><button className="lgc-link" type="button" onClick={()=>onChange(defaultGap)}>恢复默认</button><span>宽松</span></div>
  </div>
 </>
}

function DraftReview({review,task,busy,onReply}){
 const [sent,setSent]=useState(''),[error,setError]=useState('')
 const lock=useRef(false)
 async function choose(answer){
   if(busy||lock.current)return
   lock.current=true;setSent(answer);setError('')
   try{await onReply(task,answer)}
   catch(e){lock.current=false;setSent('');setError(e.message)}
 }
 function chapterLabel(number,proposed=false){
   const prefix=review.focus?(review.focus===number?'拟改':'原有'):(proposed?'拟在':'')
   return prefix+'第 '+number+' 章'
 }
 return <section className="lgc-drift" role="region" aria-label="拟卡变更待确认">
   <div className="lgc-drift-body" aria-live="polite">
     {review.findings.map(f=><div key={f.version}>
       <strong>{review.focus?'修改第 '+review.focus+' 章':anchorLabel(f)} · {f.character?f.character+'的出场依据':driftLabel(f)}</strong>
       {f.character&&<div>{f.reason}</div>}
       <div>{f.kind==='source'?'正文第 '+f.earlier+' 章第 '+f.paragraph+' 段':f.earlier?chapterLabel(f.earlier):'原定'+anchorLabel(f)}　{f.expected}</div>
       {f.proposal&&<div>{f.outline?'情节梗概':f.chapter?chapterLabel(f.chapter,true):'当前草案'}　{f.proposal}</div>}
       {f.before&&<div>应先发生 · {chapterLabel(f.before.chapter)}　{f.before.passage}</div>}
       {f.between?.filter(x=>x.status==='conflict'||x.status==='dependent'&&f.before?.chapter>f.chapter).map(x=>
         <div key={x.chapter}>关联{chapterLabel(x.chapter)}　{x.passage}<br/>{x.reason}</div>)}
       {!!f.editNumbers?.length&&<small>保留原安排时只修正第 {f.editNumbers.join('、')} 章</small>}
       {!!f.cards?.length&&<details className="lgc-drift-cards">
         <summary>查看相关暂稿 · {f.cards.length} 张</summary>
         {f.cards.map(c=><article key={c.number}><b>第 {c.number} 章 · {c.title}</b><div>{c.note}</div></article>)}
       </details>}
     </div>)}
     {review.focus&&<small>保留原安排将放弃新稿，接受时只更新第 {review.focus} 章</small>}
     {error&&<span role="alert">{error}</span>}
   </div>
   <div className="lgc-drift-actions"><StatusBadge status="waiting"/>
     {task.choices.map(choice=><button type="button" className="lgc-reply" key={choice} disabled={busy||!!sent} onClick={()=>void choose(choice)}>{choice===sent?'已发送':choice}</button>)}
   </div>
 </section>
}

/** Native conversation continues to own messages, drafts, approvals and execution. */
export function ChatWorkspace(props){
 const {sessionId,useSession,useConversation,useSessions,useSessionStatus,useBoard,useTheme,saveBoard,refreshBoard,replyToMain,inputActions,renderFactorySlot}=props
 const session=useSession(s=>s),conversation=useConversation(s=>s)
 const summaryBlank=useSessions(s=>sessionId===undefined?undefined:s.byId[sessionId]?.blank)
 const pending=useSessionStatus(s=>sessionId===undefined?undefined:s.get(sessionId)?.pendingInteraction)
 const snapshot=useBoard(value=>value),theme=useTheme(value=>value.active.colorScheme)
 const layout=usePanelSizes()
 const [gap,setGap]=useState(readGap)
 function changeGap(value){
  setGap(value)
  try{localStorage.setItem(gapKey,String(value))}catch{} // Keep the current layout usable without storage.
 }
 const [compact,setCompact]=useState(false),[tab,setTab]=useState('chat'),[edit,setEdit]=useState(null),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false),[technical,setTechnical]=useState(false)
 useEffect(()=>{setEdit(null);setNotice('');setSaving(false)},[sessionId])
 const active=conversation?.activeTargets.size>0||session&&(!session.blank&&!session.awaitingFirstTurn||session.running)
 const blank=!active&&!session?.promptAttempted
 const settling=sessionId!==undefined&&blank&&session?.openState==='loading'&&summaryBlank!==true
 const hero=sessionId===undefined||blank&&(session?.openState==='open'||summaryBlank===true)
 const phase=settling?'settling':hero?'hero':'active'
 const board=snapshot.board,enabled=!!sessionId&&!snapshot.loading
 const view=snapshot.conversationView
 const legacySteps=board.beats.filter(isWorkBeat)
 const story=board.beats.filter(b=>!isWorkBeat(b))
 const beats=story.length?story:orderedBeats(view?.outline??[])
 const current=beats.find(b=>b.status==='current')
 const panelRoot=useRef(null)
 const running=session?.running===true
 const trialDialog=useRef(null)
 useEffect(()=>{if(running)setNotice('')},[running])
 const lastTurn=useRef()
 useEffect(()=>props.observeHandoffs?.(),[sessionId])
 useEffect(()=>{
  if(lastTurn.current?.id===sessionId&&lastTurn.current.running!==running)void refreshBoard()
  lastTurn.current={id:sessionId,running}
 },[sessionId,running,refreshBoard])
 const activeMember=snapshot.members.findLast(m=>m.status==='starting'||m.status==='running')
 const recentMember=activeMember??snapshot.members.at(-1)
 const progress=panelProgress(snapshot,{running,pending:!!pending,stale:!!snapshot.error})
 const reviewTask=snapshot.review&&board.tasks.find(t=>t.id===snapshot.review.id&&t.status==='waiting')
 const preview=(running||reviewTask)&&!snapshot.error&&!beats.length&&progress.thisTurn.findLast(e=>e.outline)?.outline
 const comparison=snapshot.activity.findLast(e=>e.key==='written:'+snapshot.revision)?.outcome?.comparison
 const reminders=projectReminders(board.tasks,[...snapshot.members,...snapshot.linkedMembers??[]],{running:progress.status==='running',pending:progress.waiting,stale:!!snapshot.error})
 const retry=enabled&&!running&&!pending&&!snapshot.error&&unfinishedChoice(snapshot)
 const runs=[...goalRuns(board.beats),...authorRuns(reminders,view)]
 const trial=snapshot.trial
 if(trial?.status==='waiting'&&!trial.saved&&trial.revision===snapshot.revision&&!snapshot.review){
   runs.unshift({id:'trial:'+trial.id,title:'审阅第 '+trial.chapter+' 章试稿',note:'',status:'waiting',needsReply:true,
     openTrial:()=>{setTab('chat');requestAnimationFrame(()=>trialDialog.current?.showModal())}})
 }
 if(retry)runs.unshift({id:retry.id,title:retry.recheck?'规划修正待复核':retry.reopen?'Main 计划未提交':retry.member?'规划交稿需修正':snapshot.draft?.action??'章卡尚未完成',answer:retry.reopen?(retry.reason??'重提计划'):retry.answer,note:'',
   status:'failed',recheck:retry.recheck,reopen:retry.reopen,repair:retry.member,continueCard:retry.command})
 const reviewRun=reviewTask&&runs.find(r=>r.id===reviewTask.id)
 if(reviewRun)reviewRun.pinned=true
 const hostQuestions=['question','plan-review'].includes(pending?.kind)?pending.questions??[]:[]
 for(const q of [...hostQuestions].reverse()){
  const duplicate=runs.findIndex(r=>r.needsReply&&(r.title===q.question||r.note===q.question))
  const row={id:'native:'+q.id,title:q.question,note:q.detail||'',status:'waiting',needsReply:true,native:true}
  if(duplicate<0)runs.unshift(row);else runs[duplicate]=row
 }
 function discuss(text){
  if(!inputActions){setNotice('请先选择一个会话');return}
  const span=inputActions.captureInsertion()
  if(!inputActions.insertText('\n'+text+'\n',span)){setNotice('输入内容已变化，请再试一次');return}
  inputActions.persistDraft();setTab('chat');setNotice('已放入输入框，确认后发送给 Main Agent')
 }
 function editGoal(id){
  const existing=board.beats.some(b=>b.id===id)
  const projected=existing?snapshot:{...snapshot,board:{...board,beats:[...beats,...legacySteps.map(b=>b.status==='current'?{...b,status:'planned'}:b)]}}
  setEdit({sessionId,snapshot:projected,section:'goal',beatId:id})
 }
 async function setTask(id,status){
  if(saving)return;setSaving(true)
  try{await saveBoard(snapshot.revision,{...board,tasks:board.tasks.map(t=>t.id===id?{...t,status}:t)})}catch(e){setNotice(e.message)}finally{setSaving(false)}
 }
 function editor(section){
  const projected=section==='plot'?{...snapshot,board:{...board,beats}}:snapshot
  setEdit({sessionId,snapshot:projected,section,legacy:section==='plot'?legacySteps:[]})
 }
 function saveEditor(revision,next){
  const hasCurrent=next.beats.some(b=>b.status==='current')
  const preserved=edit.legacy.map(b=>hasCurrent&&b.status==='current'?{...b,status:'planned'}:b)
  return saveBoard(revision,{...next,beats:[...next.beats,...preserved]})
 }
 return <div ref={panelRoot} className="lgc" style={{...layout.style,'--lgc-panel-gap':gap+'px'}} data-lg-chat="" data-theme={theme} data-session={sessionId} data-compact={compact||undefined} data-pane={tab} data-native-pending={pending?true:undefined} data-technical={technical?undefined:'hidden'}>
 <CurrentPlot key={sessionId} snapshot={snapshot} progress={progress} beat={current} running={running} compact={compact} onCompact={()=>setCompact(v=>!v)} disabled={!enabled||!!snapshot.error} onGoal={editGoal} onPlan={()=>editor('plot')} detailsHandle={layout.divider('details')} spacingControl={<PanelSpacing gap={gap} onChange={changeGap} layout={layout}/>}/>

 {reviewTask&&<DraftReview key={reviewTask.id} review={snapshot.review} task={reviewTask} onReply={replyToMain} busy={running||!!pending||saving||!!snapshot.error}/>}
 {snapshot.error&&<div className="lgc-error" role="alert">{snapshot.error}<button onClick={refreshBoard}><RefreshCw/>重试</button></div>}
 <div className="lgc-mobile-tabs"><button aria-pressed={tab==='plot'} onClick={()=>setTab('plot')}><BookOpen/>创作面板</button><button aria-pressed={tab==='chat'} onClick={()=>setTab('chat')}><MessageSquare/>对话</button></div>
 <div className="lgc-main"><aside className="lgc-side" data-sized={layout.sized||undefined} aria-label="创作计划与任务">
 <Relay planPainted={props.planPainted} request={view?.request} brief={view?.brief} modelPhase={snapshot.modelPhase} progress={progress} members={snapshot.members} activity={snapshot.activity} running={running} stale={!!snapshot.error} omitted={snapshot.omittedMembers}/>
 {layout.divider('workflow')}
 <PlotTrail key={sessionId} beats={beats} outline={preview} draft={snapshot.draft} budgetBlocked={snapshot.recovery?.budgetBlocked} drafted={progress.report?.outcome?.drafted} review={reviewTask?snapshot.review:null} comparison={comparison} current={current} loading={snapshot.loading} enabled={enabled}
   source={!story.length && view?.outlineFile} legacy={board.version===1 && story.length>0}
   onEdit={()=>editor('plot')} discuss={discuss} pane={tab} compact={compact} running={running}
   trialRevision={snapshot.teamsAvailable&&snapshot.bookPath&&!running&&!snapshot.error&&!snapshot.review&&board.beats.length&&['standard','lg'].includes(snapshot.agentPreset)?snapshot.revision:null}/>

 {layout.divider('plot')}
 <RunList key={sessionId} onGoal={run=>editGoal(run.goalBeatId)} onReply={replyToMain} onNative={()=>{setTab('chat');requestAnimationFrame(()=>{const card=panelRoot.current?.querySelector('.lgc-native [data-question-key],.lgc-native [data-plan-review-key]');card?.scrollIntoView({block:'nearest'});card?.querySelector('button,input,textarea')?.focus()})}} runs={runs} theme={theme} loading={!enabled} stale={!!snapshot.error} onEdit={()=>editor('tasks')} onStatus={setTask} busy={saving}/>
 </aside>
 {layout.divider('side')}
 <section className="lgc-chat" aria-label="创作对话"><header><div><MessageSquare/><h2>{snapshot.agentPreset==='lg'?'与 LG 主 Agent 协作':snapshot.agentPreset==='standard'?'Standard 对话':'创作对话'}</h2>{recentMember&&<button type="button" className="lgc-link lgc-member-shortcut" aria-label={'查看'+roleNames[recentMember.role]+'成员的交接记录'} onClick={()=>{setCompact(false);setTab('plot');panelRoot.current?.querySelector('.lgc-side')?.scrollTo({top:0})}}>{roleNames[recentMember.role]}<StatusBadge status={snapshot.error?'unknown':recentMember.delivery?.status??recentMember.status}/></button>}</div>
   <div className="lgc-conversation-actions">
    {snapshot.characterStudies&&<CharacterStudy key={sessionId} request={props.characterStudy} discuss={discuss}
      revision={snapshot.revision} disabled={!!snapshot.error||!!snapshot.review||running||saving}/>}
    <button className="lgc-link" aria-pressed={technical} onClick={()=>setTechnical(v=>!v)}>{technical?'收起执行详情':'执行详情'}</button></div></header>
 {trial&&<TrialReview key={sessionId+trial.id} dialog={trialDialog} value={trial} discuss={discuss} save={props.saveTrial} acceptance={props.trialAcceptance} compareTrial={props.compareTrial} stale={!!snapshot.error||!!snapshot.review||trial.revision!==snapshot.revision} busy={running||saving}/>}
 {notice&&<div className="lgc-notice" role="status">{notice}<IconButton label="关闭提示" onClick={()=>setNotice('')}><X/></IconButton></div>}
 <div className="lgc-native">{renderFactorySlot('conversation.content',{variant:'embedded',phase,hero})}</div></section>
 </div>{edit&&edit.sessionId===sessionId&&(edit.section==='goal'?<GoalEditor key={sessionId+edit.beatId} snapshot={edit.snapshot} beatId={edit.beatId} running={running} onSave={saveBoard} onClose={()=>setEdit(null)}/>:<PlanEditor key={sessionId+edit.section} section={edit.section} snapshot={edit.snapshot} onSave={saveEditor} onClose={()=>setEdit(null)}/>)}
 </div>
}

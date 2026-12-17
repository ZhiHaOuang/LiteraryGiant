import React,{useState,useEffect,useRef,useId} from 'react'
import {PlotTrail} from './PlotTrail.jsx'
import {orderedBeats} from './board.js'
import {RunList} from './RunList.tsx'
import {unfinishedChoice} from './planning-handoff.js'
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
 const lastTurn=useRef()
 useEffect(()=>props.observeHandoffs?.(),[sessionId])
 useEffect(()=>{
  if(lastTurn.current?.id===sessionId&&lastTurn.current.running!==running)void refreshBoard()
  lastTurn.current={id:sessionId,running}
 },[sessionId,running,refreshBoard])
 const activeMember=snapshot.members.findLast(m=>m.status==='starting'||m.status==='running')
 const recentMember=activeMember??snapshot.members.at(-1)
 const progress=panelProgress(snapshot,{running,pending:!!pending,stale:!!snapshot.error})
 const reminders=projectReminders(board.tasks,[...snapshot.members,...snapshot.linkedMembers??[]],{running:progress.status==='running',pending:progress.waiting,stale:!!snapshot.error})
 const retry=enabled&&!running&&!pending&&!snapshot.error&&unfinishedChoice(snapshot)
 const runs=[...goalRuns(board.beats),...authorRuns(reminders,view).map(r=>retry&&retry.id===r.id?{...r,continueCard:retry.command}:r)]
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

 {snapshot.error&&<div className="lgc-error" role="alert">{snapshot.error}<button onClick={refreshBoard}><RefreshCw/>重试</button></div>}
 <div className="lgc-mobile-tabs"><button aria-pressed={tab==='plot'} onClick={()=>setTab('plot')}><BookOpen/>创作面板</button><button aria-pressed={tab==='chat'} onClick={()=>setTab('chat')}><MessageSquare/>对话</button></div>
 <div className="lgc-main"><aside className="lgc-side" data-sized={layout.sized||undefined} aria-label="创作计划与任务">
 <Relay planPainted={props.planPainted} request={view?.request} brief={view?.brief} modelPhase={snapshot.modelPhase} progress={progress} members={snapshot.members} activity={snapshot.activity} running={running} stale={!!snapshot.error} omitted={snapshot.omittedMembers}/>
 {layout.divider('workflow')}
 <PlotTrail key={sessionId} beats={beats} current={current} loading={snapshot.loading} enabled={enabled}
   source={!story.length && view?.outlineFile} legacy={board.version===1 && story.length>0}
   onEdit={()=>editor('plot')} discuss={discuss} pane={tab} compact={compact} running={running}/>

 {layout.divider('plot')}
 <RunList key={sessionId} onGoal={run=>editGoal(run.goalBeatId)} onReply={replyToMain} onNative={()=>{setTab('chat');requestAnimationFrame(()=>{const card=panelRoot.current?.querySelector('.lgc-native [data-question-key],.lgc-native [data-plan-review-key]');card?.scrollIntoView({block:'nearest'});card?.querySelector('button,input,textarea')?.focus()})}} runs={runs} theme={theme} loading={!enabled} stale={!!snapshot.error} onEdit={()=>editor('tasks')} onStatus={setTask} busy={saving}/>
 </aside>
 {layout.divider('side')}
 <section className="lgc-chat" aria-label="创作对话"><header><div><MessageSquare/><h2>{snapshot.agentPreset==='lg'?'与 LG 主 Agent 协作':snapshot.agentPreset==='standard'?'Standard 对话':'创作对话'}</h2>{recentMember&&<button type="button" className="lgc-link lgc-member-shortcut" aria-label={'查看'+roleNames[recentMember.role]+'成员的交接记录'} onClick={()=>{setCompact(false);setTab('plot');panelRoot.current?.querySelector('.lgc-side')?.scrollTo({top:0})}}>{roleNames[recentMember.role]}<StatusBadge status={snapshot.error?'unknown':recentMember.delivery?.status??recentMember.status}/></button>}</div><button className="lgc-link" aria-pressed={technical} onClick={()=>setTechnical(v=>!v)}>{technical?'收起执行详情':'执行详情'}</button></header>
 {notice&&<div className="lgc-notice" role="status">{notice}<IconButton label="关闭提示" onClick={()=>setNotice('')}><X/></IconButton></div>}
 <div className="lgc-native">{renderFactorySlot('conversation.content',{variant:'embedded',phase,hero})}</div></section>
 </div>{edit&&edit.sessionId===sessionId&&(edit.section==='goal'?<GoalEditor key={sessionId+edit.beatId} snapshot={edit.snapshot} beatId={edit.beatId} running={running} onSave={saveBoard} onClose={()=>setEdit(null)}/>:<PlanEditor key={sessionId+edit.section} section={edit.section} snapshot={edit.snapshot} onSave={saveEditor} onClose={()=>setEdit(null)}/>)}
 </div>
}

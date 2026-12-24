import React,{useRef,useState} from 'react';
import {Badge} from '@/components/ui/badge-clean';
import {PenLine} from 'lucide-react';
import {StatusBadge,IconButton} from './ui.jsx';
import {taskStates} from './board.js';
import {decisionView} from './decision.js';

function RunRow({run,open,onToggle,onClose,onStatus,onReply,onNative,onGoal,busy,stale}:any){
 const {title,details,choices}=decisionView(run)
 const [custom,setCustom]=useState(false),[answer,setAnswer]=useState(''),[error,setError]=useState('')
 const [sending,setSending]=useState(false),[sent,setSent]=useState(false),[asked,setAsked]=useState(false)
 const locked=useRef(false)
 const disabled=busy||stale||sending||sent
 const ordinary=run.needsReply&&!run.pinned&&!run.native&&!run.goalBeatId&&!run.openTrial
 const scope=run.scope?.from||run.scope?.to?`第 ${run.scope.from??'…'}—${run.scope.to??'…'} 章`:''
 const toggle=()=>{setCustom(false);setError('');onToggle()}
 async function send(value:string,requestOptions=false){
   if(disabled||locked.current||(!value.trim()&&!requestOptions))return
   locked.current=true;setSending(true);setError('')
   try{
     await onReply(run,value.trim(),requestOptions)
     if(requestOptions)setAsked(true)
     else {setSent(true);setAnswer('');onClose()}
   }catch(e){setError(e instanceof Error?e.message:'发送失败，请重试')}
   finally{locked.current=false;setSending(false)}
 }
 return <li className="lgc-run-item" data-run-id={'plan:'+run.id} data-status={run.status}>
  <div className="lgc-run-line">
   <div className="lgc-run-text">{ordinary
    ?<button className="lgc-run-name lgc-run-title" aria-expanded={open} onClick={toggle}>{title}</button>
    :<span className="lgc-run-name">{title}</span>}
    {(run.answer||scope)&&<span className="lgc-run-meta">{run.answer||scope}</span>}
   </div>
   {run.needsReply||run.answer||run.teamTaskId?<StatusBadge status={run.status}/>:<label className="lgc-status-select"><StatusBadge status={run.status}/><select aria-label={'更新待办状态：'+title} disabled={busy||stale} value={run.status==='unknown'?'paused':run.status} onChange={e=>onStatus(run.id,e.target.value)}>{taskStates.map(s=><option key={s} value={s}>{s}</option>)}</select></label>}
   {run.continueCard&&<button className="lgc-reply" type="button" disabled={disabled} onClick={()=>void send(run.answer)}>{sent?'已发送':run.recheck?'重验成员交稿':run.reopen?'重提计划':run.repair?'让规划继续修正':'继续拟卡'}</button>}
   {run.openTrial&&<button className="lgc-reply" type="button" disabled={disabled} onClick={run.openTrial}>审阅</button>}
   {run.needsReply&&!run.pinned&&!run.openTrial&&<button className="lgc-reply" type="button" disabled={disabled} aria-expanded={ordinary?open:undefined}
     onClick={()=>run.goalBeatId?onGoal(run):run.native?onNative(run):toggle()}>{sent?'已发送':run.goalBeatId?'审阅目标':run.native?'查看问题':open?'收起':'选择'}</button>}
  </div>
  {ordinary&&open&&<div className="lgc-decision">
   <div className="lgc-choices" role="group" aria-label={title}>
    {choices.map((choice:string)=><button type="button" key={choice} disabled={disabled} onClick={()=>void send(choice)}>{choice}</button>)}
    {!choices.length&&<button type="button" disabled={disabled||asked} onClick={()=>void send('',true)}>{asked?'已请 Main 提供选项':'请 Main 提供选项'}</button>}
    <button type="button" className="lgc-link" aria-expanded={custom} disabled={disabled} onClick={()=>setCustom(!custom)}>其他想法</button>
   </div>
   {custom&&<form className="lgc-answer" onSubmit={e=>{e.preventDefault();void send(answer)}}>
     <label>你的决定<textarea autoFocus required maxLength={1200} placeholder="写下你的决定" value={answer} onChange={e=>setAnswer(e.target.value)}/></label>
     <div><button type="button" disabled={sending} onClick={()=>setCustom(false)}>取消</button><button type="submit" className="lgc-reply" disabled={disabled||!answer.trim()}>发送给 Main</button></div>
   </form>}
   {error&&<span role="alert">{error}</span>}
  </div>}
  {run.continueCard&&error&&<span role="alert">{error}</span>}
  {details&&!run.pinned&&<p className="lgc-run-detail">{details}</p>}
 </li>
}
export function RunList({runs,theme,loading,stale,onEdit,onStatus,onReply,onNative,onGoal,busy}:any){
 const [expanded,setExpanded]=useState('')
 const waiting=runs.filter((r:any)=>r.status==='waiting').length
 return <section className="lgc-runs lgc-card" aria-label="阶段待办" data-theme={theme}>
 <header className="lgc-runs-header"><strong className="lgc-runs-count">阶段待办 <Badge count={runs.length}/></strong><span className="lgc-runs-count">待回应 <Badge tone={waiting?'warning':'neutral'} count={waiting}/></span><IconButton label="编辑阶段待办" onClick={onEdit} disabled={loading}><PenLine/></IconButton></header>
 <div className="lgc-reminder-scroll">{loading?<p className="lgc-runs-empty">正在读取待办…</p>:!runs.length?<p className="lgc-runs-empty">暂无待办</p>:<ul className="lgc-run-list">{runs.map((run:any)=>{
   const key=JSON.stringify([run.id,run.title,run.note,run.choices,run.needsReply,run.continueCard])
   return <RunRow key={key} run={run} open={expanded===key} onToggle={()=>setExpanded(value=>value===key?'':key)} onClose={()=>setExpanded(value=>value===key?'':value)} {...{onStatus,onReply,onNative,onGoal,busy,stale}}/>
 })}</ul>}</div>
 {stale&&<div className="lgc-runs-status" role="status">连接中断 · 状态待刷新</div>}
 </section>
}

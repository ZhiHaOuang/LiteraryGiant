import {anchorLabel,driftLabel} from './planning-drift.js'
import React,{useId,useRef,useEffect} from 'react'
import {Badge} from '@/components/ui/badge-clean'
import {StatusBadge} from './ui.jsx'
import {roleNames,workFeed,turnMembers} from './activity.js'
import mainAvatar from '../../lg-dashboard/src/assets/display/coordinator-avatar.png'
import analysisAvatar from '../../lg-dashboard/src/assets/display/analysis-avatar.png'
import planningAvatar from '../../lg-dashboard/src/assets/display/planning-avatar.png'
import writingAvatar from '../../lg-dashboard/src/assets/display/writing-avatar.png'
const avatars={coordinator:mainAvatar,analysis:analysisAvatar,planning:planningAvatar,writing:writingAvatar}
const roles=Object.keys(avatars)
const phases={waiting:'等待模型首个输出',receiving:'模型正在生成',compare:'Main 正在比较候选方向',organize:'Main 正在整理情节安排',correcting:'Main 正在修正本批章卡格式，尚未保存',selection:'Main 正在从章卡提取情节梗概',review:'Main 正在对照作者答复核对章卡'}
function citationLine(check){
 const refs=check.locations??(check.chapter?[check]:[])
 const labels=refs.map(e=>'第 '+e.chapter+' 章第 '+e.paragraph+' 段').join('、')
 if(check.missingChapter)return '第 '+(check.missingChapters??[check.missingChapter]).join('、')+' 章待补引文'+(labels?' · 已引 '+labels:'')
 if(check.issue)return check.issue+(labels?' · 已引 '+labels:'')
 return labels||'待核实'
}
function WorkItem({entry,stale,steps}){
 const {role,task,from,number,at,reports,material}=entry
 const questions=!stale&&entry.review?.readingQuestions
 const notes=!stale&&entry.review?.reportNotes
 const status=stale&&entry.active?'unknown':task?.delivery?.status??task?.status
 return <li data-task-id={task?.id}>
  <img src={avatars[role]??avatars.coordinator} alt=""/>
  <div>
   <div className="lgc-handoff">
    {task?<><span>{from}</span><span className="lgc-arrow">→</span><b>{roleNames[role]} #{number}</b>
     {task.status==='completed'&&<span className="lgc-return">→ Main</span>}
     <StatusBadge status={status}/></>:<><b>{entry.source==='context'?'资料准备':roleNames[role]??role}</b>
     {entry.lines?.length>0&&<span>工作板 v{entry.revision}</span>}
     {['failed','missing','partial','waiting'].includes(entry.status)&&<StatusBadge status={entry.status}/>}</>}
    {at&&<time dateTime={at}>{new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>}
   </div>
    {!task&&entry.correction&&<p>{entry.correction}</p>}
    {material?.selection&&<details>
      <summary>已选方向 · {material.selection.title}</summary>
      {material.selection.beats.map((text,i)=><p key={i}>{text}</p>)}
      {material.selection.earlier.map((c,i)=><p key={i}>原核实项 · {c.question} · {citationLine(c)}</p>)}
    </details>}
   {task?<>{task.objective!==task.summary&&task.objective!==steps.map(s=>s.title).join(' · ')&&!steps.some(s=>s.title===task.objective)&&<span>{task.objective}</span>}
    {reports.map(r=>r.summary!==task.summary&&<p key={r.key}>{r.detail||r.summary}</p>)}
    {entry.active&&task.correction&&<p>正在修正 · {task.correction}</p>}
    {task.status==='failed'&&task.error&&<p>{task.error}</p>}
    {task.delivery&&<p>候选 {task.delivery.received} / {task.delivery.expected}{task.delivery.checks>0&&' · 引文定位 '+task.delivery.checked+' / '+task.delivery.checks}</p>}
    {material?.chapters.length>0&&<details><summary>交回 Main · {material.chapters.length} 章 {material.chapters.reduce((n,c)=>n+c.paragraphs,0)} 段 · {material.records} 条资料</summary>
      <p>{material.chapters.map(c=>'第 '+c.number+' 章 '+c.paragraphs+' 段').join('、')}</p>
      {material.checks.map((c,i)=><p key={i}>{c.question} · {citationLine(c)}</p>)}
    </details>}
    {task.status==='completed'&&task.summary&&<p className="lgc-return">{task.summary}</p>}
   </>:entry.lines?.length?entry.lines.map((line,i)=><p key={i}>{line}</p>)
    :entry.detail?<details><summary>{entry.summary}</summary><p>{entry.detail}</p></details>:<span>{entry.summary}</span>}
   {entry.comparison&&<details>
     <summary>原方案对照 · {entry.comparison.total} 项{entry.comparison.findings.length>0?' · '+entry.comparison.findings.length+' 待核对':''}</summary>
     <p>措辞对应 {entry.comparison.exact} 项 · 相近表达 {entry.comparison.similar} 项</p>
     {entry.comparison.findings.map((item,i)=><p key={i}>{anchorLabel(item)} · {item.expected} · {driftLabel(item)}</p>)}
   </details>}
   {entry.review&&<details>
     <summary>Main 复核 · 第 {entry.review.chapter} 章与作者选择{questions?.length>0&&' · 待核 '+questions.length+' 项'}{notes?.length>0&&' · 交接提示 '+notes.length+' 项'}</summary>
     <p>候选章卡原句 · {entry.review.passage}</p>
     <p>Main 说明 · {entry.review.check}</p>
     {questions&&questions.map((q,i)=><details key={i}>
       <summary>第 {q.earlier} → {q.chapter} 章 · Agent 待核意见</summary>
       <p>第 {q.earlier} 章{q.paragraph?'原文第 '+q.paragraph+' 段':'卡'}「{q.prior}」<br/>第 {q.chapter} 章卡「{q.passage}」</p>
     </details>)}
     {notes?.length>0&&<>
       <p>工作板 v{entry.revision} · 消息传递或交接过程待核</p>
       {notes.map((n,i)=><p key={i}>第 {n.earlier} 章{n.paragraph?`原文第 ${n.paragraph} 段`:'卡'}「{n.prior}」<br/>第 {n.chapter} 章卡「{n.passage}」</p>)}
     </>}
   </details>}
  </div>
 </li>
}
export function Relay({planPainted,members,request,brief=[],modelPhase,progress,activity=[],running,stale,omitted=0}){
 const arrowId=useId().replaceAll(':','')
 const state=t=>stale&&['running','starting'].includes(t.status)?'unknown':t.delivery?.status??t.status
 const {thisTurn,report,steps}=progress
 const log=workFeed(members,activity,thisTurn)
 const participating=turnMembers(members,thisTurn)
 const planner=members.findIndex(m=>m.id===report?.outcome?.planningTaskId&&m.role==='planning'&&m.status==='completed')
 const stepsList=useRef(null)
 const openingKey=(report?.opening||report?.awaitPaint)?report.key:null
 useEffect(()=>{
   if(!openingKey||!planPainted||document.hidden)return
   // A reader may have scrolled into an older handoff. Reveal the new plan
   // once, without fighting subsequent scrolling or moving the chat pane.
   const list=stepsList.current,scroll=list?.parentElement
   if(report.opening&&scroll)scroll.scrollTop=0
   let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{
     const row=list?.firstElementChild?.getBoundingClientRect(),port=scroll?.getBoundingClientRect()
     if(!document.hidden&&row?.height&&port?.height&&row.bottom>port.top&&row.top<port.bottom)void planPainted(openingKey)
   })})
   return ()=>cancelAnimationFrame(frame)
 },[openingKey,planPainted])
 const showIntake=running&&!steps.length
 const counts=Object.fromEntries(roles.map(r=>[r,members.filter(m=>m.role===r).length]))
 const latest=members.findLast(t=>t.status==='running'||t.status==='starting')
 const fromRoles=latest?.inputs.length?[...new Set(latest.inputs.map(id=>members.find(t=>t.id===id)?.role).filter(Boolean))]:['coordinator']
 const x=role=>40+roles.indexOf(role)*80
 return <section className="lgc-workflow lgc-card" aria-label="Agent 协作">
  <header><h2>Agent 协作</h2><span className="lgc-caption">{planner>=0?'规划 #'+(planner+1)+' → Main · ':''}本会话 · {members.length} 次委派{omitted>0?'（另有 '+omitted+' 次较早记录）':''}</span></header>
  <div className="lgc-roster">{roles.map(role=>{
   const tasks=participating.filter(m=>m.role===role),current=tasks.findLast(t=>t.status==='running'||t.status==='starting')||tasks.at(-1)
    const status=role==='coordinator'?progress.status:current?state(current):
     role==='planning'&&planner>=0?state(members[planner]):'idle'
   return <div className="lgc-role" data-role={role} data-state={status} key={role}>
    <span className="lgc-avatar"><img src={avatars[role]} alt="" draggable={false}/>{role!=='coordinator'&&counts[role]>0&&<Badge count={counts[role]}/>}</span><span>{roleNames[role]}</span><StatusBadge status={status}/>
   </div>
  })}</div>
  {latest&&<div className="lgc-route-map" aria-label="当前协作线路"><svg viewBox="0 0 320 26" preserveAspectRatio="none" aria-hidden="true"><defs><marker id={arrowId} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="7" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M 0 0 L 6 3 L 0 6" fill="currentColor"/></marker></defs>{fromRoles.map((role,i)=><path key={role} d={role===latest.role?`M ${x(role)-10} 2 C ${x(role)-25} 30, ${x(role)+25} 30, ${x(role)+10} 2`:`M ${x(role)} 2 V ${12+i*6} H ${x(latest.role)} V 2`} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" markerEnd={'url(#'+arrowId+')'}/>)}</svg></div>}
  {report?.outcome?.drafted>0&&<div className="lgc-staging" role="status"><span>{progress.waiting?'拟卡暂停':'拟卡进度'}</span><span>{report.outcome.drafted}{report.outcome.expectedCards?'/'+report.outcome.expectedCards:''} 暂拟</span></div>}
  <div className="lgc-relay-scroll" aria-live="polite" aria-relevant="additions text">
    {progress.status==='running'&&modelPhase&&!latest&&!progress.active?.preparingChoice&&<p className="lgc-model-phase">{phases[modelPhase]??phases.receiving}</p>}
   {showIntake&&brief.length>0&&<div className="lgc-intake"><small>作者要求 · 等待 Main 拆分</small><ul>{brief.map(item=><li key={item}>{item.replace('｜',' · ')}</li>)}</ul></div>}
   <ol ref={stepsList} data-report-key={report?.key} className="lgc-steps" aria-label="本轮工作步骤">
    {steps.map((step,i)=>{
      const outcome=report?.outcome,kind=outcome?.kinds?.[i]
      const note=kind==='options'&&outcome.hasResult?outcome.received+'/'+outcome.expected+' 份'
        :kind==='evidence'&&outcome.missing?'缺第 '+outcome.missing+' 章'
        :kind==='choice'&&progress.pendingCount?progress.pendingCount+' 项待定'
        :kind==='cards'&&outcome.changedCards?(outcome.expectedCards?outcome.matchedCards+'/'+outcome.expectedCards+' 张':outcome.changedCards+' 张草案'):''
      return <li key={i}><StatusBadge status={step.status}/><span>{step.title}</span>{note&&<small>{note}</small>}</li>
    })}
   </ol>
   <ol className="lgc-work-log" aria-label="工作与交接">
    {log.map(entry=><WorkItem key={entry.key} entry={entry} stale={stale} steps={report?.steps??steps}/>)}
    {!log.length&&!steps.length&&!(showIntake&&brief.length)&&<li className="lgc-empty">{running?<div>等待 Main 提交工作步骤{request&&<small>已收到 · {request}</small>}</div>:'暂无工作记录'}</li>}
   </ol>
  </div>
 </section>
}

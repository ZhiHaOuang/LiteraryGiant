import {replyTitle} from './decision.js'
// Public work summaries only. Never copy reasoning, tool arguments or tool output.
export const roleNames={coordinator:'Main',analysis:'分析',planning:'规划',writing:'创作'}
// The work card and plot module read the same current-turn steps.
export function workProgress(activity=[],nativeSteps=[],legacySteps=[],{running=false,role='coordinator'}={}){
 const boundary=activity.findLastIndex(e=>e.role==='coordinator'&&(e.started||(!e.source||e.source==='execution')&&e.summary==='开始处理作者任务'))
 const thisTurn=activity.slice(boundary<0?0:boundary+1)
 const report=thisTurn.findLast(e=>e.role===role&&e.steps)
 const previous=legacySteps.map(b=>({title:b.title,status:({current:'running',planned:'queued',completed:'done',needs_author:'waiting'})[b.status]}))
 const steps=report?.steps??(role!=='coordinator'?[]:nativeSteps.length?nativeSteps:running?[]:previous)
 return {thisTurn,report,steps}
}
// One projection drives the strip, Main, step badges and in-flight reminders.
// Session.running stays true while DSH is parked on a native question.
export function panelProgress(snapshot,{running=false,pending=false,stale=false}={}){
  const {board}=snapshot
  const work=workProgress(snapshot.activity,snapshot.conversationView?.steps,board.beats.filter(isWorkBeat),{running})
  const {report}=work,outcome=report?.outcome
  const ended=work.thisTurn.findLast(e=>e.role==='coordinator'&&e.ended)
  let result=outcome?.status
  const open=report?.plannedChoices?.filter(q=>board.tasks.some(t=>t.id===q.id&&t.title===q.title&&t.status==='waiting'))
  // The author may close a question from the editor after a save. Never turn
  // this into a successful card write, or borrow a different turn's question.
  if(result==='waiting'&&report.plannedChoices?.length===outcome.pending&&open.length===0)result=outcome.missing?'missing':'partial'
  const waiting=pending||result==='waiting'
  const status=stale?'unknown':waiting?'waiting':ended&&['failed','paused'].includes(ended.status)?ended.status:
    ['missing','partial','failed'].includes(result)?result:result==='done'?'idle':running?'running':
    work.steps.some(s=>s.status==='running')?'paused':'idle'
  const steps=work.steps.map((s,i)=>{
    if(s.status==='waiting'&&!waiting&&outcome?.status==='waiting')return {...s,status:'partial'}
    // The scheduler is already on the choice step while Main is preparing
    // the question. The author's label belongs to the actionable receipt.
    if(s.status==='running'&&outcome?.kinds?.[i]==='choice'&&!waiting&&!outcome.pending){
      s={...s,preparingChoice:true,title:outcome.hasResult?'Main 整理候选与取舍':'Main 准备候选方向'}
    }
    if(s.status!=='running'||status==='running')return s
    return {...s,status:status==='done'||status==='idle'?'paused':status}
  })
  const active=steps.find(s=>s.status==='waiting')??steps.find(s=>['running','paused','unknown','failed'].includes(s.status))
  return {...work,steps,status,active,waiting,pendingCount:open?.length??outcome?.pending}
}

const toolWork={lg_team_prepare:'整理本次创作依据',lg_team_source:'阅读已选正文与资料',lg_team_context:'读取本任务的上下文',lg_team_delegate:'安排成员协作',lg_team_result:'接收成员候选',lg_chat_read:'读取作者的情节与待办',lg_chat_update:'调整创作计划',lg_outline_prior:'核对已有资料',lg_outline_propose:'提交资料整理候选',lg_outline_review:'复核资料候选',lg_analysis_submit:'提交分析候选',lg_planning_submit:'提交规划候选',lg_writing_submit:'提交正文候选'}
export function publicEvent(event,{role='coordinator',taskId=''}={}){
  let summary,status='running'
  if(event.type==='turn/start')summary=role==='coordinator'?'开始处理作者任务':'开始处理分配任务'
  else if(event.type==='turn/end'){
    const kind=event.data?.reason?.kind
    status=kind==='completed'?'done':kind==='error'?'failed':'paused'
    const error=event.data?.reason?.error
    // Expose known causes only. Provider error bodies can contain request data.
    const failure=error?.code==='MALFORMED_RESPONSE'?'模型返回格式无效，本步未能执行':
      error?.message==='本轮模型请求额度已耗尽'?'本轮模型请求额度已耗尽，执行已停止':'执行遇到问题，请查看执行详情'
    summary=kind==='completed'?'本轮执行结束':kind==='error'?failure:'执行已停止，保留当前进展'
  }else if(event.type==='tool/call')summary=toolWork[event.data?.name]
  if(!summary)return null
  return {key:'event:'+taskId+':'+event.seq,at:new Date(event.time).toISOString(),role,taskId,status,summary,source:'execution',...(event.type==='turn/start'?{started:true}:{}),...(event.type==='turn/end'?{ended:true}:{})}
}
// The roster reflects this turn. Keep prior completions/failures in the log
// and session counts without presenting them as a new handoff.
export function turnMembers(members,thisTurn){
  const ids=new Set(thisTurn.map(e=>e.taskId).filter(Boolean))
  return members.filter(m=>ids.has(m.id)||m.status==='running'||m.status==='starting')
}
export function teamSnapshot(tasks){
  const sorted=[...tasks].sort((a,b)=>String(a.created_at??'').localeCompare(String(b.created_at??''))||a.id.localeCompare(b.id))
  const trials={evidence:'核对指定参考章',write:'按章卡试写场景',review:'对照章卡和试稿原句独立审读',revise:'按作者选定的问题修订原段'}
  return sorted.slice(-48).map(({id,role,status,objective,trial,error,correction,artifact,metrics,inputs=[],created_at,updated_at,completed_at,child})=>({id,role,status,objective:trials[trial?.step]??objective,error,...correction?{correction}:{},summary:artifact?.summary??'',inputs,created_at,updated_at,completed_at,child,
    ...(role==='planning'&&status==='completed'&&metrics?.status?{delivery:metrics}:{})}))
}
export function teamActivity(tasks){
  return tasks.flatMap(t=>[
    {key:'delegate:'+t.id,at:t.created_at,role:t.role,taskId:t.id,summary:'Main 委派：'+t.objective,status:'queued',source:'execution'},
    ...(['completed','failed','cancelled','interrupted'].includes(t.status)?[{key:'return:'+t.id,at:t.completed_at??t.updated_at,role:t.role,taskId:t.id,summary:t.status==='completed'?'候选已交回 Main':t.status==='failed'?'成员执行失败':t.status==='cancelled'?'成员任务已取消':'成员执行中断',status:t.delivery&&t.delivery.status!=='completed'?t.delivery.status:{completed:'done',failed:'failed',cancelled:'cancelled',interrupted:'paused'}[t.status],source:'execution'}]:[])
  ]).filter(e=>e.at)
}
// One row per real handoff, with its updates and return. Keep the other public
// reports in time order, without repeating the synthetic delegate/return events.
export function workFeed(members,activity,thisTurn){
  const byId=new Map(members.map((task,i)=>[task.id,{task,number:i+1,reports:[]}]))
  for(const event of activity){
    if(event.taskId&&event.source==='agent')byId.get(event.taskId)?.reports.push(event)
    if(event.material&&event.key.startsWith('handoff:')){
      const entry=byId.get(event.key.slice(8))
      if(entry)entry.material=event.material
    }
  }
  const handoffs=members.map(task=>{
    const {number,reports,material}=byId.get(task.id)
    const from=task.inputs.length?task.inputs.map(id=>{
      const source=byId.get(id)
      return source?roleNames[source.task.role]+' #'+source.number:'较早任务'
    }).join(' + '):'Main'
    return {key:'member:'+task.id,role:task.role,at:task.completed_at??reports.at(-1)?.at??task.updated_at??task.created_at,
      task,from,number,reports,...material?{material}:{},active:task.status==='running'||task.status==='starting'}
  })
  const delivered=new Set(handoffs.filter(h=>h.task.status==='completed'&&thisTurn.some(e=>e.taskId===h.task.id)).map(h=>h.task.summary))
  const log=[],saves=new Map()
  for(const e of thisTurn){
    if(e.taskId||e.summary==='本轮执行结束'||!(e.source==='agent'||e.source==='board'||e.source==='context'||e.key?.startsWith('reuse:')||['missing','failed'].includes(e.status)))continue
    // A single save emits a change per beat, the verification and the receipt.
    // Group them by revision, never by clock time or adjacent Main messages.
    const revision=e.key.match(/^(?:board|verified|written):(\d+)(?::|$)/)?.[1]
    if(revision){
      let row=saves.get(revision)
      if(!row){
        row={...e,key:'save:'+revision,revision,lines:[]}
        log.push(row)
        saves.set(revision,row)
      }
      row.at=e.at
      if(e.key.startsWith('written:')){
        row.status=e.status
        if(e.outcome?.comparison)row.comparison=e.outcome.comparison
      }
      else if(e.key.startsWith('verified:')&&e.review)row.review=e.review
      else row.lines.push(e.summary)
    }else if(e.detail||e.status==='failed'||!delivered.has(e.summary))log.push(e)
  }
  return [...log,...handoffs].sort((a,b)=>Number(!!b.active)-Number(!!a.active)||String(b.at).localeCompare(String(a.at)))
}
export function projectReminders(tasks,members,{running=false,pending=false,stale=false}={}){
  return tasks.map(task=>{
    const member=task.teamTaskId?members.find(t=>t.id===task.teamTaskId):null
    let status=task.status,note=task.note,source='plan'
    if(task.teamTaskId&&task.kind!=='author_review'){
      source='member'
      const state=member?.delivery?.status??member?.status
      status=member?({starting:'queued',running:'running',completed:'done',partial:'partial',missing:'missing',failed:'failed',cancelled:'cancelled',interrupted:'paused'}[state]??'unknown'):'unknown'
      note=member?.summary||task.note
    }else if(status==='running')status=pending?'waiting':running?'running':'paused'
    if(stale&&['running','queued'].includes(status))status='unknown'
    return {...task,status,note,source,label:status,awaitingAuthor:task.status==='waiting'&&!task.teamTaskId}
  })
}

// Older boards sometimes contain the agent's checklist in the plot array.
// Keep the editable record intact and show these steps in the work panel.
export function isWorkBeat(beat){
  return !beat.chapters.length && /^(?:读(?:取)?(?:细纲|近章|前文|资料)|写第\s*\d+\s*章(?:草案|草稿|初稿)|自检(?:连续性|文风|风格)|交(?:给)?作者(?:试读|审阅|审核)|核对(?:上下文|设定)|整理(?:上下文|资料)|生成(?:章节)?(?:候选|草稿))/.test(beat.title)
}
export function authorRuns(tasks, view){
  const rows=[...tasks]
  for(const q of view?.questions??[]){
    if(!tasks.some(t=>t.id===q.id || (t.kind==='author_review' && (t.title===q.title || t.note===q.note))))rows.push(q)
  }
  return rows.map(t=>{
    const a=view?.answers?.[t.id]
    if(a&&(a.title===t.title||a.title===replyTitle(t))&&(t.seq!==undefined||t.status==='done'))return {...t,status:'done',answer:a.answer}
    const needsReply=t.awaitingAuthor??(t.status==='waiting')
    return {...t,needsReply:needsReply&&!['done','cancelled'].includes(t.status),status:t.status}
  }).sort((a,b)=>Number(!!b.needsReply)-Number(!!a.needsReply))
}

export function boardChanges(before,after){
  const changes=[]
  for(const beat of after.beats){
    if(isWorkBeat(beat))continue
    const prev=before.beats.find(b=>b.id===beat.id)
    const changed=beat.chapters.filter(c=>!prev?.chapters.some(old=>old.id===c.id&&old.title===c.title&&old.note===c.note&&old.status===c.status))
    if(changed.length)changes.push({summary:'已更新「'+beat.title+'」的第 '+chapterRanges(changed)+' 章',result:{beatId:beat.id,goal:beat.goal,summary:changed.map(c=>'第 '+c.number+' 章：'+(c.note||c.title)).join('；').slice(0,240),detail:changed.map(c=>'第 '+c.number+' 章 · '+c.title+'\n'+c.note).join('\n\n'),label:'Saved Plan'}})
    else if(!prev||prev.note!==beat.note||prev.title!==beat.title)changes.push({summary:'已整理情节「'+beat.title+'」',result:{beatId:beat.id,goal:beat.goal,summary:beat.note||beat.title,detail:beat.note||beat.title,label:'Saved Plan'}})
  }
  for(const t of after.tasks.filter(t=>t.status==='waiting')){
    if(!before.tasks.some(old=>old.id===t.id&&old.status==='waiting'&&old.title===t.title))changes.push({summary:'提交作者决定：'+t.title})
  }
  return changes.slice(0,8)
}
function chapterRanges(chapters){
  const ranges=[]
  for(const {number} of chapters){
    const last=ranges.at(-1)
    if(last&&last.end+1===number)last.end=number
    else ranges.push({start:number,end:number})
  }
  return ranges.map(({start,end})=>start===end?start:start+'–'+end).join('、')
}

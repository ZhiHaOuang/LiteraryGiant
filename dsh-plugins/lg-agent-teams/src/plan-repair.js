import {correctedText} from './planning-refinement.js'

// Resume the original native child. Creation edges, tools, usage and the
// frozen source stay with that child, including across a cold host restart.
export async function resumePlanner(ctx,agent,task,store,signal,reopen=false){
  signal.throwIfAborted()
  const prompt='继续原任务 '+task.id+'，原目标、题号和作者选择不变。'+
    (task.correction?'上次交稿需修正：'+task.correction:'上次执行中断，尚未交稿。')+
    // context_read records a past tool call, not visibility after compaction.
    // Only reuse a complete, still-visible receipt. Refinement needs its tool
    // call to reattach the host's in-memory submission and repair state.
    (task.context_read&&task.role==='planning'&&(task.option_count>1||reopen)?
      '若当前会话仍可见 task_id 为 '+task.id+' 的完整 lg_team_context 回执（含正文、题号和交稿要求）'+(reopen&&task.choiceDraft?'，并且可见已保留候选的 ID、前提与步骤':'')+'，沿用它，勿重复读取，按要求直接调用 lg_planning_submit；否则必须先调用 lg_team_context 核对原任务再提交。'+(reopen&&task.choiceDraft?'重读时可在 submission.retained_candidates 查看未采纳候选摘要。':''):
      '先调用 lg_team_context 核对原任务，再按原格式提交。')
  const {promise,resolve}=Promise.withResolvers()
  const off=ctx.on('subagent/end',info=>{
    if(info.id===task.child&&info.parentSessionId===agent.id)resolve(info.stopReason)
  })
  const cancel=()=>{
    store.update(task.id,{status:'cancelled',error:'作者中止了本次规划'})
    ctx.subagents.interrupt(task.child,{kind:'ancestor',agent})
    resolve('aborted')
  }
  signal.addEventListener('abort',cancel,{once:true})
  try{
    store.update(task.id,{status:'running',error:null,continuations:(task.continuations??0)+1})
    // sendMessage checks the creation tree and reactivates a cold child in
    // both the packaged desktop runtime and the repository build. The newer
    // host-only queue API isn't shipped in every desktop with the same version.
    await ctx.subagents.sendMessage(agent,task.child,[{type:'text',text:prompt}],{signal})
    const reason=await promise
    signal.throwIfAborted()
    // Restored children notify the parent even when the original delivery was
    // 'caller'. Only after settlement can we consume the duplicate wake-up.
    const index=agent.inbox.nextStep.findIndex(m=>m.source?.kind==='subagent-settled'&&m.source.senderSessionId===task.child)
    if(index>=0)agent.inbox.splice('next-step',index,1,[])
    const latest=store.task(task.id)
    if(reason!=='completed'||latest.status!=='completed'||!latest.artifact)
      throw Error(latest.error||latest.correction||'原规划成员尚未交回有效候选')
    return latest
  }catch(error){
    if(!signal.aborted&&store.task(task.id).status!=='cancelled')
      store.update(task.id,{status:'failed',error:error.message.slice(0,500)})
    throw error
  }finally{
    off()
    signal.removeEventListener('abort',cancel)
  }
}

// A version upgrade may make a formerly unrecognised closed-form correction
// readable. Never resubmit arbitrary chat text or infer a missing choice.
// Bind both the retained draft and its correction to the billed child steps.
export function recheckCorrection(task,repair,calls,observation){
  const {header,events,inheritedEventCount=0}=observation
  if(!repair.references||header?.id!==task.child||header.parentSession!==task.owner)
    throw Error('交稿不属于原规划成员')
  const results=new Map()
  let original,step
  for(let i=inheritedEventCount;i<events.length;i++){
    const event=events[i]
    if(event.type==='step/start'){step=event;continue}
    if(event.type==='step/end'){step=null;continue}
    if(!step||event.type!=='assistant/message')continue
    const {message,turn,step:number}=event.data
    if(message?.role!=='assistant'||message.source?.kind!=='model'||turn!==step.data.turn||number!==step.data.step||
        !message.content.every(c=>c.type==='text'))continue
    const text=message.content.map(c=>c.text).join('')
    const characters=[...text].length // Same code-point units as the stream telemetry.
    const matching=calls.filter(r=>r.task===task.id&&r.session===task.child&&r.role==='planning'&&
      r.purpose==='lg-team-refinement'&&r.status==='completed'&&r.finish==='stop'&&
      Date.parse(r.started)>=step.time&&Date.parse(r.finished)<=event.time&&
      r.telemetry?.toolCalls===0&&r.telemetry.outputChars?.text===characters)
    if(text===repair.previous){
      original=matching.length===1?matching[0].id:null
      results.clear()
      continue
    }
    if(!original||matching.length!==1||matching[0].id===original)continue
    let corrected
    try{corrected=correctedText(text,repair)}catch{continue}
    results.set(corrected,{text:corrected,receipt:{draft:original,correction:matching[0].id,seq:event.seq}})
  }
  if(results.size!==1)throw Error(results.size?'原成员有多份相互冲突的修正，不能自动选择':'没有可核验的完整修正，保留原任务')
  return results.values().next().value
}

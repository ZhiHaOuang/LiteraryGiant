// A self-contained discussion uses the board and the author's words as its source.
export function boardDiscussion(task, previousDiscussion, firstTurn){
  if(!task || /(?:参考|查阅|读取|阅读|搜索|依据|对照|结合|根据).{0,16}(?:原文|正文|手稿|文件|前文|设定集|资料库)|\b(?:read|search|consult)\b.{0,25}\b(?:manuscript|files?|sources?)\b/i.test(task))return false
  if(/等我(?:先|再|确认|选择|决定|回复|答复)|等作者(?:答复|确认)后再|先别写|先不要写|正文|试写|续写|扩写|样章|另(?:外)?(?:写|给)|\b(?:draft|prose|manuscript)\b/i.test(task))return false
  return firstTurn && /(?:只|仅)(?:在|用)对话|\bonly in (?:this |the )?chat\b/i.test(task) ||
    (previousDiscussion && task.startsWith('【作者答复 '))
}

export function discussionRequest(options,work,board){
  const active=work.plan?.find(s=>s.status==='running')
  if(!work.discussion || work.delivery!=='chapter_plan' || !active || active===work.plan.at(-1))return null
  if(JSON.stringify(board).length>14000)return null
  const {provider,model,signal,sessionId,reasoningEffort,maxTokens,temperature}=options
  return {provider,model,signal,sessionId,reasoningEffort,maxTokens,temperature,purpose:'lg-chat-chapter-step',
    system:'你是本轮 Main。现在只解决“当前一步”，只依据作者原话、工作板和已经交付的结果。作者原话说明全局边界，当前一步才是这次交付范围。不要预先拟定后续章卡。工作板中的章节是规划，没有提供的正文或设定不可当成读过。这是可修订的创作草案。未指定的年代、地名、设施、人物等可留白，或选一个与现有材料相容的工作假设。要求提出候选时，给出候选与取舍就完成了这一步。作者保留的决定继续留白，其余创作选择由你暂拟。产出一个可被下一步直接采用或核对的具体文学结果。做完后只调用 lg_chat_progress，逐字带回当前步骤标题，summary 用作者的语言写本步结果，至多 220 字。',
    messages:[{role:'user',content:[{type:'text',text:JSON.stringify({作者原话:work.task,已有工作板:board,规划成员候选:work.candidate,前序公开成果:work.outcomes,当前一步:active.title})+'\n请现在只做当前一步；有规划成员候选时先核对并利用本步相关内容。做完调用 lg_chat_progress，completedTitle 逐字回传，summary 写具体结论。普通创作留白不需提问。只有作者明确保留的决定使当前步骤连候选也无法提出时，才返回“待确认：”和缺口。'}]}],
    tools:[{name:'lg_chat_progress',description:'把本步实际产出交回工作板，明确标记当前一步已完成。',parameters:{type:'object',properties:{completedTitle:{type:'string',enum:[active.title]},summary:{type:'string',maxLength:240}},required:['completedTitle','summary'],additionalProperties:false}}]}
}

export function completedDiscussionStep(work,title,revision){
  const active=work?.plan?.findIndex(s=>s.status==='running')
  if(!work?.discussion || work.dispatchedStep!==work.step || active==null || active<0 || active===work.plan.length-1 || title!==work.plan[active].title)throw Error('只能完成当前正在执行的讨论步骤。')
  if(work.dispatchedRevision!==revision)throw Error('作者已修改板面，请依据新版本重新完成当前一步。')
  return work.plan.map((s,i)=>({...s,status:i<=active?'done':i===active+1?'running':'queued'}))
}


// Some models return the actual work as prose. Keep the step open until Main explicitly
// files its result. Formatting a completed result is at most one additional request.
export async function* executeDiscussionStep(llm,request,onChunk){
  async function collect(options,stream=o=>llm.stream(o)){
    const chunks=[],calls=[];let text='',finish
    for await(const chunk of stream(options)){
      options.signal?.throwIfAborted();onChunk(chunk);chunks.push(chunk)
      if(chunk.type==='block-end'){
        if(chunk.block.type==='text')text+=chunk.block.text
        if(chunk.block.type==='tool-call')calls.push(chunk.block.name)
      }
      if(chunk.type==='finish')finish=chunk.reason
    }
    if(calls.length && (calls.length!==1 || calls[0]!=='lg_chat_progress' || finish?.kind!=='tool-calls')){
      const error={kind:'error',failure:{code:'INVALID_STEP_TOOL',message:'讨论步骤未能单独提交有效回执。'}}
      return {chunks:[...chunks.filter(c=>c.type==='usage'),{type:'finish',reason:error}],text:'',called:false,finish:error}
    }
    return {chunks,text:text.trim(),called:calls.length===1,finish}
  }
  const result=await collect(request)
  if(result.called || result.finish?.kind!=='stop' || /^待确认[：:]/.test(result.text)){yield* result.chunks;return}
  if(result.text && result.text.length<=16000){
    const active=request.tools[0].parameters.properties.completedTitle.enum[0]
    const prepared=await llm.prepareCall({provider:request.provider,model:request.model,maxTokens:Math.min(512,request.maxTokens??512)},request.signal,(controls,info)=>info.reasoning?.efforts.some(e=>e.id==='off')?{...controls,reasoningEffort:'off'}:controls)
    const recovery={...prepared.config,signal:request.signal,sessionId:request.sessionId,purpose:'lg-chat-step-receipt',
      system:'你是刚完成这一步的 Main。只从现有结果提取具体结论，提交一次 lg_chat_progress，summary 不超过 220 字；如果原结果已经给出候选、取舍、假设或章内安排，它就是可交回的成果，照实概括。未知的背景细节可留白。只在原结果明确表示无法给出任何可用成果时写“待确认：”和缺口。',
      messages:[{role:'user',content:[{type:'text',text:JSON.stringify({当前一步:active,刚刚生成的公开结果:result.text})+'\n现在提交完成回执。'}]}],tools:request.tools}
    const receipt=await collect(recovery,prepared.stream)
    const initialUsage=result.chunks.findLast(c=>c.type==='usage')?.usage
    if(initialUsage)for(const chunk of receipt.chunks.filter(c=>c.type==='usage')){
      const combined={}
      for(const key of Object.keys(chunk.usage))if(Number.isFinite(initialUsage[key])&&Number.isFinite(chunk.usage[key]))combined[key]=initialUsage[key]+chunk.usage[key]
      // Either of the two disjoint calls may omit a zero cache counter.
      for(const key of ['cacheReadTokens','cacheWriteTokens'])if(initialUsage[key]!=null||chunk.usage[key]!=null)
        combined[key]=(initialUsage[key]??0)+(chunk.usage[key]??0)
      const index=receipt.chunks.indexOf(chunk)
      receipt.chunks[index]={...chunk,usage:combined}
    }
    if(receipt.called || receipt.finish?.kind!=='stop' || /^待确认[：:]/.test(receipt.text)){yield* receipt.chunks;return}
  }
  yield {type:'finish',reason:{kind:'error',failure:{code:'MISSING_STEP_RECEIPT',message:'Main 未确认本步的具体结果，步骤仍在进行中。'}}}
}

// Preserve the complete result for later work. Only the collapsed panel summary is abbreviated.
export function discussionSummary(text){
  if(typeof text!=='string'||text.length>1200||text.includes('```'))throw Error('单步成果请控制在 1200 字内。')
  const full=text.trim()
  if(full.length<=240)return {summary:full}
  const excerpt=full.slice(0,230)
  const end=excerpt.lastIndexOf('。')
  return {summary:(end>=60?excerpt.slice(0,end+1):excerpt.replace(/[\uD800-\uDBFF]$/u,''))+'…',detail:full}
}

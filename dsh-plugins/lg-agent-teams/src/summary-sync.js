import {timeKeys,timeLabels,sameCue,subjectKey} from '../../lg-books/src/story-data/report-time.js'
import {isDeepStrictEqual} from 'node:util'
import {reviewFinding} from '../../lg-books/src/story-data/narrative-fields.js'
import {isSlot,attribution,trackFor} from './summary-domain.js'
import {progressObjection} from './summary-progress.js'
import {checkReportSummary} from './report-use.js'
import {previewOutcome} from './outline-request.js'
import {chapterPoint} from './manuscript.js'
import {hash} from './contracts.js'
import {previousSummary,priorSummary,priorKey,proposeSummary,reviewTarget} from './outline.js'
import {routedTools,runRoutedMember} from './chapter-review.js'
import {checkClockLead,normalizeSummary,unexplainedTimeLoss,verifySummaryWrite} from './summary-record.js'
import {summaryRequest,summaryForms,summaryTools,extraChapters,compatibleMaterial,reviewPlot} from './summary-member.js'
import {reportedLines,overlapsSpeech,speechContext,speechObjection} from './summary-speech.js'

// An indexed title is a pointer. Reopen the current Main and deliver the
// actual manuscript, never the extracted candidate, to both members.
function baseline(outline,source,task){
  const {id,module}=source.summary_target
  const prior=priorSummary(outline,source,id,module)
  if(task.context_read&&task.outline_priors?.[priorKey(id,module)]!==prior.revision)
    throw Error('本次阅读所依据的摘要版本已变化，请重新核对')
  return prior
}

export function summaryStep(request,outline,store,task,source){
  const prior=baseline(outline,source,task)
  let target
  if(task.outline_action==='review'){
    const diff=reviewTarget(outline,store,source,task)
    const {comparison,omitted}=store.task(task.inputs[0]).artifact
    target={...diff,comparison,omitted}
  }else if(task.revises_review){
    // Re-open only the draft rejected on this exact source and revision.
    // Pass a reference through dispatch, not a second copy of the manuscript.
    const review=store.task(task.revises_review)
    if(!trackFor(source.summary_target.module)||review?.owner!==task.owner||review.source_id!==task.source_id||
       review.status!=='completed'||review.outline_action!=='review'||review.artifact?.status!=='rejected')
      throw Error('只能补提本次独审退回的同一事项')
    const diff=reviewTarget(outline,store,source,review)
    if(diff.status!=='rejected'||diff.token!==review.artifact.token||diff.reviewer!==review.child||
       diff.changes.length!==1||diff.changes[0].after.expected_revision!==prior.revision||
       !isDeepStrictEqual(diff.changes[0].before,prior.item))
      throw Error('退回稿与当前版本不符，请重新核对')
    target=diff
  }
  const step=summaryRequest({request,source,prior,target,task})
  const {id,module}=source.summary_target
  return {step,key:priorKey(id,module),revision:prior.revision}
}

export function submitSummary(outline,books,source,task,input){
  const prior=baseline(outline,source,task)
  const proposal=normalizeSummary(input,source,prior)
  const {text,basis,evidence}=proposal.changes[0]??{}
  const comparison={comparison:input.comparison,...input.omitted&&{omitted:input.omitted}}
  if(task.summary_read_only)return {status:'read_only',...comparison,
    revision:prior.revision,...text&&{text,basis,evidence,...input.fact&&{fact:input.fact}}}
  const receipt=proposeSummary(outline,books,source,task,proposal)
  return {...receipt,...comparison}
}

function claimRef(source,target,at,quote){
  return 1+target.changes[0].after.evidence.findIndex(e=>{
    const p=chapterPoint(source,e)
    return p&&'c'+p.chapter+'p'+p.paragraph===at&&e.quote.includes(quote)
  })
}

// In “only A can B because C”, moving C in front of A can silently
// narrow the set. Ask for a clearer sentence only on a literal overlap.
// Separate, cited support for the narrower class remains reviewable.
function narrowerWorldRule({text,evidence}){
  for(const {quote} of evidence){
    for(const [,group,cause] of quote.matchAll(/(?:只有|唯有)([\p{Script=Han}]{2,16}?)才[^。！？；\n]{1,54}?[，,]因为([^。！？；\n]{4,110})/gu)){
      for(const [,phrase] of text.matchAll(/(?:只有|唯有)([^，,。！？；\n]{4,70})/gu)){
        const end=phrase.indexOf('的'+group)
        if(end<4||phrase.startsWith(group))continue
        const narrower=phrase.slice(0,end+1+group.length)
        if(evidence.some(e=>e.quote.includes(narrower)))continue
        if([...phrase.slice(0,end).matchAll(/(?=(\p{Script=Han}{4}))/gu)].some(([,p])=>cause.includes(p)))
          return '引文把“'+group+'”列为适用对象。摘要可能把原因变成了额外门槛，请分开写适用范围与解释；若另有限制须有独立引文。'
      }
    }
  }
}

// The reviewer identifies the speaker. This checks that both the name
// and its location survive in the saved evidence, not who was speaking.
function speakerRef(source,target,{marker,speaker,at,quote,speaker_at=at}){
  if(!speaker?.trim()||!marker.includes(speaker))return 0
  const named=new Set()
  let sameParagraph=false
  for(const [index,e] of target.changes[0].after.evidence.entries()){
    const p=chapterPoint(source,e)
    if(!p)continue
    const point='c'+p.chapter+'p'+p.paragraph
    const context=speechContext(source,p)
    if(!context)continue
    const {line,outside}=context
    if(!outside.includes(speaker))continue
    if(point===speaker_at&&point===at)sameParagraph=true
    const offset=line.indexOf(e.quote)
    if(offset<0||!outside.slice(offset,offset+e.quote.length).includes(speaker))continue
    if(point===speaker_at)return index+1
    named.add(point)
  }
  if(!sameParagraph)return 0
  // The locator can cover the rest of a short speech. If a separate
  // quotation names the speaker, ask the reviewer to bind it explicitly.
  if(named.size)throw Error('发言段的短引未收录署名。请核对 proposal.evidence，用 speaker_at 明确选择署名引文（'+[...named].join('、')+'），若无法确认发言人请退回。')
  return claimRef(source,target,at,quote)
}

function worldObjection(source,target,lines,scope){
  const issue=narrowerWorldRule(target.changes[0].after)
  if(issue||!lines.length&&source.summary_target.module!==attribution)return issue
  if(!scope&&source.summary_target.module===attribution)throw Error('批准规则归属须提供 world_scope 及主张的原文位置')
  if(!scope)return '引用对话或转述时需独立核实说法来自谁。仅有说法或传闻时，在摘要里保留归属，不能当成旁白确认的规则。'
  const {voice,at,quote,marker,speaker,speaker_at}=scope
  const options=summaryForms.lg_outline_review.properties.world_scope.properties.voice.enum
  if(!options.includes(voice)||Object.keys(scope).some(k=>!['voice','at','quote','marker','speaker','speaker_at'].includes(k))||
    speaker!==undefined&&(typeof speaker!=='string'||speaker.length>32||voice!=='人物说法')||
    speaker_at!==undefined&&(typeof speaker_at!=='string'||voice!=='人物说法')||
    marker!==undefined&&(typeof marker!=='string'||marker.trim().length<2||marker.length>48)||
    typeof at!=='string'||typeof quote!=='string'||!quote.trim()||quote.length>500)
    throw Error('world_scope 须核实发言性质、实际段号和逐字引文')
  const claim=claimRef(source,target,at,quote)
  if(voice==='未明'||!claim)
    return '环境依据未明或未在本项引文中找到。保留原来的消息来源与适用条件，重新逐字引用。'
  // Two people may say the same words. A longer, attributed citation
  // can disambiguate them. Don't borrow another citation's speaker.
  if(voice==='人物说法')lines=lines.filter(line=>line.reference===claim)
  const conflict=speechObjection(lines,scope,target.changes[0].after.text)
  if(conflict)return conflict
  if(voice==='叙述明示'){
    if(lines.some(line=>line.at===at&&overlapsSpeech(line,quote)))
      return '这段原句是引语，不能单凭它判定旁白已证实。请保留发言归属，或另引直接交代这一规则的叙述。'
  }else{
    const {text}=target.changes[0].after
    // A source action can identify the speaker but cannot label a
    // summary. Correct only the review call when the reviewer copied
    // the signature itself and the proposal already names the speaker.
    if(voice==='人物说法'&&speaker?.trim()&&marker?.includes(speaker)&&!text.includes(marker)&&
      text.includes(speaker)&&claimRef(source,target,speaker_at??at,marker.trim())&&
      lines.some(line=>line.at===at&&overlapsSpeech(line,quote))&&speakerRef(source,target,scope))
      throw Error('marker 误用了原文署名。请从 proposal.text 逐字选取完整的归属短语，原文署名的位置用 speaker_at。若摘要未说明消息归属或无法核实，须退回。')
    if(!marker||marker.trim()===text.trim()||!text.includes(marker)||
      voice==='人物说法'&&lines.some(line=>line.at===at&&line.speech.includes(marker.trim())))
      return '人物说法或传闻须在摘要中明确保留归属。请补上来源并核实，不能提升为无条件的世界事实。'
    if(voice==='人物说法'&&!lines.some(line=>line.at===at&&overlapsSpeech(line,quote)))
      return '人物说法的主张引文未覆盖发言内容。请用 at 和 quote 引用实际主张，另段署名只用于 speaker_at。'
    if(voice==='人物说法'&&!speakerRef(source,target,scope))
      return '发言人未在所指依据的引语外核实。请核准发言人。同段有署名时直接核实，另段须补引含姓名或称呼的原句，避免把听者或话中人物当成发言人。'
  }
}

function plotObjection(source,target,scope){
  if(!scope)return '尚未独立核实题名动作的落点。明确摘要写到哪一步，引用该步本身的原句，另一起事件不入本项。'
  const {focus,stage,at,quote}=scope
  const {properties}=summaryTools(source.summary_target).lg_outline_review.properties.plot_scope
  if(Object.keys(scope).length!==5||typeof focus!=='string'||!focus.trim()||focus.length>80||
    !properties.stage.enum.includes(stage)||!properties.scope.enum.includes(scope.scope)||
    typeof at!=='string'||!/^c[1-9]\d*p[1-9]\d*$/u.test(at)||typeof quote!=='string'||!quote.trim()||quote.length>500)
    throw Error('请逐项核对 plot_scope 的题名动作、进度、范围及直接原句')
  if(scope.scope!=='切题')return '审查未确认整条都在题名范围内。只写到“'+focus+'”这一步，去掉单独成立的旁支。'
  if(!claimRef(source,target,at,quote))return '审查给出的“'+focus+'”的落点未在候选引文中核实。请重读 '+at+'，若原文支持须直接引用实际进展，不能用前序步骤代替。'
  return progressObjection(source,scope,target.changes[0].after.evidence)
}

function checkedDecision(source,target,lines,input){
  let {decision,reason,plot_scope,world_scope}=input
  const plot=reviewPlot(source,target)
  // An ungrounded approval cannot produce a token. Send a concrete
  // objection back through the same bounded correction round as a peer veto.
  const world=source.summary_target.section==='world'&&target.status==='pending'
  if((plot||world)&&decision==='approved'){
    const objection=plot?plotObjection(source,target,plot_scope):worldObjection(source,target,lines,world_scope)
    if(objection){
      decision='rejected'
      reason=objection
    }
  }
  const plotReview=plot&&decision==='approved'?{
    focus:plot_scope.focus.trim(),stage:plot_scope.stage,claim:claimRef(source,target,plot_scope.at,plot_scope.quote)
  }:undefined
  const worldOrigin=(lines.length||world&&source.summary_target.module===attribution)&&decision==='approved'?{
    voice:world_scope.voice,claim:claimRef(source,target,world_scope.at,world_scope.quote),
    ...world_scope.voice==='人物说法'&&{speaker:speakerRef(source,target,world_scope)}
  }:undefined
  if(isSlot(source.summary_target)&&target.status==='pending'&&decision==='approved'){
    if(world&&!input.authority_check)throw Error('请在 authority_check 独立核对规则主体、权责动作和原文限定')
    const {focus,...expected}=target.changes[0].after.fact
    const checked=plot?{stage:plotReview.stage,claim:plotReview.claim}:{...input.authority_check,...worldOrigin}
    if(!isDeepStrictEqual(checked,expected))
      return {decision:'rejected',reason:'独审与提议的阶段、权责范围、消息归属或主张引文不一致。请从正文重核 fact 与 text，并确保 claim 指向该步的直接引文。'+reason.slice(0,800)}
    return {decision,reason,checked,...worldOrigin&&{worldOrigin},...plotReview&&{plotReview}}
  }
  return {decision,reason,...worldOrigin&&{worldOrigin},...plotReview&&{plotReview}}
}

// A manual chapter selection doesn't use the indexed summary workflow.
// Apply the same checks to the corresponding member of a linked batch.
export function manualSummaryDecision(source,target,input){
  const {plot_scope,world_scope,...vote}=input
  if(['plotReview','worldOrigin','plotItem','worldItem'].some(k=>Object.hasOwn(vote,k)))throw Error('请按原文核对进度与说法，不能直接填写内部引文序号')
  const result={...vote}
  for(const section of ['plot','world']){
    const rows=target.changes.filter(c=>c.after.section===section)
    const scoped=section==='plot'?plot_scope:world_scope
    if(!rows.length){
      if(scoped!==undefined)throw Error('本批没有对应的摘要')
      continue
    }
    if(vote.decision!=='approved')continue
    if(rows.length!==1)throw Error('请按题名单独提议、审查情节或环境摘要')
    const single={...target,changes:rows,status:'pending'}
    const bound={...source,summary_target:rows[0].after}
    const lines=reportedLines(bound,single)
    if(section==='world'&&!lines.length&&world_scope!==undefined)throw Error('本次引文没有需判明的说法')
    const check=checkedDecision(bound,single,lines,input)
    if(check.decision==='rejected')return {decision:'rejected',reason:check.reason}
    if(target.changes.length>1&&(check.plotReview||check.worldOrigin))result[section+'Item']=rows[0].after.id
    Object.assign(result,check)
  }
  return result
}

function checkedTrack(source,target,{decision,reason,finding}){
  if(decision!=='approved'||target.status!=='pending')return {decision,reason}
  if(!finding)throw Error('批准新判断时请提供 finding 并独立定位两端原句')
  const {before,after}=target.changes[0]
  const loss=unexplainedTimeLoss(source,before,after,reason)
  if(loss)return {decision:'rejected',reason:'独审未复核撤下的时间依据。'+loss+reason.slice(0,800)}
  const {evidence,fact,text}=after
  // A reviewer cannot amend a proposal. Catch a concrete deletion the
  // reviewer claims to have made while the quoted words are still present.
  for(const clause of reason.split(/[。；！？\n]/u)){
    if(!/(?:已(?:经)?|予以)(?:删|移除|去掉|剔除)/u.test(clause))continue
    for(const [,term] of clause.matchAll(/[“「"]([^”」"\n]{2,60})[”」"]/gu)){
      if([text,fact.start,fact.result,fact.scope].some(s=>s?.includes(term)))
        return {decision:'rejected',reason:'独审不能修改原稿。评语说已删除，但「'+term+'」仍在提议中。请按正文重新核对。'+reason.slice(0,800)}
    }
  }
  function ref({at,quote}={}){
    if(typeof quote!=='string'||!quote.trim())return 0
    const positions=evidence.flatMap((e,i)=>{
      const p=chapterPoint(source,e)
      return p&&'c'+p.chapter+'p'+p.paragraph===at&&e.quote.includes(quote)?[i+1]:[]
    })
    // A shared fragment in two citations is not an independent match.
    return positions.find(i=>evidence[i-1].quote===quote)??(positions.length===1?positions[0]:0)
  }
  const checked={...finding,anchor:ref(finding.anchor),claim:ref(finding.claim),
    ...finding.speaker&&{speaker:ref(finding.speaker)}}
  if(!checked.anchor||!checked.claim||finding.speaker&&!checked.speaker)
    throw Error('finding 的每个 at 和 quote 须唯一对应提议里的一条引文，请重核原句和段号')
  if(finding.timing||fact.timing){
    const t=finding.timing
    const fail=field=>({decision:'rejected',reason:'独审与提议的'+field+'依据不同。请按每个时间词实际修饰的动作复核，缺证留空。'+reason.slice(0,800)})
    if(!t||!fact.timing||subjectKey(t.subject)!==subjectKey(fact.timing.subject)||
        ref(t.report)!==fact.timing.report||!t.report.quote.includes(t.subject))return fail('转述对象或发言原引')
    const timing={subject:fact.timing.subject,report:ref(t.report)}
    for(const key of timeKeys){
      const cue=fact.timing[key]?.cue
      if(!cue&&!t[key])continue
      const n=ref(t[key])
      if(!cue||!n||n!==fact.timing[key].ref||!t[key].quote.includes(t[key].cue)||
        !sameCue(key,cue,t[key].cue,evidence[n-1].quote))return fail(timeLabels[key]+'时间')
      timing[key]={ref:n,cue}
    }
    checked.timing=timing
  }
  if(!isDeepStrictEqual(checked,reviewFinding(fact)))
    return {decision:'rejected',reason:'独审与提议的阶段、归属或两端依据不同，请重读原文并核对 fact 和 text。'+reason.slice(0,820)}
  try{checkReportSummary(after)}
  catch(error){
    return {decision:'rejected',reason:'摘要与独审通过的时间字段矛盾。'+error.message.slice(0,360)}
  }
  return {decision,reason,checked}
}

export function assessSummary(outline,store,source,task,input){
  const prior=baseline(outline,source,task)
  const target=reviewTarget(outline,store,source,task)
  const proposal=store.task(task.inputs[0])
  const {other_material,plot_scope,world_scope,authority_check,decision:requested,reason:note}=input
  const rule=source.summary_target.module===attribution&&target.status==='pending'
  const plot=reviewPlot(source,target)
  const track=trackFor(source.summary_target.module)
  const lines=track?[]:reportedLines(source,target)
  const extra=extraChapters(source,prior,target)
  if(task.summary_read_only||!proposal.summary_sync||proposal.summary_read_only||
    proposal.outline_priors?.[priorKey(source.summary_target.id,source.summary_target.module)]!==prior.revision||
    !['approved','rejected'].includes(requested)||!note?.trim()||note.length>1000||
    Object.keys(input).length!==2+Number(other_material!==undefined)+Number(plot_scope!==undefined)+Number(world_scope!==undefined)+Number(authority_check!==undefined)+Number(input.finding!==undefined)||
    input.finding!==undefined&&(!track||target.status!=='pending'||requested!=='approved')||
    plot_scope!==undefined&&!plot||world_scope!==undefined&&!lines.length&&!rule||authority_check!==undefined&&!rule||
    other_material!==undefined&&(!extra.length||!summaryForms.lg_outline_review.properties.other_material.enum.includes(other_material)))
    throw Error('需要独立核对同一版摘要并给出判断依据')
  if(extra.length&&requested==='approved'&&!compatibleMaterial.includes(other_material))
    throw Error('请用 other_material 整体评估补充章。遗漏、反例或效力不明须 rejected 并解释，不能直接批准')
  if(track&&target.status==='no_change'&&requested==='approved')checkClockLead(source,prior.item,note,'reason')
  const checked=track?checkedTrack(source,target,input):checkedDecision(source,target,lines,input)
  const {plotReview,worldOrigin,decision,reason}=checked
  const unchanged=previousSummary(source,prior.item)?'needs_review':'no_change'
  const result=target.status==='no_change'?{status:decision==='approved'?unchanged:'rejected'}:
    outline.review(source.path,target.token,isSlot(source.summary_target)?
      {items:[{ref:target.review_items[0].ref,decision,reason,...checked.checked&&{checked:checked.checked}}]}:
      {decision,reason,...worldOrigin&&{worldOrigin},...plotReview&&{plotReview}},task.child)
  return {...result,reason,...other_material&&{other_material},
    ...worldOrigin&&{world_scope:{voice:worldOrigin.voice,at:world_scope.at,...world_scope.speaker_at&&{speaker_at:world_scope.speaker_at}}},
    ...plotReview&&{plot_scope:{focus:plotReview.focus,stage:plotReview.stage,at:plot_scope.at}}}
}

function written(item,source){
  const {text,basis,evidence}=item
  return {text,basis,...item.fact&&{fact:item.fact},evidence:evidence.map(e=>{
    const point=chapterPoint(source,e)
    const ch=point&&source.chapters.find(c=>c.number===point.chapter)
    if(!ch||!ch.paragraphs[point.paragraph-1]?.includes(e.quote))
      throw Error('摘要引文未能定位到本次原文版本')
    return point
  })}
}

const tagFor=({source_id,commit_approved})=>'summary-'+hash({source_id,commit_approved}).slice(0,28)
export function summaryReceipt(store,agent,args){
  const key=tagFor(args)+'-0-propose'
  return store.tasks(agent.id).find(t=>t.operation===key&&t.source_id===args.source_id)?.summary_receipt
}

function guidance(status,revision,stale,worldScope){
  const voice=worldScope?.voice
  const attribution=voice==='人物说法'||voice==='传闻'?
    '独审判定为'+voice+'。答复须保留归属，不建议删除来源或改成客观设定。另有直接叙述时需重新核对。':''
  if(status!=='rejected'&&status!=='needs_review')return {notice:stale?
    '本次未更新。旧版依据已过期，尚无独立核准的新版依据，原档保留待核查。':
    '只核对了该目录事项和列明的依据章。只有 written 表示本次独立审查后写入 Main，不代表作者确认或全书核对。'+attribution}
  const result=status==='rejected'?'两轮独立审查均退回。':'新版依据尚未获独立核准。'
  const prior=!revision?'本项尚无登记值。':stale?'旧版依据已过期，原档保留待核查，不能作为当前结论。':
    '第 '+revision+' 版仍为登记值，本轮未确认其适用性。'
  return {next:'author',notice:result+'本次未写入 Main。'+prior+
    '说明末轮审查指出的问题，请作者明确范围或补充依据。不得自动重试、改题或绕过审查。'}
}

export async function syncSummary(runtime,{source_id,commit_approved}){
  const {agent,ctx,source,signal,route,active,store,outline}=runtime
  const {section,title,id}=source.summary_target
  const read=()=>priorSummary(outline,source,id,source.summary_target.module)
  const tag=tagFor({source_id,commit_approved})
  const previous=summaryReceipt(store,agent,{source_id,commit_approved})
  if(previous){
    if(previous.revision!==read().revision)throw Error('上次核对后摘要已变化，请重新定位')
    return previous
  }
  const initial_revision=read().revision
  const run=async(action,inputs,round)=>{
    const op=tag+'-'+round+'-'+action
    const perform=operation=>runRoutedMember(ctx,agent,{assignment:{
      role:'analysis',source_id,operation,objective:source.brief,outline_action:action,inputs
    }},signal,route,active,store)
    try{return await perform(op)}
    catch(error){
      signal.throwIfAborted()
      if(action!=='review'||!trackFor(source.summary_target.module))throw error
      const failed=store.tasks(agent.id).find(t=>t.operation===op)
      // No automatic retry of a rejection, transport failure, invalid
      // submission, change of version or exhausted experiment budget.
      if(failed?.status!=='failed'||failed.stop_reason!=='max-tokens'||failed.artifact||
         failed.outline_errors||failed.sync_step!=='lg_outline_review'||failed.sync_requests!==1||
         failed.source_id!==source_id||!isDeepStrictEqual(failed.inputs,inputs)||
         store.memberAtLimit(failed.id)||store.requestSnapshot(agent.id).budget.remaining===0||
         read().revision!==initial_revision)throw error
      const proposal=store.task(inputs[0]).artifact
      if(proposal?.token?outline.inspect(source.path,proposal.token).status!=='pending':proposal?.status!=='no_change')throw error
      route.summaryRetry=failed.id
      try{return await perform(op+'-retry')}finally{delete route.summaryRetry}
    }
  }
  const invoke=routedTools(ctx,agent,signal,route)
  const rounds=[]
  function finish(status,extra={}){
    const {revision,worldOrigin}=read()
    if(revision!==initial_revision+Number(status==='written'))throw Error('核实时摘要已变化，请重新定位')
    const stale=source.author_request?.previous_summary&&status!=='written'
    const scope=rounds.at(-1).world_scope??(status==='no_change'?worldOrigin:undefined)
    const receipt=previewOutcome(source.author_request,{status,section,title,...isSlot(source.summary_target)&&{module:source.summary_target.module},read:source.chapters.map(c=>c.number),initial_revision,revision,rounds,
      count:Number(status==='written'),...scope&&{source_voice:scope.voice},...guidance(status,revision,stale,scope),...extra})
    if(source.author_request?.multiple_items&&['written','no_change','read_only'].includes(status)){
      receipt.coverage='只核过「'+trackFor(source.summary_target.module).label+'」。请对照原 choices 和预览，有其他独立变化时继续调用对应 source_id。已在摘要中提过不等于已分项审查。无独立依据不必调用。'
    }
    store.update(rounds[0].proposal,{summary_receipt:receipt})
    return receipt
  }
  for(let round=0;round<2;round++){
    signal.throwIfAborted()
    const proposal=await run('propose',[],round)
    const part={proposal:proposal.id,comparison:proposal.artifact.comparison}
    if(proposal.artifact.omitted)part.omitted=proposal.artifact.omitted
    rounds.push(part)
    if(!commit_approved){
      if(proposal.artifact.status!=='read_only')throw Error('预览不得提交摘要')
      return finish('read_only',{reading:proposal.artifact})
    }
    const review=await run('review',[proposal.id],round)
    const {status,reason,token}=review.artifact
    Object.assign(part,{review:review.id,status,reason})
    if(review.artifact.other_material)part.other_material=review.artifact.other_material
    if(review.artifact.plot_scope)part.plot_scope=review.artifact.plot_scope
    if(review.artifact.world_scope)part.world_scope=review.artifact.world_scope
    if(status==='no_change'||status==='needs_review')return finish(status)
    if(status==='rejected'){
      if(round===0){
        route.feedback=reason
        if(token&&trackFor(source.summary_target.module))route.rejectedReview=review.id
      }
      continue
    }
    if(status!=='approved'||!token||token!==proposal.artifact.token)throw Error('未取得独立批准的同一版摘要')
    const diff=reviewTarget(outline,store,source,store.task(review.id))
    if(diff.changes[0]?.after.expected_revision!==initial_revision)throw Error('比较期间摘要已变化，请重新定位')
    const result=await invoke('lg_team_outline_commit',{review_task_id:review.id})
    if(result.status!=='committed'||result.token!==token)throw Error('未收到该摘要的提交回执')
    const actual=verifySummaryWrite(read(),diff)
    return finish('written',{written:written(actual,source)})
  }
  return finish('rejected')
}

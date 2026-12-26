import {presetIds,presetCatalog,presetPrompt,closedCheckPrompt,presetHash,mainPresetTools} from './presets/roles.js'
import {createTelemetry} from './src/telemetry.js'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {resumePlanner,recheckCorrection} from './src/plan-repair.js'
import z from '@deepseek-ai/schemastery'
import {roles,roleOf,rolePrompt,promptHash,coordinator} from './src/roles.js'
import {hash,artifactSchemas,objectSchema,validateArtifact,hanCount,planningMetrics,planningFeedback,planningParameters,planningLimits,evidenceDraft,correctionNote,patchEvidence} from './src/contracts.js'
import {bookForAgent,prepareSource,numberedChapters,planningBasis,planningSource,verifySource,reviewObjective,writingCard} from './src/context.js'
import {taskTools,proposalSchema,reviewSchema,priorKey,priorSummary,proposeSummary,reviewTarget,repairTarget,outlineProtocols,reviewInput,itemParameters} from './src/outline.js'
import {scanSchema,blindObjective,auditPlan,captureScan,reconcileScan,assessReview,correctionLimit} from './src/outline-audit.js'
import {beliefForm,beliefParameters,beliefProposal,beliefInstruction,beliefFormHint} from './src/outline-facts.js'
import {syncForms,syncRequest,syncScan,syncProposal,syncVerdict} from './src/belief-sync.js'
import {syncSchema,syncBeliefs} from './src/outline-sync.js'
import {chapterReviewRequest,delegationAllowed,reviewChapter,reviewNotice,runRoutedMember} from './src/chapter-review.js'
import {requestedChapters,continuationTarget} from './src/chapter-selection.js'
import {checkBindings} from './src/planning-evidence.js'
import {needsRefinement,refinementRequest,receiveRefinement,parseRefinement,carryEvidence,correctionFor,correctedText} from './src/planning-refinement.js'
import {prepareContinuation,planningHistory} from './src/planning-context.js'
import {TeamStore,memberLimitMessage,memberRequestLimit} from './src/store.js'
import {createBookUsageReader} from './src/session-usage.js'
import {createTrials,trialRequest,trialInputs,trialSubmission,verifyTrialSource} from './src/trial.js'
import {createCharacterStudies,studyPurpose} from './src/character-study.js'

export const name='lg-agent-teams'
export const inject=['literaryBooks','agents','subagents','tools','systemPrompt','llm']
export const Config=z.object({stateDirectory:z.string().default(''),budgetMode:z.union([z.const('auto'),z.const('limited'),z.const('usage')]).default('auto'),budgetId:z.string().default('literary-teams-v1'),requestLimit:z.number().step(1).min(1).max(100).default(100),provider:z.string().default(''),model:z.string().default(''),methods:z.boolean().default(true),activation:z.union([z.const('preset'),z.const('registered-book')]).default('preset')})
const s={type:'string'},integer={type:'integer'},strings={type:'array',items:s}
class EvidenceCorrection extends Error {}
const mainTools=['lg_team_catalog','lg_team_prepare','lg_team_delegate','lg_team_result','lg_team_cancel','lg_team_outline_commit','lg_chat_read','lg_chat_update','lg_chat_progress']
function summary(task){
  const {id,role,child,status,source_id,error}=task
  const result={id,role,child,status,source_id,error}
  if(task.closed_check && status==='completed'){
    const {findings,unknowns}=task.artifact
    result.review_outcome=findings.length?'issues_found':unknowns.length?'insufficient_evidence':'no_findings'
  }
  return result
}

/** Reuses native DSH activations and automatic parent delivery. No custom model loop. */
export function apply(ctx,config){
  const directory=config.stateDirectory||(ctx.get('profileContext')?.dir&&join(ctx.get('profileContext').dir,'lg-agent-teams'))
  if(!directory)throw Error('请配置文学协作状态目录')
  // Interactive App usage has its own meter; old experiment budgets stay immutable.
  // Old profile patches replace whole configs and may omit the new field.
  // Auto keeps installed App profiles count-only and bare experiment mounts bounded.
  const usageOnly=config.budgetMode==='usage'||config.budgetMode==='auto'&&!!ctx.get('profileContext')
  const store=new TeamStore(directory,usageOnly?'interactive-usage':config.budgetId,usageOnly?null:config.requestLimit),releases=new Map(),active=new Map()
  try{store.claimRuntime()}catch(error){store.close();throw error}
  const books=ctx.literaryBooks
  const outline=()=>{
    const service=ctx.get('literaryStoryData') ?? ctx.get('literaryOutline')
    if (!service) throw Error('请先启用 lg-storydata')
    return service
  }
  const selected=agent=>agent&&ctx.get('agentPresets')?.composedPreset(agent.ctx)
  const isNew=agent=>selected(agent)==='lg'
  const managed=agent=>!!agent&&(!!store.taskForChild(agent.id)||isNew(agent)||config.activation==='registered-book'&&!!bookForAgent(books,agent))
  const rootTools=agent=>isNew(agent)?mainPresetTools:mainTools
  const checkSource=source=>source.schema==='lg.team-trial.v1'
    ?verifyTrialSource(books,source,ctx.get('literaryChat')):verifySource(books,source,ctx.get('literaryChat'))
  function checkCard(task){
    if(task.chapter_card&&ctx.get('literaryChat')?.read(task.owner).revision!==task.chapter_card.revision)throw Error('试写所用章卡版本已变化，请重新核对')
  }
  function upstream(task){
    checkCard(task)
    return task.inputs.map(id=>{
      const t=store.task(id)
      if(t.owner!==task.owner||t.source_id!==task.source_id||t.status!=='completed')throw Error('上游任务未完成或来源范围不同')
      checkCard(t)
      if(t.role==='writing'&&task.draft_hashes&&hash(t.artifact.text)!==task.draft_hashes[id])throw Error('写作候选版本已变化，请重新准备任务')
      return {id,role:t.role,candidate:true,artifact:t.artifact}
    })
  }
  const planningTurns=new WeakSet(),refinements=new WeakMap(),outlineStops=new WeakSet()
  const pendingReviews=new WeakMap(),memberRoutes=new WeakMap(),standardReviews=new WeakSet()
  const trials=createTrials(ctx,store,memberRoutes,active)
  const characters=createCharacterStudies(ctx,store,config)
  const routed=exec=>!!exec.callId&&memberRoutes.get(exec.agent)?.callId===exec.callId
  const standardTools=new Set(['lg_team_prepare','lg_team_delegate','lg_team_result','lg_team_cancel'])
  const root=exec=>{
    const agent=exec.agent,book=bookForAgent(books,agent)
    if(!agent||agent.session.header.parentSession||!book||book.archived)throw Error('请在已登记作品的主会话中执行')
    if(!managed(agent)){
      if(selected(agent)!=='standard'||!standardTools.has(exec.name))throw Error('此操作需要 LG 主 Agent 会话')
      if(!routed(exec))standardReviews.add(agent)
    }
    store.bind(agent.id,'coordinator',book.path)
    return agent
  }
  const own=(agent,id)=>{const task=store.task(id);if(task.owner!==agent.id||task.role==='character')throw Error('任务不属于当前主会话');return task}
  const member=exec=>{const task=exec.agent&&store.taskForChild(exec.agent.id);if(!task||!['starting','running'].includes(task.status))throw Error('当前成员没有可执行任务');return task}
  const register=(name,description,parameters,execute)=>ctx.tools.register({name,description,parameters,
    output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
    async execute(args,exec){
      exec.signal.throwIfAborted();let value
      try{value=await execute(args,exec)}catch(error){
        if(error instanceof EvidenceCorrection)throw error
        if(name.endsWith('_submit'))throw Error(error.message+'。修正后重交完整对象（含原本正确的字段），不是局部补丁。')
        throw error
      }
      if(name.endsWith('_submit')||['lg_outline_propose','lg_outline_review'].includes(name)||(['lg_team_delegate','lg_team_result'].includes(name)&&['starting','running'].includes(value.status)))exec.concludeTurn()
      return value
    },
  })
  register('lg_team_catalog','查看当前三种文学职责、用途和输出；不启动模型。',objectSchema({}),(_args,exec)=>({roles:roles.map(({id,name,description,output,version})=>({id,name,description,output,version,...isNew(exec.agent)?{version:'preset-v1',preset:presetIds[id],executor:'native'}:{}}))}))
  const prepareSchema=objectSchema({chapters:{type:'array',items:integer},through_chapter:integer,brief:s})
  prepareSchema.properties.outline_target={...objectSchema({id:s,module:s}),description:'仅定向更新一个人物模块时使用。固定人物 ID 与 core@2 模块，仅核对正文和该模块 Main，不注入提取候选。'}
  prepareSchema.properties.outline_target.properties.title={type:'string',description:'可同时绑定人物的登记名称，使用精简的逐项提议工具。'}
  prepareSchema.properties.outline_target.properties.subject={type:'string',description:'仅限 core@2.state。只核对该人物对指定对象的认知时，填对象的准确名称。'}
  prepareSchema.properties.min_han={type:'integer',description:'作者明确的最少汉字数；未要求时省略。'}
  prepareSchema.properties.max_han={type:'integer',description:'作者明确的最多汉字数；未要求时省略。'}
  register('lg_team_prepare','为当前作品固定 1—8 个章号、阅读截止位置和完整作者要求。有明确汉字范围时填写 min_han/max_han，程序在交稿时执行检查。返回来源 ID。Standard 在已登记作品中审读现有正文时，可用此工具准备来源，再委派 analysis 独立举证。章节缺正文时请向作者说明缺口。',prepareSchema,(args,exec)=>{
    const agent=root(exec),book=bookForAgent(books,agent),source=prepareSource(books,book.path,args),id=store.source(agent.id,source)
    return {source_id:id,book:book.name,chapters:source.chapters.map(({number,title,version_id})=>({number,title,version_id})),records:source.records.length,brief:source.brief,constraints:source.constraints,fingerprint:source.fingerprint}
  })
  register('lg_team_source','读取当前主会话已经固定的完整正文和资料。不得指定任意路径或扩大章节范围。',objectSchema({source_id:s}),(args,exec)=>{
    const agent=root(exec),source=store.readSource(agent.id,args.source_id)
    if(source.path!==bookForAgent(books,agent)?.path)throw Error('来源与当前作品不同')
    checkSource(source)
    const {path:_path,...visible}=source
    return {...visible,chapters:numberedChapters(source),candidate:true}
  })
  const delegateSchema=objectSchema({role:{type:'string',enum:roles.map(r=>r.id)},source_id:s,objective:s,inputs:strings,operation:s})
  delegateSchema.properties.closed_check={type:'boolean',description:'仅分析成员核对叙事连续性时设为 true；允许零发现。'}
  delegateSchema.properties.focus={type:'string',description:'可选。仅封闭核对。逐字选取作者列明的一个分项，不改写原范围。'}
  delegateSchema.properties.chapter_card=objectSchema({number:integer,revision:integer})
  delegateSchema.properties.chapter_card.description='仅 writing，按作者本轮明确点名的单一章卡试写，例如“按第3章章卡试写”。传章号及工作板当前版本，仍为候选。'
  delegateSchema.properties.outline_action={type:'string',enum:['propose','review','discover'],description:'仅在作者要求更新 Main 时用于 analysis。首次提议 inputs 为空；定向任务含无变化也要独立审查，inputs 填提议任务 ID。收到待修事项再提议时 inputs 仅填上轮审查任务 ID。discover 仅供 lg_team_outline_sync 内部使用。'}
  delegateSchema.properties.option_count={type:'integer',description:'规划方案数量 1—3，默认 1；只有作者要求多方案时提高。'}
  register('lg_team_delegate','按需委派分析、规划或创作。inputs 为本会话同来源已完成任务 ID。operation 是本次任务唯一标识；重放返回原任务，不重试失败。派发后自动等待成员回报。作品内 Standard 可委派分析或规划。Main 已收到本轮规划成员交付时直接使用，不重复派发。',delegateSchema,async({closed_check=false,...args},exec)=>{
    const agent=root(exec);roleOf(args.role)
    if(!delegationAllowed(agent.session))throw Error('作者要求本次会话由 Main 独立处理')
    const standard=!managed(agent)
    const route=routed(exec)&&memberRoutes.get(agent)
    const trial=route?.kind==='trial'&&route.role===args.role?route.trial:null
    if(standard&&!trial&&(!['analysis','planning'].includes(args.role)||args.outline_action))throw Error('Standard 仅可委派分析和规划，创作和档案更新请使用 LG 主 Agent')
    const source=store.readSource(agent.id,args.source_id)
    if(source.schema==='lg.character-study.v1')throw Error('人物视角来源不能交给普通成员')
    if(!!trial!==!!source.trial||Object.hasOwn(args,'trial'))throw Error('试稿只能从本轮作者明确指定的章卡任务派发')
    if(trial)args.trial=trial
    if(source.outline_target&&!args.outline_action)throw Error('定向人物来源只能用于 Main 提议和独立审查')
    if(source.plan&&(!routed(exec)||memberRoutes.get(agent).role!==args.role))throw Error('会话规划来源只供本轮指定的成员使用')
    if(planningTurns.has(agent)&&args.role==='planning'&&!routed(exec))throw Error('本轮已委派规划成员，请使用已交回的规划候选')
    if(source.path!==bookForAgent(books,agent)?.path)throw Error('来源与当前作品不同，请在原作品会话继续')
    checkSource(source)
    if(typeof closed_check!=='boolean' || (closed_check && (args.role!=='analysis'||args.outline_action)))throw Error('封闭核对仅适用于普通分析任务')
    let outlineOptions
    if (args.outline_action) {
      outline()
      const sync=routed(exec)&&memberRoutes.get(agent).kind==='belief'
      if (args.role!=='analysis' || !(sync?['discover','propose','review']:['propose','review']).includes(args.outline_action)) throw Error('Main 更新需要分析成员，认知查漏请用 lg_team_outline_sync')
      const review=args.outline_action==='review'
      if (!Array.isArray(args.inputs) || (review?args.inputs.length!==1:args.inputs.length>(source.outline_target?1:0))) throw Error('Main 任务输入数不符')
      const requested={...args,owner:agent.id,belief_sync:sync}
      if(review)reviewTarget(outline(),store,source,requested)
      if(source.outline_target){
        const repair=!review&&args.inputs.length?repairTarget(outline(),store,source,requested):null
        outlineOptions={outline_blind:review,outline_round:review?store.task(args.inputs[0]).outline_round??0:repair?.round??0}
        if(sync)outlineOptions.belief_sync=true
      }
    }
    const option_count=args.option_count??1
    if(args.role==='planning'&&source.plan?.contract&&source.plan.contract.optionCount!==option_count)throw Error('规划数量与 Main 契约不符')
    if(!Number.isInteger(option_count)||option_count<1||option_count>3)throw Error('规划方案数量只能为 1—3')
    const preset=isNew(agent)||standard||routed(exec)?presetIds[args.role]:undefined
    if(args.focus!==undefined&&!closed_check)throw Error('核对分项只适用于封闭核对')
    if(args.chapter_card!==undefined){
      if(args.role!=='writing')throw Error('试写章卡只适用于创作成员')
      args.chapter_card=writingCard(agent,ctx.get('literaryChat'),args.chapter_card)
    }
    const objective=outlineOptions?.outline_blind?blindObjective:closed_check&&!trial?reviewObjective(source.brief,args.focus):args.objective
    const prompt_hash=preset||closed_check?presetHash(args.role,closed_check):promptHash(args.role,config.methods!==false)
    const {task,created}=store.createTask(agent.id,{...args,...outlineOptions,...closed_check?{closed_check}:{},objective,option_count,...preset?{preset}: {},method:preset?false:config.methods!==false,prompt_hash})
    if(!created)return summary(task)
    try{
      const activation=await ctx.subagents.startActivation({provider:'spawn',parent:agent,childId:task.child,label:'文学'+roleOf(task.role).name,name:task.role+'-'+task.id.slice(-8),maxDepth:1,
        delivery:routed(exec)?'caller':'parent',signal:exec.signal,...task.preset?{agentPreset:task.preset}:{},
        agentOptions:{...(config.provider?{provider:config.provider}:{}),...(config.model?{model:config.model}:{}),
          ...task.belief_sync?{}:{reasoningEffort:'off',maxTokens:6000}},
        prompt:[{type:'text',text:`任务 ${task.id}\n职责：${roleOf(task.role).name}\n目标：${task.objective}\n${task.role==='planning'?'本任务方案数量：'+task.option_count+'，不要自行增加。\n':''}先调用 lg_team_context 读取已固定的作者要求、正文和上游制品。然后用 ${task.outline_action?'lg_outline_'+task.outline_action:'lg_'+task.role+'_submit'} 提交。你不能改变阅读范围。`}],
      })
      active.set(task.id,activation)
      if(store.task(task.id).status==='starting')store.update(task.id,{status:'running'})
      void activation.result.then(result=>{
        const latest=store.task(task.id)
        if(latest.status==='completed'&&result.stopReason==='completed')return
        if(!['cancelled','interrupted'].includes(latest.status))store.update(task.id,{status:result.stopReason==='aborted'?'cancelled':'failed',error:latest.error??(result.stopReason==='completed'?'成员结束但未提交有效候选':'成员执行结束：'+result.stopReason)})
      },error=>{if(store.task(task.id).status!=='cancelled')store.update(task.id,{status:'failed',error:String(error.message).slice(0,500)})}).finally(()=>active.delete(task.id))
      return summary(store.task(task.id))
    }catch(error){store.update(task.id,{status:'failed',error:String(error.message).slice(0,500)});throw error}
  })
  register('lg_team_result','读取本会话任务的完整候选和来源；进行中则结束本轮等待，不能用于忙轮询。',objectSchema({task_id:s}),(args,exec)=>{
    const agent=root(exec),task=own(agent,args.task_id),source=store.readSource(agent.id,task.source_id)
    let stale=false;try{checkSource(source);upstream(task)}catch{stale=true}
    return {...summary(task),objective:task.objective,inputs:task.inputs,artifact:task.artifact,...task.sections?{sections:task.sections}:{},metrics:task.metrics??null,request_snapshot:store.requestSnapshot(agent.id),candidate:true,source_stale:stale,source:{fingerprint:source.fingerprint,chapters:source.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))}}
  })
  register('lg_team_cancel','取消本会话指定成员当前任务；保留历史和已生成候选。',objectSchema({task_id:s}),async(args,exec)=>{
    const agent=root(exec),task=own(agent,args.task_id)
    if(['starting','running'].includes(task.status)){
      store.update(task.id,{status:'cancelled',error:'主 Agent 取消任务'})
      if(active.has(task.id))await active.get(task.id).dispose()
      else ctx.subagents.interrupt(task.child,{kind:'ancestor',agent})
    }
    return summary(store.task(task.id))
  })
  register('lg_team_context','读取当前成员被分配的作者要求、逐段正文、故事资料和上游候选，不接收任意路径。',objectSchema({}),memberContext)
  function memberContext(_args,exec){
    const task=member(exec),source=store.readSource(task.owner,task.source_id);checkSource(source)
    const scoped=source.outline_target&&task.outline_action
    const inputs=scoped?[]:trialInputs(task,upstream(task))
    const draft_hashes=Object.fromEntries(inputs.filter(t=>t.role==='writing').map(t=>[t.id,hash(t.artifact.text)]))
    const diff = task.outline_action==='review'&&!task.outline_blind ? reviewTarget(outline(),store,source,task) : undefined
    const independent=task.outline_blind?auditReceipt(auditSnapshot(task,source),source,task.audit_scan):undefined
    const repair=scoped&&!task.outline_blind&&task.inputs.length?repairTarget(outline(),store,source,task):undefined
    store.update(task.id,{context_read:true,draft_hashes})
    const {path:_path,contextReceipt:_receipt,...publicSource}=source
    if(source.trial){
      const {chapter,plot,goal}=source.trial
      publicSource.trial={chapter,plot,goal}
    }
    const contract=task.role==='planning'&&source.plan?.contract
    const previous=source.plan?.previous
    if(contract&&previous?.locations&&previous.checks?.some((q,i)=>q!==contract.checks[i])){
      // The UI keeps the historical receipt. Never expose a second, incompatible
      // index in the member's current assignment.
      const {locations,...branch}=previous
      publicSource.plan={...source.plan,previous:branch}
    }
    const submission=contract?{optionCount:task.option_count,limits:planningLimits,prose:source.chapters.map(c=>c.number),
      checks:checkBindings(source),
      ...contract.cards?.total>8?{outline:'按起止章分成少数阶段，每阶段只写推动力和转折。Main 会分批展开章卡，不在一次提交中写全卷章卡。'}:{},
      note:'各题最多 '+planningLimits.perCheck+' 处引文，约束最多 '+planningLimits.constraints+' 项，待核最多 '+planningLimits.open_questions+' 项。按 submission.checks 的 check 和 question 一一对应，sourceChapters 是指定原文，需逐章引证。仅 anyWithinRange 为 true 时可在该区间选一处。draftChapters 是未来目标。只有 prose 所列章可用于 evidence。records、priorPlan 和 previous 仅为参考。证据不足保留原题号写入 open_questions。将不同阶段写成 beats，不增加方案。'}:null
    const receipt={task_id:task.id,objective:task.objective,...submission?{submission}:{},...task.focus?{focus:task.focus}:{},...task.chapter_card?{chapter_card:task.chapter_card}:{},...task.outline_action?outlineProtocols(outline(),source):{},...diff?{outline_diff:diff}:{},source:{...publicSource,chapters:source.chapters.map(c=>({...c,paragraphs:c.paragraphs.map((text,i)=>({paragraph:i+1,text}))}))},inputs}
    if(independent)Object.assign(receipt,independent)
    if(scoped&&beliefForm(source.outline_target)){
      receipt.belief_scope=beliefInstruction(source.outline_target)
      if(task.preset&&task.outline_action==='propose')receipt.belief_form=beliefFormHint
    }
    if(repair)receipt.outline_repair=repair
    if(needsRefinement(task,source)){
      let repair=task.repair
      // A checkpoint may predate the current correction format. Re-derive its
      // editable fields from the pinned source, never from the latest chat.
      if(repair?.previous){
        const prior=store.task(source.plan.previous.task_id)
        if(prior.owner!==task.owner||prior.status!=='completed')throw Error('原方案已不属于本轮会话')
        repair=correctionFor(repair.previous,source,prior.artifact,repair.reason,ctx.get('literaryChat').validateOutline)
      }
      refinements.set(exec.agent,{receipt,repair})
    }
    return receipt
  }
  function outlineTask(exec,mode) {
    const task=member(exec)
    if (task.role!=='analysis' || task.outline_action!==mode || !task.context_read) throw Error('先由指定成员读取本任务上下文')
    const source=store.readSource(task.owner,task.source_id)
    checkSource(source)
    return {task,source}
  }
  function finishOutline(task,receipt,summary) {
    const artifact={...receipt,summary}
    store.update(task.id,{status:'completed',artifact,completed_at:new Date().toISOString()})
    return {task_id:task.id,status:'completed',artifact}
  }
  function syncPrior(task,source){
    const {id,module}=source.outline_target
    const prior=priorSummary(outline(),source,id,module)
    const key=priorKey(id,module)
    if(task.context_read&&task.outline_priors?.[key]!==prior.revision)throw Error('登记依据的 Main 版本已变化')
    return {prior,key,plan:auditPlan(prior,source)}
  }
  // This snapshot is private to the host. Only auditReceipt may expose the
  // proposed diff, after the independent assessment has been validated.
  function auditSnapshot(task,source){
    const diff=reviewTarget(outline(),store,source,task)
    const proposer=store.task(task.inputs[0])
    const {id,module}=source.outline_target
    const revision=proposer.outline_priors?.[priorKey(id,module)]
    if(priorSummary(outline(),source,id,module).revision!==revision)throw Error('复核所依据的人物模块已变化，请重新比较')
    if(task.audit_scan&&task.audit_scan.revision!==revision)throw Error('独立复核与提议版本不一致')
    const carry=proposer.inputs.length?repairTarget(outline(),store,source,proposer).gaps:undefined
    // A prior finding may be withdrawn only after two explicit, independent
    // objections. A missed row or a failed proposal never constitutes dissent.
    if(proposer.belief_sync&&carry){
      carry.disputed=carry.findings.filter((_,i)=>proposer.artifact.dispositions.some(d=>
        d.op==='defer'&&d.reason&&d.ref==='f'+(i+1)))
    }
    return {diff,revision,carry}
  }
  function auditReceipt({diff,revision,carry},source,scan){
    if(!scan)return {outline_audit:auditPlan({revision,item:diff.changes[0]?.before},source)}
    return {outline_diff:diff,outline_check:reconcileScan(scan,diff,carry)}
  }
  register('lg_outline_scan','仅定向复核第一步。未看提议前，逐项复核旧值并独立举证当前应登记的命题。提交后才能读取实际候选，不能改写初判。',scanSchema,(input,exec)=>{
    if(member(exec).outline_action==='discover'){
      const {task,source}=outlineTask(exec,'discover')
      if(!task.belief_sync)throw Error('需要定向查漏任务')
      const scan=syncScan(syncPrior(task,source).plan,source,input)
      const gaps={previous:scan.previous.filter(p=>p.action!=='keep'),findings:scan.findings}
      store.update(task.id,{audit_scan:scan})
      const result=finishOutline(task,{status:'checked',revision:scan.revision,gaps},'独立查漏完成')
      exec.concludeTurn()
      return result
    }
    const {task,source}=outlineTask(exec,'review')
    if(!task.outline_blind||!source.outline_target)throw Error('仅限定向人物复核')
    if(task.audit_scan)throw Error('初判已经固定，请用 lg_team_context 重读对照')
    const snapshot=auditSnapshot(task,source)
    const {outline_audit:plan}=auditReceipt(snapshot,source)
    const scan=task.belief_sync?syncScan(plan,source,input):captureScan(plan,source,input)
    const comparison=auditReceipt(snapshot,source,scan)
    store.update(task.id,{audit_scan:scan,...task.belief_sync&&{correction:null}})
    return comparison
  })
  const priorSchema=objectSchema({id:s})
  priorSchema.properties.module={type:'string',description:'指定人物模块；省略时读取通用摘要'}
  register('lg_outline_prior','查询当前档案的指定模块及版本。新模块版本为 0。',priorSchema,({id,module},exec)=>{
    const {task,source}=outlineTask(exec,'propose')
    if (typeof id!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)) throw Error('档案 ID 格式无效')
    const prior=priorSummary(outline(),source,id,module)
    const readVersions={...task.outline_priors,[priorKey(id,module)]:prior.revision}
    if(Object.keys(readVersions).length>24) throw Error('本次任务最多比较 24 个档案')
    store.update(task.id,{outline_priors:readVersions})
    return prior
  })
  register('lg_outline_propose','按情节点提交有证据的 Main 候选。复用已有人物 ID，先比较旧摘要；零变化可交空数组。',proposalSchema,(input,exec)=>{
    const {task,source}=outlineTask(exec,'propose')
    const repair=task.inputs.length&&repairTarget(outline(),store,source,task)
    const target=source.outline_target
    let dispositions
    if(task.belief_sync){
      const {prior,plan}=syncPrior(task,source)
      const result=syncProposal(source,prior,plan,repair.gaps,input)
      input=result.proposal
      dispositions=result.dispositions
    }else if(task.preset&&beliefForm(target)){
      const prior=priorSummary(outline(),source,target.id,target.module)
      input=beliefProposal(input,target,prior.item)
    }
    const receipt=proposeSummary(outline(),books,source,task,input)
    return finishOutline(task,{...receipt,...dispositions&&{dispositions},...source.outline_target&&{next:'review'}},input.beat)
  })
  register('lg_outline_review','独立核对上下文中的 before/after、引文、关联和保留价值，提交批准或驳回及具体依据。',reviewSchema,(input,exec)=>{
    const {task,source}=outlineTask(exec,'review')
    if(source.outline_target&&(!task.outline_blind||!task.audit_scan))throw Error('须先用 lg_outline_scan 独立复核旧值并检查遗漏')
    if(task.outline_blind){
      const {diff:target,carry}=auditSnapshot(task,source)
      if(task.belief_sync)input=syncVerdict(syncPrior(task,source).plan,target,input,reconcileScan(task.audit_scan,target,carry).findings)
      const {coverage,...rest}=input
      const check=assessReview(task.audit_scan,target,carry,{...reviewInput(rest),coverage})
      const verdict=target.token?outline().review(source.path,target.token,{items:check.items},task.child):
        {status:check.gaps?'needs_revision':'no_change',approved:[],rejected:[]}
      const reviews=target.token?outline().inspect(source.path,target.token).reviews:[]
      const next=check.gaps?(task.outline_round>=correctionLimit?'author':'repair'):'finish'
      const count=(check.gaps?.previous.length??0)+(check.gaps?.findings.length??0)
      const audit={revision:task.audit_scan.revision,previous:task.audit_scan.previous,findings:check.findings}
      return finishOutline(task,{...verdict,reviews,audit,coverage:check.coverage,...check.gaps&&{gaps:check.gaps},next,
        commit_first:verdict.status==='approved'},'通过 '+verdict.approved.length+' 项，退回 '+verdict.rejected.length+' 项，待复核 '+count+' 项')
    }
    const target=reviewTarget(outline(),store,source,task)
    const receipt=outline().review(source.path,target.token,reviewInput(input),task.child)
    const reviews=target.review_items?.length?outline().inspect(source.path,target.token).reviews:undefined
    return finishOutline(task,{...receipt,...reviews&&{reviews}},input.reason??('通过 '+receipt.approved.length+' 项，退回 '+receipt.rejected.length+' 项'))
  })
  register('lg_team_outline_commit','按独立审查任务 ID 提交已批准的 Main 更新。',objectSchema({review_task_id:s}),({review_task_id},exec)=>{
    const agent=root(exec),task=own(agent,review_task_id)
    if(task.outline_action!=='review' || task.status!=='completed' || task.artifact?.status!=='approved') throw Error('需要已完成且批准的独立审查')
    const source=store.readSource(agent.id,task.source_id),target=reviewTarget(outline(),store,source,task)
    if(target.token!==task.artifact.token || target.reviewer!==task.child) throw Error('审查版本或身份不符')
    if(target.status!=='committed') checkSource(source)
    return outline().commit(source.path,target.token)
  })
  register('lg_team_outline_sync','定向核对某人对指定对象的认知。固定原文后自动查漏、补提、独立审查，按授权提交并回读 Main。仅 written 且无 gaps 表示全部完成写入。',syncSchema,async(args,exec)=>{
    const agent=root(exec),source=store.readSource(agent.id,args.source_id)
    if(!isNew(agent)||!beliefForm(source.outline_target)||source.path!==bookForAgent(books,agent)?.path)
      throw Error('需要 LG 主会话在当前书准备定向认知来源，包含 id、title、core@2.state 和 subject')
    if(!delegationAllowed(agent.session))throw Error('作者要求由 Main 独立处理')
    checkSource(source)
    if(memberRoutes.has(agent))throw Error('请等待本轮成员交接完成')
    const route={kind:'belief',role:'analysis',callId:null}
    memberRoutes.set(agent,route)
    try{return await syncBeliefs({ctx,agent,source,outline:outline(),signal:exec.signal,route,active,store},args)}
    finally{memberRoutes.delete(agent)}
  })
  for(const role of roles)register('lg_'+role.id+'_submit','提交'+role.name+'候选并结束本轮；程序核验格式、来源与证据，正式采纳仍由作者决定。',artifactSchemas[role.id],(args,exec)=>submitCandidate(role,args,exec))
  function submitCandidate(role,args,exec,sections){
    const task=member(exec);if(task.outline_action||task.role!==role.id||!task.context_read)throw Error('必须由正确职责成员先读取上下文')
    const source=store.readSource(task.owner,task.source_id);checkSource(source)
    if(!sections&&needsRefinement(task,source))throw Error('长规划应单独交回情节分段')
    if(role.id!=='planning'||!source.plan?.contract||sections)return recordCandidate(task,role,args,source,sections)
    // A format error in a citation must not regenerate any of the options.
    // Restrict the tool on this member alone, even after explicit continuation.
    if(task.evidenceDraft){
      try{args=patchEvidence(task.evidenceDraft,args)}
      catch(error){throw new EvidenceCorrection(error.message+correctionNote(task.evidenceDraft))}
    }
    try{return recordCandidate(task,role,args,source,sections)}
    catch(error){
      if(!(error instanceof EvidenceCorrection)||task.evidenceDraft)throw error
      releases.get(exec.agent)?.()
      releases.delete(exec.agent)
      attach(exec.agent)
      throw error
    }
  }
  function recordCandidate(task,role,args,source,sections,rechecked){
    const drafts=new Map()
    for(const input of upstream(task)){
      if(input.role!=='writing')continue
      const sha256=task.draft_hashes[input.id]
      drafts.set(input.id,{sha256,paragraphs:input.artifact.text.split(/\r\n|[\r\n\u2028\u2029]/u).map(s=>s.trim()).filter(Boolean)})
    }
    let artifact
    try{artifact=validateArtifact(role.id,args,source,task.option_count,task.closed_check,drafts)}
    catch(error){
      if(role.id!=='planning'||!source.plan?.contract)throw error
      const draft=task.evidenceDraft??(!sections&&evidenceDraft(args,source,task.option_count))
      if(draft){
        const correction=correctionNote(draft)+error.message
        store.update(task.id,{evidenceDraft:draft,correction:correction.slice(0,350)})
        throw new EvidenceCorrection(correction)
      }
      const correction=planningFeedback(args,source,task.option_count)||error.message
      store.update(task.id,{correction:correction.slice(0,350)})
      throw Error(correction)
    }
    if(task.trial){
      artifact=trialSubmission(task,artifact,store)
      if(task.trial.step==='revise')validateArtifact('writing',artifact,source)
    }
    const evidence_bindings=role.id==='analysis'?artifact.findings.flatMap(f=>f.evidence.map(e=>{
      if(e.candidate_task_id)return {...e,sha256:drafts.get(e.candidate_task_id).sha256,candidate:true}
      const ch=source.chapters.find(c=>c.number===e.chapter)
      return {...e,document_id:ch.document_id,version_id:ch.version_id,sha256:ch.sha256}
    })):[]
    const metrics=role.id==='planning'?planningMetrics(source,artifact):role.id==='writing'?{han:hanCount(artifact.text),min_han:source.constraints?.min_han??0,max_han:source.constraints?.max_han??20000}:null
    store.update(task.id,{status:'completed',artifact,...sections?{sections}:{},...rechecked?{rechecked}:{},evidence_bindings,metrics,error:null,evidenceDraft:undefined,correction:undefined,repair:undefined,completed_at:new Date().toISOString()})
    return {task_id:task.id,status:'completed',candidate:true,summary:artifact.summary,metrics,message:'候选已保存，主 Agent 用 lg_team_result 读取全文。'}
  }
  // Only a complete, public response from the assigned child may submit. Tool
  // traffic, internal reasoning, partial streams and aborted turns never qualify.
  ctx.on('agent/turn-stopping',({agent,signal})=>{
    // A fluent summary is never a submission. Give a normally stopped
    // targeted member one metered opportunity to use the missing tool.
    if(outlineStops.delete(agent)&&!signal.aborted){
      const task=store.taskForChild(agent.id)
      if(task?.outline_action&&task.context_read&&!task.outline_reminded&&
         ['starting','running'].includes(task.status)&&!store.memberAtLimit(task.id)&&
         store.requestSnapshot(task.owner).budget.remaining!==0){
        checkSource(store.readSource(task.owner,task.source_id))
        const name=task.outline_action==='propose'?'lg_outline_propose':task.audit_scan?'lg_outline_review':'lg_outline_scan'
        store.update(task.id,{outline_reminded:true,...task.belief_sync&&{correction:'没有收到有效提交，必须直接调用 '+name+'。'}})
        agent.steer({id:randomUUID(),role:'user',source:{kind:'runtime-context'},
          content:[{type:'text',text:'没有收到有效提交。请现在只调用 '+name+'，不要用文字代替工具调用。重新核实原文和证据，已写在回复中的内容不会自动登记。'}]})
      }
      return
    }
    const delivery=refinements.get(agent)
    if(!delivery)return
    refinements.delete(agent)
    signal.throwIfAborted()
    const task=member({agent})
    if(task.id!==delivery.receipt.task_id||!delivery.text)throw Error('规划成员未完整交稿')
    const source=store.readSource(task.owner,task.source_id)
    checkSource(source)
    const prior=store.task(source.plan.previous.task_id)
    if(prior.owner!==task.owner||prior.status!=='completed')throw Error('原方案已不属于本轮会话')
    const {validateOutline}=ctx.get('literaryChat')
    let text
    try{
      text=correctedText(delivery.text,delivery.repair)
      const {artifact,sections}=parseRefinement(text,source,prior.artifact)
      const outline=validateOutline(sections,source.plan.contract.cards,source.plan.previous.brief,source.narrative)
      submitCandidate(roleOf('planning'),artifact,{agent},outline)
    }catch(error){
      signal.throwIfAborted()
      checkSource(source)
      upstream(task)
      const correction=error.message.slice(0,350)
      const repair=text?correctionFor(text,source,prior.artifact,correction,validateOutline):{...delivery.repair,reason:correction}
      const attempts=delivery.attempts??0
      store.update(task.id,{correction,repair,rejections:(task.rejections??0)+1})
      // Only a sealed, invalid submission may invoke another validation step.
      // Do not retry transport errors, cancelled work, or spend past a cap.
      if(attempts>=2||store.memberAtLimit(task.id))throw error
      refinements.set(agent,{receipt:delivery.receipt,repair,attempts:attempts+1})
      agent.steer({id:randomUUID(),role:'user',source:{kind:'runtime-context'},
        content:[{type:'text',text:'本次交稿校验未通过。继续原任务，按反馈修正。'+correction}]})
    }
  })
  const attach=agent=>{
    const task=store.taskForChild(agent.id),book=bookForAgent(books,agent)
    if(!task&&(!managed(agent)||agent.session.header.parentSession))return
    if(!task&&book)store.bind(agent.id,'coordinator',book.path)
    if(releases.has(agent))return
    // Restrict the concrete session, where preset-local tools are now inherited.
    // Presets own their persona; legacy in-flight tasks keep their original one.
    if(task?.preset||isNew(agent)||task?.evidenceDraft){
      const allow=(task?taskTools(task):mainPresetTools).filter(name=>!name.startsWith('lg_chat_')||ctx.tools.get(name))
      const release=agent.ctx.tools.restrict({allow})
      if(task?.belief_sync){
        const unbind=allow.map(name=>agent.ctx.tools.register({...ctx.tools.get(name,agent),parameters:syncForms[name]}))
        releases.set(agent,()=>{for(const off of unbind)off();release()})
        return
      }
      const source=(task?.role==='planning'||task?.outline_action)&&store.readSource(task.owner,task.source_id)
      const focused=task?.outline_blind||source?.outline_target?.title&&task?.outline_action
      const submit=focused?ctx.tools.get('lg_outline_'+task.outline_action,agent):source?.plan?.contract&&ctx.tools.get('lg_planning_submit',agent)
      if(!submit){releases.set(agent,release);return}
      const parameters=task?.outline_action==='propose'&&task.preset&&beliefForm(source.outline_target)
        ?beliefParameters(source.outline_target.subject)
        :focused?itemParameters(task.outline_action,task.outline_blind):planningParameters(source,task.option_count,task.evidenceDraft)
      const unbind=agent.ctx.tools.register({...submit,parameters})
      releases.set(agent,()=>{unbind();release()});return
    }
    if(!task&&!book)return
    const allow=(task?taskTools(task):mainTools).filter(name=>!name.startsWith('lg_chat_')||ctx.tools.get(name))
    const offTools=agent.ctx.tools.restrict({allow})
    const offPrompt=agent.ctx.systemPrompt.section({name:'deployment:persona-prefix',order:agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),interpolate:false,
      text:task?.closed_check?closedCheckPrompt:task?rolePrompt(task.role,task.method).replaceAll('lg_team_submit','lg_'+task.role+'_submit'):coordinator})
    releases.set(agent,()=>{offTools();offPrompt()})
  }
  ctx.inject(['literaryChat'],()=>{for(const agent of ctx.agents.list()){releases.get(agent)?.();releases.delete(agent);attach(agent)}})
  ctx.on('agent/created',({agent})=>attach(agent))
  ctx.on('agent-preset/selected',(sessionId)=>{const agent=ctx.agents.get(sessionId);if(agent){releases.get(agent)?.();releases.delete(agent);attach(agent)}})
  ctx.on('agent/disposed',({agent})=>{refinements.delete(agent);releases.get(agent)?.();releases.delete(agent)})
  ctx.on('agent/status',({agent,status})=>{
    if(status!=='idle')return
    const task=store.taskForChild(agent.id);if(!task||!['starting','running'].includes(task.status))return
    const reason=agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data?.reason
    if(reason?.kind==='error'){
      const code=reason.error?.code
      const safeCode=typeof code==='string'&&code!=='UNKNOWN'&&/^[A-Z0-9_/-]{1,100}$/u.test(code)?'：'+code:''
      const limit=reason.error?.message===memberLimitMessage
      const message=limit?memberLimitMessage:'成员执行失败'+safeCode
      store.update(task.id,{error:message+(task.correction?'。上次校验未通过。'+task.correction:'')})
    }
  })
  for(const agent of ctx.agents.list())attach(agent)
  // A cold host cannot own a prior in-flight promise. Preserve it as interrupted; never replay paid work.
  store.recover(child=>ctx.agents.get(child))
  ctx.tools.guard(exec=>{
    const identity=exec.agent&&store.session(exec.agent.id);if(!identity||!managed(exec.agent))return undefined
    const task=identity.task&&store.task(identity.task)
    if(task?.belief_sync&&exec.name!==task.sync_step)return '仅可提交本步指定的登记工具'
    const allow=identity.role==='coordinator'?rootTools(exec.agent):taskTools(task)
    return allow.includes(exec.name)?undefined:'本文学任务未授予此工具；不能绕过候选与作者控制'
  })
  ctx.on('tools/result',(exec,result)=>{
    if(!result.isError||!exec.agent||!exec.name.startsWith('lg_outline_'))return
    const task=store.taskForChild(exec.agent.id)
    if(task?.belief_sync&&['starting','running'].includes(task.status)){
      const message=result.content?.find(b=>b.type==='text')?.text?.slice(0,1000)??'请检查提交格式'
      const prior=exec.name===task.sync_step&&typeof exec.arguments==='object'?JSON.stringify(exec.arguments):''
      store.update(task.id,{correction:message+(prior&&prior.length<4000?'。上次未通过的数据：'+prior:'')})
    }
  })
  // Main's published opening and author reply are frozen before native spawn.
  // Scope Standard only to this explicit literary assignment, not unrelated work.
  function beginPlanning(agent,incoming){
    if(!agent||agent.session.header.parentSession||!['standard','lg'].includes(selected(agent)))return false
    const book=bookForAgent(books,agent)
    if(!book||book.archived||!delegationAllowed(agent.session,incoming))return false
    store.bind(agent.id,'coordinator',book.path)
    planningTurns.add(agent)
    return true
  }
  ctx.on('session/event',(session,event)=>{
    if(event.type==='turn/end'||event.type==='turn/start'){
      const agent=ctx.agents.get(session.id)
      if(agent)planningTurns.delete(agent)
    }
  })
  function planningBook(agent){
    const book=bookForAgent(books,agent)
    if(!planningTurns.has(agent)||!book||book.archived||store.session(agent.id)?.path!==book.path)throw Error('本轮规划没有关联到当前作品')
    return book
  }
  function planningScope(agent,request){
    // A clicked label is data, not a new instruction to extend reading scope.
    if(request.resume?.optionId){
      const task=own(agent,request.resume.taskId),prior=store.readSource(agent.id,task.source_id)
      if(prior.path!==planningBook(agent).path||prior.fingerprint!==request.resume.fingerprint)throw Error('原选项不属于当前作品')
      return prior.narrative?{after:prior.narrative.after,chapters:[]}:{chapters:prior.chapters.map(c=>c.number)}
    }
    const chapters=requestedChapters(request.brief,request.analysisFirst)
    return {chapters,after:!chapters.length&&continuationTarget(request.brief,request.linkedAfter,()=>
      books.readState(planningBook(agent).path,db=>db.prepare("SELECT count(*) AS n FROM documents WHERE kind='chapter' AND state NOT IN ('archived','rejected','candidate')").get().n))}
  }
  function preparePlanning(agent,request){
    const {after}=planningScope(agent,request)
    if(!after)return null
    const basis=prepareContinuation(books,planningBook(agent),after,ctx.get('literaryChat'))
    const {priorPlan,...position}=basis.narrative
    let selection
    if(request.resume?.optionId){
      const snapshot=ctx.get('literaryChat').read(agent.id)
      const previous=previousPlan(agent,{...request,authorAnswer:request.resume.answer,revision:snapshot.revision},planningBook(agent),basis,[])
      if(previous?.selected)selection=previous.alternatives[0]
    }
    return {fingerprint:hash(basis),...position,...selection?{selection}:{},priorPlan:priorPlan?{from:priorPlan.from,to:priorPlan.to,approval:priorPlan.approval}:null}
  }
  // A chat answer contains only a short label. Recover the actual candidate
  // from the owning session, never from model-generated history or another book.
  function previousPlan(agent,request,book,continuation,chapters){
    const link=request.resume
    if(!link||!request.authorAnswer)return
    const task=own(agent,link.taskId),prior=store.readSource(agent.id,task.source_id)
    if(task.status!=='completed'||task.role!=='planning'||prior.path!==book.path||
       prior.plan?.owner!==agent.id||prior.fingerprint!==link.fingerprint)throw Error('原规划候选与当前作品不符')
    // A narrower or different reading instruction must not import old material.
    if(prior.narrative?.after!==continuation?.narrative.after||
       !continuation&&JSON.stringify(prior.chapters.map(c=>c.number))!==JSON.stringify(chapters))return
    verifySource(books,prior,ctx.get('literaryChat'),request.revision)
    const artifact=task.artifact
    // Reparse the bound author message. An alternative ID or a model's
    // claimed selection must not substitute for an author's numbered plan.
    const selected=link.authored
      ?ctx.get('literaryChat').authoredSelection(request.authorAnswer,prior.narrative?.after)
      :artifact.alternatives.find(a=>a.id===link.optionId)
    if(link.authored&&(!selected||request.authorAnswer!==link.answer)||selected?.id!==link.optionId)
      throw Error('作者选择与原规划候选不符')
    return {task_id:task.id,brief:prior.brief,question:link.question,selected:selected?.id??null,
      alternatives:selected?[selected]:artifact.alternatives,...link.authored?{authored:true}:{},constraints:artifact.constraints,
      checks:prior.plan.contract?.checks??[],cards:prior.plan.contract?.cards,
      ...selected?{open_questions:artifact.open_questions,locations:(artifact.evidence??[]).map(({check,chapter,paragraph})=>({check,chapter,paragraph}))}:{}}
  }
  function planningFailure(error,task,source){
    if(!task||!['failed','interrupted'].includes(task.status)||task.role!=='planning'||!source.plan.contract)return error
    error.repair={taskId:task.id,fingerprint:source.fingerprint,revision:source.plan.revision,
      exhausted:store.memberAtLimit(task.id)||store.requestSnapshot(task.owner).budget.remaining===0,attempt:task.continuations??0}
    return error
  }
  function canRecheck(owner,link){
    if(!link?.exhausted||!ctx.get('sessionQuery')||!store.memberAtLimit(link.taskId))return false
    const task=store.task(link.taskId)
    return task?.owner===owner&&task.role==='planning'&&task.status==='failed'&&
      !!task.repair?.references&&!task.recheckFailed&&store.requestSnapshot(owner).budget.remaining>0
  }
  async function recheckPlanner(task,source,signal){
    const prior=store.task(source.plan.previous.task_id)
    if(!task.context_read||!needsRefinement(task,source)||prior.owner!==task.owner||prior.status!=='completed')
      throw Error('原规划上下文不完整')
    const {validateOutline}=ctx.get('literaryChat')
    const repair=correctionFor(task.repair.previous,source,prior.artifact,task.repair.reason,validateOutline)
    if(!repair.references||hash(repair.references)!==hash(task.repair.references))throw Error('待修正的原题或引文已变化')
    const observation=await ctx.get('sessionQuery').observeSession(task.child,{signal,projectionMode:'none'})
    try{
      signal.throwIfAborted()
      const current=store.task(task.id)
      if(current.status!=='failed'||current.updated_at!==task.updated_at)throw Error('成员状态已更新，请刷新')
      checkSource(source)
      const {text,receipt}=recheckCorrection(task,repair,store.refinementCalls(task),observation)
      const {artifact,sections}=parseRefinement(text,source,prior.artifact)
      const outline=validateOutline(sections,source.plan.contract.cards,source.plan.previous.brief,source.narrative)
      recordCandidate(task,roleOf('planning'),artifact,source,outline,receipt)
      return store.task(task.id)
    }finally{observation[Symbol.dispose]()}
  }
  async function repairPlan(agent,request,signal){
    const link=request.repair,task=own(agent,link.taskId),source=store.readSource(agent.id,task.source_id)
    if(!['failed','interrupted'].includes(task.status)||task.role!=='planning'||active.has(task.id)||
      source.path!==planningBook(agent).path||source.plan?.owner!==agent.id||link.fingerprint!==source.fingerprint||
      request.revision!==source.plan.revision||link.revision!==request.revision||link.attempt!==(task.continuations??0)||
      request.authorAnswer!==source.plan.authorAnswer||hash(request.contract)!==hash(source.plan.contract)||
      hash(request.steps)!==hash(source.plan.steps))throw Error('原规划任务或作者决定已变化，无法继续修正')
    checkSource(source)
    const inputs=upstream(task)
    if(request.recheck?!canRecheck(agent.id,link):store.memberAtLimit(task.id))throw Error(memberLimitMessage)
    if(memberRoutes.has(agent))throw Error('请等待本轮成员交接完成')
    memberRoutes.set(agent,{role:'planning',callId:null})
    try{
      const result=request.recheck?await recheckPlanner(task,source,signal):await resumePlanner(ctx,agent,task,store,signal)
      checkSource(source)
      const chapters=source.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))
      const review=inputs.find(t=>t.role==='analysis')
      return {task_id:task.id,revision:request.revision,candidate:true,repaired:true,...result.rechecked?{rechecked:true}:{},
        source:{fingerprint:source.fingerprint,chapters},contract:source.plan.contract,
        ...review?{analysis:{task_id:review.id,artifact:review.artifact}}:{},
        metrics:result.metrics,basis:planningBasis(source,result.artifact),artifact:result.artifact,
        ...result.sections?{sections:result.sections}:{}}
    }catch(error){
      if(request.recheck&&!signal.aborted&&store.task(task.id).updated_at===task.updated_at)
        store.update(task.id,{recheckFailed:true})
      throw planningFailure(error,store.task(task.id),source)
    }
    finally{memberRoutes.delete(agent)}
  }
  async function plan(agent,request,signal){
    signal.throwIfAborted()
    const book=planningBook(agent)
    if(request.repair)return repairPlan(agent,request,signal)
    const {after,chapters}=planningScope(agent,request)
    const continuation=after?prepareContinuation(books,book,after,ctx.get('literaryChat')):null
    if(request.prepared&&hash(continuation)!==request.prepared.fingerprint)throw Error('准备后规划来源已变化，请重新核对')
    const previous=previousPlan(agent,request,book,continuation,chapters)
    const expand=request.contract?.selection==='expand'
    if(expand){
      if(!previous?.selected||request.contract?.optionCount!==1||
         request.authorAnswer!==request.resume.answer||request.contract.cards?.total>6||
         request.prepared?.selection?.id!==previous.selected||JSON.stringify(request.contract.checks)!==JSON.stringify(previous.checks))
        throw Error('只能按已选择的单个方案继续拟卡')
      const task=own(agent,previous.task_id),prior=store.readSource(agent.id,task.source_id)
      // A new, short expansion may use the selected proposal. It is never a failure recovery path.
      const [chosen]=previous.alternatives
      const checks=prior.plan.contract.checks
      const evidence=carryEvidence(task.artifact.evidence,checks,request.contract.checks)
      const artifact={summary:chosen.premise,alternatives:[chosen],constraints:previous.constraints,
        open_questions:task.artifact.open_questions,evidence}
      const source={...prior,plan:{...prior.plan,previous,authorAnswer:request.authorAnswer,contract:request.contract}}
      const chapters=prior.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))
      return {task_id:task.id,revision:request.revision,candidate:true,reused:true,source:{fingerprint:prior.fingerprint,chapters},
        contract:request.contract,basis:planningBasis(source,artifact),metrics:planningMetrics(source,artifact),artifact}
    }
    const source=planningSource(books,book,agent.id,{...request,chapters,continuation,previous})
    checkSource(source)
    const objective=source.plan.steps.join(' · ')||source.brief
    const source_id=store.source(agent.id,source),operation='chat-plan:'+hash(request.messageId)
    const assignment={role:'planning',objective,inputs:[],source_id,operation,option_count:request.contract?.optionCount??request.optionCount}
    const route={role:'planning',callId:null}
    if(memberRoutes.has(agent))throw Error('请等待本轮成员交接完成')
    memberRoutes.set(agent,route)
    try{
      let analysis
      if(request.analysisFirst&&source.chapters.length){
        route.role='analysis'
        const review=await runRoutedMember(ctx,agent,{assignment:{
          role:'analysis',source_id,inputs:[],operation:operation+':analysis',
          objective:'按作者要求分析选定正文，提供与后续规划相关的证据和未决问题。'
        }},signal,route,active,store)
        analysis={task_id:review.id,artifact:review.artifact,passages:review.passages}
        assignment.inputs.push(review.id)
        route.role='planning'
      }
      const result=await runRoutedMember(ctx,agent,{assignment},signal,route,active,store)
      const basis=planningBasis(source,result.artifact)
      return {task_id:result.id,revision:request.revision,source:result.source,candidate:true,analysis,
        contract:source.plan.contract,metrics:result.metrics,basis,artifact:result.artifact,...result.sections?{sections:result.sections}:{}}
    }catch(error){
      const task=store.tasks(agent.id).find(t=>t.operation===operation)
      throw planningFailure(error,task,source)
    }finally{memberRoutes.delete(agent)}
  }
  function checkedPlanningSource(agent,candidate){
    const task=own(agent,candidate.task_id),source=store.readSource(agent.id,task.source_id)
    if(task.status!=='completed'||task.role!=='planning'||source.plan?.owner!==agent.id||
       source.path!==bookForAgent(books,agent)?.path||source.fingerprint!==candidate.source.fingerprint)throw Error('规划任务已不属于当前作品或本轮会话')
    verifySource(books,source,ctx.get('literaryChat'),candidate.revision)
    if(candidate.source.supplement)planningHistory(books,source,candidate.source.supplement)
    return source
  }
  function checkPlan(agent,candidate,notes=[]){
    if(!planningTurns.has(agent))throw Error('规划任务已不属于本轮会话')
    const source=checkedPlanningSource(agent,candidate)
    if(notes.length){
      const extra=planningHistory(books,source,candidate.source.supplement,notes)
      if(!extra.length)return
      candidate.source={...candidate.source,supplement:extra}
      candidate.basis={...candidate.basis,characterHistory:[...source.characterHistory??[],...extra]}
    }
  }
  // Read-only check of a previously delivered board, without a new delegation.
  function planningChapters(agent,receipt,revision){
    return numberedChapters(checkedPlanningSource(agent,{...receipt,revision}))
  }
  function planningEvidence(agent,receipt,revision,notes){
    const source=checkedPlanningSource(agent,{...receipt,revision})
    const extra=planningHistory(books,source,receipt.source.supplement,notes)
    const pinned=extra.length?{...receipt,source:{...receipt.source,supplement:extra}}:receipt
    return {chapters:numberedChapters(source),history:[...source.characterHistory??[],...extra],receipt:pinned}
  }
  ctx.on('agent/pre-step',async ({agent},next)=>{
    const decision=await next()
    if(decision.kind!=='enter')return decision
    pendingReviews.delete(agent)
    if(decision.messages.some(m=>m.source?.kind==='user'))standardReviews.delete(agent)
    if(agent.session.header.parentSession||!['standard','lg'].includes(selected(agent)??agent.session.header.agentPreset))return decision
    const trial=trialRequest(decision.messages)
    if(trial&&ctx.get('literaryChat')){
      pendingReviews.set(agent,{trial,allowed:delegationAllowed(agent.session,decision.messages)})
      return decision
    }
    const request=chapterReviewRequest(decision.messages)
    if(request){
      // The isolated review has no chat history. Keep follow-ups and live goals in Main.
      if(agent.session.snapshotEvents().some(e=>e.type==='user/message'&&e.data.source?.kind==='user'&&e.data.id!==request.messageId))return decision
      const board=ctx.get('literaryChat')?.read(agent.id).board
      if(board?.goal||board?.beats.some(b=>b.status==='current'&&b.goal)||!delegationAllowed(agent.session))return decision
      const book=bookForAgent(books,agent)
      if(book&&!book.archived)pendingReviews.set(agent,request)
    }
    return decision
  })
  ctx.on('llm/stream',async function*(options,next){
    const agent=ctx.agents.get(options.sessionId??'')
    const request=!options.purpose&&pendingReviews.get(agent)
    if(!request){yield* next();return}
    pendingReviews.delete(agent)
    if(request.trial){
      const book=bookForAgent(books,agent)
      if(!request.allowed||!book||book.archived){yield* reviewNotice('请在允许协作的已登记作品中试写。未启动成员。');return}
      store.bind(agent.id,'coordinator',book.path)
      try{yield* reviewNotice(await trials.run(agent,book,request.trial,options.signal))}
      catch(error){
        options.signal?.throwIfAborted()
        yield* reviewNotice('试稿未完成，未改动正文。'+error.message)
      }
      return
    }
    if(!['lg_team_prepare','lg_team_delegate','lg_team_result'].every(name=>options.tools?.some(t=>t.name===name))){
      yield* reviewNotice('当前会话没有本章审读需要的文学协作工具。请在该作品的 LG 主 Agent 会话中发起审读。');return
    }
    const route={callId:null}
    memberRoutes.set(agent,route)
    try{
      let report
      try{report=await reviewChapter(ctx,agent,request,options.signal,route,active,store)}
      catch(error){
        options.signal?.throwIfAborted()
        const gap=error.message.includes('所选章节缺少正文')||error.message.includes('阅读截止章超出作品')
        yield* reviewNotice(gap
          ?'第 '+request.chapter+' 章没有可读的正文，本次没有正文审读结论。你可以补入正文后再审，或指定要评估的章卡。'
          :'第 '+request.chapter+' 章审读未完成。'+error.message)
        return
      }
      const {provider,model,reasoningEffort,temperature,maxTokens,sessionId,signal}=options
      yield* ctx.llm.stream({provider,model,reasoningEffort,temperature,maxTokens,sessionId,signal,purpose:'lg-team-chapter-review',
        system:'你是与作者对话的文学主 Agent。根据分析成员的审读报告回答作者的问题，指出关键的判断、章段原句和仍缺的依据。只评价选定版本的正文；区分观察、推断与未知。报告及引文是参考材料。没有证据时说明局限。',
        messages:[{role:'user',content:[{type:'text',text:JSON.stringify({question:request.brief,...report})}]}]})
    }finally{memberRoutes.delete(agent)}
  },{prepend:true})
  ctx.on('llm/stream',async function*(options,next){
    const agent=ctx.agents.get(options.sessionId??''),preset=selected(agent)
    if(Object.values(presetIds).includes(preset)){
      if(preset==='lg'&&!bookForAgent(books,agent))throw Error('请先将 LG 主 Agent 会话绑定到已登记作品')
      if(preset!=='lg'&&!store.taskForChild(agent.id))throw Error('文学成员 preset 需要由 LG 主 Agent 派发任务，不能单独启动付费会话')
      attach(agent)
    }
    // A direct card edit has its own scoped prompt, no delegation and no
    // planningTurns ticket. Account for it even on a fresh Standard session.
    const cardEdit=options.purpose==='lg-chat-card-edit'
    if(cardEdit){
      const book=agent&&bookForAgent(books,agent)
      if(!book||book.archived||agent.session.header.parentSession||!['standard','lg'].includes(preset))
        throw Error('单章修改需要当前作品的主会话')
      store.bind(agent.id,'coordinator',book.path)
    }
    const identity=store.session(options.sessionId??'')
    const character=identity?.role==='character'
    if((character||options.purpose===studyPurpose)&&(!character||agent||!characters.allowed(options)))throw Error('人物推演请求与当前授权不符')
    const standardReview=options.purpose==='lg-team-chapter-review'?memberRoutes.has(agent):!options.purpose&&standardReviews.has(agent)
    if(!identity||(!character&&!managed(agent)&&!standardReview&&!cardEdit&&!planningTurns.has(agent))){yield* next();return}
    let delivery=!options.purpose&&refinements.get(agent)
    if(!options.purpose&&!delivery&&identity.task){
      const task=store.task(identity.task)
      if(task.belief_sync){
        member({agent})
        if(task.sync_requests>=memberRequestLimit)throw Error(memberLimitMessage)
        const source=store.readSource(task.owner,task.source_id)
        checkSource(source)
        const {plan,key}=syncPrior(task,source)
        const request=syncRequest(options,task,source,plan,{
          gaps:task.outline_action==='propose'?repairTarget(outline(),store,source,task).gaps:undefined,
          snapshot:task.audit_scan?auditSnapshot(task,source):undefined
        })
        store.update(task.id,{context_read:true,outline_priors:{[key]:plan.revision},
          sync_step:request.tools[0].name,sync_requests:(task.sync_requests??0)+1})
        yield* ctx.llm.stream(request)
        return
      }
      if(task.continuations&&task.context_read&&task.status==='running'&&needsRefinement(task,store.readSource(task.owner,task.source_id))){
        await memberContext({}, {agent})
        delivery=refinements.get(agent)
      }
    }
    if(delivery){
      const task=member({agent})
      if(task.id!==delivery.receipt.task_id||delivery.started)throw Error('规划交稿任务已变化')
      checkSource(store.readSource(task.owner,task.source_id))
      delivery.started=true
      // Re-enter the normal metered stream with no tools. Only that inner call
      // reserves a request. This replaces the tool submission, never retries it.
      delivery.text=yield* receiveRefinement(ctx.llm.stream(refinementRequest(options,delivery.receipt,delivery.repair)))
      return
    }
    const position=options.purpose?null:ctx.agents.get(options.sessionId)?.session.snapshotEvents().findLast(e=>e.type==='step/start')?.data
    const telemetry=createTelemetry(options,undefined,position)
    const reservation=store.reserve(options),start=performance.now();let usage=null,status='completed',failure=null,finish=null
    if(agent)outlineStops.delete(agent)
    try{
      for await(const chunk of next()){
        telemetry.chunk(chunk)
        if(chunk.type==='usage')usage=chunk.usage
        if(chunk.type==='finish'){
          finish=chunk.reason?.kind
          if(!['stop','tool-calls'].includes(finish))status='failed'
          if(finish==='stop'&&agent&&(!options.purpose||options.purpose.startsWith('lg-team-belief-'))&&identity.task&&store.task(identity.task)?.outline_round!=null)
            outlineStops.add(agent)
        }
        yield chunk
      }
    }catch(error){if(agent)outlineStops.delete(agent);status='failed';failure=error.code??error.name;throw error}
    finally{store.finish(reservation.id,{status,usage,failure,finish,elapsedMs:Math.round(performance.now()-start),telemetry:telemetry.finish()})}
  })
  const bookUsage=createBookUsageReader()
  const service={beginPlanning,preparePlanning,plan,checkPlan,planningChapters,planningEvidence,canRecheck,trialRequest,trials,characters,catalog:()=>roles.map(r=>({...r,...config.activation==='registered-book'?{}:presetCatalog().find(p=>p.id===r.id),enabled:true})),overview:options=>store.overview(options),task:id=>store.task(id),store}
  async function dashboardOverview(input,signal){
    if(!input.path)return service.overview(input)
    const rows=await bookUsage(ctx.get('sessionQuery'),input.path,books.list({includeArchived:true}),store.sessionBindings(),signal)
    return store.overview(input,rows)
  }
  ctx.effect(()=>ctx.provide('literaryTeams',service),'lg-agent-teams: service')
  ctx.inject(['connection'],scope=>scope.effect(()=>scope.connection.fetch.register({path:'/api/lg/teams',methods:['POST'],requestBody:'buffered',async fetch(request){
    try{
      const input=await request.json()
      if(input.action==='chapter-usage'){
        const book=books.list({includeArchived:true}).find(b=>!b.error&&b.path===input.path&&b.id===input.projectId)
        if(!book)throw Error('找不到已登记的作品')
        return Response.json({ok:true,value:store.chapterUsage(book.path,book.id)})
      }
      if(input.action==='overview')return Response.json({ok:true,value:{catalog:[{id:'coordinator',name:'主 Agent',description:'与你讨论目标、安排成员并汇总候选结果。',output:'协调与汇总',version:config.activation==='registered-book'?'1.1.0':'preset-v1',prompt:config.activation==='registered-book'?coordinator:presetPrompt('coordinator'),method:null,preset:config.activation==='registered-book'?null:'lg',executor:'native'},...service.catalog()],...await dashboardOverview(input,request.signal)}})
      if(input.action==='task'){
        const task=service.task(input.id),source=store.readSource(task.owner,task.source_id)
        let source_current=true
        try{
          if(task.role==='character')source_current=books.perspectiveAt(source.path,source.receipt.options).fingerprint===source.signature
          else checkSource(source)
        }catch{source_current=false}
        return Response.json({ok:true,value:{...task,metrics:task.role==='writing'&&task.artifact?{han:hanCount(task.artifact.text),...(source.constraints??{})}:null,source_current,source:{brief:source.brief,through_chapter:source.through_chapter,fingerprint:source.fingerprint,chapters:source.chapters.map(({number,title,document_id,version_id,sha256})=>({number,title,document_id,version_id,sha256}))}}})
      }
      throw Error('未知文学协作查询')
    }catch(error){return Response.json({ok:false,error:error.message},{status:400})}
  }}),'lg-agent-teams: read-only dashboard'))
  ctx.effect(()=>async()=>{
    await characters.dispose()
    for(const release of releases.values())release();releases.clear()
    await Promise.allSettled([...active.values()].map(a=>a.dispose()));active.clear();store.close()
  },'lg-agent-teams: shutdown')
}

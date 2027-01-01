import {presetIds,presetCatalog,presetPrompt,analysisPrompt,presetHash,mainPresetTools} from './presets/roles.js'
import {createTelemetry} from './src/telemetry.js'
import {checkReportUse} from './src/report-use.js'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {usePlanningLow,requestedProgress} from './src/member-policy.js'
import {resumePlanner,recheckCorrection} from './src/plan-repair.js'
import z from '@deepseek-ai/schemastery'
import {roles,roleOf,rolePrompt,promptHash,coordinator} from './src/roles.js'
import {hash,archiveAnalysisParameters,artifactSchemas,objectSchema,validateArtifact,hanCount,planningMetrics,planningFeedback,planningParameters,resolvePlanningEvidence,planningLimits,evidenceDraft,correctionNote,patchEvidence,missingChoice,choiceNote,patchChoice,retainEvidence,restoreEvidence} from './src/contracts.js'
import {bookForAgent,prepareSource,numberedChapters,planningView,planningBasis,planningSource,verifySource,reviewObjective,writingCard} from './src/context.js'
import {analysisBinding} from './src/manuscript.js'
import {itemSync,taskTools,proposalSchema,reviewSchema,priorKey,priorSummary,proposeSummary,reviewTarget,repairTarget,lateObservations,outlineProtocols,reviewInput,itemParameters,memberDiff,memberPrior} from './src/outline.js'
import {scanSchema,blindObjective,auditPlan,captureScan,reconcileScan,assessReview,reviewedInferences,correctionLimit} from './src/outline-audit.js'
import {beliefForm,beliefParameters,beliefProposal,beliefInstruction,beliefFormHint} from './src/outline-facts.js'
import {syncForms,syncRequest,syncScan,syncProposal,syncVerdict,verdictFields,verifyReading} from './src/belief-sync.js'
import {skillForms,skillRequest,skillScan,skillProposal,skillVerdict,checkSkillReading} from './src/skill-sync.js'
import {syncSchema,syncItems,recoveryChecks} from './src/outline-sync.js'
import {authorRequest,checkRequest,checkReadingLimit} from './src/outline-request.js'
import {checkManualGrant} from './src/outline-grant.js'
import {checkHolderEvidence} from './src/outline-passages.js'
import {clarificationDelivery,matchesDelivery,registrationDelivery} from './src/outline-receipt.js'
import {selectionSchema,locateBelief,locateSkill,lookupReceipt,checkSelection,checkManualBelief} from './src/outline-lookup.js'
import {syncSelection} from './src/outline-series.js'
import {findSchema,findSummary,checkManualSummary,checkSummarySource} from './src/summary-lookup.js'
import {summaryForms,summaryTools} from './src/summary-member.js'
import {canCiteReviewed,compactReviewedInputs,lookupGuide,lookupSchema,readStory,storyGrant,verifyReads} from './src/story-lookup.js'
import {summaryStep,submitSummary,assessSummary,manualSummaryDecision,summaryReceipt,syncSummary} from './src/summary-sync.js'
import {chapterReviewRequest,delegationAllowed,reviewChapter,reviewNotice,runRoutedMember} from './src/chapter-review.js'
import {requestedChapters,continuationTarget,planningMaterials,currentArchive} from './src/chapter-selection.js'
import {checkBindings} from './src/planning-evidence.js'
import {needsRefinement,refinementRequest,receiveRefinement,parseRefinement,refinementLines,planningBranch,carryEvidence,correctionFor,correctedText} from './src/planning-refinement.js'
import {prepareContinuation,planningHistory} from './src/planning-context.js'
import {TeamStore,memberLimitMessage,memberRequestLimit} from './src/store.js'
import {createBookUsageReader} from './src/session-usage.js'
import {createTrials,trialRequest,trialInputs,trialSubmission,verifyTrialSource} from './src/trial.js'
import {createCharacterStudies,studyPurpose} from './src/character-study.js'

export const name='lg-agent-teams'
export const inject=['literaryBooks','agents','subagents','tools','systemPrompt','llm']
export const Config=z.object({stateDirectory:z.string().default(''),budgetMode:z.union([z.const('auto'),z.const('limited'),z.const('usage')]).default('auto'),budgetId:z.string().default('literary-teams-v1'),requestLimit:z.number().step(1).min(1).max(100).default(100),provider:z.string().default(''),model:z.string().default(''),methods:z.boolean().default(true),
  planningEffort:z.union([z.const('off'),z.const('low')]).default('low'),activation:z.union([z.const('preset'),z.const('registered-book')]).default('preset')})
const s={type:'string'},integer={type:'integer'},strings={type:'array',items:s}
class PlanningCorrection extends Error {}
const repeatedOutlineError='连续两次未修正同一处登记错误，请核实依据和登记范围'

// A validator may report the same field while the member is actively
// correcting the rest of its answer. Compare the whole submission, not
// just the error. Object key order is irrelevant, citation order is not.
function submissionKey(name,message,args){
  const form=JSON.stringify(args,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v)
  return hash([name,message,form])
}
const mainTools=['lg_team_catalog','lg_team_prepare','lg_team_delegate','lg_team_result','lg_team_cancel','lg_team_outline_commit','lg_chat_read','lg_chat_update','lg_chat_progress']
function summary(task,stale=false){
  const {id,role,child,status,source_id,error}=task
  const result={id,role,child,status,source_id,error}
  if(!stale&&task.closed_check&&status==='completed'){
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
  const verifyPlanSource=(source,revision)=>verifySource(books,source,ctx.get('literaryChat'),revision,ctx.get('literaryStoryData'))
  const checkSource=source=>source.schema==='lg.team-trial.v1'
    ?verifyTrialSource(books,source,ctx.get('literaryChat')):verifyPlanSource(source)
  function checkCard(task){
    if(task.chapter_card&&ctx.get('literaryChat')?.read(task.owner).revision!==task.chapter_card.revision)throw Error('试写所用章卡版本已变化，请重新核对')
  }
  function checkInput(task,input){
    checkCard(input)
    if(input.role==='writing'&&task.draft_hashes&&hash(input.artifact.text)!==task.draft_hashes[input.id])
      throw Error('写作候选版本已变化，请重新准备任务')
  }
  const checkReads=(task,references)=>verifyReads(store,ctx.get('literaryStoryData'),task,undefined,references,checkInput)
  function upstream(task,references,reports){
    checkCard(task)
    if(!task.outline_action&&!task.trial){
      const own=checkReads(task,references)
      if(reports&&own)reports.push(...own)
    }
    return task.inputs.map(id=>{
      const t=store.task(id)
      if(t.owner!==task.owner||t.source_id!==task.source_id||t.status!=='completed')throw Error('上游任务未完成或来源范围不同')
      if(task.outline_action||task.trial)checkInput(task,t)
      return {id,role:t.role,candidate:true,artifact:t.artifact,...t.closed_check&&{review_outcome:summary(t).review_outcome}}
    })
  }
  // A resumed child may have lost its original receipt to compaction.
  // Keep the original submit available and permit at most one recovery read.
  const recoveryReads=new Set()
  const availableTools=task=>recoveryReads.has(task?.id)?[...taskTools(task),'lg_team_context']:taskTools(task)
  const planningTurns=new WeakSet(),refinements=new WeakMap(),outlineStops=new WeakSet()
  const registrations=new WeakMap()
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
  // Scope only this plugin's registrations. Standard keeps its native
  // tools, the role catalog and the collaboration calls accepted by root().
  const hiddenInStandard=[]
  const register=(name,description,parameters,execute)=>{
    if(name!=='lg_team_catalog'&&!standardTools.has(name))hiddenInStandard.push(name)
    return ctx.tools.register({name,description,parameters,
      output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
      async execute(args,exec){
        exec.signal.throwIfAborted();let value
        try{value=await execute(args,exec)}catch(error){
          if(error instanceof PlanningCorrection)throw error
          if(name.endsWith('_submit'))throw Error(error.message+'。修正后重交完整对象（含原本正确的字段），不是局部补丁。')
          throw error
        }
        if(name.endsWith('_submit')||['lg_outline_propose','lg_outline_review'].includes(name)||(['lg_team_delegate','lg_team_result'].includes(name)&&['starting','running'].includes(value.status)))exec.concludeTurn()
        return value
      },
    })
  }
  const catalogSchema=objectSchema({})
  Object.assign(catalogSchema.properties,{
    source_id:{...s,description:'LG 主会话可填本轮 lg_team_prepare 的来源 ID，查看仍有效的普通候选目录。'},
    role:{...s,enum:roles.map(r=>r.id)},
    query:{...s,description:'任务目标和摘要中同时出现的 1–6 个词，空格分隔。',maxLength:80},
    before:{...s,description:'翻页时沿用相同条件和上页 next。'}
  })
  function reusable(agent,sourceId,filters,size){
    const {tasks,next}=store.candidatePage(agent.id,sourceId,filters,size)
    const items=[]
    let unverified=0
    const excerpt=value=>Array.from(value).slice(0,96).join('')
    for(const task of tasks){
      // The caller has checked the frozen source once. Validate each
      // remaining dependency, including a withdrawn lookup or replaced card.
      try{upstream(task)}catch{unverified++;continue}
      items.push({id:task.id,role:task.role,candidate:true,objective:excerpt(task.objective),
        summary:excerpt(task.artifact.summary),...task.closed_check&&{review_outcome:summary(task).review_outcome}})
    }
    return {items,...next&&{next},...unverified&&{unverified,notice:'有候选的来源已变或暂时无法核对，不可复用。'}}
  }
  register('lg_team_catalog','空参数查成员职责。LG 可指定本轮同一来源查候选，摘要只用于定位；核实全文用 lg_team_result，复用时填 inputs。',catalogSchema,(args,exec)=>{
    if(!Object.keys(args).length)return {roles:roles.map(({id,name,description,output,version})=>({id,name,description,output,version,...isNew(exec.agent)?{version:'preset-v1',preset:presetIds[id],executor:'native'}:{}}))}
    if(!args.source_id)throw Error('检索候选需要本轮来源 ID')
    const agent=root(exec)
    const source=store.readSource(agent.id,args.source_id)
    if(!isNew(agent)||source.schema!=='lg.team-source.v1'||source.outline_target||source.summary_target||
        source.path!==bookForAgent(books,agent).path)throw Error('仅可查询本轮普通选章来源')
    if(source.author_request||authorRequest(agent,true).binding)checkRequest(agent,source.author_request)
    checkSource(source)
    return {source_id:args.source_id,...reusable(agent,args.source_id,args)}
  })
  register('lg_team_outline_find','按作者原话用 name+subject 定位人物认知，name+skill 定位人物具体能力，或用 section+name 定位情节（进度、因果、未决事项、伏笔）或环境（规则归属、条件、例外、失效）。按章梳理一件事、更新档案也先用此工具。若返回 choices，阅读原文预览后选相关事项，按顺序逐一核对。定位本身不写档案。',findSchema,(args,exec)=>{
    const agent=root(exec)
    if(!isNew(agent))throw Error('请使用 LG 主会话')
    if(args.section&&args.section!=='people'){
      const {path}=bookForAgent(books,agent)
      return findSummary(books,path,agent,args,store,(binding,scene)=>{
        const ticket=clarificationDelivery(path,binding,scene,exec.callId)
        if(ticket&&!exec.parent)registrations.set(agent,ticket)
      },outline)
    }
    const locate=args.skill!==undefined||args.subject===undefined?locateSkill:locateBelief
    return lookupReceipt(store,agent,locate(books,bookForAgent(books,agent).path,agent,args,outline))
  })
  const prepareSchema=objectSchema({chapters:{type:'array',items:integer,minItems:1,maxItems:8,uniqueItems:true},through_chapter:integer,brief:s})
  prepareSchema.properties.manuscript_only={type:'boolean',description:'只读所选章原文时填 true，跳过提取资料和时序。核对已有资料时省略。不与 outline_target 同用。'}
  prepareSchema.properties.outline_target={...objectSchema({id:s,module:s}),description:'仅定向更新一个人物模块时使用。固定人物 ID 与 core@2 模块，仅核对正文和该模块 Main，不注入提取候选。'}
  prepareSchema.properties.outline_target.properties.title={type:'string',description:'可同时绑定人物的登记名称，使用精简的逐项提议工具。'}
  prepareSchema.properties.outline_target.properties.subject={type:'string',description:'仅限 core@2.state。只核对该人物对指定对象的认知时，填对象的准确名称。'}
  prepareSchema.properties.min_han={type:'integer',description:'作者明确的最少汉字数；未要求时省略。'}
  prepareSchema.properties.max_han={type:'integer',description:'作者明确的最多汉字数；未要求时省略。'}
  register('lg_team_prepare','为当前作品固定 1—8 个章号、阅读截止位置和完整作者要求。有明确汉字范围时填写 min_han/max_han，程序在交稿时执行检查。返回来源 ID。Standard 在已登记作品中审读现有正文时，可用此工具准备来源，再委派 analysis 独立举证。章节缺正文时请向作者说明缺口。',prepareSchema,(args,exec)=>{
    const agent=root(exec),book=bookForAgent(books,agent)
    const request=routed(exec)?undefined:authorRequest(agent,true)
    const binding=request?.binding
    if(request?.addition&&args.brief===request.brief&&args.outline_target?.module==='core@2.profile'&&
      args.outline_target.title===request.addition.title)Object.assign(binding,{name_only:true,allowed:true})
    if(binding)checkReadingLimit(request.brief,args.through_chapter,args.chapters.map(number=>({number})))
    const source=prepareSource(books,book.path,args,binding),id=store.source(agent.id,source)
    const matches=isNew(agent)&&!routed(exec)&&!source.outline_target&&!source.summary_target&&reusable(agent,id,{},2)
    return {source_id:id,book:book.name,...matches&&(matches.items.length||matches.unverified)&&{reusable:matches},...source.manuscript_only&&{manuscript_only:true,notice:source.notice},
      chapters:source.chapters.map(({number,title,version_id})=>({number,title,version_id})),records:source.records.length,brief:source.brief,constraints:source.constraints,fingerprint:source.fingerprint}
  })
  register('lg_team_source','仅读取 lg_team_prepare 已手工选定的完整正文和资料。lg_team_outline_find 的定位凭据请交给 lg_team_outline_sync。不得指定任意路径或扩大章节范围。',objectSchema({source_id:s}),(args,exec)=>{
    const agent=root(exec),source=store.readSource(agent.id,args.source_id)
    if(source.path!==bookForAgent(books,agent)?.path)throw Error('来源与当前作品不同')
    if(source.schema===selectionSchema||source.summary_target)throw Error('定位结果请用 lg_team_outline_sync 按批核对。该操作已包含原文读取，无需另行选章。')
    if(source.author_request||!routed(exec)&&authorRequest(agent,true).binding)checkRequest(agent,source.author_request)
    checkSource(source)
    if(source.plan)throw Error('规划来源只供当前规划任务使用')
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
    // The native executor may pass undeclared keys. The task must never
    // start with model-supplied session state, read receipts or permissions.
    if(Object.keys(args).some(key=>!Object.hasOwn(delegateSchema.properties,key)))
      throw Error('只接受已声明的派单参数，成员状态与工具范围由宿主决定')
    if(!delegationAllowed(agent.session))throw Error('作者要求本次会话由 Main 独立处理')
    const standard=!managed(agent)
    const route=routed(exec)&&memberRoutes.get(agent)
    const trial=route?.kind==='trial'&&route.role===args.role?route.trial:null
    if(standard&&!trial&&(!['analysis','planning'].includes(args.role)||args.outline_action))throw Error('Standard 仅可委派分析和规划，创作和档案更新请使用 LG 主 Agent')
    const source=store.readSource(agent.id,args.source_id)
    if(source.schema==='lg.character-study.v1')throw Error('人物视角来源不能交给普通成员')
    const request=routed(exec)?undefined:authorRequest(agent,true)
    if(source.author_request||request?.binding)checkRequest(agent,source.author_request)
    if(source.schema===selectionSchema||source.author_request?.selection_id&&!routed(exec)||
      source.summary_target&&(route?.kind!=='summary'||!args.outline_action))throw Error('定位结果仅供当前同步任务使用')
    if(!!trial!==!!source.trial)throw Error('试稿只能从本轮作者明确指定的章卡任务派发')
    if(trial)args.trial=trial
    if(source.outline_target&&!args.outline_action)throw Error('定向人物来源只能用于 Main 提议和独立审查')
    if(source.plan&&(!routed(exec)||memberRoutes.get(agent).role!==args.role))throw Error('会话规划来源只供本轮指定的成员使用')
    if(planningTurns.has(agent)&&args.role==='planning'&&!routed(exec))throw Error('本轮已委派规划成员，请使用已交回的规划候选')
    if(source.path!==bookForAgent(books,agent)?.path)throw Error('来源与当前作品不同，请在原作品会话继续')
    checkSource(source)
    if(typeof closed_check!=='boolean' || (closed_check && (args.role!=='analysis'||args.outline_action)))throw Error('封闭核对仅适用于普通分析任务')
    let outlineOptions
    if (args.outline_action) {
      if(!source.summary_target)checkManualSummary(agent)
      outline()
      const sync=routed(exec)&&['belief','skill'].includes(route.kind)
      const syncFlag=sync&&route.kind==='skill'?{skill_sync:true}:{belief_sync:sync}
      if (args.role!=='analysis' || !(sync?['discover','propose','review']:['propose','review']).includes(args.outline_action)) throw Error('Main 更新需要分析成员，认知或技能查漏请用 lg_team_outline_sync')
      const review=args.outline_action==='review'
      if (!Array.isArray(args.inputs) || (review?args.inputs.length!==1:args.inputs.length>(source.outline_target?1:0))) throw Error('Main 任务输入数不符')
      const requested={...args,owner:agent.id,...syncFlag}
      if(review)reviewTarget(outline(),store,source,requested)
      if(source.summary_target)outlineOptions={summary_sync:true,summary_read_only:route.readOnly,outline_round:0,
        ...review&&route.summaryRetry&&{token_recovery:true,recovered_review:route.summaryRetry},
        ...!review&&route.feedback&&{correction:route.feedback},
        ...!review&&route.rejectedReview&&{revises_review:route.rejectedReview}}
      if(source.outline_target){
        const repair=!review&&args.inputs.length?repairTarget(outline(),store,source,requested):null
        outlineOptions={outline_blind:review,outline_round:review?store.task(args.inputs[0]).outline_round??0:repair?.round??0}
        if(sync)Object.assign(outlineOptions,syncFlag)
        if(sync&&route.readOnly&&route.readingOf&&args.outline_action==='discover'){
          const initial=own(agent,route.readingOf)
          if(initial.source_id!==args.source_id||initial.outline_action!=='discover'||initial.status!=='completed'||
            initial.reading_check||!initial.audit_scan?.findings.length)throw Error('只读初判与当前材料不符')
          outlineOptions.reading_check=initial.id
        }
        if(sync&&route.recovery){
          outlineOptions.token_recovery=true
          if(review&&route.recovery.review)outlineOptions.recovered_review=route.recovery.review
        }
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
    const prompt_hash=preset||closed_check?presetHash(args.role,closed_check,{...args,objective}):promptHash(args.role,config.methods!==false)
    const progress=preset&&!args.outline_action&&requestedProgress(request?.text)
    const access=storyGrant({...args,closed_check,objective,option_count},source,!!route,ctx.get('literaryStoryData'))
    if(source.archive_domain&&access!=='archive')throw Error('当前档案不属于本轮可读范围，请核对作品和授权')
    const cite=route&&preset&&canCiteReviewed({...args,closed_check,story_access:access},source)
    const {task,created}=store.createTask(agent.id,{...args,...access&&{story_access:access},...cite&&{reviewed_citations:true},...outlineOptions,...progress&&{report_progress:true},...closed_check?{closed_check}:{},objective,option_count,...preset?{preset}: {},method:preset?false:config.methods!==false,prompt_hash})
    if(!created)return summary(task)
    try{
      let effort='off'
      if(usePlanningLow(task,source,config.planningEffort)){
        const current=agent.model.current()
        const provider=config.provider||current?.provider,model=config.model||current?.model
        if(provider&&model){
          const info=await ctx.llm.resolveModelInfo(provider,model,exec.signal)
          exec.signal.throwIfAborted()
          // Cancellation, edits and model changes can land during the asynchronous lookup.
          const pending=store.task(task.id)
          if(pending.status!=='starting')return summary(pending)
          const now=agent.model.current()
          if((config.provider||now?.provider)!==provider||(config.model||now?.model)!==model)
            throw Error('成员启动前模型已变化，请重新派发')
          if(source.path!==bookForAgent(books,agent)?.path)throw Error('来源与当前作品不同，请在原作品会话继续')
          if(source.author_request||request?.binding)checkRequest(agent,source.author_request)
          checkSource(source)
          if(info?.reasoning?.efforts?.some(e=>e.id==='low'))effort='low'
        }
      }
      if(!task.outline_action&&!task.trial&&(task.inputs.length||source.plan?.previous))upstream(task)
      const activation=await ctx.subagents.startActivation({provider:'spawn',parent:agent,childId:task.child,label:'文学'+roleOf(task.role).name,name:task.role+'-'+task.id.slice(-8),maxDepth:1,
        delivery:routed(exec)?'caller':'parent',signal:exec.signal,...task.preset?{agentPreset:task.preset}:{},
        agentOptions:{...(config.provider?{provider:config.provider}:{}),...(config.model?{model:config.model}:{}),
          ...itemSync(task)||task.summary_sync?{}:{reasoningEffort:effort,maxTokens:6000}},
        prompt:[{type:'text',text:`任务 ${task.id}\n职责：${roleOf(task.role).name}\n目标：${task.objective}\n${task.role==='planning'?'本任务方案数量：'+task.option_count+'，不要自行增加。\n':''}先调用 lg_team_context 读取已固定的作者要求、正文和上游制品。${access?'需要核对故事资料时用 lg_story_lookup。':''}然后用 ${task.outline_action?'lg_outline_'+task.outline_action:'lg_'+task.role+'_submit'} 提交。你不能改变阅读范围。`}],
      })
      active.set(task.id,activation)
      const state=store.task(task.id).status
      if(state==='starting')store.update(task.id,{status:'running'})
      void activation.result.then(result=>{
        const latest=store.task(task.id)
        if(latest.status==='completed'&&result.stopReason==='completed')return
        if(!['cancelled','interrupted'].includes(latest.status))store.update(task.id,{status:result.stopReason==='aborted'?'cancelled':'failed',stop_reason:result.stopReason,error:latest.error??(result.stopReason==='completed'?'成员结束但未提交有效候选':'成员执行结束：'+result.stopReason)})
      },error=>{if(!['cancelled','interrupted'].includes(store.task(task.id).status))store.update(task.id,{status:'failed',error:String(error.message).slice(0,500)})}).finally(()=>active.delete(task.id))
      if(['cancelled','interrupted'].includes(state))await activation.dispose()
      return summary(store.task(task.id))
    }catch(error){
      const latest=store.task(task.id)
      if(['cancelled','interrupted'].includes(latest.status))return summary(latest)
      store.update(task.id,exec.signal.aborted?{status:'cancelled',error:'启动已取消'}:
        {status:'failed',stop_reason:'launch_failed',error:String(error.message).slice(0,500)})
      throw error
    }
  })
  register('lg_team_result','读取本会话任务的完整候选和来源；进行中则结束本轮等待，不能用于忙轮询。',objectSchema({task_id:s}),(args,exec)=>{
    const agent=root(exec),task=own(agent,args.task_id),source=store.readSource(agent.id,task.source_id)
    let stale=false;try{checkSource(source);upstream(task)}catch{stale=true}
    return {...summary(task,stale),objective:task.objective,inputs:task.inputs,...!stale&&{artifact:task.artifact,...task.sections&&{sections:task.sections}},metrics:task.metrics??null,request_snapshot:store.requestSnapshot(agent.id),candidate:true,source_stale:stale,source:{fingerprint:source.fingerprint,chapters:source.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))}}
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
  register('lg_story_lookup','按需查当前作品的已审 Main 和本轮选章资料。先读 lg_team_context。query 填姓名、对象、事件或地点等短词，空格表示同时符合。不可用作原文引文。',lookupSchema,(input,exec)=>{
    const task=member(exec),source=store.readSource(task.owner,task.source_id)
    checkSource(source)
    checkReads(task)
    const result=readStory(store,ctx.get('literaryStoryData'),task,source,input)
    if(!result.remaining)refreshTools(exec.agent)
    return result
  })
  function memberContext(_args,exec){
    const task=member(exec),source=store.readSource(task.owner,task.source_id);checkSource(source)
    const scoped=source.outline_target&&task.outline_action
    const supplied=scoped?[]:trialInputs(task,upstream(task))
    const inputs=source.archive_domain&&task.role==='planning'?compactReviewedInputs(supplied):supplied
    const draft_hashes=Object.fromEntries(inputs.filter(t=>t.role==='writing').map(t=>[t.id,hash(t.artifact.text)]))
    const diff = task.outline_action==='review'&&!task.outline_blind ? memberDiff(reviewTarget(outline(),store,source,task)) : undefined
    const independent=task.outline_blind?auditReceipt(auditSnapshot(task,source),source,task.audit_scan):undefined
    const repair=scoped&&!task.outline_blind&&task.inputs.length?repairTarget(outline(),store,source,task):undefined
    const {path:_path,contextReceipt:_receipt,...publicSource}=planningView(source)
    if(source.trial){
      const {chapter,plot,goal}=source.trial
      publicSource.trial={chapter,plot,goal}
    }
    if(task.role!=='planning')delete publicSource.reviewed
    const contract=task.role==='planning'&&source.plan?.contract
    const previous=publicSource.plan?.previous
    if(contract&&previous?.locations&&previous.checks?.some((q,i)=>q!==contract.checks[i])){
      // The UI keeps the historical receipt. Never expose a second, incompatible
      // index in the member's current assignment.
      const {locations,...branch}=previous
      publicSource.plan={...publicSource.plan,previous:branch}
    }
    const submission=contract?{optionCount:task.option_count,limits:planningLimits,prose:source.chapters.map(c=>c.number),
      checks:checkBindings(source),
      ...contract.cards?.total>8?{outline:'按起止章分成少数阶段，每阶段只写推动力和转折。Main 会分批展开章卡，不在一次提交中写全卷章卡。'}:{},
      note:'选段只填 check、chapter、paragraph，系统从本次正文取回原文，超过 500 字的段落另交连续短引。各题最多 '+planningLimits.perCheck+' 处引文，约束最多 '+planningLimits.constraints+' 项，待核最多 '+planningLimits.open_questions+' 项。按 submission.checks 的 check 和 question 一一对应，sourceChapters 是指定原文，列出的每章各选直接依据，足够即止，不能凭无关段落判断人物在场或不在。missingProse 缺正文，notProvided 未读，缺证逐题标明，不能拿无关原文凑数。仅 anyWithinRange 为 true 时可在该区间选一处。draftChapters 是未来目标。只有 prose 所列章可用于 evidence。records、priorPlan 和 previous 仅为参考。证据不足保留原题号写入 open_questions。将不同阶段写成 beats，不增加方案。'}:null
    if(submission&&source.archive_domain){
      submission.checks=contract.checks.map((question,i)=>({check:i+1,question}))
      submission.note='按已审档案核对，只交 '+submission.optionCount+' 个方案，每个方案有 tradeoffs。evidence 留空。open_questions 最多 '+planningLimits.open_questions+' 项。每项一句，用「」引用内容，检查 JSON 括号配对。'
      if(source.next_chapter){
        submission.next_chapter=source.next_chapter
        submission.note+=' 本次规划第 '+source.next_chapter+' 章。档案章号只定位原事，不据它推算下一章，不从旧档推断人物现状。'
      }
      if(inputs.some(t=>t.role==='analysis'&&t.artifact.reviewed?.length))
        submission.note+=' 先用 inputs 中核实的 reviewed。满足要求可直接提交，仅补查未覆盖的新事项。'
      if(inputs.some(t=>t.role==='analysis'&&t.artifact.reviewed?.some(i=>i.change?.timing)))
        submission.note+=' 复述只依 timing。发言场景放在“说”之前，不写成当时听说或当时发生。获悉时间不代表事发日期。听者未注明就不补写，不把当事人当听者。未知保持未知，不编成直接引语。'
    }
    const receipt={task_id:task.id,objective:task.objective,...submission?{submission}:{},...task.focus?{focus:task.focus}:{},...task.chapter_card?{chapter_card:task.chapter_card}:{},...task.outline_action?outlineProtocols(outline(),source):{},...diff?{outline_diff:diff}:{},source:{...publicSource,chapters:numberedChapters(source)},inputs}
    if(task.story_access)receipt.story_lookup=lookupGuide(task,source,ctx.get('literaryStoryData'),inputs)
    if(submission&&recoveryReads.has(task.id)&&task.choiceDraft){
      // A cold repair needs to distinguish an existing candidate, not to re-submit it.
      const excerpt=value=>value.length<=160?value:Array.from(value).slice(0,159).join('')+'…'
      submission.retained_candidates=task.choiceDraft.alternatives.map(({id,premise,beats})=>({
        id,premise:excerpt(premise),beats:beats.map(excerpt)
      }))
    }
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
        if(repair.finalize)repair.restored=true
      }
      refinements.set(exec.agent,{receipt,repair})
    }
    store.update(task.id,{context_read:true,draft_hashes})
    if(recoveryReads.delete(task.id)||(task.preset&&!task.outline_action&&!task.context_read))refreshTools(exec.agent)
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
    const reading=source.author_request?.reading_basis==='chapter_text'
    if(reading&&(source.author_request.allowed||task.outline_action!=='discover'))
      throw Error('限章原文回看仅可独立阅读')
    const prior=reading?{revision:0,item:null}:priorSummary(outline(),source,id,module)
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
    // objections. A deferral, including one from an earlier client, has
    // no explicit vote. Do not infer rejection from the free-form reason.
    if(itemSync(proposer)&&carry){
      carry.disputed=carry.findings.filter((_,i)=>proposer.artifact.dispositions.some(d=>
        d.op==='dispute'&&d.reason?.trim()&&d.ref==='f'+(i+1)))
      // Keep the writer's bindings private. The reviewer must decide from
      // the snapshot, without being given the writer's answer to each f.
      if(proposer.skill_sync){
        carry.sameUses=carry.findings.flatMap((finding,i)=>{
          const match=proposer.artifact.dispositions.find(d=>d.ref==='f'+(i+1)&&d.op==='covered')
          return match?.sameUse?[{finding,label:match.sameUse}]:[]
        })
      }
      if(proposer.belief_sync){
        const retained=proposer.artifact.dispositions.filter(d=>d.op==='retain')
        if(retained.length)carry.retained=retained
        carry.earlier=carry.findings.flatMap((finding,i)=>{
          const d=proposer.artifact.dispositions.find(row=>row.ref==='f'+(i+1))
          return d?.op==='earlier'&&d.key?[{finding,key:d.key}]:[]
        })
        carry.bindings=carry.findings.flatMap((finding,i)=>{
          const d=proposer.artifact.dispositions.find(row=>row.ref==='f'+(i+1))
          return d?.op==='covered'&&d.key?[{finding,key:d.key,prior:d.by.startsWith('p'),...d.recheck&&{recheck:d.by}}]:[]
        })
        if(proposer.outline_round>0)
          carry.restatements=carry.bindings.filter(row=>row.prior)
      }
    }
    // Only after computing the original writer's bindings. None of the
    // recovered checks was available to that writer or the new blind reader.
    const checks=task.recovered_review?recoveryChecks(task,store.task(task.recovered_review),revision,carry):carry
    return {diff,revision,carry:checks}
  }
  function auditReceipt({diff,revision,carry},source,scan){
    if(!scan)return {outline_audit:auditPlan({revision,item:diff.changes[0]?.before},source)}
    return {outline_diff:memberDiff(diff),outline_check:reconcileScan(scan,diff,carry)}
  }
  register('lg_outline_scan','仅定向复核第一步。未看提议前，逐项复核旧值并独立举证当前应登记的命题。提交后才能读取实际候选，不能改写初判。',scanSchema,(input,exec)=>{
    if(member(exec).outline_action==='discover'){
      const {task,source}=outlineTask(exec,'discover')
      if(!itemSync(task))throw Error('需要定向查漏任务')
      const {plan}=syncPrior(task,source)
      const read=task.skill_sync?checkSkillReading:verifyReading
      const analyze=task.skill_sync?skillScan:syncScan
      const scan=task.reading_check?read(plan,source,store.task(task.reading_check).audit_scan,input):analyze(plan,source,input)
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
    const analyze=task.skill_sync?skillScan:task.belief_sync?syncScan:captureScan
    const scan=analyze(plan,source,input)
    const comparison=auditReceipt(snapshot,source,scan)
    store.update(task.id,{audit_scan:scan,...itemSync(task)&&{correction:null}})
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
    return memberPrior(prior)
  })
  register('lg_outline_propose','按情节点提交有证据的 Main 候选。复用已有人物 ID，先比较旧摘要；零变化可交空数组。',proposalSchema,(input,exec)=>{
    const {task,source}=outlineTask(exec,'propose')
    if(task.summary_sync)return finishOutline(task,submitSummary(outline(),books,source,task,input),input.beat)
    const repair=task.inputs.length&&repairTarget(outline(),store,source,task)
    const target=source.outline_target
    let dispositions
    if(itemSync(task)){
      const {prior,plan}=syncPrior(task,source)
      const propose=task.skill_sync?skillProposal:syncProposal
      const result=propose(source,prior,plan,repair.gaps,input)
      input=result.proposal
      dispositions=result.dispositions
    }else if(task.preset&&beliefForm(target)){
      const prior=priorSummary(outline(),source,target.id,target.module)
      input=beliefProposal(input,target,prior.item)
    }
    const receipt=proposeSummary(outline(),books,source,task,input)
    return finishOutline(task,{...receipt,...dispositions&&{dispositions},...source.outline_target&&{next:'review'}},input.beat)
  })
  const {plot_scope,world_scope}=summaryForms.lg_outline_review.properties
  const manualSchema={...reviewSchema,properties:{...reviewSchema.properties,plot_scope,world_scope}}
  register('lg_outline_review','独立核对变更、引文和关联。情节批准须给 plot_scope 核准动作进度，有对话和转述的环境须给 world_scope 保留归属。at 填 c章号p段号。',manualSchema,(input,exec)=>{
    const {task,source}=outlineTask(exec,'review')
    if(task.summary_sync){
      const receipt=assessSummary(outline(),store,source,task,input)
      return finishOutline(task,receipt,receipt.reason)
    }
    if(source.outline_target&&(!task.outline_blind||!task.audit_scan))throw Error('须先用 lg_outline_scan 独立复核旧值并检查遗漏')
    if(task.outline_blind){
      const {diff:target,carry}=auditSnapshot(task,source)
      if(itemSync(task)){
        const decide=task.skill_sync?skillVerdict:syncVerdict
        input=decide(syncPrior(task,source).plan,target,input,reconcileScan(task.audit_scan,target,carry).findings,task.audit_scan,source,task.verdict_fields)
      }
      const {coverage,...rest}=input
      const check=assessReview(task.audit_scan,target,carry,{...reviewInput(rest),coverage},source)
      const supplement=lateObservations(store,task,check)
      const verdict=target.token?outline().review(source.path,target.token,{items:check.items,...reviewedInferences(source,target,check)},task.child):
        {status:check.gaps?'needs_revision':'no_change',approved:[],rejected:[]}
      const reviews=target.token?outline().inspect(source.path,target.token).reviews:[]
      const next=!check.gaps?'finish':(task.outline_round<correctionLimit||supplement)?'repair':'author'
      const count=(check.gaps?.previous.length??0)+(check.gaps?.findings.length??0)
      const audit={revision:task.audit_scan.revision,previous:task.audit_scan.previous,findings:check.findings,
        ...check.retained&&{retained:check.retained},...check.basis_history&&{basis_history:check.basis_history}}
      return finishOutline(task,{...verdict,reviews,audit,coverage:check.coverage,...check.gaps&&{gaps:check.gaps},...supplement&&{supplement},next,
        commit_first:verdict.status==='approved'},'通过 '+verdict.approved.length+' 项，退回 '+verdict.rejected.length+' 项，待复核 '+count+' 项')
    }
    const target=reviewTarget(outline(),store,source,task)
    const vote=manualSummaryDecision(source,target,reviewInput(input))
    const receipt=outline().review(source.path,target.token,vote,task.child)
    const reviews=target.review_items?.length?outline().inspect(source.path,target.token).reviews:undefined
    return finishOutline(task,{...receipt,...reviews&&{reviews}},vote.reason??('通过 '+receipt.approved.length+' 项，退回 '+receipt.rejected.length+' 项'))
  })
  register('lg_team_outline_commit','按独立审查任务 ID 提交已批准的 Main 更新。',objectSchema({review_task_id:s}),({review_task_id},exec)=>{
    const agent=root(exec),task=own(agent,review_task_id)
    if(task.outline_action!=='review' || task.status!=='completed' || task.artifact?.status!=='approved') throw Error('需要已完成且批准的独立审查')
    const source=store.readSource(agent.id,task.source_id)
    checkRequest(agent,source.author_request,true)
    let conflicts=source.author_request.holder_conflicts
    if(source.summary_target)checkSummarySource(books,bookForAgent(books,agent).path,agent,source,true)
    else if(source.author_request.selection_id)checkSelection(books,bookForAgent(books,agent).path,agent,store.readSource(agent.id,source.author_request.selection_id),true,outline)
    else conflicts=checkManualBelief(books,agent,source,outline())?.holder_conflicts
    if((itemSync(task)||task.summary_sync)&&!routed(exec))throw Error('同步审查只能随本次获准的登记提交，预览不可另行提交')
    const target=reviewTarget(outline(),store,source,task)
    if(target.token!==task.artifact.token || target.reviewer!==task.child) throw Error('审查版本或身份不符')
    checkManualGrant(books,outline(),agent,source,target)
    checkHolderEvidence(source,target,conflicts)
    if(target.status!=='committed') checkSource(source)
    return outline().commit(source.path,target.token,{requireUniqueRelations:true})
  })
  register('lg_team_outline_sync','用 lg_team_outline_find 的 source_id 核对人物认知、能力、情节或环境。每个 source_id 核实一个独立事项。多项按顺序逐项核实，不并发。只梳理用 false，明确要求更新档案才用 true，按原文提议、独立审查、提交并回读。partial 代表仍有缺口。也接受已选章的定向认知来源。',syncSchema,async(args,exec)=>{
    const agent=root(exec)
    if(typeof args.source_id!=='string'||!args.source_id.trim())throw Error('请先定位唯一有效的资料，再使用本次定位凭据核实')
    let source=store.readSource(agent.id,args.source_id)
    if(!isNew(agent)||!source.summary_target&&!beliefForm(source.outline_target)&&!(source.schema===selectionSchema&&source.outline_target?.skill)||source.path!==bookForAgent(books,agent)?.path)
      throw Error('需要 LG 主会话在当前书定位人物认知、能力或情节、环境档案')
    checkRequest(agent,source.author_request,args.commit_approved)
    let manualScope
    if(source.summary_target)checkSummarySource(books,source.path,agent,source,args.commit_approved,
      (source.author_request.previous_summary||source.author_request.create_only)&&summaryReceipt(store,agent,args)?.status==='written')
    else if(args.commit_approved)manualScope=checkManualBelief(books,agent,source,outline())
    if(!delegationAllowed(agent.session))throw Error('作者要求由 Main 独立处理')
    if(source.author_request?.selection_id)throw Error('请使用最初的定位来源')
    if(source.schema!==selectionSchema)checkSource(source)
    if(memberRoutes.has(agent))throw Error('请等待本轮成员交接完成')
    if(manualScope){
      // Bind the same selected chapters for both readers. Keep the original
      // preparation immutable and let the normal size and version checks run.
      source=prepareSource(books,source.path,{brief:source.brief,chapters:source.chapters.map(c=>c.number),
        through_chapter:source.through_chapter,outline_target:source.outline_target,...source.constraints},
        {...source.author_request,...manualScope})
      args={...args,source_id:store.source(agent.id,source)}
    }
    const route={kind:source.summary_target?'summary':source.outline_target.skill?'skill':'belief',role:'analysis',callId:null,readOnly:!args.commit_approved}
    memberRoutes.set(agent,route)
    const sync=source.summary_target?syncSummary:source.schema===selectionSchema?syncSelection:syncItems
    try{return await sync({ctx,agent,books,source,outline:outline(),signal:exec.signal,route,active,store},args)}
    finally{memberRoutes.delete(agent)}
  })
  for(const role of roles)register('lg_'+role.id+'_submit','提交'+role.name+'候选并结束本轮；程序核验格式、来源与证据，正式采纳仍由作者决定。',artifactSchemas[role.id],(args,exec)=>submitCandidate(role,args,exec))
  function submitCandidate(role,args,exec,sections){
    const task=member(exec);if(task.outline_action||task.role!==role.id||!task.context_read)throw Error('必须由正确职责成员先读取上下文')
    const source=store.readSource(task.owner,task.source_id);checkSource(source)
    if(recoveryReads.delete(task.id))refreshTools(exec.agent)
    if(!sections&&needsRefinement(task,source))throw Error('长规划应单独交回情节分段')
    if(role.id!=='planning'||!source.plan?.contract||sections)return recordCandidate(task,role,args,source,sections)
    if(!task.choiceDraft&&!task.evidenceDraft)args=restoreEvidence(task,source,args)
    if(!task.choiceDraft)args=resolvePlanningEvidence(args,source)
    // Restrict corrections to unverified fields on this child alone.
    if(task.choiceDraft){
      try{args=patchChoice(task.choiceDraft,args)}
      catch(error){throw new PlanningCorrection(error.message+choiceNote(task.choiceDraft,task.option_count))}
    }else if(task.evidenceDraft){
      try{args=patchEvidence(task.evidenceDraft,args)}
      catch(error){throw new PlanningCorrection(error.message+correctionNote(task.evidenceDraft))}
    }
    try{return recordCandidate(task,role,args,source,sections)}
    catch(error){
      if(!(error instanceof PlanningCorrection))throw error
      refreshTools(exec.agent)
      throw error
    }
  }
  function recordCandidate(task,role,args,source,sections,rechecked){
    const drafts=new Map(),references=new Map(),reports=[]
    const inputs=upstream(task,references,reports)
    if(source.archive_domain&&!inputs.some(t=>t.role==='analysis'&&t.artifact.reviewed?.length)){
      if(!task.story_reads?.length)throw Error('作者要求核对当前档案，请先用 lg_story_lookup 查询具体事项')
      if(role.id==='planning'&&!task.story_reads.some(r=>r.items)&&!args.open_questions?.length)
        throw Error('所查当前档案没有命中，请在 open_questions 说明尚未核实的事项')
    }
    for(const input of inputs){
      if(input.role!=='writing')continue
      const sha256=task.draft_hashes[input.id]
      drafts.set(input.id,{sha256,paragraphs:input.artifact.text.split(/\r\n|[\r\n\u2028\u2029]/u).map(s=>s.trim()).filter(Boolean)})
    }
    let artifact
    try{artifact=validateArtifact(role.id,args,source,task.option_count,task.closed_check,drafts,references)}
    catch(error){
      if(role.id!=='planning'||!source.plan?.contract)throw error
      if(task.choiceDraft)throw new PlanningCorrection(error.message+choiceNote(task.choiceDraft,task.option_count))
      const draft=task.evidenceDraft??(!sections&&evidenceDraft(args,source,task.option_count))
      if(draft){
        const correction=correctionNote(draft)+error.message
        store.update(task.id,{savedEvidence:undefined,evidenceDraft:draft,correction:correction.slice(0,350)})
        throw new PlanningCorrection(correction)
      }
      const savedEvidence=sections?undefined:retainEvidence(task,source,args?.evidence)
      const correction=(savedEvidence?'引文已暂存，重交时省略 evidence 沿用，传 [] 清空。':'')+
        (planningFeedback(args,source,task.option_count)||error.message)
      store.update(task.id,{savedEvidence,correction:correction.slice(0,350)})
      throw Error(correction)
    }
    if(source.archive_domain&&['analysis','planning'].includes(role.id))checkReportUse(artifact,reports,inputs)
    const choiceDraft=role.id==='planning'&&!sections&&missingChoice(source,artifact)
    if(choiceDraft){
      const correction=choiceNote(choiceDraft,task.option_count)
      store.update(task.id,{choiceDraft,savedEvidence:undefined,evidenceDraft:undefined,correction})
      throw new PlanningCorrection(correction)
    }
    if(task.trial){
      artifact=trialSubmission(task,artifact,store)
      if(task.trial.step==='revise')validateArtifact('writing',artifact,source)
    }
    const evidence_bindings=role.id==='analysis'?artifact.findings.flatMap(f=>f.evidence.map(e=>{
      if(e.reviewed_ref){
        const {source,section,revision,title}=references.get(e.reviewed_ref)
        return {...e,source,section,revision,title}
      }
      if(e.candidate_task_id)return {...e,sha256:drafts.get(e.candidate_task_id).sha256,candidate:true}
      const ch=source.chapters.find(c=>c.number===e.chapter)
      return analysisBinding(ch,e)
    })):[]
    const metrics=role.id==='planning'?planningMetrics(source,artifact,task,inputs):role.id==='writing'?{han:hanCount(artifact.text),min_han:source.constraints?.min_han??0,max_han:source.constraints?.max_han??20000}:null
    store.update(task.id,{status:'completed',artifact,...sections?{sections}:{},...rechecked?{rechecked}:{},evidence_bindings,metrics,error:null,savedEvidence:undefined,evidenceDraft:undefined,choiceDraft:undefined,correction:undefined,repair:undefined,completed_at:new Date().toISOString()})
    return {task_id:task.id,status:'completed',candidate:true,summary:artifact.summary,metrics,message:'候选已保存，主 Agent 用 lg_team_result 读取全文。'}
  }
  // Only a complete, public response from the assigned child may submit. Tool
  // traffic, internal reasoning, partial streams and aborted turns never qualify.
  ctx.on('agent/turn-stopping',({agent,signal})=>{
    registrations.delete(agent)
    // A fluent summary is never a submission. Give a normally stopped
    // targeted member one metered opportunity to use the missing tool.
    if(outlineStops.delete(agent)&&!signal.aborted){
      const task=store.taskForChild(agent.id)
      if(task?.outline_action&&task.context_read&&!task.outline_reminded&&!task.verdict_retry&&
         ['starting','running'].includes(task.status)&&!store.memberAtLimit(task.id)&&
         store.requestSnapshot(task.owner).budget.remaining!==0){
        checkSource(store.readSource(task.owner,task.source_id))
        const name=task.outline_action==='propose'?'lg_outline_propose':task.audit_scan||task.summary_sync?'lg_outline_review':'lg_outline_scan'
        store.update(task.id,{outline_reminded:true,...(itemSync(task)||task.summary_sync)&&{correction:'没有收到有效提交，必须直接调用 '+name+'。'}})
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
      const outline=validateOutline(sections,source.plan.contract.cards,source.plan.previous.brief,source.narrative,refinementLines(text))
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
  function refreshTools(agent){
    releases.get(agent)?.()
    releases.delete(agent)
    attach(agent)
  }
  const attach=agent=>{
    const task=store.taskForChild(agent.id),book=bookForAgent(books,agent)
    if(!task&&config.activation==='preset'&&selected(agent)==='standard'){
      if(!releases.has(agent))releases.set(agent,agent.ctx.tools.restrict({deny:hiddenInStandard}))
      return
    }
    if(!task&&(!managed(agent)||agent.session.header.parentSession))return
    if(!task&&book)store.bind(agent.id,'coordinator',book.path)
    if(releases.has(agent))return
    // Restrict the concrete session, where preset-local tools are now inherited.
    // Presets own their persona; legacy in-flight tasks keep their original one.
    if(task?.preset||isNew(agent)||task?.evidenceDraft||task?.choiceDraft){
      const allow=(task?availableTools(task):mainPresetTools).filter(name=>!name.startsWith('lg_chat_')||ctx.tools.get(name))
      const release=agent.ctx.tools.restrict({allow})
      if(itemSync(task)||task?.summary_sync){
        const forms=task.summary_sync?summaryTools(store.readSource(task.owner,task.source_id).summary_target):task.skill_sync?skillForms:syncForms
        const unbind=allow.map(name=>agent.ctx.tools.register({...ctx.tools.get(name,agent),parameters:forms[name]}))
        releases.set(agent,()=>{for(const off of unbind)off();release()})
        return
      }
      const source=(task?.role==='planning'||task?.outline_action||task?.story_access==='archive')&&store.readSource(task.owner,task.source_id)
      const focused=task?.outline_blind||source?.outline_target?.title&&task?.outline_action
      const submit=task?.reviewed_citations?ctx.tools.get('lg_analysis_submit',agent):focused?ctx.tools.get('lg_outline_'+task.outline_action,agent):source?.plan?.contract&&ctx.tools.get('lg_planning_submit',agent)
      if(!submit||!allow.includes(submit.name)){releases.set(agent,release);return}
      const parameters=task?.reviewed_citations?archiveAnalysisParameters():task?.outline_action==='propose'&&task.preset&&beliefForm(source.outline_target)
        ?beliefParameters(source.outline_target.subject)
        :focused?itemParameters(task.outline_action,task.outline_blind):planningParameters(source,task.option_count,task.evidenceDraft,task.choiceDraft)
      const unbind=agent.ctx.tools.register({...submit,parameters})
      let unbindLookup
      if(task.story_access==='archive'&&source.archive_domain!=='all'&&allow.includes('lg_story_lookup')){
        const form=structuredClone(lookupSchema)
        form.properties.section={type:'string',enum:[source.archive_domain],description:'本次只查此类档案，可直接省略。'}
        form.properties.query.description='优先使用作者原题名。若同一事项已唯一命中，不再拆成关键词逐一查。'
        unbindLookup=agent.ctx.tools.register({...ctx.tools.get('lg_story_lookup',agent),parameters:form})
      }
      releases.set(agent,()=>{unbindLookup?.();unbind();release()});return
    }
    if(!task&&!book)return
    const allow=(task?availableTools(task):mainTools).filter(name=>!name.startsWith('lg_chat_')||ctx.tools.get(name))
    const offTools=agent.ctx.tools.restrict({allow})
    const offPrompt=agent.ctx.systemPrompt.section({name:'deployment:persona-prefix',order:agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),interpolate:false,
      text:task?.closed_check?analysisPrompt(task):task?rolePrompt(task.role,task.method).replaceAll('lg_team_submit','lg_'+task.role+'_submit'):coordinator})
    releases.set(agent,()=>{offTools();offPrompt()})
  }
  ctx.inject(['literaryChat'],()=>{for(const agent of ctx.agents.list()){releases.get(agent)?.();releases.delete(agent);attach(agent)}})
  ctx.on('agent/created',({agent})=>attach(agent))
  ctx.on('agent-preset/selected',(sessionId)=>{const agent=ctx.agents.get(sessionId);if(agent){releases.get(agent)?.();releases.delete(agent);attach(agent)}})
  ctx.on('agent/disposed',({agent})=>{registrations.delete(agent);refinements.delete(agent);releases.get(agent)?.();releases.delete(agent)})
  // The first read is sealed before the reviewer ever sees the proposal.
  // A malformed response produced no usable tool call. Let the same member
  // resubmit once via the normal metered request path, never repair its JSON.
  ctx.on('agent/request-error',async ({agent,failure,signal},next)=>{
    const task=store.taskForChild(agent.id)
    if(task?.verdict_retry)return
    if(failure.code!=='MALFORMED_RESPONSE')return next()
    // A dossier lookup can succeed before the model emits invalid tool
    // JSON. Allow one metered resubmission, without replaying a write,
    // accepting a partial draft or carrying a stale read into the plan.
    if(task?.story_access==='archive'&&task.context_read&&task.story_reads?.some(r=>r.items)&&
       ['analysis','planning'].includes(task.role)&&!task.outline_action&&!task.closed_check&&!task.trial&&
       ['starting','running'].includes(task.status)&&!task.artifact&&!task.choiceDraft&&!task.evidenceDraft){
      if(task.archive_retry||signal.aborted||store.memberAtLimit(task.id)||
         store.requestSnapshot(task.owner).budget.remaining===0)return
      const source=store.readSource(task.owner,task.source_id)
      if(!source.archive_domain||source.path!==task.path)return
      try{checkSource(source);checkReads(task)}catch{return}
      store.update(task.id,{archive_retry:true})
      return {kind:'retry'}
    }
    if(!itemSync(task)||task.outline_action!=='review'||!task.audit_scan||task.sync_step!=='lg_outline_review'||
       !['starting','running'].includes(task.status)||task.artifact)return next()
    const source=store.readSource(task.owner,task.source_id)
    if(!source.author_request?.selection_id)return next()
    if(signal.aborted||task.token_recovery||task.correction||task.outline_reminded||
       task.sync_requests>=memberRequestLimit||store.memberAtLimit(task.id)||
       store.requestSnapshot(task.owner).budget.remaining===0)return
    store.update(task.id,{verdict_retry:task.sync_requests,correction:'未收到可用审查结果。仅提交本轮完整表单，各项理由一句。'})
    return {kind:'retry'}
  },{prepend:true})
  ctx.on('agent/status',({agent,status})=>{
    if(status!=='idle')return
    const task=store.taskForChild(agent.id);if(!task||!['starting','running'].includes(task.status))return
    const reason=agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')?.data?.reason
    if(reason?.kind==='error'){
      const code=reason.error?.code
      const safeCode=typeof code==='string'&&code!=='UNKNOWN'&&/^[A-Z0-9_/-]{1,100}$/u.test(code)?'：'+code:''
      const limit=reason.error?.message===memberLimitMessage
      const message=limit?memberLimitMessage:task.repeat_errors>=2?repeatedOutlineError:'成员执行失败'+safeCode
      // Never surface the private correction payload as a Dashboard error.
      const note=task.outline_action?task.correction?.split('。上次未通过的数据：')[0].replace(/^Error: /u,''):task.correction
      store.update(task.id,{error:message+(note?'。上次校验未通过。'+note:''),
        ...itemSync(task)&&code==='MALFORMED_RESPONSE'&&{malformed_response:true}})
    }
  })
  for(const agent of ctx.agents.list())attach(agent)
  // A cold host cannot own a prior in-flight promise. Preserve it as interrupted; never replay paid work.
  store.recover(child=>ctx.agents.get(child))
  ctx.tools.guard(exec=>{
    const identity=exec.agent&&store.session(exec.agent.id);if(!identity||!managed(exec.agent))return undefined
    const task=identity.task&&store.task(identity.task)
    if((itemSync(task)||task?.summary_sync)&&exec.name!==task.sync_step)return '仅可提交本步指定的登记工具'
    const allow=identity.role==='coordinator'?rootTools(exec.agent):availableTools(task)
    return allow.includes(exec.name)?undefined:'本文学任务未授予此工具；不能绕过候选与作者控制'
  })
  ctx.on('tools/result',(exec,result)=>{
    if(exec.name==='lg_team_outline_sync'&&exec.agent&&!exec.parent&&!result.isError&&
      exec.arguments?.source_id&&(result.value?.status==='written'||result.value?.status==='no_change'&&result.value.previous?.length)&&isNew(exec.agent)){
      const source=store.readSource(exec.agent.id,exec.arguments.source_id)
      const ticket=registrationDelivery(source,result.value,exec.callId)
      if(ticket)registrations.set(exec.agent,ticket)
    }
    if(!exec.agent||!exec.name.startsWith('lg_outline_'))return
    const task=store.taskForChild(exec.agent.id)
    if(!result.isError){
      if(task?.repeat_errors)store.update(task.id,{last_outline_error:null,repeat_errors:0})
      return
    }
    if(task?.outline_action&&!itemSync(task)&&!task.summary_sync&&['starting','running'].includes(task.status)){
      const failure=hash([exec.name,exec.arguments,result.content])
      store.update(task.id,{last_outline_error:failure,outline_errors:(task.outline_errors??0)+1,repeat_errors:
        task.last_outline_error===failure?(task.repeat_errors??0)+1:1})
    }
    if((itemSync(task)||task?.summary_sync)&&['starting','running'].includes(task.status)){
      const message=result.content?.find(b=>b.type==='text')?.text?.slice(0,1000)??'请检查提交格式'
      const prior=exec.name===task.sync_step&&typeof exec.arguments==='object'?JSON.stringify(exec.arguments):''
      // Keep the flat verdict's stricter check: rewording an explanation
      // cannot fix an invalid reference on that form.
      const failure=task.verdict_fields?hash([exec.name,message]):submissionKey(exec.name,message,exec.arguments)
      store.update(task.id,{correction:message+(prior&&prior.length<4000?'。上次未通过的数据：'+prior:''),
        last_outline_error:failure,repeat_errors:task.last_outline_error===failure?(task.repeat_errors??0)+1:1})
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
    let inherited=false
    if(request.resume?.taskId||request.resume?.optionId){
      const task=own(agent,request.resume.taskId),prior=store.readSource(agent.id,task.source_id)
      if(prior.path!==planningBook(agent).path||prior.fingerprint!==request.resume.fingerprint)throw Error('原选项不属于当前作品')
      inherited=prior.manuscript_only===true
      if(request.resume.optionId)return {manuscriptOnly:inherited,archiveDomain:prior.archive_domain,...prior.narrative?
        {after:prior.narrative.after,chapters:[]}:{chapters:prior.chapters.map(c=>c.number)}}
    }
    const manuscriptOnly=planningMaterials(request.brief)==='prose'||inherited
    const chapters=requestedChapters(request.brief)
    const after=!chapters.length&&continuationTarget(request.brief,request.linkedAfter,()=>
      books.readState(planningBook(agent).path,db=>db.prepare("SELECT count(*) AS n FROM documents WHERE kind='chapter' AND state NOT IN ('archived','rejected','candidate')").get().n))
    // Explicit sources win. A valid continuation already pins bounded prose
    // for both members. Preserve the missing-material check in all other cases.
    const archiveDomain=!manuscriptOnly&&!chapters.length&&!after?currentArchive(request.brief):undefined
    if(archiveDomain&&!ctx.get('literaryStoryData')?.searchReviewed)throw Error('当前无法读取作品档案，请先启用 Story Data')
    if(request.analysisFirst&&!chapters.length&&!after&&!archiveDomain)requestedChapters(request.brief,true)
    return {manuscriptOnly,chapters,after,archiveDomain}
  }
  function preparePlanning(agent,request){
    const {after,manuscriptOnly}=planningScope(agent,request)
    if(!after)return null
    const basis=prepareContinuation(books,planningBook(agent),after,ctx.get('literaryChat'),{
      storyData:ctx.get('literaryStoryData'),brief:request.brief,manuscriptOnly})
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
  function previousPlan(agent,request,book,continuation,chapters,manuscriptOnly=continuation?.manuscript_only,archiveDomain){
    const link=request.resume
    if(!link||!request.authorAnswer)return
    const task=own(agent,link.taskId),prior=store.readSource(agent.id,task.source_id)
    if(task.status!=='completed'||task.role!=='planning'||prior.path!==book.path||
       prior.plan?.owner!==agent.id||prior.fingerprint!==link.fingerprint)throw Error('原规划候选与当前作品不符')
    // A narrower or different reading instruction must not import old material.
    if(prior.archive_domain!==archiveDomain||Boolean(prior.manuscript_only)!==Boolean(manuscriptOnly)||prior.narrative?.after!==continuation?.narrative.after||
       !continuation&&JSON.stringify(prior.chapters.map(c=>c.number))!==JSON.stringify(chapters))return
    verifyPlanSource(prior,request.revision)
    checkReads(task)
    const artifact=task.artifact
    // Reparse the bound author message. An alternative ID or a model's
    // claimed selection must not substitute for an author's numbered plan.
    const selected=link.authored
      ?ctx.get('literaryChat').authoredSelection(request.authorAnswer,prior.narrative?.after)
      :artifact.alternatives.find(a=>a.id===link.optionId)
    if(link.authored&&(!selected||request.authorAnswer!==link.answer)||selected?.id!==link.optionId)
      throw Error('作者选择与原规划候选不符')
    // The accepted decision and the click consume consecutive board revisions.
    // Re-bind only unchanged questions after verifying the manuscript above.
    const checks=prior.plan.contract?.checks??[],current=request.contract?.checks
    const priorRisks=selected&&link.review&&link.review.revision+1===request.revision&&request.authorAnswer===link.answer&&
      Array.isArray(current)&&new Set(current).size===current.length&&hash(checks)===hash(link.assignment.checks)
      ?current.flatMap(q=>link.review.risks.filter(r=>r.question===q)):[]
    const previous={task_id:task.id,brief:prior.brief,question:link.question,selected:selected?.id??null,
      alternatives:selected?[selected]:artifact.alternatives,...link.authored?{authored:true}:{},constraints:artifact.constraints,
      checks,cards:prior.plan.contract?.cards,...priorRisks.length?{priorRisks}:{},
      ...selected?{open_questions:artifact.open_questions,locations:(artifact.evidence??[]).map(({check,chapter,paragraph})=>({check,chapter,paragraph}))}:{}}
    // A stale verdict cannot travel, but it cannot clear old conditions either.
    return planningBranch(previous,request.contract,!!link.review?.risks?.length)
  }
  // A short follow-up may echo a pending condition in its JSON. Preserve the
  // member's receipt and withhold only exact repeats in the outgoing handoff.
  function planningHandoff(source,artifact){
    const basis=planningBasis(source,artifact)
    const pending=basis.previous?.unverifiedConstraints
    if(pending?.length){
      const old=new Set(pending.map(s=>s.trim()))
      artifact={...artifact,constraints:artifact.constraints.filter(s=>!old.has(s.trim()))}
    }
    return {basis,artifact}
  }
  function planningFailure(error,task,source){
    if(!task||!['failed','interrupted'].includes(task.status)||task.stop_reason==='launch_failed'||task.role!=='planning'||!source.plan.contract)return error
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
      const outline=validateOutline(sections,source.plan.contract.cards,source.plan.previous.brief,source.narrative,refinementLines(text))
      recordCandidate(task,roleOf('planning'),artifact,source,outline,receipt)
      return store.task(task.id)
    }finally{observation[Symbol.dispose]()}
  }
  async function repairPlan(agent,request,signal){
    const link=request.repair,task=own(agent,link.taskId),source=store.readSource(agent.id,task.source_id)
    if(!['failed','interrupted'].includes(task.status)||task.stop_reason==='launch_failed'||task.role!=='planning'||active.has(task.id)||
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
      const reopen=!request.recheck&&task.preset==='lg-planning'&&task.context_read&&!needsRefinement(task,source)
      if(reopen){
        recoveryReads.add(task.id)
        const child=ctx.agents.get(task.child)
        if(child)refreshTools(child)
      }
      const result=request.recheck?await recheckPlanner(task,source,signal):await resumePlanner(ctx,agent,task,store,signal,reopen)
      checkSource(source)
      const chapters=source.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))
      const review=inputs.find(t=>t.role==='analysis')
      return {task_id:task.id,revision:request.revision,candidate:true,repaired:true,...result.rechecked?{rechecked:true}:{},
        source:{fingerprint:source.fingerprint,chapters},contract:source.plan.contract,
        ...review?{analysis:{task_id:review.id,artifact:review.artifact}}:{},
        metrics:result.metrics,...planningHandoff(source,result.artifact),
        ...result.sections?{sections:result.sections}:{}}
    }catch(error){
      if(request.recheck&&!signal.aborted&&store.task(task.id).updated_at===task.updated_at)
        store.update(task.id,{recheckFailed:true})
      throw planningFailure(error,store.task(task.id),source)
    }
    finally{
      memberRoutes.delete(agent)
      if(recoveryReads.delete(task.id)){
        const child=ctx.agents.get(task.child)
        if(child)refreshTools(child)
      }
    }
  }
  async function plan(agent,request,signal){
    signal.throwIfAborted()
    const book=planningBook(agent)
    if(request.repair)return repairPlan(agent,request,signal)
    const {after,chapters,manuscriptOnly,archiveDomain}=planningScope(agent,request)
    const continuation=after?prepareContinuation(books,book,after,ctx.get('literaryChat'),{
      storyData:ctx.get('literaryStoryData'),brief:request.brief,manuscriptOnly}):null
    if(request.prepared&&hash(continuation)!==request.prepared.fingerprint)throw Error('准备后规划来源已变化，请重新核对')
    const previous=previousPlan(agent,request,book,continuation,chapters,manuscriptOnly,archiveDomain)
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
      const evidence=carryEvidence(task.artifact.evidence,checks,request.contract.checks,previous.priorRisks)
      const artifact={summary:chosen.premise,alternatives:[chosen],constraints:previous.constraints,
        open_questions:task.artifact.open_questions,evidence}
      const source={...prior,plan:{...prior.plan,previous,authorAnswer:request.authorAnswer,contract:request.contract}}
      const chapters=prior.chapters.map(({number,document_id,version_id})=>({number,document_id,version_id}))
      return {task_id:task.id,revision:request.revision,candidate:true,reused:true,source:{fingerprint:prior.fingerprint,chapters},
        contract:request.contract,basis:planningBasis(source,artifact),metrics:planningMetrics(source,artifact),artifact}
    }
    const source=planningSource(books,book,agent.id,{...request,chapters,continuation,previous,archiveDomain,manuscriptOnly})
    checkSource(source)
    const objective=source.plan.steps.join(' · ')||source.brief
    const source_id=store.source(agent.id,source),operation='chat-plan:'+hash(request.messageId)
    const assignment={role:'planning',objective,inputs:[],source_id,operation,option_count:request.contract?.optionCount??request.optionCount}
    const route={role:'planning',callId:null}
    if(memberRoutes.has(agent))throw Error('请等待本轮成员交接完成')
    memberRoutes.set(agent,route)
    try{
      let analysis
      if(request.analysisFirst&&(source.chapters.length||source.archive_domain)){
        route.role='analysis'
        const review=await runRoutedMember(ctx,agent,{assignment:{
          role:'analysis',source_id,inputs:[],operation:operation+':analysis',
          objective:(request.analysisBrief??'按作者要求分析授权材料')+'。只交与规划有关的依据和未决问题，不替作者选定后续行动。'
        }},signal,route,active,store)
        analysis={task_id:review.id,artifact:review.artifact,passages:review.passages}
        assignment.inputs.push(review.id)
        route.role='planning'
      }
      const result=await runRoutedMember(ctx,agent,{assignment},signal,route,active,store)
      return {task_id:result.id,revision:request.revision,source:result.source,candidate:true,analysis,
        contract:source.plan.contract,metrics:result.metrics,...planningHandoff(source,result.artifact),...result.sections?{sections:result.sections}:{}}
    }catch(error){
      const task=store.tasks(agent.id).find(t=>t.operation===operation)
      throw planningFailure(error,task,source)
    }finally{memberRoutes.delete(agent)}
  }
  function checkedPlanningSource(agent,candidate,notes=[]){
    const task=own(agent,candidate.task_id),source=store.readSource(agent.id,task.source_id)
    if(task.status!=='completed'||task.role!=='planning'||source.plan?.owner!==agent.id||
       source.path!==bookForAgent(books,agent)?.path||source.fingerprint!==candidate.source.fingerprint)throw Error('规划任务已不属于当前作品或本轮会话')
    verifyPlanSource(source,candidate.revision)
    // Recheck the final chapter notes against the same receipts as the
    // plan. Only direct reads and explicitly handed analysis are in scope.
    const protect=source.archive_domain&&notes.length
    const reports=checkReads(task,protect?new Map():undefined)
    if(protect){
      const id=candidate.analysis?.task_id
      const inputs=id&&task.inputs.includes(id)?[own(agent,id)]:[]
      checkReportUse({summary:notes.join('\n')},reports,inputs)
    }
    if(candidate.source.supplement)planningHistory(books,source,candidate.source.supplement)
    return source
  }
  function checkPlan(agent,candidate,notes=[]){
    if(!planningTurns.has(agent))throw Error('规划任务已不属于本轮会话')
    const source=checkedPlanningSource(agent,candidate,notes)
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
  ctx.on('agent/pre-step',async ({agent,messages},next)=>{
    // Skip the empty follow-up when a child can no longer submit.
    if(!messages.length&&agent.session.header.parentSession){
      const task=store.taskForChild(agent.id)
      if(task?.preset&&!task.outline_action){
        if(!['starting','running'].includes(task.status))return {kind:'reject'}
        if(store.memberAtLimit(task.id))throw Error(memberLimitMessage)
      }
    }
    const decision=await next()
    if(decision.kind!=='enter')return decision
    pendingReviews.delete(agent)
    if(decision.messages.some(m=>m.source?.kind==='user')){
      standardReviews.delete(agent)
      registrations.delete(agent)
    }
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
    const ticket=!options.purpose&&registrations.get(agent)
    if(ticket){
      registrations.delete(agent)
      const board=ctx.get('literaryChat')?.read(agent.id).board
      if(!board?.goal&&!board?.beats.some(b=>b.status==='current'&&b.goal)&&
        (!ticket.clarification||!board?.beats.length&&!planningTurns.has(agent)&&!pendingReviews.has(agent)&&
          !refinements.has(agent)&&!memberRoutes.has(agent))&&
        matchesDelivery(ticket,options.messages,agent.session.snapshotEvents())){
        options.signal?.throwIfAborted()
        const book=bookForAgent(books,agent)
        if(ticket.clarification){
          let valid=book?.path===ticket.source.path&&!book.archived&&isNew(agent)
          try{checkRequest(agent,ticket.source.author_request,true)}catch{valid=false}
          if(valid)yield* reviewNotice(ticket.text)
          else yield* next()
          return
        }
        const {source}=ticket,{id,module}=source.outline_target
        let current=false
        try{
          if(!book||book.archived)throw Error('当前作品不可用')
          checkSelection(books,book.path,agent,source,true,outline)
          current=outline().history(book.path,{id,module,limit:1})[0]?.revision===ticket.revision
        }catch{/* Never present old judgments as a new head. */}
        yield* reviewNotice(current?ticket.text:'登记后作品、权限或档案版本已变化，请按当前范围重新核对。')
        return
      }
    }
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
      if(task.outline_action&&task.repeat_errors>=2)throw Error(repeatedOutlineError)
      if(task.outline_action&&task.outline_errors>=memberRequestLimit)throw Error('本轮登记参数已多次校验失败，请先核实范围和原文')
      if(task.summary_sync){
        member({agent})
        if(task.sync_requests>=memberRequestLimit)throw Error(memberLimitMessage)
        const source=store.readSource(task.owner,task.source_id)
        checkSource(source)
        const {step,key,revision}=summaryStep(options,outline(),store,task,source)
        store.update(task.id,{context_read:true,outline_priors:{[key]:revision},
          sync_step:step.tools[0].name,sync_requests:(task.sync_requests??0)+1})
        yield* ctx.llm.stream(step)
        return
      }
      if(itemSync(task)){
        member({agent})
        if(task.verdict_retry&&task.sync_requests>task.verdict_retry)throw Error('独立审查重交后仍未完成，请重新核查')
        if(task.sync_requests>=memberRequestLimit)throw Error(memberLimitMessage)
        const source=store.readSource(task.owner,task.source_id)
        checkSource(source)
        const {prior,plan,key}=syncPrior(task,source)
        const prepare=task.skill_sync?skillRequest:syncRequest
        const request=prepare(options,task,source,plan,{prior,
          reading:task.reading_check?store.task(task.reading_check).audit_scan:undefined,
          gaps:task.outline_action==='propose'?repairTarget(outline(),store,source,task).gaps:undefined,
          snapshot:task.audit_scan?auditSnapshot(task,source):undefined
        })
        store.update(task.id,{context_read:true,outline_priors:{[key]:plan.revision},verdict_fields:verdictFields(request),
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
    const reservation=store.reserve(options),start=performance.now();let usage=null,status='failed',failure='STREAM_CLOSED',finish=null
    if(agent)outlineStops.delete(agent)
    try{
      for await(const chunk of next()){
        telemetry.chunk(chunk)
        if(chunk.type==='usage')usage=chunk.usage
        if(chunk.type==='finish'){
          finish=chunk.reason?.kind
          status=['stop','tool-calls'].includes(finish)?'completed':'failed'
          failure=status==='completed'?null:chunk.reason?.failure?.code??finish??'STREAM_CLOSED'
          if(finish==='stop'&&agent&&(!options.purpose||/^lg-team-(?:belief|skill|summary)-/.test(options.purpose))&&identity.task&&store.task(identity.task)?.outline_round!=null)
            outlineStops.add(agent)
        }
        yield chunk
      }
    }catch(error){if(agent)outlineStops.delete(agent);status='failed';failure=error?.code??error?.name??'STREAM_CLOSED';throw error}
    finally{store.finish(reservation.id,{status,usage,failure,finish,elapsedMs:Math.round(performance.now()-start),telemetry:telemetry.finish()})}
  })
  const bookUsage=createBookUsageReader()
  const service={skillReview:scope=>store.skillReview(scope),beliefReviewKeys:scope=>store.beliefReviewKeys(scope),beliefReview:scope=>store.beliefReview(scope),
    beginPlanning,preparePlanning,plan,checkPlan,planningChapters,planningEvidence,canRecheck,trialRequest,trials,characters,catalog:()=>roles.map(r=>({...r,...config.activation==='registered-book'?{}:presetCatalog().find(p=>p.id===r.id),enabled:true})),overview:options=>store.overview(options),task:id=>store.task(id),store}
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

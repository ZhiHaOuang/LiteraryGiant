import {createHash} from 'node:crypto'
import {chapterNumber} from './chapter-selection.js'
import {planningChecks} from './planning-evidence.js'
export {planningChecks}
export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const hanCount=value=>(value.match(/\p{Script=Han}/gu)??[]).length
export function text(value,label,max=4000){if(typeof value!=='string'||!value.trim()||value.length>max)throw Error(label+'为空或过长');return value}
function strings(value,label,max=16){if(!Array.isArray(value))throw Error(label+'必须提供字符串数组；没有内容用 []，不得省略');if(value.length>max)throw Error(label+'当前 '+value.length+' 项，最多 '+max+' 项，请合并或缩减');value.forEach(v=>text(v,label,2000));return value}
function keys(value,allowed){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('候选含未知字段或格式错误')}
export const planningLimits=Object.freeze({perCheck:4,constraints:8,open_questions:6,beats:8,tradeoffs:6})
const {perCheck}=planningLimits
function validateChecks(checks,source){
  const questions=source.plan?.contract?.checks??[]
  if(!Array.isArray(checks)||checks.length>questions.length*perCheck)throw Error('每个核实问题最多提交 '+perCheck+' 条原文依据')
  const seen=new Set(),counts=new Map()
  for(const e of checks){
    keys(e,['check','chapter','paragraph','quote'])
    if(!Number.isSafeInteger(e.check)||e.check<1||e.check>questions.length)throw Error('核实项序号不在原派单内，保持原题序号')
    const key=JSON.stringify([e.check,e.chapter,e.paragraph,e.quote])
    if(seen.has(key))throw Error('同一核实问题不可重复提交相同引文')
    seen.add(key)
    const count=(counts.get(e.check)??0)+1
    if(count>perCheck)throw Error('核实问题 '+e.check+' 引文过多，保留至多 '+perCheck+' 条，勿改题号')
    counts.set(e.check,count)
    const ch=source.chapters.find(c=>c.number===e.chapter)
    text(e.quote,'核实引文',500)
    if(!ch||!Number.isSafeInteger(e.paragraph)||!ch.paragraphs[e.paragraph-1]?.includes(e.quote))throw Error('核实引文须逐字来自已提供的正文章段')
  }
}

// Keep the original ID, order and text of the first copy. Use the exact same
// independence test for metrics, the author gate and every further attempt.
function independent(alternatives){
  const seen=new Set()
  return alternatives.filter(a=>{
    const key=JSON.stringify([a.premise.trim(),a.beats.map(b=>b.trim())])
    if(seen.has(key))return false
    seen.add(key)
    return true
  })
}

export function missingChoice(source,artifact){
  const {contract,previous,authorAnswer}=source.plan??{}
  if(previous?.selected||authorAnswer||!contract?.deliverables?.some(d=>d.kind==='choice'))return
  const alternatives=independent(artifact.alternatives)
  if(alternatives.length<contract.optionCount)return {...artifact,alternatives}
}
export function choiceNote(draft,count){
  const kept=draft.alternatives.length
  return '已保留 '+kept+' / '+count+' 个独立方案和引文。只提交 alternatives，补 '+(count-kept)+' 个新 ID 的完整方案。不得覆盖已保留方向，只换标题或 ID 不算新方案。'
}
export function patchChoice(draft,patch){
  if(!patch||Object.keys(patch).length!==1||!Array.isArray(patch.alternatives)||!patch.alternatives.length)
    throw Error('补交方案超出本次范围。')
  return {...draft,alternatives:[...draft.alternatives,...patch.alternatives]}
}

function archiveCount(inputs){
  const seen=new Set()
  for(const input of inputs)if(input.role==='analysis'){
    for(const {previous_reviewed,reviewed_ref,...item} of input.artifact.reviewed??[]){
      // The history view and the current view have separate read receipts,
      // but refer to one visible item. Never combine their proof handles.
      seen.add(hash(item))
    }
  }
  return seen.size
}

// A transport receipt closes the member session. It does not certify that all
// deliverables arrived. Count independent proposals, not just different IDs.
export function planningMetrics(source,artifact,task,inputs=[]){
  const contract=source.plan?.contract
  if(!contract)return null
  const received=independent(artifact.alternatives).length,expected=contract.optionCount
  // The archive route cannot submit prose citations. Count only references
  // resolved by the host or actual lookups, never the planner's claims.
  const archive=source.archive_domain&&!source.chapters.length?{
    domain:source.archive_domain,
    cited:archiveCount(inputs),
    hit:!!task?.story_reads?.some(r=>r.items>0)
  }:null
  const checks=archive?0:contract.checks.length
  const checked=archive?0:planningChecks(source,artifact).filter(c=>c.citations.length&&!c.missingChapter&&!c.issue).length
  const missing=source.narrative&&!source.narrative.anchorAvailable?source.narrative.after:null
  const tradeoffs=artifact.alternatives.every(a=>a.tradeoffs.length>0)
  const partial=received<expected||expected>1&&!tradeoffs||checked<checks||archive&&!archive.cited&&!archive.hit
  return {expected,received,tradeoffs,checked,checks,missing,...archive&&{archive},status:received<expected?'partial':missing?'missing':partial?'partial':'completed'}
}
// A scene can recall any earlier chapter. Object only when the proposal
// labels both its title and repeated beat headings as a different chapter.
function checkArchiveDestination(source,alternative){
  if(!source.archive_domain||!source.next_chapter)return
  const heading=s=>{
    const match=/^\s*第\s*([0-9零〇一二两三四五六七八九十百千]+)\s*章(?:前|内)?\s*[：:·]/u.exec(s)
    return match&&chapterNumber(match[1])
  }
  const title=heading(alternative.title)
  if(!title||title===source.next_chapter)return
  const steps=alternative.beats.map(heading).filter(Boolean)
  if(steps.length>=2&&steps.every(n=>n===title))
    throw Error('标题与多个步骤定位到第 '+title+' 章，本次规划目标是第 '+source.next_chapter+' 章。保留档案中的历史章号，校正场景位置后重交。')
}

export function validateArtifact(role,value,source,optionCount=1,closedCheck=false,drafts=new Map(),references=new Map()){
  if(Buffer.byteLength(JSON.stringify(value)??'')>80000)throw Error('候选超过 80 KB')
  text(value?.summary,'摘要',2000)
  if(role==='planning'&&Array.isArray(value.alternatives))for(const a of value.alternatives){const missing=['id','title','premise','beats','tradeoffs'].filter(k=>a?.[k]===undefined);if(missing.length)throw Error('每个方案缺少字段：'+missing.join('、')+'；请重交完整对象，不能只交修改的字段')}
  if(role==='analysis'){
    keys(value,['summary','findings','unknowns'])
    const minimum=closedCheck||source.archive_domain&&value.unknowns?.length?0:1
    if(!Array.isArray(value.findings)||value.findings.length<minimum||value.findings.length>8)throw Error('分析需 '+minimum+'—8 项发现')
    const cited=new Map()
    for(const f of value.findings){
      keys(f,['kind','category','claim','evidence']);text(f.claim,'判断',2000)
      if(!['observation','inference'].includes(f.kind)||!['plot','character','knowledge','world','reader','thread','style'].includes(f.category))throw Error('分析类型无效')
      if(!Array.isArray(f.evidence)||!f.evidence.length||f.evidence.length>4)throw Error('每项发现需要 1—4 处证据')
      for(const e of f.evidence){
        if(e?.reviewed_ref!==undefined){
          keys(e,['reviewed_ref'])
          const item=references.get(e.reviewed_ref)
          if(closedCheck||!item||item.source!=='reviewed_main'||item.reviewed_ref!==e.reviewed_ref)
            throw Error('只能引用当前分析任务实际读到的已审档案编号，正文证据须另列逐字引文')
          cited.set(e.reviewed_ref,item)
          continue
        }
        const draft=e?.candidate_task_id!==undefined
        keys(e,[draft?'candidate_task_id':'chapter','paragraph','quote']);text(e.quote,'引文',500)
        const ch=draft?drafts.get(e.candidate_task_id):source.chapters.find(c=>c.number===e.chapter)
        if(!ch&&!draft&&source.archive_domain&&!source.chapters.length)
          throw Error('本轮只查已审档案，章段号只供定位，不可用作正文引文。请用本成员查询返回的 {"reviewed_ref":"实际编号"}，没有依据的留在 unknowns。')
        if(!ch)throw Error(draft?'只能引用本任务已读取的上游写作候选':'引文章号超出授权范围；可用章号：'+source.chapters.map(c=>c.number).join('、'))
        const label=draft?'候选正文':'第 '+e.chapter+' 章'
        if(!Number.isInteger(e.paragraph)||e.paragraph<1||e.paragraph>ch.paragraphs.length)throw Error(label+'段落号无效；可用 1—'+ch.paragraphs.length)
        if(!ch.paragraphs[e.paragraph-1].includes(e.quote))throw Error('引文不在授权段落中：'+label+'第 '+e.paragraph+' 段，需逐字引用，请重新读取该段；错误引文：'+e.quote.slice(0,100))
      }
    }
    strings(value.unknowns,'未知')
    if(cited.size){
      // Attach only cited items, once, after validating all member-supplied keys.
      const reviewed=[...cited.values()]
      if(Buffer.byteLength(JSON.stringify(reviewed))>8192)throw Error('档案依据超过 8 KiB，请只引用直接支持判断的事项')
      value={...value,reviewed}
    }
  }else if(role==='planning'){
    const contract=source.plan?.contract
    keys(value,['summary','alternatives','constraints','open_questions',...(contract?['evidence']:[])])
    if(contract&&optionCount!==contract.optionCount)throw Error('实际派单数量与 Main 契约不符')
    if(!Array.isArray(value.alternatives)||value.alternatives.length<1||value.alternatives.length>optionCount||!contract&&value.alternatives.length!==optionCount)throw Error('本任务必须提交 '+optionCount+' 个方案')
    if(value.evidence!==undefined)validateChecks(value.evidence,source)
    strings(value.constraints,'约束',planningLimits.constraints);strings(value.open_questions,'待决问题',planningLimits.open_questions)
    const ids=new Set()
    for(const a of value.alternatives){keys(a,['id','title','premise','beats','tradeoffs']);for(const k of ['id','title','premise'])text(a[k],k,2000)
      if(ids.has(a.id))throw Error('方案 ID 重复');ids.add(a.id);strings(a.beats,'场景步骤',planningLimits.beats);if(!a.beats.length)throw Error('方案缺少步骤');strings(a.tradeoffs,'取舍',planningLimits.tradeoffs)
      checkArchiveDestination(source,a)
    }
  }else if(role==='writing'){
    keys(value,['summary','text','checks','open_questions']);text(value.text,'正文',24000);strings(value.checks,'检查');strings(value.open_questions,'待决问题')
    const n=hanCount(value.text),min=source.constraints?.min_han??0,max=source.constraints?.max_han??20000
    if(n<min||n>max)throw Error(`正文实测 ${n} 汉字，要求 ${min}—${max}；标点、数字、空白不计入。请修改正文再提交，不要只改自报字数。`)
  }else throw Error('未知职责')
  return JSON.parse(JSON.stringify(value))
}
export const objectSchema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const str={type:'string'},list={type:'array',items:str},location={paragraph:{type:'integer'},quote:str}
const evidence={anyOf:[
  objectSchema({chapter:{type:'integer'},...location}),
  objectSchema({candidate_task_id:{type:'string',description:'只用已传入的写作任务 ID，按候选正文非空行从 1 计段。'},...location}),
]}
export const artifactSchemas={
  analysis:objectSchema({summary:str,findings:{type:'array',items:objectSchema({kind:{type:'string',enum:['observation','inference']},category:{type:'string',enum:['plot','character','knowledge','world','reader','thread','style']},claim:str,evidence:{type:'array',items:evidence}})},unknowns:list}),
  planning:objectSchema({summary:str,alternatives:{type:'array',items:objectSchema({id:str,title:str,premise:str,beats:list,tradeoffs:list})},constraints:list,open_questions:list}),
  writing:objectSchema({summary:str,text:str,checks:list,open_questions:list}),
}
artifactSchemas.planning.properties.evidence={type:'array',maxItems:6*perCheck,description:'仅在 source.plan.contract.checks 非空时填写。同一题允许 1—4 处不同引文，沿用原题号。不能核实的在 open_questions 保留题号。',items:objectSchema({check:{type:'integer',minimum:1,description:'核实问题序号，从 1 开始'},chapter:{type:'integer'},...location})}

// The member chooses the evidence. The host copies the exact bounded
// paragraph from the same immutable snapshot that the member read.
// Never replace a supplied quote, or infer an address from prose.
export function resolvePlanningEvidence(value,source){
  if(!Array.isArray(value?.evidence))return value
  return {...value,evidence:value.evidence.map(e=>{
    if(!e||typeof e!=='object'||Array.isArray(e)||Object.hasOwn(e,'quote')||
      !Number.isSafeInteger(e.chapter)||!Number.isSafeInteger(e.paragraph)||e.paragraph<1)return e
    const quote=source.chapters.find(c=>c.number===e.chapter)?.paragraphs[e.paragraph-1]
    return typeof quote==='string'&&quote.length<=500?{...e,quote}:e
  })}
}

// When only the proposal shape is rejected, retain addresses, not rejected
// prose. Bind even a short excerpt to its exact text and assignment.
const evidenceKey=(task,source,rows)=>hash([task.id,task.owner,task.child,task.source_id,
  source.fingerprint,source.plan.contract.checks,rows.map(r=>[r.check,r.chapter,r.paragraph,r.quote])])
export function retainEvidence(task,source,rows){
  if(!Array.isArray(rows)||!rows.length||!source.fingerprint)return
  try{validateChecks(rows,source)}catch{return}
  const spans=rows.map(({check,chapter,paragraph,quote})=>{
    const start=source.chapters.find(c=>c.number===chapter).paragraphs[paragraph-1].indexOf(quote)
    return {check,chapter,paragraph,start,end:start+quote.length}
  })
  return {spans,key:evidenceKey(task,source,rows)}
}
export function restoreEvidence(task,source,value){
  const saved=task.savedEvidence
  if(!saved||!value||typeof value!=='object'||Array.isArray(value)||Object.hasOwn(value,'evidence'))return value
  const rows=saved.spans.map(({check,chapter,paragraph,start,end})=>{
    const quote=source.chapters.find(c=>c.number===chapter)?.paragraphs[paragraph-1]?.slice(start,end)
    return {check,chapter,paragraph,quote}
  })
  if(evidenceKey(task,source,rows)!==saved.key)throw Error('暂存引文与当前任务或来源不符，请重新提交 evidence。')
  return {...value,evidence:rows}
}

// Agent-scoped projections. Never mutate a global registration shared by
// parallel members, and always validate the original frozen source at submit.
export function archiveAnalysisParameters(){
  const params=structuredClone(artifactSchemas.analysis)
  params.properties.findings.items.properties.evidence.items.anyOf.push(
    objectSchema({reviewed_ref:{type:'string',description:'只证明档案记载，编号取自自己本次 lg_story_lookup 的 reviewed_main。不能证明正文或当前事实。'}}))
  return params
}

export function planningParameters(source,count,correction,choice){
  const params=structuredClone(artifactSchemas.planning)
  const {alternatives,evidence}=params.properties
  for(const field of ['constraints','open_questions']){
    params.properties[field]={...params.properties[field],maxItems:planningLimits[field]}
  }
  const fields=alternatives.items.properties
  for(const field of ['beats','tradeoffs'])fields[field]={...fields[field],maxItems:planningLimits[field]}
  if(choice){
    Object.assign(alternatives,{minItems:1,maxItems:count-choice.alternatives.length,description:choiceNote(choice,count)})
    return objectSchema({alternatives})
  }
  const numbers=source.chapters.map(c=>c.number)
  const checks=source.plan.contract.checks.length
  Object.assign(alternatives,{minItems:1,maxItems:count,
    description:'本次目标 '+count+' 个独立方案，每个都含 tradeoffs。章号、场景与阶段放在同一方案的 beats 中。'})
  evidence.maxItems=numbers.length?checks*perCheck:0
  if(checks&&numbers.length){
    const fields=evidence.items.properties
    fields.check.maximum=checks
    fields.chapter.enum=numbers
    fields.paragraph.minimum=1
    evidence.items.required=evidence.items.required.filter(field=>field!=='quote')
    if(numbers.length&&source.chapters.some(c=>c.paragraphs?.some(p=>p.length>500)))
      fields.quote={...fields.quote,maxLength:500,description:'仅当所选段超过 500 字时，填入该段直接相关的逐字短引。'}
    else delete fields.quote
    evidence.description='每项只填 check、chapter、paragraph，系统取回整段，仅超长段另填原句。只引用 source.chapters 中第 '+numbers.join('、')+' 章的原句，每题最多 '+perCheck+' 处。问章首、章末就引用该章最前或最后约五分之一的段落（至多六段），覆盖所问人物、行动和条件，不能只看同章或人名。历史记录、缺章和旧规划只能作为线索，无法核实的题列入 open_questions。'
  }else evidence.description='本次没有可直接引用的正文章段或核实问题，请留空。'
  if(correction){
    const scope=correction.checks
    evidence.maxItems=numbers.length?scope.length*perCheck:0
    if(scope.length)evidence.items.properties.check.enum=scope
    evidence.description=correctionNote(correction)+' 每题最多 '+perCheck+' 条。只选已给正文的 check、chapter、paragraph，系统取回整段，仅超长段另填原句。'
    return objectSchema({evidence})
  }
  return params
}

// Lock valid proposals only if removing the evidence alone restores a valid
// submission. Each valid question keeps its exact citations across repairs.
export function evidenceDraft(value,source,count){
  if(!source.plan?.contract||value?.evidence===undefined)return
  let base
  try{base=validateArtifact('planning',{...value,evidence:[]},source,count)}catch{return}
  const groups=new Map()
  if(Array.isArray(value.evidence))for(const entry of value.evidence){
    const n=entry?.check
    if(!groups.has(n))groups.set(n,[])
    groups.get(n).push(entry)
  }
  const checks=[]
  for(const [n,rows] of groups){
    try{validateChecks(rows,source);base.evidence.push(...structuredClone(rows))}
    catch{if(Number.isSafeInteger(n)&&n>0&&n<=source.plan.contract.checks.length)checks.push(n)}
  }
  if(!checks.length)source.plan.contract.checks.forEach((_,i)=>{if(!groups.has(i+1))checks.push(i+1)})
  return {base,checks}
}

export function correctionNote({checks}){
  const target=checks.length?'只提交第 '+checks.join('、')+' 题修正后的 evidence 数组，保持原题号，无依据用 []':'只提交 evidence 空数组，移除越界引用'
  return '原方案和有效引文已暂存。'+target+'。勿重交方案或其他题。'
}

export function patchEvidence(correction,patch){
  if(!patch||Object.keys(patch).length!==1||!Array.isArray(patch.evidence)||
    patch.evidence.some(e=>!correction.checks.includes(e?.check)))throw Error('引文修正超出本次范围。')
  return {...correction.base,evidence:[...correction.base.evidence,...patch.evidence]}
}

// Report independent shape and scope mistakes together. Never echo rejected
// prose or quote text into errors. Strict validation still decides acceptance.
export function planningFeedback(value,source,count){
  const notes=[],options=value?.alternatives
  if(!Array.isArray(options)||!options.length||options.length>count)notes.push('本次只交 '+count+' 个方向，分章和阶段都放入 beats')
  if(Array.isArray(options)&&options.some(a=>!Array.isArray(a?.tradeoffs)))notes.push('每个方向须有 tradeoffs 数组')
  for(const [key,title] of [['constraints','约束'],['open_questions','待决问题']]){
    if(value?.[key]?.length>planningLimits[key])notes.push(title+'当前 '+value[key].length+' 项，最多 '+planningLimits[key]+' 项，请合并或缩减')
  }
  if(Array.isArray(value?.evidence)){
    const counts=new Map()
    for(const e of value.evidence)if(Number.isSafeInteger(e?.check))counts.set(e.check,(counts.get(e.check)??0)+1)
    for(const [n,k] of counts)if(k>perCheck)notes.push('核实问题 '+n+' 引文 '+k+' 条，保留至多 '+perCheck+' 条，勿改题号')
    const chapters=new Map(source.chapters.map(c=>[c.number,c.paragraphs]))
    const bad=new Set()
    for(const e of value.evidence){
      if(!Number.isInteger(e?.chapter)||!chapters.has(e.chapter)){
        bad.add(Number.isSafeInteger(e?.chapter)?e.chapter:'未知')
      }else if(!Number.isInteger(e.paragraph)||!e.quote||!chapters.get(e.chapter)[e.paragraph-1]?.includes(e.quote)){
        notes.push('核对第 '+e.chapter+' 章的段号与连续原句')
      }
    }
    if(bad.size)notes.push('第 '+[...bad].slice(0,8).join('、')+' 章没有提供正文。'+
      (chapters.size?'只可引用第 '+[...chapters.keys()].join('、')+' 章。':'')+
      '移除这些引文，历史资料或待核实问题列入 open_questions，不要更换章号冒充原文')
  }
  return [...new Set(notes)].join('。')
}

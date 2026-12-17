import {createHash} from 'node:crypto'
import {chapterNumber} from './chapter-selection.js'
export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const hanCount=value=>(value.match(/\p{Script=Han}/gu)??[]).length
export function text(value,label,max=4000){if(typeof value!=='string'||!value.trim()||value.length>max)throw Error(label+'为空或过长');return value}
function strings(value,label,max=16){if(!Array.isArray(value))throw Error(label+'必须提供字符串数组；没有内容用 []，不得省略');if(value.length>max)throw Error(label+'当前 '+value.length+' 项，最多 '+max+' 项，请合并或缩减');value.forEach(v=>text(v,label,2000));return value}
function keys(value,allowed){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('候选含未知字段或格式错误')}
const perCheck=4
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

// Keep every valid quote as context, but a different chapter alone cannot
// fulfil a request about the text or ending of a specific chapter. A timeline
// boundary ("第 N 章之后") is not itself a request for a quote from N.
export function planningChecks(source,artifact){
  const evidence=artifact.evidence??[]
  return (source.plan?.contract?.checks??[]).map((question,i)=>{
    const citations=evidence.filter(e=>e.check===i+1)
    const targets=[...question.matchAll(/第\s*([\d零〇一二两三四五六七八九十百千]+)\s*章\s*(?:的\s*)?(?:中|内|开头|结尾|开场|末尾|末段|原文|正文)/gu)]
    const target=targets.length===1?chapterNumber(targets[0][1]):null
    return {question,citations,...target&&!citations.some(e=>e.chapter===target)?{missingChapter:target}:{}}
  })
}

// A transport receipt closes the member session. It does not certify that all
// deliverables arrived. Count independent proposals, not just different IDs.
export function planningMetrics(source,artifact){
  const contract=source.plan?.contract
  if(!contract)return null
  const unique=new Set(artifact.alternatives.map(a=>JSON.stringify([a.premise.trim(),a.beats.map(b=>b.trim())])))
  const received=unique.size,expected=contract.optionCount
  const checks=contract.checks.length
  const checked=planningChecks(source,artifact).filter(c=>c.citations.length&&!c.missingChapter).length
  const missing=source.narrative&&!source.narrative.anchorAvailable?source.narrative.after:null
  const tradeoffs=artifact.alternatives.every(a=>a.tradeoffs.length>0)
  const partial=received<expected||expected>1&&!tradeoffs||checked<checks
  return {expected,received,tradeoffs,checked,checks,missing,status:received<expected?'partial':missing?'missing':partial?'partial':'completed'}
}
export function validateArtifact(role,value,source,optionCount=1,closedCheck=false,drafts=new Map()){
  if(Buffer.byteLength(JSON.stringify(value)??'')>80000)throw Error('候选超过 80 KB')
  text(value?.summary,'摘要',2000)
  if(role==='planning'&&Array.isArray(value.alternatives))for(const a of value.alternatives){const missing=['id','title','premise','beats','tradeoffs'].filter(k=>a?.[k]===undefined);if(missing.length)throw Error('每个方案缺少字段：'+missing.join('、')+'；请重交完整对象，不能只交修改的字段')}
  if(role==='analysis'){
    keys(value,['summary','findings','unknowns'])
    const minimum=closedCheck?0:1
    if(!Array.isArray(value.findings)||value.findings.length<minimum||value.findings.length>8)throw Error('分析需 '+minimum+'—8 项发现')
    for(const f of value.findings){
      keys(f,['kind','category','claim','evidence']);text(f.claim,'判断',2000)
      if(!['observation','inference'].includes(f.kind)||!['plot','character','knowledge','world','reader','thread','style'].includes(f.category))throw Error('分析类型无效')
      if(!Array.isArray(f.evidence)||!f.evidence.length||f.evidence.length>4)throw Error('每项发现需要 1—4 处证据')
      for(const e of f.evidence){
        const draft=e?.candidate_task_id!==undefined
        keys(e,[draft?'candidate_task_id':'chapter','paragraph','quote']);text(e.quote,'引文',500)
        const ch=draft?drafts.get(e.candidate_task_id):source.chapters.find(c=>c.number===e.chapter)
        if(!ch)throw Error(draft?'只能引用本任务已读取的上游写作候选':'引文章号超出授权范围；可用章号：'+source.chapters.map(c=>c.number).join('、'))
        const label=draft?'候选正文':'第 '+e.chapter+' 章'
        if(!Number.isInteger(e.paragraph)||e.paragraph<1||e.paragraph>ch.paragraphs.length)throw Error(label+'段落号无效；可用 1—'+ch.paragraphs.length)
        if(!ch.paragraphs[e.paragraph-1].includes(e.quote))throw Error('引文不在授权段落中：'+label+'第 '+e.paragraph+' 段，需逐字引用，请重新读取该段；错误引文：'+e.quote.slice(0,100))
      }
    }
    strings(value.unknowns,'未知')
  }else if(role==='planning'){
    const contract=source.plan?.contract
    keys(value,['summary','alternatives','constraints','open_questions',...(contract?['evidence']:[])])
    if(contract&&optionCount!==contract.optionCount)throw Error('实际派单数量与 Main 契约不符')
    if(!Array.isArray(value.alternatives)||value.alternatives.length<1||value.alternatives.length>optionCount||!contract&&value.alternatives.length!==optionCount)throw Error('本任务必须提交 '+optionCount+' 个方案')
    if(value.evidence!==undefined)validateChecks(value.evidence,source)
    strings(value.constraints,'约束',8);strings(value.open_questions,'待决问题',6)
    const ids=new Set()
    for(const a of value.alternatives){keys(a,['id','title','premise','beats','tradeoffs']);for(const k of ['id','title','premise'])text(a[k],k,2000)
      if(ids.has(a.id))throw Error('方案 ID 重复');ids.add(a.id);strings(a.beats,'场景步骤',8);if(!a.beats.length)throw Error('方案缺少步骤');strings(a.tradeoffs,'取舍',6)}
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

// Agent-scoped projections. Never mutate a global registration shared by
// parallel members, and always validate the original frozen source at submit.
export function planningParameters(source,count){
  const params=structuredClone(artifactSchemas.planning)
  const {alternatives,evidence}=params.properties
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
    fields.quote.maxLength=500
    evidence.description='只引用 source.chapters 中第 '+numbers.join('、')+' 章的原句，每题最多 '+perCheck+' 处。历史记录、缺章和旧规划只能作为线索，无法核实的题列入 open_questions。'
  }else evidence.description='本次没有可直接引用的正文章段或核实问题，请留空。'
  return params
}

// Report independent shape and scope mistakes together. Never echo rejected
// prose or quote text into errors. Strict validation still decides acceptance.
export function planningFeedback(value,source,count){
  const notes=[],options=value?.alternatives
  if(!Array.isArray(options)||!options.length||options.length>count)notes.push('本次只交 '+count+' 个方向，分章和阶段都放入 beats')
  if(Array.isArray(options)&&options.some(a=>!Array.isArray(a?.tradeoffs)))notes.push('每个方向须有 tradeoffs 数组')
  if(Array.isArray(value?.evidence)){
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

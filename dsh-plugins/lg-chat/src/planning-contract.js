const kinds=['evidence','options','choice','outline','cards']
export const contractSchema={type:'object',additionalProperties:false,required:['optionCount','checks','stepKinds'],properties:{
  optionCount:{type:'integer',minimum:1,maximum:3,description:'互斥的剧情方案数，不是章数、阶段数或核对项数。'},
  checks:{type:'array',maxItems:6,items:{type:'string',minLength:1,maxLength:120},description:'需要用原文核实的具体问题。无原文核实要求时为 []。'},
  stepKinds:{type:'array',minItems:2,maxItems:6,items:{type:'string',enum:kinds},description:'与 titles 一一对应：原文核对、候选比较、作者选择、情节安排、写入章卡。'}
}}

const count=n=>({一:1,二:2,两:2,三:3})[n]||Number(n)
export function optionRange(text){
  const match=text.match(/(?<![\d零一二两三四五六七八九十百])([123一二两三])(?:\s*[至到—–~～-]\s*([123一二两三]))?\s*(?:个|种|套|份|版|条)?\s*(?:不同的?)?(?:情节|剧情|故事|后续|主线)?(?:候选|方案|规划(?!章)|方向|路线|走向|备选|情节线)/u)
  if(match)return {min:count(match[1]),max:count(match[2]??match[1])}
}
function inferKind(title){
  if(/作者(?:的)?(?:取舍|选择|确认|决定|答复)|等(?:待)?(?:你|您)|由你选/u.test(title))return 'choice'
  if(/候选|方案|备选|走向|取舍|代价/u.test(title))return 'options'
  if(/核对|核实|查证|盘点|梳理.*(?:已有|前文|伏笔)|已立|回顾.*正文/u.test(title))return 'evidence'
  return 'outline'
}
function cardRequirement(title,brief=''){
  // Recognise only a delivery target, never a chapter range mentioned for reading.
  const promised=brief.match(/(?:规划|安排|拆分|设计|写出|整理)(?:一下|好)?\s*(第?\s*\d{1,6}\s*章?\s*[至到—–~～-]\s*第?\s*\d{1,6}\s*章)/u)?.[1]
  const range=(promised??title).match(/第?\s*(\d{1,6})\s*章?\s*[至到—–~～-]\s*第?\s*(\d{1,6})\s*章/u)
  if(range&&+range[1]>0&&+range[2]>=+range[1])return {from:+range[1],to:+range[2],total:+range[2]-range[1]+1}
  const chapter=title.match(/第\s*(\d{1,6})\s*章\s*的?\s*(?:章?卡|细纲)/u)
  if(chapter)return {from:+chapter[1],to:+chapter[1],total:1}
  const total=(title+'\n'+brief).match(/(?:拆成|规划成|分成|拆为|写出|整理|交付)\s*(\d{1,3}|[一二两三四五六七八九十])\s*章(?!后)/u)?.[1]
  if(total)return {total:({四:4,五:5,六:6,七:7,八:8,九:9,十:10})[total]||count(total)}
}
export function validContract(value,titles){
  return value&&Object.keys(value).every(k=>Object.hasOwn(contractSchema.properties,k))&&
    Number.isInteger(value.optionCount)&&value.optionCount>=1&&value.optionCount<=3&&
    Array.isArray(value.checks)&&value.checks.length<=6&&value.checks.every(q=>typeof q==='string'&&q.trim()&&q.length<=120)&&
    Array.isArray(value.stepKinds)&&value.stepKinds.length===titles.length&&value.stepKinds.every(k=>kinds.includes(k))&&value.stepKinds.at(-1)==='cards'
}

// Preserve Main's exact text alongside machine-checkable deliverable types.
// Older providers send only titles. A range is a promise, never a fallback to one.
export function planningContract(intent,titles,proposal){
  if(proposal!==undefined&&!validContract(proposal,titles))throw Error('派单需明确 1—3 个方案、待核实问题及每步交付类型，最后一步写卡。')
  const range=intent.optionRange??optionRange(titles.join('\n'))
  const chosen=proposal?.optionCount??intent.optionCount
  const optionCount=range&&(chosen<range.min||chosen>range.max)?range.max:chosen
  const deliverables=titles.map((title,i)=>({title,kind:proposal?.stepKinds[i]??(i===titles.length-1?'cards':inferKind(title))}))
  const checks=proposal?.checks.length?proposal.checks:deliverables.filter(d=>d.kind==='evidence').map(d=>d.title)
  // A short click continues the original card scope. A fresh free-text
  // assignment can set a different one.
  const cards=(intent.resume?.optionId&&intent.resume.assignment?.cards)||cardRequirement(titles.at(-1),intent.brief)
  return {optionCount,checks:[...new Set(checks.map(q=>q.trim()))],deliverables,...cards?{cards}:{}}
}

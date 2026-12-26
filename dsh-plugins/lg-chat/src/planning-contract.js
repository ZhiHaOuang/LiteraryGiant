const kinds=['evidence','options','choice','outline','cards']
export const contractSchema={type:'object',additionalProperties:false,required:['optionCount','checks','stepKinds'],properties:{
  optionCount:{type:'integer',minimum:1,maximum:3,description:'互斥的剧情方案数，不是章数、阶段数或核对项数。'},
  cardRange:{type:'object',additionalProperties:false,required:['from','to'],description:'仅在已明确本轮章卡起止章时填写，最多 120 章。阅读范围不填在这里。',properties:{
    from:{type:'integer',minimum:1},to:{type:'integer',minimum:1}
  }},
  checks:{type:'array',maxItems:6,items:{type:'string',minLength:1,maxLength:120},description:'需要用原文核实的具体问题。无原文核实要求时为 []。'},
  stepKinds:{type:'array',minItems:2,maxItems:6,items:{type:'string',enum:kinds},description:'与 titles 一一对应：原文核对、候选比较、作者选择、情节安排、写入章卡。'}
}}

// Expose this decision only after the host has verified a selected branch.
export const selectedContractSchema={...contractSchema,properties:{...contractSchema.properties,
  selection:{type:'string',enum:['expand','refine'],description:'展开已选方案用 expand，需要规划成员复核新问题或调整走向用 refine。'}
}}

const numbers='零一二三四五六七八九'
export function chapterNumber(label){
  if(/^\d+$/u.test(label))return Number(label)
  const s=label.replaceAll('两','二').replaceAll('〇','零')
  if(!/[十百千]/u.test(s))return Number([...s].map(c=>numbers.indexOf(c)).join(''))
  let n=0,last=0
  for(const c of s){
    const unit={十:10,百:100,千:1000}[c]
    if(unit){n+=(last||1)*unit;last=0}
    else last=numbers.indexOf(c)
  }
  return n+last
}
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
function cardCount(text){
  const match=text.match(/(?:拆成|规划成|分成|拆为|写出|写入|拟定|暂拟|整理|交付|安排|规划)\s*(?:后续|接下来)?\s*(\d{1,3}|[一二两三四五六七八九十百零]{1,5})\s*张?\s*章(?![之以]?[后前]|[至到—–~～-])/u)
  return match&&chapterNumber(match[1])
}
function cardRequirement(title,brief='',declared,after){
  // Recognise only a delivery target, never a chapter range mentioned for reading.
  const promised=brief.match(/(?:规划|安排|拆分|设计|写出|整理)(?:一下|好)?\s*(第?\s*[\d零〇一二两三四五六七八九十百千]{1,8}\s*章?\s*[至到—–~～-]\s*第?\s*[\d零〇一二两三四五六七八九十百千]{1,8}\s*章)/u)?.[1]
  const requested=cardCount(brief)
  const continuation=Number.isSafeInteger(after)&&after>0
  if(!promised&&requested&&continuation)return {from:after+1,to:after+requested,total:requested}
  if(!promised&&declared){
    const total=declared.to-declared.from+1
    if(requested&&requested!==total)return {total:requested}
    return {...declared,total}
  }
  const range=(promised??title).match(/第?\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*章?\s*[至到—–~～-]\s*第?\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*章/u)
  if(range){
    const from=chapterNumber(range[1]),to=chapterNumber(range[2])
    if(from>0&&to>=from)return {from,to,total:to-from+1}
  }
  const chapter=title.match(/第\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*章\s*的?\s*(?:章?卡|细纲)/u)
  if(chapter){
    const from=chapterNumber(chapter[1])
    if(from>0)return {from,to:from,total:1}
  }
  const total=requested||cardCount(title)
  if(total)return continuation?{from:after+1,to:after+total,total}:{total}
}
function validRange(range){
  return range===undefined||range&&Object.keys(range).length===2&&Number.isSafeInteger(range.from)&&
    Number.isSafeInteger(range.to)&&range.from>=1&&range.to>=range.from&&range.to-range.from<120
}
export function validContract(value,titles){
  return value&&validRange(value.cardRange)&&Object.keys(value).every(k=>Object.hasOwn(selectedContractSchema.properties,k))&&
    (value.selection===undefined||selectedContractSchema.properties.selection.enum.includes(value.selection))&&
    Number.isInteger(value.optionCount)&&value.optionCount>=1&&value.optionCount<=3&&
    Array.isArray(value.checks)&&value.checks.length<=6&&value.checks.every(q=>typeof q==='string'&&q.trim()&&q.length<=120)&&
    Array.isArray(value.stepKinds)&&value.stepKinds.length===titles.length&&value.stepKinds.every(k=>kinds.includes(k))&&value.stepKinds.at(-1)==='cards'
}

// If a clicked proposal itself defines a contiguous continuation, carry its
// stated span into drafting. Ignore stray numbers, examples and gapped lists.
export function selectedScope(intent){
  if(!intent?.resume?.optionId)return
  const cards=intent.resume.assignment?.cards
  const {selection,after}=intent.prepared??{}
  if(selection?.id!==intent.resume.optionId||!after||!selection.beats?.length)return cards
  // The user's stated range wins. A range guessed by Main for an open
  // question must not extend a shorter, numbered option past its ending.
  const requested=cardRequirement('',intent.resume.assignment?.brief,undefined,after)
  if(requested?.from)return requested
  return numberedScope(selection.beats,after)??cards
}

function numberedScope(beats,after){
  const from=after+1
  let next=from
  for(const beat of beats){
    const tags=[...beat.matchAll(/(?:^|[；;。\n])\s*(?:[-*•]\s*)?第?\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*(?:章?\s*[-—–~～至到]\s*第?\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*)?章/gu)]
    if(!tags.length||tags[0].index!==0)return
    let through=0
    for(const m of tags){
      const tail=beat.slice(m.index+m[0].length).trimStart()
      if(/^(?:[之以]?[后前]|若|假如|缺失|未读)/u.test(tail))return
      const start=chapterNumber(m[1]),end=chapterNumber(m[2]??m[1])
      // A ranged heading may contain a list of scenes within that range.
      if(through&&start>=through.from&&end<=through.to&&start<=end)continue
      if(start!==next||end<start||end-from>=120)return
      through={from:start,to:end}
      next=end+1
    }
  }
  return {from,to:next-1,total:next-from}
}

// A free reply is not a clicked alternative. Only an explicit, complete
// numbered plan supplied by the author can bind a new candidate to this
// continuation. Keep premise, trade-offs and beats verbatim.
export function authoredSelection(answer,after){
  if(!Number.isSafeInteger(after)||after<1||typeof answer!=='string'||answer.length>1200)return
  const [heading,preface,...rows]=answer.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
  const title=heading?.match(/^(?:选用|采用)方案《([^《》]{1,80})》$/u)?.[1]?.trim()
  const premise=preface?.match(/^前提[：:]\s*(.+)$/u)?.[1]?.trim()
  if(!title||!premise)return
  const beats=[],tradeoffs=[]
  for(const line of rows){
    const tradeoff=line.match(/^取舍[：:]\s*(.+)$/u)?.[1]?.trim()
    if(tradeoff)tradeoffs.push(tradeoff)
    else if(!tradeoffs.length&&/^第\d{1,4}(?:章?[-—–~～至到]第?\d{1,4})?章[\s：:]+[^\s：:]/u.test(line))beats.push(line)
    else return
  }
  if(!beats.length||beats.length>8||tradeoffs.length>6||!numberedScope(beats,after))return
  return {id:'author-plan',title,premise,beats,tradeoffs}
}

// Preserve Main's exact text alongside machine-checkable deliverable types.
// Older providers send only titles. A range is a promise, never a fallback to one.
export function planningContract(intent,titles,proposal){
  if(proposal!==undefined&&!validContract(proposal,titles))throw Error('派单需明确 1—3 个方案、待核实问题及每步交付类型，最后一步写卡。')
  const range=intent.optionRange??optionRange(titles.join('\n'))
  const chosen=proposal?.optionCount??intent.optionCount
  const optionCount=range&&(chosen<range.min||chosen>range.max)?range.max:chosen
  const deliverables=titles.map((title,i)=>({title,kind:proposal?.stepKinds[i]??(i===titles.length-1?'cards':inferKind(title))}))
  if(intent.reopen&&intent.resume?.optionId)for(const d of deliverables){
    if(d.kind==='options'||d.kind==='choice')d.kind='outline'
  }
  const checks=proposal?.checks.length?proposal.checks:deliverables.filter(d=>d.kind==='evidence').map(d=>d.title)
  // A short click continues the original card scope. A fresh free-text
  // assignment can set a different one.
  const cards=selectedScope(intent)||cardRequirement(titles.at(-1),intent.brief,proposal?.cardRange,intent.prepared?.after)
  const result={optionCount,checks:[...new Set(checks.map(q=>q.trim()))],deliverables,...cards?{cards}:{}}
  const selected=intent.prepared?.selection
  if(selected&&intent.resume?.optionId===selected.id&&(proposal?.selection||cards?.total>6)){
    const prior=intent.resume.assignment.checks
    const expand=proposal?.selection==='expand'&&optionCount===1&&!(cards?.total>6)&&
      !deliverables.some(d=>d.kind==='choice'||d.kind==='options')&&
      result.checks.every(q=>prior.includes(q))
    result.selection=expand?'expand':'refine'
    // A click keeps the original assignment. Keep short, explicit additional
    // checks after the original slots. A long, fixed outline has no new slots.
    if(cards?.total>6||expand||intent.reopen||!result.checks.length)result.checks=prior.slice()
    else if(prior.length){
      const combined=[...new Set([...prior,...result.checks])]
      if(combined.length>6)throw Error('原核实题与新增问题合计超过 6 项。请保留原题，另行处理新增问题。')
      result.checks=combined
    }
  }
  return result
}

// A public task label may abbreviate the question, but cannot enlarge its
// evidence scope or change a selected card range. Do not edit the questions,
// author input, quotes, or an in-range scene merely mentioned in a title.
const span=/(?<![\d零〇一二两三四五六七八九十百千])第?([\d零〇一二两三四五六七八九十百千]{1,8})\s*章?\s*[—–~～至到-]\s*第?([\d零〇一二两三四五六七八九十百千]{1,8})(?![\d零〇一二两三四五六七八九十百千])\s*章?/gu
function bindLabel(text,kind,contract,prepared){
  const {cards,checks,optionCount}=contract
  const {recent=[],after,missing=[]}=prepared??{}
  const fmt=({from,to})=>'第'+from+(from===to?'':'—'+to)+'章'
  const anchors=checks.flatMap(q=>[...q.matchAll(span)].map(m=>({from:chapterNumber(m[1]),to:chapterNumber(m[2])})))
  const range=({from,to})=>from>0&&to>=from&&to-from<120&&Array.from({length:to-from+1},(_,i)=>from+i).every(n=>recent.includes(n))
  const fixed=text.replace(span,(raw,a,b,at)=>{
    const from=chapterNumber(a),to=chapterNumber(b)
    const left=text.slice(0,at).split(/[，。；]/u).at(-1)
    const right=text.slice(at+raw.length)
    const evidence=kind==='evidence'||/核对|核实|原文|正文|先查|已读/u.test(left)
    if(!/[第章]/u.test(raw)&&!/^(?:的?章卡|的?情节|分批拟卡|的人物|的线索)/u.test(right)&&!evidence)return raw
    if(/^(?:年|月|日|岁|时|分|秒|元|人|%)/u.test(right)||/[“「『][^”」』]*$/u.test(left))return raw
    if(evidence&&recent.length&&to<=after){
      if(range({from,to}))return raw
      const matches=new Map(anchors.filter(r=>range(r)&&(r.from===from||r.to===to)).map(r=>[fmt(r),r]))
      if(matches.size===1)return matches.keys().next().value
      if(anchors.some(r=>r.from===from&&r.to===to))return raw
      return '第'+recent.join('、')+'章'
    }
    if(cards?.from&&kind!=='evidence'&&(!after||from>after)&&
      (from<cards.from||to>cards.to||to<from)&&
      (kind==='cards'||/(?:拟卡|章卡|写入|分段|交付|分批|拟定|规划)/u.test(left+right)))return fmt(cards)
    return raw
  })
  const counted=kind==='options'?fixed.replace(/(比较|列出|给出|提出|拟定|推演|设计|构思|交付|提供)(?:[123一二两三])(?=(?:个|条|种|套|份)?(?:不同的?)?(?:候选|方案|方向|走向|路线))/gu,
    (s,verb)=>count(s.at(-1))===optionCount?s:verb+optionCount):fixed
  if(!after||!missing.includes(after))return counted
  return counted.replace(/第?(\d+)章?起点缺(?:章|正文)/gu,(s,n)=>Number(n)===after+1?'第'+after+'章缺正文':s)
}

export function bindOpening(args,planning){
  if(!args.contract||!planning)return args
  const contract=planningContract(planning,args.titles,args.contract)
  const titles=contract.deliverables.map(({title,kind})=>bindLabel(title,kind,contract,planning.prepared))
  const summary=bindLabel(args.summary,'summary',contract,planning.prepared)
  if(new Set(titles).size!==titles.length||titles.some(s=>s.length>120)||summary.length>240)
    throw Error('Main 的任务说明与核实范围不符，请重新拆分步骤。')
  const bound={...args.contract,optionCount:contract.optionCount,checks:contract.checks,
    stepKinds:contract.deliverables.map(d=>d.kind)}
  if(contract.cards?.from&&args.contract.cardRange)bound.cardRange={from:contract.cards.from,to:contract.cards.to}
  if(contract.selection&&args.contract.selection)bound.selection=contract.selection
  return {...args,summary,titles,contract:bound}
}

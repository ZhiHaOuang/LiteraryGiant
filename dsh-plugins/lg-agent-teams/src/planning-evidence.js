import {chapterNumber} from './chapter-selection.js'

// Chapter, position and topic are independent filters, not a semantic
// verdict. Keep every authenticated citation for inspection, including misses.
const number=String.raw`[\d零〇一二两三四五六七八九十百千]{1,8}`
const item='第?\\s*'+number+'(?:\\s*章?\\s*[-—–~～至到]\\s*第?\\s*'+number+')?'
const list=new RegExp('(?:'+item+'\\s*章?\\s*[、,，和及与]\\s*)*'+item+'\\s*章','gu')
const part=new RegExp('('+number+')(?:\\s*章?\\s*[-—–~～至到]\\s*第?\\s*('+number+'))?','gu')
const singleChapter=new RegExp('^第?\\s*'+number+'\\s*章$','u')
function targets(question,source){
  const scope=[],draft=[]
  const through=source.through_chapter,range=source.plan?.contract?.cards
  for(const m of question.matchAll(list)){
    const rest=question.slice(m.index+m[0].length).replace(/^\s*的?\s*/u,'')
    if(/[-—–~～至到]\s*$/u.test(question.slice(0,m.index))||
       /^(?:[之以]?[前后]|起|为界|为止|之后|[-—–~～至到])/u.test(rest))continue
    // A report in the named source may describe a deadline extending past
    // another chapter. Explicit comparisons, ranges and lists remain sources.
    if(scope.length&&singleChapter.test(m[0])&&
       /(?:提到|提及|写明|说过|记载|交代|列出|指出|约定|说明)\s*(?:了\s*)?(?:跨过|跨越|跨|超过|超出)\s*$/u.test(question.slice(0,m.index))&&
       /^(?:时限|工期|期限|最后期限|承诺|约定|截止日期|截止时间|履约期限|时效|有效期|日程)/u.test(rest))continue
    const edge=rest.replace(/^[，,:：]?\s*章?\s*/u,'')
    const exact=/^(?:最后(?:一|1)段|第(?:一|1)段|末段|首段)/u.test(edge)
    const position=/^(?:结尾|结束时|收尾|收束|末|最后(?:一|1)段)/u.test(edge)?'末':
      /^(?:开头|开场|开篇|起笔|第(?:一|1)段|首(?!次|先)|初(?!次|步|见|稿|版|遇|读|始))/u.test(edge)?'首':''
    for(const [,first,last] of m[0].matchAll(part)){
      const from=chapterNumber(first),to=chapterNumber(last??first)
      if(from<1||to<from||to-from>=120)return {scope,draft,issue:'章号范围无效或超过单次核实上限'}
      for(let chapter=from;chapter<=to;chapter++){
        // Only a known future deliverable is a target. A missing source
        // chapter still needs evidence, including in the middle of a range.
        if(through>0&&chapter>through&&range?.from<=chapter&&chapter<=range.to)draft.push(chapter)
        else scope.push({chapter,position,exact})
      }
    }
  }
  // “这几章中有什么线索” asks for an example within a window.
  // Comparisons, enumerations and named prerequisites require every chapter.
  const any=scope.length>1&&new RegExp('^\\s*(?:核对|检查|查找|找出)?\\s*第?'+number+'\\s*章?\\s*[-—–~～至到]\\s*第?'+number+
    '\\s*章(?:中|里|内|之间)(?:有什么|有没有|是否有|能否找到|找出一处|举一例)','u').test(question)&&
    !/(?:分别|各章|逐章|全部|所有|每章|变化|差别|对照|对比|先后|各自)/u.test(question)
  return {scope,draft,any}
}

// A chapter outside the frozen packet is not necessarily missing from the
// book. Keep absence distinct from omissions, and both from omitted citations.
function gaps(chapters,source){
  if(!source.chapters)return {}
  const supplied=new Set(source.chapters.map(c=>c.number))
  const missingProse=[],notProvided=[]
  for(const n of chapters)if(!supplied.has(n)){
    if(source.narrative?.missing?.includes(n))missingProse.push(n)
    else notProvided.push(n)
  }
  return {...missingProse.length?{missingProse}:{},...notProvided.length?{notProvided}:{}}
}

// The frozen question itself is the identity. Numbers are local to a single
// submission. Reuse a prior location only for the exact same question.
export function checkBindings(source){
  const {contract,previous}=source.plan
  return contract.checks.map((question,i)=>{
    const prior=previous?.checks?.indexOf(question)??-1
    const {scope,draft,issue,any}=targets(question,source)
    const original=prior<0?[]:(previous.locations??[]).filter(e=>e.check===prior+1)
    const sourceChapters=[...new Set(scope.map(t=>t.chapter))]
    return {check:i+1,question,...issue?{issue}:{},...any?{anyWithinRange:true}:{},sourceChapters,...gaps(sourceChapters,source),draftChapters:[...new Set(draft)],
      priorLocations:original.map(({chapter,paragraph})=>({chapter,paragraph}))}
  })
}

// Keyword overlap can help locate passages. Its absence cannot disprove a
// paraphrase, especially for questions about motives, relationships or timing.
function onTopic(question,quotes){
  const subjects=question.replace(list,' ').replace(/第?[\d零〇一二两三四五六七八九十百千]+\s*[-—–~～至到]/gu,' ').split(/(?:核对|核实|查证|确认|原文|正文|结尾|收尾|末尾|末段|开头|开场|结束时|登场|如何|为何|什么|哪些|哪里|是否|有无|还有|有没有|没有|涉及|具体|目前|当前|内容|情况|人物|主角|位置|描述|变化|差别|区别|出现|行动|处境|目标|阻碍|线索|悬念|明说|安排|现状|状态|[\s\p{P}的了是在与及和或对中内末里有])/gu)
    .filter(w=>w.length>=2)
  return !subjects.length||subjects.some(word=>{
    for(let i=1;i<word.length;i++)if(quotes.some(q=>q.quote.includes(word.slice(i-1,i+1))))return true
    return false
  })
}

function screen(question,citations,source){
  const {chapters}=source
  const {scope,draft,issue,any}=targets(question,source)
  if(issue)return {issue}
  if(any){
    const direct=citations.flatMap((e,i)=>scope.some(r=>r.chapter===e.chapter)?[i+1]:[])
    if(!direct.length)return {issue:'需要区间内的原文引证'}
    return {...direct.length<citations.length?{direct}:{},
      ...!onTopic(question,direct.map(i=>citations[i-1]))?{topicHint:'关键词未重合，需核对原意'}:{}}
  }
  if(draft.length&&!scope.length)return {issue:'仅指向续写目标章，缺少明确的原文核实范围'}
  const missing=[...new Set(scope.map(t=>t.chapter).filter(n=>!citations.some(e=>e.chapter===n)))]
  if(missing.length)return {missingChapter:missing[0],...gaps(missing,source),...missing.length>1?{missingChapters:missing}:{}}
  if(!citations.length)return {}
  const relevant=[]
  for(const {chapter,position,exact} of scope){
    const length=chapters.find(c=>c.number===chapter)?.paragraphs.length??0
    const width=exact?1:Math.min(6,Math.max(2,Math.ceil(length/5)))
    const local=citations.filter(e=>e.chapter===chapter&&(!position||
      (position==='末'?e.paragraph>length-width:e.paragraph<=width)))
    if(!local.length)return {issue:'未引第 '+chapter+' 章'+position+'段落'}
    relevant.push(...local)
  }
  const candidates=scope.length?relevant:citations
  const direct=[...new Set(candidates.map(c=>citations.indexOf(c)+1))]
  return {...direct.length<citations.length?{direct}:{},
    ...!onTopic(question,candidates)?{topicHint:'关键词未重合，需核对原意'}:{}}
}

export function planningChecks(source,artifact){
  const evidence=artifact.evidence??[]
  return (source.plan?.contract?.checks??[]).map((question,i)=>{
    const citations=evidence.filter(e=>e.check===i+1)
    return {question,citations,...screen(question,citations,source)}
  })
}

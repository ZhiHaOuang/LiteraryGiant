import {chapterNumber} from './chapter-selection.js'

// Chapter, position and topic are independent filters, not a semantic
// verdict. Keep every authenticated citation for inspection, including misses.
const number=String.raw`[\d零〇一二两三四五六七八九十百千]{1,8}`
const list=new RegExp('(?:第?\\s*'+number+'\\s*章?\\s*[、,，和及与]\\s*)*第?\\s*'+number+'\\s*章','gu')
function targets(question){
  const scope=[]
  for(const m of question.matchAll(list)){
    const rest=question.slice(m.index+m[0].length).replace(/^\s*的?\s*/u,'')
    if(/[-—–~～至到]\s*$/u.test(question.slice(0,m.index))||
       /^(?:[之以]?[前后]|起|为界|为止|之后|[-—–~～至到])/u.test(rest))continue
    const position=/^(?:结尾|结束时|收尾|收束|末)/u.test(rest)?'末':/^(?:开头|开场|起笔|首段)/u.test(rest)?'首':''
    for(const label of m[0].match(/[\d零〇一二两三四五六七八九十百千]+/gu)){
      const chapter=chapterNumber(label)
      if(chapter>0)scope.push({chapter,position})
    }
  }
  return scope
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

function screen(question,citations,chapters){
  const scope=targets(question)
  const missing=[...new Set(scope.map(t=>t.chapter).filter(n=>!citations.some(e=>e.chapter===n)))]
  if(missing.length)return {missingChapter:missing[0],...missing.length>1?{missingChapters:missing}:{}}
  if(!citations.length)return {}
  const relevant=[]
  for(const {chapter,position} of scope){
    const length=chapters.find(c=>c.number===chapter)?.paragraphs.length??0
    const width=Math.min(6,Math.max(2,Math.ceil(length/5)))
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
    return {question,citations,...screen(question,citations,source.chapters)}
  })
}

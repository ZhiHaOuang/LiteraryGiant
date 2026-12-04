/*! Lieflat static rule subset: (c) 2026 shiujan, CC BY-NC 4.0.
 * https://github.com/larashero3-dotcom/lieflat-less-ai-tone/tree/53160078a04926d98de57a233549612d1b89bdc9
 * Adapted for static suggestions; see src/checkers/lieflat/NOTICE.txt and LICENSE. */
import lieflatRules from './checkers/lieflat/rules.json' with { type: 'json' }

export const checkers = [
  {id:'punctuation',name:'Punctuation'},
  {id:'repetition',name:'Repeated words'},
  {id:'lieflat',name:'Lieflat patterns'},
]
const maxText = 400000, maxLine = 4000, maxFindings = 200
const hints = {
  '翻案腔':'这是对照句式线索。否定部分可能承担事实或人物态度，不建议机械删除。',
  '提示语冒号':'检查提示语是否重复了后文已经表达的意思；必要的解释或停顿可以保留。',
  '起手式':'检查这处提示语是否可以省去。人物口吻或承接上文需要时，请保留。',
  '当…时从句':'检查时间关系是否可以表达得更简洁；不要丢失先后或同时关系。',
  '前置话题壳':'检查话题提示是否重复了句子主语；视角或强调需要时可以保留。',
  '句首连接词':'检查连接词表达的因果或转折是否成立；并非出现连接词就需要修改。',
  '顿号并列≥3':'检查列举是否过密；物品清单、刻意排比与完整信息可以保留。',
  '过长前置定语':'检查长修饰语是否影响阅读；拆句时保留全部限定信息。',
}

// UTF-16 positions are shared with textarea selections and saved reading notes.
// Quoted passages are protected, including a visibly unclosed quote to EOF.
function protectedRanges(text) {
  return [...text.matchAll(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"\r\n]*(?:"|$)|`[^`\r\n]+`/gu)]
    .map(m => [m.index,m.index+m[0].length])
}
export function runWritingChecks(text, enabled = checkers.map(c=>c.id)) {
  if (typeof text!=='string' || text.length>maxText) throw Error('Check up to 400,000 characters at a time.')
  if (!Array.isArray(enabled) || enabled.some(id=>!checkers.some(c=>c.id===id))) throw Error('Unknown checker.')
  const findings=[], protectedSpans=protectedRanges(text)
  const coverage={skippedLines:0,protectedLines:0,truncated:false}
  let fence=null, firstRange=0
  const rules=[]
  if (enabled.includes('punctuation')) rules.push({provider:'punctuation',id:'duplicate-punctuation',title:'重复标点',
    pattern:/([，。；：、])\1+/gu,message:'可能是重复输入。若为有意停顿或风格安排，可以忽略。',replacement:m=>m[1]})
  if (enabled.includes('repetition')) rules.push({provider:'repetition',id:'duplicate-function-word',title:'相邻重复字',
    pattern:/([的了地得])\1+/gu,message:'检查是否误输入了重复字；人物语气或拟声用途可以保留。',replacement:m=>m[1]})
  if (enabled.includes('lieflat')) for (const [i,rule] of lieflatRules.entries()) rules.push({
    provider:'lieflat',id:'pattern-'+i,title:rule.name,
    // Bound the only unbounded modifier pattern. This is a documented adaptation.
    pattern:new RegExp(rule.pattern.replace('{15,}','{15,120}'),'gu'),
    message:hints[rule.name],replacement:null,
  })
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const raw=line[0], start=line.index, end=start+raw.length
    const marker=raw.match(/^\s{0,3}(`{3,}|~{3,})/u)
    if (marker) { if (!fence) fence=marker[1][0]; else if (marker[1][0]===fence) fence=null; coverage.protectedLines++; continue }
    if (fence || /^\s*(?:#{1,6}\s|>|\||[-*+]\s|\d+[.)、]\s)/u.test(raw)) {coverage.protectedLines++;continue}
    if (raw.length>maxLine) {coverage.skippedLines++;continue}
    while (firstRange<protectedSpans.length && protectedSpans[firstRange][1]<=start) firstRange++
    const ranges=[]
    for (let i=firstRange;i<protectedSpans.length && protectedSpans[i][0]<end;i++) ranges.push(protectedSpans[i])
    for (const rule of rules) for (const m of raw.matchAll(rule.pattern)) {
      const from=start+m.index, to=from+m[0].length
      if (ranges.some(([a,b])=>a<to && b>from)) continue
      if (findings.length===maxFindings) {coverage.truncated=true;break}
      findings.push({id:rule.provider+':'+rule.id+':'+from+':'+to,provider:rule.provider,rule:rule.id,
        title:rule.title,message:rule.message,start:from,end:to,quote:m[0],
        replacement:rule.replacement?.(m) ?? null,status:'open'})
    }
    if (coverage.truncated) break
  }
  findings.sort((a,b)=>a.start-b.start || a.end-b.end || a.id.localeCompare(b.id))
  return {schema:'lg.writing-checks.v1',source:text,enabled:[...enabled],findings,coverage}
}

export function replaceFinding(report, currentText, id, replacement) {
  if (!report || report.source!==currentText) throw Error('The text has changed. Run checks again before applying a suggestion.')
  const selected=report.findings.find(item=>item.id===id)
  if (!selected || selected.status!=='open' || currentText.slice(selected.start,selected.end)!==selected.quote)
    throw Error('This suggestion no longer matches the text. Run checks again.')
  if (typeof replacement!=='string' || replacement.length>4000 || replacement===selected.quote)
    throw Error('Enter a different replacement, up to 4,000 characters. An empty replacement removes the passage.')
  const text=currentText.slice(0,selected.start)+replacement+currentText.slice(selected.end)
  if(text.length>maxText) throw Error('The resulting draft exceeds the check limit.')
  const delta=replacement.length-(selected.end-selected.start)
  const findings=report.findings.map(item=>{
    if(item.id===id)return {...item,status:'applied'}
    if(['applied','stale'].includes(item.status))return item
    if(item.start<selected.end && item.end>selected.start)return {...item,status:'stale'}
    return item.start>=selected.end ? {...item,start:item.start+delta,end:item.end+delta} : item
  })
  return {...report,source:text,findings}
}

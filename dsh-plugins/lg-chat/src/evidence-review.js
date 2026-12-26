// A quote can be authentic and still not answer the question. Keep the
// member's location check separate from Main's reading of its content.
const schema={type:'array',maxItems:6,items:{
  type:'object',additionalProperties:false,required:['index','verdict','reason'],properties:{
    index:{type:'integer',minimum:1,maximum:6},
    verdict:{type:'string',enum:['supported','partial','unsupported']},
    passage:{type:'string',maxLength:160,description:'判为充分时引用本题直接依据的连续原句。'},
    reason:{type:'string',minLength:1,maxLength:120}
  }}}

export function reviewTool(tool,field,questions){
  const {properties}=tool.parameters
  const entry=properties[field]
  if(!entry)return tool
  const narrow=questions?{...schema,minItems:questions.length,maxItems:questions.length,items:{
    ...schema.items,properties:{...schema.items.properties,index:{type:'integer',enum:questions}}}}:schema
  return {...tool,parameters:{...tool.parameters,properties:{...properties,
    [field]:{...entry,...questions?{required:[...entry.required,'evidenceReview']}:{},properties:{...entry.properties,evidenceReview:narrow}}}}}
}

export function reviewResults(work){
  const checks=work.candidate?.basis?.checks
  if(!checks?.length)return
  return work.contract.checks.map((question,i)=>{
    const source=checks[i]
    const reviews=Array.isArray(work.evidenceReview)?work.evidenceReview:[]
    const answers=reviews.filter(a=>a?.index===i+1)
    const row=answers.length===1&&answers[0]
    const issue=source?.question!==question?'原核实项已变化':
      source.missingChapter?'缺第 '+(source.missingChapters??[source.missingChapter]).join('、')+' 章引文':
      source.issue||(!source.citations.length?'未提供对应引文':'')
    if(issue)return {question,verdict:'unsupported',reason:issue}
    if(!row||!schema.items.properties.verdict.enum.includes(row.verdict)||
       typeof row.reason!=='string'||!row.reason.trim()||row.reason.length>120)
      return {question,verdict:'unreviewed',reason:'尚无 Main 逐题核对结果'}
    if(row.verdict==='supported'){
      const quote=typeof row.passage==='string'?row.passage.trim():''
      if(quote.length<2||quote.length>160||!source.citations.some((e,k)=>
        (!source.direct||source.direct.includes(k+1))&&e.quote.includes(quote)))
        return {question,verdict:'unreviewed',reason:'Main 未能引用本题对应段落的原句'}
      const limit=presenceLimit(question,row.reason,source,quote)
      if(limit)return {question,verdict:'partial',reason:limit,passage:quote}
      return {question,verdict:'supported',reason:row.reason.trim(),passage:quote}
    }
    return {question,verdict:row.verdict,reason:row.reason.trim()}
  })
}

// Do not elevate a report or a historical mention into present attendance.
// A question about the testimony itself is still answerable by that testimony.
function presenceLimit(question,reason,source,quote){
  if(!/(?:在场|出场|现身|到场|当下|此时|当前|现在|本人出现)/u.test(question)||
    !/(?:在场|出场|现身|到场|亲自|本人出现|当面|正在)/u.test(reason)||
    /(?:未|没有|并无|不在|无从|无法|不能|并非|不曾|并不|不足|不代表|不等于|仅是|只是|无证据|不确定|待核)/u.test(reason))return
  const direct=source.citations.filter((e,i)=>(!source.direct||source.direct.includes(i+1))&&e.quote.includes(quote))
  const indirect=direct.every(e=>{
    const at=e.quote.indexOf(quote)
    const sentence=e.quote.slice(0,at).split(/[。！？；\n]/u).at(-1)+e.quote.slice(at).split(/[。！？；\n]/u)[0]
    return /(?:回忆|想起|转述|据传|传闻|听说|传言|据说|自称|谎称|猜测|假设|当年|昔日|平时常|旧日|曾经|生前|从前|当初|梦见|假如|万一|如果|倘若|画像|旧信|档案中)/u.test(sentence)&&
      !/(?:此刻|现在|如今|此时|眼下|本人到场|正站在)/u.test(sentence)
  })
  if(indirect)return '本题所引为旧事、假设或间接说法，不能确认本人当前在场'
}

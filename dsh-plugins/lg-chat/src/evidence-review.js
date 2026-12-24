// A quote can be authentic and still not answer the question. Keep the
// member's location check separate from Main's reading of its content.
const schema={type:'array',maxItems:6,items:{
  type:'object',additionalProperties:false,required:['index','verdict','reason'],properties:{
    index:{type:'integer',minimum:1,maximum:6},
    verdict:{type:'string',enum:['supported','partial','unsupported']},
    passage:{type:'string',maxLength:160,description:'判为充分时引用本题直接依据的连续原句。'},
    reason:{type:'string',minLength:1,maxLength:120}
  }}}

export function reviewTool(tool,field){
  const {properties}=tool.parameters
  const entry=properties[field]
  if(!entry)return tool
  return {...tool,parameters:{...tool.parameters,properties:{...properties,
    [field]:{...entry,properties:{...entry.properties,evidenceReview:schema}}}}}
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
      return {question,verdict:'supported',reason:row.reason.trim(),passage:quote}
    }
    return {question,verdict:row.verdict,reason:row.reason.trim()}
  })
}

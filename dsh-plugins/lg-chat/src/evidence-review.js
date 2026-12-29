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

function missingReason(source){
  const {missingProse=[],notProvided=[]}=source
  const unquoted=(source.missingChapters??[source.missingChapter]).filter(n=>!missingProse.includes(n)&&!notProvided.includes(n))
  return [
    missingProse.length?'第 '+missingProse.join('、')+' 章缺正文':'',
    notProvided.length?'第 '+notProvided.join('、')+' 章未读':'',
    unquoted.length?'缺第 '+unquoted.join('、')+' 章引文':'',
  ].filter(Boolean).join('，')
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
      source.missingChapter?missingReason(source):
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
      const limit=presenceLimit(question,row.reason,source,quote,work.candidate.basis.chapters)
      if(limit)return {question,verdict:'partial',reason:limit,passage:quote}
      return {question,verdict:'supported',reason:row.reason.trim(),passage:quote}
    }
    return {question,verdict:row.verdict,reason:row.reason.trim()}
  })
}

// A positive attendance claim needs a matching subject. Only follow explicit
// state changes by that subject, and only through the requested boundary.
function doubtfulPresence(name,question,sentence,text,at,e,paragraphs){
  const clause=sentence.split(/[，,]/u).find(s=>s.includes(name))
  const after=clause?.split(name)[1]??''
  if(clause&&(/(?:替|代替|代表)$/u.test(clause.split(name)[0])||
    /^(?:本人)?(?:曾(?:经)?(?:在|来|到|出|站)|从外地打来|远程连线)/u.test(after)))return true
  if(/(?:章初|章首|开头|开篇|开场|起笔)/u.test(question)&&
    /(?:刻钟|分钟|小时|天|日|年|时辰)(?:之|以)?后[^。！？]{0,20}才/u.test(sentence))return true
  const end=/(?:章末|末段|最后一段|结尾|结束时|收尾|收束)/u.test(question)
  const neighbor=n=>paragraphs?.find(p=>p.paragraph===e.paragraph+n)?.text??''
  const following=end?paragraphs?.filter(p=>p.paragraph>e.paragraph&&p.paragraph<=e.paragraph+5).map(p=>p.text):[]
  const lines=[!clause&&end?neighbor(-1):'',end?text:sentence,...following??[]]
  let absent=false
  for(const part of lines.join('。').split(/[，,。；！？\n]/u)){
    if(!part.includes(name)||/(?:假如|如果|万一|倘若|据说|传言|梦见|希望|不让|阻止)/u.test(part.split(name)[0]))continue
    const action=part.split(name)[1].replace(/^(?:本人|已(?:经)?|却|仍|并|乘车|随即|随后)+/u,'')
    if(/^(?:不在|未在|未到|没到|没有到|没有在|早就走了)/u.test(action)||
      end&&/^(?:离开|离席|离场|走出|走远)/u.test(action))absent=true
    if(/^(?:返回|回来|折返|到场|在场|就在|重新入场|重新回到|亲自在场)|离开后又(?:返回|折返)/u.test(action))absent=false
  }
  const tail=text.slice(at)
  if(/(?:假如|万一|如果|倘若)/u.test(sentence.split(name)[0])||
    /(?:年前|日前|月前)(?:在场|到场|现身)/u.test(after)||
    /^(?:[^。！？]*的说法[^。！？]{0,8}(?:撤回|不实)|[^。！？]*[。！？][^。！？]{0,16}改口[^。！？]{0,16}认错)/u.test(tail))return true
  return absent||/^[^。！？]*[。！？][^。！？]{0,14}(?:撤回|收回|否认)了?(?:这句话|这一说法|这条证词|刚才的证词)/u.test(tail)
}

// Do not elevate a report or a historical mention into present attendance.
// A question about the testimony itself is still answerable by that testimony.
function presenceLimit(question,reason,source,quote,chapters){
  if(!/(?:在场|出场|现身|到场|当下|此时|当前|现在|本人出现|在现场|本人在[^，。]{1,12}现场|[仍还]在)/u.test(question)||
    /(?:当年|曾经?|过去|从前).{0,10}(?:在场|在现场|出场)/u.test(question)||
    !reason.split(/[，,。；;！？]/u).some(clause=>
       /(?:在场|出场|现身|到场|亲自|本人出现|当面|正在|在现场|就在[^，。]{0,12}现场)/u.test(clause)&&
      !/(?:未|没有|并无|不在|无从|无法|不能|并非|不曾|并不|不足|不代表|不等于|仅是|只是|无证据|不确定|待核|据说|传言|声称|转述)/u.test(clause)))return
  const name=question.match(/(?:^|[，,。？！：\s]|章末|章初|开头|开场|结束时)([\p{Script=Han}·]{2,6}?)(?=本人|还在|仍在|是否|有没有|此时|现在|当前|在场)/u)?.[1]
  const direct=source.citations.filter((e,i)=>(!source.direct||source.direct.includes(i+1))&&e.quote.includes(quote))
  const indirect=direct.every(e=>{
    // A valid short citation may have clipped off the negation. Inspect only
    // its own frozen paragraph, never a different chapter or a fresh read.
    const paragraphs=chapters?.find(c=>c.number===e.chapter)?.paragraphs
    const paragraph=paragraphs?.find(p=>p.paragraph===e.paragraph)?.text
    const text=paragraph?.includes(e.quote)?paragraph:e.quote
    const at=text.indexOf(e.quote)+e.quote.indexOf(quote)
    const sentence=text.slice(0,at).split(/[。！？；\n]/u).at(-1)+text.slice(at).split(/[。！？；\n]/u)[0]
    const denied=/(?:未能?|没(?:有|能)?|不曾|否认(?:曾经?)?|无法|无人|没人)(?:亲眼|当场|亲自)?(?:看[到见]|见到?|目睹|目击|见证|确认|证实)(?:过|了)?[^，,。；！？\n]{0,14}(?:在场|出场|现身|到场|亲自|本人出现|当面|正在)/u
    const clause=text.slice(0,at).split(/[，,。！？；\n]/u).at(-1)+text.slice(at).split(/[，,。！？；\n]/u)[0]
    if(denied.test(clause))return true
    const named=name&&reason.includes(name)
    if((!named||clause.includes(name))&&/(?:并不|根本不|绝不|并未|未曾|从未)(?:在场|到场|现身|出场)/u.test(clause)&&
      !/(?:传闻|说法|谣言)/u.test(clause))return true
    if(named&&doubtfulPresence(name,question,sentence,text,at,e,paragraphs))return true
    // A report can contain a present-tense claim without confirming it.
    if(/(?:转述|据传|传闻|听说|传言|据说|自称|谎称|猜测|假设|据称|信中写|有人说)/u.test(sentence)&&
      !/(?:传闻|谣言).{0,6}澄清[，,]/u.test(sentence)&&
      !/[，,](?:但是?|然而|可是|直到|随后|众人亲眼)/u.test(sentence))return true
    const local=named&&clause.includes(name)?clause:named&&sentence.split(/[，,]/u).find(s=>s.includes(name))||sentence
    return /(?:回忆|想起|转述|据传|传闻|听说|传言|据说|自称|谎称|猜测|假设|当年|昔日|平时常|旧日|曾经|生前|从前|当初|梦见|假如|万一|如果|倘若|画像|旧信|档案中)/u.test(local)&&
      !/(?:此刻|现在|如今|此时|眼下|本人到场|正站在)/u.test(local)
  })
  if(indirect)return '本题所引不足以确认本人在指定时点在场，需核对主体、时序与直接依据'
}

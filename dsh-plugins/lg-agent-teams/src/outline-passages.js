import {hash} from './contracts.js'
import {chapterPoint} from './manuscript.js'

const conflictIndex=conflicts=>new Map(conflicts?.map(p=>[p.chapter+':'+p.paragraph,p.allow]))

// A cite is a local locator, never a model-supplied quotation or a database ID.
// Split only oversized paragraphs, without splitting a Unicode code point.
export function passages(source){
  const result=new Map()
  const guarded=conflictIndex(source.author_request?.holder_conflicts)
  // Prior-only excerpts belong to current.proof, never the list of passages
  // from which a member can claim a fresh finding.
  for(const {number,paragraphs} of source.chapters.filter(c=>!c.evidence_only))paragraphs.forEach((line,i)=>{
    const allowed=guarded.size?guarded.get(number+':'+(i+1)):undefined
    let start=0,part=0
    while(start<line.length){
      let end=start+300
      if(end<line.length){
        const boundary=line.slice(start,end).search(/[。！？][^。！？]*$/u)
        if(boundary>=0)end=start+boundary+1
        else if(/[\uD800-\uDBFF]/u.test(line[end-1]))end--
      }
      const id='c'+number+'p'+(i+1)+(part?'-'+part:'')
      result.set(id,{chapter:number,paragraph:i+1,quote:line.slice(start,end),...allowed&&{allowed}})
      start=end
      part++
    }
  })
  return result
}

function checked({chapter,paragraph,quote,allowed},text=quote){
  if(allowed&&!allowed.includes(hash(text)))
    throw Error('这一段明确标有另一位同名人物。只能单引明确标出指定别称的独立整句，无法分清时暂不登记。')
  return {chapter,paragraph,quote:text}
}

// A hand-picked chapter can arrive without a passage ID. Resolve only the
// evidence of approved operations, in the proposal's frozen numbering.
// Rejected siblings and unchanged fields can still point into older editions.
export function checkHolderEvidence(source,diff,conflicts){
  if(!conflicts?.length)return
  const guarded=conflictIndex(conflicts)
  const invalid=()=>{throw Error('无法核对同名人物的本次原引，请重新定位')}
  if(!diff.approved?.length)invalid()
  for(const ref of diff.approved){
    const unit=diff.review_items?.find(item=>item.ref===ref)
    if(!unit?.sources?.length)invalid()
    const item=diff.changes.find(({after})=>after.id===unit.id&&after.module===unit.module)?.after
    for(const number of unit.sources){
      const sourceQuote=item?.evidence?.[number-1]
      const point=chapterPoint(source,sourceQuote)
      if(!point||!Number.isSafeInteger(point.paragraph)||point.paragraph<1||!sourceQuote.quote)invalid()
      checked({...point,quote:sourceQuote.quote,allowed:guarded.get(point.chapter+':'+point.paragraph)})
    }
  }
}

export function proof(lines,id){
  // A fully spelled-out chapter and paragraph are unambiguous only if
  // the paragraph was not split. Never guess a range, part or nearby line.
  const printed=typeof id==='string'&&(/^第([1-9]\d*)章第([1-9]\d*)段$/u.exec(id)||
    /^ch([1-9]\d*)p([1-9]\d*)$/u.exec(id))
  if(printed){
    const exact='c'+printed[1]+'p'+printed[2]
    if(lines.has(exact)&&!lines.has(exact+'-1'))return checked(lines.get(exact))
  }
  // Accept an optional *verbatim* selection only within the named passage.
  const selection=typeof id==='string'&&/^(c\d+p\d+(?:-\d+)?)[：:]\s*(.+)$/u.exec(id)
  if(selection){
    const [,ref,quote]=selection
    const entry=lines.get(ref)
    if(!quote.trim()||!entry?.quote.includes(quote))throw Error('引文与原文不符，cite 只填一个段落编号，勿拼接原句')
    return checked(entry,quote)
  }
  if(!lines.has(id))throw Error('cite 必须逐字选取 passages 中的一个编号，收到 '+String(id).slice(0,60))
  return checked(lines.get(id))
}

// One named slot per sealed finding. Neither repeating a ref nor rewriting its
// meaning in a second row can make an unreviewed claim into an operation.
export function rowsOf(record,expected,label){
  const refs=expected.map(e=>e.ref)
  if(!refs.length&&record===undefined&&['items','coverage'].includes(label))return []
  if(!record||typeof record!=='object'||Array.isArray(record)||
     Object.keys(record).length!==refs.length||refs.some(ref=>!Object.hasOwn(record,ref)))
    throw Error(label+' 有遗漏或多余编号，必须逐个填写 '+(refs.join('、')||'空对象 {}'))
  return refs.map(ref=>({...record[ref],ref}))
}

export function memberStep(options,task,source,tool,parameters,system,data,purpose){
  const {provider,model,sessionId,signal,temperature,reasoningEffort,maxTokens}=options
  // Do not present p references as candidates for approval. A no-change
  // proposal can still have real gaps requiring a full coverage decision.
  if(tool.name==='lg_outline_review'&&!data.candidates.length&&data.findings.length){
    delete parameters.properties.items
    parameters.required=['coverage']
    system+='\n没有候选可批。本次仅逐项判断现有 p 是否覆盖、漏登或缺乏依据，不要提交任何批准项。'
  }
  if(source.author_request?.holder_alias){
    data.holder_alias=source.author_request.holder_alias
    if(source.author_request.holder_conflicts?.length){
      data.namesake_paragraphs=source.author_request.holder_conflicts.map(p=>'c'+p.chapter+'p'+p.paragraph)
      system+='\nnamesake_paragraphs 所列段落含另一位同名人物的明确署名。只能引用明确标注目标别称的独立整句，否则保留为上下文。'
    }
    system+='\nholder_alias 是作者指定的别称。档案持有人有同名者，须核对原文身份和行为归属。不能仅凭共名或同场归给此人，归属不明不登记。'
  }
  if(source.author_request?.selection_id&&data.current&&data.passages){
    for(const row of data.current)if(row.proof)row.proof=row.proof.map(p=>{
      const cite='c'+p.chapter+'p'+p.paragraph
      return data.passages[cite]===p.quote?{chapter:p.chapter,paragraph:p.paragraph,cite}:p
    })
  }
  if(source.author_request?.revisited?.length&&!purpose.endsWith('-propose')){
    data.revisited=source.author_request.revisited
    system+='\nrevisited 仅是核验旧依据的章号，并未通读这些章。新发现只能引用 passages。已有判断仍准确时保留。无新变化、无独立漏项可交空发现，不按段落罗列同一事项的细节。'
  }
  // A structured name lookup can visit several windows. Keep the author's
  // model and parent settings; budget only the short, isolated member calls.
  const scoped=source.author_request?.selection_id&&provider==='deepseek-account'&&reasoningEffort==='max'
  // Both readers of a disputed proposal must reconstruct the evidence
  // blind. Preserve the full reading mode on replacement; the short
  // verdict form can still use the cheaper recovery after a sealed scan.
  const blind=scoped&&purpose==='lg-team-belief-review'
  const retry=task.token_recovery&&provider==='deepseek-account'&&!blind
  const limit=blind||purpose==='lg-team-belief-verdict'&&!retry?24576:16384
  return {provider,model,sessionId,signal,temperature,reasoningEffort:retry?'off':scoped?'high':reasoningEffort,
    maxTokens:Math.min(maxTokens??49152,scoped?limit:49152),system,tools:[{...tool,parameters}],
    purpose,
    messages:[{role:'user',content:[{type:'text',text:JSON.stringify(data)}]}]}
}

import {checkTiming,clockPart,subjectKey,timeKeys,timeLabels} from '../../lg-books/src/story-data/report-time.js'
import {keepOrigin,trackDraftLimit} from '../../lg-books/src/story-data/narrative-fields.js'
import {isSlot,literalSubject,ruleFocus,trackFor} from './summary-domain.js'
import {chapterPoint} from './manuscript.js'
import {speechContext} from './summary-speech.js'
import {isDeepStrictEqual} from 'node:util'
import {objectSchema,text} from './contracts.js'
import {previousSummary,summaryModule} from './outline.js'

const positive={type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}
const omission=objectSchema({prior:positive,reason:{type:'string',pattern:'\\S',maxLength:200}})
omission.properties.replacement={...positive,maximum:8}
const quote={type:'string',pattern:'\\S',maxLength:500,description:'同一非空段内连续、逐字的原文。'}
const at={type:'string',pattern:'^c[1-9][0-9]*p[1-9][0-9]*$',description:'按实际章号、非空段号定位，如 c3p2。'}
export const summarySchema=objectSchema({
  beat:{type:'string',pattern:'\\S',maxLength:200,description:'概括本次核对的情节点。'},
  decision:{type:'string',enum:['create','update','unchanged'],description:'首次登记 create，修订已有摘要 update，无内容需要变更 unchanged。'},
  comparison:{type:'string',pattern:'\\S',maxLength:500,description:'对照旧档和原文，说明新增、保留、纠正或不变的依据。'}
})
Object.assign(summarySchema.properties,{
  omitted:{type:'array',minItems:1,maxItems:8,items:omission,description:'仅更新且未沿用旧引文时填写。prior 为 current.evidence 序号，reason 说明原因。replacement 指向本次替代证据编号，不填表示对应内容已移除。编号均从 1 起。'},
  text:{type:'string',pattern:'\\S',maxLength:800,description:'新增或修订时提交完整摘要，保留仍成立的条件。无变化时省略 text、basis 和 evidence。'},
  basis:{type:'string',enum:['text','inference'],description:'正文直接记载用 text，含推断用 inference。'},
  evidence:{type:'array',minItems:1,maxItems:8,uniqueItems:true,items:{oneOf:[
    objectSchema({at,quote}),objectSchema({chapter:positive,paragraph:positive,quote})
  ]},description:'列出支持完整新摘要的 1—8 处依据。每条用 at 和 quote，或 chapter、paragraph 和 quote。'}
})

function exact(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(k=>Object.hasOwn(value,k)))throw Error('仅填写 '+keys.join('、')+'，目标、版本和关联由宿主固定')
}

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value)
const position=n=>Number.isSafeInteger(n)&&n>0

// Only new, single-topic records have a compact creation budget. Legacy
// records remain readable and editable at the original service limit.
export const summaryLimit=(section,prior,module)=>trackFor(module)?trackDraftLimit:prior?.item?800:section==='plot'?180:120

function anchor(ref,source){
  const short=Object.hasOwn(ref??{},'at')
  exact(ref,short?['at','quote']:['chapter','paragraph','quote'])
  let {chapter,paragraph,quote}=ref
  if(short){
    const found=typeof ref.at==='string'&&/^c([1-9][0-9]*)p([1-9][0-9]*)$/.exec(ref.at)
    if(!found)throw Error('请用 c章号p段号 标注引文')
    chapter=Number(found[1])
    paragraph=Number(found[2])
  }
  text(quote,'逐字引文',500)
  const selected=source.chapters.find(c=>c.number===chapter)
  if(!position(chapter)||!position(paragraph)||!selected||chapter>source.through_chapter)
    throw Error('引文与所选章节或段落不符，请逐字核对第 '+chapter+' 章第 '+paragraph+' 段')
  if(!selected.paragraphs[paragraph-1]?.includes(quote)){
    // An exact match is a repair hint, not permission to silently move
    // a citation. Never search other chapters for a convenient substitute.
    const found=quote.length<6?[]:selected.paragraphs.flatMap((line,i)=>line.includes(quote)?[i+1]:[])
    const hint=found.length===1?'。本章仅 c'+chapter+'p'+found[0]+' 有此原句，请复读后自行更正定位':''
    throw Error('引文与所选章节或段落不符，请逐字核对第 '+chapter+' 章第 '+paragraph+' 段'+hint)
  }
  return {chapter,paragraph,quote}
}

// An update is a complete snapshot. Do not silently orphan a surviving claim,
// or append an obsolete quotation as support for its replacement.
function checkOmissions(old,source,refs,omitted,historical){
  const missing=new Set()
  old.evidence.forEach((e,i)=>{
    const point=chapterPoint(source,e,historical)
    if(!point||!refs.some(r=>r.chapter===point.chapter&&r.paragraph===point.paragraph&&r.quote.includes(e.quote)))missing.add(i+1)
  })
  if(omitted!==undefined&&(!Array.isArray(omitted)||!omitted.length||omitted.length>8))throw Error('omitted 需要 1—8 项')
  for(const item of omitted??[]){
    const replaced=Object.hasOwn(item??{},'replacement')
    exact(item,replaced?['prior','reason','replacement']:['prior','reason'])
    if(!missing.delete(item.prior))throw Error('omitted.prior 必须是未沿用的旧引文编号，不能重复')
    text(item.reason,'移除旧引文的理由',200)
    if(replaced&&(!position(item.replacement)||item.replacement>refs.length))throw Error('replacement 须指向本次 evidence 中的有效编号')
  }
  if(missing.size)throw Error('遗漏旧引文 '+[...missing].join('、')+'。保留仍有效的原引文，已删除或过时的逐条填写 omitted')
}

// Look only in the adjacent, already authorised paragraph. A shared
// phrase and an elapsed interval are a lead to check, never a date to fill.
export function reportClockLead(source,item){
  const {timing,anchor}=item?.fact??{}
  const target=source.summary_target
  if(!timing||timing.spoken||source.chapters.length<2||item.id!==target?.id||
      item.module!==target.module||item.section!==target.section)return
  const origin=item.evidence[anchor-1],report=item.evidence[timing.report-1]
  const point=chapterPoint(source,report),start=chapterPoint(source,origin)
  if(!start||!point||point.chapter===start.chapter||report.paragraph<=1)return
  const passage=source.chapters.find(c=>c.number===point.chapter).paragraphs
  if(!passage[point.paragraph-1]?.includes(report.quote)||
      !source.chapters.find(c=>c.number===start.chapter).paragraphs[start.paragraph-1]?.includes(origin.quote))return
  const previous=passage[point.paragraph-2]
  if(!previous||item.evidence.some(e=>e.document_id===report.document_id&&e.paragraph===report.paragraph-1))return
  for(const part of previous.split(/[，。！？；：“”「」\n]/u)){
    const time=/(?:已经?|过去|距今|整整|满).{0,10}?([零〇一二三四五六七八九十百两半几\d]+(?:个(?:多|半)?月|天|周|年|时辰|刻钟)(?:有余|之久)?)/u.exec(part)
    if(!time)continue
    const prefix=part.slice(0,time.index+time[0].length-time[1].length)
    if(Array.from(prefix.matchAll(/(?=(\p{Script=Han}{3}))/gu)).some(m=>origin.quote.includes(m[1])))
      return {at:'c'+point.chapter+'p'+(point.paragraph-1),cue:time[1]}
  }
}

export function checkClockLead(source,item,note,field){
  const hint=reportClockLead(source,item)
  if(hint&&!note.includes(hint.cue))
    throw Error('尚未复核 '+hint.at+' 的「'+hint.cue+'」。请核对它从哪件事起算、是否与本次发言同场。若无变化，在 '+field+' 中引用时间词说明理由；若有遗漏，补提或退回。')
}

// One quote can remain in the evidence list while the report silently
// loses a date. Only compare the same speaker, passage and reported act.
// A justified correction is allowed even without a new source paragraph.
export function unexplainedTimeLoss(source,before,after,note){
  const old=before?.fact?.timing,now=after.fact?.timing
  if(!old||before.fact.by!==after.fact?.by)return
  if(now&&subjectKey(now.subject)!==subjectKey(old.subject))return
  const origin=chapterPoint(source,before.evidence[old.report-1])
  const ref=after.evidence[(now?.report??after.fact.claim)-1]
  const point=ref?.document_id!==undefined?chapterPoint(source,ref):ref
  if(!origin||!point||point.chapter!==origin.chapter||point.paragraph!==origin.paragraph||
      !ref.quote.includes(subjectKey(old.subject)))return
  for(const key of timeKeys){
    if(!old[key]||now?.[key])continue
    const word=clockPart(key,old[key].cue)
    if(!note.includes(word))
      return '同一转述少了原有的'+timeLabels[key]+'线索「'+word+'」。仍有效就保留，确须纠正时请引用原时间词说明原因。'
  }
}

// The host supplies the identity and the exact revision the proposer saw.
// proposeSummary binds that revision and hashes the actual manuscript bytes.
// If the decisive sentence literally quotes a character's claim, do not
// upgrade it to narration. Mixed paragraphs may also contain independent
// narration, so check only the actual words repeated in the finding.
function checkClaimVoice(source,fact,refs){
  if(fact?.voice!=='叙述明示')return
  const ref=refs[fact.claim-1],finding=fact.result??fact.start
  if(!ref||typeof finding!=='string')return
  const context=speechContext(source,ref)
  if(!context?.spans.length)return
  const {line,outside,spans}=context
  for(const {start,end} of spans){
    const speech=line.slice(start,end)
    const repeated=Array.from(finding.matchAll(/(?=(\p{Script=Han}{4}))/gu),m=>m[1]).find(term=>
      speech.includes(term)&&ref.quote.includes(term)&&!outside.includes(term))
    if(repeated)throw Error('claim 引文中的「'+repeated+'」属于发言或转述，不能直接作叙述明示。请标明实际来源，或选择另有旁白直接证明的结果并把 claim 指向该句。')
  }
}

// Unambiguous textual cues require explicit attribution to the report.
// Plain prescriptions or plans without any past action need no time data.
function checkReport({voice,timing,claim},refs){
  // A different speaker in the origin, or an unsigned rumour, cannot
  // supply a named reporter or a date for this claim.
  if(timing||voice!=='人物说法')return
  const words=refs[claim-1]?.quote??''
  const past=words.split(/[，。；！？“”「」]/u).some(part=>
    /(?:昨天|昨日|前天|刚|才|曾|最近).{0,7}(?:听说|听闻|接到|收到|得知|获悉)/u.test(part)||
    !/(?:明天|明日|即将|将要|打算|计划|准备|快要|就要|要是|假如|如果|可能|也许|能否|是否)/u.test(part)&&
    /(?:天|日|月|年|时辰)前.{0,16}了|已经?.{1,15}了|.{2,}了$/u.test(part))
  if(past)throw Error('发言中有先前的动作或接报。请用人物说法核对 timing 和所述事项。报告只证明发言，不补事发或得知日期。')
}

export function normalizeSummary(input,source,prior){
  const target=source.summary_target
  if(source.outline_target||!['plot','world'].includes(target?.section)||!validId(target.id))
    throw Error('需要单个已绑定的情节或环境档案')
  const {section,id,title,module=summaryModule}=target
  if(module!==summaryModule&&!isSlot(target))throw Error('事项板块与目标不符')
  text(title,'档案名',80)
  const old=prior?.item
  if(!Number.isSafeInteger(prior?.revision)||prior.revision<0||
    (prior.revision===0 ? old!==null : !old||old.id!==id||old.title!==title||old.section!==section||old.module!==module))
    throw Error('请先读取同一目标的 Main 版本')
  const historical=previousSummary(source,old)
  if(old){
    if(!Array.isArray(old.links)||old.links.some(link=>!validId(link)||link===id))throw Error('旧档关联无效')
    if(!old.evidence?.length||!historical&&!old.evidence.every(e=>{
      const point=chapterPoint(source,e)
      const ch=point&&source.chapters.find(c=>c.number===point.chapter)
      return ch&&ch.number<=source.through_chapter&&ch.paragraphs[point.paragraph-1]?.includes(e.quote)
    }))
      throw Error('旧档依据不在本次正文范围内或版本已变化，请重新比较')
  }
  const decision=input?.decision
  const required=summarySchema.required
  const explain=decision==='update'&&Object.hasOwn(input,'omitted')
  exact(input,decision==='unchanged'?required:[...required,'text','basis','evidence',...isSlot(target)?['fact']:[],...explain?['omitted']:[]])
  const beat=text(input.beat,'情节点',200)
  text(input.comparison,'新旧比较',500)
  if(decision==='unchanged'){
    checkClockLead(source,old,input.comparison,'comparison')
    return {beat,changes:[]}
  }
  if(decision!==(old?'update':'create'))throw Error(old?'已有摘要，请使用 update 或 unchanged':'没有旧摘要，请使用 create 或 unchanged')
  const {basis,evidence}=input
  const value=text(input.text,'完整摘要',800).trim()
  const limit=summaryLimit(section,prior,module)
  if(Array.from(value).length>limit)throw Error('单项新档限 '+limit+' 字。请重写，只留与题名直接有关且有引文的变化和条件，不能截断结论。')
  if(!['text','inference'].includes(basis))throw Error('摘要依据须为 text 或 inference')
  if(!Array.isArray(evidence)||evidence.length<1||evidence.length>8)throw Error('需要 1—8 条逐字引文')
  const refs=evidence.map(e=>anchor(e,source))
  if(new Set(refs.map(e=>JSON.stringify(e))).size!==refs.length)throw Error('同一处引文请勿重复提交')
  if(trackFor(module)&&input.fact){
    checkClaimVoice(source,input.fact,refs)
    checkTiming(input.fact,refs)
    if(source.author_request?.windowed)checkReport(input.fact,refs)
    if(source.author_request?.reporter){
      const {reporter}=source.author_request
      if(input.fact.by!==reporter||!input.fact.timing)
        throw Error('本次仅核对「'+reporter+'」转述的具体事件。请在同一事项标明 by、speaker、timing，逐项核对时间。查不到本人的发言用 unchanged。')
    }
  }
  const subject=trackFor(module)&&literalSubject(source)
  if(subject){
    const {anchor,claim,start,result}=input.fact??{}
    const tied=(s,n)=>typeof s==='string'&&s.includes(subject)&&refs[n-1]?.quote.includes(subject)
    if(!tied(start,anchor)&&!tied(result,claim))
      throw Error('所问名称已出现在原文。请在 start 与起点引文或 result 与判断引文中同时保留「'+subject+'」。仅旁证提及不够，无关结论用 unchanged。')
  }
  const focus=trackFor(module)&&ruleFocus(source)
  if(focus?.length){
    const endpoints=[input.fact?.anchor,input.fact?.claim].map(i=>refs[i-1]).filter(Boolean)
    const relevant=endpoints.some(e=>{
      const line=source.chapters.find(c=>c.number===e.chapter)?.paragraphs[e.paragraph-1]
      return focus.some(term=>line?.includes(term))
    })
    // A former custom in the first chapter must not license any action
    // in the last one. If the same chapter names the requested practice,
    // require its passage to be weighed as evidence or counterevidence.
    if(module==='core@1.rule-exception'&&endpoints.length===2&&endpoints[0].chapter!==endpoints[1].chapter){
      const end=source.chapters.find(c=>c.number===endpoints[1].chapter)
      const subject=focus.at(-1)
      if(end?.paragraphs.some(p=>p.includes(subject))&&
        !refs.some(r=>r.chapter===end.number&&r.quote.includes(subject)))
        throw Error('个案所在章另有直接提及「'+subject+'」的段落。请补引并核对它与当时有效安排的关系，不能将遵守新安排的普通行为当旧制例外。')
    }
    if(!relevant)throw Error('题名后半项也在正文中。起点或判断原段至少一处须对应「'+focus.join('、')+'」之一。只有背景相同的其他规则不登记，无法核实用 unchanged。')
  }
  if(old){
    // An ordinary follow-up answers the same question or pays off the
    // same setup. Correcting the original source is a separate operation.
    if(!historical&&keepOrigin(module)){
      const origin=old.evidence[old.fact.anchor-1]
      const point=chapterPoint(source,origin)
      const kept=refs[input.fact?.anchor-1]
      if(!point||!kept||kept.chapter!==point.chapter||kept.paragraph!==point.paragraph||!kept.quote.includes(origin.quote))
        throw Error('原问题、铺垫或规则的起点不能换成旁证或后来的另一项安排。保留 current.evidence 第 '+old.fact.anchor+' 条原引或同段扩引，anchor 指向它的新编号。需纠正起点时请先单独复核。')
    }
    checkOmissions(old,source,refs,input.omitted,historical)
    if(!historical&&old.fact?.timing){
      const note=[input.comparison,...(input.omitted??[]).map(o=>o.reason)].join('\n')
      const loss=unexplainedTimeLoss(source,old,{fact:input.fact,evidence:refs},note)
      if(loss)throw Error('comparison 缺少比较。'+loss)
    }
    if(explain&&basis===old.basis&&value===old.text.trim()&&
      (!historical||!input.omitted.every(o=>o.replacement)))throw Error('摘要内容未变，不能仅撤下旧引文')
  }
  return {beat,changes:[{id,section,title,module,text:value,basis,...isSlot(target)&&{fact:input.fact},links:[...(old?.links??[])],evidence:refs}]}
}

// Both sides come from the service: priorSummary after commit and the exact
// reviewed diff. A no-op, rejection or a different revision is not a write.
export function verifySummaryWrite(readBack,diff){
  if(!['approved','committed'].includes(diff?.status)||!diff.actor||!diff.reviewer||diff.actor===diff.reviewer||
    diff.changes?.length!==1)throw Error('需要单项且独立批准的摘要')
  const after=diff.changes[0].after
  if(after?.module!==summaryModule&&!isSlot(after)||!['plot','world'].includes(after.section)||!after.evidence?.length||
    !Number.isSafeInteger(after.expected_revision)||after.expected_revision<0||
    readBack?.revision!==after.expected_revision+1||!isDeepStrictEqual(readBack.item,after)||
    (isSlot(after)?!after.fact||diff.reviews?.length!==1||diff.reviews[0].decision!=='approved'||
        diff.reviews[0].id!==after.id||diff.reviews[0].module!==after.module||diff.reviews[0].key!==after.module.slice(7):
      !isDeepStrictEqual(readBack.worldOrigin,diff.worldOrigin)||!isDeepStrictEqual(readBack.plotReview,diff.plotReview)))
    throw Error('提交后 Main 摘要、版本或依据与审查结果不符')
  const {id,section,title,module,text,basis,links,evidence}=after
  return {revision:readBack.revision,id,section,title,module,text,basis,links,evidence,...after.fact&&{fact:after.fact}}
}

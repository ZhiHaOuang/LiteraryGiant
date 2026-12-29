import {chapterPoint} from './manuscript.js'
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
export const summaryLimit=(section,prior)=>prior?.item?800:section==='plot'?180:120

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
  if(!position(chapter)||!position(paragraph)||!selected||chapter>source.through_chapter||
    !selected.paragraphs[paragraph-1]?.includes(quote))throw Error('引文与所选章节或段落不符，请逐字核对第 '+chapter+' 章第 '+paragraph+' 段')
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

// The host supplies the identity and the exact revision the proposer saw.
// proposeSummary binds that revision and hashes the actual manuscript bytes.
export function normalizeSummary(input,source,prior){
  const target=source.summary_target
  if(source.outline_target||!['plot','world'].includes(target?.section)||!validId(target.id))
    throw Error('需要单个已绑定的情节或环境档案')
  const {section,id,title}=target
  text(title,'档案名',80)
  const old=prior?.item
  if(!Number.isSafeInteger(prior?.revision)||prior.revision<0||
    (prior.revision===0 ? old!==null : !old||old.id!==id||old.title!==title||old.section!==section||old.module!==summaryModule))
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
  exact(input,decision==='unchanged'?required:[...required,'text','basis','evidence',...explain?['omitted']:[]])
  const beat=text(input.beat,'情节点',200)
  text(input.comparison,'新旧比较',500)
  if(decision==='unchanged')return {beat,changes:[]}
  if(decision!==(old?'update':'create'))throw Error(old?'已有摘要，请使用 update 或 unchanged':'没有旧摘要，请使用 create 或 unchanged')
  const {basis,evidence}=input
  const value=text(input.text,'完整摘要',800).trim()
  const limit=summaryLimit(section,prior)
  if(Array.from(value).length>limit)throw Error('单项新档限 '+limit+' 字。请重写，只留与题名直接有关且有引文的变化和条件，不能截断结论。')
  if(!['text','inference'].includes(basis))throw Error('摘要依据须为 text 或 inference')
  if(!Array.isArray(evidence)||evidence.length<1||evidence.length>8)throw Error('需要 1—8 条逐字引文')
  const refs=evidence.map(e=>anchor(e,source))
  if(new Set(refs.map(e=>JSON.stringify(e))).size!==refs.length)throw Error('同一处引文请勿重复提交')
  if(old){
    checkOmissions(old,source,refs,input.omitted,historical)
    if(explain&&basis===old.basis&&value===old.text.trim()&&
      (!historical||!input.omitted.every(o=>o.replacement)))throw Error('摘要内容未变，不能仅撤下旧引文')
  }
  return {beat,changes:[{id,section,title,module:summaryModule,text:value,basis,links:[...(old?.links??[])],evidence:refs}]}
}

// Both sides come from the service: priorSummary after commit and the exact
// reviewed diff. A no-op, rejection or a different revision is not a write.
export function verifySummaryWrite(readBack,diff){
  if(!['approved','committed'].includes(diff?.status)||!diff.actor||!diff.reviewer||diff.actor===diff.reviewer||
    diff.changes?.length!==1)throw Error('需要单项且独立批准的摘要')
  const after=diff.changes[0].after
  if(after?.module!==summaryModule||!['plot','world'].includes(after.section)||!after.evidence?.length||
    !Number.isSafeInteger(after.expected_revision)||after.expected_revision<0||
    readBack?.revision!==after.expected_revision+1||!isDeepStrictEqual(readBack.item,after)||
    !isDeepStrictEqual(readBack.worldOrigin,diff.worldOrigin)||!isDeepStrictEqual(readBack.plotReview,diff.plotReview))
    throw Error('提交后 Main 摘要、版本或依据与审查结果不符')
  const {id,section,title,module,text,basis,links,evidence}=after
  return {revision:readBack.revision,id,section,title,module,text,basis,links,evidence}
}

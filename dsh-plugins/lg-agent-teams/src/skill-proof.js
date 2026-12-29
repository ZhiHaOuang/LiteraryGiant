import {chapterPoint} from './manuscript.js'
import {isDeepStrictEqual as same} from 'node:util'
import {checkSkillTarget,resolveSkill,useLinks} from './skill-scope.js'

const fail=reason=>{throw Error('技能写入回读不符：'+reason)}
const row=(item,key)=>item?.entries.find(e=>e.key===key)
const each=(object,convert)=>Object.fromEntries(Object.entries(object).map(([field,value])=>[field,convert(value)]))
const proof=(item,refs)=>refs.map(n=>{
  if(!Number.isSafeInteger(n)||!item.evidence[n-1])fail('引文编号无效')
  return item.evidence[n-1]
})

// Approved subsets may have different local evidence numbers. Resolve those
// numbers before comparing either the action or the surviving attributes.
function citations(item,key){
  const entry=row(item,key)
  if(!entry)return {fields:{}}
  const meta=item?.entryMeta?.find(m=>m.key===key)
  const {sources,...value}=entry
  const fields=each(meta?.fields??each(entry.structured,()=>sources),refs=>proof(item,refs))
  const uses=useLinks(entry,meta).map(({label,sources})=>({label,sources:proof(item,sources)}))
  return {fields,uses,value,sources:proof(item,sources),revision:meta?.revision}
}

function operation(item,key){
  const action=item.operations.find(op=>op.key===key)
  if(!action)fail('缺少操作')
  const {sources,field_sources,use_sources,...rest}=action
  const uses=use_sources?.map(({label,sources})=>({label,sources:proof(item,sources)}))
  return {...rest,uses,sources:proof(item,sources),fields:each(field_sources??{},refs=>proof(item,refs))}
}

function positions(source,proof){
  if(!proof?.length)fail('没有引文')
  return proof.map(e=>{
    const point=chapterPoint(source,e)
    const c=point&&source.chapters.find(ch=>ch.number===point.chapter)
    if(!c||!Number.isSafeInteger(c.number)||c.number<1||c.number>source.through_chapter||
        !Number.isSafeInteger(e.paragraph)||typeof e.quote!=='string'||!e.quote.trim()||
        !c.paragraphs[point.paragraph-1]?.includes(e.quote))fail('证据超出本次原文版本或段落')
    return point
  })
}

function perUse(source,uses){
  return uses?.length?{useEvidence:uses.map(({label,sources})=>({label,positions:positions(source,sources)}))}:{}
}

export function skillSnapshot(source,item){
  const key=resolveSkill(item,source.outline_target.skill)
  if(!key)return []
  const {value,fields,uses}=citations(item,key)
  if(value.suspended)return []
  return [{key,...value.structured,fieldEvidence:each(fields,refs=>positions(source,refs)),...perUse(source,uses)}]
}

function verifyFields(previous,current,action,members){
  const old=previous.value?.structured??{},now=current.value?.structured??{}
  const changed=[],kept=[],cleared=[]
  for(const field of new Set([...Object.keys(old),...Object.keys(now)])){
    if(!Object.hasOwn(now,field)){
      if(action.op!=='retire')fail('不能静默丢弃属性 '+field)
      cleared.push(field)
      continue
    }
    const evidence=current.fields[field]
    if(same(old[field],now[field])){
      if(!same(previous.fields[field],evidence))fail('沿用属性的原引文已被替换 '+field)
      kept.push(field)
      continue
    }
    const patch=action.structured?.[field]
    const added=action.fields[field]??action.sources
    const append=action.op==='extend'&&Array.isArray(old[field])
    const value=append?[...new Set([...old[field],...patch])]:patch
    const proof=append?[...previous.fields[field],...added.filter(e=>!previous.fields[field].some(p=>same(e,p)))]:added
    if(!same(now[field],value)||!same(evidence,proof))fail('属性与本次修订或其引文不符 '+field)
    if(now[field]===null)cleared.push(field)
    else changed.push(field)
  }
  if(!same({changed,kept,cleared},members))fail('属性级审查范围')
  if(action.op==='retire')return
  for(const row of action.uses??[]){
    if(!current.uses?.some(r=>same(r,row)))fail('用途与提交的引文不符')
  }
  if(same(old.uses,now.uses)||action.op==='extend'){
    for(const row of previous.uses??[]){
      if(!current.uses?.some(r=>same(r,row)))fail('原用途的引文被替换')
    }
  }
  const suspended=action.op==='suspend'?action.reason:action.resume?undefined:previous.value?.suspended
  if(current.value.suspended!==suspended||
      action.op==='suspend'&&!same(action.sources,current.fields['@suspended'])||
      action.resume&&!same(action.sources,current.fields['@resume']))fail('暂停或恢复依据')
}

// prior is the Main read AFTER commit. A pre-commit inspect() requires the
// actual commit receipt. A post-commit inspect() already carries it.
// Like outline-sync.verifyWrite, never count a reviewed or rejected proposal.
export function verifySkillWrite(prior,diff,review,source,receipt=diff){
  const [ref]=review.approved??[]
  if(!ref||!same([ref],review.approved)||!same(review.approved,diff.approved)||
      !same(review.rejected,diff.rejected)||!diff.token||diff.token!==review.token||receipt.token!==diff.token||
      review.status!==undefined&&!['approved','committed'].includes(review.status)||
      receipt.approved!==undefined&&!same(receipt.approved,diff.approved)||
      receipt.status!=='committed'||!['approved','committed'].includes(diff.status)||
      !diff.reviewer||diff.reviewer===diff.actor||diff.book_id!==source.book_id||diff.changes.length!==1)
    fail('需要同一作品的单项独立批准与提交回执')
  const {before,after}=diff.changes[0],target=source.outline_target
  const unit=diff.review_items.find(u=>u.ref===ref)
  const {id,module,key,op,members}=unit??{}
  if(!key||id!==target?.id||module!==target.module||!diff.reviews.some(r=>r.ref===ref&&r.decision==='approved'&&
      r.id===id&&r.module===module&&r.key===key))fail('审查对象')
  const base=after.expected_revision,item=prior.item
  if(prior.revision!==base+1||item?.expected_revision!==base||
      review.audit&&review.audit.revision!==base)fail('Main 版本')
  const member=source.author_request?.skill_member
  if(checkSkillTarget(target,before,after,[key],member)!==key||checkSkillTarget(target,before,item,undefined,member)!==key)fail('技能范围')
  const action=operation(item,key),current=citations(item,key)
  if(action.op!==op||!same(action,operation(after,key))||!same(current,citations(after,key)))fail('实际操作、值或引文')
  verifyFields(citations(before,key),current,action,members)
  const state=op==='retire'?'retired':current.value.suspended?'suspended':'active'
  return [{ref,key,op,state,...current.value&&{value:current.value.structured},
    ...state==='suspended'&&{suspended:current.value.suspended},...action.reason&&{reason:action.reason},
    evidence:positions(source,action.sources),fieldEvidence:each(current.fields,refs=>positions(source,refs)),...perUse(source,current.uses),members}]
}

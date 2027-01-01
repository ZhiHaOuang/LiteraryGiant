import {reviewFinding} from '../../lg-books/src/story-data/narrative-fields.js'
import {beliefTopicIssue} from './registration.js'
import {resolveItems} from './item-changes.js'
import {revision} from './storage.js'
import {fingerprint} from './contracts.js'

// Use the resolved values, not the author's prose, to tell the reviewer what
// actually changed. An omitted field is still effective even if a summary
// mistakenly says it was removed.
function memberDiff(previous,current){
  const members=entry=>{
    if(!entry)return {}
    const value=entry.structured
    return value&&typeof value==='object'&&!Array.isArray(value)?value:{$:value}
  }
  const old=members(previous),next=members(current)
  const changed=[],kept=[],cleared=[]
  for(const key of new Set([...Object.keys(old),...Object.keys(next)])){
    if(Object.hasOwn(old,key)&&Object.hasOwn(next,key)&&fingerprint(old[key])===fingerprint(next[key]))kept.push(key)
    else if(!Object.hasOwn(next,key)||next[key]===null)cleared.push(key)
    else changed.push(key)
  }
  return {changed,kept,cleared}
}

// A ref is scoped to one immutable, post-validation proposal. No-op updates
// have already been removed. Older whole-module batches keep their old API.
export function reviewUnits({changes},diff,{pending=false}={}){
  if(!changes.some(item=>item.operations||item.fact))return []
  const units=[]
  for(const [index,{id,module,operations,entries,fact,evidence,expected_revision}] of changes.entries()){
    const add=fields=>units.push({ref:'r'+(units.length+1),id,module,...fields})
    if(fact)add({key:module.slice(7),op:expected_revision?'update':'create',
      sources:evidence.map((_,i)=>i+1),fact})
    else if(!operations)add({op:'module'})
    else for(const {op,key,sources,review_group} of operations){
      const entry=diff&&entries.find(e=>e.key===key)
      const issue=pending&&op==='create'&&module==='core@2.state'&&entry?.facet==='knowledge'&&beliefTopicIssue(entry.structured)
      add({op,key,sources,...review_group&&{review_group},...issue&&{topic_issue:issue},
        ...diff&&{members:memberDiff(diff[index].before?.entries.find(e=>e.key===key),entry)}})
    }
  }
  return units
}

function validDecision(item,keys){
  if(!item||Object.keys(item).sort().join()!==keys||
    !['approved','rejected'].includes(item.decision)||typeof item.reason!=='string'||
    !item.reason.trim()||item.reason.length>1000)throw Error('每项需要 approved 或 rejected 和 1–1000 字的理由，请保留原判断并修正格式')
}

export function decide(units,input){
  if(!Array.isArray(input?.items)){
    if(units.some(u=>u.fact))throw Error('请按事项编号独立核对判断、归属和引文')
    if(units.length>1)throw Error('请按 review_items 的 ref 逐项审查，不可整批决定')
    validDecision(input,'decision,reason')
    if(!units.length)return {status:input.decision,reason:input.reason,reviews:[]}
    input={items:[{ref:units[0].ref,...input}]}
  }
  if(Object.keys(input).join()!=='items'||!units.length||input.items.length!==units.length)
    throw Error('请为每个审查编号提供且仅提供一个结论')
  const byRef=new Map(),groups=new Map()
  for(const item of input.items){
    const fact=units.find(u=>u.ref===item?.ref)?.fact
    if(fact&&item.decision==='approved'){
      // The second reader must independently locate the same decisive
      // passage and agree on the structured result. Free wording may differ.
      const {focus,...expected}=fact
      validDecision(item,'checked,decision,reason,ref')
      if(fingerprint(item.checked??null)!==fingerprint(fact.anchor?reviewFinding(fact):expected))throw Error('独审的阶段、进度、规则归属或依据与提议不符')
    }else validDecision(item,'decision,reason,ref')
    byRef.set(item.ref,item)
  }
  const reviews=units.map(({ref,id,module,key,review_group})=>{
    const result=byRef.get(ref)
    if(!result)throw Error('缺失或重复的审查编号 '+ref)
    const {decision,reason}=result
    if(review_group){
      if(groups.has(review_group)&&groups.get(review_group)!==decision)
        throw Error('相互依赖的事项须共同批准或退回 '+review_group)
      groups.set(review_group,decision)
    }
    return {ref,id,module,key:key??null,decision,reason}
  })
  const count=reviews.filter(r=>r.decision==='approved').length
  const reason=reviews.length===1?reviews[0].reason:`通过 ${count} 项，退回 ${reviews.length-count} 项`
  return {status:count?'approved':'rejected',reason,reviews}
}

export function readReviews(db,token){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_item_reviews'").get())return []
  return db.prepare(`SELECT ref,id,module,item_key AS key,decision,reason FROM lg_outline_item_reviews
    WHERE token=? ORDER BY length(ref),ref`).all(token)
}

export function storeReviews(db,token,reviews){
  if(!reviews.length)return
  const insert=db.prepare('INSERT INTO lg_outline_item_reviews(token,ref,id,module,item_key,decision,reason) VALUES(?,?,?,?,?,?,?)')
  for(const {ref,id,module,key,decision,reason} of reviews)insert.run(token,ref,id,module,key,decision,reason)
}

export function reviewSummary(reviews){
  if(!reviews.length)return {}
  const approved=[],rejected=[]
  for(const r of reviews)(r.decision==='approved'?approved:rejected).push(r.ref)
  return {approved,rejected,partial:!!(approved.length&&rejected.length)}
}

// Only carry an approved patch across revisions made by operations on other
// keys. A full replacement, a same-key change (even if later undone), or a
// shared link edit needs a fresh comparison. Never merge by last-write-wins.
function latestBase(db,after,keys){
  const {id,module,expected_revision}=after
  const current=db.prepare('SELECT revision FROM lg_outline_heads WHERE id=? AND module=?').get(id,module)?.revision??0
  if(current===expected_revision)return current
  const later=db.prepare(`SELECT item FROM lg_outline_revisions
    WHERE id=? AND module=? AND revision>? ORDER BY revision`).all(id,module,expected_revision)
  const links=revision(db,id,module,expected_revision)?.links??[]
  if(later.length!==current-expected_revision||JSON.stringify(links)!==JSON.stringify(after.links))
    throw Error('Main 版本或关联已变化，请重新比较')
  for(const row of later){
    const item=JSON.parse(row.item)
    if(!item.operations?.length||item.operations.some(a=>keys.has(a.key))||JSON.stringify(item.links)!==JSON.stringify(links))
      throw Error('Main 事项版本已变化，请重新比较')
  }
  return current
}

// A split decision must never copy prose, citations, or links that belonged
// only to a rejected operation into the new Main revision.
export function approvedChanges(db,proposal,reviews,catalog){
  if(proposal.item_review||reviews.length){
    const units=reviewUnits(proposal)
    if(!reviews.length||units.length!==reviews.length||units.some(({ref,id,module,key},i)=>{
      const saved=reviews[i]
      return saved.ref!==ref||saved.id!==id||saved.module!==module||saved.key!==(key??null)
    }))throw Error('分项审查记录不完整，请核查候选')
  }
  if(!reviews.length)return proposal
  const partial=reviews.some(r=>r.decision==='rejected')
  const changes=[]
  for(const item of proposal.changes){
    const decisions=reviews.filter(r=>r.id===item.id&&r.module===item.module&&r.decision==='approved')
    if(!decisions.length)continue
    if(!item.operations){changes.push(item);continue}
    const keys=new Set(decisions.map(r=>r.key))
    const expected_revision=latestBase(db,item,keys)
    if(!partial&&expected_revision===item.expected_revision){changes.push(item);continue}
    const before=revision(db,item.id,item.module,expected_revision)
    const operations=item.operations.filter(a=>keys.has(a.key))
    const linked=new Set(operations.flatMap(a=>[a.event_id,a.target_id]).filter(Boolean))
    const links=partial?item.links.filter(id=>linked.has(id)):item.links
    const next=resolveItems({...item,expected_revision,operations,links},before,catalog)
    if(next.operations.length!==keys.size)throw Error('已审查事项发生变化，请重新比较')
    if(!operations.every(a=>a.op==='support')){
      const category=catalog.categories.find(c=>'core@2.'+c.id===item.module)
      next.text=item.title+' · '+category.label+'（当前 '+next.entries.length+' 项）'
      next.basis='inference'
    }
    changes.push(next)
  }
  return {...proposal,changes}
}

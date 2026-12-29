import {isDeepStrictEqual} from 'node:util'
import {beliefWording} from './outline-facts.js'

// This selector is created by the host, never by a team member. A
// similarly named question, a suspended record or a newly reassigned title
// must not silently become a request for all knowledge about this subject.
export function selectBelief(item,holder,subject,topic){
  const rows=item?.section==='people'&&item.id===holder.id&&item.title===holder.title&&item.module==='core@2.state'
    ?item.entries.filter(e=>e.facet==='knowledge'&&e.structured?.target===subject&&e.structured.topic===topic):[]
  const [row]=rows
  if(rows.length!==1||!row.key||row.suspended)return
  return {key:row.key,topic}
}

export function includesBelief(source,entry){
  const only=source.author_request?.belief_item
  return entry.structured?.target===source.outline_target.subject&&
    (!only||entry.key===only.key&&entry.facet==='knowledge'&&!entry.suspended&&entry.structured.topic===only.topic)
}

// The original topic alone cannot prevent using an old key for another
// question. Reject an unambiguous literal match to a sibling's conclusion.
// Broader paraphrases still need a separate reader's judgment.
export function assertNamedProposal(source,item,changes){
  const only=source.author_request?.belief_item
  if(!only||!changes.length)return
  const {subject}=source.outline_target
  const old=selectBelief(item,source.outline_target,subject,only.topic)
  const [change]=changes
  if(changes.length!==1||old?.key!==only.key||change.op!=='update'||change.key!==only.key||change.topic!==only.topic)
    throw Error('仅可更新作者指定的那一项，不可另建、撤下、换题或改动其他判断')
  const wording=text=>beliefWording(text,subject)
  const match=e=>e.facet==='knowledge'&&e.structured.target===subject&&
    wording(e.structured.conclusion)===wording(change.conclusion)
  if(!item.entries.some(e=>e.key===only.key&&match(e))&&item.entries.some(match))
    throw Error('新判断已对应其他题名，不能借指定题名改写')
}

// Evidence numbers are local to a revision. Resolve each sibling's full
// references and field assignments before comparing it with another edition.
function siblings(item,key){
  const refs=ns=>ns.map(n=>item.evidence[n-1])
  const meta=new Map(item.entryMeta?.map(m=>[m.key,m]))
  return item.entries.filter(e=>e.key!==key).map(({sources,...entry})=>{
    const m=meta.get(entry.key)
    return {...entry,sources:refs(sources),revision:m?.revision,
      fields:Object.fromEntries(Object.entries(m?.fields??{}).map(([k,v])=>[k,refs(v)]))}
  })
}

export function checkNamedWrite(source,diff,actual){
  const scope=source?.author_request,only=scope?.belief_item
  if(!only)return
  const {key,topic}=only,holder=source.outline_target
  const [{before,after}]=diff.changes
  const [unit]=diff.review_items
  const valid=item=>selectBelief(item,holder,holder.subject,topic)?.key===key
  if(scope.allowed!==true||!scope.selection_id||holder.module!=='core@2.state'||diff.changes.length!==1||
    diff.approved?.length!==1||diff.review_items.length!==1||unit.ref!==diff.approved[0]||
    unit.op!=='update'||unit.key!==key||!valid(before)||!valid(after)||after.operations?.length!==1||
    after.operations[0].op!=='update'||after.operations[0].key!==key)
    throw Error('独审结果与本次单项更新不符')
  const get=item=>item.entries.find(e=>e.key===key)
  assertNamedProposal(source,before,[{op:'update',key,topic,conclusion:get(after).structured.conclusion}])
  const others=siblings(before,key)
  for(const item of actual?[after,actual]:[after]){
    if(!valid(item)||get(item).target_id!==get(before).target_id||!isDeepStrictEqual(others,siblings(item,key)))
      throw Error('指定判断之外的事项或依据发生变化，请重新核对')
  }
}

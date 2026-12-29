import {beliefChecks,chapterOrder,characterNameIndex,comparePosition,sourcePositions} from './service.js'
import {reviewedPersonHistory,sourceCheck} from './storage.js'

const valueOf=e=>[e.structured.stance,e.structured.conclusion,e.structured.method]

// Author-only view of still-registered questions. A previous edition must
// stand on its own at the requested passage. Never trim a later citation
// from a statement to make it fit, or walk across a break in the key chain.
export function beliefsThrough(db,id,revision,end,lookup){
  return beliefsByPassage(db,id,revision,[end],lookup).get(end)
}

// One backwards cursor per holder, shared by all the cited paragraphs.
// Unrelated edits must not use up an item's history. Keep just the current
// snapshot and the unanswered (item, paragraph) pairs, never all editions.
export function beliefsByPassage(db,id,revision,ends,lookup){
  const order=chapterOrder(db),check=sourceCheck(db,{manuscript:true})
  const results=new Map(ends.map(end=>[end,[]]))
  const open=new Map()
  let conflicts
  for(const item of reviewedPersonHistory(db,id,'core@2.state',revision)){
    if(item.expected_revision===revision-1){
      const held=new Set()
      for(const group of beliefChecks(db,{...item,revision},lookup))
        for(const key of group.held)held.add(key)
      for(const e of item.entries)if(e.facet==='knowledge'&&!e.suspended&&!held.has(e.key))
        open.set(e.key,{latest:e,pending:new Map(ends.map(end=>[end,null]))})
    }
    const byKey=new Map(item.entries.map(e=>[e.key,e]))
    for(const [key,{latest,pending}] of open){
      const e=byKey.get(key)
      if(e?.facet!=='knowledge'||e.suspended||e.target_id!==latest.target_id||
        e.structured.target!==latest.structured.target||e.structured.topic!==latest.structured.topic){
        open.delete(key)
        continue
      }
      const evidence=e.sources.map(n=>item.evidence[n-1])
      const points=evidence.every(q=>q&&check(q))&&sourcePositions(order,evidence)
      if(!points?.length){
        open.delete(key)
        continue
      }
      for(const [end,required] of pending){
        if(required&&valueOf(e).some((v,i)=>v!==required[i])){
          pending.delete(end)
          continue
        }
        const offsets=points.map(p=>comparePosition(p,end))
        if(!offsets.every(Number.isFinite)){
          pending.delete(end)
          continue
        }
        if(offsets.some(d=>d>0)){
          // Later support can add citations without changing the claim.
          // Only that same judgment can be shown with the earlier proof.
          if(offsets.some(d=>d<=0))pending.set(end,valueOf(e))
          continue
        }
        const {target,topic,stance,method,conclusion}=e.structured
        if(!e.target_id)conflicts??=characterNameIndex(db).conflicts
        const ambiguous=!e.target_id&&conflicts.has(target.normalize('NFKC').trim())
        results.get(end).push({target,topic,stance,method,conclusion,sourcePositions:points,...ambiguous&&{targetAmbiguous:true}})
        pending.delete(end)
      }
      if(!pending.size)open.delete(key)
    }
    if(!open.size)break
  }
  for(const items of results.values())items.sort((a,b)=>comparePosition(a.sourcePositions.at(-1),b.sourcePositions.at(-1)))
  return results
}

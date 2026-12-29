import {resolveSkill} from './skill-scope.js'

const normalize=s=>typeof s==='string'?s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,''):''

// Narrow only a whole-book, host-located task. A chosen cutoff, a shared
// quote or an uncertain binding must never be widened or silently dropped.
// Keep the complete snapshot for revision, sibling and change checks.
export function targetEvidence(item,target){
  const all=item?.evidence??[]
  if(!target||item?.section!=='people'||item.id!==target.id||item.module!==target.module||
      !Array.isArray(item.entries)||!item.entries.length)return all
  let unrelated
  if(target.module==='core@2.state'&&normalize(target.subject)){
    const name=normalize(target.subject)
    unrelated=e=>{
      const other=normalize(e.structured?.target)
      return e.facet==='knowledge'&&!e.target_id&&other&&!other.includes(name)&&!name.includes(other)
    }
  }else if(target.module==='core@2.ability'&&target.skill){
    const key=resolveSkill(item,target.skill)
    unrelated=e=>e.facet==='skill'&&e.key!==key
  }else return all
  const keep=new Set(),other=new Set(),keys=new Set()
  for(const entry of item.entries){
    if(!entry?.key||keys.has(entry.key)||!Array.isArray(entry.sources)||!entry.sources.length)return all
    keys.add(entry.key)
    const refs=unrelated(entry)?other:keep
    for(const n of entry.sources){
      if(!Number.isInteger(n)||!all[n-1])return all
      refs.add(n)
    }
  }
  for(const op of item.operations??[]){
    if(op.op==='retire'||!keys.has(op.key))for(const n of op.sources)keep.add(n)
  }
  return all.filter((_,i)=>!other.has(i+1)||keep.has(i+1))
}

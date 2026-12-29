import {fingerprint} from './contracts.js'
import {skillUses} from './item-changes.js'
import {revision} from './storage.js'

// A legacy entry with several sources cannot attribute each one to
// every member. Use explicit field bindings, or a single common source.
export function skillMemberSources({item,entry,meta},member){
  const refs=meta?.fields?.[member]??(entry.sources.length===1?entry.sources:[])
  if(refs.length&&refs.every(n=>entry.sources.includes(n)&&item.evidence[n-1]))return refs
}

// Share one bounded cache across the fields of this dossier. Only committed
// snapshots with the same holder, item key and name belong to the chain.
export function skillSnapshots(db,ability,latest){
  const snapshots=new Map([[ability.revision,latest]])
  return function read(number,key,name){
    if(!snapshots.has(number)){
      if(snapshots.size>24)return // latest plus at most 24 shared historical reads
      snapshots.set(number,revision(db,ability.id,ability.module,number))
    }
    const item=snapshots.get(number)
    if(item?.id!==ability.id||item.module!==ability.module||item.section!=='people'||item.expected_revision!==number-1)return
    const entry=item.entries?.find(e=>e.key===key)
    if(entry?.facet!=='skill'||entry.structured?.name!==name)return
    return {item,entry,meta:item.entryMeta?.find(e=>e.key===key)}
  }
}

// Revisions renumber their evidence. Compare the actual citations, never
// their offsets. A set of labels in one append shares its complete proof.
function citations(state,refs=state?.meta?.fields?.uses){
  if(!Array.isArray(refs)||!refs.length)return
  const rows=refs.map(n=>state.item.evidence[n-1])
  if(rows.every(Boolean))return rows.map(fingerprint)
}
const same=(a,b)=>Array.isArray(a)&&a.length===b?.length&&a.every((v,i)=>v===b[i])

// Read-only compatibility for skills with a mixture of old collective
// citations and individually attributed uses. Reuse the history read budget.
// A gap, replacement, or ambiguous append never yields a guessed partition.
export function skillUseGroups(entry,revision,read){
  const {uses,name}=entry.structured
  if(entry.suspended||!Array.isArray(uses)||uses.length<2||new Set(uses).size!==uses.length)return
  const snapshot=n=>read(n,entry.key,name)
  let state=snapshot(revision)
  if(!state)return
  const known=new Set(skillUses(state.entry,state.meta).map(row=>row.label))
  let remaining=uses.length-known.size
  if(!remaining)return
  // Historical offsets are never addressable by the reader. Rebind each
  // citation to this exact use field in the independently reviewed head.
  const current=new Map()
  for(const n of state.meta?.fields?.uses??[]){
    const row=state.item.evidence[n-1]
    if(!row||!state.entry.sources.includes(n))return
    current.set(fingerprint(row),n)
  }
  const groups=[]
  function include(after,start,labels,refs){
    if(labels.every(label=>known.has(label)))return true
    if(labels.some(label=>known.has(label)))return false
    const sources=citations(after,refs)?.map(key=>current.get(key))
    if(!sources?.length||!sources.every(Boolean))return false
    groups.unshift({indexes:labels.map((_,i)=>start+i),sources})
    remaining-=labels.length
    return true
  }
  let ceiling=revision
  while(remaining){
    const at=state.meta?.revision
    if(!Number.isSafeInteger(at)||at<1||at>ceiling)return
    const after=snapshot(at),labels=after?.entry.structured.uses
    const refs=citations(after)
    if(!refs||after.entry.suspended||!same(labels,state.entry.structured.uses)||!same(refs,citations(state)))return
    const action=after.item.operations?.find(op=>op.key===entry.key)
    if(!action)return
    if(action.op==='create'||action.op==='update'&&action.structured?.uses){
      if(!include(after,0,labels,after.meta.fields.uses))return
      break
    }
    if(at===1)return
    const before=snapshot(at-1)
    if(!before||before.entry.suspended)return
    const prior=before.entry.structured.uses??[]
    const previous=prior.length?citations(before):[]
    if(!previous)return
    if(same(labels,prior)){
      if(!same(refs,previous))return
    }else{
      const added=action.structured?.uses
      const sources=action.field_sources?.uses??action.sources
      const extra=citations(after,sources)
      if(action.op!=='extend'||!Array.isArray(added)||!same(labels,[...prior,...added])||
        !extra||!same(refs,[...new Set([...previous,...extra])])||!include(after,prior.length,added,sources))return
    }
    state=before
    ceiling=at-1
  }
  if(!remaining&&groups.length&&(known.size||groups.length>1))return groups
}

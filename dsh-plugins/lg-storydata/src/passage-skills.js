import {skillMemberSources} from './skill-use-history.js'
import {addBookProofs,chapterOrder,comparePosition,sourcePositions} from './service.js'
import {reviewedPersonHistory,sourceCheck} from './storage.js'

// Only needed when one of the cited passages changed. Reuse the dossier's
// proof rules, including grouped and separately attributed uses. Never count
// individually surviving quotes from a member that needs all its sources.
export function supportedSkillPositions(db,record,revision,affected,check){
  const {id,module,section}=record
  const rows=affected.map(e=>({...e,id,module,section,revision}))
  addBookProofs(db,rows,check,{sourceDetails:true})
  const results=[]
  for(const {skillProof:proof} of rows){
    const positions=proof?.fieldPositions
    if(!positions?.name?.length)continue
    const points=Object.values(positions).flat()
    if(!positions.uses){
      for(const row of proof.usePositions??[])points.push(...row.positions)
      for(const group of proof.useGroups??[])points.push(...group.positions)
    }
    results.push(points)
  }
  return results
}

// A later ability update need not change the name, conditions, or existing
// uses. Read the approved field proofs, never the merged prose or summary.
export function skillsThrough(db,id,revision,end,options){
  return skillsByPassage(db,id,revision,[end],options).get(end)
}

const before=(points,end)=>points?.length&&points.every(p=>comparePosition(p,end)<=0)
const later=(points,end)=>points?.length&&points.every(p=>comparePosition(p,end)>0)

function addUses(fields,uses,proof,end,splitUses){
  if(!uses?.length)return
  const add=(labels,points)=>{
    if(labels.length&&before(points,end))fields.push({member:'uses',value:labels,sourcePositions:points})
  }
  // Keep collective legacy evidence intact. Even if all uses are in range,
  // paragraph comparison must only show uses attributable to this passage.
  const separate=splitUses&&(proof.usePositions?.length||proof.useGroups?.length)
  if(!separate&&before(proof.fieldPositions.uses,end))add(uses,proof.fieldPositions.uses)
  else{
    for(const row of proof.usePositions??[])add([row.label],row.positions)
    for(const group of proof.useGroups??[])add(group.indexes.map(i=>uses[i]),group.positions)
  }
}

function positionsFor(item,entry,member,check,order){
  const meta=item.entryMeta?.find(m=>m.key===entry.key)
  const refs=skillMemberSources({item,entry,meta},member)
  const rows=refs?.map(n=>item.evidence[n-1])
  return rows?.every(check)&&sourcePositions(order,rows)
}

// The dossier preview shows recent changes. A specific passage may predate
// that preview. Resolve only the requested fields in one continuous scan.
export function skillsByPassage(db,id,revision,ends,{splitUses=false}={}){
  const results=new Map(ends.map(end=>[end,[]]))
  const check=sourceCheck(db,{manuscript:true})
  const pending=[]
  let next,order
  for(const item of reviewedPersonHistory(db,id,'core@2.ability',revision)){
    if(!next){
      const skills=item.entries.filter(e=>e.facet==='skill'&&!e.suspended)
        .map(e=>({...e,id,section:item.section,module:item.module,revision}))
      addBookProofs(db,skills,check,{sourceDetails:true,skillPreview:false})
      for(const {key,structured,skillProof:proof} of skills){
        const positions=proof?.fieldPositions
        const search=new Map()
        for(const [end,items] of results){
          if(!before(positions?.name,end))continue
          const fields=[]
          for(const member of ['level','performance','condition','limit','cost']){
            const value=structured[member],points=positions[member]
            if(typeof value==='string'&&value&&before(points,end))fields.push({member,value,sourcePositions:points})
            else if(Object.hasOwn(structured,member)&&later(points,end)){
              // Reserve the display order. Unanswered fields are removed below.
              const slot={member}
              fields.push(slot)
              if(!search.has(member))search.set(member,[])
              search.get(member).push({slot,end})
            }
          }
          addUses(fields,structured.uses,proof,end,splitUses)
          items.push({name:structured.name,sourcePositions:positions.name,fields})
        }
        for(const [member,requests] of search)pending.push({key,name:structured.name,member,requests})
      }
    }else{
      order??=chapterOrder(db)
      for(let i=pending.length-1;i>=0;i--){
        const job=pending[i],{key,name,member}=job
        const old=item.entries.find(e=>e.key===key)
        const newer=next.entries.find(e=>e.key===key)
        if(old?.facet!=='skill'||old.suspended||old.structured.name!==name){
          pending.splice(i,1)
          continue
        }
        const value=old.structured[member]
        if(value===newer.structured[member])continue
        // A missing value breaks the chain. A proven explicit removal in
        // the newer edition still lets us see what held before that removal.
        const previous=value&&positionsFor(item,old,member,check,order)
        const updated=previous&&positionsFor(next,newer,member,check,order)
        job.requests=job.requests.filter(({end,slot})=>{
          if(typeof value!=='string'||!later(updated,end))return false
          if(later(previous,end))return true
          if(before(previous,end))Object.assign(slot,{value,sourcePositions:previous})
          return false
        })
        if(!job.requests.length)pending.splice(i,1)
      }
    }
    if(!pending.length)break
    next=item
  }
  for(const items of results.values())for(const skill of items)skill.fields=skill.fields.filter(f=>f.sourcePositions)
  return results
}

import {tracks} from '../../lg-books/src/story-data/narrative-fields.js'
const labels=domain=>tracks.filter(t=>t.section===domain).map(t=>t.label).join('、')
import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import {referenceFields,searchablePayload} from '../../lg-books/src/story-data/reference-fields.js'

// These labels are query vocabulary, never examples or facts. An ordinary
// earlier chapter selection cannot reveal custom fields from today's profile.
export function lookupDirectory(task,source,service){
  const directory={}
  const domain=source?.archive_domain
  if(task.story_access==='archive'||task.story_access==='continuation'){
    if(!domain||domain==='all'||domain==='people'){
      const people=[]
      const protocol=service?.registration?.()
      for(const group of protocol?.categories??[]){
        const fields=[]
        for(const {label} of group.fields){
          if(Buffer.byteLength(JSON.stringify([...people,[group.label,...fields,label]]))>960)break
          fields.push(label)
        }
        if(fields.length)people.push([group.label,...fields])
      }
      if(people.length)directory.people=people
    }
    if(!domain||domain==='all'||domain==='plot')directory.plot='facet 事件进度、'+labels('plot')+'。区分计划、行动和结果。伏笔为阅读推断。'
    if(!domain||domain==='all'||domain==='world')directory.world='facet 规则归属、'+labels('world')+'。保留主体、范围及来源，个案不推为通则。'
  }
  if(task.story_access!=='archive'){
    const types=new Set((source?.records??[]).filter(visibleRecord).map(r=>r.type))
    const pairs=Object.entries(catalog).filter(([type])=>types.has(type)).map(([type,spec])=>[type,spec.label])
    if(pairs.length)directory.records=Object.fromEntries(pairs)
  }
  if(!Object.keys(directory).length)return
  return {note:'仅为检索目录，不表示已有事实。people 各行是类别和字段名，records 是选章类型与名称，均可单独用作 facet。',...directory}
}

export function visibleRecord(r){
  return r.approval==='candidate'||r.approval==='confirmed'
}
export function recordLabel(type){
  return Object.hasOwn(catalog,type)?catalog[type].label:undefined
}

// Resolve only direct entity references in the pinned, readable projection.
// Deliberately no reverse book index, inferred identity or multi-hop expansion.
const normalize=s=>s.normalize('NFKC').trim().toLowerCase()
export function entityIndex(records){
  const entities=new Map(),owners=new Map(),ambiguous=new Set()
  for(const item of records){
    if(item.type!=='entity'||!item.id)continue
    entities.set(item.id,item)
    for(const name of [item.title,item.payload?.name,...item.payload?.aliases??[]]){
      if(!name)continue
      const key=normalize(name)
      if(owners.has(key)&&owners.get(key)!==item.id)ambiguous.add(key)
      owners.set(key,item.id)
    }
  }
  return {entities,ambiguous}
}

export function recordSection(r,entity){
  if(['knowledge','relation','portrait','role_assignment'].includes(r.type))return 'people'
  if(['event','thread','revelation','plan','requirement','analysis'].includes(r.type))return 'plot'
  if(['world_rule','scene'].includes(r.type))return 'world'
  if(r.type!=='entity'&&r.type!=='state')return
  const kind=entity?.payload?.entity_kind
  if(kind)return kind==='character'?'people':'world'
  if(r.name)return 'people'
}

// Free text can be searched, but an internal ID is not a person's name.
export function recordText(record){
  return searchablePayload(record,{})
}

export function relatedMatches(record,{entities,ambiguous},words){
  const links=[],missing=new Set(words)
  for(const [field,kind] of Object.entries(referenceFields(record.type))){
    if(kind!=='entity')continue
    for(const id of [record.payload?.[field]].flat()){
      const entity=entities.get(id)
      const name=entity?.payload?.name??entity?.title
      if(!name)continue
      const aliases=entity.payload?.aliases??[]
      const matched=[name,...aliases].filter(label=>{
        const found=words.filter(w=>normalize(label).includes(w))
        for(const word of found)missing.delete(word)
        return found.length>0
      })
      if(!matched.length)continue
      const used=matched.filter(s=>s!==name)
      links.push({field,name,approval:entity.approval,...used.length&&{aliases:used},
        ...matched.some(s=>ambiguous.has(normalize(s)))&&{nameAmbiguous:true}})
    }
  }
  if(!missing.size)return links
}

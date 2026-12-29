import {fingerprint} from './contracts.js'
import {checkRegistrationItem,checkItemIdentity,moduleFor} from './registration.js'

const unique=values=>[...new Set(values)]
const same=(a,b)=>a===b||(objectLike(a)&&objectLike(b)&&fingerprint(a)===fingerprint(b))
const objectLike=value=>value!==null&&typeof value==='object'
const content=({sources,...value})=>value
const object=value=>objectLike(value)&&!Array.isArray(value)
const attrs=value=>object(value)?value:{$:value}
const refs=entry=>Object.keys(attrs(entry.structured)).concat(
  ['scope','nature','event_id','target_id','suspended'].filter(k=>Object.hasOwn(entry,k)).map(k=>'@'+k))

// Operations only name new evidence. Re-index the surviving field-level citations
// in the immutable review snapshot, including entries untouched by this request.
function citations(before,item){
  const evidence=[],numbers=new Map()
  function add(source){
    if(!source)throw Error('事项缺少对应原文依据')
    const id=fingerprint(source)
    if(!numbers.has(id))numbers.set(id,evidence.push(source))
    return numbers.get(id)
  }
  const previous=n=>add(before.evidence[n-1])
  const incoming=n=>add(item.evidence[n-1])
  return {evidence,previous,incoming}
}

function mergeValue(value,patch,append){
  if(object(value)&&object(patch)){
    if(!Object.keys(patch).length)throw Error('更新属性不能为空')
    const changes=Object.entries(patch).map(([k,v])=>
      [k,mergeValue(Object.hasOwn(value,k)?value[k]:undefined,v,append)])
    return {...value,...Object.fromEntries(changes)}
  }
  if(!append)return patch
  if(patch==null)throw Error('补充需要提供具体值')
  if(value==null)return patch
  if(Array.isArray(value)&&Array.isArray(patch))return unique([...value,...patch])
  throw Error('补充不能覆盖已有属性，请使用更新')
}

// Whole-list citations are still authoritative for earlier packets. Only
// attribute them to a specific use if that list had just one label.
export function skillUses(entry,meta){
  if(entry?.facet!=='skill'||!Array.isArray(entry.structured?.uses))return []
  const values=entry.structured.uses,refs=meta?.fields?.uses
  if(!refs?.length)return []
  if(!meta.useSources)return values.length===1?[{label:values[0],sources:refs}]:[]
  return meta.useSources.filter(row=>values.includes(row.label)&&row.sources.length&&row.sources.every(n=>refs.includes(n)))
}

const mapUses=(rows,remap)=>rows.map(({label,sources})=>({label,sources:sources.map(remap)}))

function resolveUses(entry,prior,info,action,fields){
  const labels=entry.structured?.uses
  if(entry.facet!=='skill'||!Array.isArray(labels))return
  const old=skillUses(prior,info)
  const supplied=action.use_sources??[]
  const was=prior?.structured?.uses??[]
  // Never silently replace a retained label's proof during an append.
  if(supplied.length){
    if(labels.some(v=>!was.includes(v)&&!supplied.some(r=>r.label===v)))
      throw Error('新增用途须逐个给出引文')
    if((action.op==='extend'||same(labels,was))&&supplied.some(r=>was.includes(r.label)))
      throw Error('保留的用途不能借补充替换原引文')
  }
  const rows=labels.flatMap(label=>{
    const row=supplied.find(r=>r.label===label)??old.find(r=>r.label===label)
    return row&&row.sources.every(n=>fields.uses?.includes(n))?[row]:[]
  })
  return rows.length?rows:undefined
}

function mapOperation(input,remap){
  const result={...input,sources:input.sources.map(remap)}
  if(input.field_sources){
    result.field_sources=Object.fromEntries(Object.entries(input.field_sources).map(([key,refs])=>{
      if(!object(input.structured)||!Object.hasOwn(input.structured,key)||refs.some(n=>!input.sources.includes(n)))
        throw Error('属性引文须对应本次提交的结构成员，编号必须属于该事项的 sources')
      return [key,refs.map(remap)]
    }))
  }
  if(input.use_sources){
    const labels=input.structured?.uses,allowed=input.field_sources?.uses??input.sources
    if(!Array.isArray(labels)||!['create','extend','update'].includes(input.op)||
       new Set(input.use_sources.map(r=>r.label)).size!==input.use_sources.length||
       input.use_sources.some(r=>!labels.includes(r.label)||r.sources.some(n=>!allowed.includes(n))))
      throw Error('逐用途引文须指向本次 uses 内的唯一标签和对应属性的引文编号')
    result.use_sources=mapUses(input.use_sources,remap)
  }
  return result
}

function applyOne(previous,action,group){
  const {op,key,sources,field_sources,use_sources,review_group,facet,structured,reason,resume,...meta}=action
  const changes=Object.keys(meta).length||structured!==undefined
  if((op==='create')!==Boolean(facet)||(['retire','suspend'].includes(op)&&!reason)
      ||(resume&&op!=='update')||(!['create','update','extend'].includes(op)&&changes)
      ||(op==='extend'&&Object.keys(meta).length))throw Error('事项操作与所给参数不匹配')
  if(op==='create'){
    if(previous)throw Error('同一事项已经存在，请沿用原 key 更新')
    if(structured==null)throw Error('新增事项需要结构值')
    return {key,facet,structured,...meta,sources}
  }
  if(!previous)throw Error('找不到要变更的事项 '+key)
  if(op==='retire')return null
  if(op==='support')return previous
  if(op==='suspend'){
    if(!((group==='ability'&&previous.facet==='skill')||(group==='state'&&previous.facet==='goal')))
      throw Error('只能暂停技能或目标')
    return {...previous,suspended:reason}
  }
  if(!changes&&!resume)throw Error('需要提供变更的属性')
  if(resume&&!previous.suspended)throw Error('此事项未暂停')
  const result={...previous,...meta}
  if(resume)delete result.suspended
  if(structured!==undefined)result.structured=mergeValue(previous.structured,structured,op==='extend')
  return result
}

function priorFields(entry,meta,previous){
  const fields=meta?.fields??Object.fromEntries(refs(entry).map(k=>[k,entry.sources]))
  return Object.fromEntries(Object.entries(fields).map(([k,list])=>[k,list.map(previous)]))
}

function changedFields(old,entry,fields,action){
  const {op,sources}=action
  if(op==='support'){
    const added=sources.filter(n=>!Object.values(fields).flat().includes(n))
    if(added.length)fields['@support']=[...fields['@support']??[],...added]
    return fields
  }
  const was=attrs(old?.structured),now=attrs(entry.structured)
  // Explicitly restating an unchanged name or topic does not rewrite its proof.
  const result=Object.fromEntries(refs(entry).map(key=>{
    const unchanged=old&&(key.startsWith('@')?same(old[key.slice(1)],entry[key.slice(1)]):same(was[key],now[key]))
    const appended=(object(was[key])&&object(now[key]))||(op==='extend'&&Array.isArray(was[key]))
    const proof=action.field_sources?.[key]??sources
    return [key,unchanged?fields[key]:appended?unique([...fields[key],...proof]):proof]
  }))
  if(action.resume)result['@resume']=sources
  return result
}

// Drop old citations for replaced values. A retired item keeps its closing
// citation in this revision's operation only, never on the remaining items.
function compactEvidence(result){
  const evidence=[],index=new Map()
  const remap=n=>{
    if(!index.has(n))index.set(n,evidence.push(result.evidence[n-1]))
    return index.get(n)
  }
  for(const entry of result.entries)entry.sources=entry.sources.map(remap)
  for(const meta of result.entryMeta){
    for(const k of Object.keys(meta.fields))meta.fields[k]=meta.fields[k].map(remap)
    if(meta.useSources)meta.useSources=mapUses(meta.useSources,remap)
  }
  result.operations=result.operations.map(action=>mapOperation(action,remap))
  result.evidence=evidence
}

// Legacy whole-module callers still provide all citations. Retain the version
// of each unchanged item, and remap precise proof only if the same sources remain.
function trackFullSnapshot(item,before){
  if(!before)return item
  const entryMeta=item.entries.map(entry=>{
    const old=before.entries.find(e=>e.key===entry.key)
    const prior=before.entryMeta?.find(m=>m.key===entry.key)
    const unchanged=old&&same(content(entry),content(old))
    const revision=unchanged?(prior?.revision??item.expected_revision):item.expected_revision+1
    const info={key:entry.key,revision}
    if(unchanged&&prior?.fields){
      const map=n=>entry.sources.find(i=>same(before.evidence[n-1],item.evidence[i-1]))
      if(entry.sources.length===old.sources.length&&old.sources.every(map)){
        info.fields=priorFields(old,prior,map)
        if(prior.useSources)info.useSources=mapUses(prior.useSources,map)
      }
    }
    return info
  })
  return {...item,entryMeta}
}

export function resolveItems(item,before,catalog){
  if(!item.operations)return trackFullSnapshot(item,before)
  const group=catalog.categories.find(c=>moduleFor(c.id)===item.module)
  if(!group)throw Error('未知人物登记模块')
  const {evidence,previous,incoming}=citations(before,item)
  const entries=new Map(),meta=new Map(),operations=[],seen=new Set()
  for(const entry of before?.entries??[]){
    const old=before.entryMeta?.find(m=>m.key===entry.key)
    entries.set(entry.key,{...entry,sources:entry.sources.map(previous)})
    meta.set(entry.key,{key:entry.key,revision:old?.revision??item.expected_revision,fields:priorFields(entry,old,previous),
      ...old?.useSources&&{useSources:mapUses(old.useSources,previous)}})
  }
  for(const input of item.operations){
    const {key,op}=input
    if(seen.has(key))throw Error('同一批次每个事项只能变更一次')
    seen.add(key)
    if(input.use_sources&&(group.id!=='ability'||(input.facet??entries.get(key)?.facet)!=='skill'))
      throw Error('逐用途引文只适用于技能')
    const action=mapOperation(input,incoming)
    const prior=entries.get(key),next=applyOne(prior,action,group.id)
    if(!next){
      entries.delete(key)
      meta.delete(key)
    }else{
      if(prior&&op!=='support'&&same(content(prior),content(next)))continue
      // A new belief has one new basis, even if its subject and topic stay the
      // same. The superseded belief and its citations remain in the prior revision.
      const field=group.fields.find(f=>f.id===next.facet)
      checkItemIdentity(prior,next,field)
      const newBelief=field?.kind==='belief'&&!same(prior?.structured,next.structured)
      const fields=changedFields(newBelief?null:prior,next,meta.get(key)?.fields??{},action)
      // The eight-source budget applies to one incoming operation, never to
      // the union of evidence inherited by still-effective members.
      const sources=unique(Object.values(fields).flat())
      if(op==='support'&&sources.length===prior.sources.length)continue
      entries.set(key,{...next,sources})
      const useSources=resolveUses(next,prior,meta.get(key),action,fields)
      meta.set(key,{key,fields,...useSources&&{useSources},revision:op==='support'?meta.get(key).revision:item.expected_revision+1})
    }
    operations.push(action)
  }
  if(entries.size>24)throw Error('每个模块最多登记 24 个事项')
  const oldEvents=new Set(before?.entries.map(e=>e.event_id))
  const events=new Set([...entries.values()].map(e=>e.event_id))
  const kept=(before?.links??[]).filter(id=>!oldEvents.has(id)||events.has(id))
  const links=unique([...kept,...item.links])
  if(links.length>16)throw Error('每个模块最多关联 16 个档案')
  const result={...item,entries:[...entries.values()],entryMeta:[...meta.values()],links,evidence,operations}
  if(operations.every(a=>a.op==='support')){
    if(item.links.some(id=>!before.links.includes(id)))throw Error('佐证不能修改档案关联')
    Object.assign(result,{text:before.text,basis:before.basis})
  }
  compactEvidence(result)
  checkRegistrationItem(result,catalog)
  return result
}

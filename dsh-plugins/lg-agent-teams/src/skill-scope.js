import {isDeepStrictEqual as same} from 'node:util'

const moduleId='core@2.ability'
const idOk=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id)
const label=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&s===s.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(s)
const fail=()=>{throw Error('只能按事项更新指定人物的目标技能，不能改名、替换或改动其他能力')}

// Similarity can only stop a write. It can never choose a key. In particular,
// punctuation changes, suffixes and reordered words are not approved aliases.
function stem(name){
  if(!label(name,48))throw Error('需要明确的技能名称')
  const plain=name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
  if(!plain)throw Error('需要明确的技能名称')
  return plain.replace(/^(.{2,}?)(?:能力|技能|技巧|本领|术法|法术|术)$/u,'$1')
    .replace(/操控|控制|掌控|操纵|驾驭|调控/gu,'控')
}

function similar(a,b){
  if(a.includes(b)||b.includes(a))return true
  const left=[...a],right=[...b],shorter=Math.min(left.length,right.length)
  let common=0
  for(const ch of left){
    const index=right.indexOf(ch)
    if(index!==-1){common++;right.splice(index,1)}
  }
  return common>=2&&common*3>=shorter*2
}

function entries(item){
  if(item==null)return new Map()
  if(!Array.isArray(item.entries))fail()
  const rows=new Map()
  for(const row of item.entries){
    if(!idOk(row?.key)||rows.has(row.key))fail()
    rows.set(row.key,row)
  }
  return rows
}

export function resolveSkill(priorItem,skill){
  const wanted=stem(skill)
  let key=null
  for(const entry of entries(priorItem).values()){
    if(entry.facet!=='skill')continue
    const name=entry.structured?.name
    if(!similar(wanted,stem(name)))continue
    if(name!==skill||key!==null)throw Error('已有同名或近似技能，请先确认具体事项，不能自动合并')
    key=entry.key
  }
  return key
}

// A single legacy use may rely on the field's citations. For a list the
// service must have preserved individual proof. Do not pair by array index.
export function useLinks(entry,meta){
  const labels=entry?.facet==='skill'&&entry.structured?.uses,refs=meta?.fields?.uses
  if(!Array.isArray(labels)||!refs?.length)return []
  if(!meta.useSources)return labels.length===1?[{label:labels[0],sources:refs}]:[]
  if(!Array.isArray(meta.useSources)||new Set(meta.useSources.map(v=>v.label)).size!==meta.useSources.length||
    meta.useSources.some(v=>!labels.includes(v.label)||!Array.isArray(v.sources)||!v.sources.length||
      !v.sources.every(n=>refs.includes(n))))fail()
  return meta.useSources
}

// The service compacts source numbers on every change. Compare the actual
// citations of untouched siblings, never their local numeric positions.
function snapshot(item,entry){
  if(!entry)return null
  const {sources=[],...value}=entry
  const proof=refs=>refs.map(n=>item.evidence?.[n-1]??n)
  const meta=item.entryMeta?.find(m=>m.key===entry.key)
  const fields=Object.fromEntries(Object.entries(meta?.fields??{}).map(([name,refs])=>[name,proof(refs)]))
  const uses=useLinks(entry,meta).map(({label,sources})=>({label,sources:proof(sources)}))
  return {value,sources:proof(sources),fields,uses}
}

// Compare resolved sources, not their local positions after compaction.
// A field grant cannot be turned into first registration, suspension or a
// change to a different property hidden behind a single declared operation.
function checkMember(member,action,prior,current){
  if(!prior||!current||!['update','extend'].includes(action.op)||action.resume||
    !same(Object.keys(action.structured??{}),[member])||
    Object.keys(action.field_sources??{}).some(k=>k!==member))fail()
  const siblings=({value,fields,uses})=>{
    const {structured,...rest}=value
    const except=data=>Object.fromEntries(Object.entries(data).filter(([k])=>k!==member))
    return {rest,structured:except(structured),fields:except(fields),...member!=='uses'&&{uses}}
  }
  if(!same(siblings(prior),siblings(current)))fail()
}

// Reuse the same paragraph only if it actually contributes new text.
// Both arguments must be in the same coordinate system (chapter or scene).
export function checkCounterexample(old,point){
  if(!point?.quote||old.some(e=>e?.paragraph===point.paragraph&&e.chapter===point.chapter&&
    e.document_id===point.document_id&&e.version_id===point.version_id&&e.quote.includes(point.quote)))
    throw Error('清空属性必须另引反证，不能把旧依据或其片段作为反证')
}

function checkCleared(action,prior,after){
  for(const [member,value] of Object.entries(action.structured??{})){
    if(value!==null)continue
    const refs=action.field_sources?.[member]??action.sources
    if(!prior||prior.value.structured[member]==null||!refs?.length)fail()
    for(const n of refs)checkCounterexample(prior.fields[member]??prior.sources,after.evidence[n-1])
  }
}

// Inputs are the service's resolved before/after items, not a model patch.
// At preflight inspect all operations. At commit only explicitly rejected
// siblings may be ignored: the service recomposes the approved subset.
export function checkSkillTarget(target,priorItem,afterItem,approvedKeys,member){
  const {id,title,module,skill}=target??{}
  if(!idOk(id)||!label(title,80)||module!==moduleId||target.subject!==undefined||
    target.section!==undefined&&target.section!=='people')fail()
  for(const item of [priorItem,afterItem])if(item!=null&&
    (item.id!==id||item.title!==title||item.section!=='people'||item.module!==moduleId))fail()
  const oldKey=resolveSkill(priorItem,skill)
  if(approvedKeys!==undefined&&!(approvedKeys instanceof Set)&&!Array.isArray(approvedKeys))fail()
  const approved=approvedKeys===undefined?null:new Set(approvedKeys)
  if(afterItem==null||same(priorItem,afterItem)){
    if(approved?.size)fail()
    return null
  }
  const ops=afterItem.operations
  if(!Array.isArray(ops)||!same(priorItem?.links??[],afterItem.links??[]))fail()
  const declared=new Set(ops.map(op=>op.key))
  if(declared.size!==ops.length||approved&&[...approved].some(key=>!declared.has(key)))fail()
  const selected=ops.filter(op=>!approved||approved.has(op.key))
  if(selected.length>1)fail()
  const before=entries(priorItem),after=entries(afterItem)
  for(const key of new Set([...before.keys(),...after.keys()])){
    if(declared.has(key))continue
    const original=snapshot(priorItem,before.get(key)),current=snapshot(afterItem,after.get(key))
    if(!original||!current||!same(original.value,current.value)||!same(original.sources,current.sources)||!same(original.uses,current.uses)||
      Object.keys(original.fields).length&&!same(original.fields,current.fields))fail()
  }
  if(!selected.length)return null
  const [action]=selected,{key,op}=action
  if(!idOk(key)||!['create','update','extend','support','suspend','retire'].includes(op)||
    (op==='create'?oldKey!==null||before.has(key)||action.facet!=='skill':oldKey!==key)||
    action.structured&&Object.hasOwn(action.structured,'name')&&action.structured.name!==skill)fail()
  const row=after.get(key)
  if(op==='retire'?!!row:row?.facet!=='skill'||row.structured?.name!==skill)fail()
  const prior=snapshot(priorItem,before.get(key))
  checkCleared(action,prior,afterItem)
  if(member)checkMember(member,action,prior,snapshot(afterItem,row))
  if(row&&(row.target_id!==before.get(key)?.target_id||row.event_id!==before.get(key)?.event_id))fail()
  return key
}

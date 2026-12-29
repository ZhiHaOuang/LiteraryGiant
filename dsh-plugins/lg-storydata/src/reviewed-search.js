import {bookId,heads,initialized,sourceCheck} from './storage.js'
import {reviewedGroup} from './continuation-references.js'
import {characterGroups} from './character-core.js'
import {fingerprint} from './contracts.js'

const norm=text=>text.normalize('NFKC').trim().toLowerCase()
const sections={people:'人物',plot:'情节',world:'环境'}
const join=heads+" JOIN lg_outline_changes c ON c.token=r.token WHERE c.status='committed' AND c.actor<>c.reviewer "

function values(input){
  if(input==null)return []
  return typeof input==='object'?Object.values(input).flatMap(values):[norm(String(input))]
}

// An alias match must itself be grounded in an active, independently
// reviewed name. A candidate in the wider index can veto a collision only.
function aliases(db,words,index,check){
  const owners=new Map()
  const byId=db.prepare('SELECT r.item,r.revision'+join+"AND h.id=? AND h.module='core@2.profile'")
  for(const word of words){
    const id=index.owners.get(word)
    if(!id||index.conflicts.has(word))continue
    const row=byId.get(id)
    if(!row)continue
    const {entries,evidence}=JSON.parse(row.item)
    const name=entries.find(e=>e.facet==='names'&&!e.suspended)
    if(!name?.sources?.length||!name.sources.every(n=>check(evidence[n-1]))||
      !values(name.structured).includes(word))continue
    const record=owners.get(id)??{words:[],proof:fingerprint([row.revision,name.sources.map(n=>evidence[n-1])])}
    record.words.push(word)
    owners.set(id,record)
  }
  return owners
}

// Old dossiers are independent, dated observations. Never combine generations
// of one character or resurrect an item removed from a current registration.
function legacyGroup(row,check,positions,shared){
  const group=characterGroups.find(g=>g.module===row.module)
  const {title,basis,entries,evidence,suspended}=JSON.parse(row.item)
  if(!group||suspended||!['text','inference'].includes(basis))return []
  const items=[]
  for(const e of entries??[]){
    const label=group.facets.find(f=>f.id===e.facet)?.label
    if(!label||!e.value||e.suspended||!e.sources.length)continue
    const points=e.sources.map(n=>evidence[n-1])
    if(!points.every(check))continue
    const sources=positions(points)
    if(!sources?.length)continue
    const {tags,scope,nature,time,stance,status,span,target,direction,visibility}=e
    const value={title,basis,legacy:true,category:group.label,label,kind:e.facet,value:e.value,
      tags,scope,nature,time,stance,status,span,target,direction,visibility,sources,
      ...shared(title)&&{nameAmbiguous:true},...target&&shared(target)&&{targetAmbiguous:true}}
    items.push({value,proof:{revision:row.revision,dependencies:fingerprint([row.id,row.module,e.key,points])}})
  }
  return items
}

// Internal only. No public file path, database handle or author permissions
// in the model-facing schema. Never roll today's Main back by filtering dates.
export function searchReviewed(db,scope,{query,section,facet},{order,positions,names,markPending,catalog}){
  if(scope.book_id!==bookId(db))throw Error('档案不属于本轮作品')
  const last=Array.from(order.values()).filter(p=>!p.scene).length
  if(!last||scope.through!==last)return {available:false,rows:[]}
  if(!initialized(db))return {available:true,rows:[]}
  const words=norm(query).split(/\s+/u)
  if(!words[0]||words.length>6||query.length>80||section&&!Object.hasOwn(sections,section))
    throw Error('请用 1–6 个关键词查询本书的档案')
  const live=sourceCheck(db,{manuscript:true})
  const docs=scope.documents&&new Set(scope.documents)
  const check=e=>e&&(!docs||docs.has(e.document_id))&&order.has(e.document_id)&&live(e)
  const index=names(),shared=name=>index.conflicts.has(name.normalize('NFKC').trim())
  const owners=aliases(db,words,index,check)
  const kinds=new Set([...Object.keys(sections),...Object.values(sections),
    ...characterGroups.flatMap(g=>[g.label,...g.facets.flatMap(f=>[f.label,f.id])]),
    ...catalog.categories.flatMap(c=>[c.label,c.id,...c.fields.flatMap(f=>[f.id,f.label])])])
  // Bound hydration. Raw JSON preselection can only narrow the candidate
  // set. Match every term again on visible values, never on reasons, keys,
  // evidence quotations or internal operation metadata.
  const terms=words.filter(w=>!kinds.has(w)&&![...owners.values()].some(o=>o.words.includes(w)))
  const pool=db.prepare(`SELECT h.id,h.module,r.revision,r.item,r.token,r.section`+join+`
    AND (:section IS NULL OR r.section=:section)
    AND ((r.section='people' AND (h.module GLOB 'core@2.*' OR
        (h.module GLOB 'core@1.*' AND NOT EXISTS(SELECT 1 FROM lg_outline_heads newer
          WHERE newer.id=h.id AND newer.module GLOB 'core@2.*')))) OR
      (r.section IN ('plot','world') AND h.module='core@1.summary'))
    AND (NOT EXISTS(SELECT 1 FROM json_each(:terms) t WHERE instr(lower(r.item),t.value)=0)
      OR (r.section='people' AND (h.id IN (SELECT value FROM json_each(:owners))
        OR lower(json_extract(r.item,'$.title')) IN (SELECT value FROM json_each(:words)))))
    ORDER BY h.id IN (SELECT value FROM json_each(:owners)) DESC,
      lower(json_extract(r.item,'$.title')) IN (SELECT value FROM json_each(:words)) DESC,r.rowid DESC LIMIT 65`)
    .all({section:section??null,terms:JSON.stringify(terms),owners:JSON.stringify([...owners.keys()]),words:JSON.stringify(words)})
  const rows=[],suggestions=new Map()
  for(const row of pool.slice(0,64)){
    const owner=owners.get(row.id)
    const group=row.section==='people'&&row.module.startsWith('core@1.')?legacyGroup(row,check,positions,shared):
      reviewedGroup(db,row,{check,positions,shared,markPending,pending:[],catalog})
    for(const {value,proof} of group){
      const domain=row.section,labels=[value.kind,value.label,value.category,row.module.slice(7),domain,sections[domain]].filter(Boolean)
      // If the name is known but the author's wording differs, advertise
      // only filters that a second, independently scoped read can use.
      const who=domain==='people'&&words.find(w=>w===norm(value.title)||owner?.words.includes(w))
      if(who&&value.label&&suggestions.size<6)
        suggestions.set(who+' '+value.label,{query:who,section:'people',facet:value.label})
      if(facet&&!labels.includes(facet))continue
      const fields=values([value.title,value.value,value.text,value.milestone?.focus,value.tags,value.target,...labels,...owner?.words??[]])
      if(!words.every(w=>fields.some(s=>s.includes(w))))continue
      const score=words.reduce((s,w)=>s+(norm(value.title)===w||owner?.words.includes(w)?4:fields.includes(w)?2:1),0)
      rows.push({score,item:{source:'reviewed_main',section:domain,revision:proof.revision,...value},
        stamp:fingerprint([proof,owner?.proof])})
    }
  }
  rows.sort((a,b)=>b.score-a.score)
  return {available:true,rows,limited:pool.length>64,
    ...!rows.length&&suggestions.size>0&&{suggestions:[...suggestions.values()]}}
}

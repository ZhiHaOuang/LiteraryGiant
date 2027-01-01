import {topicForms} from '../../lg-books/src/story-data/narrative-fields.js'
import {domainFor,domainLabel,narrativeSql,progressModule,ruleModule,tracks} from './narrative-items.js'
import {bookId,heads,initialized,sourceCheck,reviewedPersonHistory} from './storage.js'
import {reviewedGroup} from './continuation-references.js'
import {characterGroups} from './character-core.js'
import {fingerprint} from './contracts.js'

const norm=text=>text.normalize('NFKC').trim().toLowerCase()
// A document may have been catalogued as “渡河所需通行证” or
// “渡河通行证”. Limit this spelling variant to public rule titles.
const shortRule=s=>s.replace(/^(.{2,})所需要?(.{2,})$/u,'$1$2')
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

// Compare exactly one active item, never search old revisions by keyword.
// Reuse the same independent review chain, passage checks and visibility
// projection used for current entries. Missing history does not mean no change.
function earlierItem(db,row,proof,options){
  const {id,module,revision}=row
  if(!['core@2.ability','core@2.state'].includes(module)||revision<2)return
  let current,identity,at=revision
  const changes=[],proofs=[],pending=new Set(['performance','level','condition','limit','cost'])
  for(const item of reviewedPersonHistory(db,id,module,revision)){
    const e=item.entries?.find(e=>'main:'+fingerprint([id,module,e.key])===proof.id)
    if(!e?.structured||e.suspended||!['skill','knowledge'].includes(e.facet))break
    const s=e.structured
    const subject=JSON.stringify([item.title,e.facet,e.target_id,s.target,s.topic,s.name])
    if(identity!==undefined&&identity!==subject)break
    identity=subject
    const [seen]=reviewedGroup(db,{...row,revision:at,item:JSON.stringify({...item,entries:[e]})},options)
    if(!seen)break
    const {value,sources,basis,scope,time,nature,fieldSources}=seen.value
    const meta=item.entryMeta?.find(m=>m.key===e.key)
    if(!current){
      current={value,fieldSources,s,meta,item}
      if(e.facet==='skill')for(const k of pending)if(s[k]===undefined)pending.delete(k)
    }else if(e.facet==='knowledge'){
      if(['conclusion','stance','method'].some(k=>value[k]!==current.value[k])){
        return {previous:{revision:at,basis,value,sources,...scope&&{scope},...time&&{time},...nature&&{nature}},
          stamp:seen.proof}
      }
    }else{
      // Follow each member independently. A missing value interrupts that
      // member's lineage, even if an older edition reused the same label.
      for(const field of pending){
        if(s[field]===current.s[field])continue
        pending.delete(field)
        if(!value[field])continue
        const removed=current.s[field]===null
        if(!removed&&current.value[field]===undefined)continue
        const refs=current.meta?.fields?.[field]?.map(n=>current.item.evidence[n-1])
        const update=removed?refs?.length&&refs.every(options.check)&&options.positions(refs):current.fieldSources?.[field]
        if(!update?.length||!fieldSources?.[field]?.length)continue
        changes.push({field,revision:at,basis,value:value[field],sources:fieldSources[field],
          change:removed?'cleared':'updated',updatedSources:update,...scope&&{scope},...time&&{time}})
        proofs.push(seen.proof)
      }
    }
    at--
    if(revision-at>=24||!pending.size)break
  }
  if(changes.length)return {previous:{changes},stamp:proofs}
}

// Follow a single, current item back exactly one committed revision. Do
// not search across retired topics or skip an unverified predecessor.
function earlierNarrative(db,row,options){
  const {id,module,section,revision}=row
  if(revision<2)return
  const old=db.prepare(`SELECT r.* FROM lg_outline_revisions r JOIN lg_outline_changes c USING(token)
    JOIN lg_outline_item_reviews u ON u.token=r.token AND u.id=r.id AND u.module=r.module
    WHERE c.status='committed' AND c.actor<>c.reviewer AND u.decision='approved' AND u.item_key=?
    AND r.id=? AND r.module=? AND r.section=? AND r.revision=?`).get(module.slice(7),id,module,section,revision-1)
  if(!old)return
  const item=JSON.parse(old.item)
  if(item.id!==id||item.module!==module||item.section!==section||item.title!==JSON.parse(row.item).title||
    item.expected_revision!==revision-2)return
  const [seen]=reviewedGroup(db,old,options)
  if(seen)return {previous:{revision:old.revision,...seen.value},stamp:seen.proof}
}

// Internal only. No public file path, database handle or author permissions
// in the model-facing schema. Never roll today's Main back by filtering dates.
export function searchReviewed(db,scope,{query,section,facet,history},{order,positions,names,markPending,catalog}){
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
  const kinds=new Set([...Object.keys(sections),...Object.values(sections),domainLabel(progressModule),domainLabel(ruleModule),...tracks.map(t=>t.label),
    ...characterGroups.flatMap(g=>[g.label,...g.facets.flatMap(f=>[f.label,f.id])]),
    ...catalog.categories.flatMap(c=>[c.label,c.id,...c.fields.flatMap(f=>[f.id,f.label])])])
  // Bound hydration. Raw JSON preselection can only narrow the candidate
  // set. Match every term again on visible values, never on reasons, keys,
  // evidence quotations or internal operation metadata.
  // The owner branch below already covers an alias omitted from that
  // person's other modules. Keep names as filters on *other* dossiers so
  // unrelated recent rows cannot crowd out older explicit mentions.
  const terms=words.filter(w=>!kinds.has(w))
  // Apply a known module filter before bounding the working set. A newer
  // sibling must not crowd a less frequently changed issue off the page.
  const target=['plot','world'].includes(section)&&[progressModule,ruleModule,...tracks.map(t=>t.module)]
    .find(m=>domainFor(section,m)&&domainLabel(m)===facet)
  const pool=db.prepare(`SELECT h.id,h.module,r.revision,r.item,r.token,r.section`+join+`
    AND (:section IS NULL OR r.section=:section)
    AND (:target IS NULL OR h.module=:target)
    AND ((r.section='people' AND (h.module GLOB 'core@2.*' OR
        (h.module GLOB 'core@1.*' AND NOT EXISTS(SELECT 1 FROM lg_outline_heads newer
          WHERE newer.id=h.id AND newer.module GLOB 'core@2.*')))) OR
      (r.section IN ('plot','world') AND h.module IN ${narrativeSql}))
    AND (NOT EXISTS(SELECT 1 FROM json_each(:terms) t WHERE instr(lower(r.item),t.value)=0
        AND (r.section='people' OR NOT EXISTS(SELECT 1 FROM json_each(:forms) alt
          WHERE alt.key=t.value AND lower(json_extract(r.item,'$.title')) IN (SELECT value FROM json_each(alt.value))))
        AND (h.module<>:rule OR instr(replace(replace(lower(json_extract(r.item,'$.title')),'所需要',''),'所需',''),
          replace(replace(t.value,'所需要',''),'所需',''))=0))
      OR (r.section='people' AND (h.id IN (SELECT value FROM json_each(:owners))
        OR lower(json_extract(r.item,'$.title')) IN (SELECT value FROM json_each(:words)))))
    ORDER BY h.id IN (SELECT value FROM json_each(:owners)) DESC,
      lower(json_extract(r.item,'$.title')) IN (SELECT value FROM json_each(:words)) DESC,r.rowid DESC LIMIT 65`)
    .all({section:section??null,target:target||null,rule:ruleModule,terms:JSON.stringify(terms),forms:JSON.stringify(Object.fromEntries(terms.flatMap(t=>{
      const forms=topicForms(t)
      return forms.length>1?[[t,forms]]:[]
    }))),owners:JSON.stringify([...owners.keys()]),words:JSON.stringify(words)})
  const rows=[],suggestions=new Map()
  let selected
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
      const fields=values([domain==='people'?value.title:topicForms(value.title),value.value,value.text,value.milestone?.focus,value.milestone?.stage,value.rule,value.change,value.voice,value.tags,value.target,...labels,...owner?.words??[]])
      const ruleTitle=row.module===ruleModule&&shortRule(norm(value.title))
      if(!words.every(w=>fields.some(s=>s.includes(w))||ruleTitle&&ruleTitle.includes(shortRule(w))))continue
      const score=words.reduce((s,w)=>s+(norm(value.title)===w||owner?.words.includes(w)?4:fields.includes(w)?2:1),0)
      if(history&&!scope.documents&&(domain==='people'&&['knowledge','skill'].includes(value.kind)||
        domainFor(domain,row.module)&&facet===value.label))
        selected={row,proof,value}
      rows.push({score,item:{source:'reviewed_main',section:domain,revision:proof.revision,...value},
        stamp:fingerprint([proof,owner?.proof])})
    }
  }
  rows.sort((a,b)=>b.score-a.score)
  if(history&&selected&&rows.length===1&&pool.length<=64){
    // Two independently maintained namesakes must be disambiguated. Two
    // unmerged extracts can also collide with a single dossier. In that case
    // report only that same key's revisions and keep the ambiguity visible.
    const {value}=selected
    const ambiguous=value.nameAmbiguous||value.targetAmbiguous
    const sameName=ambiguous&&names(true).conflicts
    const blocked=value.nameAmbiguous&&sameName.has(value.title.normalize('NFKC').trim())||
      value.targetAmbiguous&&sameName.has(value.value.target.normalize('NFKC').trim())
    const project={check,positions,shared,markPending,pending:[],catalog}
    const old=!blocked&&(domainFor(selected.row.section,selected.row.module)?
      earlierNarrative(db,selected.row,project):earlierItem(db,selected.row,selected.proof,project))
    if(old){
      rows[0].item.previous_reviewed={...old.previous,...ambiguous&&{identity_unresolved:true}}
      rows[0].stamp=fingerprint([rows[0].stamp,old.stamp])
    }
  }
  return {available:true,rows,limited:pool.length>64,
    ...!rows.length&&suggestions.size>0&&{suggestions:[...suggestions.values()]}}
}

import {timeKeys} from '../../lg-books/src/story-data/report-time.js'
import {trackFor,orderedPayoff,assessment,domainLabel,isNarrative,narrativeSql,ruleModule,publicFact} from './narrative-items.js'
import {beliefTopic} from './registration.js'
import {fingerprint} from './contracts.js'
import {heads,sourceCheck} from './storage.js'
import {readPlotReview} from './plot-review.js'
import {readWorldOrigin} from './world-origin.js'

// Only the author continuation route calls this. A present-day dossier can
// incorporate later interpretation even when all its quotes are old. Never
// rewind it to simulate a historical or character-limited reading.
const byteLimit=4096
const fields={
  skill:['name','level','performance','uses','condition','limit','cost'],
  knowledge:['target','topic','conclusion','stance','method']
}

// A literal name mention ranks a dossier. A name inside a longer known
// name does not. Only current entity records may *add* an alias match;
// a conflicting or older name in the directory can only veto one.
function mentionedPeople(brief,prose,people,{owners,conflicts},observations=[]){
  const aliases=new Map(),words=new Map(),own=new Map()
  for(const p of people){
    const names=new Set()
    own.set(p.id,names)
    for(const s of [p.name,...p.aliases??[]]){
      if(typeof s!=='string')continue
      const name=s.normalize('NFKC').trim()
      if(!name)continue
      if(owners.has(name)&&owners.get(name)!==p.id)conflicts.add(name)
      else owners.set(name,p.id)
      if(name.length>1){aliases.set(name,p.id);names.add(name)}
    }
  }
  // A shared surname is common in long books. Follow only the current
  // prefix, preserving the longest complete match at every start position.
  for(const name of owners.keys()){
    let node=words
    for(let i=0;i<name.length;i++){
      if(!node.has(name[i]))node.set(name[i],new Map())
      node=node.get(name[i])
    }
    node.set(null,name)
  }
  function mentions(input,terms){
    const text=input.normalize('NFKC'),hits=new Set()
    for(let at=0;at<text.length;){
      let node=words,term
      for(let i=at;i<text.length;i++){
        node=node.get(text[i])
        if(!node)break
        term=node.get(null)??term
      }
      if(!term){at++;continue}
      const next=at+term.length
      const before=text.slice(Math.max(0,at-6),at),after=text.slice(next,next+6)
      at=next
      if(/^[\p{Script=Latin}\d]/u.test(term)&&/[\p{Script=Latin}\d]$/u.test(before)||
        /[\p{Script=Latin}\d]$/u.test(term)&&/^[\p{Script=Latin}\d]/u.test(after)||
        /[·•]$/u.test(before)||/^[·•]/u.test(after))continue
      if(term.length===1&&(/[\p{L}\d]$/u.test(before)||/^[\p{L}\d]/u.test(after)))continue
      hits.add(term)
      if(!terms||!aliases.has(term))continue
      // Do not cut one stray character off a name at a clause boundary
      // (e.g. 诺卡尔 / 卡尔文). Full verbs on either side remain free text.
      const left=before.match(/(?:^|[^\p{Script=Han}]|[写跟和与及让把由叫])([\p{Script=Han}])$/u)
      const right=after.match(/^([\p{Script=Han}])(?:$|[^\p{Script=Han}]|[的与和及跟])/u)
      if(left&&!/[和与把为让请问写给对跟及由是找见说叫讲的向]/u.test(left[1])||
        right&&!/[的与和及对在从给跟把被为来去想说问看会将也向]/u.test(right[1]))continue
      terms.add(term)
    }
    return JSON.stringify([...hits])
  }
  const wanted=new Set(),named=mentions(brief,wanted)
  const focus=new Set([...wanted].filter(t=>!conflicts.has(t)).map(t=>aliases.get(t)))
  // A namesake can be a literal topic in both texts without identifying
  // another person. Never turn that overlap into an ID or a dossier hit.
  const topical=[]
  if(wanted.size>1&&focus.size)for(const {holder,id,text} of observations){
    if(!focus.has(holder))continue
    const terms=new Set()
    mentions(text,terms)
    if([...terms].some(t=>wanted.has(t)&&!own.get(holder).has(t)))topical.push(id)
  }
  return {named,nearby:mentions(prose),focus:[...focus],topical}
}

// Only use names from the cutoff-bound projection. This ranks records;
// it neither resolves ambiguous identities nor opens another dossier.
export function continuationFocus({brief='',people=[],observations}){
  const {focus,topical}=mentionedPeople(brief,'',people,{owners:new Map(),conflicts:new Set()},observations)
  return {named:focus,topical}
}

function candidates(db,request,order,index){
  const {brief='',chapters,people=[]}=request
  const live=db.prepare(`SELECT 1 FROM documents d LEFT JOIN document_versions v ON v.id=d.active_version_id
    AND v.document_id=d.id AND v.state IN ('draft','accepted','final')
    WHERE d.id=? AND d.active_version_id IS ? AND d.kind=? AND d.state IN ('draft','accepted','final')
      AND (d.active_version_id IS NULL OR v.id IS NOT NULL)`)
  const docs=[]
  for(const c of chapters){
    if(!live.get(c.document_id,c.version_id,'chapter'))throw Error('续接章节已变化，请重新读取')
    if(!c.scenes){docs.push(c.document_id);continue}
    const parts=[...order].filter(([,p])=>p.chapter===c.number&&p.scene)
    if(parts.length!==c.scenes.length||c.scenes.some((s,i)=>parts[i][0]!==s.document_id||
        !live.get(s.document_id,s.version_id,'scene')))throw Error('续接场景已变化，请重新读取')
    docs.push(...c.scenes.map(s=>s.document_id))
  }
  const prose=chapters.flatMap(c=>c.paragraphs).join('\n')
  const {named,nearby,focus,topical}=mentionedPeople(brief,prose,people,index,request.observations)
  // Prefixes reject obvious misses before SQLite scans up to 64 KB of
  // prose for each title. The nested CASE keeps the exact check lazy.
  const starts=new Set()
  let prev
  for(const char of prose){
    if(prev)starts.add(prev+char)
    prev=char
  }
  // Bound hydration to matching heads. Never select a draft, an approval
  // awaiting commit, or an old revision with a convenient match.
  const rows=db.prepare(`WITH candidates AS (
    SELECT r.id,r.revision,r.module,r.item,r.token,r.rowid AS seq,
      CASE
        WHEN (r.section='people' AND (
          json_extract(r.item,'$.title') IN (SELECT value FROM json_each(:named)) OR
          h.id IN (SELECT value FROM json_each(:focus)))) OR
          (r.section<>'people' AND instr(:brief,json_extract(r.item,'$.title'))>0) THEN 0
        WHEN EXISTS (SELECT 1 FROM json_each(r.item,'$.evidence') e WHERE json_extract(e.value,'$.document_id')
          IN (SELECT value FROM json_each(:docs))) THEN 1
        WHEN r.section='people' THEN CASE
          WHEN json_extract(r.item,'$.title') IN (SELECT value FROM json_each(:nearby)) THEN 2 END
        WHEN substr(json_extract(r.item,'$.title'),1,2) IN (SELECT value FROM json_each(:starts))
          THEN CASE WHEN instr(:prose,json_extract(r.item,'$.title'))>0 THEN 2 END
      END AS priority
    `+heads+` JOIN lg_outline_changes c ON c.token=r.token
    WHERE c.status='committed' AND c.actor<>c.reviewer AND (
      (r.section='people' AND r.module IN ('core@2.ability','core@2.state')) OR
      (r.section IN ('plot','world') AND r.module IN ${narrativeSql})))
    SELECT * FROM candidates WHERE priority IS NOT NULL ORDER BY priority,seq DESC LIMIT 48`)
    .all({brief,prose,starts:JSON.stringify([...starts]),named,nearby,focus:JSON.stringify(focus),docs:JSON.stringify(docs)})
  return {rows,focus,topical}
}

// Keep evidence, qualifications and review holds identical for automatic
// continuation hints and explicit author searches. Only the latter can
// select other facets of the active registration catalog.
export function reviewedGroup(db,row,{check,positions,shared,markPending,pending,catalog}){
  const {id,revision,module}=row
  const item=JSON.parse(row.item)
  const {title,basis,section,evidence,entries}=item
  if(!['text','inference'].includes(basis)||item.suspended)return []
  const group=[]
  function add(key,value,proof,changed=revision){
    const sources=positions(proof)
    if(!sources?.length)return
    const origins=sources.map(p=>[p.chapter])
    group.push({value:{title,...value,sources},proof:{id:'main:'+fingerprint([id,module,key]),
      revision:changed,origins,dependencies:fingerprint(proof)}})
  }
  if(isNarrative(section,module)){
    if(!evidence.length||!evidence.every(check))return []
    const scoped=item.fact&&assessment(item)
    if(domainLabel(module)&&!scoped)return []
    const origin=section==='world'&&(scoped?scoped.worldOrigin:readWorldOrigin(db,row.token))
    const plot=section==='plot'&&(scoped?scoped.plotReview:readPlotReview(db,row.token))
    const point=n=>positions([evidence[n-1]])?.[0]
    if(!orderedPayoff(item,point))return []
    const at=(plot||origin)&&point((plot||origin).claim)
    const speaker=origin?.speaker&&point(origin.speaker)
    // Never drop a qualification to keep a summary with missing evidence.
    if((plot||origin)&&!at||origin?.voice==='人物说法'&&!speaker)return []
    const {action,holders,qualification}=item.fact??{}
    const transition=scoped?.transition
    const track=trackFor(module)
    const change=transition&&{...publicFact(item),fields:{start:track.first,...transition.result&&{result:track.last}},
      origin:point(transition.anchor),finding:point(transition.claim),
      ...transition.speaker&&{attribution:point(transition.speaker)}}
    if(change?.timing){
      const t=transition.timing
      const refs={reported:point(t.report)}
      for(const key of timeKeys)if(t[key])refs[key]=point(t[key].ref)
      if(!Object.values(refs).every(Boolean))return []
      change.timing.sources=refs
    }
    if(change&&(!change.origin||!change.finding||transition.speaker&&!change.attribution))return []
    add(null,{kind:section,basis,text:item.text,
      ...scoped&&{label:domainLabel(module)},...change&&{change},
      ...module===ruleModule&&{rule:{action,holders,...qualification&&{qualification}}},
      ...plot&&{milestone:{focus:plot.focus,stage:plot.stage,at,
        ...plot.stage==='指令已下达'&&{execution:'未核实'}}},
      ...origin&&{voice:origin.voice,claim:at,...speaker&&{speaker}}},evidence)
  }else{
    const selected=module==='core@2.state'?'knowledge':'skill'
    const category=catalog?.categories.find(c=>'core@2.'+c.id===module)
    // Plans and claims about a possible skill are not demonstrated abilities.
    const current=entries.filter(e=>(catalog?category?.fields.some(f=>f.id===e.facet):e.facet===selected)&&
      e.structured!=null&&!e.suspended&&e.sources.length&&
      (e.facet!=='skill'||!e.nature||e.nature==='observation')&&
      e.sources.every(n=>check(evidence[n-1])))
    const meta=new Map(item.entryMeta?.map(m=>[m.key,m]))
    const view={id,module,revision,entries:current.map(e=>({...e,changedAtRevision:meta.get(e.key)?.revision??revision})),
      entryProof:Object.fromEntries(current.map(e=>[e.key,{freshness:'current'}]))}
    markPending(view)
    for(const e of current){
      if(view.entryProof[e.key].reviewPending){
        pending.push({holder:id,sources:positions(e.sources.map(n=>evidence[n-1]))})
        continue
      }
      const facet=e.facet
      const value=!Object.hasOwn(fields,facet)?e.structured:
        Object.fromEntries(fields[facet].filter(k=>e.structured[k]!=null).map(k=>[k,e.structured[k]]))
      // A topic can read like the converse of the actual statement.
      // Project a neutral heading, keeping the whole statement and proof.
      if(facet==='knowledge')value.topic=beliefTopic(value)
      const parts={}
      if(facet==='skill'){
        for(const k of Object.keys(value)){
          const refs=meta.get(e.key)?.fields?.[k]
          if(refs?.length&&refs.every(n=>e.sources.includes(n)))parts[k]=positions(refs.map(n=>evidence[n-1]))
        }
        // An outdated constraint must never turn into an unconstrained skill.
        if(Object.keys(value).some(k=>!parts[k]?.length))continue
      }
      const label=category?.fields.find(f=>f.id===facet)?.label
      const perUse=facet==='skill'&&catalog&&meta.get(e.key)?.useSources?.map(u=>({
        label:u.label,sources:positions(u.sources.map(n=>evidence[n-1]))}))
      add(e.key,{kind:facet,value,...label&&{category:category.label,label,basis},
        ...perUse?.length&&{useSources:perUse},...e.scope&&{scope:e.scope},...e.nature&&{nature:e.nature},
        ...catalog&&e.time&&{time:e.time},
        ...shared(title)&&{nameAmbiguous:true},
        ...['knowledge','bond'].includes(facet)&&!e.target_id&&shared(value.target)&&{targetAmbiguous:true},
        ...facet==='skill'&&{fieldSources:parts}},e.sources.map(n=>evidence[n-1]),meta.get(e.key)?.revision)
    }
  }
  return group
}

export function continuationHints(db,request,{order,positions,names,markPending}){
  const {after,chapters}=request
  if(!chapters.length||chapters.length>3||!Number.isSafeInteger(after)||after<1||
    Array.from(order.values()).filter(p=>!p.scene).length!==after||
    chapters.some(c=>order.get(c.document_id)?.chapter!==c.number))return continuationFocus(request)
  const check=sourceCheck(db,{manuscript:true})
  const groups=[]
  const index=names()
  const shared=name=>index.conflicts.has(name.normalize('NFKC').trim())
  const {rows,focus,topical}=candidates(db,request,order,index)
  const pending=[]
  for(const row of rows){
    const group=reviewedGroup(db,row,{check,positions,shared,markPending,pending})
    if(group.length)groups.push(group)
  }
  // Prefer a first relevant item from each dossier to an entire profile.
  // Never truncate a judgment, remove a qualification or split a proof.
  const items=[],receipt=[]
  let bytes=2
  for(let i=0;groups.some(g=>i<g.length);i++)for(const group of groups){
    if(!group[i])continue
    const {value,proof}=group[i]
    const cost=Buffer.byteLength(JSON.stringify(value))+Number(items.length>0)
    if(bytes+cost>byteLimit)continue
    items.push(value)
    receipt.push(proof)
    bytes+=cost
  }
  // Keep ranking hints local to the host. The caller forwards only reviewed.items.
  return {named:focus,topical,pending,...items.length&&{reviewed:{items,receipt}}}
}

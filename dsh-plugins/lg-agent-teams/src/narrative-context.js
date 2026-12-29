// Author planning view. This is never the input for a character simulation.
import {hash} from './contracts.js'

const limits={state:10,knowledge:4,thread:10,world_rule:3,event:5,revelation:4,plan:3}
const layers={state:'world',event:'world',world_rule:'world',knowledge:'character',
  revelation:'reader',thread:'author',plan:'author'}
const size=value=>Buffer.byteLength(JSON.stringify(value))
const compare=(a,b)=>a.history-b.history||b.score-a.score||b.through-a.through||Number(b.r.approval==='confirmed')-Number(a.r.approval==='confirmed')||a.r.id.localeCompare(b.r.id)

// Record evidence can predate both the recent prose window and the time when
// a character learned something. Neither ordering establishes fictional time.
function admitted(records,rows){
  const positions=new Map()
  for(const [i,row] of rows.entries()){
    if(row.scenes){
      for(const [j,s] of row.scenes.entries())positions.set(s.id,{number:i+1,scene:j+1,bytes:s.bytes,version_id:s.version})
    }else positions.set(row.id,{number:i+1,bytes:row.bytes,version_id:row.version_id})
  }
  const live=new Map(),reverse=new Map()
  for(const r of records){
    const intention=r.type==='plan'&&r.basis==='author'&&r.approval==='confirmed'
    if(!['confirmed','candidate'].includes(r.approval)||r.freshness!=='current'||
      r.related_changed?.length||!Array.isArray(r.evidence)||!r.evidence.length&&!intention||!r.revision)continue
    const origins=r.evidence.map(e=>{
      const row=positions.get(e.document_id)
      if(!row?.bytes||e.version_id!=null&&row.version_id!==e.version_id)return null
      return [row.number,row.version_id,e.paragraph??null,...row.scene?[row.scene]:[]]
    })
    if(origins.includes(null))continue
    const dependencies=r.dependencies??[]
    live.set(r.id,{r,origins,dependencies,through:Math.max(0,...origins.map(([n])=>n))})
    for(const id of dependencies){
      if(!reverse.has(id))reverse.set(id,[])
      reverse.get(id).push(r.id)
    }
  }
  // Remove descendants of unavailable/stale records. Cycles with no missing
  // sources remain valid. Don't recurse on a long chain of earlier states.
  const queue=[...reverse.keys()].filter(id=>!live.has(id))
  for(const id of queue)for(const child of reverse.get(id)??[])if(live.delete(child))queue.push(child)
  return live
}

function contentOf(r){
  const p=r.payload
  switch(r.type){
    case 'state':return p.value
    case 'knowledge':case 'revelation':return p.proposition
    case 'thread':return p.question
    case 'world_rule':return [p.statement,p.conditions,p.exceptions].flat().filter(Boolean).join(' / ')
    case 'event':return [p.action,p.outcome].filter(Boolean).join(' → ')
    case 'plan':return p.objective
  }
}

function words(value){
  // Trigrams are just a relevance signal. They never verify a fact.
  const keys=new Set()
  for(const part of value.match(/[\p{L}\p{N}]{3,}/gu)??[]){
    for(let i=0;i+2<part.length;i++)keys.add(part.slice(i,i+3))
  }
  return keys
}
function dependencyReceipt(item,live){
  const ids=new Set(item.dependencies),versions=[]
  for(const id of ids){
    const d=live.get(id)
    if(!d)continue
    versions.push([id,d.r.revision,d.r.approval,d.origins])
    for(const other of d.dependencies)ids.add(other)
  }
  if(!versions.length)return {dependencies:null}
  return {dependencies:hash(versions),
    dependencyChapters:[...new Set(versions.flatMap(([, , ,origins])=>origins.map(([n])=>n)))].sort((a,b)=>a-b)}
}

function sourcePoints(items){
  const set=new Set()
  for(const item of items??[])for(const p of item.sources??[]){
    const paragraph=p.scene?p.sceneParagraph:p.paragraph
    if(paragraph)set.add([item.holder??'',p.chapter,p.scene??0,paragraph].join(':'))
  }
  return (origins,holder='')=>set.size>0&&origins.some(([chapter,,para,scene])=>set.has([holder,chapter,scene??0,para].join(':')))
}

export function projectNarrative(records,rows,chapters,maxBytes=12288,hints){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<512||maxBytes>16384)throw Error('续篇资料预算无效')
  const live=admitted(records,rows)
  const people=new Map(),superseded=new Set(),successors=new Map(),recent=new Set(chapters.map(c=>c.number))
  const prose=chapters.flatMap(c=>c.paragraphs).join('\n')
  const nearby=words(prose)
  for(const {r} of live.values()){
    const p=r.payload
    if(r.type==='entity'&&p.entity_kind==='character')people.set(r.id,p.name)
    const prior=live.get(p.previous_record)?.r
    if(!prior||prior.id===r.id||prior.type!==r.type)continue
    const linked=r.type==='state'&&p.subject&&p.facet&&prior.payload.subject===p.subject&&prior.payload.facet===p.facet||
      r.type==='knowledge'&&p.topic&&p.holder&&prior.payload.holder===p.holder&&prior.payload.topic===p.topic
    if(!linked)continue
    // A candidate can make an earlier candidate less useful for continuation.
    // It cannot supersede a confirmed record or prove a change by recency alone.
    if(r.approval==='confirmed')superseded.add(prior.id)
    else if(prior.approval!=='candidate')continue
    if(!successors.has(prior.id))successors.set(prior.id,new Set())
    successors.get(prior.id).add(r.id)
  }
  // Private lookup vocabulary. Use the same admitted records as the
  // projection so a missing dependency cannot re-enable an old alias.
  const identities=[],observations=[]
  for(const {r,through} of live.values()){
    const p=r.payload
    if(people.has(r.id)&&r.evidence.every(e=>e.version_id!=null))
      identities.push({id:r.id,name:p.name,aliases:p.aliases})
    // Before a change there is no previous_record to rank. Only consider
    // visible, versioned initial beliefs with a recent passage, never a
    // free inference or a hidden suffix outside the projected statement.
    if(hints&&r.type==='knowledge'&&r.approval==='candidate'&&r.basis==='text'&&
      p.acquired_by==='experience'&&p.holder&&p.stance&&p.topic&&!p.previous_record&&
      !successors.has(r.id)&&!superseded.has(r.id)&&recent.has(through)&&
      typeof p.proposition==='string'&&[...p.proposition].length<=240&&
      r.evidence.every(e=>e.version_id!=null&&e.paragraph>0))
      observations.push({holder:p.holder,id:r.id,text:p.proposition})
  }
  const {named,reviewed,pending,topical}=hints?.(identities,observations)??{}
  const matches=new Set(topical)
  const initial=new Set(observations.filter(o=>matches.has(o.id)).map(o=>o.id))
  const priority=new Set(named),points=sourcePoints(reviewed?.items),held=sourcePoints(pending)
  const mentioned=new Set([...people].filter(([,name])=>name&&prose.includes(name)).map(([id])=>id))
  const entries=[]
  for(const item of live.values()){
    const {r,origins,through}=item,p=r.payload
    if(!Object.hasOwn(limits,r.type)||r.type==='thread'&&!['open','possible'].includes(p.progress))continue
    const person=p.subject??p.holder,name=people.get(person)
    if(['state','knowledge'].includes(r.type)&&!name)continue
    const full=contentOf(r)||r.summary||r.title
    if(typeof full!=='string'||!full.trim())continue
    const row={id:r.id,revision:r.revision,type:r.type,layer:layers[r.type],approval:r.approval,
      chapters:[...new Set(origins.map(([number])=>number))].sort((a,b)=>a-b),
      ...(name?{name}:{}),summary:[...full].slice(0,240).join('')}
    if(row.summary!==full)row.truncated=true
    if(r.type==='state')Object.assign(row,{subject:p.subject,facet:p.facet,story_time:r.story_time?.kind})
    if(r.type==='knowledge')Object.assign(row,{holder:p.holder,stance:p.stance})
    if(r.type==='state'||r.type==='knowledge'){
      row.validity=superseded.has(r.id)?'superseded':successors.has(r.id)?'prior_candidate':
        r.story_time?.kind==='all'&&r.approval==='confirmed'?'all':'last_observed'
      if(p.previous_record&&live.has(p.previous_record))row.previous=p.previous_record
    }
    if(r.type==='thread')Object.assign(row,{progress:p.progress,kind:p.thread_kind})
    if(r.type==='revelation')row.presentation=p.presentation
    if(r.type==='plan')Object.assign(row,{level:p.level,selection:p.selection})
    if(r.basis)row.basis=r.basis
    const related=p.actors?.some(id=>mentioned.has(id))||p.setup_records?.some(id=>
      live.get(id)?.r.payload.actors?.some(a=>mentioned.has(a)))
    const overlap=[...words(row.summary)].filter(k=>nearby.has(k)).length
    // Sharing a paragraph is a relevance hint, not independent corroboration.
    // Never boost an unlinked candidate belief merely because its holder
    // was named. The author may have withdrawn that particular inference.
    const matched=priority.has(person)||p.actors?.some(id=>priority.has(id))
    const aboutAction=r.type==='state'||r.type==='event'
    // A shared source cannot prove two claims equivalent. Withhold only
    // the extra priority, not independent items or an author confirmation.
    const update=r.type==='knowledge'&&(r.approval==='confirmed'||
      successors.get(p.previous_record)?.has(r.id)&&!held(origins,p.holder))
    const requested=matched&&(aboutAction||update)
    const score=(requested?12:0)+(aboutAction&&points(origins)?12:0)+(mentioned.has(person)||related?12:0)+Math.min(10,overlap*2)+(recent.has(through)?5:0)+
      (p.thread_kind==='foreshadowing'?3:0)+(p.progress==='open'?2:0)+(r.approval==='confirmed'?1:0)
    const history=row.validity==='superseded'?2:row.validity==='prior_candidate'?1:0
    entries.push({...item,row,score,history,requested})
  }
  // Relevance follows explicit links forward. A phrase in an old report
  // can otherwise win a slot while its correction misses the cutoff. Scores
  // are bounded and only increase, even with cyclic input.
  if(successors.size){
    const byId=new Map(entries.map(e=>[e.r.id,e]))
    const queue=entries.filter(e=>successors.has(e.r.id))
    for(const parent of queue){
      for(const id of successors.get(parent.r.id)){
        const child=byId.get(id)
        if(!child||child.score>=parent.score)continue
        child.score=parent.score
        if(successors.has(id))queue.push(child)
      }
    }
  }
  entries.sort(compare)
  const groups=Object.keys(limits).map(type=>{
    const group=entries.filter(e=>e.r.type===type)
    // Reserve one current item for an explicit author focus. Leave the
    // other slots to the normal mix of nearby prose and source matches.
    let at=group.findIndex(e=>e.requested&&!e.history)
    if(at<0&&type==='knowledge'&&initial.size)at=group.findIndex(e=>
      initial.has(e.r.id)&&priority.has(e.row.holder)&&!e.history&&!held(e.origins,e.row.holder))
    if(at>0)group.unshift(...group.splice(at,1))
    return group.slice(0,limits[type])
  })
  // Reserve the first round for diversity before filling by relevance.
  const candidates=[...groups.flatMap(group=>group.slice(0,1)),...groups.flatMap(group=>group.slice(1)).sort(compare)]
  const selected=new Set()
  let bytes=2
  for(const item of candidates){
    const cost=size(item.row)+(selected.size?1:0)
    if(bytes+cost<=maxBytes){selected.add(item);bytes+=cost}
  }
  const chosen=groups.flat().filter(e=>selected.has(e))
  const count=kind=>chosen.filter(e=>e.r.type===kind).length
  const through=kind=>Math.max(0,...entries.filter(e=>e.r.type===kind).map(e=>e.through))||null
  const threads=entries.filter(e=>e.r.type==='thread'),clues=threads.filter(e=>e.row.kind==='foreshadowing')
  const coverage={states:count('state'),stateThrough:through('state'),beliefs:count('knowledge'),knowledgeThrough:through('knowledge'),
    threads:count('thread'),threadThrough:through('thread'),availableThreads:threads.length,
    openClues:clues.filter(e=>e.row.progress==='open').length,possibleClues:clues.filter(e=>e.row.progress==='possible').length,
    worldRules:count('world_rule'),events:count('event'),revelations:count('revelation'),plans:count('plan'),
    bytes,maxBytes,omitted:entries.length-chosen.length}
  // Join source positions only on the host. They are not quotations and must
  // never be used as if a member had seen the prose for a distant chapter.
  const receipt=chosen.map(e=>({id:e.r.id,revision:e.r.revision,origins:e.origins,...dependencyReceipt(e,live)}))
  return {records:chosen.map(e=>e.row),coverage,receipt,identities,...reviewed&&{reviewed}}
}

export function continuationImpact(previous,current){
  const before=previous.contextReceipt??[],after=new Map((current.contextReceipt??[]).map(r=>[r.id,r]))
  const changed=before.filter(r=>hash(r)!==hash(after.get(r.id)??null))
  const chapters=new Set(changed.flatMap(r=>r.origins.map(([n])=>n)))
  const dependencies=new Set(changed.filter(r=>r.dependencies!==after.get(r.id)?.dependencies)
    .flatMap(r=>r.dependencyChapters??[]))
  for(const h of previous.characterHistory??[]){
    const now=current.characterHistory?.find(r=>r.name===h.name)
    for(const e of h.evidence)if(!now?.evidence.some(n=>hash(n)===hash(e)))chapters.add(e.chapter)
  }
  for(const c of previous.chapters)if(!current.chapters.some(d=>d.number===c.number&&d.sha256===c.sha256&&d.version_id===c.version_id))chapters.add(c.number)
  return {chapters:[...chapters].sort((a,b)=>a-b),records:changed.map(r=>r.id),
    dependencies:[...dependencies].filter(n=>!chapters.has(n)).sort((a,b)=>a-b)}
}

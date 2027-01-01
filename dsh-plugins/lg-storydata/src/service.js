import {timeKeys} from '../../lg-books/src/story-data/report-time.js'
export {comparePosition} from './narrative-items.js'
import {orderedPayoff,assessment,publicFact,isNarrative} from './narrative-items.js'
import {continuationFocus,continuationHints} from './continuation-references.js'
import {searchReviewed} from './reviewed-search.js'
import {baseRegistration} from './registration.js'
import {characterGroups,characterProtocol} from './character-core.js'
import {validateChange,validatePack,identity,fingerprint,sections} from './contracts.js'
import {ensureSchema,initialized,bookId,heads,packList,revision,sourceCheck,compareBatch as compareStored} from './storage.js'
import {resolveItems,skillUses} from './item-changes.js'
import {skillMemberSources,skillSnapshots,skillUseGroups} from './skill-use-history.js'
import {approvedOrigins,beliefLeads,beliefOrigins,readBeliefOrigins,saveBeliefOrigins,splitBeliefOrigins} from './belief-origin.js'
import {splitPlotReview,savePlotReview,readPlotReview,plotReviews} from './plot-review.js'
import {splitWorldReview,saveWorldOrigin,readWorldOrigin,worldOrigins} from './world-origin.js'
import {reviewUnits,decide,readReviews,storeReviews,reviewSummary,approvedChanges} from './item-review.js'

const readVersion = 'lg.outline.read.v1'
const receipt = row => ({token:row.token,status:row.status})
function candidate(db,token) {
  if (!initialized(db)) throw Error('找不到这次更新')
  const row = db.prepare('SELECT * FROM lg_outline_changes WHERE token=?').get(token)
  if (!row) throw Error('找不到这次更新')
  return row
}
function page(options) {
  const {offset=0,limit=30} = options
  if (!Number.isSafeInteger(offset) || offset<0 || !Number.isInteger(limit) || limit<1 || limit>100) throw Error('分页无效')
  return {offset,limit}
}

// Only setup and payoff require textual order. Causes may be narrated in
// reverse order, and an editorial revision is never a story timestamp.
function compareBatch(db,proposal,catalog){
  const changes=compareStored(db,proposal,catalog)
  let order
  for(const item of changes){
    if(!orderedPayoff(item,n=>sourcePositions(order??=chapterOrder(db),[item.evidence[n-1]])?.[0]))throw Error('伏笔回收必须另引晚于铺垫的正文段落')
  }
  return changes
}

export function chapterOrder(db){
  // Keep the chapter/scene ordering used by lg-books/readBook. Resolve only
  // direct children, never infer a scene's chapter from its document ID.
  const order=new Map(),counts=new Map()
  let chapter=0
  for(const row of db.prepare(`SELECT d.id,d.kind,d.parent_id FROM documents d
    LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
    WHERE d.kind IN ('chapter','scene') AND d.state IN ('draft','accepted','final')
      AND (d.kind='chapter' OR v.state IN ('draft','accepted','final'))
    ORDER BY d.kind='scene',d.sequence IS NULL,d.sequence,d.id`).iterate()){
    if(row.kind==='chapter'){order.set(row.id,{chapter:++chapter});continue}
    const parent=order.get(row.parent_id)
    if(!parent||parent.scene)continue
    const scene=(counts.get(row.parent_id)??0)+1
    counts.set(row.parent_id,scene)
    order.set(row.id,{chapter:parent.chapter,scene})
  }
  return order
}

// Public locations use chapter order and scene-local coordinates. Never
// return a partial set of locations when a source cannot be mapped.
export function sourcePositions(order,evidence,{compare,roles}={}){
  if(!evidence.length||!evidence.every(e=>e&&order.has(e.document_id)))return
  const points=new Map()
  for(const e of evidence){
    const {chapter,scene}=order.get(e.document_id)
    const point=scene?{chapter,scene,sceneParagraph:e.paragraph}:{chapter,paragraph:e.paragraph}
    if(compare){
      const hint=compare(e)
      if(!hint)return
      Object.assign(point,hint)
    }
    const key=[chapter,scene,e.paragraph].join(':')
    // Different editions can cite the same former coordinate.
    if(compare&&points.has(key)&&JSON.stringify(points.get(key))!==JSON.stringify(point))return
    if(roles){
      // A paragraph may contain two distinct quotes, or one quote with two roles.
      const labels=Object.keys(roles).filter(role=>roles[role]===e||points.get(key)?.roles?.includes(role))
      if(labels.length)point.roles=labels
    }
    points.set(key,point)
  }
  return [...points.values()].sort((a,b)=>a.chapter-b.chapter||(a.scene??0)-(b.scene??0)
    ||(a.sceneParagraph??a.paragraph)-(b.sceneParagraph??b.paragraph))
}

// Review locations describe the former evidence only. Never turn a
// surviving quote into a present-tense source without independent review.
export function reviewAt(order,evidence,check){
  if(!check.reviewPosition)return
  const reviewLocations=sourcePositions(order,evidence.filter(e=>!check(e)),{compare:check.reviewPosition})
  if(reviewLocations)return {reviewLocations}
}

function proposalAssessment(db,proposal,token){
  if(proposal.changes.some(c=>c.fact))return {}
  // Review metadata is keyed by proposal token. A linked person may be
  // first. Return the assessments for the one plot and/or one environment.
  return Object.assign({},...Array.from(new Set(proposal.changes.map(c=>c.section)),
    section=>summaryAssessment(db,section,token)))
}

function summaryAssessment(db,section,token){
  if(section==='world'){
    const worldOrigin=readWorldOrigin(db,token)
    if(worldOrigin)return {worldOrigin}
  }
  if(section==='plot'){
    const plotReview=readPlotReview(db,token)
    if(plotReview)return {plotReview}
  }
  return {}
}

export function summarySources(db,index,row,order,evidence,item){
  const {section,id,revision}=row
  const scoped=item?.fact&&assessment(item)
  if(scoped)row.fact=publicFact(item)
  const origin=section==='world'&&(scoped?scoped.worldOrigin:(index.world??=worldOrigins(db))(id,revision))
  const plot=section==='plot'&&(scoped?scoped.plotReview:(index.plot??=plotReviews(db))(id,revision))
  let roles
  if(origin){
    const {voice,speaker,claim}=origin
    const role={'人物说法':'claim','传闻':'report','叙述明示':'narration'}[voice]
    if(role&&evidence[claim-1]&&(voice!=='人物说法'||evidence[speaker-1])){
      row.sourceVoice=voice
      roles={...voice==='人物说法'&&{speaker:evidence[speaker-1]},[role]:evidence[claim-1]}
    }
  }
  if(plot&&evidence[plot.claim-1])roles={milestone:evidence[plot.claim-1]}
  if(scoped?.transition){
    const {anchor,claim,speaker,timing}=scoped.transition
    // The cited speaker may appear in the setup, not in the later payoff.
    // Describe the signature's location without attributing the whole chain.
    if(speaker)row.fact.signatureAt=anchor===claim?'source':
      speaker===anchor?'origin':speaker===claim?'finding':'source'
    roles={origin:evidence[anchor-1],finding:evidence[claim-1],...speaker&&{speaker:evidence[speaker-1]}}
    if(timing){
      roles.reported=evidence[timing.report-1]
      for(const key of timeKeys)if(timing[key])roles[key]=evidence[timing[key].ref-1]
    }
  }
  row.sourcePositions=sourcePositions(order,evidence,{roles})
  if(roles?.milestone&&row.sourcePositions)row.plotCheck={focus:plot.focus,stage:plot.stage}
  return roles
}

export function chapterProof(db,check,order=chapterOrder(db),details=false,lookup){
  let origins,leads
  const positions=rows=>sourcePositions(order,rows)
  return (evidence,entry,meta,id)=>{
    const chapters=refs=>[...new Set(refs.map(n=>evidence[n-1]).filter(check)
      .map(e=>order.get(e.document_id)?.chapter).filter(Boolean))].sort((a,b)=>a-b)
    const fields=Object.entries(meta?.fields??{}).filter(([key])=>!key.startsWith('@')&&key!=='$')
    // A skill member can depend on several passages. A surviving citation
    // alone does not validate the entire member after another one changed.
    const fieldChapters=refs=>entry.facet==='skill'&&refs.some(n=>!check(evidence[n-1]))?[]:chapters(refs)
    const freshness=entry.sources.every(n=>check(evidence[n-1]))?'current':'stale'
    // Keep partial skills readable without lending a valid citation to a
    // different member. One changed passage invalidates that whole member.
    const fieldPositions={}
    if(details&&entry.facet==='skill'&&!entry.suspended)for(const [key,refs] of fields){
      const rows=refs.map(n=>evidence[n-1])
      const positions=rows.every(check)&&sourcePositions(order,rows)
      if(positions)fieldPositions[key]=positions
    }
    // An edited paragraph need not invalidate a different use of the same skill.
    // Never infer the pairing from array order on legacy multi-use entries.
    const usePositions=details&&!entry.suspended&&entry.structured?.uses?.length>1&&
      skillUses(entry,meta).flatMap(({label,sources})=>{
        const rows=sources.map(n=>evidence[n-1])
        const positions=rows.every(check)&&sourcePositions(order,rows)
        return positions?[{label,positions}]:[]
      })
    const inspect=details&&id&&entry.facet==='knowledge'&&freshness==='current'&&!entry.suspended
    const history=inspect&&(origins??=beliefOrigins(db,check,positions))(id,evidence,entry,meta)
    const lead=inspect&&!history&&lookup&&(leads??=beliefLeads(db,check,positions,lookup))(id,evidence,entry,meta)
    return {chapters:chapters(entry.sources),...history&&{basisHistory:history},...lead&&{basisLead:lead},fields:Object.fromEntries(fields.map(([key,refs])=>[key,fieldChapters(refs)])),
      ...Object.keys(fieldPositions).length&&{fieldPositions},...usePositions?.length&&{usePositions},
      ...details&&freshness==='stale'&&!entry.suspended&&reviewAt(order,entry.sources.map(n=>evidence[n-1]),check),
      freshness,...details&&entry.facet==='knowledge'&&freshness==='current'&&!entry.suspended&&{
        sourcePositions:sourcePositions(order,entry.sources.map(n=>evidence[n-1]))}}
  }
}

// The caller holds the registered book's read snapshot. Follow only one
// continuous key in committed revisions, never the proposal or extraction log.
function previousBeliefs(db,state,proof,catalog){
  const field=catalog.categories.find(c=>c.id==='state')?.fields.find(f=>f.kind==='belief')
  if(!field)return
  const snapshots=new Map()
  for(const entry of state.entries){
    const current=state.entryProof[entry.key],value=entry.structured
    if(entry.facet!==field.id||current.freshness!=='current')continue
    // Jump past edits to other keys and support-only revisions. A scope edit
    // can advance this key's revision without changing the belief itself.
    const trail=[]
    let changed=entry.changedAtRevision,at=state.revision,later=value,visited=0
    // Limit the projection per item, not the durable audit history. A correction
    // to the acquisition method must not hide a preceding change of belief.
    while(Number.isSafeInteger(changed)&&changed>1&&changed<=at&&trail.length<6&&visited++<24){
      at=changed-1
      if(!snapshots.has(at))snapshots.set(at,revision(db,state.id,state.module,at))
      const prior=snapshots.get(at)
      if(prior?.id!==state.id||prior.module!==state.module||prior.section!=='people'||prior.expected_revision!==at-1)break
      const old=prior.entries?.find(e=>e.key===entry.key)
      if(!old||old.facet!==entry.facet||old.target_id!==entry.target_id||
          old.structured?.target!==value.target||old.structured.topic!==value.topic)break
      const source=proof(prior.evidence,old,prior.entryMeta?.find(m=>m.key===old.key),state.id)
      if(source.freshness!=='current')break
      const {conclusion,method,stance}=old.structured
      if(conclusion!==later.conclusion||method!==later.method||stance!==later.stance){
        trail.push({revision:at,conclusion,method,stance,chapters:source.chapters,
          ...source.basisHistory&&{basisHistory:source.basisHistory},
          ...source.sourcePositions&&{sourcePositions:source.sourcePositions}})
        later=old.structured
      }
      changed=prior.entryMeta?.find(m=>m.key===entry.key)?.revision??at
    }
    if(trail.length)current.previousBelief=trail[0]
    if(trail.length>1)current.earlierBeliefs=trail.slice(1)
  }
}

// Skill members change independently. A later use or level update must not
// hide the earlier revision that cleared a restriction on this same skill.
function previousSkills(db,ability,latest,proof,details,preview=true){
  const read=skillSnapshots(db,ability,latest)
  function memberProof(state,member){
    const {item}=state,sources=skillMemberSources(state,member)
    if(!sources)return
    const result=proof(item.evidence,{sources,facet:'skill'},{fields:{[member]:sources}})
    if(result.freshness==='current'&&result.chapters.length)
      return {chapters:result.chapters,positions:result.fieldPositions?.[member]}
  }
  // Each member can change on a different revision. Stop at a removal,
  // suspension, renamed skill, or break in the verified source chain.
  // A revised use does not invalidate an unrelated change in level or
  // restriction. On partial reads require both the name and this member
  // to have verified, addressable evidence. Summary clients stay conservative.
  const verified=(current,member)=>current.freshness==='current'||
    details&&current.fieldPositions?.name?.length&&current.fieldPositions?.[member]?.length
  function* history(entry,member,current){
    let at=entry.changedAtRevision,expected=entry.structured[member]
    while(Number.isSafeInteger(at)&&at>1&&at<=ability.revision){
      const after=read(at,entry.key,entry.structured.name),before=read(at-1,entry.key,entry.structured.name)
      if(!before||!after||before.entry.suspended||after.entry.suspended||after.entry.structured[member]!==expected)return
      const value=before.entry.structured[member]
      if(value!==expected){
        if(typeof value!=='string')return
        const old=memberProof(before,member),next=memberProof(after,member)
        if(!next)return
        const update={revision:at-1,updatedChapters:next.chapters,...next.positions&&{updatedSourcePositions:next.positions}}
        if(!old||!verified(current,member)||current.freshness==='stale'&&(!old.positions||!next.positions)){
          // Preserve a valid removal without returning the obsolete value.
          if(expected===null&&current.fields[member]?.length)(current.removals??={})[member]=update
          return
        }
        yield {...update,value,chapters:old.chapters,...old.positions&&{sourcePositions:old.positions}}
        if(!old.positions||!next.positions)return
        expected=value
      }
      const prior=before.meta?.revision??at-1
      if(prior>=at)return
      at=prior
    }
  }
  // Keep the original nearest-change view for every skill first. Only
  // paragraph-detail clients request deeper history. Share the 24-snapshot
  // budget across members, one round at a time, up to six changes each.
  const follow=[]
  // Passage reads resolve fields at exact positions and only need the
  // current proof and any legacy groups of uses from this view.
  if(preview)for(const entry of ability.entries){
    const current=ability.entryProof[entry.key]
    if(entry.facet!=='skill'||entry.suspended||entry.changedAtRevision<=1)continue
    for(const member of ['limit','level','performance','condition','cost']){
      if(!Object.hasOwn(entry.structured,member)||!verified(current,member)&&
        !(entry.structured[member]===null&&current.fields[member]?.length))continue
      const trail=history(entry,member,current)
      const head=trail.next().value
      if(!head)continue
      const changes=current.previousSkill??={}
      changes[member]=head
      if(head.sourcePositions&&head.updatedSourcePositions)follow.push({head,trail})
    }
  }
  for(const item of follow){
    const change=item.trail.next().value
    if(!change?.sourcePositions||!change.updatedSourcePositions)continue
    const earlier=item.head.earlier??=[]
    if(earlier.push(change)<5)follow.push(item)
  }
  if(details)for(const entry of ability.entries){
    if(entry.facet!=='skill'||entry.changedAtRevision<=1)continue
    const groups=skillUseGroups(entry,ability.revision,read)
    if(groups)ability.entryProof[entry.key].useGroups=groups.map(({indexes,sources})=>{
      const detail=proof(latest.evidence,{sources,facet:'skill'},{fields:{uses:sources}})
      return {indexes,positions:detail.fieldPositions?.uses??[]}
    })
  }
}

// Only the visible Book Records page opts in. Share the chapter order once
// and the bounded revision cache per holder, with no proposal or raw evidence.
export function addBookProofs(db,items,check,{skillProofs=true,sourceDetails=false,skillPreview=true,currentOnly=false}={},lookup){
  const groups=new Map()
  for(const item of items){
    const skill=skillProofs&&item.module==='core@2.ability'&&item.facet==='skill'
    const belief=sourceDetails&&item.module==='core@2.state'&&item.facet==='knowledge'
    const bond=sourceDetails&&item.module==='core@2.relation'&&item.facet==='bond'
    const summary=sourceDetails&&isNarrative(item.section,item.module)&&['plot','world'].includes(item.section)
    if(!summary&&(item.section!=='people'||!item.structured||!skill&&!belief&&!bond))continue
    if(!skill&&item.suspended)continue
    const group=JSON.stringify([item.id,item.module])
    if(!groups.has(group))groups.set(group,[])
    groups.get(group).push(item)
  }
  if(!groups.size)return
  const order=chapterOrder(db),proof=chapterProof(db,check,order,sourceDetails,lookup)
  let conflicts,bondConflicts
  const sources={}
  for(const rows of groups.values()){
    const {id,module,revision:number}=rows[0],latest=revision(db,id,module,number)
    if(isNarrative(rows[0].section,module)){
      if(rows[0].freshness!=='current'){
        Object.assign(rows[0],reviewAt(order,latest.evidence,check))
        continue
      }
      summarySources(db,sources,rows[0],order,latest.evidence,latest)
      continue
    }
    const view={id,module,revision:number,entries:[],entryProof:Object.create(null)}
    for(const row of rows){
      const entry=latest.entries.find(e=>e.key===row.key)
      const meta=latest.entryMeta?.find(m=>m.key===row.key)
      const current=proof(latest.evidence,entry,meta,id)
      view.entryProof[row.key]=current
      view.entries.push({...entry,changedAtRevision:meta?.revision??number})
      if(entry.facet==='skill')row.skillProof=current
      else{
        if(current.freshness==='current'){
          row.sourcePositions=current.sourcePositions
          if(entry.facet==='knowledge')row.beliefProof=current
          if(meta)row.changedAtRevision=meta.revision
        }else if(current.reviewLocations)row.reviewLocations=current.reviewLocations
        if(!entry.target_id){
          const ambiguous=entry.facet==='bond'?
            (bondConflicts??=characterNameIndex(db,undefined,{forBonds:true}).conflicts):
            (conflicts??=conflictingCharacterNames(db))
          if(ambiguous.has(entry.structured.target.normalize('NFKC').trim()))row.targetAmbiguous=true
        }
      }
    }
    if(module==='core@2.relation')continue
    if(sourceDetails||module==='core@2.ability')markPending(db,view,lookup,true)
    if(number>1&&!currentOnly){
      if(module==='core@2.ability')previousSkills(db,view,latest,proof,sourceDetails,skillPreview)
      else previousBeliefs(db,view,proof,baseRegistration)
    }
  }
}

export {addBookProofs as addBookSkillProofs}

// A later challenge to an approved item belongs to the review session.
// Keep it separate from staleness and from the durable dossier itself.
function sameReviewSources(db,view,subject,count,earlier){
  if(!Number.isSafeInteger(earlier)||earlier<1||earlier>=view.revision)return false
  const {total}=db.prepare(`SELECT count(*) AS total FROM lg_outline_revisions r
    JOIN lg_outline_changes c ON r.token=c.token AND c.status='committed' AND c.actor<>c.reviewer
    WHERE r.id=? AND r.module=? AND r.section='people' AND r.revision BETWEEN ? AND ?`)
    .get(view.id,view.module,earlier,view.revision)
  if(total!==view.revision-earlier+1)return false
  // Support can add another citation without changing the judgment's
  // revision. Check the actual approved evidence, not the slot numbers.
  const signature=n=>{
    const item=revision(db,view.id,view.module,n)
    if(!item)return
    if(item.expected_revision!==n-1||item.id!==view.id||item.module!==view.module||item.section!=='people')return
    const group=item.entries.filter(e=>e.facet==='knowledge'&&e.structured?.target===subject)
    if(group.length!==count||group.some(e=>e.suspended||!e.sources.length||e.sources.some(i=>!item.evidence[i-1])))return
    return fingerprint(group.map(e=>[e.key,e.target_id,e.structured,e.sources.map(i=>item.evidence[i-1])]))
  }
  const before=signature(earlier)
  return !!before&&before===signature(view.revision)
}

export function* beliefChecks(db,view,lookup,history=false){
  if(!lookup||view.module!=='core@2.state')return
  const bySubject=new Map(),versions=new Map(view.entryMeta?.map(m=>[m.key,m.revision]))
  for(const entry of view.entries??[]){
    const subject=entry.structured?.target,proof=view.entryProof?.[entry.key]
    if(entry.facet!=='knowledge'||!subject||entry.suspended||view.entryProof&&proof?.freshness!=='current')continue
    if(!bySubject.has(subject))bySubject.set(subject,[])
    bySubject.get(subject).push({key:entry.key,changed:entry.changedAtRevision??versions.get(entry.key)??view.revision})
  }
  const claims=history&&view.revision>1&&new Map((view.entries??[]).map(e=>[e.key,e.structured]))
  for(const [subject,entries] of bySubject){
    const priorClaims=claims&&entries.every(e=>e.changed<view.revision)&&entries.map(({key})=>{
      const {target,topic,conclusion,stance,method}=claims.get(key)
      return fingerprint([key,target,topic,conclusion,stance,method])
    })
    const review=lookup({book_id:bookId(db),id:view.id,revision:view.revision,subject,entries,...priorClaims&&{priorClaims}})
    const held=new Set(Array.isArray(review)?review:review?.keys)
    const earlier=priorClaims&&!review?.lastCheck&&review?.earlierCheck
    const earlierCheck=earlier&&sameReviewSources(db,view,subject,entries.length,earlier.atRevision)?earlier:undefined
    yield {entries,held,lastCheck:review?.lastCheck,earlierCheck}
  }
}

function markPending(db,view,lookup,history=false){
  if(lookup&&view.module==='core@2.ability'){
    for(const {key,facet,structured,suspended} of view.entries){
      const proof=view.entryProof[key]
      if(facet!=='skill'||!structured?.name||suspended||proof?.freshness!=='current')continue
      const stamps=Object.fromEntries(Object.entries(structured).filter(([,v])=>v!=null)
        .map(([k,v])=>[k,fingerprint([key,k,v])]))
      const review=lookup({book_id:bookId(db),id:view.id,revision:view.revision,skill:structured.name,entries:[{key,stamps}]})
      if((Array.isArray(review)?review:review?.keys)?.includes(key))proof.reviewPending=true
    }
    return
  }
  for(const {entries,held,lastCheck,earlierCheck} of beliefChecks(db,view,lookup,history)){
    if(lastCheck)view.entryProof[entries[0].key].lastCheck=lastCheck
    else if(earlierCheck)view.entryProof[entries[0].key].earlierCheck=earlierCheck
    for(const {key} of entries)if(held.has(key)){
      view.entryProof[key].reviewPending=true
      delete view.entryProof[key].basisLead
    }
  }
}

// The broad index includes stale and unpublished aliases. Use it to veto
// ambiguous matches, never as evidence for a link or a list of public names.
function conflictingCharacterNames(db) {
  return characterNameIndex(db).conflicts
}

export function characterNameIndex(db,requested,{changes=[],spellings,forBonds=false,profilesOnly=false}={}) {
  const owners=new Map(),conflicts=new Set(),matches=new Set()
  function mark(id,value){
    if(typeof value!=='string')return
    const name=value.normalize('NFKC').trim()
    if(!name)return
    spellings?.get(value)?.add(id)
    if(name===requested)matches.add(id)
    if(owners.has(name)&&owners.get(name)!==id)conflicts.add(name)
    else owners.set(name,id)
  }
  const profiles=db.prepare(`SELECT h.id,json_extract(r.item,'$.title') AS title,
    CASE WHEN h.module='core@2.profile' THEN json_extract(r.item,'$.entries') END AS fields`+heads+
    "WHERE r.section='people' AND coalesce(json_array_length(r.item,'$.entries'),1)>0")
  const revised=new Set()
  function markProfile(id,entries){
    const names=entries.find(e=>e.facet==='names')?.structured
    mark(id,names?.primary)
    for(const alias of names?.aliases??[])mark(id,alias)
  }
  for(const item of changes)if(item.section==='people'){
    mark(item.id,item.title)
    if(item.module==='core@2.profile'){
      revised.add(item.id)
      markProfile(item.id,item.entries)
    }
  }
  for(const {id,title,fields} of profiles.iterate()){
    mark(id,title)
    if(fields&&!revised.has(id))markProfile(id,JSON.parse(fields))
  }
  if(profilesOnly)return {owners,conflicts,matches}
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get()){
    const records=db.prepare(`SELECT r.id,json_extract(v.payload_json,'$.payload.name') AS name,
      json_extract(v.payload_json,'$.payload.aliases') AS aliases
      FROM lg_story_data_records r JOIN lg_story_data_revisions v ON v.id IN (r.head,r.confirmed_head)
      WHERE r.type='entity' AND v.approval IN ('candidate','confirmed')
        AND json_extract(v.payload_json,'$.payload.entity_kind')='character'`)
    for(const {id,name,aliases} of records.iterate()){
      mark(id,name)
      for(const alias of JSON.parse(aliases??'[]'))mark(id,alias)
    }
  }
  if(forBonds){
    // Retired spellings can block a reassignment but never supply a target.
    // Include the old head when this same transaction replaces a profile.
    const veto=(id,value)=>{
      if(typeof value!=='string')return
      const name=value.normalize('NFKC').trim()
      if(owners.has(name)&&owners.get(name)!==id)conflicts.add(name)
    }
    const history=db.prepare(`SELECT r.id,json_extract(e.value,'$.structured') AS names
      FROM lg_outline_heads h JOIN lg_outline_revisions r USING(id,module)
      JOIN json_each(r.item,'$.entries') e
      WHERE h.module='core@2.profile' AND (r.revision<h.revision OR h.id IN (SELECT value FROM json_each(?)))
        AND json_extract(e.value,'$.facet')='names'`)
    for(const {id,names} of history.iterate(JSON.stringify([...revised]))){
      const {primary,aliases}=JSON.parse(names)
      veto(id,primary)
      for(const alias of aliases??[])veto(id,alias)
    }
  }
  return {owners,conflicts,matches}
}

// A read-time hint for full-book navigation only. A title or a unique
// spelling is not proof. Both reviewed fields must still cite that spelling.
function mentionsName(item,entry,field,name,check){
  const meta=item.entryMeta?.find(m=>m.key===entry.key)
  const refs=meta?.fields?.[field]??entry.sources
  return refs?.length&&refs.every(n=>check(item.evidence[n-1]))&&
    refs.some(n=>item.evidence[n-1].quote.includes(name))
}

function reviewedNames(db,id,check){
  const row=db.prepare('SELECT r.item'+heads+
    "JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer "+
    "WHERE h.id=? AND h.module='core@2.profile' AND r.section='people'").get(id)
  const profile=row&&JSON.parse(row.item)
  const entry=profile?.entries.find(e=>e.facet==='names'&&!e.suspended)
  if(!entry)return []
  const {primary,aliases}=entry.structured
  return [primary,...aliases??[]].filter(name=>name&&mentionsName(profile,entry,name===primary?'primary':'aliases',name,check))
}

function presentRows(db,rows,dossier,summaryId,resolveNames=!!dossier) {
  const check=sourceCheck(db,{manuscript:true})
  let order,index,conflicts
  const profiles=new Map()
  const sources={}
  const proof=dossier&&rows.length?chapterProof(db,check,undefined,dossier.sourceDetails,dossier.lookup):null
  // Links navigate by dossier ID. The source of a linked dossier can go
  // stale independently of this row. Reuse checks within this read only.
  const target=db.prepare('SELECT r.section,r.item'+heads+'WHERE h.id=? ORDER BY h.module')
  const known=new Map()
  function related(id){
    if(known.has(id))return known.get(id)
    let result={id,title:'关联档案',freshness:'stale'}
    for(const row of target.iterate(id)){
      const {title,evidence}=JSON.parse(row.item)
      result={id,title,section:row.section}
      if(evidence.length&&evidence.every(check))break
      result.freshness='stale'
    }
    known.set(id,result)
    return result
  }
  return rows.map(row=>{
    const latest=JSON.parse(row.item)
    const {id,section,module,title,text,basis,links,evidence,entries,entryMeta}=latest
    const targets=links.map(related)
    const result={id,section,module,title,text,basis,links,related:targets.map(({section,...link})=>link),
      related_sections:Object.fromEntries(targets.map(({id,section})=>[id,section])),
      ...proof&&entries&&{entryProof:Object.fromEntries(entries.map(entry=>[entry.key,
        proof(evidence,entry,entryMeta?.find(m=>m.key===entry.key),module==='core@2.state'?id:undefined)]))},
      ...(entries && {entries:entries.map(({sources,...entry})=>Object.hasOwn(entry,'structured')?{...entry,
        changedAtRevision:entryMeta?.find(m=>m.key===entry.key)?.revision??row.revision,
        value:typeof entry.structured==='string'?entry.structured:JSON.stringify(entry.structured),tags:[]}:entry)}),
      revision:row.revision,standing:'reviewed_summary',freshness:evidence.every(check)&&
        orderedPayoff(latest,n=>sourcePositions(order??=chapterOrder(db),[evidence[n-1]])?.[0])?'current':'stale'}
    // The relation index and incoming links omit the full proof map. On a
    // mixed row carry only the status of each observation, so the recipient
    // never learns even the keys of the other person's unrelated entries.
    if((module==='core@2.relation'||module==='core@1.relationships')&&result.freshness==='stale'&&!result.entryProof){
      for(const [i,entry] of result.entries.entries()){
        const refs=entries[i].sources
        entry.freshness=refs?.length&&refs.every(n=>check(evidence[n-1]))?'current':'stale'
      }
    }
    if(module==='core@2.relation'||module==='core@1.relationships'||dossier&&module==='core@2.state'){
      for(const [i,entry] of (result.entries??[]).entries()){
        const name=entry.structured?.target??entry.target
        if(typeof name!=='string'||!name||entry.target_id||(entry.structured&&!['bond','knowledge'].includes(entry.facet)))continue
        const term=name.normalize('NFKC').trim()
        if(module==='core@2.state'){
          conflicts??=conflictingCharacterNames(db)
          if(conflicts.has(term))entry.target_ambiguous=true
          continue
        }
        index??=characterNameIndex(db,undefined,{forBonds:true})
        const owner=index.owners.get(term)
        if(index.conflicts.has(term))entry.target_ambiguous=true
        else if(resolveNames&&module==='core@2.relation'&&entry.facet==='bond'&&owner&&owner!==id&&
          !entry.suspended&&mentionsName(latest,entries[i],'target',name,check)){
          if(!profiles.has(owner))profiles.set(owner,reviewedNames(db,owner,check))
          if(profiles.get(owner).includes(name))entry.resolved_target_id=owner
        }
      }
    }
    if(isNarrative(section,module)&&(section!=='people'||id===summaryId)){
      order??=chapterOrder(db)
      if(result.freshness==='stale')Object.assign(result,reviewAt(order,evidence,check))
      else summarySources(db,sources,result,order,evidence,latest)
    }
    if(proof&&id===dossier.id&&section==='people'&&module==='core@2.ability'&&row.revision>1)
      previousSkills(db,result,latest,proof,dossier.sourceDetails)
    if(proof&&id===dossier.id&&section==='people'&&module==='core@2.state'&&row.revision>1
        &&result.entries?.some(e=>e.facet==='knowledge'&&e.changedAtRevision>1))
      previousBeliefs(db,result,proof,dossier.registration())
    if(dossier?.sourceDetails)markPending(db,result,dossier.lookup,true)
    return result
  })
}

// A text-only bond can point back to this character only if its name identifies one dossier.
function incomingCharacterRelations(db,id) {
  if(!db.prepare("SELECT 1 FROM lg_outline_heads WHERE id<>? AND module IN ('core@2.relation','core@1.relationships') LIMIT 1").get(id))return []
  let names=[]
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get()){
    names=db.prepare(`WITH characters AS (
      SELECT r.id,json_extract(v.payload_json,'$.payload.name') AS name,json_extract(v.payload_json,'$.payload.aliases') AS aliases
      FROM lg_story_data_records r JOIN lg_story_data_revisions v ON r.head=v.id
      WHERE r.type='entity' AND json_extract(v.payload_json,'$.payload.entity_kind')='character'
    ), names AS (SELECT id,name FROM characters UNION SELECT c.id,a.value FROM characters c,json_each(c.aliases) a)
    SELECT name FROM names GROUP BY name HAVING count(*)=1 AND min(id)=?`).all(id).map(row=>row.name)
  }
  const candidates=[...new Set([...names,...reviewedNames(db,id,sourceCheck(db,{manuscript:true}))])]
  const rows=db.prepare('SELECT r.item,h.revision'+heads+`WHERE h.id<>? AND r.section='people'
    AND (h.module='core@2.relation' OR (h.module='core@1.relationships' AND NOT EXISTS (
      SELECT 1 FROM lg_outline_heads newer WHERE newer.id=h.id AND newer.module='core@2.relation')))
    AND EXISTS (SELECT 1 FROM json_each(r.item,'$.entries') e WHERE json_extract(e.value,'$.target_id')=?
      OR (json_extract(e.value,'$.target_id') IS NULL AND
        coalesce(json_extract(e.value,'$.structured.target'),json_extract(e.value,'$.target')) IN (SELECT value FROM json_each(?))))
    ORDER BY h.id`).all(id,id,JSON.stringify(candidates))
  return presentRows(db,rows,undefined,undefined,true).map(item=>({...item,entries:item.entries.filter(e=>
    e.target_id ? e.target_id===id : !e.target_ambiguous&&(e.resolved_target_id===id||names.includes(e.structured?.target??e.target)))})).filter(item=>item.entries.length)
}

// Registration and the graph must refer to the same person. Check the
// approved subset in the write transaction, including names added by this
// batch. Resolving ambiguity takes a deliberate choice outside the agent.
function checkAgentBonds(db,changes){
  const checks=[],spellings=new Map()
  const nameOf=entry=>entry?.structured?.target??entry?.target
  for(const item of changes){
    const legacy=item.module==='core@1.relationships'
    if(!legacy&&item.module!=='core@2.relation')continue
    const before=revision(db,item.id,item.module,item.expected_revision)
    const prior=new Map(before?.entries.map(e=>[e.key,e]))
    const current=new Map(item.entries.map(e=>[e.key,e]))
    for(const {key} of item.operations??item.entries){
      const old=prior.get(key),next=current.get(key)
      const entry=next??old
      if(!entry||(!legacy&&entry.facet!=='bond'))continue
      if(!item.operations&&old&&fingerprint(old)===fingerprint(next))continue
      checks.push({owner:item.id,entry,old})
      for(const name of [nameOf(old),nameOf(entry)])if(name)spellings.set(name,new Set())
    }
  }
  if(!checks.length)return
  const {owners,conflicts}=characterNameIndex(db,undefined,{changes,spellings,forBonds:true})
  function resolve(entry,owner){
    const name=nameOf(entry),term=name.normalize('NFKC').trim()
    const ids=spellings.get(name),id=entry.target_id
    if(conflicts.has(term))
      throw Error('关系对象有同名人物，请先用唯一称呼区分对象')
    if(id&&!ids.has(id))throw Error('关系对象的称呼与人物编号不符，请使用该人物已登记的姓名或别名')
    const match=id??owners.get(term)
    if(match===owner)throw Error('关系对象须为其他人物')
    return id??(ids.has(match)?match:undefined)
  }
  for(const {owner,entry,old} of checks){
    const id=resolve(entry,owner)
    if(old&&nameOf(old)!==nameOf(entry)&&(!id||resolve(old,owner)!==id))
      throw Error('同一关系事项不能换成另一个对象，请另建事项')
  }
}

export function createOutline(books,registration=()=>structuredClone(baseRegistration),reviewKeys) {
  // Copies can share a book ID and item versions. Review receipts belong to the local book path.
  const reviewAt=path=>reviewKeys&&(scope=>reviewKeys({...scope,path}))
  function hintsFor(path,request){
    return books.readState(path,db=>{
      if(!initialized(db))return continuationFocus(request)
      const order=chapterOrder(db),lookup=reviewAt(path)
      return continuationHints(db,request,{order,positions:evidence=>sourcePositions(order,evidence),
        names:()=>characterNameIndex(db),markPending:view=>markPending(db,view,lookup)})
    })
  }
  return {
    characterProtocol,registration,
    // Deliberately not an HTTP action. The team host supplies the book and
    // reading grant from its immutable source, never from tool arguments.
    searchReviewed(path,scope,query){
      return books.readState(path,db=>{
        const order=chapterOrder(db)
        return searchReviewed(db,scope,query,{order,catalog:registration(),
          positions:list=>sourcePositions(order,list),names:(profilesOnly=false)=>characterNameIndex(db,undefined,{forBonds:true,profilesOnly}),
          markPending:view=>markPending(db,view,reviewAt(path))})
      })
    },
    continuationHints:hintsFor,
    continuationReferences:(path,request)=>hintsFor(path,request).reviewed,
    character(path,options) {
      if (!options || Object.keys(options).join()!=='id' || typeof options.id!=='string'
          || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(options.id)) throw Error('需要单个人物档案 ID')
      const {id}=options
      return books.readState(path,db=>{
        const modules=characterGroups.map(g=>g.module)
        const rows=initialized(db) ? db.prepare('SELECT r.item,h.revision'+heads+
          "WHERE h.id=? AND r.section='people' AND h.module IN ("+modules.map(()=>'?').join(',')+")").all(id,...modules) : []
        const items=new Map((rows.length?presentRows(db,rows):[]).map(item=>[item.module,item]))
        return {api_version:'lg.outline.character.v1',book_id:bookId(db),id,groups:characterGroups.map(({module,label,facets})=>({
          module,label,facets:facets.map(({id,label})=>({id,label})),item:items.get(module)??null}))}
      })
    },
    registeredCharacter(path,options) {
      const id=options?.id
      if(!options||!Object.hasOwn(options,'id')||Object.keys(options).some(key=>key!=='id'&&key!=='sourceDetails')||
        Object.hasOwn(options,'sourceDetails')&&typeof options.sourceDetails!=='boolean'||typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id))throw Error('需要人物档案 ID')
      return books.readState(path,db=>{
        const items=initialized(db)?presentRows(db,db.prepare('SELECT r.item,h.revision'+heads+"WHERE h.id=? AND r.section='people' AND h.module LIKE 'core@2.%' ORDER BY h.module").all(id),{id,registration,sourceDetails:options.sourceDetails===true,lookup:reviewAt(path)}):[]
        return {version:'lg.storydata.character.v2',id,book_id:bookId(db),items,incomingRelations:initialized(db)?incomingCharacterRelations(db,id):[]}
      })
    },
    entrySources(path,options={}) {
      const {id,module,revision:number,key,member,use}=options
      const paged=Object.hasOwn(options,'offset')||Object.hasOwn(options,'limit')
      const {offset,limit}=page(options)
      if (Object.keys(options).some(k=>!['id','module','revision','key','member','use','offset','limit'].includes(k)) || ![id,module,key].every(v=>typeof v==='string' && v.length>0 && v.length<=120) ||
          (Object.hasOwn(options,'use')&&(member!=='uses'||module!=='core@2.ability'||
            typeof use!=='string'||!use||Array.from(use).length>48))||
          (member!==undefined&&(typeof member!=='string'||!/^[a-z][a-z0-9-]{0,39}$/.test(member)))||
          !Number.isSafeInteger(number) || number<1) throw Error('无效的人物登记引用')
      return books.readState(path,db=>{
        const item=initialized(db) && revision(db,id,module,number)
        const entry=item?.section==='people' && item.entries?.find(e=>e.key===key)
        if (!entry) throw Error('找不到此版本的人物登记条目')
        const documents=db.prepare('SELECT title FROM documents WHERE id=?'), current=sourceCheck(db,{manuscript:true})
        if(member!==undefined&&(!entry.structured||typeof entry.structured!=='object'||!Object.hasOwn(entry.structured,member)))throw Error('找不到此事项属性')
        const meta=item.entryMeta?.find(m=>m.key===key)
        const citations=use!==undefined?skillUses(entry,meta).find(r=>r.label===use)?.sources:
          member===undefined?entry.sources:meta?.fields?.[member]??entry.sources
        if(!citations)throw Error('找不到此用途的独立引文，请核对整组用途')
        if(!paged&&citations.length>100)throw Error('引文超过 100 条，请指定 offset 和 limit 分页读取')
        const items=(paged?citations.slice(offset,offset+limit):citations).map(n=>{
          const source=item.evidence[n-1]
          return {title:documents.get(source.document_id)?.title??'正文',paragraph:source.paragraph,
            version_id:source.version_id,quote:source.quote,current:current(source)}
        })
        return paged?{items,offset,limit,total:citations.length}:items
      })
    },
    packs(path) { return books.readState(path,db=>structuredClone(packList(db))) },
    enablePack(path,pack) {
      validatePack(pack)
      return books.changeState(path,db=>{
        ensureSchema(db)
        const prior = db.prepare('SELECT spec FROM lg_outline_packs WHERE id=?').get(pack.id)
        if (prior && fingerprint(JSON.parse(prior.spec)) !== fingerprint(pack)) throw Error('本书已固定此包的版本和定义')
        db.prepare('INSERT OR IGNORE INTO lg_outline_packs(id,spec) VALUES(?,?)').run(pack.id,JSON.stringify(pack))
        return {id:pack.id,version:pack.version}
      })
    },
    propose(path,proposal,actor) {
      const catalog=registration()
      validateChange(proposal,catalog)
      actor = identity(actor)
      const compare=db=>{
        if (bookId(db) !== proposal.book_id) throw Error('更新与作品标识不一致')
        if(!proposal.changes.length)return {token:null,status:'no_change'}
        // Older books have the base tables but no per-item review tables.
        // A duplicate or a no-op must not migrate them on a read-through.
        const existing=initialized(db)
        if(!existing)ensureSchema(db)
        const token = fingerprint({actor,proposal})
        const prior = db.prepare('SELECT token,status FROM lg_outline_changes WHERE token=?').get(token)
        if (prior) return receipt(prior)
        // Freeze the exact revision the proposer read. Only reviewed operations
        // on independent keys may later be carried across other revisions.
        const validSource=sourceCheck(db,{manuscript:true})
        const expanded=proposal.changes.map(item=>{
          if(!item.module.startsWith('core@2.'))return item
          if(item.operations&&!item.evidence.every(validSource))throw Error('事项原文依据无效或已过期')
          const before=revision(db,item.id,item.module,item.expected_revision)
          if(item.expected_revision&&!before)throw Error('Main 版本已变化，请重新比较')
          return resolveItems(item,before,catalog)
        })
        const changes = compareBatch(db,{...proposal,changes:expanded},catalog)
        if (!changes.length) return {token:null,status:'no_change'}
        if(existing)ensureSchema(db)
        const payload = JSON.stringify({...proposal,changes,...changes.some(c=>c.operations||c.fact)&&{item_review:1}})
        db.prepare("INSERT INTO lg_outline_changes(token,actor,payload,status) VALUES(?,?,?,'pending')").run(token,actor,payload)
        return {token,status:'pending'}
      }
      return proposal.changes.length?books.changeState(path,compare):books.readState(path,compare)
    },
    inspect(path,token) {
      return books.readState(path,db=>{
        const row = candidate(db,token), proposal = JSON.parse(row.payload)
        const reviews=readReviews(db,token)
        const assessment=proposalAssessment(db,proposal,token)
        const changes=proposal.changes.map(after=>({before:revision(db,after.id,after.module,after.expected_revision),after}))
        return {...receipt(row),actor:row.actor, reviewer:row.reviewer, reason:row.reason, book_id:proposal.book_id, beat:proposal.beat,
          review_items:reviewUnits(proposal,changes,{pending:row.status==='pending'}),reviews,...reviewSummary(reviews),...assessment,changes}
      })
    },
    review(path,token,input,reviewer) {
      reviewer = identity(reviewer)
      return books.changeState(path,db=>{
        const row = candidate(db,token)
        if (row.actor === reviewer) throw Error('提议人与审查人须独立')
        const proposal=JSON.parse(row.payload)
        const {decision:rest,origin}=splitWorldReview(proposal,input)
        const {decision:items,plotReview}=splitPlotReview(proposal,rest)
        const {decision,origins}=splitBeliefOrigins(items)
        const {status,reason,reviews}=decide(reviewUnits(proposal),decision)
        const approved=approvedOrigins(db,proposal,reviews,origins,row.status==='pending')
        const summary=reviewSummary(reviews)
        if (row.status !== 'pending') {
          if ((row.status===status || (row.status==='committed' && status==='approved')) && row.reviewer===reviewer &&
              row.reason===reason && fingerprint(readReviews(db,token))===fingerprint(reviews) &&
              fingerprint(readBeliefOrigins(db,token))===fingerprint(approved) &&
              fingerprint(proposalAssessment(db,proposal,token))===
              fingerprint({...origin&&{worldOrigin:origin},...plotReview&&{plotReview}}))return {...receipt(row),...summary}
          throw Error('该版本已经审查')
        }
        if(status==='approved'){
          const catalog=registration()
          compareBatch(db,approvedChanges(db,proposal,reviews,catalog),catalog)
        }
        ensureSchema(db)
        storeReviews(db,token,reviews)
        saveWorldOrigin(db,token,origin)
        savePlotReview(db,token,plotReview)
        saveBeliefOrigins(db,token,approved)
        db.prepare('UPDATE lg_outline_changes SET status=?,reviewer=?,reason=? WHERE token=?').run(status,reviewer,reason,token)
        return {token,status,...summary}
      })
    },
    commit(path,token,{requireUniqueRelations=false}={}) {
      return books.changeState(path,db=>{
        const row = candidate(db,token)
        const reviews=readReviews(db,token)
        if (row.status==='committed') return {...receipt(row),...reviewSummary(reviews)}
        if (row.status!=='approved') throw Error('此更新尚未通过审查')
        const catalog=registration()
        const proposal=JSON.parse(row.payload)
        if(proposal.changes[0].module==='core@2.state'){
          const origins=readBeliefOrigins(db,token)
          if(origins.length)approvedOrigins(db,proposal,reviews,origins,true)
        }
        const changes = compareBatch(db,approvedChanges(db,proposal,reviews,catalog),catalog)
        if(requireUniqueRelations)checkAgentBonds(db,changes)
        const insert = db.prepare('INSERT INTO lg_outline_revisions(id,module,revision,section,token,item) VALUES(?,?,?,?,?,?)')
        const advance = db.prepare(`INSERT INTO lg_outline_heads(id,module,revision) VALUES(?,?,?)
          ON CONFLICT(id,module) DO UPDATE SET revision=excluded.revision`)
        for (const item of changes) {
          const number = item.expected_revision+1
          insert.run(item.id,item.module,number,item.section,token,JSON.stringify(item))
          advance.run(item.id,item.module,number)
        }
        db.prepare("UPDATE lg_outline_changes SET status='committed' WHERE token=?").run(token)
        return {token,status:'committed',...reviewSummary(reviews)}
      })
    },
    main(path,options={}) {
      if (!options || typeof options!=='object' || Array.isArray(options) ||
          Object.keys(options).some(key=>!['section','id','limit','offset','other_modules','relations_only','directory_only'].includes(key))) {
        throw Error('Main 仅支持作者当前视图，请使用有效的查询条件')
      }
      const {section,id} = options, {limit,offset} = page(options)
      if (section!==undefined && !sections.includes(section)) throw Error('未知板块')
      if (id!==undefined && (typeof id!=='string' || !id.length || id.length>120)) throw Error('档案 ID 无效')
      if (options.other_modules!==undefined && (![true,'extensions'].includes(options.other_modules) || section!=='people' || !id)) throw Error('其他模块需指定人物档案')
      if (options.relations_only!==undefined && (options.relations_only!==true || section!=='people' || id || options.other_modules))
        throw Error('关系索引仅支持本书人物栏目')
      if (options.directory_only!==undefined && (options.directory_only!==true || section!=='people' || id || options.other_modules || options.relations_only))
        throw Error('档案目录仅支持本书人物栏目')
      return books.readState(path,db=>{
        const result = {api_version:readVersion,book_id:bookId(db),offset,limit,total:0,items:[]}
        if (!initialized(db)) return result
        if(options.directory_only){
          // Registration does not require a prior extraction. Do not hydrate
          // entries, evidence or linked dossiers just to list distinct people.
          const from=heads+"WHERE r.section='people' "
          const visible="coalesce(json_array_length(r.item,'$.entries'),1)>0"
          // Every commit advances its head, including an empty registration.
          // Keep these heads in the version even though they have no card.
          const counts=db.prepare('SELECT count(DISTINCT h.id) FILTER (WHERE '+visible+
            ') AS total,coalesce(sum(h.revision),0) AS directory_revision'+from).get()
          Object.assign(result,counts)
          // compareBatch requires the same title on every module of a dossier.
          result.items=db.prepare("SELECT h.id,min(json_extract(r.item,'$.title')) AS title,json_group_array(h.module) AS modules"+
            from+'AND '+visible+' GROUP BY h.id ORDER BY h.id LIMIT ? OFFSET ?').all(limit,offset)
            .map(({id,title,modules})=>({id,title,modules:JSON.parse(modules).sort()}))
          return result
        }
        const filters = [], args = []
        if (section!==undefined) { filters.push('r.section=?'); args.push(section) }
        if (id!==undefined) { filters.push('h.id=?'); args.push(id) }
        if (options.relations_only) {
          // A v2 registration supersedes the legacy dossier even if its source
          // later becomes stale. Do not resurrect the older bond in that case.
          filters.push(`(h.module='core@2.relation' OR (h.module='core@1.relationships' AND NOT EXISTS (
            SELECT 1 FROM lg_outline_heads newer WHERE newer.id=h.id AND newer.module='core@2.relation')))`)
        }
        if (options.other_modules) {
          const modules=characterGroups.map(g=>g.module)
          filters.push('h.module NOT IN ('+modules.map(()=>'?').join(',')+')')
          if(options.other_modules==='extensions') filters.push("h.module NOT LIKE 'core@2.%'")
          args.push(...modules)
        }
        const from = heads + (filters.length ? ' WHERE '+filters.join(' AND ') : '')
        result.total = db.prepare('SELECT count(*) AS n'+from).get(...args).n
        const rows = db.prepare('SELECT r.item,h.revision'+from+' ORDER BY h.id,h.module LIMIT ? OFFSET ?').all(...args,limit,offset)
        result.items = presentRows(db,rows,undefined,options.other_modules==='extensions'?id:undefined,options.relations_only)
        return result
      })
    },
    // Concurrent reads need a version guard, without loading future dossier text.
    headRevision(path,{id,module}) {
      return books.readState(path,db=>initialized(db)
        ? db.prepare('SELECT revision FROM lg_outline_heads WHERE id=? AND module=?').get(id,module)?.revision??0
        : 0)
    },
    history(path,{id,module,...options}) {
      const {offset,limit} = page(options)
      return books.readState(path,db=>{
        if (!initialized(db)) return []
        return db.prepare(`SELECT r.revision,r.item,c.token,c.actor,c.reviewer,c.reason,json_extract(c.payload,'$.beat') AS beat
          FROM lg_outline_revisions r JOIN lg_outline_changes c USING(token) WHERE id=? AND module=?
          ORDER BY revision DESC LIMIT ? OFFSET ?`).all(id,module,limit,offset).map(row=>{
            const reviews=readReviews(db,row.token)
            const accepted=reviews.filter(r=>r.id===id&&r.module===module&&r.decision==='approved')
            const beat=reviewSummary(reviews).partial?'分项审查通过 '+accepted.length+' 项':row.beat
            const item=JSON.parse(row.item)
            return {...row,beat,item,...(item.fact?assessment(item):summaryAssessment(db,item.section,row.token)),...accepted.length&&{reviews:accepted}}
          })
      })
    }
  }
}


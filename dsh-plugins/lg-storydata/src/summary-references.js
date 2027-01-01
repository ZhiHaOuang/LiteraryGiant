import {domainFor} from './narrative-items.js'
import {changedDependency,citedCharacters,extractedHeads,hasExtraction,validReference} from './extraction-index.js'
import {chapterOrder,comparePosition as compare,reviewAt,sourcePositions} from './service.js'
import {bookId,heads,initialized,sourceCheck} from './storage.js'
import {fingerprint} from './contracts.js'
import {beliefsByPassage,beliefsThrough} from './passage-beliefs.js'
import {skillsByPassage,skillsThrough,supportedSkillPositions} from './passage-skills.js'

const idPattern=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u

// The extraction and reviewed summary have independent histories. This
// optional author lookup never adds a link to Main, a tool or a plan.
function sectionOf(record){
  if(record.type==='entity')return record.payload.entity_kind==='character'?'people':'world'
  if(['world_rule','scene'].includes(record.type))return 'world'
  if(['event','thread'].includes(record.type))return 'plot'
}

function candidates(record,existing){
  const ids=new Map()
  function add(id,via){
    if(id&&id!==record.id&&!existing.includes(id)&&!ids.has(id))ids.set(id,via)
  }
  const p=record.payload
  for(const id of p.actors??p.participants??[])add(id,'actor')
  add(p.location,'location')
  for(const {target} of record.links)add(target,'reference')
  for(const id of record.scope.targets)add(id,'scope')
  return ids
}

// Keep the source checks for the summary and its extracted dependencies
// strict. The reviewed dossier behind a valid ID can hold independent items.
function personGroup(db,record,revision,check,order){
  const kind=record.module==='core@2.state'?'knowledge':'skill'
  const citations=[],changed=[],skills=[]
  let available=false,affected=0
  for(const entry of record.entries){
    if(entry.suspended||!entry.sources?.length)continue
    const evidence=entry.sources.map(n=>record.evidence[n-1])
    if(evidence.some(e=>!e))continue
    const invalid=evidence.filter(e=>!check(e))
    if(!invalid.length){
      available=true
      if(entry.facet===kind)citations.push(sourcePositions(order,evidence))
    }else if(entry.facet===kind){
      affected++
      changed.push(...invalid)
      if(kind==='skill')skills.push(entry)
    }
  }
  if(skills.length)citations.push(...supportedSkillPositions(db,record,revision,skills,check))
  if(available||citations.length)return {kind,revision,citations,affected,changed}
}

// Compare text locations only, never story time.
function laterCitations(order,summary,records){
  const anchors=sourcePositions(order,summary.evidence)
  const end=anchors?.at(-1)
  if(!end||!anchors.every(p=>compare(p,end)<=0))return
  const result={end}
  for(const {kind,citations} of records){
    const later=[]
    let both=0
    for(const points of citations){
      if(!points||points.some(p=>!Number.isFinite(compare(p,end))))continue
      const after=points.filter(p=>compare(p,end)>0)
      if(!after.length)continue
      if(after.length<points.length)both++
      later.push(after)
    }
    if(!later.length)continue
    const points=later.flat().sort(compare)
    const first=points[0]
    if(points.every(p=>compare(p,first)>=0))result[kind]={count:later.length,both,first}
  }
  if(result.knowledge||result.skill)return result
}

const currentMain='SELECT r.section,r.item,h.revision'+heads+
  "JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer "
const extracted='SELECT r.id,v.digest,v.payload_json,v.dependencies_json'+extractedHeads+
  "WHERE v.record_id=r.id AND v.approval IN ('candidate','confirmed') AND (r.confirmed_head IS NULL OR r.confirmed_head=r.head) "

function linkedRecords(options){
  const {section,id,revision,module='core@1.summary'}=options??{}
  if(typeof id!=='string'||!idPattern.test(id)||!['plot','world'].includes(section)||
    !Number.isSafeInteger(revision)||revision<1||Object.keys(options).some(k=>!['id','section','revision','module'].includes(k))||
    Object.hasOwn(options,'module')&&!domainFor(section,module))
    throw Error('对照档案参数无效')
  return db=>{
    const result={version:'lg.storydata.references.v1',items:[]}
    const head=initialized(db)&&db.prepare(currentMain+'WHERE h.id=? AND h.module=?').get(id,module)
    const item=head&&JSON.parse(head.item)
    const check=sourceCheck(db,{manuscript:true})
    const valid=record=>record.evidence.length&&record.evidence.every(check)
    if(!head||head.section!==section||head.revision!==revision||!valid(item))
      throw Error('摘要或来源已变化，请刷新后重新核对')
    if(!hasExtraction(db))return result
    const row=db.prepare(extracted+'AND r.id=?').get(id)
    if(!row)return result
    const source=JSON.parse(row.payload_json)
    if(source.id!==id||sectionOf(source)!==section||!valid(source)||
      !source.evidence.some(a=>item.evidence.some(b=>a.document_id===b.document_id&&
        a.version_id===b.version_id&&a.paragraph===b.paragraph)))return result

    // Use declared IDs only, never equal names or proximity. A dependency
    // changed since extraction must not acquire the replacement's name.
    const ids=candidates(source,item.links)
    if(!ids.size)return result
    const dependencies=JSON.parse(row.dependencies_json)
    const wanted=JSON.stringify([...ids.keys()])
    const matches=new Map()
    for(const target of db.prepare(extracted+'AND r.id IN (SELECT value FROM json_each(?))').iterate(wanted)){
      if(dependencies[target.id]!==target.digest)continue
      const record=JSON.parse(target.payload_json)
      if(record.id===target.id&&valid(record))matches.set(target.id,{section:sectionOf(record),title:record.title})
    }
    const visible=new Map(),people=new Map()
    let order
    for(const target of db.prepare(currentMain+'WHERE h.id IN (SELECT value FROM json_each(?)) ORDER BY h.id,h.module').iterate(wanted)){
      const record=JSON.parse(target.item),match=matches.get(record.id)
      if(target.section!==match?.section||record.suspended||
         record.entries&&!record.entries.some(e=>!e.suspended))continue
      let title=record.title
      if(target.section==='people'&&['core@2.state','core@2.ability'].includes(record.module)&&record.entries){
        const group=personGroup(db,record,target.revision,check,order??=chapterOrder(db))
        if(!group)continue
        if(!valid(record))title=visible.get(record.id)?.title??match.title
        if(!people.has(record.id))people.set(record.id,[])
        people.get(record.id).push(group)
      }else if(!valid(record))continue
      visible.set(record.id,{id:record.id,section:target.section,title,via:ids.get(record.id)})
    }
    for(const [id,groups] of people){
      const target=visible.get(id),affected=groups.filter(g=>g.affected)
      if(affected.length)target.sourceReview={
        ...Object.fromEntries(affected.map(g=>[g.kind,g.affected])),
        ...reviewAt(order,affected.flatMap(g=>g.changed),check)
      }
      const info=laterCitations(order,item,groups)
      if(!info)continue
      const state=info.knowledge&&groups.find(g=>g.kind==='knowledge').revision
      const ability=info.skill&&groups.find(g=>g.kind==='skill').revision
      target.laterCitations=info
      // A manuscript edit can invalidate one field without changing a Main
      // revision or the cutoff. Bind the detail read to the remaining proof.
      const proof=groups.map(g=>[g.kind,g.revision,g.citations,g.affected])
      target.passage={...state&&{state},...ability&&{ability},
        edition:fingerprint([bookId(db),item.id,...item.fact?[module]:[],revision,id,info.end,proof])}
    }
    result.items=[...ids.keys()].filter(id=>visible.has(id)).map(id=>visible.get(id))
    return result
  }
}

export function summaryReferences(books,path,options){
  return books.readState(path,linkedRecords(options))
}

// Resolve the relationship again on the same read snapshot. A request
// cannot choose an arbitrary person, revision or end paragraph.
export function passageRecords(books,path,options,reviewKeys){
  const {person,edition,...summary}=options??{}
  if(typeof person!=='string'||!idPattern.test(person)||typeof edition!=='string'||!edition)
    throw Error('对照人物参数无效')
  const read=linkedRecords(summary)
  return books.readState(path,db=>{
    const link=read(db).items.find(row=>row.id===person&&row.section==='people')
    if(!link?.passage||link.passage.edition!==edition)throw Error('关联档案已变化，请刷新后重试')
    const {state,ability}=link.passage,{end}=link.laterCitations
    const lookup=reviewKeys&&((scope)=>reviewKeys({path,...scope}))
    return {version:'lg.storydata.passage.v1',end,
      beliefs:state?beliefsThrough(db,person,state,end,lookup):[],
      skills:ability?skillsThrough(db,person,ability,end):[]}
  })
}

// Anchor at the displayed extraction. Reading its text does not require
// trusting a linked person's new name. Joining Main does require every link.
function readExtraction(db,{id,revision},compareMain){
  const changed=()=>{throw Error('Sources changed. Refresh the record and check again.')}
  if(!hasExtraction(db))changed()
  const row=db.prepare(extracted+"AND r.branch='main' AND r.id=? AND r.head=?"+
    (compareMain?' AND NOT '+changedDependency:'')).get(id,revision)
  if(!row)changed()
  const source=JSON.parse(row.payload_json),check=sourceCheck(db,{manuscript:true})
  const valid=record=>record.evidence?.length&&record.evidence.every(q=>q&&typeof q.quote==='string'&&q.quote.trim()&&check(q))
  if(source.id!==id||fingerprint(source)!==row.digest||!valid(source))changed()
  const order=chapterOrder(db),points=sourcePositions(order,source.evidence),end=points?.at(-1)
  if(!end||!points.every(p=>compare(p,end)<=0))changed()
  return {source,points,order,end,valid,dependencies:row.dependencies_json}
}

// Only the author can request this page. The client selects an extraction,
// never an arbitrary document or passage. Verify every page before slicing.
export function extractionQuotes(books,path,options){
  const {offset=0,chapter,...ref}=options??{}
  const limit=4
  if(chapter!==undefined&&(!chapter||typeof chapter!=='object'||Array.isArray(chapter)||
     Object.keys(chapter).length!==2||![chapter.id,chapter.number].every(n=>Number.isSafeInteger(n)&&n>0)))
    throw Error('Invalid source chapter.')
  if(!validReference(ref)||!Number.isSafeInteger(offset)||offset<0||offset%limit)
    throw Error('Invalid extraction reference.')
  return books.readState(path,db=>{
    const {source,order}=readExtraction(db,ref,false)
    // Validate all the evidence first. A partial page must not revive a
    // stale extraction or point to a different chapter after reordering.
    const target=chapter&&order.get(chapter.id)
    if(chapter&&(!target||target.scene||target.chapter!==chapter.number))
      throw Error('Refresh the record to check its chapter.')
    const rows=source.evidence.filter(e=>!chapter||order.get(e.document_id).chapter===chapter.number)
      .map(e=>({...sourcePositions(order,[e])[0],quote:e.quote})).sort(compare)
    if(offset>=rows.length)throw Error('Refresh the record to check its citations.')
    return {version:'lg.storydata.extraction-quotes.v1',items:rows.slice(offset,offset+limit),offset,limit,total:rows.length,
      ...chapter&&{chapter:chapter.number,sourceTotal:source.evidence.length}}
  })
}

// Resolve the actor list once from the displayed extraction, never from
// names, pasted text or a caller-supplied list of people.
function passageReader(db,reading,lookup){
  const {source,valid,dependencies}=reading
  const ids=citedCharacters(source)
  if(!ids.length)throw Error('Invalid extraction reference.')
  const links=JSON.parse(dependencies)
  const editions=db.prepare(currentMain+"WHERE h.id=? AND r.section='people' AND h.module IN ('core@2.state','core@2.ability')")
  const person=db.prepare(extracted+'AND r.id=?')
  const actors=[]
  for(const [slot,id] of ids.entries()){
    const row=person.get(id)
    if(!row||id!==source.id&&links[id]!==row.digest)continue
    const actor=JSON.parse(row.payload_json)
    if(actor.id!==id||fingerprint(actor)!==row.digest||actor.type!=='entity'||sectionOf(actor)!=='people'||!valid(actor))continue
    const revisions={}
    for(const {item,revision} of editions.iterate(id)){
      const record=JSON.parse(item)
      if(record.id!==id||record.expected_revision!==revision-1||record.section!=='people'||record.suspended)continue
      if(record.module==='core@2.state')revisions.state=revision
      if(record.module==='core@2.ability')revisions.ability=revision
    }
    if(revisions.state||revisions.ability)actors.push({id,slot,title:actor.title,...revisions})
  }
  return (points,end,byPosition=false)=>{
    const same=locations=>locations.some(q=>points.some(p=>compare(p,q)===0))
    const groups=[]
    for(const actor of actors){
      const {id,slot,title,state,ability}=actor
      // At an earlier passage the current title can give away an identity.
      // The card already has its own scoped directory and participant order.
      const group=byPosition?{slot,beliefs:[],skills:[]}:{title,beliefs:[],skills:[]}
      if(state){
        actor.history??=beliefsByPassage(db,id,state,byPosition?reading.points:[end],lookup)
        group.beliefs=actor.history.get(end).filter(b=>same(b.sourcePositions))
      }
      if(ability)actor.skills??=skillsByPassage(db,id,ability,byPosition?reading.points:[end],{splitUses:true})
      for(const skill of actor.skills?.get(end)??[]){
        // Where a group lacks per-use proof, do not attach its entire
        // list to a single shared sentence.
        const fields=skill.fields.filter(f=>f.member==='uses'&&f.value.length>1?
          f.sourcePositions.every(q=>same([q])):same(f.sourcePositions))
        if(fields.length||same(skill.sourcePositions))group.skills.push({...skill,fields})
      }
      if(group.beliefs.length||group.skills.length)groups.push(group)
    }
    return groups
  }
}

function compareExtraction(books,path,options,reviewKeys,render){
  if(!validReference(options))throw Error('Invalid extraction reference.')
  return books.readState(path,db=>{
    if(!initialized(db))throw Error('Refresh the record to compare sources.')
    const reading=readExtraction(db,options,true)
    const reviews=new Map()
    const lookup=reviewKeys&&(scope=>{
      const key=JSON.stringify(scope)
      if(!reviews.has(key))reviews.set(key,reviewKeys({path,...scope}))
      return reviews.get(key)
    })
    return render(reading,passageReader(db,reading,lookup))
  })
}

// Whole-extraction comparison intentionally uses the final paragraph.
export function extractionPassages(books,path,options,reviewKeys){
  return compareExtraction(books,path,options,reviewKeys,({points,end},read)=>{
    const groups=read(points,end)
    const citations=groups.flatMap(g=>[...g.beliefs,...g.skills,...g.skills.flatMap(s=>s.fields)]).flatMap(x=>x.sourcePositions)
    const shared=points.filter(p=>citations.some(q=>compare(p,q)===0))
    return {version:'lg.storydata.extraction-passages.v1',end,groups,shared,paragraphs:points.length}
  })
}

// Read the history *at* each quoted paragraph. A later change can replace
// a skill or belief, so slicing a single final projection would lose the old one.
// Slots and citation offsets refer only to the validated extraction revision.
export function extractionComparisons(books,path,options,reviewKeys){
  // The only alternate scope is the record's own holder. The caller
  // cannot choose an actor, a chapter or a subset of the citations.
  const {scope,...ref}=options??{}
  const holder=scope==='holder'
  if(Array.isArray(options)||scope!==undefined&&!holder)throw Error('Invalid extraction reference.')
  return compareExtraction(books,path,ref,reviewKeys,({source,points,order},read)=>{
    const participants=['event','scene'].includes(source.type)
    if(holder?participants||citedCharacters(source).length!==1:!participants)
      throw Error('Select a compatible extraction.')
    const citations=source.evidence.map(q=>sourcePositions(order,[q])[0])
    const matches=[]
    for(const position of points){
      const groups=read([position],position,true)
      if(!groups.length)continue
      const offsets=citations.flatMap((p,i)=>compare(position,p)===0?[i]:[])
      matches.push({position,offsets,groups})
    }
    return {version:'lg.storydata.extraction-comparisons.v1',...holder&&{scope:'holder'},paragraphs:points.length,count:citations.length,matches}
  })
}

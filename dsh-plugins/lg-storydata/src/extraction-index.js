import {term as displayTerm} from './record-examples.js'
import {chapterOrder,reviewAt} from './service.js'
import {heads,initialized,reviewedPersonHistory,sceneParentCheck,sourceCheck} from './storage.js'
import {digest} from './contracts.js'
import {characterLabeler,storyTypeSections} from '../../lg-books/src/story-data/labels.js'
import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import contract from '../../lg-books/src/story-data/contract.json' with {type:'json'}

export const hasExtraction=db=>Boolean(db.prepare(
  "SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_story_data_records'").get())
export const extractedHeads=' FROM lg_story_data_records r JOIN lg_story_data_revisions v ON v.id=r.head '

// Evidence may live in a scene. Count a head once per chapter, even if it cites
// several paragraphs or both the chapter and a scene. A link is not an approval.
const sources=`WITH RECURSIVE chapter_docs(id,chapter) AS (
  SELECT d.id,d.id FROM documents d LEFT JOIN document_versions dv ON dv.id=d.active_version_id AND dv.document_id=d.id
  WHERE d.kind='chapter' AND d.state NOT IN ('archived','candidate','rejected')
    AND (d.active_version_id IS NULL OR dv.state NOT IN ('archived','candidate','rejected'))
  UNION
  SELECT d.id,p.chapter FROM documents d JOIN chapter_docs p ON p.id=d.parent_id
    LEFT JOIN document_versions dv ON dv.id=d.active_version_id AND dv.document_id=d.id
    WHERE d.kind!='chapter' AND d.state NOT IN ('archived','candidate','rejected')
      AND (d.active_version_id IS NULL OR dv.state NOT IN ('archived','candidate','rejected'))
) `
export {sources as chapterDocuments}
const evidence=`json_each(v.payload_json,'$.evidence') e
  JOIN chapter_docs cd ON cd.id=json_extract(e.value,'$.document_id') `

// Use only the static type dictionary in the SQL expression. Entity kind
// comes from the same revision as the evidence and approval on the list.
// Look up that JSON only for entities. Referencing v.payload_json directly
// in GROUP BY makes SQLite carry large payloads for every other type too.
const recordSection=`CASE r.type
  WHEN 'entity' THEN CASE (SELECT json_extract(k.payload_json,'$.payload.entity_kind')
    FROM lg_story_data_revisions k WHERE k.id=r.head)
    WHEN 'character' THEN 'people' ELSE 'world' END
  ${Object.entries(storyTypeSections).map(([type,section])=>"WHEN '"+type+"' THEN '"+section+"'").join(' ')} END`

export function sectionRecordCounts(db){
  if(!hasExtraction(db))return []
  return db.prepare('SELECT '+recordSection+' AS section,count(*) AS count'+extractedHeads+'GROUP BY section').all()
}

// The total and the optional section breakdown share one traversal. Counts
// describe references, including old or unconfirmed sources.
export function collectChapterLinks(rows,bySection,key){
  const totals=new Map()
  for(const {chapter,section,n} of rows){
    totals.set(chapter,(totals.get(chapter)??0)+n)
    if(!bySection||!destinations.includes(section))continue
    if(!bySection.has(chapter))bySection.set(chapter,{})
    const chapterCounts=bySection.get(chapter)
    // Omitted counts are zero. Most chapters only have extraction links.
    const counts=chapterCounts[section]??={}
    counts[key]=n
  }
  return totals
}

export function chapterRecordCounts(db,bySection){
  if(!hasExtraction(db))return new Map()
  const rows=db.prepare(sources+'SELECT cd.chapter,count(DISTINCT r.id) AS n'+
    (bySection?', '+recordSection+' AS section':'')+extractedHeads+
    'JOIN '+evidence+'GROUP BY cd.chapter'+(bySection?',section':'')).all()
  return collectChapterLinks(rows,bySection,'records')
}

// A reference was reviewed against a particular payload. A later rename must
// not silently relabel that reference, even when the new name is also confirmed.
function linkedTitle(id,target,expected,approval){
  if(!target)return [id,'unavailable']
  if(target.approval==='withdrawn')return [id,'withdrawn']
  if(expected&&target.confirmedDigest===expected)return [target.confirmedTitle,'confirmed']
  if(target.approval==='rejected')return [id,'rejected']
  if(target.approval==='candidate'&&target.digest===expected)
    return [approval==='candidate'?target.candidateTitle:id,'candidate']
  return [id,'changed']
}

// Project only declared payload fields for this page. Resolve references together,
// leaving plain text untouched even when it happens to match an ID.
function fieldsForPage(db,rows,ref){
  const links=new Set()
  const projected=rows.map(({body,chapters,versionChanged,sourceUnavailable,retainsConfirmation,dependencies,linkChanged,otherLinkChanged,citationCount,...row})=>{
    const data=JSON.parse(body),attributes=[]
    for(const [id,spec] of Object.entries(contract.$defs[row.type]?.properties??{})){
      const value=data[id]
      if(value==null||value===''||Array.isArray(value)&&!value.length)continue
      const item=spec.items??spec
      // knowledge.topic uses the ID syntax to group observations. It is
      // not a record reference, even if a character ID has the same text.
      const linked=!(row.type==='knowledge'&&id==='topic')&&Boolean(item.$ref||item.anyOf?.some(branch=>branch.$ref))
      const values=Array.isArray(value)?value:[value]
      if(linked)for(const key of values)links.add(key)
      attributes.push({id,values,linked,choice:Boolean(item.enum)})
    }
    return {...row,...citationCount&&!versionChanged&&!sourceUnavailable&&!retainsConfirmation&&
      ['candidate','confirmed'].includes(row.approval)&&{citationCount},...linkChanged!=null&&{linkChanged:Boolean(linkChanged)},
      ...ref&&{referenceFields:attributes.filter(f=>f.linked&&f.values.includes(ref.id)).map(f=>f.id)},
      chapters:JSON.parse(chapters??'[]'),versionChanged:Boolean(versionChanged),...sourceUnavailable&&{sourceUnavailable:true},retainsConfirmation:Boolean(retainsConfirmation),attributes}
  })
  if(links.size){
    const targets=new Map(db.prepare(`SELECT r.id,v.approval,v.digest,c.digest AS confirmedDigest,
      json_extract(c.payload_json,'$.title') AS confirmedTitle,
      CASE WHEN v.approval='candidate' THEN json_extract(v.payload_json,'$.title') END AS candidateTitle`+extractedHeads+
      `LEFT JOIN lg_story_data_revisions c ON c.id=r.confirmed_head AND c.record_id=r.id AND c.approval='confirmed'
       WHERE v.record_id=r.id AND r.id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...links])).map(r=>[r.id,r]))
    for(const [index,row] of projected.entries()){
      const dependencies=JSON.parse(rows[index].dependencies)
      for(const field of row.attributes)if(field.linked){
        const refs=field.values.map(id=>linkedTitle(id,targets.get(id),dependencies[id],row.approval))
        field.values=refs.map(([value])=>value)
        field.linkStates=refs.map(([,state])=>state)
      }
    }
  }
  return projected
}

const unavailable=`EXISTS (SELECT 1 FROM json_each(v.payload_json,'$.evidence') e
  LEFT JOIN documents d ON d.id=json_extract(e.value,'$.document_id')
  LEFT JOIN chapter_docs cd ON cd.id=d.id
  WHERE d.id IS NULL OR d.active_version_id IS NULL OR (d.kind IN ('chapter','scene') AND cd.id IS NULL))`
const changed=`EXISTS (SELECT 1 FROM json_each(v.payload_json,'$.evidence') e
  LEFT JOIN documents d ON d.id=json_extract(e.value,'$.document_id')
  WHERE d.active_version_id IS NOT json_extract(e.value,'$.version_id'))`

// Current links follow the same rule as lg-books' dependencyCurrent: the
// captured content can still be the approved version behind a pending edit.
// Inspect every recorded dependency, including scope and chronology links.
const linkEdges=`json_each(v.dependencies_json) dep
  LEFT JOIN lg_story_data_records target ON target.id=dep.key
  LEFT JOIN lg_story_data_revisions latest ON latest.id=target.head AND latest.record_id=target.id
  LEFT JOIN lg_story_data_revisions approved ON approved.id=target.confirmed_head
    AND approved.record_id=target.id AND approved.approval='confirmed'`
const replaced=`(latest.digest IS NOT dep.value OR latest.approval NOT IN ('candidate','confirmed'))
  AND approved.digest IS NOT dep.value`

export const changedDependency=`EXISTS (SELECT 1 FROM ${linkEdges} WHERE ${replaced})`

// At most the most recent book per host. Keep only the IDs whose titles
// or aliases could affect a Main homonym. Recheck the actual sources, even
// on a hit: a change to a chapter need not change any registration.
const lastNames=new WeakMap()
const activeNames="r.branch='main' AND r.type='entity' AND v.record_id=r.id AND v.approval IN ('candidate','confirmed') "+
  "AND json_extract(v.payload_json,'$.payload.entity_kind')='character' AND (r.confirmed_head IS NULL OR r.confirmed_head=r.head)"
const peopleTitles="SELECT h.id,min(json_extract(r.item,'$.title')) AS title"+heads+
  "WHERE r.section='people' AND coalesce(json_array_length(r.item,'$.entries'),1)>0 "
function possibleNames(books,path,db,main,extracted){
  const headsStamp=main?db.prepare("SELECT json_group_array(json_array(h.id,r.token)) AS stamp"+heads+
    "WHERE r.section='people'").get().stamp:''
  const records=extracted?db.prepare("SELECT json_group_array(json_array(id,head,confirmed_head)) AS stamp "+
    "FROM lg_story_data_records WHERE type='entity' AND branch='main'").get().stamp:''
  const stamp=digest(headsStamp+'|'+records)
  const last=lastNames.get(books)
  if(last?.path===path&&last.stamp===stamp)return last.ids
  const owners=new Map(),collisions=new Set(),terms=new Map()
  const key=name=>name.normalize('NFKC').trim()
  function add(id,name,aliases=[]){
    const title=key(name),owner=owners.get(title)
    if(owner&&owner!==id){collisions.add(id);collisions.add(owner)}
    owners.set(title,id)
    terms.set(id,[...terms.get(id)??[],title,...aliases.map(key)])
  }
  if(main)for(const row of db.prepare(peopleTitles+'GROUP BY h.id').iterate())add(row.id,row.title)
  if(extracted){
    const query=db.prepare("SELECT r.id,json_extract(v.payload_json,'$.payload.name') AS name,"+
      "json_extract(v.payload_json,'$.payload.aliases') AS aliases"+extractedHeads+'WHERE '+activeNames)
    for(const row of query.iterate())add(row.id,row.name,JSON.parse(row.aliases??'[]'))
  }
  // A third person may own the proposed distinguishing alias.
  const related=new Set([...collisions].flatMap(id=>terms.get(id)))
  const ids=[...terms].filter(([,names])=>names.some(n=>related.has(n))).map(([id])=>id)
  lastNames.set(books,{path,stamp,ids})
  return ids
}

// Only author-side display and search use these hints. They cannot change
// the identifier, title, aliases or evidence of the underlying records.
export function bookNameLabels(books,path,db,view,check=sourceCheck(db,{manuscript:true})){
  const main=initialized(db),extracted=hasExtraction(db)
  const ids=possibleNames(books,path,db,main,extracted)
  const labels=new Map()
  if(!ids.length)return labels
  const selected=JSON.stringify(ids)
  const people=new Map(),titles=new Map()
  if(main)for(const {id,title} of db.prepare(peopleTitles+'AND h.id IN (SELECT value FROM json_each(?)) GROUP BY h.id').iterate(selected)){
    people.set(id,{kind:'character',id,name:title})
    if(view==='main')titles.set(id,title)
  }
  if(extracted){
    const rows=db.prepare('SELECT r.id,v.payload_json'+extractedHeads+'WHERE r.id IN (SELECT value FROM json_each(?)) '+
      'AND '+activeNames+' AND NOT '+changedDependency)
    for(const {id,payload_json} of rows.iterate(selected)){
      const {title,payload,evidence}=JSON.parse(payload_json)
      if(!evidence.length||!evidence.every(check))continue
      if(people.has(id)&&people.get(id).name!==payload.name)continue
      people.set(id,{kind:'character',id,name:payload.name,aliases:payload.aliases})
      if(view==='extracted'&&title===payload.name)titles.set(id,title)
    }
  }
  const identify=characterLabeler(people.values())
  for(const [id,title] of titles){
    const display=identify(id,title)
    if(display!==title)labels.set(id,display)
  }
  return labels
}

// The author search box can match several terms within one row. Older
// API callers still use one literal substring, including any spaces.
export function recordTerms(query,allTerms){
  if(typeof allTerms!=='boolean')throw Error('无效的关键词查找模式')
  const text=query.trim()
  if(!text)return []
  if(!allTerms)return [text]
  const exact=/^"([^"]+)"$/u.exec(text)
  if(exact&&exact[1].trim())return [exact[1]]
  return [...new Set(text.split(/\s+/u))]
}

export function matchingLabels(labels,query){
  const fold=text=>text.normalize('NFKC').toLowerCase()
  const needle=fold(query.trim())
  return [...labels].filter(([,name])=>fold(name).includes(needle)).map(([id])=>id)
}

function checkReference(db,{id,revision}){
  if(!db.prepare('SELECT 1 FROM lg_story_data_records WHERE id=? AND head=?').get(id,revision))
    throw Error('The selected record changed. Go back and reopen its references.')
  // Aggregate once across the book, independent of the list filters below.
  return {...db.prepare(sources+`SELECT count(*) AS total,
    count(*) FILTER (WHERE edited) AS sourceChanges,count(*) FILTER (WHERE revised) AS linkChanges,
    count(*) FILTER (WHERE edited AND revised) AS both FROM (
      SELECT (${changed} OR ${unavailable}) AS edited,(${replaced}) AS revised
      ${extractedHeads} JOIN ${linkEdges} WHERE dep.key=?
    )`).get(id)}
}

function countReferences(db,items){
  if(!items.length)return
  const counts=new Map(db.prepare('SELECT dep.key AS target,count(*) AS n'+extractedHeads+
    'JOIN json_each(v.dependencies_json) dep WHERE dep.key IN (SELECT value FROM json_each(?)) GROUP BY dep.key')
    .all(JSON.stringify(items.map(item=>item.id))).map(row=>[row.target,row.n]))
  for(const item of items)item.referenceCount=counts.get(item.id)??0
}

export function validReference(ref){
  return ref&&typeof ref==='object'&&!Array.isArray(ref)&&Object.keys(ref).length===2&&
    typeof ref.id==='string'&&/^[A-Za-z][A-Za-z0-9:_-]{0,119}$/u.test(ref.id)&&
    typeof ref.revision==='string'&&/^[A-Za-z0-9:_-]{1,160}$/u.test(ref.revision)
}

// Only explicit roles identify a character here. In particular, a reader
// revelation, a relation's object, or a name in free text is not a holder.
export function citedCharacters({type,id,payload}){
  const ids=type==='entity'&&payload.entity_kind==='character'?[id]:
    type==='event'?payload.actors:type==='scene'?payload.participants:
    type==='knowledge'?[payload.holder]:['state','portrait','role_assignment','relation'].includes(type)?[payload.subject]:[]
  return Array.isArray(ids)&&ids.length<=20?[...new Set(ids.filter(x=>typeof x==='string'&&x))]:[]
}

// Optional author filter. Look up coordinates only, including former proof
// of the same registered item. Opening a comparison still rechecks the
// quotes, field-level attribution, conflicts and reading cutoff.
function sharedRecords(db,chapter){
  if(!initialized(db))return []
  const docs=new Map(db.prepare(`SELECT d.id,d.kind,d.parent_id,d.active_version_id AS version
    FROM documents d JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
    WHERE d.kind IN ('chapter','scene') AND d.state IN ('draft','accepted','final')
      AND v.state IN ('draft','accepted','final')`).all().map(d=>[d.id,d]))
  const usesScenes=sceneParentCheck(db)
  function live(id,version){
    const doc=docs.get(id)
    if(!doc||doc.version!==version)return
    if(doc.kind==='chapter')return id
    if(usesScenes(doc.parent_id))return doc.parent_id
  }
  const points=`(SELECT json_group_array(json_array(json_extract(e.value,'$.document_id'),
    json_extract(e.value,'$.version_id'),json_extract(e.value,'$.paragraph')))
    FROM json_each(v.payload_json,'$.evidence') e)`
  const current=refs=>refs.length&&refs.every(([id,version])=>live(id,version))
  const actors=new Map()
  for(const row of db.prepare(`SELECT h.id,h.module,h.revision,v.digest,${points} AS refs FROM lg_outline_heads h
    JOIN lg_story_data_records r ON r.id=h.id AND r.type='entity' AND r.branch='main'
    JOIN lg_story_data_revisions v ON r.head=v.id AND r.id=v.record_id
    WHERE h.module IN ('core@2.state','core@2.ability') AND v.approval IN ('candidate','confirmed')
    AND (r.confirmed_head IS NULL OR r.confirmed_head=r.head) AND json_extract(v.payload_json,'$.payload.entity_kind')='character'`).iterate()){
    if(!current(JSON.parse(row.refs)))continue
    const refs=actors.get(row.id)?.refs??new Set()
    let keys
    for(const item of reviewedPersonHistory(db,row.id,row.module,row.revision)){
      if(item.suspended)break
      const next=new Map()
      for(const e of item.entries){
        if(e.suspended||!['knowledge','skill'].includes(e.facet))continue
        const v=e.structured
        const topic=e.facet==='knowledge'?JSON.stringify([v.target,v.topic,e.target_id]):v.name
        if(!topic||keys&&keys.get(e.key)!==topic)continue
        const evidence=e.sources.map(n=>item.evidence[n-1])
        if(e.facet==='knowledge'&&evidence.some(q=>!q||!live(q.document_id,q.version_id)))continue
        next.set(e.key,topic)
        for(const q of evidence){
          const at=q&&live(q.document_id,q.version_id)
          if(at&&(!chapter||chapter===at))refs.add([q.document_id,q.version_id,q.paragraph].join(':'))
        }
      }
      if(!next.size)break
      keys=next
    }
    if(refs.size)actors.set(row.id,{refs,digest:row.digest})
  }
  if(!actors.size)return []
  const reader=db.prepare(`SELECT r.id,r.type,v.dependencies_json,
    json_extract(v.payload_json,'$.payload') AS payload,${points} AS refs`+extractedHeads+
    `WHERE r.type IN ('entity','event','scene','knowledge','state','portrait','role_assignment','relation')
     AND r.branch='main' AND v.record_id=r.id AND v.approval IN ('candidate','confirmed')
     AND (r.confirmed_head IS NULL OR r.confirmed_head=r.head)`)
  const ids=[]
  for(const {id,type,payload,refs,dependencies_json} of reader.iterate()){
    const people=citedCharacters({id,type,payload:JSON.parse(payload)}).filter(p=>actors.has(p))
    if(!people.length)continue
    const citations=JSON.parse(refs)
    if(!current(citations))continue
    const deps=JSON.parse(dependencies_json)
    if(people.some(person=>{
      const actor=actors.get(person)
      return (person===id||deps[person]===actor.digest)&&citations.some(p=>actor.refs.has(p.join(':')))
    }))ids.push(id)
  }
  return ids
}

// Extraction history can still cite a scene when its chapter has since
// taken over the prose. Keep the history, but do not offer live text there.
// The usual chapter-only listing reads no manuscript content.
function checkScenes(db,items){
  const current=new Map(items.filter(i=>i.citationCount).map(i=>[i.revision,i]))
  if(!current.size)return
  const rows=db.prepare(`SELECT v.id,d.kind,e.value FROM lg_story_data_revisions v
    JOIN json_each(v.payload_json,'$.evidence') e
    JOIN documents d ON d.id=json_extract(e.value,'$.document_id')
    WHERE v.id IN (SELECT value FROM json_each(?)) AND d.kind<>'chapter'`)
  let check
  for(const row of rows.iterate(JSON.stringify([...current.keys()]))){
    check??=sourceCheck(db,{manuscript:true})
    if(row.kind!=='scene'||!check(JSON.parse(row.value)))delete current.get(row.id).citationCount
  }
}

// One existence check for the visible page. Do not read prose, revisions
// or history here. The author lookup revalidates both sides on expansion.
function flagPassages(db,items,rows){
  if(!initialized(db))return
  const links=items.map((item,i)=>!item.citationCount||item.linkChanged||rows[i].otherLinkChanged?
    []:citedCharacters({...item,payload:JSON.parse(rows[i].body)}))
  const ids=[...new Set(links.flat())]
  if(!ids.length)return
  const possible=new Set(db.prepare(`SELECT DISTINCT h.id FROM json_each(?) p JOIN lg_outline_heads h ON h.id=p.value
    JOIN lg_outline_revisions m ON m.id=h.id AND m.module=h.module AND m.revision=h.revision
    JOIN lg_outline_changes c ON c.token=m.token AND c.status='committed' AND c.actor<>c.reviewer
    WHERE m.section='people' AND h.module IN ('core@2.state','core@2.ability')
      AND EXISTS(SELECT 1 FROM json_each(m.item,'$.entries') e
        WHERE json_extract(e.value,'$.facet') IN ('knowledge','skill') AND json_extract(e.value,'$.suspended') IS NULL)`)
    .all(JSON.stringify(ids)).map(x=>x.id))
  links.forEach((list,i)=>{
    if(!list.some(id=>possible.has(id)))return
    const item=items[i]
    item.canComparePassages=true
    if(item.type==='event'||item.type==='scene'){
      const body=JSON.parse(rows[i].body)
      const ids=item.type==='event'?body.actors:body.participants
      // Preserve positions in the displayed list. Repeated IDs share a
      // comparison slot, while two distinct people can carry the same label.
      item.participantSlots=list.map(id=>ids.indexOf(id))
    }
  })
}

// Index identity only. Support records (beliefs, notes, etc.) are not
// standalone dossiers. A matching ID says nothing about source coverage,
// inclusion of any particular fact, or the approval of an extraction.
const destination=`CASE
  WHEN v.approval NOT IN ('candidate','confirmed') OR v.record_id<>r.id THEN 'other'
  WHEN r.type IN ('event','thread') THEN 'plot'
  WHEN r.type IN ('world_rule','scene') THEN 'world'
  WHEN r.type='entity' THEN CASE json_extract(v.payload_json,'$.payload.entity_kind')
    WHEN 'character' THEN 'people' WHEN 'group' THEN 'world' WHEN 'place' THEN 'world'
    WHEN 'object' THEN 'world' WHEN 'concept' THEN 'world' ELSE 'other' END
  ELSE 'other' END`
const destinations=['people','plot','world']
const matches=new Set(['other','same','separate',...destinations.flatMap(s=>[s+'.same',s+'.separate'])])

function dossierJoin(db){
  // Collapse entries and modules before matching. Empty replacements have
  // no rows in Main. A suspended or outdated row can still be opened for review.
  const heads=initialized(db)?`SELECT DISTINCT h.id,m.section FROM lg_outline_heads h
    JOIN lg_outline_revisions m USING(id,module,revision)
    JOIN lg_outline_changes c ON c.token=m.token AND c.status='committed' AND c.actor<>c.reviewer
    WHERE coalesce(json_array_length(m.item,'$.entries'),1)>0`:'SELECT NULL AS id,NULL AS section WHERE 0'
  return 'LEFT JOIN ('+heads+') dossier ON dossier.id=r.id AND dossier.section=('+destination+') '
}

export function verifyMainMatch(db,id,section,revision){
  if(!validReference({id,revision})||!destinations.includes(section)||!hasExtraction(db)||
    !db.prepare('SELECT 1'+extractedHeads+dossierJoin(db)+'WHERE r.id=? AND r.head=? AND dossier.section=?').get(id,revision,section))
    throw Error('The selected record changed. Go back and open its Main match again.')
}

function countMatches(db,from,args){
  const rows=db.prepare(sources+'SELECT '+destination+' AS dest,dossier.id IS NOT NULL AS same,count(*) AS n'+
    from+' GROUP BY 1,2').all(...args)
  const counts={other:0}
  for(const key of destinations)counts[key]={same:0,separate:0}
  for(const row of rows){
    if(row.dest==='other')counts.other+=row.n
    else counts[row.dest][row.same?'same':'separate']=row.n
  }
  return counts
}

// Only the visible page needs paragraph comparisons. Never select source
// quotes into the objects returned to the panel, or expose a partial match.
function locateChanges(db,items){
  const revised=items.filter(item=>item.versionChanged&&!item.sourceUnavailable)
  if(!revised.length)return
  const order=chapterOrder(db),check=sourceCheck(db,{manuscript:true})
  const read=db.prepare("SELECT json_extract(payload_json,'$.evidence') AS refs FROM lg_story_data_revisions WHERE id=? AND record_id=?")
  for(const item of revised){
    const refs=read.get(item.revision,item.id)?.refs
    if(refs)Object.assign(item,reviewAt(order,JSON.parse(refs),check))
  }
}

// Author opt-in only. Work in bounded batches over the filtered heads and
// reuse the displayed values, including the exact version of a linked name.
// A dependency id, source quote, topic key or author note is never a hit.
function fieldMatches(db,filters,args,terms,display){
  const hits=new Map(),batch=[]
  const needles=terms.map(t=>t.toLowerCase())
  function flush(){
    for(const row of fieldsForPage(db,batch)){
      const heading=[row.title,display?.get(row.id),row.summary].join(' ').toLowerCase()
      const missing=needles.filter(word=>!heading.includes(word))
      if(!missing.length)continue
      const fields=[]
      const found=new Set()
      for(const field of row.attributes){
        if(row.type==='knowledge'&&field.id==='topic')continue
        const visible=field.values.flatMap((value,i)=>{
          if(field.linked&&field.linkStates[i]!=='confirmed'&&
            !(field.linkStates[i]==='candidate'&&row.approval==='candidate'))return []
          return [String(field.choice?displayTerm(value):value).toLowerCase()]
        })
        const matched=missing.filter(word=>visible.some(v=>v.includes(word)))
        if(matched.length)fields.push(field.id)
        for(const word of matched)found.add(word)
      }
      if(missing.every(word=>found.has(word)))hits.set(row.id,fields)
    }
    batch.length=0
  }
  const sql=sources+`SELECT r.id,r.type,v.approval,v.dependencies_json AS dependencies,
    json_extract(v.payload_json,'$.payload') AS body,json_extract(v.payload_json,'$.title') AS title,
    json_extract(v.payload_json,'$.summary') AS summary`+extractedHeads+(filters.length?'WHERE '+filters.join(' AND '):'')
  for(const row of db.prepare(sql).iterate(...args)){
    batch.push(row)
    if(batch.length===512)flush()
  }
  if(batch.length)flush()
  return hits
}

export function extractedInventory(books,path,{offset=0,type,approval,chapter,section,query='',allTerms=false,searchFields=false,sourceStatus,sourceDetails=false,linkDetails=false,refersTo,mainDetails=false,mainMatch}={}){
  if(!Number.isSafeInteger(offset)||offset<0||typeof sourceDetails!=='boolean'||
     typeof searchFields!=='boolean'||(searchFields&&!sourceDetails)||
     typeof mainDetails!=='boolean'||(mainMatch!==undefined&&!matches.has(mainMatch))||
     typeof linkDetails!=='boolean'||(refersTo!==undefined&&!validReference(refersTo))||
     (sourceStatus!==undefined&&!['changed','unavailable','linked','shared'].includes(sourceStatus))||
     (type!==undefined&&(typeof type!=='string'||!Object.hasOwn(catalog,type)))||
     (approval!==undefined&&!['candidate','confirmed','rejected','withdrawn'].includes(approval))||
     (section!==undefined&&!destinations.includes(section))||
     (chapter!==undefined&&(!Number.isSafeInteger(chapter)||chapter<1))||
     typeof query!=='string'||query.length>100)throw Error('提取记录筛选或分页参数无效')
  const terms=recordTerms(query,allTerms)
  const limit=8
  return books.readState(path,db=>{
    const result={version:'lg.storydata.extracted.v1',items:[],total:0,limit,offset}
    if(!hasExtraction(db))return result
    const filters=[],args=[]
    let display,extra,rank=''
    const rankArgs=[]
    const broken=refersTo?`EXISTS (SELECT 1 FROM ${linkEdges} WHERE dep.key=? AND ${replaced})`:changedDependency
    if(refersTo)result.references=checkReference(db,refersTo)
    if(sourceStatus==='linked')filters.push(broken)
    else if(refersTo)filters.push('EXISTS (SELECT 1 FROM json_each(v.dependencies_json) dep WHERE dep.key=?)')
    if(refersTo)args.push(refersTo.id)
    if(sourceStatus==='changed')filters.push('('+changed+' OR '+unavailable+')')
    if(sourceStatus==='unavailable')filters.push(unavailable)
    if(sourceStatus==='shared'){
      filters.push('r.id IN (SELECT value FROM json_each(?)) AND NOT '+changedDependency)
      args.push(JSON.stringify(sharedRecords(db,chapter)))
    }
    if(section){filters.push('('+recordSection+')=?');args.push(section)}
    if(type){filters.push('r.type=?');args.push(type)}
    if(approval){filters.push('v.approval=?');args.push(approval)}
    if(chapter&&sourceStatus!=='shared'){filters.push('EXISTS (SELECT 1 FROM '+evidence+'WHERE cd.chapter=?)');args.push(chapter)}
    if(terms.length){
      if(sourceDetails&&(!type||type==='entity')&&(!section||section==='people'))
        display=bookNameLabels(books,path,db,'extracted')
      const title="lower(json_extract(v.payload_json,'$.title'))"
      const text="instr(lower(json_extract(v.payload_json,'$.title')||' '||json_extract(v.payload_json,'$.summary')),lower(?))>0"
      if(searchFields)extra=fieldMatches(db,filters,args,terms,display)
      const headings=[],basic=[]
      rankArgs.push(terms.join(' '))
      for(const term of terms){
        const found=display&&matchingLabels(display,term)
        const match=found?.length?' OR r.id IN (SELECT value FROM json_each(?))':''
        const values=found?.length?[term,JSON.stringify(found)]:[term]
        basic.push('('+text+match+')')
        args.push(...values)
        headings.push('(instr('+title+',lower(?))>0'+match+')')
        rankArgs.push(...values)
      }
      const fieldClause=extra?.size?'r.id IN (SELECT value FROM json_each(?))':''
      filters.push('('+basic.join(' AND ')+(fieldClause?' OR '+fieldClause:'')+')')
      if(fieldClause){
        const ids=JSON.stringify([...extra.keys()])
        args.push(ids)
        rankArgs.push(ids)
      }
      // Rank exact titles, other headings, summary then additional fields.
      if(sourceDetails)rank=',CASE WHEN '+title+'=lower(?) THEN 0 WHEN '+headings.join(' AND ')+
        ' THEN 1'+(fieldClause?' WHEN '+fieldClause+' THEN 3':'')+' ELSE 2 END AS priority'
      else rankArgs.length=0
    }
    const comparing=mainDetails||mainMatch!==undefined
    const from=extractedHeads+(comparing?dossierJoin(db):'')
    const where=()=>from+(filters.length?'WHERE '+filters.join(' AND '):'')
    if(comparing){
      // Counts span the current search and filters, except for the ID
      // selection itself. Paging the same group must not change them.
      const counts=result.mainIndex=countMatches(db,where(),args)
      let group,match=mainMatch
      if(match?.includes('.'))[group,match]=match.split('.')
      if(group||match==='other'){
        filters.push('('+destination+')=?')
        args.push(group??'other')
      }
      if(match==='same')filters.push('dossier.id IS NOT NULL')
      if(match==='separate')filters.push('dossier.id IS NULL AND ('+destination+")<>'other'")
      result.total=match==='other'?counts.other:(group?[group]:destinations).reduce((n,key)=>
        n+(match?counts[key][match]:counts[key].same+counts[key].separate),match?0:counts.other)
    }else result.total=db.prepare(sources+'SELECT count(*) AS n'+where()).get(...args).n
    if(offset>=result.total)return result
    // Sort only keys. Expanding JSON and resolving every chapter for the
    // rows skipped by OFFSET used to make the final page far more expensive.
    const selected=`, page AS MATERIALIZED (SELECT r.id${comparing?',dossier.section AS mainSection':''}`+
      rank+where()+' ORDER BY '+(rank?'priority,':'')+'r.type,r.id LIMIT ? OFFSET ?) '
    // Do not transmit raw evidence, author notes, prompt context or entire payloads.
    const rows=db.prepare(sources+selected+`SELECT r.id,r.type,v.approval,v.id AS revision,v.dependencies_json AS dependencies,
      ${comparing?'page.mainSection,':''}
      r.confirmed_head IS NOT NULL AND r.confirmed_head<>r.head AS retainsConfirmation,
      json_extract(v.payload_json,'$.payload') AS body,
      json_extract(v.payload_json,'$.title') AS title,json_extract(v.payload_json,'$.summary') AS summary,
      (SELECT json_group_array(DISTINCT cd.chapter) FROM `+evidence+`) AS chapters,
      ${linkDetails||refersTo?broken:'NULL'} AS linkChanged,
      ${sourceDetails?"json_array_length(v.payload_json,'$.evidence') AS citationCount,":''}
      ${refersTo&&sourceDetails&&linkDetails?changedDependency+' AS otherLinkChanged,':''}
      ${unavailable} AS sourceUnavailable,${changed} AS versionChanged`+
      extractedHeads+'JOIN page ON page.id=r.id ORDER BY '+(rank?'page.priority,':'')+'r.type,r.id')
      .all(...rankArgs,...args,limit,offset,...refersTo?[refersTo.id]:[])
    result.items=fieldsForPage(db,rows,refersTo)
    if(linkDetails&&!refersTo)countReferences(db,result.items)
    if(sourceDetails){
      for(const item of result.items)if(item.type==='entity'){
        display??=bookNameLabels(books,path,db,'extracted')
        if(display.has(item.id))item.displayTitle=display.get(item.id)
      }
      if(rank){
        const needles=terms.map(term=>term.normalize('NFKC').toLowerCase())
        for(const item of result.items){
          const name=(item.displayTitle??item.title).normalize('NFKC').toLowerCase()
          if(extra?.has(item.id))item.matchedFields=extra.get(item.id)
          else if(!needles.every(word=>name.includes(word)))item.summaryMatch=true
        }
      }
      checkScenes(db,result.items)
      if(linkDetails)flagPassages(db,result.items,rows)
      locateChanges(db,result.items)
    }
    return result
  })
}

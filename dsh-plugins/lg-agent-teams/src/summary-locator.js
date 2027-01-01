import {topicForms} from '../../lg-books/src/story-data/narrative-fields.js'
import {narrativeModules,progress,trackFor} from './summary-domain.js'
import {createHash} from 'node:crypto'
import {chapterIndex} from './outline-locator.js'
import {hash} from './contracts.js'

const nameOk=s=>typeof s==='string'&&s.length>0&&s.length<=80&&s.trim()===s&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(s)
const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const pairs=s=>new Set(Array.from(s.matchAll(/(?=(\p{L}\p{L}))/gu),m=>m[1]))

// A host-minted key distinguishes a standalone, author-named Main from an
// orphaned extraction. A chapter/version is evidence, never its identity.
export const standalone=id=>typeof id==='string'&&id.startsWith('lg:summary:')
const has=(db,name)=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
function bookId(db){
  const book=db.prepare("SELECT value FROM project_meta WHERE key='project_id'").get()?.value
  if(!book)throw Error('作品标识缺失')
  return book
}

const folded=title=>normalized(title).replace(/[的 ]/gu,'')
const standaloneKey=(book,section,title)=>'lg:summary:'+hash([book,section,folded(title)])

// The identity fold is a veto only. Never rank or grant access on this key.
export const sameLabel=(a,b)=>typeof a==='string'&&typeof b==='string'&&!!folded(a)&&folded(a)===folded(b)
export const aliasConflict=(directory,id,title)=>directory.some(row=>row.id!==id&&
  [row.title,...row.aliases??[]].some(label=>sameLabel(label,title)))

export function hasStandalone(db,section,title){
  return has(db,'lg_outline_revisions')&&db.prepare('SELECT 1 FROM lg_outline_revisions WHERE id=?').get(standaloneKey(bookId(db),section,title))
}

// A shared pair locates a possible title, never a resolved ID or a fact.
function ranker(name){
  const query=normalized(name),terms=pairs(query)
  return label=>{
    if(!terms.size||!nameOk(label))return 0
    const title=normalized(label)
    if(title===query)return 3
    if(title.includes(query))return 2+query.length/title.length
    const other=pairs(title)
    let shared=0
    for(const pair of other)if(terms.has(pair))shared++
    return 2*shared/(terms.size+other.size)
  }
}

function positions(chapters,evidence){
  if(!evidence?.length||!evidence.every(e=>e.version_id!=null&&chapters.get(e.document_id)?.version===e.version_id))return []
  return evidence.map(e=>chapters.get(e.document_id).chapter)
}

// Main is an author-current view, not a time-travel API. Never pick up a
// later name or a replacement chapter from the same title on another ID.
function currentTitles(db,ids,chapters,section,restore,module){
  const heads=new Map(),reserved=[],active=new Set(ids)
  if(!has(db,'lg_outline_heads'))return {heads,reserved}
  const rows=db.prepare(`SELECT h.id,h.module,r.section,json_extract(r.item,'$.title') AS title,
    (SELECT json_group_array(json_object('document_id',json_extract(e.value,'$.document_id'),
        'version_id',json_extract(e.value,'$.version_id'),'sha256',json_extract(e.value,'$.sha256'))) FROM json_each(r.item,'$.evidence') e) AS refs
    FROM lg_outline_heads h
    JOIN lg_outline_revisions r ON r.id=h.id AND r.module=h.module AND r.revision=h.revision
    WHERE h.module IN ${narrativeModules} AND (r.section=? OR h.id IN (SELECT value FROM json_each(?)))`)
  const fingerprints=new Map(),content=db.prepare('SELECT content FROM document_versions WHERE id=?')
  function current({version_id,sha256}){
    if(!fingerprints.has(version_id)){
      const value=content.get(version_id)?.content
      fingerprints.set(version_id,typeof value==='string'?createHash('sha256').update(value).digest('hex'):null)
    }
    return Boolean(sha256)&&fingerprints.get(version_id)===sha256
  }
  let book,extracted
  function owns(row){
    if(!standalone(row.id)||!nameOk(row.title)||row.section!==section)return false
    book??=bookId(db)
    extracted??=has(db,'lg_story_data_records')?db.prepare('SELECT 1 FROM lg_story_data_records WHERE id=?'):false
    return row.id===standaloneKey(book,section,row.title)&&!(extracted&&extracted.get(row.id))
  }
  for(const row of rows.iterate(section,JSON.stringify(ids))){
    const refs=JSON.parse(row.refs),places=positions(chapters,refs)
    if(row.module===module&&!active.has(row.id)&&restore(row,refs,()=>places.length&&refs.every(current)))active.add(row.id)
    // A stale sibling on an otherwise active item cannot make this
    // slot stale. Reuse its immutable heading only within the chapter
    // boundary. Never carry its passages or revive its source record.
    if(row.module!==module&&active.has(row.id)&&row.section===section&&nameOk(row.title)&&
       refs.length&&refs.every(e=>chapters.has(e.document_id))){
      if(!heads.has(row.id))heads.set(row.id,{title:row.title,section:row.section,places:[]})
      continue
    }
    if((active.has(row.id)||owns(row))&&places.length&&nameOk(row.title)&&refs.every(current)){
      // Only the requested slot contributes prior passages. A sibling
      // can reserve a title but cannot supply evidence for this update.
      if(!heads.has(row.id)||row.module===module)heads.set(row.id,{title:row.title,section:row.section,
        places:row.module===module||standalone(row.id)?places:[]})
      continue
    }
    // A withdrawn or re-keyed extraction does not revoke an existing Main.
    // These are host-only vetoes. Never load extra prose or surface a later title.
    if(row.section===section&&nameOk(row.title)&&refs.length&&refs.every(e=>chapters.has(e.document_id)))
      reserved.push({id:row.id,title:row.title})
    else if(active.has(row.id))reserved.push({id:row.id})
  }
  return {heads,reserved}
}

function inSection(section,r){
  if(section==='plot')return r.type==='event'||r.type==='thread'
  return r.type==='world_rule'||r.type==='scene'||r.type==='entity'&&['group','place','object','concept'].includes(r.payload?.entity_kind)
}

function allowed(section,r){
  return inSection(section,r)&&['candidate','confirmed'].includes(r.approval)&&r.freshness==='current'&&!r.related_changed?.length&&
    typeof r.id==='string'&&!standalone(r.id)&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(r.id)
}

// A stale head can be compared only for an exact, single-document request.
// The digest binds that one old Main. Its quotes are not current evidence.
function previousHead(db,chapters,section,target,module){
  const row=db.prepare("SELECT r.item FROM lg_outline_heads h JOIN lg_outline_revisions r USING(id,module,revision)"+
    " WHERE h.id=? AND h.module=? AND r.section=?").get(target.id,module,section)
  if(!row)return
  const item=JSON.parse(row.item),ref=item.evidence?.[0]
  const doc=ref&&chapters.get(ref.document_id)
  if(!doc||doc.chapter!==target.chapters[0]||doc.version===ref.version_id||
      item.id!==target.id||item.title!==target.title||item.section!==section)return
  const old=db.prepare("SELECT content FROM document_versions WHERE id=? AND document_id=? AND state IN ('draft','accepted','final')")
    .get(ref.version_id,ref.document_id)
  if(typeof old?.content!=='string')return
  const sha=createHash('sha256').update(old.content).digest('hex')
  const lines=old.content.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
  if(item.evidence.every(e=>e.document_id===ref.document_id&&e.version_id===ref.version_id&&e.sha256===sha&&
    e.quote&&lines[e.paragraph-1]?.includes(e.quote)))return hash(item)
}

// Unavailable, out-of-scope and superseded titles are vetoes only. Do not
// expose a hidden title or chapter even when refusing a new registration.
function openingKey(db,{name,section,through_chapter},records,hits,rank,previous){
  const id=standaloneKey(bookId(db),section,name)
  const score=label=>rank(label)||sameLabel(label,name)
  const existing=hits.length===1&&hits[0].item.id===id&&hits[0].item.title===name&&
    hits[0].item.chapters.every(n=>n===through_chapter)
  if(hits.length&&!existing)return
  const overlaps=r=>r.id===id||inSection(section,r)&&[r.title,r.payload?.name,...r.payload?.aliases??[]].some(score)
  if(records.some(overlaps))return
  if(has(db,'lg_story_data_records')&&db.prepare('SELECT 1 FROM lg_story_data_records WHERE id=?').get(id))return
  if(has(db,'lg_outline_revisions')){
    const prior=db.prepare("SELECT DISTINCT id,section,module,json_extract(item,'$.title') AS title"+
      ` FROM lg_outline_revisions WHERE id=? OR (section=? AND module IN ${narrativeModules})`)
    for(const row of prior.iterate(id,section)){
      if(row.id===id){
        if((!existing&&!previous)||row.title!==name||row.section!==section||row.module!=='core@1.summary')return
      }else if(score(row.title))return
    }
  }
  if(has(db,'lg_story_data_revisions')){
    const prior=db.prepare("SELECT DISTINCT r.id,r.type,json_extract(v.payload_json,'$.title') AS title,"+
      " json_extract(v.payload_json,'$.payload.entity_kind') AS kind,json_extract(v.payload_json,'$.payload.name') AS name,"+
      " json_extract(v.payload_json,'$.payload.aliases') AS aliases"+
      " FROM lg_story_data_revisions v JOIN lg_story_data_records r ON r.id=v.record_id"+
      " WHERE r.id=? OR r.type IN (SELECT value FROM json_each(?))")
    const types=section==='plot'?['event','thread']:['world_rule','scene','entity']
    for(const r of prior.iterate(id,JSON.stringify(types)))
      if(overlaps({...r,payload:{entity_kind:r.kind,name:r.name,aliases:JSON.parse(r.aliases??'[]')}}))return
  }
  return id
}

export function locateSummaries(books,path,input){
  const {matches,through_chapter,total}=summaryDirectory(books,path,input)
  return {matches,through_chapter,total}
}

// The display page is not an authorization boundary. Keep all eligible labels
// on the host so even a match below the first page participates in ambiguity.
// An explicit chapter window can introduce a topic not yet extracted.
// A colliding alias, hidden or stale Main must never become a new identity.
function windowIdentity(db,section,name,directory,reserved,records){
  const forms=topicForms(name)
  const exact=directory.filter(row=>row.title===name||
    row.registered&&standalone(row.id)&&forms.includes(row.title))
  const hit=exact[0]
  if(exact.length>1)return
  for(const title of forms){
    if(aliasConflict(directory,hit?.id,title)||reserved.some(r=>r.id===hit?.id||sameLabel(r.title,title)))return
    if(records.some(r=>inSection(section,r)&&r.id!==hit?.id&&
      [r.title,r.payload?.name,...r.payload?.aliases??[]].some(label=>sameLabel(label,title))))return
    if(title!==hit?.title&&hasStandalone(db,section,title))return
  }
  // Return the book's heading, never mint an alias record on write.
  if(hit)return {window_id:hit.id,window_title:hit.title}
  return {window_id:standaloneKey(bookId(db),section,name),window_title:name}
}

export function summaryDirectory(books,path,input,opening=false,renew=false,module='core@1.summary',windowed=false){
  if(!input||!['plot','world'].includes(input.section)||!nameOk(input.name)||
    Object.keys(input).some(k=>!['section','name','through_chapter'].includes(k)))throw Error('需要情节或环境板块及简短的查询名称')
  const {section,name,through_chapter:through}=input
  if(through!==undefined&&(!Number.isSafeInteger(through)||through<1))throw Error('阅读截止章无效')
  return books.readState(path,db=>{
    const {chapters,documents,cutoff}=chapterIndex(db,through)
    const records=!chapters.size?[]:books.summaryIndexAt
      ?books.summaryIndexAt(path,cutoff,module===progress):books.narrativeRecordsAt(path,cutoff)
    const eligible=records.flatMap(r=>{
      if(!allowed(section,r))return []
      const places=positions(documents,r.evidence)
      return places.length?[{r,places}]:[]
    })
    // The active-record API intentionally drops outdated extractions. An
    // existing reviewed Main can still be reopened by exact name if its
    // own source record has only gone stale in that single chapter. Never
    // revive an extraction as proof or load its summary into the request.
    function restore(row,refs,current){
      if(opening||row.title!==name||standalone(row.id)||!books.storyData||!refs.length||
        (!renew&&!current())||!has(db,'lg_story_data_revisions'))return false
      const doc=refs[0].document_id,chapter=documents.get(doc)?.chapter
      if(!chapter||refs.some(e=>e.document_id!==doc))return false
      const [r]=books.storyData(path,{id:row.id,through_chapter:cutoff,limit:1}).records
      if(!r?.revision||r.id!==row.id||r.title!==name||!inSection(section,r)||r.type==='entity'||
        !['candidate','confirmed'].includes(r.approval)||r.freshness!=='stale'||r.related_changed?.length||
        !r.evidence?.length||r.evidence.some(e=>e.document_id!==doc)||
        r.revision!==db.prepare('SELECT head FROM lg_story_data_records WHERE id=?').get(row.id)?.head)return false
      eligible.push({r:{id:r.id,title:r.title,type:r.type},places:[chapter]})
      return true
    }
    const {heads,reserved}=currentTitles(db,eligible.map(({r})=>r.id),documents,section,restore,module)
    const score=ranker(name),hits=[],directory=[]
    for(const {r,places} of eligible){
      const head=heads.get(r.id)
      if(head&&head.section!==section)continue
      // display.title can contain an extracted summary. Only use raw labels.
      const names=r.type==='entity'?[r.payload.name,...r.payload.aliases??[]]:[r.title]
      const title=head?.title??names[0]
      const rank=Math.max(score(title),...names.map(score))
      if(!nameOk(title))continue
      directory.push({id:r.id,title,aliases:names.filter(n=>nameOk(n)&&n!==title),registered:Boolean(head)})
      if(!rank)continue
      const positionsInBook=[...new Set([...places,...head?.places??[]])].sort((a,b)=>a-b)
      // Only the selected event can pass coordinates into its two members.
      // An index (including older hosts) can never supply claims or quotations.
      const leads=module===progress&&r.type==='event'&&r.evidence?.filter(e=>Number.isSafeInteger(e.paragraph)&&e.paragraph>0)
        .map(({document_id,version_id,paragraph})=>({document_id,version_id,paragraph}))
      hits.push({rank,item:{id:r.id,title,kind:r.type,chapters:positionsInBook,
        ...leads?.length&&{event_positions:leads}}})
    }
    for(const [id,{title,places}] of heads)if(standalone(id)){
      directory.push({id,title,aliases:[],registered:true})
      const rank=score(title)
      if(rank)hits.push({rank,item:{id,title,kind:'summary',chapters:[...new Set(places)].sort((a,b)=>a-b)}})
    }
    hits.sort((a,b)=>b.rank-a.rank||a.item.chapters[0]-b.item.chapters[0]||a.item.id.localeCompare(b.item.id))
    const target=opening?{id:standaloneKey(bookId(db),section,name),title:name,chapters:[through]}:
      renew&&hits.length===1?hits[0].item:null
    const previous=target?.title===name&&target.chapters.length===1&&reserved.some(r=>r.id===target.id&&r.title===name)&&
      previousHead(db,documents,section,target,module)
    return {matches:hits.slice(0,8).map(hit=>hit.item),through_chapter:chapters.size,total:hits.length,directory,reserved,previous,
      ...windowed&&trackFor(module)?.section===section&&windowIdentity(db,section,name,directory,reserved,records),
      ...opening&&{opening_id:openingKey(db,input,records,hits,score,previous)}}
  })
}

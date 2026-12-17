import {hash} from './contracts.js'

// Use the same ordinal (including empty slots) as prepareSource. Never use the
// last non-empty row as a replacement for the author's requested position.
function recentProse(db,after){
  const rows=db.prepare("SELECT d.id,d.active_version_id AS version_id,octet_length(v.content) AS bytes FROM documents d LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id WHERE d.kind='chapter' AND d.state NOT IN ('archived','rejected','candidate') ORDER BY d.sequence,d.id LIMIT ?").all(after)
  const missing=rows.flatMap((r,i)=>r.bytes?[]:[i+1])
  const chapters=[],omitted=[]
  let bytes=0
  // An anchor outside the registered book is not permission to open unrelated prose.
  if(rows.length<after)missing.push(after)
  else for(let i=rows.length-1;i>=0&&chapters.length<3;i--){
    const row=rows[i]
    if(!row.bytes)continue
    if(bytes+row.bytes>64000){omitted.push(i+1);break}
    const version=db.prepare('SELECT d.title,v.content FROM documents d JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id WHERE d.id=?').get(row.id)
    if(!version?.content.trim()){missing.push(i+1);continue}
    const {content,title}=version
    bytes+=row.bytes
    chapters.unshift({number:i+1,document_id:row.id,version_id:row.version_id,title,sha256:hash(content),
      paragraphs:content.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)})
  }
  return {chapters,missing:missing.sort((a,b)=>a-b),omitted,rows}
}

// Status at an earlier chapter is a lead. A character's belief is not a world
// fact. Keep evidence positions, approval and record revision in each projection.
function projectRecords(records,rows,chapters){
  const byId=new Map(rows.map((r,i)=>[r.id,{...r,number:i+1}]))
  const admitted=[]
  for(const r of records){
    if(!['candidate','confirmed'].includes(r.approval)||r.freshness!=='current'||r.related_changed?.length||!r.evidence?.length)continue
    const evidence=r.evidence.map(e=>byId.get(e.document_id))
    if(evidence.some((d,i)=>!d?.bytes||r.evidence[i].version_id!=null&&d.version_id!==r.evidence[i].version_id))continue
    const numbers=[...new Set(evidence.map(e=>e.number))].sort((a,b)=>a-b)
    admitted.push({r,numbers,through:numbers.at(-1)})
  }
  const people=new Map(admitted.filter(({r})=>r.type==='entity'&&r.payload.entity_kind==='character').map(({r})=>[r.id,r.payload.name]))
  const prose=chapters.flatMap(c=>c.paragraphs).join('\n')
  const entries=[]
  for(const {r,numbers,through} of admitted){
    const p=r.payload
    if(r.type==='thread'&&!['open','possible'].includes(p.progress))continue
    if(!['state','knowledge','thread'].includes(r.type))continue
    const name=people.get(p.subject??p.holder)
    if(r.type!=='thread'&&!name)continue
    const value=r.type==='state'?p.value:r.type==='knowledge'?p.proposition:p.question
    const content=typeof value==='string'?value:r.summary||r.title
    if(!content)continue
    const row={id:r.id,revision:r.revision,type:r.type,approval:r.approval,chapters:numbers,
      ...(name?{name}:{}),summary:content.slice(0,240)}
    if(r.type==='state')Object.assign(row,{subject:p.subject,facet:p.facet,story_time:r.story_time?.kind})
    if(r.type==='knowledge')Object.assign(row,{holder:p.holder,stance:p.stance})
    if(r.type==='thread')Object.assign(row,{progress:p.progress,kind:p.thread_kind})
    entries.push({row,through,mentioned:!!name&&prose.includes(name)})
  }
  entries.sort((a,b)=>Number(b.mentioned)-Number(a.mentioned)||b.through-a.through||
    Number(b.row.approval==='confirmed')-Number(a.row.approval==='confirmed')||a.row.id.localeCompare(b.row.id))
  const take=(kind,limit)=>entries.filter(e=>e.row.type===kind).slice(0,limit).map(e=>e.row)
  const states=take('state',10),knowledge=take('knowledge',4)
  const allThreads=entries.filter(e=>e.row.type==='thread').map(e=>e.row)
  const clues=allThreads.filter(r=>r.kind==='foreshadowing')
  const threads=[...clues.filter(r=>r.progress==='open'),...clues.filter(r=>r.progress==='possible'),
    ...allThreads.filter(r=>r.kind!=='foreshadowing')].slice(0,10)
  const through=kind=>Math.max(0,...entries.filter(e=>e.row.type===kind).map(e=>e.through))||null
  return {records:[...states,...knowledge,...threads],coverage:{
    states:states.length,stateThrough:through('state'),beliefs:knowledge.length,knowledgeThrough:through('knowledge'),
    threads:threads.length,threadThrough:through('thread'),availableThreads:allThreads.length,
    openClues:clues.filter(r=>r.progress==='open').length,possibleClues:clues.filter(r=>r.progress==='possible').length
  }}
}

export function prepareContinuation(books,book,after,chat){
  const {chapters,missing,omitted,rows}=books.readState(book.path,db=>recentProse(db,after))
  const records=after!==rows.length?[]:books.storyRecordsAt?.(book.path,after)??[]
  const projected=projectRecords(records,rows,chapters)
  const priorPlan=chat?.readContinuation?.(book.path,after)??null
  const narrative={after,next:after+1,anchorAvailable:chapters.some(c=>c.number===after),
    latest:chapters.at(-1)?.number??null,recent:chapters.map(c=>c.number),missing,omitted,
    outOfRange:rows.length<after,coverage:projected.coverage,priorPlan}
  return {narrative,through_chapter:after,chapters,records:projected.records}
}

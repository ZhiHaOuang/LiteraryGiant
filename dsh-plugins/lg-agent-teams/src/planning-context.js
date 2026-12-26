import {hash} from './contracts.js'
import {characterHistory,draftHistory,verifyHistory} from './character-history.js'
import {projectNarrative} from './narrative-context.js'

// Use the same ordinal (including empty slots) as prepareSource. Never use the
// last non-empty row as a replacement for the author's requested position.
function chapterIndex(db,after){
  return db.prepare("SELECT d.id,d.active_version_id AS version_id,octet_length(v.content) AS bytes FROM documents d LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id WHERE d.kind='chapter' AND d.state NOT IN ('archived','rejected','candidate') ORDER BY d.sequence,d.id LIMIT ?").all(after)
}

export function planningHistory(books,source,prior=[],notes=[]){
  if(!source.continuationFingerprint||(!prior.length&&!notes.length))return []
  return books.readState(source.path,db=>{
    const rows=chapterIndex(db,source.through_chapter)
    verifyHistory(db,rows,source.chapters,prior)
    return draftHistory(db,rows,source,notes,prior)
  })
}

function recentProse(db,after){
  const rows=chapterIndex(db,after)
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

export function prepareContinuation(books,book,after,chat){
  const {chapters,missing,omitted,rows}=books.readState(book.path,db=>recentProse(db,after))
  const records=after!==rows.length?[]:(books.narrativeRecordsAt?.(book.path,after)??books.storyRecordsAt?.(book.path,after)??[])
  const projected=projectNarrative(records,rows,chapters)
  const priorPlan=chat?.readContinuation?.(book.path,after)??null
  // Only a continuation request (never an explicit chapter selection) can
  // trigger the bounded, pre-anchor lookup. Prior proposals supply names only.
  const references=priorPlan?.chapters?.map(c=>c.note).filter(Boolean)??[]
  const history=chapters.length?books.readState(book.path,db=>characterHistory(db,rows,chapters,projected.records,references)):[]
  const narrative={after,next:after+1,anchorAvailable:chapters.some(c=>c.number===after),
    latest:chapters.at(-1)?.number??null,recent:chapters.map(c=>c.number),missing,omitted,
    outOfRange:rows.length<after,coverage:projected.coverage,priorPlan}
  if(history.length)narrative.charactersToCheck=history.map(h=>h.name)
  return {narrative,...history.length?{characterHistory:history}:{},through_chapter:after,chapters,records:projected.records,contextReceipt:projected.receipt}
}

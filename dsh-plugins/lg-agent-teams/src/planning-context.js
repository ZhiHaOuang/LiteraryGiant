import {chapterIndex,numberedChapter,readPage} from './manuscript.js'
import {characterHistory,draftHistory,verifyHistory} from './character-history.js'
import {continuationTarget,planningMaterials,planningTopic} from './chapter-selection.js'
import {projectNarrative} from './narrative-context.js'

// Use the same ordinal (including empty slots) as prepareSource. Never use the
// last non-empty row as a replacement for the author's requested position.
function planningIndex(db,after){
  if(!Number.isSafeInteger(after)||after<1)throw Error('续接截止章必须是正整数')
  const {chapters,documents,cutoff}=chapterIndex(db,after,null,{allowShort:true})
  const versions=[...documents.values()].map(row=>row.version).filter(v=>v!=null)
  const bytes=new Map()
  for(const row of db.prepare(`SELECT v.id,octet_length(v.content) AS size FROM json_each(?) p
    JOIN document_versions v ON v.id=p.value`).iterate(JSON.stringify(versions)))bytes.set(row.id,row.size)
  const rows=Array.from(chapters,([id,{version,scenes}])=>{
    const row={id,version_id:version,bytes:bytes.get(version)??0}
    if(scenes){
      row.scenes=scenes.map(s=>({...s,bytes:bytes.get(s.version)??0}))
      row.bytes=row.scenes.reduce((n,s)=>n+s.bytes,0)
    }
    return row
  })
  return {rows,cutoff}
}

export function planningHistory(books,source,prior=[],notes=[]){
  if(source.manuscript_only||!source.continuationFingerprint||(!prior.length&&!notes.length))return []
  return books.readState(source.path,db=>{
    const {rows}=planningIndex(db,source.through_chapter)
    verifyHistory(db,rows,source.chapters,prior)
    return draftHistory(db,rows,source,notes,prior)
  })
}

function recentProse(db,after){
  const {rows,cutoff}=planningIndex(db,after)
  const missing=rows.flatMap((r,i)=>r.bytes?[]:[i+1])
  const chapters=[],omitted=[]
  let bytes=0
  // An anchor outside the registered book is not permission to open unrelated prose.
  if(rows.length<after)missing.push(after)
  else for(let i=rows.length-1;i>=0&&chapters.length<3;i--){
    const row=rows[i]
    if(!row.bytes)continue
    if(bytes+row.bytes>64000){omitted.push(i+1);break}
    const read=readPage(db,row)
    if(!read.paragraphs.length){missing.push(i+1);continue}
    const {title}=db.prepare('SELECT title FROM documents WHERE id=?').get(row.id)
    const chapter={number:i+1,document_id:row.id,version_id:row.version_id,title,...read}
    // Short scenes and short lines can make bindings or numbered text
    // larger than the manuscript. Keep whole chapters in all three views.
    const cost=Math.max(row.bytes,Buffer.byteLength(JSON.stringify(chapter)),
      Buffer.byteLength(JSON.stringify(numberedChapter(chapter,true))))
    if(bytes+cost>64000){omitted.push(i+1);break}
    bytes+=cost
    chapters.unshift(chapter)
  }
  return {chapters,missing:missing.sort((a,b)=>a-b),omitted,rows,cutoff}
}

// The planning route, not the model, supplies the book, the chapter anchor
// and the current active names. A mention only ranks a dossier. It does not
// merge two characters or turn a reviewed judgment into canonical prose.
function planningHints(storyData,book,after,chapters,people,observations,brief){
  if(!(storyData?.continuationHints||storyData?.continuationReferences)||!chapters.length||!brief||
    continuationTarget(brief,after,()=>after)!==after||
    /视角|第一人称|\bPOV\b/iu.test(brief))return
  const request={after,chapters,brief:planningTopic(brief),people,observations}
  if(storyData.continuationHints)return storyData.continuationHints(book.path,request)
  return {reviewed:storyData.continuationReferences(book.path,request)}
}

export function prepareContinuation(books,book,after,chat,{storyData,brief,manuscriptOnly=planningMaterials(brief)==='prose'}={}){
  const {chapters,missing,omitted,rows,cutoff}=books.readState(book.path,db=>recentProse(db,after))
  const records=manuscriptOnly||after!==rows.length?[]:(
    books.planningIndexAt?.(book.path,cutoff)??books.narrativeRecordsAt?.(book.path,cutoff)??
    books.storyRecordsAt?.(book.path,cutoff)??[])
  const projected=projectNarrative(records,rows,chapters,undefined,
    manuscriptOnly?undefined:(people,observations)=>planningHints(storyData,book,after,chapters,people,observations,brief))
  const {reviewed}=projected
  const priorPlan=manuscriptOnly?null:chat?.readContinuation?.(book.path,after)??null
  // Only a continuation request (never an explicit chapter selection) can
  // trigger the bounded, pre-anchor lookup. Prior proposals supply names only.
  const references=priorPlan?.chapters?.map(c=>c.note).filter(Boolean)??[]
  const history=!manuscriptOnly&&chapters.length?books.readState(book.path,db=>characterHistory(db,rows,chapters,projected.records,references)):[]
  const narrative={after,next:after+1,...manuscriptOnly&&{manuscriptOnly},anchorAvailable:chapters.some(c=>c.number===after),
    latest:chapters.at(-1)?.number??null,recent:chapters.map(c=>c.number),missing,omitted,
    outOfRange:rows.length<after,coverage:projected.coverage,priorPlan}
  if(history.length)narrative.charactersToCheck=history.map(h=>h.name)
  return {narrative,...manuscriptOnly&&{manuscript_only:true},...history.length?{characterHistory:history}:{},through_chapter:after,chapters,records:projected.records,
    ...reviewed&&{reviewed:reviewed.items},contextReceipt:reviewed?
      [...projected.receipt,...reviewed.receipt.map(row=>({...row,reviewed:true}))]:projected.receipt}
}

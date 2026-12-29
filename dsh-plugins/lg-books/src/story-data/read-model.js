import {storyRecordSection} from './labels.js'
import {openBook} from '../read.js'
import {readStoryData,selectStoryRecords,activeStoryRecord} from './store.js'
import {readStoryTime,storyTimeFromSelection} from './queries.js'
import {eventOverview} from './temporal.js'
import {digest,VERSION} from './validate.js'
export const READ_API='lg.story-data.read.v1'
export function sourceRevision(book){
 const exists=book.db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get()
 return digest({book_id:book.project.project_id,records:exists?book.db.prepare('SELECT * FROM lg_story_data_records ORDER BY id').all():[],
  documents:book.db.prepare('SELECT d.id,d.title,d.kind,d.parent_id,d.sequence,d.state,d.active_version_id,v.state AS version_state,v.content FROM documents d LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id ORDER BY d.id').all().map(({content,...d})=>({...d,content_hash:digest(content??'')}))})
}
function envelope(book,value,revision=sourceRevision(book)){return {...value,api_version:READ_API,data_revision:revision,book_id:book.project.project_id}}
export function readStoryPage(directory,options={}){
 const book=openBook(directory)
 try{return envelope(book,{directory:{},entities:[],offset:0,limit:options.limit??50,...readStoryData(directory,options,book)})}finally{book.close()}
}
export function readStoryTimeline(directory,options={}){
 const book=openBook(directory)
 try{return envelope(book,readStoryTime(directory,options,book))}finally{book.close()}
}
function readView(directory,options={},snapshot,includeSnapshot){
 if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!['through_chapter','confirmed_only','active_only'].includes(k)))throw Error('资料概览仅接受阅读范围、确认状态和有效性筛选')
 const book=snapshot??openBook(directory)
 try{
  const selection=selectStoryRecords(book,options)
  const {records}=selection
  if(includeSnapshot&&records.length>5000)throw Error('资料快照超过 5000 条，请缩小范围')
  // Timeline warnings and revision include excluded heads even for active-only cards.
  const timeSelection=options.active_only?selectStoryRecords(book,{...options,active_only:false}):selection
  const timeline=includeSnapshot?storyTimeFromSelection(timeSelection,{include_candidates:!options.confirmed_only}):null
  const {unplaced,limit}=timeline?.timeline??eventOverview(timeSelection.records.filter(activeStoryRecord),timeSelection.total)
  const overview=buildOverview(book,selection,options.through_chapter,unplaced,options.active_only?timeSelection.records:null)
  if(limit)overview.capabilities.timeline_limit=limit
  book.verify()
  if(!includeSnapshot)return overview
  return {overview,records,timeline:envelope(book,timeline,overview.data_revision),sections:sectionIds(records)}
 }finally{if(!snapshot)book.close()}
}

// Author directory only. A name can look unique after an older source is
// edited. Return IDs already visible in this view, never the hidden names,
// aliases, counts, quotes or identifiers of the superseded records.
function characterNameReview(rows,people){
 const normalize=s=>s.normalize('NFKC').trim().toLocaleLowerCase()
 const terms=({payload})=>[payload.name,...payload.aliases??[]].map(normalize).filter(Boolean)
 const altered=new Set()
 for(const r of rows){
  if(r.type!=='entity'||r.payload.entity_kind!=='character'||r.freshness!=='stale'||
   !['candidate','confirmed'].includes(r.approval))continue
  for(const term of terms(r))altered.add(term)
 }
 if(altered.size)return {visible_matches:people.filter(p=>terms(p).some(t=>altered.has(t))).map(p=>p.id)}
}
function buildOverview(book,page,throughChapter,unplaced,allRows){
  const {records}=page
  const valid=records.filter(activeStoryRecord)
  const people=valid.filter(r=>r.type==='entity'&&r.payload.entity_kind==='character')
  const names=new Map()
  for(const r of people){const name=r.payload.name.normalize('NFKC').trim();const ids=names.get(name)??[];ids.push(r.id);names.set(name,ids)}
  const roles=valid.filter(r=>r.type==='role_assignment')
  const rated=new Set(roles.map(r=>r.payload.subject))
  const byChapter=new Map()
  for(const r of records)for(const n of r.display?.source_chapters??[]){const id=page.chapters[n-1]?.id;if(id===undefined)continue;const ids=byChapter.get(id)??new Set();ids.add(r.id);byChapter.set(id,ids)}
  const sources=page.chapters.slice(0,throughChapter).map((c,i)=>({id:c.id,title:c.title,sequence:i+1,version_id:c.active_version_id,record_count:byChapter.get(c.id)?.size??0,status:byChapter.has(c.id)?'registered':'unreviewed'}))
  const quality={candidate:records.filter(r=>r.approval==='candidate').length,confirmed:records.filter(r=>r.approval==='confirmed').length,
   source_issues:records.filter(r=>r.freshness!=='current').map(r=>r.id),dependency_issues:records.filter(r=>r.related_changed.length).map(r=>r.id),
   unplaced_events:unplaced,unknown_state_time:valid.filter(r=>r.type==='state'&&r.story_time.kind==='unknown').map(r=>r.id),
   unrated_characters:people.filter(p=>!rated.has(p.id)).map(p=>p.id),
   scoped_roles:roles.filter(r=>r.scope.kind!=='book'||r.story_time.kind!=='all').map(r=>r.id),
   possible_duplicates:[...names].filter(([,ids])=>ids.length>1).map(([name,ids])=>({name,ids,decision:'unresolved'}))}
  const nameReview=allRows&&characterNameReview(allRows,people)
  if(nameReview)quality.character_name_review=nameReview
  const coverage={chapters:sources,registered_chapters:sources.filter(c=>c.status==='registered').length,total_chapters:sources.length,
   note:'已登记来源不代表提取完整或作者确认；正文顺序不等于故事发生顺序。'}
  return envelope(book,{contract:VERSION,counts:page.counts,entities:page.entities??[],chapters:page.chapters,total:records.length,coverage,quality,
   limits:{records:5000,events:500},capabilities:{evidence:true,history:true,partial_timeline:true,event_state:true,scoped_roles:true,canonical_entity_merge:false,automatic_fact_acceptance:false}})
}

function sectionIds(records){
  const sections={people:[],plot:[],world:[]}
  for(const r of records)sections[storyRecordSection(r.type,r.payload.entity_kind)]?.push(r.id)
  return sections
}
export const readStoryOverview=(directory,options)=>readView(directory,options,null,false)
export const collectStoryView=(directory,options={},snapshot=null)=>readView(directory,options,snapshot,true)

import {selectStoryRecords,activeStoryRecord,characterInputs} from './store.js'
import {openBook} from '../read.js'
import {timelineView,characterAt} from './temporal.js'
import {digest,references} from './validate.js'
import {sortStoryRecords,storyDirectory} from './presentation.js'

// Author-facing query. Runtime identity/capability checks belong to the caller.
// Character contexts receive only the filtered knowledge projection in lg-context.
export function readStoryTime(directory,options={},snapshot=null) {
 const allowed=['subject','event','phase','through_chapter','include_candidates']
 if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!allowed.includes(k)))throw Error('未知故事时间参数')
 for(const key of ['subject','event'])if(options[key]!==undefined&&(typeof options[key]!=='string'||!/^[A-Za-z][A-Za-z0-9:_-]{0,119}$/u.test(options[key])))throw Error('故事对象标识无效')
 if(options.phase!==undefined&&!['before','after'].includes(options.phase))throw Error('请选择事件之前或之后')
 if(options.include_candidates!==undefined&&typeof options.include_candidates!=='boolean')throw Error('候选筛选参数无效')
 const book=snapshot??openBook(directory)
 try {
  const selection=selectStoryRecords(book,{through_chapter:options.through_chapter,confirmed_only:!options.include_candidates})
  book.verify()
  return storyTimeFromSelection(selection,options)
 }finally{if(!snapshot)book.close()}
}

export function activeTimeRecords(selection){
 if(selection.total>5000)throw Error('故事时间查询超过 5000 条；请缩小阅读范围')
 return selection.records.filter(activeStoryRecord)
}

// Author lookup only. Changed editions may block an ambiguous name. They are
// never narrative context. Expose no quotes, prose, claims or dependency IDs.
export function readCharacterIndex(directory,through_chapter,{reviewPositions=false}={}){
 if(typeof reviewPositions!=='boolean')throw Error('人物原文位置选项无效')
 if(!Number.isSafeInteger(through_chapter)||through_chapter<1)throw Error('人物索引需要阅读范围')
 const book=openBook(directory)
 try{
  const selection=selectStoryRecords(book,{through_chapter,type:'entity',entity_kind:'character'})
  if(selection.total>5000)throw Error('人物索引超过 5000 条，请缩小阅读范围')
  const rows=selection.records.filter(r=>activeStoryRecord(r)||
   (r.freshness==='stale'&&['candidate','confirmed'].includes(r.approval)))
   .map(({id,type,payload,approval,freshness,evidence})=>({
    id,type,approval,freshness,
    payload:{entity_kind:payload.entity_kind,name:payload.name,aliases:payload.aliases??[]},
    evidence:evidence.map(({document_id,version_id,paragraph})=>({document_id,version_id,
      ...reviewPositions&&freshness==='stale'&&{paragraph}}))
   }))
  book.verify()
  return rows
 }finally{book.close()}
}

// The author lookup compares every eligible title, including names below the
// display page. A name index does not build the bounded time graph or pass
// through manuscript text, extracted claims, plans or dependency details.
export function readSummaryIndex(directory,through_chapter,eventPositions=false){
 if(!Number.isSafeInteger(through_chapter)||through_chapter<1)throw Error('摘要索引需要阅读范围')
 const book=openBook(directory)
 try{
  const selection=selectStoryRecords(book,{through_chapter,active_only:true})
  const rows=selection.records
   .filter(r=>r.evidence.length&&(['event','thread','scene','world_rule'].includes(r.type)||
    (r.type==='entity'&&r.payload.entity_kind!=='character')))
   .map(({id,type,title,payload,approval,freshness,evidence})=>({
    id,type,title,approval,freshness,
    ...type==='entity'&&{payload:{entity_kind:payload.entity_kind,name:payload.name,aliases:payload.aliases??[]}},
    evidence:evidence.map(({document_id,version_id,paragraph})=>({document_id,version_id,
      ...eventPositions===true&&type==='event'&&{paragraph}}))
   }))
  book.verify()
  return rows
 }finally{book.close()}
}

// A selected-chapter task needs the complete records supported inside those
// documents. Apply its cap to the selection, not to the rest of the book.
export function readChapterRecords(directory,through_chapter,documents){
 if(!Number.isSafeInteger(through_chapter)||through_chapter<1)throw Error('选章需要阅读范围')
 if(!Array.isArray(documents)||!documents.length||documents.some(id=>!Number.isSafeInteger(id)||id<1))
  throw Error('选章需要正文来源')
 const book=openBook(directory)
 try{
  const {records}=selectStoryRecords(book,{through_chapter,active_only:true},new Set(documents))
  book.verify()
  return records
 }finally{book.close()}
}

function dependencyIds(r){
 return [...new Set(references(r).map(([id])=>id).filter(id=>id!==r.id))].sort()
}

// Host-only author index. Keep every active dependency within the cutoff so
// the planner can reject incomplete chains before ranking and budgeting.
// Never construct a whole-book timeline or forward raw quotations.
export function readPlanningIndex(directory,through_chapter){
 if(!Number.isSafeInteger(through_chapter)||through_chapter<1)throw Error('续写索引需要阅读范围')
 const book=openBook(directory)
 try{
  const {records}=selectStoryRecords(book,{through_chapter,active_only:true},undefined,{planning:true})
  const rows=records.map(r=>({
   id:r.id,type:r.type,revision:r.revision,approval:r.approval,freshness:r.freshness,
   title:r.title,summary:r.summary,basis:r.basis,payload:r.payload,
   ...r.story_time&&{story_time:{kind:r.story_time.kind}},
   dependencies:dependencyIds(r),
   evidence:r.evidence.map(({document_id,version_id,paragraph})=>({document_id,version_id,paragraph}))
  }))
  book.verify()
  return rows
 }finally{book.close()}
}

// Legacy full-record reads retain the original size guard.
// Keep the original evidence cut-off and never resolve a missing edge against
// the book's current head (which might live after the reading boundary).
export function readNarrativeRecords(directory,through_chapter){
 const book=openBook(directory)
 try {
  const selection=selectStoryRecords(book,{through_chapter})
  const records=activeTimeRecords(selection).map(r=>({
   ...r,dependencies:dependencyIds(r)
  }))
  book.verify()
  return records
 }finally{book.close()}
}

// Names and event labels are author controls, never a prompt for an actor.
export function perspectiveMenu(directory,through_chapter){
 const book=openBook(directory)
 try{
  const selection=selectStoryRecords(book,{through_chapter,confirmed_only:true})
  const rows=characterInputs(activeTimeRecords(selection))
  const chapters=selection.chapters.length
  book.verify()
  return {chapters,through_chapter:through_chapter??chapters,
    people:rows.filter(r=>r.type==='entity'&&r.payload.entity_kind==='character').map(r=>({id:r.id,name:r.payload.name})),
    events:rows.filter(r=>r.type==='event').map(r=>({id:r.id,title:r.title}))}
 }finally{book.close()}
}

// Restricted view for a NEW, history-free request. Never hand the story-time
// query, display titles, entity ids, evidence, notes or a chapter to the model.
// In particular, a revelation about a belief must not overwrite that belief.
export function readPerspective(directory,options){
 const reader=options?.audience==='reader'
 const allowed=reader?['audience','through_chapter']:['audience','through_chapter','subject','event','phase']
 if(!options||(!reader&&options.audience!=='character')||Object.keys(options).some(k=>!allowed.includes(k))||
   !Number.isSafeInteger(options.through_chapter)||options.through_chapter<1)throw Error('受限视图需要明确的角色和阅读边界')
 if(!reader&&(!options.subject||!options.event||!['before','after'].includes(options.phase)))throw Error('人物视图需要人物、事件及事件前后')
 const book=openBook(directory)
 try{
  const selected=selectStoryRecords(book,{through_chapter:options.through_chapter,confirmed_only:true})
  const active=activeTimeRecords(selected)
  const records=reader?active:characterInputs(active)
  const seen=new Map(records.map(r=>[r.id,r]))
  const valid=r=>r?.approval==='confirmed'&&r.evidence.length>0&&r.evidence.every(e=>e.version_id!=null)
  const view=reader?null:characterAt(records,options)
  const conflicts=new Set(view?.conflicts.flatMap(c=>c.records).filter(id=>seen.get(id)?.type==='knowledge'))
  if(!reader&&(!valid(seen.get(options.subject))||!valid(seen.get(options.event))))throw Error('人物或事件缺少已确认正文依据')
  const rows=(reader?records:view.certain).filter(r=>valid(r)&&!conflicts.has(r.id)&&
   (reader?r.type==='revelation':r.type==='knowledge'&&r.payload.holder===options.subject))
  const items=[],sources=[]
  let withheld=0
  for(const row of rows.sort((a,b)=>a.id.localeCompare(b.id))){
   const p=row.payload
   const value=reader?{proposition:p.proposition,presentation:p.presentation}:{proposition:p.proposition,stance:p.stance}
   if(Buffer.byteLength(JSON.stringify([...items,value]))>4096){withheld++;continue}
   items.push(value)
   sources.push({id:row.id,revision:row.revision})
  }
  const payload={audience:options.audience,items}
  const receipt={book:selected.book_id,options:{...options},sources,projection:digest(payload),withheld}
  if(!reader)receipt.uncertain=view.uncertain.filter(r=>r.type==='knowledge').length
  if(!reader)Object.assign(receipt,{identity:seen.get(options.subject).revision,anchor:seen.get(options.event).revision})
  book.verify()
  return {payload,receipt,fingerprint:digest(receipt),withheld,conflicts:conflicts.size}
 }finally{book.close()}
}

export function storyTimeFromSelection(selection,options){
 const {records:raw,chapters}=selection
 const active=activeTimeRecords(selection)
 const records=options.subject&&options.event&&!options.include_candidates?characterInputs(active):active
 const entities=sortStoryRecords(records.filter(r=>r.type==='entity'),'recommended','entity').map(r=>({id:r.id,name:r.payload.name,kind:r.payload.entity_kind}))
 const events=records.filter(r=>r.type==='event').map(r=>({id:r.id,title:r.title}))
 if(options.subject&&!entities.some(e=>e.id===options.subject&&e.kind==='character'))throw Error('人物不在当前有效资料范围内')
 if(options.event&&!events.some(e=>e.id===options.event))throw Error('事件不在当前有效资料范围内')
 const timeline=timelineView(records)
 const character=options.subject&&options.event?characterAt(records,{subject:options.subject,event:options.event,phase:options.phase??'after'}):null
 if(raw.length!==records.length)timeline.warnings.push('已排除来源失效、关联变化或被撤回的记录。')
 return {timeline,character,entities,events,records,chapters,
  directory:storyDirectory(records,r=>options.through_chapter&&r.type==='knowledge'?r.display.title:r.title),revision:digest(raw),
  coverage_notice:'仅依据当前有效记录计算。组内未确定先后的事件不代表同时发生；未登记不代表不存在。'+(options.include_candidates?'包含未确认候选，仅供作者审阅。':'仅使用作者已确认记录。')}
}

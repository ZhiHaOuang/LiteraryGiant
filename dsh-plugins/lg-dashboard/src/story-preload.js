import {createContext} from 'react'
import {characterLabeler} from './story-fields.js'
import {requestStory} from './story-read.js'
import {temporalOptions} from './temporal-view-model.js'
import {postJSON} from '../../shared/client-api.js'

export const StoryPages=createContext(null)
export const plotRequest=path=>({action:'story-time',path,options:temporalOptions({includeCandidates:true})})
export const outlineRequest=(path,section='world',id,offset=0,otherModules=false)=>({
 action:'main',path,options:{section,id,offset,limit:12,...otherModules&&{other_modules:'extensions'}},
})

// A cutoff is a manuscript position, not story time. Keep a stable document
// ID in the UI and verify that this reply still describes the same edition.
export async function readMaterialOverview(path,book,through,read,signal){
 const n=Number(through)
 if(!Number.isSafeInteger(n)||n<1||!book?.chapters[n-1])throw Error('所选截止章已不可用。')
 const page=await read({action:'story-overview',path,options:{active_only:true,through_chapter:n}},signal)
 if(page.book_id!==book.book_id||page.data_revision!==book.data_revision||
  page.coverage?.chapters?.length!==n||page.coverage.chapters[n-1].id!==book.chapters[n-1].id)
  throw Error('章节或资料版本已变化，请重新选择截止章。')
 return page
}

export async function readOutline(input,signal){
 const response=await postJSON('outline',input,signal)
 if(response.status===404)throw Error('读取已审查摘要需要启用 Story Data 插件。')
 const {ok,value,error}=await response.json()
 if(!ok||!response.ok)throw Error(error||'读取 Main 失败')
 if(value?.api_version!=='lg.outline.read.v1'||!Array.isArray(value.items)
  ||!Number.isSafeInteger(value.total)||value.offset!==input.options.offset||!value.items.every(item=>
   input.options.directory_only?typeof item?.id==='string'&&typeof item.title==='string'&&Array.isArray(item.modules)&&item.modules.every(m=>typeof m==='string'):
   typeof item?.title==='string'&&typeof item.text==='string'&&Array.isArray(item.related)
   &&item.related.every(target=>typeof target?.id==='string'&&typeof target.title==='string')))
  throw Error('Main 读取接口版本或格式不匹配')
 return value
}

// Only the author gallery gets these card identities. Never feed a Main
// placeholder into an extraction, source-version or timeline response.
export async function readPeopleDirectory(path,overview,read,signal,retry=true){
 const modules=new Map(),rows=new Map(),titles=new Map()
 const active=new Set(overview.entities.map(e=>e.id))
 let total,revision
 do{
  const options={section:'people',offset:modules.size,limit:100,directory_only:true}
  let page
  try{page=await read({action:'main',path,options},signal)}
  catch(error){
   if(!modules.size&&/Main 仅支持作者当前视图|需要启用 Story Data 插件/u.test(error.message))return null
   throw error
  }
  signal.throwIfAborted()
  if(page.book_id!==overview.book_id||page.offset!==modules.size)throw Error('人物档案目录已变化，请重新读取。')
  if(!modules.size){
   total=page.total
   revision=page.directory_revision
   if(total>options.limit&&!Number.isSafeInteger(revision))throw Error('分页人物目录需要更新 Story Data 插件。')
  }else if(revision!==page.directory_revision){
   if(retry)return readPeopleDirectory(path,overview,read,signal,false)
   throw Error('人物档案目录已变化，请重新读取。')
  }
  if(total!==page.total
   ||page.items.length!==Math.min(options.limit,total-page.offset))throw Error('人物档案目录已变化，请重新读取。')
  for(const item of page.items){
   if(modules.has(item.id))throw Error('人物档案目录重复，请重新读取。')
   modules.set(item.id,item.modules)
   titles.set(item.id,item.title)
   if(!active.has(item.id))rows.set(item.id,{id:item.id,mainOnly:true,payload:{name:item.title}})
  }
 }while(modules.size<total)
 if(!modules.size)return null
 const entities=[...overview.entities,...Array.from(rows.values(),r=>({kind:'character',id:r.id,name:r.payload.name}))]
 return {book_id:overview.book_id,data_revision:overview.data_revision,modules,rows,titles,entities,
  chapterIds:overview.chapters?.map(c=>c.id),
  mixed:rows.size>0&&overview.entities.some(e=>e.kind==='character')}
}

const compareName=new Intl.Collator('zh-CN',{numeric:true}).compare
// Search display names across both sources. Do not turn a Main-only card into
// an extracted entity or index profile contents (including private aliases).
export function findPeople(overview,directory,query){
 const fold=s=>s.normalize('NFKC').trim().toLocaleLowerCase()
 const key=fold(query)
 if(!key||!overview)return []
 const entities=directory?.entities??overview.entities
 const label=characterLabeler(entities),matches=[]
 const pending=overview.quality?.character_name_review?.visible_matches
 const review=new Set(Array.isArray(pending)?pending:[])
 for(const {kind,id,name,aliases=[]} of entities){
  if(kind!=='character'||!name)continue
  const title=directory?.titles?.get(id)
  let score=6,matched
  for(const value of [name,title,...aliases]){
   if(!value)continue
   const term=fold(value)
   const rank=(term===key?0:term.startsWith(key)?2:term.includes(key)?4:6)+(value===name?0:1)
   if(rank<score){score=rank;matched=value}
  }
  if(matched)matches.push({id,label:label(id,name),score,...review.has(id)&&{nameReview:true},
    alternate:matched!==name?matched:undefined,
    source:directory?.rows.has(id)?'main':directory?.modules.has(id)?'both':'active'})
 }
 return matches.sort((a,b)=>a.score-b.score||compareName(a.label,b.label)||a.id.localeCompare(b.id))
}

export async function readPersonMatch(path,id,overview,pages,signal){
 signal.throwIfAborted()
 const directory=pages.directory
 if(directory&&(directory.book_id!==overview.book_id||directory.data_revision!==overview.data_revision))
  throw Error('人物目录已变化，请重新查找。')
 const row=directory?.rows.get(id)
 if(row)return row
 const value=await pages.read({action:'story-data',path,options:{id,active_only:true,type:'entity',entity_kind:'character',limit:1}},signal)
 signal.throwIfAborted()
 const person=value.records[0]
 if(value.book_id!==overview.book_id||value.data_revision!==overview.data_revision||
   value.records.length!==1||person?.id!==id||person.payload?.entity_kind!=='character')
  throw Error('人物资料已变化，请重新查找。')
 return person
}

export function directoryPage(directory,{limit,offset,sort}){
 const {book_id,data_revision,entities,rows}=directory
 const all=Array.from(rows.values())
 if(sort==='name')all.sort((a,b)=>compareName(a.payload.name,b.payload.name)||a.id.localeCompare(b.id))
 return {book_id,data_revision,limit,offset,sort,entities,total:all.length,records:all.slice(offset,offset+limit),mainOnly:true}
}

// A book can have hundreds of unrelated profile fields. Only the current
// relation modules are needed. Older hosts support unfiltered people pages.
async function readBonds(path,outline,signal){
 const byPerson=new Map()
 let offset=0,first,filtered=true
 do{
  const options={section:'people',offset,limit:100,...filtered&&{relations_only:true}}
  let page
  try{page=await outline({action:'main',path,options},signal)}
  catch(e){
   if(!offset&&filtered&&e.message.includes('Main 仅支持作者当前视图')){filtered=false;continue}
   throw e
  }
  signal.throwIfAborted()
  first??=page
  if(page.book_id!==first.book_id||page.total!==first.total||offset!==page.offset)
   throw Error('人物登记已变化，请重新读取。')
  for(const item of page.items){
   if(item.module==='core@2.relation'||(item.module==='core@1.relationships'&&!byPerson.has(item.id)))byPerson.set(item.id,item)
  }
  offset+=page.items.length
  if(offset>=page.total)return {book_id:first.book_id,items:[...byPerson.values()]}
  if(!page.items.length)throw Error('人物登记读取不完整。')
 }while(true)
}

// Only the landing pages survive navigation. Never keep a search, detail or arbitrary page.
function slot({action,options:o}){
 if(action==='story-overview'&&o.active_only&&!o.through_chapter&&!o.confirmed_only)return 'overview'
 if(action==='story-time'&&!o.subject&&!o.event&&!o.through_chapter)return 'plot'
 if(action==='main'&&o.section==='world'&&!o.id&&!o.offset&&!o.other_modules)return 'outline'
 if(action!=='story-data'||o.offset||o.query||o.through_chapter||o.source_chapter||o.id)return
 if(o.type==='entity'&&o.entity_kind==='character')return 'people'
 if(o.type==='event'&&o.active_only&&!o.participant&&!o.subject&&o.sort==='recommended')return 'plot-list'
 if(o.type==='world_rule'&&!o.reader_visibility&&o.sort==='recommended')return 'world'
}

// A single book owns its preloads. Switching tabs detaches a consumer without
// aborting a shared read. Closing the book cancels all outstanding preloads.
export function createStoryPages(path,{story=requestStory,outline=readOutline}={}){
 const entries=new Map()
 let controller=new AbortController(),bonds,revision,announced,sequence=0,latest=0
 const keyOf=({action,path,options})=>JSON.stringify([action,path,options],Object.keys(options).sort())
 function find(input){
  const entry=entries.get(slot(input))
  return entry?.key===keyOf(input)?entry:undefined
 }
 async function fetchPage(input,signal,retry=true){
  if(input.action==='main'){
   const value=await outline(input,signal)
   signal.throwIfAborted()
   return value
  }
  const started=++sequence
  const value=await story(input,signal)
  signal.throwIfAborted()
  const version=value.book_id+'/'+value.data_revision
  if(started<latest&&version!==revision){
   if(retry)return fetchPage(input,signal,false)
   throw Error('故事资料已更新，请重试。')
  }
  if(revision&&revision!==version){
   bonds=undefined
   for(const [name,entry] of entries){
    if(entry.pending)entry.value=undefined
    else entries.delete(name)
   }
  }
  revision=version
  latest=Math.max(started,latest)
  return value
 }
 function read(input,signal=controller.signal){
  if(input.path!==path)throw Error('故事资料与当前作品不匹配。')
  const name=slot(input)
  if(!name)return fetchPage(input,AbortSignal.any([signal,controller.signal]))
  const hit=find(input)
  if(hit)return hit.pending??Promise.resolve(hit.value)
  const entry={key:keyOf(input)}
  entries.set(name,entry)
  entry.pending=fetchPage(input,controller.signal).then(value=>{
   entry.pending=null
   entry.value=value
   return value
  },error=>{
   if(entries.get(name)===entry)entries.delete(name)
   throw error
  })
  return entry.pending
 }
 function prime(limit,peopleLimit=limit,sort='importance'){
  const people={action:'story-data',path,options:{active_only:true,type:'entity',entity_kind:'character',sort,limit:peopleLimit,offset:0}}
  const rules={action:'story-data',path,options:{active_only:true,type:'world_rule',sort:'recommended',limit,offset:0}}
  // Avoid a speculative full graph when the overview already knows it
  // exceeds the query budget. Do not revive a cancelled book on resolution.
  const entry=entries.get('overview')
  const first=value=>read(value?.capabilities?.timeline_limit
   ?{action:'story-data',path,options:{active_only:true,type:'event',sort:'recommended',limit,offset:0}}
   :plotRequest(path))
  const plot=entry?.pending?entry.pending.then(value=>entries.get('overview')===entry&&first(value)):first(entry?.value)
  return Promise.allSettled([read(people),plot,read(rules),read(outlineRequest(path))])
 }
 function relations(){
  if(!bonds){
   const job=readBonds(path,outline,controller.signal)
   bonds=job
   job.catch(()=>{if(bonds===job)bonds=undefined})
  }
  return bonds
 }
 function clear(){
  controller.abort()
  controller=new AbortController()
  bonds=undefined
  entries.clear()
  revision=undefined
  announced=undefined
 }
 // The first snapshot also fences reads started before the watch was connected.
 // A later ordinary read can discover a new revision before its notification.
 function update({book_id,data_revision,outline_revision}){
  const version=book_id+'/'+data_revision
  const changed=Boolean((revision&&revision!==version)||(announced&&announced.version!==version))
  const mainChanged=Boolean(announced&&announced.outline!==outline_revision)
  if(revision&&revision!==version)clear()
  else if(mainChanged){entries.delete('outline');bonds=undefined}
  if(!revision){revision=version;latest=++sequence}
  announced={version,outline:outline_revision}
  return changed||mainChanged
 }
  return {prime,read,relations,peek:input=>find(input)?.value,clear,update}
}

import {createContext} from 'react'
import {requestStory} from './story-read.js'
import {temporalOptions} from './temporal-view-model.js'
import {postJSON} from '../../shared/client-api.js'

export const StoryPages=createContext(null)
export const plotRequest=path=>({action:'story-time',path,options:temporalOptions({includeCandidates:true})})
export const outlineRequest=(path,section='world',id,offset=0,otherModules=false)=>({
 action:'main',path,options:{section,id,offset,limit:12,...otherModules&&{other_modules:'extensions'}},
})

export async function readOutline(input,signal){
 const response=await postJSON('outline',input,signal)
 if(response.status===404)throw Error('读取已审查摘要需要启用 Story Data 插件。')
 const {ok,value,error}=await response.json()
 if(!ok||!response.ok)throw Error(error||'读取 Main 失败')
 if(value?.api_version!=='lg.outline.read.v1'||!Array.isArray(value.items)
  ||!Number.isSafeInteger(value.total)||value.offset!==input.options.offset||!value.items.every(item=>
   typeof item?.title==='string'&&typeof item.text==='string'&&Array.isArray(item.related)
   &&item.related.every(target=>typeof target?.id==='string'&&typeof target.title==='string')))
  throw Error('Main 读取接口版本或格式不匹配')
 return value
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
 if(action!=='story-data'||o.offset||o.query||o.through_chapter||o.id)return
 if(o.type==='entity'&&o.entity_kind==='character')return 'people'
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
  return Promise.allSettled([read(people),read(plotRequest(path)),read(rules),read(outlineRequest(path))])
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

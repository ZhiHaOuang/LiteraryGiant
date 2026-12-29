import React,{useContext,useEffect,useMemo,useRef,useState} from 'react'
import {requestStory,linkedRecordKey,shouldRestartStoryPage,withCharacterPortraits} from './story-read.js'
import {StoryRecord} from './story-record.jsx'
import {CollectionFrame} from './card-collection.jsx'
import {EntryLoading,StorySlide,useStoryReady} from './story-slide.jsx'
import {directoryPage,StoryPages} from './story-preload.js'
import {PeopleCollection} from './people-collection.jsx'
import {useCollectionLayout} from './use-collection-layout.js'
import {MaterialCollection} from './material-collection.jsx'
import {DossierBack} from './dossier-reader.jsx'
import {CharacterMain} from './character-main.jsx'
import {StoryTabs} from './story-tabs.jsx'
import {sourceOptions,checkSourcePage,sourceStatus} from './story-sections-data.js'
import {evidenceLabel} from './story-fields.js'
import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}

export function SourceVersions({path,book}){
 const [mode,setMode]=useState('confirmed'),[id,select]=useState('')
 const [query,search]=useState(''),[type,filter]=useState('')
 const stamp=useContext(StoryPages)?.stamp
 const options=sourceOptions(mode,{id,type,query})
 const empty=mode==='confirmed'?'没有匹配的作者确认版。已撤回的记录仅保留在修订中。':'没有匹配的提取记录。'
 return <section className="lgd-story-data" aria-label="全书提取资料版本">
  <div className="lgd-section-controls">
   <StoryTabs label="提取资料版本" value={mode} onChange={setMode}
    items={[['confirmed','作者确认版'],['latest','最新修订（含候选）']]}/>
   {id&&<button type="button" onClick={()=>select('')}>返回来源列表</button>}
  </div>
  {id?<p className="lgd-muted lgd-record-values">记录编号 <span>{id}</span></p>:
   <form className="lgd-story-search" onSubmit={e=>{e.preventDefault();search(e.currentTarget.elements.query.value.trim())}}>
    <select aria-label="提取资料类型" value={type} onChange={e=>filter(e.target.value)}>
     <option value="">全书提取资料</option>
     {Object.entries(catalog).map(([key,row])=><option value={key} key={key}>{row.label}</option>)}
    </select>
    <input type="search" name="query" aria-label="检索提取资料" placeholder="标题、内容或编号" defaultValue={query} maxLength={200}
     onChange={e=>{if(!e.target.value)search('')}}/>
    <button type="submit">检索</button>
   </form>}
  <StoryBrowser key={JSON.stringify([options,stamp?.data_revision,book])} path={path} empty={empty}
   options={options} sources={{select,book:stamp?.book_id??book}}/>
 </section>
}

function LinkedRecord({path,through,section,personField,source,id,tabs,onReference,onBack,backLabel}){
 const pages=useContext(StoryPages)
 const listed=source?.records.find(r=>r.id===id)
 // A resize can move this record off the list page. Its dossier (including
 // reader position) can stay mounted while the same directory contains it.
 const [opened,remember]=useState(listed)
 const known=listed??(source?.data_revision&&Object.hasOwn(source.directory,id)?opened:undefined)
 useEffect(()=>{if(listed)remember(listed)},[listed])
 const [data,setData]=useState(null),[error,setError]=useState(''),[attempt,retry]=useState(0)
 const result=known?source:data
 const record=known??data?.records[0]
 useStoryReady(Boolean(result||error))
 useEffect(()=>{
  if(known)return
  const controller=new AbortController(),{signal}=controller
  const read=pages?.read??requestStory
  const options={id,active_only:true,...through&&{through_chapter:Number(through)}}
  setError('')
  read({action:'story-data',path,options},signal).then(value=>{if(!signal.aborted)setData(value)})
   .catch(e=>{if(!signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[id,path,through,known,pages,attempt])
 if(!result&&!error)return <EntryLoading/>
 if(!through&&!personField&&!error&&record?.payload.entity_kind==='character')
  return <CharacterMain path={path} person={record} onBack={onBack} backLabel={backLabel}/>
 return <>
  {(personField||!record)&&<DossierBack label={backLabel} onBack={onBack}/>}
  {error?<p role="alert">{error} <button onClick={()=>retry(n=>n+1)}>重试</button></p>:!record?<p className="lgd-section-empty">此范围暂无该资料。</p>:
   <StoryRecord tabs={tabs} through={through} key={record.revision} path={path} section={section} personField={personField} data={result} record={record}
    onReference={onReference} onBack={onBack} backLabel={backLabel}/>}
 </>
}

// Keep the list query, page and sort in its owner. A reference already in the
// result opens synchronously, and following a link never loses the return path.
export function RecordNavigator({path,through,section,personField,source,backLabel,children}){
 const tabs=useRef(new Map())
 const [trail,visit]=useState([]),id=trail.at(-1)
 function follow(next){
  visit(stack=>{
   const index=stack.indexOf(next)
   return index<0?[...stack,next]:stack.slice(0,index+1)
  })
 }
 return <StorySlide route={id?'record/'+id:'list'} order={trail.length} immediate={!id}>
  {id?<LinkedRecord key={linkedRecordKey(source,path,through,section,personField,id)} {...{path,through,section,personField,source,id,tabs}} onReference={follow}
   onBack={()=>visit(stack=>stack.slice(0,-1))} backLabel={trail.length>1?'返回上一级':backLabel}/>:children(follow)}
 </StorySlide>
}

export function StoryBrowser({path,options={},through='',people=false,mainOnly=false,onPerson,peoplePosition,personField,section,view='card',onView,peopleSort,onPeopleSort,empty='此范围尚无记录。',sources,renderPage}){
 const browser=useRef(null),portraitCache=useRef(null)
 const previews=useContext(StoryPages)
 const material=Boolean(section)
 const collection=people||material
 const {layout,reflow,pageSize,ready}=useCollectionLayout(browser,view,collection)
 const [result,setResult]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState('')
 const [query,setQuery]=useState(''),[recordSort,setRecordSort]=useState('recommended')
 const sort=people?peopleSort:recordSort
 const cursor=useRef(null),[notice,setNotice]=useState('')
 const [request,setRequest]=useState(()=>({offset:peoplePosition?.current?.offset??0}))
 const offset=Math.floor(request.offset/pageSize)*pageSize
 const goToOffset=offset=>setRequest({offset})
 function changeSort(value){
  if(value===sort&&!error)return
  if(people)onPeopleSort(value)
  else setRecordSort(value)
  setNotice('');goToOffset(0)
 }
 const signature=JSON.stringify(options)
 // Only pages of the same book, filters and destination may share displayed results.
 const scope=JSON.stringify([path,signature,collection?null:sort,through])
 const key=JSON.stringify([scope,query])
 const input=useMemo(()=>({action:'story-data',path,options:{active_only:true,...JSON.parse(signature),sort,limit:pageSize,offset,
  ...query&&{query},...through&&{through_chapter:Number(through)}}}),[path,signature,sort,pageSize,offset,query,through])
 const keep=collection&&result?.scope===scope&&!error
 const previous=peoplePosition?.current
 const saved=previous?.cache===previews&&previous?.data?.offset===offset&&previous.data.limit===pageSize&&previous.data.sort===sort?previous.data:null
 const data=result?.key===key||keep?result.value:ready&&!result&&!error&&!sources&&!mainOnly?saved??previews?.peek(input):null
 useStoryReady(collection&&!busy&&Boolean(data||error))
 // Keep the current records visible during a resize, within the new page's row budget.
 const records=data?.records
 const visibleRecords=useMemo(()=>collection&&records?.length>layout.pageSize?records.slice(0,layout.pageSize):records,[collection,records,layout.pageSize])
 const shownSize=data?.limit??pageSize,shownPage=data?Math.floor(data.offset/shownSize):0
 const pagingBusy=busy||(collection&&layout.pageSize!==shownSize)
 useEffect(()=>{
  if(personField&&data)browser.current?.closest('.lgd-source-scroll')?.scrollTo({top:0})
 },[personField,data?.offset])
 useEffect(()=>{
  if(!ready||mainOnly&&!previews?.directory)return
  const controller=new AbortController();setBusy(true);setError('')
  if(cursor.current?.key!==key)setNotice('')
  // Source inspection must not reuse or replace the active gallery's cached titles.
  const read=sources?requestStory:previews?.read??requestStory
  const page=mainOnly?Promise.resolve(directoryPage(previews.directory,input.options)):read(input,controller.signal)
  page.then(async value=>{
    if(controller.signal.aborted)return
    if(sources)checkSourcePage(value,input.options,sources.book)
    if(people&&!mainOnly){
     try{value=await withCharacterPortraits(value,input,portraitCache,controller.signal)}
     catch(e){if(!controller.signal.aborted)setError(e.message)}
    }
    if(controller.signal.aborted)return
    const restart=shouldRestartStoryPage(cursor.current,value,key,offset/pageSize)
    cursor.current={key,book_id:value.book_id,api_version:value.api_version,data_revision:value.data_revision}
    if(restart){goToOffset(0);setNotice('资料已更新，已回到第一页。');return}
    setResult({key,scope,value})
   }).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  return()=>controller.abort()
 },[input,previews,request,people,mainOnly,ready,key,scope,offset,pageSize])
 const pages=Math.max(1,Math.ceil((data?.total??0)/shownSize))
 const layoutProps={records:visibleRecords,columns:layout.columns,reflow,view,page:shownPage,pages,
  reading:!error&&(busy||data?.offset!==offset),
  onPageStep:pages>1?step=>{const next=shownPage+step;if(pagingBusy||next<0||next>=pages)return false;goToOffset(next*shownSize);return true}:undefined,
  awaitingResize:data&&layout.pageSize>data.limit&&data.total>data.records.length,
  partialPage:data&&data.offset>0&&data.records.length<data.limit}
 function openPerson(record){
  if(peoplePosition)peoplePosition.current={data,cache:previews,id:record.id,offset:data.offset+data.records.findIndex(r=>r.id===record.id)}
  onPerson(record,data.data_revision)
 }
 useEffect(()=>{
  const previous=peoplePosition?.current
  if(!previous?.id||!visibleRecords?.some(r=>r.id===previous.id))return
  const node=[...browser.current.querySelectorAll('[data-record-id]')].find(n=>n.dataset.recordId===previous.id)
  if(node&&document.activeElement===document.body)node.focus({preventScroll:true})
  if(node)peoplePosition.current={offset:previous.offset}
 },[peoplePosition,visibleRecords])
 function renderList(follow){
  const body=<>
   {material&&<div className="lgd-story-search">
    <input type="search" aria-label="搜索当前资料" placeholder="搜索当前资料" value={query} onChange={e=>{setQuery(e.target.value);goToOffset(0)}}/>
   </div>}
  {notice&&<p className="lgd-muted">{notice}</p>}
  {error&&<p role="alert">{error} <button onClick={()=>goToOffset(offset)}>重试</button></p>}
  {busy&&!data&&(collection?<EntryLoading/>:<p role="status" className="lgd-muted">读取资料…</p>)}
  {data&&!data.total&&<p className="lgd-section-empty">{empty}</p>}
  {sources&&!!visibleRecords?.length&&(options.id?
   <StoryRecord section="source" record={visibleRecords[0]} data={data} path={path}/>:
   <dl className="lgd-data-fields">{visibleRecords.map(r=><React.Fragment key={r.revision}>
    <dt>{catalog[r.type]?.label??r.type}</dt>
    <dd><button type="button" className="lgd-data-link" onClick={()=>sources.select(r.id)}>{r.title}</button>
     <small> {[sourceStatus(r),evidenceLabel(r.display)].filter(Boolean).join(' · ')}</small></dd>
   </React.Fragment>)}</dl>)}
  {collection&&Boolean(visibleRecords?.length)&&(people
   ?<PeopleCollection {...layoutProps} entities={previews?.directory?.entities??data.entities} onPerson={openPerson}/>
   :<MaterialCollection {...layoutProps} directory={data.directory} section={section} onOpen={r=>follow(r.id)}/>)}
   {renderPage&&Boolean(data?.total)&&renderPage({data,onReference:follow,goToOffset,busy:pagingBusy})}
   {personField&&!renderPage&&<div className="lgd-dossier-excerpts">{visibleRecords?.map(r=><StoryRecord key={r.revision}
    personField={personField} through={through} record={r} path={path} data={data} onReference={follow}/>)}</div>}
  {data&&!renderPage&&pages>1&&<nav className="lgd-pager" aria-label="资料分页"><button disabled={pagingBusy||!shownPage} onClick={()=>goToOffset((shownPage-1)*shownSize)}>上一页</button><span aria-live="polite" aria-atomic="true">{shownPage+1} / {pages} · {data.total} 条</span><button disabled={pagingBusy||shownPage+1>=pages} onClick={()=>goToOffset((shownPage+1)*shownSize)}>下一页</button></nav>}
  </>
  return collection?<CollectionFrame noun={people?'人物':section==='plot'?'情节':'环境'} view={view} onView={onView}
   sort={data?.sort??sort} onSort={changeSort} primarySort={people?'importance':'recommended'} primaryLabel={mainOnly?'档案顺序':people?'评级排序':options.type==='entity'?'关联优先':'章节顺序'}
   sortLabel={people?'人物排序':'资料排序'}>{body}</CollectionFrame>:body
 }
 return <div ref={browser} className={'lgd-story-browser'+(people?' lgd-person-browser':'')} aria-busy={busy}>
  {people||sources?renderList():<RecordNavigator path={path} through={through} section={section} personField={personField} source={data}
   backLabel={personField?'返回本栏':section==='world'?'返回环境':'返回情节'}>{renderList}</RecordNavigator>}
 </div>
}

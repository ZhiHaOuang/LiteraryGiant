import React,{useEffect,useMemo,useRef,useState} from 'react'
import {requestStory,shouldRestartStoryPage,withCharacterPortraits} from './story-read.js'
import {StoryRecord} from './story-record.jsx'
import {PeopleCollection} from './people-collection.jsx'
import {useCollectionLayout} from './use-collection-layout.js'
import {MaterialCollection,MaterialTags} from './material-collection.jsx'
import {materialCard} from './material-cards.js'

export function StoryBrowser({path,options={},through='',people=false,onPerson,personAreas,peoplePosition,personField,section,view='card',onView,peopleSort,onPeopleSort,empty='此范围尚无记录。'}){
 const browser=useRef(null),portraitCache=useRef(null),lastOpened=useRef(peoplePosition?.current?.id??'')
 const material=Boolean(section)&&!options.id
 const collection=people||material
 const {layout,reflow,pageSize,ready}=useCollectionLayout(browser,view,collection)
 const [result,setResult]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState('')
 const [query,setQuery]=useState(''),[recordSort,setRecordSort]=useState('recommended'),[expanded,setExpanded]=useState(''),[focus,setFocus]=useState('')
 const sort=people?peopleSort:recordSort
 const cursor=useRef(null),[notice,setNotice]=useState('')
 const [request,setRequest]=useState(()=>({offset:peoplePosition?.current?.offset??0}))
 const offset=focus?0:Math.floor(request.offset/pageSize)*pageSize
 const goToOffset=offset=>setRequest({offset})
 function changeSort(value){
  if(value===sort&&!error)return
  if(people)onPeopleSort(value)
  else setRecordSort(value)
  setNotice('');goToOffset(0)
 }
 const signature=JSON.stringify(options)
 // Only pages of the same book, filters and destination may share displayed results.
 const key=JSON.stringify([path,signature,collection&&!focus?null:sort,focus,focus?'':query,through])
 const data=result?.key===key?result.value:null
 // Keep the current records visible during a resize, within the new page's row budget.
 const records=data?.records
 const visibleRecords=useMemo(()=>collection&&records?.length>layout.pageSize?records.slice(0,layout.pageSize):records,[collection,records,layout.pageSize])
 const shownSize=data?.limit??pageSize,shownPage=data?Math.floor(data.offset/shownSize):0
 const pagingBusy=busy||(collection&&layout.pageSize!==shownSize)
 useEffect(()=>{
  if(!ready)return
  const controller=new AbortController();setBusy(true);setError('')
  const filters=JSON.parse(signature),selection=focus?{id:focus,...filters.confirmed_only!==undefined&&{confirmed_only:filters.confirmed_only}}:filters
  if(cursor.current?.key!==key)setNotice('')
  const input={action:'story-data',path,options:{...selection,sort:focus?'recommended':sort,limit:pageSize,offset,
   ...query&&!focus&&{query},...through&&{through_chapter:Number(through)}}}
  requestStory(input,controller.signal).then(async value=>{
    if(controller.signal.aborted)return
    if(people&&!focus){
     try{value=await withCharacterPortraits(value,input,portraitCache,controller.signal)}
     catch(e){if(!controller.signal.aborted)setError(e.message)}
    }
    if(controller.signal.aborted)return
    const restart=shouldRestartStoryPage(cursor.current,value,key,offset/pageSize)
    cursor.current={key,book_id:value.book_id,api_version:value.api_version,data_revision:value.data_revision}
    if(restart){goToOffset(0);setNotice('资料已更新，已回到第一页。');return}
    setResult({key,value})
    setExpanded((focus||selection.id)?(value.records[0]?.id??''):'')
   }).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  return()=>controller.abort()
 },[path,signature,through,query,sort,request,focus,pageSize,people,ready])
 const pages=Math.max(1,Math.ceil((data?.total??0)/shownSize))
 const layoutProps={initialSelected:lastOpened.current,records:visibleRecords,columns:layout.columns,reflow,view,onView,
  awaitingResize:data&&layout.pageSize>data.limit&&data.total>data.records.length,
  partialPage:data&&data.offset>0&&data.records.length<data.limit}
 const sortControls=<div className="lgd-segment" role="group" aria-label="资料排序">
  <button aria-pressed={(data?.sort??sort)==='recommended'} onClick={()=>changeSort('recommended')}>{options.type==='entity'?'关联优先':'章节顺序'}</button>
  <button aria-pressed={(data?.sort??sort)==='name'} onClick={()=>changeSort('name')}>A-Z</button>
 </div>
 function openPerson(record,tab){
  if(peoplePosition)peoplePosition.current={id:record.id,offset:data.offset+data.records.findIndex(r=>r.id===record.id)}
  onPerson(record,tab)
 }
 const group=r=>r.display?.source?.chapter_title??'未定位章节'
 return <div ref={browser} className={'lgd-story-browser'+(people?' lgd-person-browser':'')} aria-busy={busy}>
  {focus?<div className="lgd-reference-heading"><button onClick={()=>setFocus('')}>{personField?'‹ 返回本栏':'‹ 返回当前列表'}</button><span>{!material&&'关联资料：'}{data?.directory[focus]?.title??'读取中'}</span></div>:!people&&!options.id&&(!personField||query||data?.total>pageSize)&&<div className="lgd-story-search">
   <input type="search" aria-label="搜索当前资料" placeholder="搜索当前资料" value={query} onChange={e=>{setQuery(e.target.value);goToOffset(0)}}/>
   {!material&&<select aria-label="当前资料排序" value={sort} onChange={e=>changeSort(e.target.value)}><option value="recommended">章节顺序</option><option value="name">名称顺序</option></select>}
  </div>}
  {notice&&<p className="lgd-muted">{notice}</p>}
  {error&&<p role="alert">{error} <button onClick={()=>goToOffset(offset)}>重试</button></p>}{busy&&!data&&<p role="status" className="lgd-muted">读取资料…</p>}
  {data&&!data.total&&<p className="lgd-section-empty">{empty}</p>}
  {collection&&!focus&&Boolean(visibleRecords?.length)&&(people
   ?<PeopleCollection {...layoutProps} personAreas={personAreas} onPerson={openPerson} sort={data.sort??sort} onSort={changeSort}/>
   :<MaterialCollection {...layoutProps} directory={data.directory} section={section} onOpen={r=>{lastOpened.current=r.id;setFocus(r.id)}} controls={sortControls}/>)}
  {(!collection||focus)&&<div className={personField&&!focus?'lgd-dossier-excerpts':undefined}>{data?.records.map((r,i)=><React.Fragment key={r.revision}>
   {section&&(focus||options.id)&&<MaterialDetailTags record={r} section={section}/>}
   {!personField&&!focus&&!options.id&&sort!=='name'&&(i===0||group(r)!==group(data.records[i-1]))&&<h4 className="lgd-data-group">{group(r)}</h4>}
   <StoryRecord personField={personField} record={r} path={path} data={data} onReference={setFocus} open={expanded===r.id} onToggle={()=>setExpanded(id=>id===r.id?'':r.id)}/>
  </React.Fragment>)}</div>}
  {!focus&&data&&!options.id&&((!collection&&!personField)||pages>1)&&<nav className="lgd-pager" aria-label="资料分页"><button disabled={pagingBusy||!shownPage} onClick={()=>goToOffset((shownPage-1)*shownSize)}>上一页</button><span>{shownPage+1} / {pages} · {data.total} 条</span><button disabled={pagingBusy||shownPage+1>=pages} onClick={()=>goToOffset((shownPage+1)*shownSize)}>下一页</button></nav>}
 </div>
}


function MaterialDetailTags({record,section}){
 const face=materialCard(record,section)
 return face?.tags.length?<div className="lgd-material-detail-tags"><MaterialTags tags={face.tags}/></div>:null
}

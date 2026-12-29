import React,{useContext,useEffect,useMemo,useRef,useState} from 'react'
import {requestStory} from './story-read.js'
import {CollectionFrame} from './card-collection.jsx'
import {EntryLoading,useStoryReady} from './story-slide.jsx'
import {StoryPages,plotRequest} from './story-preload.js'
import {MaterialCollection} from './material-collection.jsx'
import {useCollectionLayout} from './use-collection-layout.js'
import {StoryRecord} from './story-record.jsx'
import {RecordNavigator,StoryBrowser} from './story-browser.jsx'
import {timelineItems} from './story-sections-data.js'
import {pageSlice,temporalOptions} from './temporal-view-model.js'

const relations={before:'先于',after:'晚于',simultaneous:'同时',overlaps:'重叠'}

export function Pager({page,pages,total,onPage,label}){
 return pages>1?<nav className="lgd-pager" aria-label={label}>
  <button disabled={!page} onClick={()=>onPage(page-1)}>上一页</button>
  <span aria-live="polite" aria-atomic="true">{page+1} / {pages} · {total} 条</span>
  <button disabled={page+1>=pages} onClick={()=>onPage(page+1)}>下一页</button>
 </nav>:null
}
function Records({records,value,path,onReference,label,subject}){
 const [page,setPage]=useState(0),slice=pageSlice(records,page,8)
 return <><div>{slice.items.map(r=><StoryRecord personField={subject} key={r.id} record={r} path={path} data={value} onReference={onReference}/>)}</div><Pager {...slice} onPage={setPage} label={label}/></>
}
function EventCards({rows,directory,view,sort,onOpen,position,setPosition}){
 const host=useRef(null)
 const {layout,reflow}=useCollectionLayout(host,view,true)
 const offset=position.sort===sort?position.offset:0
 const setOffset=offset=>setPosition({sort,offset})
 const groups=useMemo(()=>new Map(rows.map(row=>[row.record.id,row.group])),[rows])
 const ordered=useMemo(()=>{
  const records=rows.map(row=>row.record)
  if(sort==='name')records.sort((a,b)=>(a.display?.title??a.title).localeCompare(b.display?.title??b.title,'zh-CN',{numeric:true})||a.id.localeCompare(b.id))
  return records
 },[rows,sort])
 const size=layout.pageSize
 const slice=pageSlice(ordered,Math.floor(offset/size),size)
 return <div ref={host}>
  {slice.total>0&&<MaterialCollection directory={directory} records={slice.items} groups={groups} section="plot" view={view} page={slice.page} pages={slice.pages} onPageStep={slice.pages>1?step=>{const next=slice.page+step;if(next<0||next>=slice.pages)return false;setOffset(next*size);return true}:undefined}
   columns={layout.columns} reflow={reflow} partialPage={slice.page>0&&slice.items.length<size} onOpen={record=>onOpen(record.id)}/>}
  <Pager {...slice} label="情节事件分页" onPage={page=>setOffset(page*size)}/>
 </div>
}
function ExperienceEvents({rows,value,path,onReference,subject,page}){
 const [chapter,setChapter]=useState('all'),[index,setIndex]=useState(0)
 const chaptersOf=r=>r.display?.source_chapters?.length?r.display.source_chapters.map(String):[String(r.display?.source?.chapter??'unknown')]
 const chapterLabel=id=>id==='unknown'?'未定位章节':'第 '+id+' 章'
 const chapters=page?value.event_chapters.map(String):
  [...new Set(rows.flatMap(({record})=>chaptersOf(record)))].sort((a,b)=>a==='unknown'?1:b==='unknown'?-1:Number(a)-Number(b))
 const selectedChapter=page?.chapter??(chapters.includes(chapter)?chapter:'all')
 const filtered=page||selectedChapter==='all'?rows:rows.filter(({record})=>chaptersOf(record).includes(selectedChapter))
 const offset=page?value.offset:0,total=page?value.total:filtered.length
 const current=Math.max(offset,Math.min(page?.index??index,offset+filtered.length-1))
 const {record,group}=filtered[current-offset]
 const edges=value.timeline?.relations.filter(e=>e.from===record.id||e.to===record.id)??[]
 const choose=page?.choose??setIndex
 return <section className="lgd-experience-events" data-paged={page?true:undefined} aria-label="相关经历事件">
  <div className="lgd-event-toolbar">
   <select aria-label="按来源章节筛选事件" value={selectedChapter} onChange={e=>{if(page)page.filter(e.target.value);else{setChapter(e.target.value);choose(0)}}}>
    <option value="all">全部章节</option>{chapters.map(id=><option key={id} value={id}>{chapterLabel(id)}</option>)}
   </select>
   <nav aria-label="经历事件导航">
    <button type="button" disabled={page?.busy||current===0} onClick={()=>choose(current-1)}>上一件</button>
    <small aria-live="polite">{current+1} / {total}</small>
    <button type="button" disabled={page?.busy||current+1===total} onClick={()=>choose(current+1)}>下一件</button>
   </nav>
  </div>
  {!page&&<small className="lgd-event-group">{group}</small>}
  <StoryRecord key={record.id} personField={subject} record={record} path={path} data={value} onReference={onReference}/>
  {edges.length>0&&<section className="lgd-event-links"><h4>相连事件 · {edges.length}</h4>
   {edges.map(e=>{
    const other=e.from===record.id?e.to:e.from
    return <button type="button" className="lgd-data-link" key={[e.from,e.relation,e.to].join('/')} onClick={()=>onReference(other)}>
     {value.directory[e.from]?.title??e.from} {relations[e.relation]??e.relation} {value.directory[e.to]?.title??e.to}
    </button>
   })}
  </section>}
 </section>
}
function Timeline({value,path,onReference,subject='',view,sort,position,setPosition}){
 const rows=useMemo(()=>timelineItems(value,subject),[value,subject])
 if(!rows.length)return <p className="lgd-section-empty">此范围尚无可展示的事件。</p>
 if(view)return <EventCards position={position} setPosition={setPosition} rows={rows} directory={value.directory} view={view} sort={sort} onOpen={onReference}/>
 return <ExperienceEvents rows={rows} value={value} path={path} onReference={onReference} subject={subject}/>
}
function Character({value,subject,event,path,onReference}){
 if(!subject||!event)return <p className="lgd-muted">选择人物和参照事件，查看该事件之前或之后的状态、认知与关系。未登记不代表不存在。</p>
 const result=value.character
 if(!result)return <p className="lgd-muted">未返回人物状态；请核对人物与事件是否在当前范围。</p>
 return <>
  <section className="lgd-time-group"><h4>时间条件确定适用 · {result.certain.length}</h4><p className="lgd-muted">“适用”指符合所选时间条件；候选内容仍需作者判断。</p>
   {result.certain.length?<Records subject={subject} records={result.certain} value={value} path={path} onReference={onReference} label="确定适用记录分页"/>:<p className="lgd-muted">没有足够依据确定当时状态。</p>}
  </section>
  <section className="lgd-time-group"><h4>时间或适用性待确认 · {result.uncertain.length}</h4><Records subject={subject} records={result.uncertain} value={value} path={path} onReference={onReference} label="待确认记录分页"/></section>
  {!!result.conflicts.length&&<section className="lgd-time-conflicts" role="status"><h4>需核对的状态冲突 · {result.conflicts.length}</h4>{result.conflicts.map((c,i)=><p key={i}>{c.reason}：{c.records.map(id=>value.directory[id]?.title??id).join('；')}</p>)}</section>}
  {(result.warnings??[]).map((warning,i)=><p key={i} className="lgd-muted">{warning}</p>)}
 </>
}

export function TemporalView({overview:material,...props}){
 const overview=useContext(StoryPages)?.limited
 if(material)return material.capabilities?.timeline_limit?
  <ChapterEvents key={material.data_revision} overview={material} {...props}/>:<TimeQuery {...props}/>
 if(!overview||props.through)return <TimeQuery {...props}/>
 return <LongBookEvents key={overview.data_revision} overview={overview} {...props}/>
}

function ActorEvents({path,subject}){
 const [chapter,setChapter]=useState('all'),[index,setIndex]=useState(0)
 const options={type:'event',participant:subject,...chapter!=='all'&&{source_chapter:Number(chapter)}}
 function show({data,onReference,goToOffset,busy}){
  const choose=next=>{
   setIndex(next)
   if(next<data.offset||next>=data.offset+data.records.length)goToOffset(next)
  }
  const rows=data.records.map(record=>({record,group:'章节顺序'}))
  return <ExperienceEvents path={path} subject={subject} onReference={onReference} rows={rows} value={data}
   page={{chapter,index,choose,busy,filter:next=>{setIndex(0);setChapter(next)}}}/>
 }
 return <StoryBrowser key={chapter} path={path} personField={subject} options={options} renderPage={show}
  empty="此范围尚无参与的事件。"/>
}

// Large books can still be read by chapter. A source filter only narrows
// the selected range and must not open a later event or an unrestricted page.
function ChapterEvents({overview,path,view,onView,through}){
 const [source,setSource]=useState('')
 return <>
  <div className="lgd-time-controls lgd-reading-limit">
   <label>来源章<select aria-label="按来源章节筛选情节" value={source} onChange={e=>setSource(e.target.value)}>
    <option value="">范围内全部章节</option>
    {overview.coverage.chapters.map((chapter,i)=><option key={chapter.id} value={i+1}>第 {i+1} 章</option>)}
   </select></label>
   <span className="lgd-muted">当前范围按章节浏览。缩小截止章可查看已知时序。</span>
  </div>
  <StoryBrowser key={source} path={path} section="plot" view={view} onView={onView} through={through}
   options={{type:'event',...source&&{source_chapter:Number(source)}}}/>
 </>
}

function LongBookEvents({overview,...props}){
 const [through,setThrough]=useState('')
 const {mode,path,subject}=props
 const choose=mode==='character'
 return <>
  <div className="lgd-time-controls lgd-reading-limit">
   <label>查看时序<select aria-label="时序阅读截止章" value={through} onChange={e=>setThrough(e.target.value)}>
    <option value="">{choose?'选择截止章':'全书 · 章节顺序'}</option>
    {overview.chapters.map((chapter,i)=><option key={chapter.id} value={i+1}>截至第 {i+1} 章</option>)}
   </select></label>
   {!through&&<span className="lgd-muted">{choose?'全书超出时序范围。请先选择截止章，再选择参照事件。':'全书按正文分章浏览。选择截止章可查看已知时序。'}</span>}
  </div>
  {through?<TimeQuery key={through} {...props} through={through}/>:choose?null:<ActorEvents key={subject} path={path} subject={subject}/>}
 </>
}

function TimeQuery({path,mode,subject,through,view,onView}){
 const previews=useContext(StoryPages)
 const landing=mode==='time'&&view&&!subject&&!through?previews:null
 const [data,setData]=useState(()=>landing?.peek(plotRequest(path))),[error,setError]=useState(''),[busy,setBusy]=useState(!data)
 const [position,setPosition]=useState({sort:'time',offset:0})
 const [event,setEvent]=useState(''),[phase,setPhase]=useState('after')
 const [sort,setSort]=useState('time'),[attempt,setAttempt]=useState(0)
 useStoryReady(Boolean(view&&!busy&&(data||error)))
 useEffect(()=>{
  const controller=new AbortController()
  const options=temporalOptions({subject:mode==='character'&&event?subject:'',event:mode==='character'?event:'',phase,through,includeCandidates:true})
  const input=landing?plotRequest(path):{action:'story-time',path,options}
  const warm=landing?.peek(input),read=landing?.read??requestStory
  setBusy(!warm);setError('')
  if(!landing||warm)setData(warm)
  if(landing)setPosition({sort:'time',offset:0})
  read(input,controller.signal).then(value=>{if(!controller.signal.aborted)setData(value)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  return()=>controller.abort()
 },[path,mode,subject,event,phase,through,attempt,landing,previews?.stamp?.data_revision])
 return <div className="lgd-time-panel">
  <RecordNavigator key={event+'/'+phase} path={path} section={view?'plot':undefined} through={through} personField={subject} source={data} backLabel="返回事件">{follow=>{
   const body=<>
   {mode==='character'&&<div className="lgd-time-controls">
    <label>参照事件<select aria-label="经历参照事件" value={event} disabled={busy||!data?.entities.some(e=>e.id===subject)} onChange={e=>setEvent(e.target.value)}><option value="">选择事件</option>{data?.events.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
    <label>时点<select aria-label="事件前后" value={phase} onChange={e=>setPhase(e.target.value)}><option value="before">事件之前</option><option value="after">事件之后</option></select></label>
   </div>}
   {busy&&!data&&(landing?<EntryLoading/>:<p role="status" className="lgd-muted">读取事件与状态…</p>)}{error&&<p role="alert">{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>重试</button></p>}
   {data&&(mode==='character'?<Character key={data.data_revision+subject+event+phase} value={data} path={path} onReference={follow} subject={subject} event={event}/>:<Timeline position={position} setPosition={setPosition} view={view} sort={sort} key={data.data_revision} value={data} path={path} onReference={follow} subject={subject}/>)}
   </>
   return view?<CollectionFrame noun="情节" view={view} onView={onView} sort={sort} onSort={next=>{setPosition({sort:next,offset:0});setSort(next)}} primarySort="time" primaryLabel="故事时序" sortLabel="事件排序">{body}</CollectionFrame>:body
  }}</RecordNavigator>
 </div>
}

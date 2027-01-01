import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {CollectionToolbar} from './card-collection.jsx'
import {createStoryPages,findPeople,readMaterialOverview,readPeopleDirectory,readPersonMatch,StoryPages} from './story-preload.js'
import {observeStory} from './story-watch.js'
import {CollectionWidth,useCollectionLayout} from './use-collection-layout.js'
import {StoryBrowser,SourceVersions} from './story-browser.jsx'
import {TemporalView} from './temporal-view.jsx'
import {peopleLayout,sectionStats} from './story-sections-data.js'
import css from './story-data.css'
import collectionCSS from './people-collection.css'
import {MaterialVocabulary} from './material-collection.jsx'
import materialCSS from './material-collection.css'
import {OutlineMain} from './outline-main.jsx'
import {CharacterMain} from './character-main.jsx'
import protocolStyles from '../../lg-storydata/src/protocol-fields.css'
import dossierCSS from './character-main.css'
import {StoryModuleDeck} from './story-module-deck.jsx'
import {EntryLoading,StorySlide} from './story-slide.jsx'
import {extractionThrough} from './character-sections.js'
import {StoryTabs} from './story-tabs.jsx'

function useMaterialRange(path,pages,full,section){
 const [boundary,select]=useState('')
 const [answer,setAnswer]=useState(null)
 const selected=section==='people'?'':boundary
 // Keep an already visible full-book gallery mounted during a background
 // refresh. Only a chapter boundary must wait for the exact new order.
 const version=pages.stamp?.data_revision
 const book=!selected||!version||version===full?.data_revision?full:null
 const ids=book?.chapters.map(c=>c.id)
 const through=extractionThrough(ids,selected)
 useEffect(()=>{
  if(!through)return
  const controller=new AbortController(),{signal}=controller
  const update=value=>{if(!signal.aborted)setAnswer({book,through,...value})}
  readMaterialOverview(path,book,through,pages.read,signal)
   .then(overview=>update({overview})).catch(e=>update({error:e.message}))
  return ()=>controller.abort()
 },[path,pages,book,through])
 const result=answer&&answer.book===book&&answer.through===through?answer:null
 return {selected,select,ids,through,overview:selected?result?.overview:book,
  error:book&&through===null?'所选截止章已不可用。请选择其他章节。':result?.error}
}

function Category({filter,children,range,scopeLabel,...primary}){
 const {selected,select,ids,through,overview,error}=range
 const index=group=>group.items.findIndex(([id])=>id===group.value)
 const order=index(primary)*10+(filter?index(filter):0)
 return <>
  <div className="lgd-section-controls">
   <StoryTabs {...primary}/>
   {filter&&<StoryTabs key={primary.value} {...filter}/>}
   {(ids?.length>1||selected)&&<select aria-label={scopeLabel} className="lgd-material-limit" value={selected} onChange={e=>select(e.target.value)}>
    <option value="">全书</option>
    {through===null&&<option value={selected} disabled>截止章不可用</option>}
    {ids?.map((id,i)=><option key={id} value={id}>截至第 {i+1} 章</option>)}
   </select>}
  </div>
  {error?<p role="alert">{error}</p>:!overview?<EntryLoading/>:
   <StorySlide key={selected+'/'+through} route={primary.value+'/'+(filter?.value??'')} order={order}>{children}</StorySlide>}
 </>
}
const hitPageSize=8
const sourceLabels={active:'已有提取',main:'仅 Main · 已审',both:'提取和 Main'}

function People({path,person,onPerson,view,onView,sort,onSort,position,overview}){
 const pages=React.useContext(StoryPages),directory=pages?.directory
 // Only the returning pane may consume a search. The outgoing pane can stay
 // mounted during the dossier transition and must not clear that selection.
 const [previous]=useState(()=>position.current?.search)
 const [expanded,setExpanded]=useState(Boolean(previous))
 const toolbar=React.useContext(CollectionToolbar),trigger=useRef(null)
 const [tab,setTab]=useState(previous?.tab??(position.current?.data?.mainOnly?'main':'active'))
 const [query,setQuery]=useState(previous?.query??''),[offset,setOffset]=useState(previous?.offset??0)
 const [error,setError]=useState(''),[loading,setLoading]=useState(false)
 const search=useRef(null),results=useRef(null),request=useRef(null)
 const searching=Boolean(query.trim())
 const hits=React.useMemo(()=>findPeople(overview,directory,query),[overview,directory,query])
 const start=Math.min(offset,Math.floor(Math.max(0,hits.length-1)/hitPageSize)*hitPageSize)
 const visible=hits.slice(start,start+hitPageSize)
 useEffect(()=>{
  setLoading(false);setError('')
  return()=>request.current?.abort()
 },[pages,overview,person,toolbar])
 useEffect(()=>{
  if(!previous?.id||position.current?.search!==previous||!overview||person)return
  const target=Array.from(results.current?.querySelectorAll('button')??[]).find(b=>b.dataset.personId===previous.id)
  const focus=target??search.current
  focus?.focus({preventScroll:true})
  position.current=null
 },[overview,person,position,previous])
 if(person)return <CharacterMain key={person.id} path={path} person={person} onBack={()=>onPerson(null)}/>
 function change(text){
  request.current?.abort()
  position.current=null
  setQuery(text);setOffset(0);setError('');setLoading(false)
 }
 async function open(id){
  request.current?.abort()
  const controller=new AbortController()
  request.current=controller
  setLoading(true);setError('')
  try{
   const row=await readPersonMatch(path,id,overview,pages,controller.signal)
   if(controller.signal.aborted)return
   position.current={search:{id,query,offset:start,tab}}
   onPerson(row,overview.data_revision)
  }catch(e){if(!controller.signal.aborted)setError(e.message)}
  finally{if(!controller.signal.aborted)setLoading(false)}
 }
 function navigate(e){
  if(e.nativeEvent.isComposing||e.keyCode===229)return
  if(e.key==='Escape'){
   e.preventDefault()
   if(query){change('');search.current.focus()}
   else {setExpanded(false);trigger.current?.focus()}
   return
  }
  if(!hits.length||loading)return
  if(e.key==='Enter'&&e.target===search.current&&hits.length===1&&!hits[0].nameReview){
   e.preventDefault();open(hits[0].id);return
  }
  if(!['ArrowUp','ArrowDown'].includes(e.key)&&!(e.key==='Enter'&&e.target===search.current))return
  const buttons=Array.from(results.current.querySelectorAll('button')),at=buttons.indexOf(e.target)
  if(at===-1&&e.target!==search.current)return
  e.preventDefault()
  const next=e.key==='ArrowUp'?(at<0?buttons.length-1:at-1):at+1
  const focus=buttons[next]??search.current
  focus.focus()
 }
 const mainOnly=Boolean(directory?.rows.size&&(!directory.mixed||tab==='main'))
 const list=<StoryBrowser key={mainOnly?'main':'active'} path={path} options={{type:'entity',entity_kind:'character'}} people mainOnly={mainOnly}
  peoplePosition={position} onPerson={onPerson} view={view} onView={onView} peopleSort={sort} onPeopleSort={onSort} empty="尚无人物档案。"/>
 const button=<button type="button" ref={trigger} className="lgd-data-link lgd-find-person" aria-expanded={expanded}
  onClick={()=>{if(expanded)change('');setExpanded(!expanded)}}>查找人物</button>
 return <div className="lgd-people-panel">
  {toolbar===undefined?button:toolbar&&createPortal(button,toolbar)}
  {(expanded||directory?.mixed)&&<div className="lgd-section-controls lgd-person-search">
   {searching?<span role="status">{overview?(overview.quality?.character_name_review?'当前可见':'全部人物')+' · 匹配 '+hits.length+' 人':'正在读取目录…'}</span>:
    directory?.mixed&&<StoryTabs label="人物档案来源" value={tab} items={[['active','已有提取'],['main','仅 Main · 已审']]}
     onChange={value=>{position.current=null;setTab(value)}}/>}
   {expanded&&<input ref={search} type="search" onKeyDown={navigate} autoFocus={!query} aria-label="搜索所有人物的姓名或别名" placeholder="搜索姓名或别名" value={query}
    onChange={e=>change(e.target.value)}/>}
  </div>}
  {searching?<>
   {error&&<p role="alert">{error}</p>}
   {overview&&!hits.length&&<p className="lgd-section-empty">可见人物中没有匹配的姓名或别名。{overview.quality?.character_name_review&&'书中另有来源变动的人物资料，未参与搜索。'}</p>}
   <div className="lgd-person-hits" onKeyDown={navigate} ref={results} aria-busy={loading}>
    {visible.map(({id,label,source,alternate,nameReview})=><button key={id} type="button" data-person-id={id} onClick={()=>open(id)}>
     <span>{label}{alternate&&!label.includes(alternate)&&<small>匹配“{alternate}”</small>}{nameReview&&<small>另有同名资料待核</small>}</span>
     <small>{sourceLabels[source]}</small>
    </button>)}
   </div>
   {hits.length>hitPageSize&&<nav className="lgd-pager" aria-label="匹配人物分页">
    <button type="button" disabled={!start||loading} onClick={()=>setOffset(start-hitPageSize)}>上一页</button>
    <span aria-live="polite">{start+1}–{start+visible.length} / {hits.length}</span>
    <button type="button" disabled={start+hitPageSize>=hits.length||loading} onClick={()=>setOffset(start+hitPageSize)}>下一页</button>
   </nav>}
  </>:directory?.mixed?<StorySlide route={tab} order={mainOnly?1:0}>{list}</StorySlide>:list}
 </div>
}
function Plot({path,counts,view,onView,range}){
 const [choice,setTab]=useState('events'),[dimension,setDimension]=useState('rhythm'),[thread,setThread]=useState(''),[plan,setPlan]=useState('plan')
 const tab=range.selected&&['main','plan'].includes(choice)?'events':choice
 const items=[['events','具体情节'],...range.selected?[]:[['main','Main · 已审']],['summary','章节梗概'],['thread','伏笔与线索'],['revelation','读者揭示'],['rhythm','节奏与情绪']]
 if(!range.selected&&(counts?.plan||counts?.requirement))items.push(['plan','创作规划与要求'])
 let options={}
 if(tab==='revelation')options={type:'revelation'}
 if(tab==='summary')options={type:'analysis',dimension:'summary'}
 if(tab==='thread')options={type:'thread',...thread&&{thread_kind:thread}}
 if(tab==='rhythm')options={type:'analysis',dimension}
 if(tab==='plan')options={type:plan}
 const filter={
  thread:{label:'线索类型',value:thread,onChange:setThread,dropdown:true,items:[['','全部线索'],['foreshadowing','伏笔'],['mystery','悬念'],['conflict','冲突'],['relationship','关系线'],['goal','目标线']]},
  rhythm:{label:'分析维度',value:dimension,onChange:setDimension,items:[['rhythm','节奏快慢'],['emotion','情绪变化'],['style','文风'],['theme','主题'],['logic','逻辑']]},
  plan:{label:'创作意图',value:plan,onChange:setPlan,items:[['plan','创作规划'],['requirement','作者要求']]}
 }[tab]
 return <Category range={range} scopeLabel="情节提取截止章" items={items} value={tab} onChange={setTab} label="情节资料栏目" filter={filter}>
  {tab==='events'?<TemporalView path={path} mode="time" overview={range.overview} through={range.through} view={view} onView={onView}/>:
   tab==='main'?<OutlineMain path={path} section="plot" label="已审查的情节摘要" inline/>:
   <StoryBrowser section="plot" through={range.through} view={view} onView={onView} path={path} options={options}/>}
 </Category>
}
function World({path,view,onView,range,supplements}){
 const [choice,setTab]=useState('rules'),[visibility,setVisibility]=useState(''),[kind,setKind]=useState('group')
 const tab=range.selected&&choice==='main'?'rules':choice
 const options=tab==='rules'?{type:'world_rule',...visibility&&{reader_visibility:visibility}}:tab==='scenes'?{type:'scene'}:{type:'entity',entity_kind:tab==='places'?'place':kind}
 const items=[["rules","世界设定"],...range.selected?[]:[['main','Main · 已审']],["places","地点"],["scenes","情节场景"],["other","势力与物品"]]
 const filter={
  rules:{label:'读者揭示依据',value:visibility,onChange:setVisibility,items:[['','全部设定'],['reveal','揭晓'],['narration','旁白'],['statement','人物陈述'],['hint','暗示'],['correction','纠正'],['unlinked','未关联']]},
  other:{label:'环境实体类型',value:kind,onChange:setKind,items:[['group','势力'],['object','物品'],['concept','概念']]}
 }[tab]
 return <>
 <Category range={range} scopeLabel="环境提取截止章" items={items} value={tab} onChange={setTab} label="环境资料栏目" filter={filter}>
  {tab==='main'?<OutlineMain path={path} section="world" label="已审查的环境事项" inline/>:
   <StoryBrowser section="world" through={range.through} view={view} onView={onView} path={path} options={options}
   empty={tab==='rules'&&visibility&&visibility!=='unlinked'?'此范围没有关联这类揭示记录的设定。':'此范围尚无记录。'}/>}
 </Category>
 {supplements&&tab!=='main'&&createPortal(<div>
   <MaterialVocabulary section="world"/>
   {!range.selected&&<OutlineMain path={path} section="world" label="已审查的环境摘要"/>}
 </div>,supplements)}
 </>
}

export function StoryData({path}){return <StorySections key={path} path={path}/>}
function StorySections({path}){
 const position=useRef(null),detail=useRef(null),session=useRef(0)
 const [cache]=useState(()=>createStoryPages(path))
 const [pages,setPages]=useState(cache)
 const [supplements,setSupplements]=useState(null)
 const [section,setSection]=useState('people'),[selection,setSelection]=useState(null)
 const person=selection?.person,revision=pages.stamp?.data_revision
 // A sliding pane can still be mounted when the same person is reopened.
 function selectPerson(person,revision){
  setSelection(person?{person,revision,session:++session.current}:null)
 }
 const [views,setViews]=useState({people:'card',plot:'card',world:'card'})
 const {pageSize,ready,reflow}=useCollectionLayout(detail,views.world,true)
 const layout={view:views[section],onView:view=>setViews(current=>({...current,[section]:view}))}
 const [peopleSort,setPeopleSort]=useState('importance')
 const [data,setData]=useState(null),[error,setError]=useState('')
 const [index,setIndex]=useState(null)
 const directory=index?.pages===pages?index.directory:null
 const range=useMaterialRange(path,pages,data,section)
 const limited=data?.capabilities?.timeline_limit&&(!revision||revision===data.data_revision)?data:null
 const context=React.useMemo(()=>directory||limited?{...pages,directory,limited}:pages,[pages,directory,limited])
 useEffect(()=>{
  const stop=observeStory(path,stamp=>{
   if(cache.update(stamp))setPages({...cache,stamp})
  })
  return ()=>{stop();cache.clear()}
 },[cache,path])
 useEffect(()=>{
  if(!ready)return
  // Let the visible character query start before any speculative work.
  const prime=()=>{
   const width=reflow.width
   if(width)pages.prime(pageSize,peopleLayout(width,views.people).pageSize,peopleSort)
  }
  if(!window.requestIdleCallback){
   const timer=setTimeout(prime,0)
   return ()=>clearTimeout(timer)
  }
  const idle=requestIdleCallback(prime,{timeout:150})
  return ()=>cancelIdleCallback(idle)
 },[pages,pageSize,ready,views.people,peopleSort,reflow])
 useEffect(()=>{
  const controller=new AbortController();setError('')
  pages.read({action:'story-overview',path,options:{active_only:true}},controller.signal).then(async value=>{
   if(controller.signal.aborted)return
   setData(value)
   try{
    const directory=await readPeopleDirectory(path,value,pages.read,controller.signal)
    if(!controller.signal.aborted)setIndex({pages,directory,overview:value})
   }catch(e){if(!controller.signal.aborted)setError(e.message)}
  }).catch(e=>{if(!controller.signal.aborted){setError(e.message);setData(null)}})
  return()=>controller.abort()
 },[path,pages])
 // Keep the open dossier and its selected tab, even if the person is on a
 // different page after the edit. A withdrawn person returns to the list.
 useEffect(()=>{
  if(selection?.person.mainOnly){
   if(index?.pages!==pages)return
   const row=directory?.rows.get(selection.person.id)
   if(row){
    if(row!==selection.person)setSelection({...selection,person:row,revision})
    return
   }
   setSelection(null)
   return
  }
  if(!selection||!revision||selection.revision===revision)return
  const controller=new AbortController(),{signal}=controller
  cache.read({action:'story-data',path,options:{id:selection.person.id,active_only:true}},signal)
   .then(({records})=>{if(!signal.aborted)setSelection(records.length?{...selection,person:records[0],revision}:null)})
   .catch(e=>{if(!signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[cache,path,selection,revision,index,pages,directory])
 return <StoryPages.Provider value={context}><section className="lgd-story-sections" aria-label="故事资料"><style>{css+protocolStyles+materialCSS+dossierCSS+collectionCSS}</style>
  <CollectionWidth.Provider value={reflow}>
  <StoryModuleDeck detailRef={detail} section={section} person={person} onSection={next=>{setSection(next);setSelection(null)}}
   stats={sectionStats(range.overview,directory)} data={range.overview} sources={!range.selected&&<SourceVersions path={path} book={data?.book_id}/>}>
   {error&&<p role="alert">{error}</p>}
   {section==='people'?<People key={selection?.session} overview={index?.pages===pages?index.overview:null} path={path} position={position} person={person} onPerson={selectPerson} {...layout} sort={peopleSort} onSort={setPeopleSort}/>:section==='plot'?<Plot path={path} range={range} counts={data?.counts} {...layout}/>:
    <World path={path} range={range} supplements={supplements} {...layout}/>}
  </StoryModuleDeck>
  </CollectionWidth.Provider>
  <div className="lgd-world-panels" ref={setSupplements} inert={section==='world'?undefined:''}/>
 </section></StoryPages.Provider>
}

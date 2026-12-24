import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {createStoryPages,StoryPages} from './story-preload.js'
import {observeStory} from './story-watch.js'
import {CollectionWidth,useCollectionLayout} from './use-collection-layout.js'
import {StoryBrowser} from './story-browser.jsx'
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
import {StorySlide} from './story-slide.jsx'
import {StoryTabs} from './story-tabs.jsx'

function Category({filter,children,...primary}){
 const index=group=>group.items.findIndex(([id])=>id===group.value)
 const order=index(primary)*10+(filter?index(filter):0)
 return <>
  <div className="lgd-section-controls">
   <StoryTabs {...primary}/>
   {filter&&<StoryTabs key={primary.value} {...filter}/>}
  </div>
  <StorySlide route={primary.value+'/'+(filter?.value??'')} order={order}>{children}</StorySlide>
 </>
}
function People({path,person,onPerson,view,onView,sort,onSort,position}){
 if(!person)return <StoryBrowser path={path} options={{type:'entity',entity_kind:'character'}} people peoplePosition={position} onPerson={onPerson} view={view} onView={onView} peopleSort={sort} onPeopleSort={onSort} empty="尚无人物档案。"/>
 return <CharacterMain key={person.id} path={path} person={person} onBack={()=>onPerson(null)}/>
}
function Plot({path,counts,view,onView}){
 const [tab,setTab]=useState('events'),[dimension,setDimension]=useState('rhythm'),[thread,setThread]=useState(''),[plan,setPlan]=useState('plan')
 const items=[['events','具体情节'],['summary','章节梗概'],['thread','伏笔与线索'],['revelation','读者揭示'],['rhythm','节奏与情绪']]
 if(counts?.plan||counts?.requirement)items.push(['plan','创作规划与要求'])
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
 return <Category items={items} value={tab} onChange={setTab} label="情节资料栏目" filter={filter}>
  {tab==='events'?<TemporalView path={path} mode="time" view={view} onView={onView}/>:
   <StoryBrowser section="plot" view={view} onView={onView} path={path} options={options}/>}
 </Category>
}
function World({path,view,onView}){
 const [tab,setTab]=useState('rules'),[visibility,setVisibility]=useState(''),[kind,setKind]=useState('group')
 const options=tab==='rules'?{type:'world_rule',...visibility&&{reader_visibility:visibility}}:tab==='scenes'?{type:'scene'}:{type:'entity',entity_kind:tab==='places'?'place':kind}
 const items=[["rules","世界设定"],["places","地点"],["scenes","情节场景"],["other","势力与物品"]]
 const filter={
  rules:{label:'设定揭露状态',value:visibility,onChange:setVisibility,items:[['','全部设定'],['revealed','已向读者揭露'],['unrevealed','未向读者揭露'],['unmarked','待核对']]},
  other:{label:'环境实体类型',value:kind,onChange:setKind,items:[['group','势力'],['object','物品'],['concept','概念']]}
 }[tab]
 return <Category items={items} value={tab} onChange={setTab} label="环境资料栏目" filter={filter}>
  <StoryBrowser section="world" view={view} onView={onView} path={path} options={options}
   empty={tab==='rules'&&visibility==='unrevealed'?'尚无未揭露的设定。':'此范围尚无记录。'}/>
 </Category>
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
  pages.read({action:'story-overview',path,options:{active_only:true}},controller.signal).then(value=>{if(!controller.signal.aborted)setData(value)}).catch(e=>{if(!controller.signal.aborted){setError(e.message);setData(null)}})
  return()=>controller.abort()
 },[path,pages])
 // Keep the open dossier and its selected tab, even if the person is on a
 // different page after the edit. A withdrawn person returns to the list.
 useEffect(()=>{
  if(!selection||!revision||selection.revision===revision)return
  const controller=new AbortController(),{signal}=controller
  cache.read({action:'story-data',path,options:{id:selection.person.id,active_only:true}},signal)
   .then(({records})=>{if(!signal.aborted)setSelection(records.length?{...selection,person:records[0],revision}:null)})
   .catch(e=>{if(!signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[cache,path,selection,revision])
 return <StoryPages.Provider value={pages}><section className="lgd-story-sections" aria-label="故事资料"><style>{css+protocolStyles+materialCSS+dossierCSS+collectionCSS}</style>
  <CollectionWidth.Provider value={reflow}>
  <StoryModuleDeck detailRef={detail} section={section} person={person} onSection={next=>{setSection(next);setSelection(null)}} stats={sectionStats(data)} data={data}>
   {error&&<p role="alert">{error}</p>}
   {section==='people'?<People key={selection?.session} path={path} position={position} person={person} onPerson={selectPerson} {...layout} sort={peopleSort} onSort={setPeopleSort}/>:section==='plot'?<Plot path={path} counts={data?.counts} {...layout}/>:<>
    <World path={path} {...layout}/>
    {supplements&&createPortal(<div>
     <MaterialVocabulary section="world"/>
     <OutlineMain path={path} section="world" label="已审查的环境摘要"/>
    </div>,supplements)}
   </>}
  </StoryModuleDeck>
  </CollectionWidth.Provider>
  <div className="lgd-world-panels" ref={setSupplements} inert={section==='world'?undefined:''}/>
 </section></StoryPages.Provider>
}

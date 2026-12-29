import React,{useContext,useEffect,useState} from 'react'
import {StoryPages} from './story-preload.js'
import {requestStory} from './story-read.js'
import {useRelationMotion} from './relation-motion.js'
import {RegistrationField,RegistrationValue} from '../../lg-storydata/src/registration-value.jsx'
import {FieldValues} from './character-values.jsx'
import {characterAreas,characterLanding,characterSection,dossierSources,extractionThrough,previousKnowledge,profileView,readDossier,registeredName,stateCaption} from './character-sections.js'
import {cardIntro,chapterRange,characterRoleView,term} from './story-fields.js'
import {CharacterRelations,ChapterRelations,RelationDetails,RelationPages,useCharacterRelations} from './character-relations.jsx'
import {OutlineMain} from './outline-main.jsx'
import {DossierBack,DossierTabs,useDossierEscape} from './dossier-reader.jsx'
import {useStoryReady} from './story-slide.jsx'
import {PersonAvatar} from './person-avatar.jsx'
import {StoryBrowser} from './story-browser.jsx'
import {TemporalView} from './temporal-view.jsx'
import {StoryTabs} from './story-tabs.jsx'

const bands=[{id:'inner',label:'人物内在'},{id:'outer',label:'人物外在'}]

export function useDossierRead(action,path,options,stamp){
 const query=JSON.stringify(options),[result,setResult]=useState(null),[attempt,setAttempt]=useState(0)
 useEffect(()=>{
  const controller=new AbortController()
  readDossier(action,path,query&&JSON.parse(query),controller.signal).then(value=>{
   if(!controller.signal.aborted)setResult({value})
  }).catch(error=>{if(!controller.signal.aborted)setResult({error:error.message})})
  return ()=>controller.abort()
 },[action,path,query,attempt,stamp])
 return {...result,retry:()=>{setResult(null);setAttempt(n=>n+1)}}
}

function ReadError({request}){
 return request.error?<p role="alert">{request.error} <button type="button" onClick={request.retry}>重试</button></p>:null
}
const historyTabs=[['state','状态变化'],['knowledge','人物认知']]
function StateSources({path,person,previous,source,through}){
 if(through===null)return <p role="status" className="lgd-muted">原截止章已不可用，请重新选择。</p>
 const legacy=!through&&source==='knowledge'?previousKnowledge(previous):[]
 return <>
  {legacy.length>0&&<><h4 className="lgd-extract-heading">旧版人物认知</h4>
   <div className="lg-example-record"><FieldValues field={{label:'人物认知',rows:legacy}}/></div></>}
  <Extracted key={source} path={path} person={person} section={source} through={through}/>
 </>
}
function Extracted({path,person,section,through}){
 const [mode,setMode]=useState('experience')
 if(section==='experience')return <>
  <div className="lgd-section-controls"><StoryTabs label="人物经历内容" value={mode} onChange={setMode} items={[['experience','经历事件'],['character','事件前后状态']]}/></div>
  <TemporalView key={mode} path={path} mode={mode} subject={person.id}/>
 </>
 const type=section==='personality'?'portrait':section
 return <StoryBrowser path={path} through={through} personField={person.id} options={{type,subject:person.id,participant:person.id}} empty="暂无相关资料。"/>
}
const relatedLabels={personality:'性格侧写',state:'状态变化',experience:'相关事件',knowledge:'人物认知'}
function ExtractedProfile({person,showNames}){
 const bio=cardIntro(person.payload.description,person.summary)
 const names=new Set(person.payload.aliases??[])
 names.delete(person.payload.name)
 const aliases=[...names].filter(name=>{
  const normalized=name.replace(/(?<=\p{Script=Han})[.・‧•](?=\p{Script=Han})/gu,'·')
  return normalized===name||!names.has(normalized)
 })
 return <>
  {bio&&<RegistrationField label="一句话简介">{bio}<small className="lgd-dossier-meta">{[term(person.approval),person.freshness!=='current'&&term(person.freshness)].filter(Boolean).join(' · ')}</small></RegistrationField>}
  {showNames&&aliases.length>0&&<RegistrationField label="其他称呼"><RegistrationValue shape="labels" value={aliases}/></RegistrationField>}
 </>
}

function DossierPanel({path,person,category,registered,previous,stateView,through,identify}){
 const modules=useContext(StoryPages)?.directory?.modules.get(person.id)
 const {current,reviewed,fields,direct}=characterSection(category,registered,previous)
 const id=category.id,knowledge=id==='knowledge'?previousKnowledge(previous):[]
 const profile=id==='profile'?profileView(person,modules,current):null
 const empty=(reviewed||registered&&previous&&!relatedLabels[id])&&(!profile||profile.empty)
 if(stateView&&stateView!=='main')return <section className="lgd-dossier-panel" aria-label="状态资料">
  <StateSources source={stateView} through={through} path={path} person={person} previous={previous}/>
 </section>
 return <section className="lgd-dossier-panel" aria-label={category.label+'资料'}>
  {!stateView&&current?.entries.length>0&&<div className="lgd-main-caption">
   <span>Main · 已审{direct&&current.basis==='inference'?' · 分析推断':''}</span>
   {current.entryProof&&<span>依据章节</span>}
  </div>}
  {direct&&<div className="lg-example-record lgd-dossier-direct" role="group" aria-label={direct.label}>
   <FieldValues path={path} field={direct} direct/>
  </div>}
  {profile?.summary&&
   <OutlineMain path={path} section="people" id={person.id} otherModules inline label="已审查的人物摘要"/>}
  {(!direct||fields.length>1)&&<dl className="lg-example-record lg-example-fields">
   {profile?.intro&&<RegistrationField label="一句话简介">{cardIntro(profile.intro)}</RegistrationField>}
   {profile?.extracted&&<ExtractedProfile person={person} showNames={!fields.some(f=>f.id==='names')}/>}
   {fields.filter(f=>f!==direct).map(f=><RegistrationField label={f.label} key={f.id}><FieldValues path={path} field={f} continuous={stateView==='main'} identify={identify}/></RegistrationField>)}
  </dl>}
  {!fields.length&&(current?.entries.length>0?<p role="alert">当前目录无法识别这组登记字段。</p>:
   empty?<p className="lgd-muted">尚无{category.label}登记。</p>:null)}
  {knowledge.length>0&&<div className="lg-example-record"><FieldValues field={{label:'人物认知',rows:knowledge}}/></div>}
  {relatedLabels[id]&&!stateView&&<>
   {(reviewed||knowledge.length>0)&&<h4 className="lgd-extract-heading">{relatedLabels[id]}</h4>}
   <Extracted path={path} person={person} section={id}/>
  </>}
 </section>
}

// Keep the current dossier intact until its replacement is ready. The timeline
// normally includes the active entity, including people outside the list page.
function useCharacterPage(path,entry){
 const pages=useContext(StoryPages)
 const [visit,setVisit]=useState(null),[error,setError]=useState(''),[attempt,retry]=useState(0)
 const [view,setView]=useState({person:entry,registered:{},previous:{},visit:null})
 const {root,capture}=useRelationMotion(view.person.id)
 useEffect(()=>{
  const id=visit?.id??entry.id
  setError('')
  // Only reuse an earlier dossier while both the story and the registrations
  // are on the same book revision. A failed read never becomes a history entry.
  if(visit?.saved&&visit.pages===pages){
   capture(id,visit.keyboard,true)
   setView({person:visit.row,...visit.saved,visit,pages})
   return
  }
  const controller=new AbortController(),{signal}=controller
  async function record(){
   if(id===entry.id)return entry
   if(visit.row&&visit.pages===pages)return visit.row
   if(pages?.directory?.rows.has(id))return pages.directory.rows.get(id)
   const read=pages?.read??requestStory
   const {records}=await read({action:'story-data',path,options:{id,active_only:true}},signal)
   const person=records.find(r=>r.id===id&&r.type==='entity'&&r.payload.entity_kind==='character')
   if(!person)throw Error('当前资料中找不到该人物。')
   return person
  }
  const part=action=>readDossier(action,path,action==='registeredCharacter'?{id,sourceDetails:true}:{id},signal).then(value=>({value}),e=>({error:e.message}))
  Promise.all([record(),part('registeredCharacter'),part('character')]).then(([person,registered,previous])=>{
   if(signal.aborted)return
   capture(id,visit?.keyboard,!!visit?.restore)
   setView({person,...dossierSources(id,pages?.directory,registered,previous),visit,pages})
  }).catch(e=>{if(!signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[path,entry,pages,visit,attempt,capture])
 const again=()=>retry(n=>n+1)
 const prior=view.visit?.back
 const pending=!error&&visit!==view.visit
 function open(peer,row,keyboard,restore){
  const {person,registered,previous}=view
  const back={id:person.id,row:person,pages:view.pages,back:prior,restore,
   saved:registered.value&&previous.value?{registered,previous}:null}
  setVisit({id:peer.id,via:peer.origin.id,row,pages,keyboard,back})
 }
 function back(event){
  if(prior)setVisit({...prior,keyboard:!event||event.detail===0})
  else setVisit(view.visit)
 }
 return {...view,root,open,registered:{...view.registered,retry:again},previous:{...view.previous,retry:again},
  pending:pending?visit?.id:null,problem:{error,retry:again},
  goBack:pending||prior?back:null}
}

export function CharacterMain({path,person:entry,onBack:exit,backLabel:exitLabel}){
 const catalog=useDossierRead('registration')
 const {person,registered,previous,visit,root,open,pending,problem,goBack,pages}=useCharacterPage(path,entry)
 const prior=visit?.back,onBack=goBack??exit
 const backLabel=prior?'返回'+prior.restore.name:exitLabel
 useDossierEscape(root,backLabel?null:onBack)
 const graph=useCharacterRelations(path,person,registered.value,previous.value,pages,visit)
 return <article ref={root} className="lgd-dossier" data-person-id={person.id} aria-label={graph.identify(person.id,person.payload.name)+'的人物卡'} aria-busy={!!pending}>
  <CharacterPage key={person.id} restore={visit?.restore} {...{path,person,prior,onBack,backLabel,catalog,registered,previous,graph,open,pending,problem,pages}}/>
 </article>
}

function CharacterPage({path,person,prior,onBack,backLabel,catalog,registered,previous,graph,open,pending,problem,restore,pages}){
 const context=useContext(StoryPages),refreshing=context!==pages
 const modules=context?.directory?.modules.get(person.id)
 const [tab,setTab]=useState(()=>restore?.tab??(person.mainOnly?characterLanding(modules):'profile'))
 const [source,setSource]=useState(restore?.source??'main')
 function follow(peer,row,keyboard){
  open(peer,row,keyboard,{name,tab,source,page:graph.current,key:peer.key,noteKey:peer.key===graph.selected?.key?graph.note?.key:undefined})
 }
 const keepRelation=tab==='relation'&&(refreshing||graph.loading||graph.error||registered.error||previous.error)
 const areas=characterAreas(catalog.value).filter(c=>c.id!=='relation'||graph.selected||keepRelation)
 const state=areas.findIndex(item=>item.id==='state')
 if(state!==-1&&!areas[state].fields.some(f=>f.kind==='belief')&&!areas.some(item=>item.id==='knowledge'))areas.splice(state+1,0,{id:'knowledge',band:'outer',label:'认知',colorIndex:6,fields:[]})
 const active=areas.find(c=>c.id===tab)??areas[0]
 const stateTabs=active.id==='state'&&active.fields.some(f=>f.kind==='belief')
 const hasMain=stateTabs&&(characterSection(active,registered.value,previous.value).fields.length>0||
  registered.error&&modules?.includes('core@2.state'))
 const stateView=stateTabs?(source==='main'&&!hasMain?'state':source):null
 const caption=stateCaption(registered.value)
 const [boundary,setBoundary]=useState('')
 const chapterIds=context?.directory?.chapterIds
 const through=extractionThrough(chapterIds,boundary)
 const scoped=stateView&&stateView!=='main'&&through!==''
 const showRelation=active.id==='relation'
 const toolbar=showRelation&&graph.selected?.notes.length>1?
  <div className="lgd-main-caption"><span>关系记录</span><RelationPages graph={graph}/></div>:stateView&&<div className="lgd-main-caption">
  <StoryTabs label="状态来源" value={stateView} onChange={setSource} items={hasMain?[['main',caption],...historyTabs]:historyTabs}/>
  {stateView==='main'?<span>{registered.value?.items.some(i=>i.module==='core@2.state'&&i.entryProof)?'依据章节':''}</span>:
   chapterIds?.length>1||boundary?<select className="lgd-extraction-limit" aria-label="提取记录阅读截止章" value={boundary} onChange={e=>setBoundary(e.target.value)}>
    <option value="">全部提取记录</option>
    {through===null&&<option value={boundary} disabled>截止章不可用</option>}
    {chapterIds?.map((id,i)=><option key={id} value={id}>截至第 {i+1} 章</option>)}
   </select>:<span>提取记录</span>}
 </div>
 const name=graph.identify(person.id,(!refreshing&&registeredName(registered.value))||person.payload.name)
 const role=characterRoleView(person.display?.character_role)
 const loaded=!refreshing&&(catalog.value||catalog.error)&&(registered.value||registered.error)&&(previous.value||previous.error)
 const reading=!loaded||showRelation&&!graph.selected&&graph.loading&&!graph.error
 const missing=graph.loading&&problem.error
 useStoryReady(Boolean(missing||loaded&&(!graph.loading||graph.error)))
 return <>
  <header className="lgd-section-head lgd-dossier-head">
   {backLabel&&<DossierBack label={backLabel} onBack={onBack}>
    {prior&&<>
     <PersonAvatar id={prior.id} description={prior.row.payload.description}/>
     <span>{prior.restore.name}</span>
    </>}
   </DossierBack>}
   <div className="lgd-dossier-title" aria-live="polite"><PersonAvatar id={person.id} description={person.payload.description}/>
    <div><h3>{name}</h3>{!scoped&&person.display?.character_role?.assignments?.length>0&&<small>{[role.roles,role.label,role.approval,chapterRange(role.scope)||role.scope].filter(Boolean).join(' · ')}</small>}</div>
   </div>
   <ReadError request={problem}/>
  </header>
  <div className="lgd-dossier-body">
   <DossierTabs label="人物" bands={bands} areas={areas} active={active} onSelect={setTab} toolbar={toolbar}
    scrollLabel={showRelation&&(graph.note?.proof||graph.note?.main)?'关系及原引':stateView&&(stateView==='main'?(caption==='Main · 已审'?'已审状态档案':'状态档案 · '+caption):active.label+'提取记录')}
    resetKey={showRelation?JSON.stringify([graph.selected?.key,graph.note?.key]):stateView&&stateView!=='main'?stateView+'/'+through:active.id}>
    <ReadError request={catalog}/>{!refreshing&&<><ReadError request={registered}/>{previous.error!==registered.error&&<ReadError request={previous}/>}</>}
    {reading&&!missing&&<p role="status">正在读取人物登记…</p>}
    {!reading&&showRelation&&graph.selected&&<RelationDetails name={name} peer={graph.selected} note={graph.note} path={path}/>}
    {!reading&&!showRelation&&<DossierPanel path={path} person={person} category={active} registered={registered.value} previous={previous.value} stateView={stateView} through={through} identify={graph.identify}/>}
   </DossierTabs>
  {scoped&&through&&!refreshing&&<ChapterRelations key={through} id={person.id} path={path} through={through}/>}
  {!scoped&&!missing&&<CharacterRelations person={person} name={name} graph={graph} graphOnly={showRelation} onOpen={follow} pending={pending}
   dossierPending={!loaded} dossierError={registered.error||previous.error}/>}
  </div>
 </>
}

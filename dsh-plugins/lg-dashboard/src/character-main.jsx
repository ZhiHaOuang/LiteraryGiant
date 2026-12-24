import React,{useContext,useEffect,useState} from 'react'
import {StoryPages} from './story-preload.js'
import {requestStory} from './story-read.js'
import {useRelationMotion} from './relation-motion.js'
import {RegistrationField,RegistrationValue} from '../../lg-storydata/src/registration-value.jsx'
import {characterAreas,characterSection,previousKnowledge,readDossier} from './character-sections.js'
import {cardIntro,chapterRange,characterRoleView,term} from './story-fields.js'
import {CharacterRelations,RelationDetails,useCharacterRelations} from './character-relations.jsx'
import {DossierBack,DossierTabs,useDossierEscape} from './dossier-reader.jsx'
import {useStoryReady} from './story-slide.jsx'
import {PersonAvatar} from './person-avatar.jsx'
import {StoryBrowser} from './story-browser.jsx'
import {Pager,TemporalView} from './temporal-view.jsx'
import {pageSlice} from './temporal-view-model.js'
import {StoryTabs} from './story-tabs.jsx'

const bands=[{id:'inner',label:'人物内在'},{id:'outer',label:'人物外在'}]

const meanings={observation:'原文所见',belief:'人物判断','public-claim':'公开说法',appraisal:'他人评价',plan:'规划',intention:'人物意图',
 interpretation:'解释性推断',scene:'当场',phase:'阶段','long-term':'长期',active:'进行中',blocked:'受阻',paused:'搁置',achieved:'达成',
 outgoing:'本人物对对方',incoming:'对方对本人物',mutual:'双向',public:'公开',private:'私下',triggers:'触发',impedes:'阻碍',revises:'修正',after:'后于'}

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
function EvidenceChapters({chapters}){
 if(!chapters?.length)return null
 const label=chapters.length<=4?'第 '+chapters.join('、')+' 章':'共 '+chapters.length+' 章'
 return <small className="lgd-proof-chapters" aria-label={'依据章节 '+chapters.join('、')}>{label}</small>
}

function FieldValues({field,direct=false}){
 const [page,setPage]=useState(0),slice=pageSlice(field.rows,page,3)
 return <>{slice.items.map(({item,entry})=>{
  const typed=Object.hasOwn(entry,'structured')
  const belief=field.kind==='belief'&&entry.structured
  const eventTitle=id=>item.related.find(target=>target.id===id)?.title
  const proof=item.entryProof?.[entry.key]
  const byField=direct&&typed&&entry.structured&&field.shape?.members&&proof&&Object.keys(proof.fields).length>0
  const meta=[entry.suspended&&'暂停 · '+entry.suspended,entry.scope,entry.time,!belief&&!direct&&item.basis==='inference'&&'分析推断',(proof?.freshness??item.freshness)==='stale'&&'来源已变化，待复核',
   !belief&&entry.nature!=='observation'&&meanings[entry.nature],term(entry.stance),meanings[entry.status],meanings[entry.direction],
   eventTitle(entry.event_id),meanings[entry.event_relation]??term(entry.event_relation),eventTitle(entry.related_event_id)].filter(Boolean)
  return <div className="lg-example-value" key={item.module+'/'+entry.key} data-shared-label={typed&&field.shape?.members?.[0]?.label===field.label||undefined}>
   {!typed&&entry.target&&<strong className="lgd-dossier-target">{entry.target}</strong>}
   {belief?<div className="lgd-current-belief">
    <div><strong>{belief.topic.includes(belief.target)?belief.topic:belief.target+' · '+belief.topic}</strong>
     <span className="lg-reg-labels"><b>{belief.method}</b><b>{belief.stance}</b></span>
     <EvidenceChapters chapters={proof?.chapters}/>
    </div>
    <span>{belief.conclusion}</span>
   </div>:byField?<dl className="lg-reg-members lgd-main-members">
    {field.shape.members.filter(m=>Object.hasOwn(entry.structured,m.id)).map(m=><div key={m.id}>
     <dt>{m.label}</dt>
     <dd><RegistrationValue shape={m.shape} value={entry.structured[m.id]}/></dd>
     <dd><EvidenceChapters chapters={proof.fields[m.id]}/></dd>
    </div>)}
   </dl>:<RegistrationValue shape={typed?field.shape:'text'} value={typed?entry.structured:entry.value}/>}
   {!belief&&!byField&&proof?.chapters.length>0&&<small className="lgd-dossier-meta">依据 <EvidenceChapters chapters={proof.chapters}/></small>}
   {meta.length>0&&<small className="lgd-dossier-meta">{meta.join(' · ')}</small>}
  </div>
 })}
 <Pager {...slice} onPage={setPage} label={field.label+'分页'}/></>
}
const historyTabs=[['state','状态变化'],['knowledge','人物认知']]
function StateSources({path,person,previous,source}){
 const legacy=source==='knowledge'?previousKnowledge(previous):[]
 return <>
  {legacy.length>0&&<><h4 className="lgd-extract-heading">旧版人物认知</h4>
   <div className="lg-example-record"><FieldValues field={{label:'人物认知',rows:legacy}}/></div></>}
  <Extracted key={source} path={path} person={person} section={source}/>
 </>
}
function Extracted({path,person,section}){
 const [mode,setMode]=useState('experience')
 if(section==='experience')return <>
  <div className="lgd-section-controls"><StoryTabs label="人物经历内容" value={mode} onChange={setMode} items={[['experience','经历事件'],['character','事件前后状态']]}/></div>
  <TemporalView key={mode} path={path} mode={mode} subject={person.id}/>
 </>
 const type=section==='personality'?'portrait':section
 return <StoryBrowser path={path} personField={person.id} options={{type,subject:person.id,participant:person.id}} empty="暂无相关资料。"/>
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

function DossierPanel({path,person,category,registered,previous,stateView}){
 const {current,reviewed,fields}=characterSection(category,registered,previous)
 const id=category.id,knowledge=id==='knowledge'?previousKnowledge(previous):[]
 const direct=category.fields.length===1&&fields.length===1&&fields[0].shape?.members&&current?.entries.length>0
 if(stateView&&stateView!=='main')return <section className="lgd-dossier-panel" aria-label="状态资料">
  <StateSources source={stateView} path={path} person={person} previous={previous}/>
 </section>
 return <section className="lgd-dossier-panel" aria-label={category.label+'资料'}>
  {!stateView&&current?.entries.length>0&&<div className="lgd-main-caption">
   <span>Main · 已审{direct&&current.basis==='inference'?' · 分析推断':''}</span>
   {current.entryProof&&<span>依据章节</span>}
  </div>}
  {direct?<div className="lg-example-record lgd-dossier-direct" role="group" aria-label={fields[0].label}>
   <FieldValues field={fields[0]} direct/>
  </div>:<dl className="lg-example-record lg-example-fields">
   {id==='profile'&&(current?.entries.length>0?<RegistrationField label="一句话简介">{cardIntro(current.text)}</RegistrationField>:
    !current&&<ExtractedProfile person={person} showNames={!fields.some(f=>f.id==='names')}/>)}
   {fields.map(f=><RegistrationField label={f.label} key={f.id}><FieldValues field={f}/></RegistrationField>)}
  </dl>}
  {!fields.length&&(current?.entries.length>0?<p role="alert">当前目录无法识别这组登记字段。</p>:
   reviewed||registered&&previous&&!relatedLabels[id]&&id!=='profile'?<p className="lgd-muted">尚无{category.label}登记。</p>:null)}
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
   const read=pages?.read??requestStory
   const {records}=await read({action:'story-data',path,options:{id,active_only:true}},signal)
   const person=records.find(r=>r.id===id&&r.type==='entity'&&r.payload.entity_kind==='character')
   if(!person)throw Error('当前资料中找不到该人物。')
   return person
  }
  const part=action=>readDossier(action,path,{id},signal).then(value=>({value}),e=>({error:e.message}))
  Promise.all([record(),part('registeredCharacter'),part('character')]).then(([person,registered,previous])=>{
   if(signal.aborted)return
   capture(id,visit?.keyboard,!!visit?.restore)
   setView({person,registered,previous,visit,pages})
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
 const stamp=useContext(StoryPages)?.stamp
 const catalog=useDossierRead('registration')
 const {person,registered,previous,visit,root,open,pending,problem,goBack}=useCharacterPage(path,entry)
 const prior=visit?.back,onBack=goBack??exit
 const backLabel=prior?'返回'+prior.restore.name:exitLabel
 useDossierEscape(root,backLabel?null:onBack)
 const graph=useCharacterRelations(path,person,registered.value,previous.value,stamp?.data_revision,visit)
 return <article ref={root} className="lgd-dossier" data-person-id={person.id} aria-label={person.payload.name+'的人物卡'} aria-busy={!!pending}>
  <CharacterPage key={person.id} restore={visit?.restore} {...{path,person,prior,onBack,backLabel,catalog,registered,previous,graph,open,pending,problem}}/>
 </article>
}

function CharacterPage({path,person,prior,onBack,backLabel,catalog,registered,previous,graph,open,pending,problem,restore}){
 const [tab,setTab]=useState(restore?.tab??'profile')
 const [source,setSource]=useState(restore?.source??'main')
 function follow(peer,row,keyboard){
  open(peer,row,keyboard,{name,tab,source,page:graph.current,key:peer.key})
 }
 const areas=characterAreas(catalog.value).filter(c=>c.id!=='relation'||graph.selected)
 const state=areas.findIndex(item=>item.id==='state')
 if(state!==-1&&!areas[state].fields.some(f=>f.kind==='belief')&&!areas.some(item=>item.id==='knowledge'))areas.splice(state+1,0,{id:'knowledge',band:'outer',label:'认知',colorIndex:6,fields:[]})
 const active=areas.find(c=>c.id===tab)??areas[0]
 const stateTabs=active.id==='state'&&active.fields.some(f=>f.kind==='belief')
 const hasMain=stateTabs&&characterSection(active,registered.value,previous.value).fields.length>0
 const stateView=stateTabs?(source==='main'&&!hasMain?'state':source):null
 const toolbar=stateView&&<div className="lgd-main-caption">
  <StoryTabs label="状态来源" value={stateView} onChange={setSource} items={hasMain?[['main','Main · 已审'],...historyTabs]:historyTabs}/>
  <span>{stateView==='main'?(registered.value?.items.some(i=>i.module==='core@2.state'&&i.entryProof)?'依据章节':''):'提取记录'}</span>
 </div>
 const registeredName=registered.value?.items.find(i=>i.module==='core@2.profile')?.entries.find(e=>e.facet==='names')?.structured?.primary
 const name=registeredName||person.payload.name,showRelation=active.id==='relation'
 const role=characterRoleView(person.display?.character_role)
 const loaded=(catalog.value||catalog.error)&&(registered.value||registered.error)&&(previous.value||previous.error)
 useStoryReady(Boolean(loaded&&(!graph.loading||graph.error)))
 return <>
  <header className="lgd-section-head lgd-dossier-head">
   {backLabel&&<DossierBack label={backLabel} onBack={onBack}>
    {prior&&<>
     <PersonAvatar id={prior.id} description={prior.row.payload.description}/>
     <span>{prior.restore.name}</span>
    </>}
   </DossierBack>}
   <div className="lgd-dossier-title" aria-live="polite"><PersonAvatar id={person.id} description={person.payload.description}/>
    <div><h3>{name}</h3>{person.display?.character_role?.assignments?.length>0&&<small>{[role.roles,role.label,role.approval,chapterRange(role.scope)||role.scope].filter(Boolean).join(' · ')}</small>}</div>
   </div>
   <ReadError request={problem}/>
  </header>
  <div className="lgd-dossier-body">
   <DossierTabs label="人物" bands={bands} areas={areas} active={active} onSelect={setTab} toolbar={toolbar} scroll={!!stateView&&stateView!=='main'}
    resetKey={showRelation?graph.selected.key:stateView??active.id}>
    <ReadError request={catalog}/><ReadError request={registered}/>{previous.error!==registered.error&&<ReadError request={previous}/>}
    {showRelation?<RelationDetails name={name} peer={graph.selected}/>:loaded?<DossierPanel path={path} person={person} category={active} registered={registered.value} previous={previous.value} stateView={stateView}/>:
     <p role="status">正在读取人物登记…</p>}
   </DossierTabs>
  <CharacterRelations person={person} name={name} graph={graph} graphOnly={showRelation} onOpen={follow} pending={pending}
   dossierPending={!loaded} dossierError={registered.error||previous.error}/>
  </div>
 </>
}

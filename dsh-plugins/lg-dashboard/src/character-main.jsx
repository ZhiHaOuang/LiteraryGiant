import React,{useContext,useEffect,useState} from 'react'
import {StoryPages} from './story-preload.js'
import {RegistrationField,RegistrationValue} from '../../lg-storydata/src/registration-value.jsx'
import {characterAreas,characterSection,previousKnowledge,readDossier} from './character-sections.js'
import {cardIntro,chapterRange,characterRoleView,term} from './story-fields.js'
import {CharacterRelations,RelationDetails,useCharacterRelations} from './character-relations.jsx'
import {DossierBack,DossierTabs} from './dossier-reader.jsx'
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
function FieldValues({field}){
 const [page,setPage]=useState(0),slice=pageSlice(field.rows,page,3)
 return <>{slice.items.map(({item,entry})=>{
  const typed=Object.hasOwn(entry,'structured')
  const eventTitle=id=>item.related.find(target=>target.id===id)?.title
  const meta=[entry.scope,entry.time,item.basis==='inference'&&'分析推断',item.freshness==='stale'&&'来源已变化，待复核',
   entry.nature!=='observation'&&meanings[entry.nature],term(entry.stance),meanings[entry.status],meanings[entry.direction],
   eventTitle(entry.event_id),meanings[entry.event_relation]??term(entry.event_relation),eventTitle(entry.related_event_id)].filter(Boolean)
  return <div className="lg-example-value" key={item.module+'/'+entry.key} data-shared-label={typed&&field.shape?.members?.[0]?.label===field.label||undefined}>
   {!typed&&entry.target&&<strong className="lgd-dossier-target">{entry.target}</strong>}
   <RegistrationValue shape={typed?field.shape:'text'} value={typed?entry.structured:entry.value}/>
   {meta.length>0&&<small className="lgd-dossier-meta">{meta.join(' · ')}</small>}
  </div>
 })}
 <Pager {...slice} onPage={setPage} label={field.label+'分页'}/></>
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

function DossierPanel({path,person,category,registered,previous}){
 const {current,reviewed,fields}=characterSection(category,registered,previous)
 const id=category.id,knowledge=id==='knowledge'?previousKnowledge(previous):[]
 const direct=category.fields.length===1&&fields.length===1&&fields[0].shape?.members&&current?.entries.length>0
 return <section className="lgd-dossier-panel" aria-label={category.label+'资料'}>
  {direct?<div className="lg-example-record lgd-dossier-direct" role="group" aria-label={fields[0].label}>
   <FieldValues field={fields[0]}/>
  </div>:<dl className="lg-example-record lg-example-fields">
   {id==='profile'&&(current?.entries.length>0?<RegistrationField label="一句话简介">{cardIntro(current.text)}</RegistrationField>:
    !current&&<ExtractedProfile person={person} showNames={!fields.some(f=>f.id==='names')}/>)}
   {fields.map(f=><RegistrationField label={f.label} key={f.id}><FieldValues field={f}/></RegistrationField>)}
  </dl>}
  {!fields.length&&(current?.entries.length>0?<p role="alert">当前目录无法识别这组登记字段。</p>:
   reviewed||registered&&previous&&!relatedLabels[id]&&id!=='profile'?<p className="lgd-muted">尚无{category.label}登记。</p>:null)}
  {knowledge.length>0&&<div className="lg-example-record"><FieldValues field={{label:'人物认知',rows:knowledge}}/></div>}
  {relatedLabels[id]&&<>
   {(reviewed||knowledge.length>0)&&<h4 className="lgd-extract-heading">{relatedLabels[id]}</h4>}
   <Extracted path={path} person={person} section={id}/>
  </>}
 </section>
}

export function CharacterMain({path,person,onBack,backLabel='返回人物'}){
 const stamp=useContext(StoryPages)?.stamp
 const catalog=useDossierRead('registration')
 const [tab,setTab]=useState('profile')
 const registered=useDossierRead('registeredCharacter',path,{id:person.id},stamp)
 const previous=useDossierRead('character',path,{id:person.id},stamp)
 const graph=useCharacterRelations(path,person,registered.value,previous.value,stamp?.data_revision)
 const areas=characterAreas(catalog.value).filter(c=>c.id!=='relation'||graph.selected)
 const state=areas.findIndex(item=>item.id==='state')
 if(state!==-1&&!areas.some(item=>item.id==='knowledge'))areas.splice(state+1,0,{id:'knowledge',band:'outer',label:'认知',colorIndex:6,fields:[]})
 const active=areas.find(c=>c.id===tab)??areas[0]
 const registeredName=registered.value?.items.find(i=>i.module==='core@2.profile')?.entries.find(e=>e.facet==='names')?.structured?.primary
 const name=registeredName||person.payload.name,showRelation=active.id==='relation'
 const role=characterRoleView(person.display?.character_role)
 const loaded=(catalog.value||catalog.error)&&(registered.value||registered.error)&&(previous.value||previous.error)
 useStoryReady(Boolean(loaded&&(!graph.loading||graph.error)))
 return <article className="lgd-dossier" aria-label={person.payload.name+'的人物卡'}>
  <header className="lgd-section-head lgd-dossier-head">
   <DossierBack label={backLabel} onBack={onBack}/>
   <div className="lgd-dossier-title"><PersonAvatar id={person.id} description={person.payload.description}/>
    <div><h3>{name}</h3>{person.display?.character_role?.assignments?.length>0&&<small>{[role.roles,role.label,role.approval,chapterRange(role.scope)||role.scope].filter(Boolean).join(' · ')}</small>}</div>
   </div>
  </header>
  <div className="lgd-dossier-body">
   <DossierTabs label="人物" bands={bands} areas={areas} active={active} onSelect={setTab} resetKey={showRelation?graph.selected.key:active.id}>
    <ReadError request={catalog}/><ReadError request={registered}/>{previous.error!==registered.error&&<ReadError request={previous}/>}
    {showRelation?<RelationDetails name={name} peer={graph.selected}/>:loaded?<DossierPanel path={path} person={person} category={active} registered={registered.value} previous={previous.value}/>:
     <p role="status">正在读取人物登记…</p>}
   </DossierTabs>
  <CharacterRelations person={person} name={name} graph={graph} graphOnly={showRelation}
   dossierPending={!loaded} dossierError={registered.error||previous.error}/>
  </div>
 </article>
}

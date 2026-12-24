import React,{useEffect,useState} from 'react'
import {BookOpen} from 'lucide-react'
import {DossierBack,DossierReader,DossierTabs} from './dossier-reader.jsx'
import {materialSections,present} from './material-sections.js'
import {materialCard} from './material-cards.js'
import {MaterialTags,Pixel} from './material-collection.jsx'
import {RegistrationField} from '../../lg-storydata/src/registration-value.jsx'
import {requestBooks} from './api.js'
import {formatStoryTime} from './temporal-view-model.js'
import {characterRoleView,previousLabel,recordQualifier,term,evidenceLabel} from './story-fields.js'

import {storyFieldLabels as labels} from '../../lg-books/src/story-data/labels.js'
export {term}
export const roleLabel=role=>characterRoleView(role).label
function CharacterIdentity({role,onReference,directory}){
 if(!role)return null
 return <div className="lgd-character-identity"><h4>人物重要程度与叙事身份</h4>
  {!role.assignments.length?<p className="lgd-muted">当前阅读范围尚无有效评级记录。</p>:<>
   {role.status==='scoped'&&<p className="lgd-muted">以下身份按各自范围或时间记录，未作为全书等级。</p>}
   {role.status==='conflict'&&<p className="lgd-muted">全书评级存在不同意见，保留各自依据。</p>}
   {role.assignments.map(item=><div key={item.id} className="lgd-identity-assignment"><p><b>{term(item.prominence)}</b> · {item.roles.map(term).join('、')||'身份未指定'} <span className="lgd-badge">{term(item.approval)}</span></p>
    <p>{item.summary}</p><small>{item.scope.description} · {formatStoryTime(item.story_time,directory)}</small><button className="lgd-data-link" onClick={()=>onReference(item.id)}>查看评级依据</button>
   </div>)}
  </>}
 </div>
}
function Value({value,directory,onReference}){
 if(value===null||value==='')return <span className="lgd-muted">未确定／未登记</span>
 if(Array.isArray(value))return <span className="lgd-record-values">{value.map((v,i)=><span key={i}><Value value={v} directory={directory} onReference={onReference}/></span>)}</span>
 if(typeof value==='object')return <dl className="lgd-data-fields">{Object.entries(value).map(([key,item])=><React.Fragment key={key}><dt>{labels[key]??key}</dt><dd><Value value={item} directory={directory} onReference={onReference}/></dd></React.Fragment>)}</dl>
 if(directory[value])return <button className="lgd-data-link" onClick={()=>onReference(value)}>{directory[value].title}</button>
 return <span>{term(String(value))}</span>
}

function Fields({r,keys,refs}){
 return keys.map(key=><RegistrationField key={key} label={key==='previous_record'?previousLabel(r.type):labels[key]??key}>
  {key==='topic'?r.payload[key]:<Value value={r.payload[key]} {...refs}/>}
 </RegistrationField>)
}

// The character reader follows story relationships. Archive and revision controls belong to the record browser.
const characterFields={
 portrait:['aspect','description','counterevidence'],state:['facet','value','trigger_event','previous_record'],
 knowledge:['topic','proposition','stance','acquired_by','trigger_event','previous_record'],
 relation:['subject','object','relation','description','trigger_event','previous_record'],
 event:['action','outcome','actors','location','motivation','scene'],entity:['name','aliases','description']
}
function CharacterReading({r,subject,refs}){
 const p=r.payload
 const peer=r.type==='relation'&&refs.directory[p.subject===subject?p.object:p.subject]?.title
 const heading=peer?[peer,p.relation].filter(Boolean).join(' · '):r.display?.title??r.title
 const fields=(characterFields[r.type]??Object.keys(p)).filter(key=>present(p[key]))
 const timed=r.type==='state'||r.type==='knowledge'
 return <article className="lgd-data-entry lgd-character-reading">
  <h4>{heading}</h4>
  <dl className="lg-example-record lg-example-fields">
   <Fields r={r} keys={fields} refs={refs}/>
   {!fields.length&&<RegistrationField label="内容">{r.summary}</RegistrationField>}
   {timed&&r.story_time&&<RegistrationField label="故事时间">{formatStoryTime(r.story_time,refs.directory)}</RegistrationField>}
   {r.scope.description&&<RegistrationField label="适用范围">{r.scope.description}</RegistrationField>}
  </dl>
  <small className="lgd-dossier-meta">{[term(r.approval),r.basis==='inference'&&'分析推测',evidenceLabel(r.display),
   r.freshness!=='current'&&term(r.freshness)].filter(Boolean).join(' · ')}</small>
 </article>
}

function Evidence({record:r,chapters}){
 return <aside className="lgd-data-evidence" aria-label="原文依据">
  <div className="lgd-relation-head"><h4><BookOpen aria-hidden="true"/>原文依据</h4><small>{r.evidence.length} 处</small></div>
  <DossierReader label="原文依据">
   {r.evidence.map((e,i)=><blockquote key={i}>
    <p>{e.quote}</p><cite>{chapters.find(c=>c.id===e.document_id)?.title??'正文'} · 第 {e.paragraph} 段 · 版本 {e.version_id}</cite>
   </blockquote>)}
   {r.author_note&&<p>作者依据 · {r.author_note}</p>}
   {!r.author_note&&!r.evidence.length&&<p className="lgd-muted">暂无原文依据</p>}
   {r.freshness!=='current'&&<p className="lgd-pending-badge">{term(r.freshness)}</p>}
   {r.confirmed_revision&&r.approval==='candidate'&&<p className="lgd-muted">此候选尚未替代此前作者确认的版本。</p>}
  </DossierReader>
 </aside>
}

function RecordHistory({path,id}){
 const [history,setHistory]=useState(null),[error,setError]=useState('')
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  requestBooks({action:'story-data-history',path,id},signal).then(value=>{if(!signal.aborted)setHistory(value)})
   .catch(e=>{if(!signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[path,id])
 if(error)return <p role="alert">{error}</p>
 if(!history)return <p role="status">正在读取修订历史…</p>
 return <dl className="lg-example-record lg-example-fields">{history.map(h=><RegistrationField key={h.revision}
  label={term(h.approval)+' · '+new Date(h.created_at).toLocaleString()}>{h.record.summary}</RegistrationField>)}</dl>
}

function Context({r,refs}){
 const time=r.story_time
 return <>
  <RegistrationField label="故事时间">{formatStoryTime(time,refs.directory)}</RegistrationField>
  {[[time.offset?.anchor_event,'参照事件'],[time.after_event,'开始事件'],[time.before_event,'结束事件']].map(([id,label])=>
   id?<RegistrationField label={label} key={label}><Value value={id} {...refs}/></RegistrationField>:null)}
  {r.scope.description&&<RegistrationField label="适用范围">{r.scope.description}</RegistrationField>}
  {r.scope.targets.length>0&&<RegistrationField label="适用对象"><Value value={r.scope.targets} {...refs}/></RegistrationField>}
 </>
}

function Links({r,refs}){
 const visibility=r.display?.reader_visibility
 return <>
  <CharacterIdentity role={r.display?.character_role} {...refs}/>
  {visibility&&<RegistrationField label="读者揭露">
   {({revealed:'已有明确揭露记录',unrevealed:'未向读者揭露',unmarked:'尚未标记'})[visibility.state]}
   {visibility.revelations.map(item=><button key={item.id} className="lgd-data-link" onClick={()=>refs.onReference(item.id)}>
    {item.presentation==='hint'?'暗示':'揭露'}依据 · {term(item.approval)}</button>)}
  </RegistrationField>}
  {r.links.map((l,i)=><RegistrationField key={i} label={term(l.relation)}>
   <Value value={l.target} {...refs}/>{l.explanation&&<p>{l.explanation}</p>}
  </RegistrationField>)}
 </>
}

export function StoryRecord({record:r,path,data,onReference,personField,section,onBack,backLabel,tabs}){
 const [tab,setTab]=useState(()=>tabs?.current.get(r.id)??'overview')
 function selectTab(id){tabs?.current.set(r.id,id);setTab(id)}
 const refs={directory:data.directory,onReference}
 if(personField)return <CharacterReading r={r} subject={personField} refs={refs}/>
 const type=['entity','scene','world_rule'].includes(r.type)?'world':'plot'
 const face=materialCard(r,type,'',data.directory)
 const label=(face?type:section)==='world'?'环境':'情节'
 const bands=[{id:'main',label:label+'概览'},{id:'context',label:'关联与时序'}]
 const areas=materialSections(r,face?.tags.length),active=areas.find(a=>a.id===tab)??areas[0]
 const title=face?.title??r.display?.title??r.title
 const meta=[face?.kind??data.catalog?.[r.type]?.label,face?.visibility,face?.chapter,term(r.basis),term(r.approval),face?.freshness].filter(Boolean)
 return <article className="lgd-dossier lgd-data-entry" aria-label={title+'的资料'}>
  <header className="lgd-section-head lgd-dossier-head">
   {onBack&&<DossierBack label={backLabel} onBack={onBack}/>}
   <div className="lgd-dossier-title">
    {face?<Pixel tag={face.icon}/>:<BookOpen aria-hidden="true"/>}
    <div><h3>{title}</h3><small>{[...new Set(meta)].join(' · ')}</small></div>
   </div>
  </header>
  <div className="lgd-dossier-body">
   <DossierTabs label={label} bands={bands} areas={areas} active={active} onSelect={selectTab}>
    {active.id==='history'?<RecordHistory path={path} id={r.id}/>:<dl className="lg-example-record lg-example-fields">
     {active.id==='overview'&&<>
      {r.summary&&!active.fields.some(k=>r.payload[k]===r.summary)&&<RegistrationField label="概述">{r.summary}</RegistrationField>}
      {recordQualifier(r)&&!face&&<RegistrationField label="类别">{recordQualifier(r)}</RegistrationField>}
      {!!r.related_changed.length&&<RegistrationField label="关联资料待复核"><Value value={r.related_changed} {...refs}/></RegistrationField>}
     </>}
     {active.fields&&<Fields r={r} keys={active.fields} refs={refs}/>}
     {active.id==='tags'&&<RegistrationField label="Story Data"><MaterialTags tags={face.tags}/></RegistrationField>}
     {active.id==='time'&&<Context r={r} refs={refs}/>}
     {active.id==='links'&&<Links r={r} refs={refs}/>}
    </dl>}
   </DossierTabs>
   <Evidence record={r} chapters={data.chapters}/>
  </div>
 </article>
}

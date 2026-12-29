import React,{useContext,useEffect,useState} from 'react'
import {StoryPages} from './story-preload.js'
import {ExtractedQuotes} from '../../lg-storydata/src/main-quotes.jsx'
import {StoryTabs} from './story-tabs.jsx'
import {useInventory} from '../../lg-storydata/src/use-inventory.js'
import {ExtractedPassages,PassageRows} from '../../lg-storydata/src/summary-references.jsx'
import {BookOpen} from 'lucide-react'
import {DossierBack,DossierReader,DossierTabs} from './dossier-reader.jsx'
import {materialSections,present} from './material-sections.js'
import {materialCard} from './material-cards.js'
import {MaterialTags,Pixel} from './material-collection.jsx'
import {RegistrationField} from '../../lg-storydata/src/registration-value.jsx'
import {requestBooks} from './api.js'
import {sourceStatus} from './story-sections-data.js'
import {formatStoryTime} from './temporal-view-model.js'
import {referenceFields} from '../../lg-books/src/story-data/reference-fields.js'
import {comparisonActors,comparisonRows,readingProof,coveredBeliefFields,displayValue,characterRoleView,observationLinks,previousLabel,recordQualifier,term,evidenceLabel} from './story-fields.js'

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
function Value({value,...refs}){
 if(value===null||value==='')return <span className="lgd-muted">未确定／未登记</span>
 if(Array.isArray(value))return <span className="lgd-record-values">{value.map((v,i)=><span key={i}><Value value={v} {...refs}/></span>)}</span>
 if(typeof value==='object')return <dl className="lgd-data-fields">{Object.entries(value).map(([key,item])=><React.Fragment key={key}><dt>{labels[key]??key}</dt><dd><Value value={item} {...refs}/></dd></React.Fragment>)}</dl>
 const part=displayValue(value,refs)
 if(part.id)return <button className="lgd-data-link" onClick={()=>refs.onReference(part.id)}>{part.text}</button>
 return <span className={part.missing?'lgd-muted':undefined}>{part.text}</span>
}

function Fields({r,keys,refs}){
 const fields=referenceFields(r.type)
 return keys.map(key=><RegistrationField key={key} label={key==='previous_record'?previousLabel(r.type):labels[key]??key}>
  {key==='topic'?r.payload[key]:<Value value={r.payload[key]} {...refs} reference={Object.hasOwn(fields,key)}/>}
 </RegistrationField>)
}

// The character reader follows story relationships. Archive and revision controls belong to the record browser.
const characterFields={
 portrait:['aspect','description','counterevidence'],state:['facet','value','trigger_event','previous_record'],
 knowledge:['proposition','stance','acquired_by','trigger_event','previous_record'],
 relation:['subject','object','relation','description','trigger_event','previous_record'],
 event:['action','outcome','actors','location','motivation','scene'],entity:['name','aliases','description']
}
function CharacterReading({r,subject,refs,path,data,through}){
 const directory=useContext(StoryPages)?.directory
 const proof=readingProof(r,subject,data,directory,through)
 const p=r.payload
 const peer=r.type==='relation'&&refs.directory[p.subject===subject?p.object:p.subject]?.title
 const heading=peer?[peer,p.relation].filter(Boolean).join(' · '):r.display?.title??r.title
 const covered=coveredBeliefFields(r,heading,through)
 const fields=(characterFields[r.type]??Object.keys(p)).filter(key=>!covered.includes(key)&&present(p[key]))
 const timed=r.type==='state'||r.type==='knowledge'
 const {later,interval}=observationLinks(r,refs.directory)
 return <article className="lgd-data-entry lgd-character-reading">
  <h4>{heading}</h4>
  <dl className="lg-example-record lg-example-fields">
   <Fields r={r} keys={fields} refs={refs}/>
   {later.length>0&&<RegistrationField label={r.type==='knowledge'?'后续认知':r.type==='relation'?'后续关系':'后续状态'}>
    <span className="lgd-record-values">{later.map(item=><span key={item.id}>
     <button type="button" className="lgd-data-link" onClick={()=>refs.onReference(item.id)}>{item.title}</button> <small className="lgd-muted">{item.status}</small>
    </span>)}</span>
   </RegistrationField>}
   {!fields.length&&!covered.length&&<RegistrationField label="内容">{r.summary}</RegistrationField>}
   {timed&&r.story_time&&<RegistrationField label="故事时间">{interval||formatStoryTime(r.story_time,refs.directory)}</RegistrationField>}
   {r.scope.description&&<RegistrationField label="适用范围">{r.scope.description}</RegistrationField>}
  </dl>
  <small className="lgd-dossier-meta">{[term(r.approval),r.basis==='inference'&&'分析推测',evidenceLabel(r.display),
   r.freshness!=='current'&&term(r.freshness)].filter(Boolean).join(' · ')}</small>
  {proof&&<ExtractedQuotes path={path} item={proof} chapters={r.display.source_chapters} compact={false}>
   {proof.canComparePassages&&<ExtractedPassages path={path} item={proof} chapters={r.display.source_chapters} compact={false}/>}
  </ExtractedQuotes>}
 </article>
}

function Comparisons({record,path,names,chapters}){
 const [attempt,retry]=useState(0)
 const {value,error}=useInventory('extractionComparisons',path,{id:record.id,revision:record.revision},attempt)
 if(!value&&!error)return <small role="status">正在按引文核对…</small>
 const rows=value&&comparisonRows(value,record,chapters,names)
 if(!rows)return <div role="alert">无法核对，请刷新此记录。 <button type="button" onClick={()=>retry(n=>n+1)}>重试</button></div>
 if(!rows.length)return <p className="lgd-muted">未找到参与人物在这些段落中可核对的认知或能力登记。</p>
 return <>
  <small className="lgd-muted">{rows.length} / {value.paragraphs} 段 · 只看各段当时的登记，可能涉及其他事项。</small>
  {rows.map(({position,quotes,actors},i)=><section className="lgd-quote-comparison" key={i}>
   <blockquote>
    <cite>第 {position.chapter} 章{position.scene?' · 第 '+position.scene+' 场':''} · 第 {position.sceneParagraph??position.paragraph} 段</cite>
    {quotes.map((text,j)=><p key={j}>{text}</p>)}
   </blockquote>
   {actors.map(g=><PassageRows value={g} heading={g.title} key={g.slot}/>)}
  </section>)}
 </>
}

function Evidence({record:r,path,data,through,source}){
 const {chapters}=data
 const directory=useContext(StoryPages)?.directory
 const names=!source&&comparisonActors(r,data,directory,through)
 const [tab,setTab]=useState('quotes')
 const show=names&&tab==='compare'
 return <aside className="lgd-data-evidence" aria-label="原文依据" data-compare={show||undefined}>
  <div className="lgd-relation-head"><h4><BookOpen aria-hidden="true"/>原文依据</h4>
   {names?<StoryTabs label="依据内容" items={[['quotes','原文 · '+r.evidence.length],['compare','同段登记']]} value={tab} onChange={setTab}/>:
    <small>{r.evidence.length} 处</small>}
  </div>
  {show&&<section className="lgd-quote-comparisons" aria-label="逐段核对" tabIndex={0}>
   <Comparisons record={r} path={path} names={names} chapters={chapters}/>
  </section>}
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
   id?<RegistrationField label={label} key={label}><Value value={id} {...refs} reference/></RegistrationField>:null)}
  {r.scope.description&&<RegistrationField label="适用范围">{r.scope.description}</RegistrationField>}
  {r.scope.targets.length>0&&<RegistrationField label="适用对象"><Value value={r.scope.targets} {...refs} reference/></RegistrationField>}
 </>
}

function Links({r,refs}){
 const visibility=r.display?.reader_visibility
 return <>
  <CharacterIdentity role={r.display?.character_role} {...refs}/>
  {visibility&&<RegistrationField label="读者揭示">
   {!visibility.revelations?.length&&'当前范围内未关联揭示记录，读者是否知晓尚不确定。'}
   {visibility.revelations?.map(item=><button key={item.id} className="lgd-data-link" onClick={()=>refs.onReference(item.id)}>
    {term(item.presentation)}依据 · {term(item.approval)}</button>)}
  </RegistrationField>}
  {r.links.map((l,i)=><RegistrationField key={i} label={term(l.relation)}>
   <Value value={l.target} {...refs} reference/>{Object.hasOwn(refs.directory,l.target)&&l.explanation&&<p>{l.explanation}</p>}
  </RegistrationField>)}
 </>
}

export function StoryRecord({record:r,path,data,onReference,personField,section,onBack,backLabel,tabs,through}){
 const [tab,setTab]=useState(()=>tabs?.current.get(r.id)??'overview')
 function selectTab(id){tabs?.current.set(r.id,id);setTab(id)}
 // A historical source carries its own evidence. Current titles and history links
 // are intentionally unavailable here, so following a reference cannot switch scopes.
 const source=section==='source'
 const refs={directory:source?Object.create(null):data.directory,onReference,source}
 if(personField)return <CharacterReading r={r} subject={personField} refs={refs} path={path} data={data} through={through}/>
 const type=['entity','scene','world_rule'].includes(r.type)?'world':'plot'
 const face=source?null:materialCard(r,type,'',data.directory)
 const label=source?'提取':r.payload.entity_kind==='character'?'人物':(face?type:section)==='world'?'环境':'情节'
 const bands=[{id:'main',label:label+'概览'},{id:'context',label:'关联与时序'}]
 const boundedBelief=through&&r.type==='knowledge'
 const areas=materialSections(r,face?.tags.length,through).filter(a=>a.id==='history'?!source&&!through:!source||a.id!=='links')
 const active=areas.find(a=>a.id===tab)??areas[0]
 const title=source?r.title:face?.title??r.display?.title??r.title
 const meta=[face?.kind??data.catalog?.[r.type]?.label,face?.visibility,face?.chapter,term(r.basis),source?sourceStatus(r):term(r.approval),face?.freshness].filter(Boolean)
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
      {!boundedBelief&&r.summary&&!active.fields.some(k=>r.payload[k]===r.summary)&&<RegistrationField label="概述">{r.summary}</RegistrationField>}
      {!boundedBelief&&recordQualifier(r)&&!face&&<RegistrationField label="类别">{recordQualifier(r)}</RegistrationField>}
      {!!r.related_changed.length&&<RegistrationField label="关联资料待复核"><Value value={r.related_changed} {...refs} reference/></RegistrationField>}
     </>}
     {active.fields&&<Fields r={r} keys={active.fields} refs={refs}/>}
     {active.id==='tags'&&<RegistrationField label="Story Data"><MaterialTags tags={face.tags}/></RegistrationField>}
     {active.id==='time'&&<Context r={r} refs={refs}/>}
     {active.id==='links'&&<Links r={r} refs={refs}/>}
    </dl>}
   </DossierTabs>
   <Evidence key={r.revision} record={r} path={path} data={data} through={through} source={source}/>
  </div>
 </article>
}

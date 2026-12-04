import React,{useState} from 'react'
import {RegistrationField} from '../../lg-storydata/src/registration-value.jsx'
import {requestBooks} from './api.js'
import {formatStoryTime} from './temporal-view-model.js'
import {firstSentence,characterRoleView,previousLabel,recordQualifier,term} from './story-fields.js'

import {storyFieldLabels as labels} from '../../lg-books/src/story-data/labels.js'
export {term}
const categoryLabels={role_assignment:'人物叙事身份',entity:'人物与实体',portrait:'人物性格与侧写',analysis:'情节梗概与分析'}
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
 if(Array.isArray(value))return value.length?<ul>{value.map((v,i)=><li key={i}><Value value={v} directory={directory} onReference={onReference}/></li>)}</ul>:<span className="lgd-muted">未登记</span>
 if(typeof value==='object')return <dl className="lgd-data-fields">{Object.entries(value).map(([key,item])=><React.Fragment key={key}><dt>{labels[key]??key}</dt><dd><Value value={item} directory={directory} onReference={onReference}/></dd></React.Fragment>)}</dl>
 if(directory[value])return <button className="lgd-data-link" onClick={()=>onReference(value)}>{directory[value].title}</button>
 return <span>{term(String(value))}</span>
}
function CharacterExcerpt({r,subject,directory}){
 const p=r.payload
 const peer=r.type==='relation'&&directory[p.subject===subject?p.object:p.subject]?.title
 const heading=peer?[peer,p.relation].filter(Boolean).join(' · '):r.display?.title??r.title
 const qualifier=r.type==='knowledge'?[term(p.stance),recordQualifier(r)].filter(Boolean).join(' · '):''
 const text=firstSentence(p.description||p.value||p.proposition||r.summary)
 const source=r.display?.source
 return <span className="lgd-dossier-excerpt"><strong>{heading}</strong>
  {text&&text!==heading&&<span>{text}</span>}
  <small>{[qualifier,term(r.approval),r.basis==='inference'&&'分析推测',source&&'第 '+source.chapter+' 章',
   r.freshness!=='current'&&term(r.freshness)].filter(Boolean).join(' · ')}</small>
 </span>
}
// The character reader follows story relationships. Archive and revision controls belong to the record browser.
const characterFields={
 portrait:['aspect','description','counterevidence'],state:['facet','value','trigger_event','previous_record'],
 knowledge:['topic','proposition','stance','acquired_by','trigger_event','previous_record'],
 relation:['subject','object','relation','description','trigger_event','previous_record'],
 event:['action','outcome','actors','location','motivation','scene'],entity:['name','aliases','description']
}
function CharacterReading({r,subject,data,onReference,open,onToggle}){
 const fields=(characterFields[r.type]??[]).filter(key=>{
  const v=r.payload[key]
  return v!=null&&v!==''&&(!Array.isArray(v)||v.length>0)
 })
 return <details className="lgd-data-entry" open={open}><summary onClick={e=>{e.preventDefault();onToggle()}}>
  <CharacterExcerpt r={r} subject={subject} directory={data.directory}/>
 </summary>{open&&<dl className="lg-example-record lg-example-fields lgd-character-reading">
  {fields.map(key=><RegistrationField key={key} label={key==='previous_record'?previousLabel(r.type):labels[key]}>
   <Value value={r.payload[key]} directory={data.directory} onReference={onReference}/>
  </RegistrationField>)}
  {!fields.length&&<RegistrationField label="内容">{r.summary}</RegistrationField>}
  {r.scope.description&&<RegistrationField label="适用范围">{r.scope.description}</RegistrationField>}
 </dl>}</details>
}

export function StoryRecord({record:r,path,data,onReference,open,onToggle,personField}){
 const [history,setHistory]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 async function loadHistory(){setLoading(true);setError('');try{setHistory(await requestBooks({action:'story-data-history',path,id:r.id}))}catch(e){setError(e.message)}finally{setLoading(false)}}
 if(personField)return <CharacterReading r={r} subject={personField} data={data} open={open} onToggle={onToggle} onReference={onReference}/>
 const display=r.display,source=display?.source,identity=characterRoleView(display?.character_role),qualifier=recordQualifier(r)
 return <details className="lgd-data-entry" open={open}><summary onClick={e=>{e.preventDefault();onToggle()}}>
  <span className="lgd-data-chevron" aria-hidden="true">{open?'⌄':'›'}</span>
  <span className="lgd-data-heading"><strong>{display?.title??r.title}</strong><span className="lgd-data-subtitle">
   <span className="lgd-data-kind">{categoryLabels[r.type]??data.catalog?.[r.type]?.label??display?.category}{display?.facet&&` · ${display.facet}`}</span>
   <span>{source?`来源第 ${source.chapter} 章 · 第 ${source.paragraph} 段`:'未定位章节'}</span>
   {display?.source_chapters?.length>1&&<span>来源章节：{display.source_chapters.join('、')}</span>}
   {qualifier&&<span>{qualifier}</span>}
   {r.type==='entity'&&<span>关联 {display?.related_count??0} 条</span>}
   {display?.character_role&&<span className="lgd-role-level">{identity.label}{identity.detail&&` · ${identity.detail}`}</span>}
   {identity.scope&&<span>{identity.scope}</span>}
  </span></span>
  <span className="lgd-data-tags"><span className="lgd-badge">{term(r.basis)}</span><span className="lgd-badge">{term(r.approval)}</span>{r.freshness!=='current'&&<span className="lgd-pending-badge">{term(r.freshness)}</span>}</span>
 </summary>
  {display?.title!==r.title&&<p className="lgd-muted">原始标题：{r.title}</p>}
  <p>{r.summary}</p>
  <CharacterIdentity role={display?.character_role} onReference={onReference} directory={data.directory}/>
  {display?.reader_visibility&&<p className="lgd-muted">读者揭露：{display.reader_visibility.state==='revealed'?'已有明确揭露记录':'尚未标记'} {display.reader_visibility.revelations.map(item=><button key={item.id} className="lgd-data-link" onClick={()=>onReference(item.id)}>查看{item.presentation==='hint'?'暗示':'揭露'}依据 · {term(item.approval)}</button>)}</p>}
  <dl className="lgd-data-fields">{Object.entries(r.payload).map(([k,v])=><React.Fragment key={k}><dt>{k==='previous_record'?previousLabel(r.type):labels[k]??k}</dt><dd>{k==='topic'?<span>{v||'未登记'}</span>:<Value value={v} directory={data.directory} onReference={onReference}/>}</dd></React.Fragment>)}</dl>
  <div className="lgd-data-context"><span>适用范围：{r.scope.description}</span><span>故事时间：{formatStoryTime(r.story_time,data.directory)}</span>
   {r.story_time.offset?.anchor_event&&<span>参照事件：<Value value={r.story_time.offset.anchor_event} directory={data.directory} onReference={onReference}/></span>}
   {r.story_time.after_event&&<span>开始事件：<Value value={r.story_time.after_event} directory={data.directory} onReference={onReference}/></span>}
   {r.story_time.before_event&&<span>结束事件：<Value value={r.story_time.before_event} directory={data.directory} onReference={onReference}/></span>}</div>
  {r.links.length>0&&<div className="lgd-data-links">{r.links.map((l,i)=><p key={i}>{term(l.relation)} <Value value={l.target} directory={data.directory} onReference={onReference}/>：{l.explanation}</p>)}</div>}
  {!!r.related_changed.length&&<p className="lgd-muted">关联记录已有变化，需复核：{r.related_changed.map(id=>data.directory[id]?.title??id).join('、')}</p>}
  {r.confirmed_revision&&r.approval==='candidate'&&<p className="lgd-muted">此候选尚未替代此前作者确认的版本。</p>}
  <details className="lgd-data-evidence"><summary>原文依据 · {r.evidence.length} 处</summary>{r.evidence.map((e,i)=><blockquote key={i}><p>{e.quote}</p><cite>{data.chapters.find(c=>c.id===e.document_id)?.title??'正文'} · 第 {e.paragraph} 段 · 版本 {e.version_id}</cite></blockquote>)}{r.author_note&&<p>作者依据：{r.author_note}</p>}<small>{r.freshness==='current'?'引文位置已校验；解释是否成立仍需审阅。':'来源已变化或不可用，请重新核对引文与解释。'}</small></details>
  <button className="lgd-data-history" disabled={loading} onClick={loadHistory}>{loading?'读取中…':'查看修订历史'}</button>
  {error&&<p role="alert">{error}</p>}{history&&<ol className="lgd-data-revisions">{history.map(h=><li key={h.revision}>{term(h.approval)} · {new Date(h.created_at).toLocaleString()}<p>{h.record.summary}</p></li>)}</ol>}
 </details>
}

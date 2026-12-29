import React,{useState} from 'react'
import {BeliefBasis,BeliefCheck,BeliefEdition,beliefHeading,BeliefIndex,BeliefStatement,ReviewLocations,RegistrationValue,ReviewDisclosure,SkillMember,skillHistory,skillMembers,previousSkillMember} from '../../lg-storydata/src/registration-value.jsx'
import {MainQuotes} from '../../lg-storydata/src/main-quotes.jsx'
import {RetiredBeliefs} from '../../lg-storydata/src/retired-beliefs.jsx'
import {NameSources} from '../../lg-storydata/src/name-sources.jsx'
import {sameNameGroup} from '../../lg-storydata/src/name-sources-view.js'
import {beliefLabels,entryView} from './character-sections.js'
import {term} from './story-fields.js'
import {summaryCitations} from './story-sections-data.js'
import {Pager} from './temporal-view.jsx'
import {pageSlice} from './temporal-view-model.js'

const meanings={observation:'原文所见',belief:'人物判断','public-claim':'公开说法',appraisal:'他人评价',plan:'规划',intention:'人物意图',
 interpretation:'解释性推断',scene:'当场',phase:'阶段','long-term':'长期',active:'进行中',blocked:'受阻',paused:'搁置',achieved:'达成',
 outgoing:'本人物对对方',incoming:'对方对本人物',mutual:'双向',public:'公开',private:'私下',triggers:'触发',impedes:'阻碍',revises:'修正',after:'后于'}

function EvidenceChapters({chapters,positions}){
 if(!chapters?.length)return null
 const label=chapters.length<=4?'第 '+chapters.join('、')+' 章':'共 '+chapters.length+' 章'
 const point=positions?.length===1?positions[0]:null
 const detail=point?.scene?' · 场景 '+point.scene+' 第 '+point.sceneParagraph+' 段':
  point?' · 第 '+point.paragraph+' 段':positions?.length>1?' · '+positions.length+' 处':''
 const caption=<small className="lgd-proof-chapters" aria-label={'依据章节 '+chapters.join('、')+detail}>{label}{detail&&<span>{detail}</span>}</small>
 if(!positions||positions.length<2)return caption
 const lines=summaryCitations({freshness:'current',sourcePositions:positions})
 return lines.length?<details className="lgd-proof-points">
  <summary>{caption}</summary>
  {lines.map(line=><div key={line}>{line}</div>)}
 </details>:caption
}

function CurrentBelief({path,item,entry,value,proof,target}){
 const [open,toggle]=useState(false)
 const direct=path&&proof?.sourcePositions?.length===1
 const location=<EvidenceChapters chapters={proof?.chapters} positions={proof?.sourcePositions}/>
 const p=proof?.sourcePositions?.[0]
 const label=direct&&'查看原句 · 第 '+p.chapter+' 章'+(p.scene?' · 场景 '+p.scene:'')+' · 第 '+(p.sceneParagraph??p.paragraph)+' 段'
 return <div className="lgd-current-belief">
  <div><strong>{beliefHeading(value,target)}</strong>
   <span className="lg-reg-labels"><b>{value.method==='未知'?'来源未知':value.method}</b></span>
   <BeliefEdition revision={item.revision} entry={entry} proof={proof}/>
   {direct?<button type="button" className="lg-quote-trigger" aria-expanded={open} aria-label={label}
    onClick={()=>toggle(v=>!v)}>{location}</button>:location}
  </div>
  <BeliefStatement value={value}/><BeliefIndex value={value}/>
  {(!direct||open)&&<MainQuotes path={path} item={item} entry={entry} inline={direct}/>}
  <BeliefBasis proof={proof} value={value}/>
 </div>
}

function PreviousBelief({proof,entry,revision}){
 if(!proof?.previousBelief||proof.freshness!=='current'||entry.changedAtRevision>revision)return null
 const trail=[proof.previousBelief,...(Array.isArray(proof.earlierBeliefs)?proof.earlierBeliefs.slice(0,5):[])]
 let before=entry.changedAtRevision,later=entry.structured
 const rows=[]
 for(const older of trail){
  if(!Number.isSafeInteger(older?.revision)||!(older.revision>0&&older.revision<before)
    ||!Array.isArray(older.chapters)||!older.chapters.every(n=>Number.isSafeInteger(n)&&n>0)
    ||![older.conclusion,older.method,older.stance].every(v=>typeof v==='string'&&v.length))break
  const basisOnly=older.stance===later.stance&&older.conclusion===later.conclusion
  rows.push({...older,basisOnly})
  before=older.revision
  later=older
 }
 if(!rows.length)return null
 return <details className="lgd-prior-belief">
  <summary>{rows.length===1?(rows[0].basisOnly?'获知方式修订前':'上次判断')+' · 已审档案 v'+rows[0].revision:
   '判断记录 · '+rows.length+' 个已审旧版'}</summary>
  {rows.map(item=><div className="lgd-belief-version" key={item.revision}>
   {rows.length>1&&<strong>{item.basisOnly?'获知方式修订前':'此前判断'} · v{item.revision}</strong>}
   <div className="lgd-dossier-meta">{item.method} · {item.chapters.length?
    <EvidenceChapters chapters={item.chapters} positions={item.sourcePositions}/>:'章节待定位'}</div>
   <BeliefStatement value={item}/>
   <BeliefBasis proof={item} value={item}/>
  </div>)}
 </details>
}

function PreviousSkill({proof,field,entry,revision}){
 const [open,setOpen]=useState(false)
 if(!proof?.previousSkill||entry.suspended||entry.changedAtRevision>revision)return null
 const changes=Object.entries(proof.previousSkill).flatMap(([member,head])=>{
  const label=field.shape.members.find(f=>f.id===member)?.label
  if(!label||!Object.hasOwn(entry.structured,member)||!previousSkillMember(proof,member))return []
  return skillHistory(head,entry.changedAtRevision).map((old,i)=>({member,label,old,cleared:!i&&entry.structured[member]===null}))
 })
 if(!changes.length)return null
 return <details className="lgd-prior-skill" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>{entry.structured.name} · 此前记录</summary>
  {open&&changes.map(({member,label,old,cleared})=><div className="lgd-skill-version" key={member+':'+old.revision}>
   <div>原{label} · 已审 v{old.revision} → v{old.revision+1}</div>
   <span>{old.value}</span>
   <div className="lgd-dossier-meta">原依据 <EvidenceChapters chapters={old.chapters} positions={old.sourcePositions}/> · {cleared?'撤下':'修订'}依据 <EvidenceChapters chapters={old.updatedChapters} positions={old.updatedSourcePositions}/></div>
  </div>)}
 </details>
}

export function FieldValues({field,path,direct=false,continuous=false,identify}){
 // Expanded history can push a nested pager onto an otherwise empty page.
 // The state panel has its own scrolling region, so keep its rows together.
 const [page,setPage]=useState(0),slice=pageSlice(field.rows,page,continuous?Math.max(1,field.rows.length):3)
 const labels=field.kind==='belief'?beliefLabels(field.rows,identify):null
 const names=labels&&path&&sameNameGroup(slice.items)
 return <>{names&&<NameSources path={path} group={names}/>}{slice.items.map(({item,entry})=>{
  const typed=Object.hasOwn(entry,'structured')
  const belief=field.kind==='belief'&&entry.structured
  const target=belief&&(names?.target??labels.get(entry))
  const eventTitle=id=>{
   const target=item.related.find(target=>target.id===id)
   return target?.freshness==='stale'?target.title+' · 关联来源待复核':target?.title
  }
  const {proof,warning,current}=entryView(item,entry)
  const skill=direct&&field.id==='skill'
  const members=skill?item.entryProof?.[entry.key]:proof
  const byField=direct&&typed&&entry.structured&&field.shape?.members&&members&&(Object.keys(members.fields).length>0||skill&&warning)
  const meta=[entry.scope,entry.time,!belief&&!direct&&item.basis==='inference'&&'分析推断',
   !belief&&entry.nature!=='observation'&&meanings[entry.nature],term(entry.stance),meanings[entry.status],meanings[entry.direction],
   eventTitle(entry.event_id),meanings[entry.event_relation]??term(entry.event_relation),eventTitle(entry.related_event_id)].filter(Boolean)
  return <div className="lg-example-value" key={item.module+'/'+entry.key} data-shared-label={typed&&field.shape?.members?.[0]?.label===field.label||undefined}>
   {belief&&(proof?.lastCheck||proof?.earlierCheck)&&<BeliefCheck key={item.revision} name={target} check={proof.lastCheck??proof.earlierCheck}
     record={{path,id:item.id,key:entry.key,revision:item.revision}}/>}
   {!belief&&warning&&<small className="lgd-dossier-meta">{warning}</small>}
   {!typed&&entry.target&&<strong className="lgd-dossier-target">{entry.target}</strong>}
   {belief?current?<CurrentBelief key={JSON.stringify([path,item.id,item.revision,proof?.sourcePositions])}
    path={path} item={item} entry={entry} value={current} proof={proof} target={target}/>:<div>
    <strong>{beliefHeading(belief,target)}</strong>
    {proof?.reviewPending&&!entry.suspended?
     <ReviewDisclosure key={item.revision}>
      <BeliefStatement value={belief}/><BeliefIndex value={belief}/>
      <div className="lgd-dossier-meta">{belief.method} · <EvidenceChapters chapters={proof.chapters} positions={proof.sourcePositions}/></div>
     </ReviewDisclosure>:<small className="lgd-dossier-meta">{warning}</small>}
   </div>:skill&&members?.reviewPending?<><strong>{entry.structured.name}</strong>
    <ReviewDisclosure label="查看已登记技能" key={item.revision}>
     <RegistrationValue shape={field.shape} value={entry.structured} skill={{...entry,skillProof:members}}/>
    </ReviewDisclosure></>:byField?<dl className="lg-reg-members lgd-main-members">
    {skillMembers(field.shape.members,skill&&entry,members).filter(m=>Object.hasOwn(entry.structured,m.id)).map(m=><div key={m.rowKey??m.id}>
     <dt>{m.label}</dt>
     <dd>{skill?<SkillMember entry={entry} proof={members} member={m}/>:
      <RegistrationValue shape={m.shape} value={entry.structured[m.id]}/>}</dd>
     <dd><EvidenceChapters chapters={skill&&entry.suspended?undefined:m.part?.chapters??members.fields[m.id]}
       positions={m.part?.positions??members.fieldPositions?.[m.id]}/></dd>
    </div>)}
   </dl>:<RegistrationValue shape={typed?field.shape:'text'} value={typed?entry.structured:entry.value}/>}
   {warning&&<ReviewLocations key={item.revision+'-review'} points={item.entryProof?.[entry.key]?.reviewLocations}/>}
   {skill&&<MainQuotes path={path} item={item} entry={entry}/>}
   {belief&&<PreviousBelief key={item.revision} proof={proof} entry={entry} revision={item.revision}/>}
   {byField&&skill&&!members?.reviewPending&&members?.previousSkill&&<PreviousSkill key={entry.changedAtRevision} proof={members} {...{field,entry}} revision={item.revision}/>}
   {!belief&&!byField&&proof?.chapters.length>0&&<small className="lgd-dossier-meta">依据 <EvidenceChapters chapters={proof.chapters}/></small>}
   {meta.length>0&&<small className="lgd-dossier-meta">{meta.join(' · ')}</small>}
  </div>
 })}
 {field.kind==='belief'&&<RetiredBeliefs path={path} item={slice.items[0]?.item}/>}
 <Pager {...slice} onPage={setPage} label={field.label+'分页'}/></>
}

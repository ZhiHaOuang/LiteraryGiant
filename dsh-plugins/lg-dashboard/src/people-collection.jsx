import React from 'react'
import {Icon} from './icons.jsx'
import {cardIntro,chapterRange,characterRoleView} from './story-fields.js'
import {PersonAvatar} from './person-avatar.jsx'
import {CardCollection,CardHeading} from './card-collection.jsx'

function personFace(r,view){
 const identity=characterRoleView(r.display?.character_role)
 const role=r.display?.character_role,portrait=r.display?.character_portrait
 const name=r.payload.name,alias=r.payload.aliases?.find(a=>a&&a!==name)
 const subtitle=identity.roles||(alias?`又名 ${alias}`:'')
 const bio=cardIntro(r.payload.description,r.summary),traits=portrait?.traits??[]
 const rank=role?.status!=='unrated'&&role?.assignments?.some(a=>a.prominence!=='unknown')?identity.label:''
 const caption=view==='list'?[subtitle,rank].filter(Boolean).join(' · '):subtitle
 return <>
  <CardHeading image={<PersonAvatar id={r.id} description={r.payload.description}/>} title={name} subtitle={caption}/>
  {bio&&<span className="lgd-person-bio">{bio}</span>}
  {(rank||traits.length>0)&&<span className="lgd-person-labels">
   {rank&&<strong className="lgd-person-rating" title={[identity.approval,chapterRange(identity.scope)||identity.scope].filter(Boolean).join(' · ')}>{rank}</strong>}
   {traits.map(t=><span className="lgd-person-trait" key={t.record_id+t.label} title={t.approval==='confirmed'?'已确认侧写':'候选侧写'}>{t.label}</span>)}
  </span>}
 </>
}

export function PeopleCollection({sort,onSort,onPerson,personAreas,...layout}){
 const guide=(person,side)=><aside className="lgd-person-guide" aria-label="人物资料说明">{personAreas.filter(c=>c.band===(side==='left'?'inner':'outer')).map(area=><button key={area.id} type="button" disabled={!person} aria-label={person?`${person.payload.name} · ${area.label}`:area.label} onClick={()=>onPerson(person,area.id)}>
  <Icon name={area.icon}/><span><strong>{area.label}</strong><small>{area.description}</small></span>
 </button>)}</aside>
 const controls=<div role="group" aria-label="人物排序" className="lgd-segment">
    <button type="button" aria-pressed={sort==='importance'} onClick={()=>onSort('importance')}>评级排序</button>
    <button type="button" aria-pressed={sort==='name'} onClick={()=>onSort('name')}>A-Z</button>
   </div>
 return <CardCollection {...layout} noun="人物" titleOf={r=>r.payload.name} onOpen={onPerson}
  renderFace={personFace} guide={guide} controls={controls}/>
}

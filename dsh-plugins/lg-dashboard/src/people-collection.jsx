import React from 'react'
import {cardIntro,chapterRange,characterLabeler,characterRoleView} from './story-fields.js'
import {PersonAvatar} from './person-avatar.jsx'
import {CardCollection,CardHeading} from './card-collection.jsx'

function personFace(r,view,title){
 const identity=characterRoleView(r.display?.character_role)
 const role=r.display?.character_role,portrait=r.display?.character_portrait
 const name=r.payload.name,alias=r.payload.aliases?.find(a=>a&&a!==name)
 const subtitle=r.mainOnly?'Main · 已审':identity.roles||(title===name&&alias?`又名 ${alias}`:'')
 const bio=cardIntro(r.payload.description,r.summary),traits=portrait?.traits??[]
 const rank=role?.status!=='unrated'&&role?.assignments?.some(a=>a.prominence!=='unknown')?identity.label:''
 const caption=view==='list'?[subtitle,rank].filter(Boolean).join(' · '):subtitle
 return <>
  <CardHeading image={<PersonAvatar id={r.id} description={r.payload.description}/>} title={title} subtitle={caption}/>
  {bio&&<span className="lgd-person-bio">{bio}</span>}
  {(rank||traits.length>0)&&<span className="lgd-person-labels">
   {rank&&<strong className="lgd-person-rating" title={[identity.approval,chapterRange(identity.scope)||identity.scope].filter(Boolean).join(' · ')}>{rank}</strong>}
   {traits.map(t=><span className="lgd-person-trait" key={t.record_id+t.label} title={t.approval==='confirmed'?'已确认侧写':'候选侧写'}>{t.label}</span>)}
  </span>}
 </>
}

export function PeopleCollection({onPerson,entities,...layout}){
 const identify=React.useMemo(()=>characterLabeler(entities),[entities])
 const titleOf=r=>identify(r.id,r.payload.name)
 return <CardCollection {...layout} noun="人物" titleOf={titleOf} onOpen={onPerson} renderFace={(r,view)=>personFace(r,view,titleOf(r))}/>
}

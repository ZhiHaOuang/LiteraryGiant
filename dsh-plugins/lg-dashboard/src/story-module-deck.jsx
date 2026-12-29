import React,{useId,useRef,useState} from 'react'
import {useStoryMarker} from './story-tabs.jsx'
import {StorySlide} from './story-slide.jsx'
import {Icon} from './icons.jsx'
import {number} from './charts.jsx'
import {storySections} from './story-sections-data.js'
import {focusStoryCard} from './story-card-motion.js'
import {StorySourceCount} from './story-quality.jsx'

export function StoryModuleDeck({section,person,onSection,stats,data,children,detailRef,sources}){
 const deck=useRef(null),panel=useId()
 const [toolbar,setToolbar]=useState(null)
 const [inspecting,setInspecting]=useState(false)
 useStoryMarker(deck,section)
 function navigate(event){
  if(event.altKey||event.metaKey||event.ctrlKey)return
  const index=storySections.findIndex(item=>item.id===event.target.dataset.section)
  const n=storySections.length
  const next={ArrowLeft:(index+n-1)%n,ArrowRight:(index+1)%n,Home:0,End:n-1}[event.key]
  if(index<0||next===undefined)return
  event.preventDefault()
  const id=storySections[next].id
  focusStoryCard(deck.current,id)
  onSection(id)
 }
 return <div className="lgd-card lgd-story-module" data-section={section}>
  <div className="lgd-section-head lgd-story-section-head">
   <h2><Icon name="folder"/>故事资料</h2>
   <div className="lgd-story-commands">
    <nav ref={deck} className="lgd-segment lgd-story-switch lgd-sliding-tabs" aria-label="故事资料导航" onKeyDown={navigate}>
    {storySections.map(({id,icon,title})=><button key={id} type="button" id={panel+'-'+id} data-section={id}
     className="lgd-module-trigger" aria-pressed={id===section} aria-controls={panel} onClick={()=>onSection(id)}>
     <Icon name={icon}/>{title}
    </button>)}
    </nav>
    <div className="lgd-story-tools" ref={setToolbar}/>
   </div>
   <dl className="lgd-module-stats" aria-live="polite">
    {stats[section].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{data?number(count):'—'}</dd></div>)}
   </dl>
   <StorySourceCount data={data}/>
   {sources&&<button type="button" className="lgd-data-link" aria-expanded={inspecting} aria-controls={panel+'-sources'}
    onClick={()=>setInspecting(open=>!open)}>来源版本</button>}
  </div>
  <div id={panel+'-sources'} hidden={!inspecting}>{inspecting&&sources}</div>
  <div ref={detailRef} id={panel} role="region" aria-labelledby={panel+'-'+section} className="lgd-story-data lgd-story-detail">
   <StorySlide immediate={!person} route={person?'person/'+person.id:section} order={person ? 0.5 : storySections.findIndex(s=>s.id===section)} toolbar={toolbar}>
    {children}
   </StorySlide>
  </div>
 </div>
}

import React,{useMemo,useState} from 'react'
import {CardCollection,CardHeading} from './card-collection.jsx'
import {materialCard,protocolTag} from './material-cards.js'
import {protocolDomains,sectionProtocol} from '../../lg-storydata/src/section-protocol.js'
import {StoryPixelIcon} from './story-pixel-icon.jsx'
import {Card} from './charts.jsx'
import {StoryTabs} from './story-tabs.jsx'
import {StorySlide} from './story-slide.jsx'

export function Pixel({tag,small}){
 return <StoryPixelIcon group={tag.group} shape={tag.shape} mark={tag.mark} accent={tag.accent} small={small}/>
}

function Tag({tag}){
 return <span className="lgd-material-tag" title={tag.facet+' · '+tag.label}><Pixel tag={tag} small/>{tag.label}</span>
}

export function MaterialTags({tags}){
 return <div className="lgd-material-tags" role="group" aria-label="资料标签">{tags.map(tag=><Tag key={tag.key} tag={tag}/>)}</div>
}

export function MaterialVocabulary({section}){
 const [selected,setSelected]=useState('')
 const groups=sectionProtocol[section],group=groups.find(g=>g.id===selected)??groups[0]
 return <Card title={protocolDomains[section]+'标签词表'} icon="book" className="lgd-material-vocabulary">
  <div className="lgd-section-controls">
   <StoryTabs label={protocolDomains[section]+'标签分类'} value={group.id} onChange={setSelected} items={groups.map(g=>[g.id,g.label])}/>
  </div>
  <StorySlide immediate route={group.id} order={groups.indexOf(group)}>
   <div className="lgd-vocabulary-facets">{group.facets.map(f=><section key={f.id}>
    <h3><Pixel tag={protocolTag(section,f.id)}/>{f.label}</h3>
    <MaterialTags tags={f.terms.map(term=>protocolTag(section,f.id,term))}/>
   </section>)}</div>
  </StorySlide>
 </Card>
}

export function MaterialCollection({records,section,groups,directory,onOpen,...layout}){
 const faces=useMemo(()=>new Map(records.map(r=>[r.id,materialCard(r,section,groups?.get(r.id),directory)])),[records,section,groups,directory])
 const noun=section==='plot'?'情节':'环境'
 function renderFace(r,view){
  const c=faces.get(r.id),compact=view==='list'
  return <>
   <CardHeading image={<Pixel tag={c.icon}/>} title={c.title} subtitle={[c.kind,c.note,c.chapter,c.group,compact&&c.status].filter(Boolean).join(' · ')}/>
   {c.intro&&<span className="lgd-person-bio">{c.intro}</span>}
   <span className="lgd-person-labels">
    <span className="lgd-person-rating">{c.freshness||c.status}</span>
    {c.visibility&&<span className="lgd-person-trait">{c.visibility}</span>}
    {c.tags.slice(0,2).map(tag=><Tag key={tag.key} tag={tag}/>)}
    {c.tags.length>2&&<span className="lgd-extra-tags" title={c.tags.slice(2).map(t=>t.label).join(' · ')}>+{c.tags.length-2}</span>}
   </span>
  </>
 }
 return <CardCollection {...layout} records={records} noun={noun} onOpen={onOpen}
  titleOf={r=>faces.get(r.id).title} renderFace={renderFace}/>
}


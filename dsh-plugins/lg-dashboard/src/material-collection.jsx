import React,{useMemo,useState} from 'react'
import {CardCollection,CardHeading} from './card-collection.jsx'
import {materialCard,protocolTag} from './material-cards.js'
import {sectionProtocol} from '../../lg-storydata/src/section-protocol.js'
import {StoryPixelIcon} from './story-pixel-icon.jsx'

function Pixel({tag,small}){
 return <StoryPixelIcon group={tag.group} shape={tag.shape} mark={tag.mark} accent={tag.accent} small={small}/>
}

function Tag({tag}){
 return <span className="lgd-material-tag" title={tag.facet+' · '+tag.label}><Pixel tag={tag} small/>{tag.label}</span>
}

export function MaterialTags({tags}){
 return <div className="lgd-material-tags" role="group" aria-label="资料标签">{tags.map(tag=><Tag key={tag.key} tag={tag}/>)}</div>
}

// Mount one reference group on demand. Its terms are vocabulary, separate from book data.
export function MaterialVocabulary({section}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState('')
 const groups=sectionProtocol[section],group=groups.find(g=>g.id===selected)??groups[0]
 return <details className="lgd-material-vocabulary" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>StoryData 标签词表</summary>{open&&<>
   <label>分类 <select value={group.id} onChange={e=>setSelected(e.target.value)}>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
   <div className="lgd-vocabulary-facets">{group.facets.map(f=><section key={f.id}>
    <h4><Pixel tag={protocolTag(section,f.id)}/>{f.label}</h4>
    <MaterialTags tags={f.terms.map(term=>protocolTag(section,f.id,term))}/>
   </section>)}</div>
  </>}
 </details>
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
 function guide(record,side){
  const c=faces.get(record.id)
  return <aside className="lgd-person-guide lgd-material-guide">
   {side==='left'?<dl>{[['类型',[c.kind,c.note].filter(Boolean).join(' · ')],['来源章节',c.chapter],['故事时间',c.group],['审阅状态',[c.status,c.freshness].filter(Boolean).join(' · ')]].filter(([,value])=>value).map(([label,value])=>
    <React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
    :<><h4>资料标签</h4><MaterialTags tags={c.tags}/><button type="button" onClick={()=>onOpen(record)}>打开资料 ›</button></>}
  </aside>
 }
 return <CardCollection {...layout} records={records} noun={noun} onOpen={onOpen}
  titleOf={r=>faces.get(r.id).title} guide={guide} renderFace={renderFace}/>
}


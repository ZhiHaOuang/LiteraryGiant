import {sectionProtocol} from '../../lg-storydata/src/section-protocol.js'
import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import {storyFieldLabels} from '../../lg-books/src/story-data/labels.js'
import {firstSentence,term as valueLabel} from './story-fields.js'
import {pixelSpec} from './story-pixels.js'

const bySection={}
const exactTerms={}
for(const [section,groups] of Object.entries(sectionProtocol)){
  const facets=new Map(), terms=new Map()
  for(const group of groups){
    for(const facet of group.facets){
      const tags=new Map()
      for(const term of [null,...facet.terms]){
        const label=term??facet.label
        const tag={key:[group.id,facet.id,label].join('/'),label,group:group.id,facet:facet.label,...pixelSpec(facet.id,term)}
        tags.set(label,tag)
        if(group.id!==section)terms.set(label,tag)
      }
      facets.set(facet.id,{...facet,tags})
    }
  }
  bySection[section]=facets
  exactTerms[section]=terms
}

export function protocolTag(section,facet,label){
  const entry=bySection[section]?.get(facet)
  return entry?.tags.get(label??entry.label)
}
const hasValue=value=>Array.isArray(value)?value.length>0:typeof value==='string'&&Boolean(value.trim())
const accents=['#a56851','#a26f3f','#6a8583','#837590','#ac795f','#667f99']
const fieldMotifs={
  actors:'group',participants:'group',speaker:'group',location:'entity',scene:'scene',
  action:'event',outcome:'consequence',question:'question',steps:'route',
  objective:'stakes',constraints:'limits',reveal:'revelation',withhold:'knowledge',
  realized_events:'event',assessment:'analysis',limitations:'limits',statement:'world_rule',
}
function recordSeed(id){
  let hash=0
  for(const char of id)hash=(Math.imul(hash,31)+char.codePointAt(0))>>>0
  return hash
}

// Only explicit fields and typed links supply literary terms. Guide examples and
// free-text prose never assign tags. Missing terms stay browsable in the reference.
function visibilityLabel(visibility){
  if(!visibility)return
  if(!Array.isArray(visibility.revelations))return '揭露待核对'
  const kinds=new Set(visibility.revelations.map(item=>valueLabel(item.presentation)))
  return kinds.size?[...kinds].join('、'):'未关联揭示记录'
}

export function materialCard(record,section,timeGroup='',directory={}){
  const p=record.payload,type=record.type
  const base=protocolTag(section,type)
  if(!base||(section==='world'&&type==='entity'&&p.entity_kind==='character'))return null
  const tags=new Map()
  const add=tag=>{if(tag)tags.set(tag.key,tag)}
  const tag=(facet,term)=>add(protocolTag(section,facet,term))

  if(section==='plot'){
    if(type==='thread'){
      if(p.actual_payoff?.length)tag('payoff','正文回收')
      if(p.planned_payoff)tag('payoff','计划回收')
      if(p.setup_records?.length)tag('payoff')
      if(p.thread_kind==='mystery')tag('question')
    }
    if(type==='revelation'&&p.presentation==='correction')tag('knowledge','解释修正')
    if(type==='plan'&&p.objective&&p.level==='arc')tag('handoff','阶段目标')
    for(const {relation} of record.links){
      if(relation==='before')tag('chronology','先于')
      if(relation==='simultaneous')tag('chronology','同时')
      if(relation==='causes'||relation==='enables')tag('consequence')
      if(relation==='obstructs')tag('choice','阻力')
      if(relation==='pays_off')tag('payoff','正文回收')
    }
  }else{
    if(type==='world_rule'){
      add(exactTerms.world.get(p.domain))
      if(p.exceptions?.length)tag('exception','例外条件')
      if(p.conditions?.length)tag('trigger','成立条件')
    }
    if(type==='scene'){
      if(p.pov)tag('sightline','视点')
      if(p.opening)tag('scene-change','入场状态')
      if(p.location)tag('layout','场所')
    }
    if(p.entity_kind==='place')tag('layout')
  }
  const literaryTag=tags.values().next().value
  const fieldTags=catalog[type].fields.filter(field=>hasValue(p[field]))
  for(const field of fieldTags){
    const label=storyFieldLabels[field]??field
    if(![...tags.values()].some(t=>t.label===label))tag(type,label)
  }
  // When there is no narrower facet, use a mark from this record's populated
  // fields. The same ID and facts get the same miniature after a sort or reload.
  const seed=recordSeed(record.id)
  const field=fieldTags[seed%Math.max(1,fieldTags.length)]
  const fieldIcon=field&&protocolTag(section,type,storyFieldLabels[field]??field)
  const icon={...(literaryTag??fieldIcon??base),accent:accents[seed%accents.length]}
  if(!literaryTag&&fieldMotifs[field])icon.shape=fieldMotifs[field]
  if(type==='entity'&&['group','object','concept'].includes(p.entity_kind))icon.shape=p.entity_kind
  const source=record.display?.source
  const chapters=record.display?.source_chapters
  const chapter=chapters?.length>1?'第 '+chapters.join('、')+' 章':source?.chapter?'第 '+source.chapter+' 章':''
  const title=record.display?.title||record.title
  const kind=valueLabel(p.entity_kind??p.thread_kind??p.dimension??p.presentation??p.category??p.level??'')||base.label
  const note={
    thread:valueLabel(p.progress),world_rule:p.domain,plan:valueLabel(p.selection),requirement:valueLabel(p.strength),
    event:directory[p.location]?.title,scene:directory[p.location]?.title,entity:p.aliases?.[0],
  }[type]
  const summary=p.action||p.statement||p.question||p.description||p.purpose||p.proposition||p.objective||p.assessment||p.instruction||record.summary
  return {title,kind,note,visibility:visibilityLabel(record.display?.reader_visibility),chapter,group:timeGroup,tags:[...tags.values()],icon,
    intro:firstSentence(summary),status:valueLabel(record.approval),freshness:record.freshness==='current'?'':valueLabel(record.freshness)}
}

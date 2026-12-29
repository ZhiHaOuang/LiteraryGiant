import {storySectionLabels} from '../../lg-books/src/story-data/labels.js'
import {term} from './story-fields.js'
export {summaryCitations} from '../../lg-storydata/src/record-examples.js'

export const storySections=[
 {id:'people',title:storySectionLabels.people,icon:'person'},
 {id:'plot',title:storySectionLabels.plot,icon:'plot'},
 {id:'world',title:storySectionLabels.world,icon:'world'},
]
export function peopleLayout(width,view){
 const compact=view==='list',gap=compact?6:10
 const minimum=compact?(width<400?136:155):(width<400?147:188)
 const columns=Math.max(1,Math.floor((width+gap)/(minimum+gap)))
 return {columns,pageSize:Math.min(200,columns*(compact?5:2))}
}
export function sectionStats(data,directory){
 const count=type=>data?.counts[type]??0,entities=data?.entities??[]
 const main=directory&&directory.book_id===data?.book_id&&directory.data_revision===data?.data_revision?directory:null
 return {
  people:[['人物',entities.filter(e=>e.kind==='character').length+(main?.rows.size??0)],
   [main?'提取侧写':'侧写',count('portrait')],[main?'提取关系':'关系',count('relation')]],
  plot:[['事件',count('event')],['线索',count('thread')],['分析',count('analysis')]],
  world:[['设定',count('world_rule')],['地点',entities.filter(e=>e.kind==='place').length],['场景',count('scene')]],
 }
}

// Source inspection is independent of active galleries and reviewed Main.
// An exact ID survives a rename, even if the list was filtered by the old name.
export function sourceOptions(mode,{id,type,query}={}){
 if(!['confirmed','latest'].includes(mode))throw Error('未知来源版本')
 return {active_only:false,confirmed_only:mode==='confirmed',
  ...(id?{id}:{...type&&{type},...query&&{query}})}
}
export function checkSourcePage(page,options,book){
 if((book&&page.book_id!==book)||(options.id&&page.total>1)||page.records.some(r=>
  (options.id&&r.id!==options.id)||(options.confirmed_only&&r.approval!=='confirmed')||
  (r.approval==='confirmed'&&(!r.revision||r.confirmed_revision!==r.revision))||
  (r.approval==='withdrawn'&&r.confirmed_revision)))
  throw Error('提取资料与所选作品或版本不匹配，请刷新后重试。')
}
export function sourceStatus(r){
 const retained=['candidate','rejected'].includes(r.approval)&&r.confirmed_revision&&r.confirmed_revision!==r.revision
 return [term(r.approval),retained&&'另有此前确认版',r.approval==='withdrawn'&&'确认已失效',
  r.freshness!=='current'&&term(r.freshness)+'，原依据已失效',r.related_changed.length>0&&'关联已变化，待复核'].filter(Boolean).join(' · ')
}

// Keep the outgoing pane only for a transition within one book snapshot.
// After a source or Main edit its old citations and links are no longer safe.
export function summaryFrame(shown,query,previews,error){
 const page=!error&&shown.previews===previews?shown.page:null
 const visible=page?shown.query:query
 return {page,visible,pending:!error&&(!page||visible!==query)}
}

// Review and source currency are independent. An older host may omit either field.
export function summaryBasis({basis,revision,freshness,sourceVoice}){
 const source=basis==='text'?'据原文':basis==='inference'?'推断':'依据未标明'
 const warning=freshness==='current'?'':freshness==='stale'?'来源已变化，待复核':'来源待核对'
 const voice=freshness==='current'&&['人物说法','传闻','叙述明示'].includes(sourceVoice)&&sourceVoice
 return [voice,source,Number.isSafeInteger(revision)&&revision>0&&'v'+revision,warning].filter(Boolean).join(' · ')
}

// Preserve the service's partial order. Filtering a person never invents new time edges.
export function timelineItems(value,subject=''){
 const byId=new Map(value.records.map(r=>[r.id,r]))
 const visible=id=>{const r=byId.get(id);return r?.type==='event'&&(!subject||r.payload.actors.includes(subject))}
 const result=[],seen=new Set()
 for(const [index,group] of value.timeline.groups.entries()){
  for(const id of group.events)if(visible(id)&&!seen.has(id)){seen.add(id);result.push({record:byId.get(id),group:`时间关系组 ${index+1}`})}
 }
 for(const id of value.timeline.unplaced)if(visible(id)&&!seen.has(id)){seen.add(id);result.push({record:byId.get(id),group:'时间待定位'})}
 return result
}

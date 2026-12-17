import {storySectionLabels} from '../../lg-books/src/story-data/labels.js'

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
export function sectionStats(data){
 const count=type=>data?.counts[type]??0,entities=data?.entities??[]
 return {
  people:[['人物',entities.filter(e=>e.kind==='character').length],['侧写',count('portrait')],['关系',count('relation')]],
  plot:[['事件',count('event')],['线索',count('thread')],['分析',count('analysis')]],
  world:[['设定',count('world_rule')],['地点',entities.filter(e=>e.kind==='place').length],['场景',count('scene')]],
 }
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

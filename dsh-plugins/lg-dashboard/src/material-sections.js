// A missing field stays absent. Unknown extension fields still have a place in
// the overview, so changing the storage schema cannot silently hide content.
const topics={
 event:['行动与结果','参与人物与场景',['actors','location','scene']],
 thread:['伏笔与进展','铺垫与回收',['setup_records','planned_payoff','actual_payoff']],
 scene:['场景与人物','场景变化',['opening','ending']],
 world_rule:['设定内容','条件与例外',['conditions','exceptions']],
 plan:['目标与步骤','约束与揭示',['constraints','reveal','withhold','realized_events']],
 analysis:['分析与概括','对象与局限',['about','limitations']],
 revelation:['揭示内容','来源与对象',['speaker','about_record']],
 requirement:['创作要求','适用对象',['targets']],
 entity:['档案','其他名称',['aliases']],
}
export const present=value=>value!=null&&value!==''&&(!Array.isArray(value)||value.length>0)

export function materialSections(record,hasTags,bounded=false){
 const [label,more,extra]=topics[record.type]??['基本资料','',[]]
 const hideTopic=bounded&&record.type==='knowledge'
 const fields=Object.keys(record.payload).filter(k=>!(hideTopic&&k==='topic')&&present(record.payload[k]))
 const other=fields.filter(k=>extra.includes(k))
 const areas=[{id:'overview',label,band:'main',fields:fields.filter(k=>!extra.includes(k))}]
 if(other.length)areas.push({id:'specific',label:more,band:'main',fields:other})
 if(hasTags)areas.push({id:'tags',label:'资料标签',band:'main'})
 areas.push({id:'time',label:'时间与范围',band:'context'})
 if(record.links.length||record.display?.reader_visibility||record.display?.character_role)
  areas.push({id:'links',label:'关联资料',band:'context'})
 areas.push({id:'history',label:'修订历史',band:'context'})
 return areas
}

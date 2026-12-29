// Product-facing section names. Storage keys remain stable across UI renames.
export const storySectionLabels={people:'Characters',plot:'Plots',world:'Environment'}

// Browsing sections include supporting records. Matching a standalone
// Main dossier by ID is a separate question with a narrower set of types.
export const storyTypeSections=Object.freeze({
  role_assignment:'people',portrait:'people',state:'people',knowledge:'people',relation:'people',
  event:'plot',analysis:'plot',thread:'plot',plan:'plot',requirement:'plot',revelation:'plot',
  world_rule:'world',scene:'world'
})
export function storyRecordSection(type,entityKind){
  return type==='entity'?(entityKind==='character'?'people':'world'):storyTypeSections[type]
}

// Build display hints from the whole active directory, never a single page.
// Keep these labels out of the ID and alias lookup used to resolve links.
export function characterLabeler(entities=[]){
 const names=new Map(),owners=new Map(),hints=new Map()
 const key=value=>value.normalize('NFKC').trim()
 for(const e of entities){
  if(e.kind!=='character'||!e.name)continue
  const name=key(e.name)
  if(!names.has(name))names.set(name,[])
  names.get(name).push(e)
  for(const term of [e.name,...e.aliases??[]]){
   const k=key(term)
   owners.set(k,owners.has(k)&&owners.get(k)!==e.id?null:e.id)
  }
 }
 for(const [name,group] of names){
  if(group.length<2)continue
  group.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  group.forEach((e,i)=>{
   const alias=e.aliases?.find(a=>key(a)&&key(a)!==name&&owners.get(key(a))===e.id)
   hints.set(e.id,{name,label:alias||'同名 '+(i+1)})
  })
 }
 return (id,text)=>{
  if(!text||!hints.size)return text
  const name=key(text)
  if(!(names.get(name)?.length>1))return text
  const hint=hints.get(id)
  return text+'（'+(hint?.name===name?hint.label:'同名待辨')+'）'
 }
}

export const storyFieldLabels={prominence:'重要程度',roles:'叙事身份',topic:'认知主题',entity_kind:'类别',name:'名称',aliases:'别名',description:'描述',statement:'规则内容',domain:'适用领域',conditions:'成立条件',exceptions:'例外',pov:'视角人物',narrator:'叙述者',location:'地点',participants:'参与者',purpose:'场景作用',opening:'开场状态',ending:'结束状态',actors:'行动者',action:'行动',outcome:'结果',motivation:'动机',scene:'所属场景',subject:'主体',facet:'状态方面',value:'状态内容',previous_record:'此前状态',trigger_event:'触发事件',object:'关系对象',relation:'关系',holder:'认知持有人',proposition:'信息内容',stance:'认知立场',acquired_by:'获知方式',presentation:'呈现方式',speaker:'信息提供者',about_record:'相关记录',question:'未决问题',thread_kind:'线索类别',progress:'进展',setup_records:'铺垫',planned_payoff:'预期回收',actual_payoff:'实际回收',level:'规划层次',parent:'上级规划',objective:'目标',steps:'步骤',expected_changes:'预期变化',constraints:'约束',reveal:'准备揭示',withhold:'继续隐藏',selection:'选择状态',realized_events:'实际对应事件',aspect:'侧写方面',counterevidence:'反例与限制',dimension:'分析维度',assessment:'分析意见',limitations:'局限',about:'相关对象',category:'要求类别',instruction:'要求内容',strength:'强度',targets:'适用对象'}

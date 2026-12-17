const field=(id,label,shape,example,many=false)=>({id,label,shape,example,many})
const member=(id,label,shape='label')=>({id,label,shape})
const record=(...members)=>({members})
const choices=(...values)=>({choices:values})
export const moduleFor=id=>'core@2.'+id
export const baseRegistration={version:'lg.storydata.registration.v2',revision:0,categories:[
  {id:'profile',label:'简介',band:'inner',fields:[
    field('names','称谓',record(member('primary','主称谓'),member('aliases','其他称呼','labels')),{primary:'沈枝',aliases:['阿枝','林大夫']}),
    field('age','年龄','integer',26),field('species','种族','label','人族'),
    field('appearance','外貌','text','左眉有一道浅疤，站立时略微偏向右腿。'),
    {...field('identity','身份',record(member('name','身份'),member('period','时间状态',choices('过去','当前'))),{name:'渡口医师',period:'当前'},true),additionalExamples:[{name:'船工',period:'过去'}]}
  ]},
  {id:'ability',label:'能力',band:'inner',fields:[
    field('skill','技能',record(member('name','能力'),member('level','掌握程度'),member('condition','条件','text'),member('cost','代价','text')),
      {name:'辨认水痕',level:'熟练',condition:'需要看清岸壁上的旧水线。',cost:'观察期间必须停船。'},true)]},
  {id:'personality',label:'性格',band:'inner',fields:[
    field('trait','性格特征',record(member('label','特征'),member('behavior','具体表现','text')),
      {label:'谨慎',behavior:'听到匿名指控时，她习惯先找当事人核实。'},true)]},
  {id:'state',label:'状态',band:'outer',fields:[
    field('goal','目标',record(member('aim','要达成什么','sentence'),member('motive','动机','text'),member('progress','进展','text')),
      {aim:'在天黑前找到货单。',motive:'保住师父的渡船。',progress:'已查完岸上的仓房，尚未核对船舱。'},true),
    field('location','所在地','label','北渡口'),field('freedom','行动自由','text','可以在码头走动，暂不能出城。'),
    field('condition','身心状况','text','右手腕受伤，提灯时改用左手。',true),
    field('pressure','当前威胁','text','入夜前交不出货单，船就会被扣下。',true),
    field('resource','可用资源','label','借来的渡船',true)]},
  {id:'experience',label:'经历',band:'outer',fields:[
    field('event','经历',record(member('summary','一句话梗概','sentence'),member('detail','详细解释','text')),
      {summary:'沈枝首次独自带船靠岸。',detail:'雾散时师父仍未醒来，她认出旧水线，自己决定转舵，让船靠上北岸。'},true)]},
  {id:'relation',label:'关系',band:'outer',fields:[
    field('bond','人物关系',record(member('target','对象'),member('kind','关系'),member('attitude','本人的态度'),member('scope','适用情境','text')),
      {target:'陈舟',kind:'师徒',attitude:'信任',scope:'她愿意把掌舵交给师父，账册仍由自己保管。'},true)]}
]}

export const primitiveNames={label:'短文字',labels:'多个短标签',integer:'非负整数',sentence:'一句话',text:'一段文字'}
// The inspector and the write validator use the same bounds, including in old catalogs.
export const valueLimits=Object.freeze({label:48,labels:32,sentence:160,text:2000})
const invalid=message=>{throw Error(message)}
function plain(value){return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype}
export function exact(value,keys){
  if(!plain(value)||Object.keys(value).length!==keys.length||!keys.every(k=>Object.hasOwn(value,k)))invalid('协议操作含未知或缺失字段')
}
function short(value,limit){return typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=limit}
function singleLine(value,limit){return short(value,limit)&&!/[\r\n\t]/.test(value)}
function identifier(value){return short(value,40)&&/^[a-z][a-z0-9-]*$/.test(value)&&!['constructor','prototype'].includes(value)}
export function named(spec){
  if(!identifier(spec.id)||!singleLine(spec.label,40))invalid('需要稳定的英文标识和简短名称')
}
function distinct(list,get){
  if(new Set(list.map(get)).size!==list.length)invalid('名称或标识重复')
}
export function checkShape(shape,depth=0){
  if(typeof shape==='string'&&Object.hasOwn(primitiveNames,shape))return
  if(!plain(shape)||depth>=3)invalid('不支持的字段结构')
  if(Object.hasOwn(shape,'choices')){
    exact(shape,['choices'])
    if(!Array.isArray(shape.choices)||!shape.choices.length||shape.choices.length>40||!shape.choices.every(v=>singleLine(v,valueLimits.label)))invalid('选项需要短文字')
    distinct(shape.choices,v=>v)
  }else{
    exact(shape,['members'])
    if(!Array.isArray(shape.members)||!shape.members.length||shape.members.length>16)invalid('结构需要 1–16 个成员')
    for(const m of shape.members){exact(m,['id','label','shape']);named(m);checkShape(m.shape,depth+1)}
    distinct(shape.members,m=>m.id);distinct(shape.members,m=>m.label)
  }
}
export function checkValue(shape,value){
  if(typeof shape==='string'){
    if(shape==='integer'&&Number.isSafeInteger(value)&&value>=0)return
    if(shape==='labels'&&Array.isArray(value)&&value.length<=valueLimits.labels&&value.every(v=>singleLine(v,valueLimits.label))){distinct(value,v=>v);return}
    if(shape==='label'&&singleLine(value,valueLimits.label))return
    if(shape==='sentence'&&short(value,valueLimits.sentence)&&!/[\r\n]/.test(value))return
    if(shape==='text'&&short(value,valueLimits.text))return
    invalid('值不符合结构：'+primitiveNames[shape])
  }
  if(shape.choices){if(!shape.choices.includes(value))invalid('值不在可选标签中');return}
  exact(value,shape.members.map(m=>m.id))
  for(const m of shape.members)checkValue(m.shape,value[m.id])
}
function checkField(f){
  const keys=['id','label','shape','example','many']
  if(Object.hasOwn(f,'additionalExamples'))keys.push('additionalExamples')
  exact(f,keys);named(f)
  if(typeof f.many!=='boolean')invalid('需要明确字段数量')
  checkShape(f.shape);checkValue(f.shape,f.example)
  if(Object.hasOwn(f,'additionalExamples')){
    if(!f.many||!Array.isArray(f.additionalExamples)||f.additionalExamples.length>3)invalid('额外示例只适用于多项字段')
    f.additionalExamples.forEach(v=>checkValue(f.shape,v))
  }
}
function addNamed(list,item,max){
  if(list.length>=max||list.some(v=>v.id===item.id||v.label===item.label))invalid('已存在同名条目或已达到数量上限')
  list.push(item)
}
export function applyOperation(current,op){
  const next=structuredClone(current)
  if(op?.type==='add_category'){
    exact(op,['type','category']);const c=structuredClone(op.category)
    exact(c,['id','label','band','fields']);named(c)
    if(!['inner','outer'].includes(c.band)||!Array.isArray(c.fields)||!c.fields.length||c.fields.length>32)invalid('新类别需要分组及字段')
    c.fields.forEach(checkField);distinct(c.fields,f=>f.id);distinct(c.fields,f=>f.label)
    addNamed(next.categories,c,32)
  }else if(op?.type==='add_field'||op?.type==='add_option'){
    const c=next.categories.find(c=>c.id===op.category)
    if(!c)invalid('找不到目标类别')
    if(op.type==='add_field'){
      exact(op,['type','category','field']);checkField(op.field);addNamed(c.fields,structuredClone(op.field),32)
    }else{
      exact(op,['type','category','field','path','option'])
      if(!Array.isArray(op.path)||op.path.length>3||!op.path.every(identifier)||!singleLine(op.option,valueLimits.label))invalid('选项格式无效')
      let shape=c.fields.find(f=>f.id===op.field)?.shape
      for(const id of op.path)shape=shape?.members?.find(m=>m.id===id)?.shape
      if(!shape?.choices||shape.choices.includes(op.option)||shape.choices.length>=40)invalid('只能给已有枚举增加新标签')
      shape.choices.push(op.option)
    }
  }else invalid('只接受人物登记协议的结构提议')
  next.revision++
  return next
}

export function checkRegistrationItem(item,catalog){
  const category=catalog.categories.find(c=>moduleFor(c.id)===item.module)
  if(!category||item.section!=='people'||!Array.isArray(item.entries))invalid('未知人物登记模块')
  const keys=new Set(),used=new Set()
  for(const entry of item.entries){
    const f=category.fields.find(f=>f.id===entry.facet)
    if(!f||keys.has(entry.key)||(!f.many&&used.has(f.id)))invalid('人物字段重复或不存在')
    if(entry.sources.some(n=>n>item.evidence.length))invalid('登记值缺少对应原文依据')
    if(entry.event_id&&!item.links.includes(entry.event_id))invalid('经历的情节标识须列入关联')
    if(entry.target_id&&entry.target_id===item.id)invalid('关系对象须为其他人物')
    keys.add(entry.key);used.add(f.id);checkValue(f.shape,entry.structured)
  }
}


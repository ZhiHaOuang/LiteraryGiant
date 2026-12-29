const field=(id,label,shape,example,many=false)=>({id,label,shape,example,many})
const member=(id,label,shape='label')=>({id,label,shape})
const optional=(...args)=>({...member(...args),optional:true})
const record=(...members)=>({members})
const choices=(...values)=>({choices:values})
export const moduleFor=id=>'core@2.'+id
export const itemActions={create:'新增',update:'更新',extend:'补充',suspend:'暂停',retire:'结束',support:'佐证'}
export const baseRegistration={version:'lg.storydata.registration.v2',revision:0,
 itemProtocol:{version:2,actions:itemActions,
   rule:'同一人物、类别和事项沿用稳定 key。一次只改需要更新的事项。可选属性缺乏依据时省略，明确未知可写 null。',
   evidence:'每项 sources 为本次 evidence 中 1–8 个编号，从 1 起。不同成员依据不同，用 field_sources 将所改的 structured 成员名映射到该项编号的非空子集。未指定的变动成员共用本项依据。沿用的属性保留原引文。',
   uses:'技能可在操作中用 use_sources 逐个标明用途。每项含原用名 label 和本次 uses 属性的引文编号 sources。提供时须覆盖所有新用名。旧资料只有整组依据时不按顺序分配。',
   review:'每项分别决定。仅不可拆分的操作共用 review_group。审查按 review_items 每个 ref 返回一项决定和理由。',
   operations:'每项含 op、key、sources。create 加 facet、structured。update 仅填变动的 structured 成员，resume:true 可解除暂停。extend 补空缺或追加标签。suspend 和 retire 必填 reason，其他操作的 reason 只作审查说明。support 只增加依据。'},
 categories:[
  {id:'profile',label:'简介',band:'inner',
   main:'主称谓只留一个。每种身份单独登记，允许多种当前身份并存。',
   history:'改名、离任等经过留在历史。年龄无确切数字时留空，临时装束归状态。',fields:[
    field('names','称谓',record(member('primary','主称谓'),optional('aliases','其他称呼','labels')),{primary:'沈枝',aliases:['阿枝','林大夫']}),
    field('age','年龄','integer',26),field('species','种族','label','人族'),
    field('appearance','外貌','text','左眉有一道浅疤，站立时略微偏向右腿。'),
    {...field('identity','身份',record(member('name','身份'),member('period','时间状态',choices('过去','当前'))),{name:'渡口医师',period:'当前'},true),additionalExamples:[{name:'船工',period:'过去'}]}
  ]},
  {id:'ability',label:'能力',band:'inner',
   main:'一项能力一条。分开记录掌握程度、已展示的表现和实际用途。',
   history:'练习次数和偶发失误留在历史。暂时不能使用时保留已掌握的程度。',fields:[
    field('skill','技能',record(member('name','能力'),optional('level','掌握程度'),optional('performance','具体表现','sentence'),
      optional('uses','已验证用途','labels'),optional('condition','条件','text'),optional('limit','限制','sentence'),optional('cost','代价','text')),
      {name:'控火',level:'熟练',performance:'训练时能同时控制多指火苗，不再误燃衣物。',uses:['持续供热','水泥煅烧']},true)]},
  {id:'personality',label:'性格',band:'inner',
   main:'一种倾向配一条可观察的典型表现，写清在什么情境下成立。',
   history:'单次选择先留作观察。反复出现或明确发生转变，再修订倾向。',fields:[
    field('trait','性格特征',record(member('label','特征'),member('behavior','具体表现','text')),
      {label:'谨慎',behavior:'听到匿名指控时，她习惯先找当事人核实。'},true)]},
  {id:'state',label:'状态',band:'outer',
   main:'只保留仍影响行动的状态。每项目标、每个认知主题独立更新。',
   history:'保留旧判断及改变判断的时点。按人物所见、所闻和推断登记，世界事实另存。',fields:[
    {...field('knowledge','当前认知',record(member('target','对象'),member('topic','认知主题'),member('conclusion','当前判断','sentence'),
      member('stance','持有态度',choices('相信','怀疑','否认','不确定')),member('method','获知方式',choices('亲见','亲历','听闻','转述','推断','回忆','未知'))),
      {target:'安娜',topic:'生死',conclusion:'安娜还活着。',stance:'相信',method:'亲见'},true),kind:'belief'},
    field('goal','目标',record(member('aim','要达成什么','sentence'),optional('motive','动机','text'),optional('progress','进展','text')),
      {aim:'在天黑前找到货单。',motive:'保住师父的渡船。',progress:'已查完岸上的仓房，尚未核对船舱。'},true),
    field('location','所在地','label','北渡口'),field('freedom','行动自由','text','可以在码头走动，暂不能出城。'),
    field('condition','身心状况','text','右手腕受伤，提灯时改用左手。',true),
    field('pressure','当前威胁','text','入夜前交不出货单，船就会被扣下。',true),
    field('resource','可用资源','label','借来的渡船',true)]},
  {id:'experience',label:'经历',band:'outer',
   main:'一件改变人物的事一条，用一句话概括，再写本人做了什么、受到什么影响。',
   history:'完整过程归情节。后续影响可以补入原事项，无须逐章重复登记。',fields:[
    field('event','经历',record(member('summary','一句话梗概','sentence'),member('detail','详细解释','text'),optional('impact','后续影响','sentence')),
      {summary:'沈枝首次独自带船靠岸。',detail:'雾散时师父仍未醒来，她认出旧水线，自己决定转舵，让船靠上北岸。',impact:'此后师父允许她独自掌舵。'},true)]},
  {id:'relation',label:'关系',band:'outer',
   main:'按对象和关系分别登记。本人态度有方向，公开关系与私下态度可以并存。',
   history:'一次争执留在事件里。关系、态度或长期约束发生变化时，只改对应项。',fields:[
    field('bond','人物关系',record(member('target','对象'),member('kind','关系'),optional('attitude','本人的态度'),optional('scope','适用情境','text'),
      optional('obligation','约束','sentence')),
      {target:'陈舟',kind:'师徒',attitude:'信任',scope:'她愿意把掌舵交给师父，账册仍由自己保管。',obligation:'每次出船前须向师父报备。'},true)]}
]}

// Older profiles persisted a complete catalog. Overlay built-ins in memory only.
// Authors could add fields, categories and choices, but not edit built-in shapes.
export function effectiveRegistration(saved){
  if(saved.itemProtocol?.version===baseRegistration.itemProtocol.version)
    return saved.itemProtocol.uses?saved:{...saved,itemProtocol:{...saved.itemProtocol,uses:baseRegistration.itemProtocol.uses}}
  const next=structuredClone(saved)
  next.itemProtocol=structuredClone(baseRegistration.itemProtocol)
  if(saved.itemProtocol?.version===1)return next
  for(const base of baseRegistration.categories){
    const group=next.categories.find(c=>c.id===base.id)
    if(!group)continue
    group.main=base.main
    group.history=base.history
    // Knowledge is new in this layout. An existing field with this name is
    // necessarily local and its stored values must continue to use its shape.
    const added=group.fields.filter(f=>!base.fields.some(b=>b.id===f.id&&b.kind!=='belief'))
    const fields=base.fields.filter(f=>!added.some(a=>a.id===f.id||a.label===f.label))
    group.fields=fields.map(f=>{
      const copy=structuredClone(f)
      const old=group.fields.find(v=>v.id===f.id)
      for(const m of copy.shape.members??[]){
        const options=old?.shape.members?.find(v=>v.id===m.id)?.shape.choices
        if(options&&m.shape.choices)m.shape.choices=[...new Set([...m.shape.choices,...options])]
      }
      return copy
    }).concat(added)
  }
  return next
}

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
    for(const m of shape.members){
      exact(m,m.optional===true?['id','label','shape','optional']:['id','label','shape'])
      named(m);checkShape(m.shape,depth+1)
    }
    if(shape.members.every(m=>m.optional))invalid('结构至少需要一个必填成员')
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
  if(!plain(value)||Object.keys(value).some(k=>!shape.members.some(m=>m.id===k)))invalid('登记值含未知字段或结构无效')
  for(const m of shape.members){
    if(m.optional&&(!Object.hasOwn(value,m.id)||value[m.id]===null))continue
    if(!Object.hasOwn(value,m.id))invalid('登记值缺少必填字段：'+m.label)
    checkValue(m.shape,value[m.id])
  }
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
  const keys=new Set(),used=new Set(),identities=new Set()
  for(const entry of item.entries){
    const f=category.fields.find(f=>f.id===entry.facet)
    if(!f||keys.has(entry.key)||(!f.many&&used.has(f.id)))invalid('人物字段重复或不存在')
    if(entry.sources.some(n=>n>item.evidence.length))invalid('登记值缺少对应原文依据')
    if(entry.event_id&&!item.links.includes(entry.event_id))invalid('经历的情节标识须列入关联')
    if(entry.target_id&&entry.target_id===item.id&&f.kind!=='belief')invalid('关系对象须为其他人物')
    keys.add(entry.key);used.add(f.id);checkValue(f.shape,entry.structured)
    const v=entry.structured
    if(category.id==='profile'&&f.id==='names'&&v.aliases?.includes(v.primary))invalid('主称谓不能重复登记为别名')
    const skill=category.id==='ability'&&f.id==='skill'
    if(skill&&!v.level&&!v.performance&&!v.uses?.length)invalid('能力需要有依据的表现、用途或掌握程度')
    if(f.kind==='belief'&&entry.nature&&entry.nature!=='belief')invalid('人物认知只能登记为人物判断')
    if(skill||f.kind==='belief'){
      const identity=JSON.stringify(skill?[v.name]:[entry.target_id??v.target,v.topic])
      if(identities.has(identity))invalid('同一能力或认知主题已存在，请沿用原事项更新')
      identities.add(identity)
    }
  }
}

// The catalog title is an index, not a premise. In a reported "if P,
// then not Q", a title "conditions for Q" can suggest the inverse. Flag
// only the explicit single-negative pattern with the same result word.
// Never reverse the implication, rewrite a recorded title or change its key.
export function beliefTopicIssue(value){
  if(value?.method!=='转述'||typeof value.topic!=='string'||typeof value.conclusion!=='string')return
  const heading=value.topic.match(/^(.{2,}?)(?:的)?(?:条件|前提)$/u)?.[1]
  const negative=value.conclusion.match(/(?:只要|如果|倘若|若)[^，。！？；]{1,80}?[，,]?(?:就|便|则)(?:永远|都|绝)?(?:不(?:会|得|必|再|用|能)?|免于|无需|无须)([\p{L}·]{2,30})[。！？]?$/u)?.[1]
  if(!heading||!negative||/[不未无非否免]|如何|与否|何时|能否|除外|避免/u.test(heading+negative))return
  if(heading.endsWith(negative.slice(-2)))
    return '原判断说明什么条件下不会发生该结果。请改用中性题名，保留原判断和引文，不能据此推断反面。'
}

export function beliefTopic(value){
  return beliefTopicIssue(value)?'附条件的判断':value.topic
}

export function checkItemIdentity(old,entry,field){
  if(!old)return
  if(old.facet!==entry.facet)invalid('同一事项不能变更登记字段')
  if(old.target_id&&entry.target_id!==old.target_id)invalid('不能替换事项关联的人物')
  if(field?.kind==='belief'&&(old.structured.topic!==entry.structured?.topic||old.structured.target!==entry.structured?.target))
    invalid('不同认知对象或主题请另建事项')
}


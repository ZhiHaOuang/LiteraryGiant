export const projectionVersion='cards-v1'
export const chapterNoteLimit=2000
export const chapterNoteSchema={type:'string',maxLength:chapterNoteLimit,description:'本章场景、因果与承接条件。尽量精炼，最多 '+chapterNoteLimit+' 字符。'}
export const kinds=['analysis','planning','writing','review','foreshadowing','style','author_review','preparation']
export const taskStates=['queued','undone','running','waiting','done','failed','paused','cancelled']
export const beatStates=['planned','current','completed','needs_author']
export const emptyBoard=()=>({version:2,goal:'',mode:'idle',beats:[],tasks:[]})
export const normalizeTaskState=status=>({pending:'queued',completed:'done',blocked:'waiting'}[status]??status)
// Keep unnumbered scenes in their authored slots. A current marker never changes chronology.
export function orderedBeats(beats){
  const numbered=[]
  const slots=beats.map(beat=>{
    const chapters=beat.chapters.slice().sort((a,b)=>a.number-b.number)
    const first=chapters[0]?.number??Number(beat.title.match(/^第\s*(\d+)\s*章/u)?.[1]??
      beat.title.match(/[（(]\s*第?\s*(\d+)\s*章?\s*[-—–~～至到]\s*第?\s*\d+\s*章?\s*[）)]\s*$/u)?.[1])
    if(!Number.isSafeInteger(first)||first<1)return beat
    numbered.push({first,beat:{...beat,chapters}})
    return null
  })
  numbered.sort((a,b)=>a.first-b.first)
  let i=0
  return slots.map(slot=>slot??numbered[i++].beat)
}
const text=(value,max,label)=>{
  if(typeof value!=='string'||value.length>max)throw Error(label+'格式无效或过长')
  return value.trim()
}
const choice=(value,allowed,label)=>{if(!allowed.includes(value))throw Error(label+'无效');return value}
function rows(value,max,convert){
  if(!Array.isArray(value)||value.length>max)throw Error('条目数量超出范围')
  const result=value.map(convert)
  if(new Set(result.map(r=>r.id)).size!==result.length)throw Error('条目标识不能重复')
  return result
}
function item(row,isChapter=false){
  if(!row||typeof row!=='object')throw Error('条目格式无效')
  const id=text(row.id,80,'标识'),title=text(row.title,160,'标题')
  if(!/^[\w:-]+$/.test(id)||!title)throw Error('标识和标题不能为空或无效')
  if(isChapter&&typeof row.note==='string'&&row.note.length>chapterNoteLimit)
    throw Error('第 '+row.number+' 章说明共 '+row.note.length+' 字符，上限 '+chapterNoteLimit+'。请精简后重新提交，保留必要事实和作者决定。')
  return {id,title,note:text(row.note??'',isChapter?chapterNoteLimit:1000,'说明')}
}
const reference=value=>value==null||value===''?'':text(value,80,'关联标识')
function scope(value){
  const v=value??{};const from=v.from??null,to=v.to??null
  if(from!==null&&(!Number.isSafeInteger(from)||from<1)||to!==null&&(!Number.isSafeInteger(to)||to<1)||from!==null&&to!==null&&from>to)throw Error('章节范围无效')
  return {from,to}
}
function decisionChoices(row){
  if(row.choices===undefined)return {}
  if(!Array.isArray(row.choices)||row.choices.length>4||row.choices.length===1)throw Error('作者决定需要 2—4 个选项，或留空')
  if(!row.choices.length)return {choices:[]}
  const choices=row.choices.map(v=>text(v,80,'选项'))
  if(row.kind!=='author_review'||choices.some(v=>!v||/[\r\n]/.test(v))||new Set(choices).size!==choices.length)throw Error('选项必须是作者审阅事项中互不重复的单行答复')
  return {choices}
}

function plotFields(row){
  const proposal=row.goalProposal
  if(proposal!=null && (typeof proposal!=='object'||Array.isArray(proposal)))throw Error('目标建议格式无效')
  const goalProposal=proposal==null?null:{text:text(proposal.text,240,'建议目标'),reason:text(proposal.reason,600,'调整原因')}
  if(goalProposal&&(!goalProposal.text||!goalProposal.reason))throw Error('目标建议必须说明目标及原因')
  if(row.storyRefs!=null&&(typeof row.storyRefs!=='object'||Array.isArray(row.storyRefs)))throw Error('文学资料关联格式无效')
  const storyRefs={}
  for(const kind of ['characters','conflict','foreshadowing']){
    const ids=row.storyRefs?.[kind]??[]
    if(!Array.isArray(ids)||ids.length>8||ids.some(id=>typeof id!=='string'||!id.trim()||id.length>160)||new Set(ids).size!==ids.length)throw Error('文学资料关联无效或超出每类 8 条')
    storyRefs[kind]=ids
  }
  const selected=row.synopsisOrigin===projectionVersion&&Array.isArray(row.synopsisLines)&&
    row.synopsisLines.length>=2&&row.synopsisLines.length<=7&&row.synopsisLines.every(Number.isSafeInteger)
  return {goal:text(row.goal??'',240,'情节目标'),goalProposal,storyRefs,
    ...selected?{synopsisLines:[...row.synopsisLines]}:{},
    ...[projectionVersion,'author'].includes(row.synopsisOrigin)?{synopsisOrigin:row.synopsisOrigin}:{}}
}
// Fields added to v2 remain optional for existing callers; omission is not deletion.
export function withPlotFields(previous,input,allowOrigin=false){
  if(!Array.isArray(input?.beats))return input
  const tasks=Array.isArray(input.tasks)?input.tasks.map(task=>{
    const old=previous.tasks?.find(t=>t.id===task?.id)
    if(old?.choices&&task.kind===old.kind&&task.title===old.title&&(task.note??'')===old.note&&task.choices===undefined)return {...task,choices:old.choices}
    return task
  }):input.tasks
  return {...input,tasks,beats:input.beats.map(beat=>{
    const old=previous.beats.find(b=>b.id===beat?.id)
    if(!beat||typeof beat!=='object')return beat
    const origin=allowOrigin?beat.synopsisOrigin??old?.synopsisOrigin:old?.synopsisOrigin
    const indices=allowOrigin?beat.synopsisLines:old?.synopsisLines
    return {...old?{goal:old.goal,goalProposal:old.goalProposal,storyRefs:old.storyRefs}:{},...beat,synopsisOrigin:origin,synopsisLines:indices}
  })}
}
export function protectGoals(previous,next,actor){
  for(const old of previous.beats){
    const beat=next.beats.find(b=>b.id===old.id)
    if(!beat){if(actor==='agent'&&(old.goal||old.goalProposal))throw Error('已有目标的情节只能由作者移出计划');continue}
  }
  for(const beat of next.beats){
    const old=previous.beats.find(b=>b.id===beat.id)
    if(actor==='agent'){
      if(beat.goal!==(old?.goal??''))throw Error('情节目标只能由作者确认或修改；Main 请提交 goalProposal.text 与 reason')
      if(old?.goalProposal&&!beat.goalProposal)throw Error('待确认目标只能由作者确认或拒绝')
      if(beat.goalProposal?.text===beat.goal)throw Error('建议目标与当前目标相同')
    }else if(beat.goal!==(old?.goal??''))beat.goalProposal=null
  }
}
export function validateBoard(value){
  if(!value||typeof value!=='object')throw Error('缺少工作计划')
  const board={version:value.version===2?2:1,goal:text(value.goal,240,'目标'),mode:choice(value.mode,['idle',...kinds],'阶段'),
    beats:rows(value.beats,24,row=>({...item(row),...plotFields(row),status:choice(row.status,beatStates,'情节状态'),chapters:rows(row.chapters??[],40,ch=>{
      if(!Number.isSafeInteger(ch.number)||ch.number<1)throw Error('章号无效')
      return {...item(ch,true),number:ch.number,status:choice(ch.status,beatStates,'章节状态')}
    })})),
    tasks:rows(value.tasks,48,row=>({...item(row),...decisionChoices(row),kind:choice(row.kind,kinds,'任务类型'),status:choice(normalizeTaskState(row.status),taskStates,'任务状态'),scope:scope(row.scope),beatId:reference(row.beatId),chapterId:reference(row.chapterId),teamTaskId:reference(row.teamTaskId)}))}
  if(board.beats.filter(row=>row.status==='current').length>1)throw Error('只能设置一个当前情节')
  const chapters=board.beats.flatMap(b=>b.chapters)
  if(chapters.length>120||new Set(chapters.map(c=>c.id)).size!==chapters.length||new Set(chapters.map(c=>c.number)).size!==chapters.length)throw Error('章节数量超限或章号／标识重复')
  if(chapters.filter(c=>c.status==='current').length>1)throw Error('只能设置一个当前章节')
  for(const b of board.beats)if(b.chapters.some(c=>c.status==='current')&&b.status!=='current')throw Error('当前章节必须属于当前情节')
  for(const t of board.tasks){
    const beat=board.beats.find(b=>b.id===t.beatId)
    if(t.beatId&&!beat||t.chapterId&&!(beat?beat.chapters:chapters).some(c=>c.id===t.chapterId))throw Error('待办关联的情节或章节不存在')
    if(t.kind==='author_review'&&t.teamTaskId)throw Error('作者审阅不能由成员执行状态自动完成')
  }
  board.beats=orderedBeats(board.beats)
  return board
}
// A single current chapter unambiguously identifies its containing story arc.
export function locateCurrentBeat(board){
  const beats=board?.beats
  if(!Array.isArray(beats)||beats.some(b=>b?.status==='current'))return board
  const owners=beats.filter(b=>Array.isArray(b?.chapters)&&b.chapters.some(c=>c?.status==='current'))
  if(owners.length!==1||owners[0].status!=='planned')return board
  return {...board,beats:beats.map(b=>b===owners[0]?{...b,status:'current'}:b)}
}
export function sessionKey(id){
  if(typeof id!=='string'||!/^[-\w:.]{1,180}$/.test(id))throw Error('会话标识无效')
  return id
}
const str={type:'string'}
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const row={id:str,title:str,note:str}
const beatSchema=object({...row,status:{type:'string',enum:beatStates},chapters:{type:'array',maxItems:40,items:object({...row,note:chapterNoteSchema,id:{type:'string',description:'在全板唯一，例如 ch-3'},number:{type:'integer',minimum:1},status:{type:'string',enum:beatStates}})}})
Object.assign(beatSchema.properties,{
  goal:{type:'string',maxLength:240,description:'作者已确认的情节目标；Main 只能保留，不可直接设置或修改'},
  goalProposal:{anyOf:[{type:'null'},object({text:{type:'string',minLength:1,maxLength:240},reason:{type:'string',minLength:1,maxLength:600}})],description:'Main 根据大纲提出的初始目标或调整建议；作者确认前旧目标仍有效'},
  storyRefs:object(Object.fromEntries(['characters','conflict','foreshadowing'].map(key=>[key,{type:'array',maxItems:8,uniqueItems:true,items:{type:'string',maxLength:160},description:'当前登记作品已有 Story Data 的记录 ID；只关联本情节，不编造记录或把全书资料全放进来'}])))
})
export const boardSchema=object({goal:str,mode:{type:'string',enum:['idle',...kinds]},
  version:{type:'integer',const:2},
  beats:{type:'array',maxItems:24,items:beatSchema},
  tasks:{type:'array',maxItems:48,items:object({...row,kind:{type:'string',enum:kinds},status:{type:'string',enum:taskStates},scope:object({from:{type:['integer','null'],minimum:1},to:{type:['integer','null'],minimum:1}}),beatId:str,chapterId:str,teamTaskId:str})}})
boardSchema.properties.tasks.items.properties.choices={type:'array',maxItems:4,uniqueItems:true,items:{type:'string',minLength:1,maxLength:80},description:'作者待决定事项的 2—4 个可直接发送的具体答复；无可确定的选项时省略。'}
export const updateSchema={type:'object',additionalProperties:false,required:['revision'],properties:{
  revision:{type:'integer',minimum:0},board:boardSchema,
  decision:object({title:{type:'string',minLength:1,maxLength:160,description:'请作者选方向的简短问题'},note:{type:'string',maxLength:1000,description:'用一两句纯文本点明取舍，建议 80 字以内。不要复述情节，候选的完整方案已在对话展示。'}}),
  verification:object({candidateId:str,chapter:{type:'integer',minimum:1},passage:str,check:str}),
}}

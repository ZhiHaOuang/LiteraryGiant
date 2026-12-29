import {beliefHeading} from '../../lg-books/src/story-data/reference-fields.js'
import {characterLabeler} from '../../lg-books/src/story-data/labels.js'
export {characterLabeler}

// The dashboard may be between two refreshes. A stale card cannot start
// a comparison against the next book, party, or extraction edition.
function proofReady(row,page,directory,through){
 const chapters=row.display?.source_chapters
 return directory&&page.book_id&&directory.book_id===page.book_id&&page.data_revision&&
  directory.data_revision===page.data_revision&&row.revision&&row.evidence?.length&&
  ['candidate','confirmed'].includes(row.approval)&&row.freshness==='current'&&!row.related_changed?.length&&
  (!row.confirmed_revision||row.confirmed_revision===row.revision)&&through!==null&&
  chapters?.length&&chapters.every(n=>Number.isSafeInteger(n)&&n>0&&(!through||n<=Number(through)))
}
const hasPassages=(directory,id)=>directory.modules.get(id)?.some(m=>m==='core@2.state'||m==='core@2.ability')??false

// Only author-wide graphs have a matching directory. Cutoff graphs use
// the bounded response alone, never an additional full-edition quote read.
export function relationProof(row,page,directory){
 if(row.type==='relation'&&proofReady(row,page,directory))
  return {id:row.id,revision:row.revision,citationCount:row.evidence.length,chapters:row.display.source_chapters}
}

export function readingProof(row,person,page,directory,through){
 // An event-time snapshot is separate from a chapter-based source history.
 if(page.timeline||!proofReady(row,page,directory,through))return
 const actor=row.type==='knowledge'?row.payload.holder:row.type==='state'?row.payload.subject:null
 if(!actor||actor!==person)return
 return {id:row.id,revision:row.revision,citationCount:row.evidence.length,canComparePassages:hasPassages(directory,person)}
}

// Follow the explicit actor order of this revision. Never collapse two
// identically named people or substitute a name from the full directory.
export function comparisonActors(record,page,directory,through){
 const ids=record.type==='event'?record.payload.actors:record.type==='scene'?record.payload.participants:null
 if(!ids?.length||!proofReady(record,page,directory,through))return
 const label=characterLabeler(page.entities)
 const names=[...new Set(ids)].map(id=>{
  const ref=Object.hasOwn(page.directory,id)&&page.directory[id]
  if(ref&&hasPassages(directory,id))return label(id,ref.title)
 })
 if(names.some(Boolean))return names
}

export function comparisonRows(value,row,chapters,names){
 if(!Array.isArray(value?.matches)||value.count!==row.evidence.length||
    !Number.isSafeInteger(value.paragraphs)||value.paragraphs<1||value.paragraphs>value.count||
    value.matches.length>value.paragraphs)return
 const used=new Set(),out=[]
 for(const {position:p,offsets,groups} of value.matches){
  if(!row.display.source_chapters.includes(p?.chapter)||!offsets?.length||!groups?.length)return
  const quotes=[]
  for(const i of offsets){
   if(!Number.isSafeInteger(i)||!row.evidence[i]||used.has(i))return
   const q=row.evidence[i]
   if(p.scene?(!Number.isSafeInteger(p.scene)||p.scene<1||p.sceneParagraph!==q.paragraph):
     (chapters[p.chapter-1]?.id!==q.document_id||p.paragraph!==q.paragraph))return
   used.add(i)
   quotes.push(q.quote)
  }
  const actors=[]
  for(const g of groups){
   if(!Number.isSafeInteger(g.slot)||g.slot<0||g.slot>=names.length)return
   if(names[g.slot])actors.push({...g,title:names[g.slot]})
  }
  if(actors.length)out.push({position:p,quotes,actors})
 }
 return out
}

export function coveredBeliefFields(row,title,through){
 if(!through||row.type!=='knowledge'||!row.payload.proposition)return []
 if(!title.endsWith(beliefHeading(row.payload)))return []
 const full=row.payload.proposition.trim().replace(/。$/u,'')
 return title.endsWith('「'+full+'」')?['proposition','stance']:['stance']
}

const prominence={core:'核心人物',major:'重要人物',supporting:'配角',minor:'次要人物',unknown:'重要程度未定'}
const roles={protagonist:'主角',antagonist:'对抗者',mentor:'导师',ally:'伙伴',other:'其他角色'}
const unique=values=>[...new Set(values.filter(Boolean))]

export function characterRoleView(role){
 const assignments=role?.assignments??[]
 if(!assignments.length)return {label:'未评级',detail:'',scope:'',roles:'',approval:''}
 const scoped=role.status==='scoped'
 const selected=scoped?assignments:assignments.filter(r=>r.scope.kind==='book'&&!r.scope.targets.length&&r.story_time.kind==='all')
 const levels=unique(selected.map(r=>r.prominence)),scopes=unique(selected.map(r=>r.scope.description))
 const approvals=unique(selected.map(r=>r.approval)),roleNames=unique((scoped?selected.flatMap(r=>r.roles):role.roles??[]).map(r=>roles[r]??r))
 const approval=scoped?(approvals.length===1?(approvals[0]==='candidate'?'候选评级':'已确认评级'):'含候选与已确认评级'):(role.approval==='candidate'?'候选评级':role.approval==='confirmed'?'已确认评级':'')
 const prefix=selected.every(r=>r.scope.kind==='arc')?'阶段':'限定范围'
 const label=scoped?(levels.length===1?`${prefix} · ${prominence[levels[0]]??levels[0]}`:'多范围身份'):role.status==='conflict'?'评级待核对':role.status==='unrated'?'未评级':prominence[role.prominence]??'重要程度未定'
 return {label,roles:roleNames.join('、'),approval,detail:[approval,...roleNames].filter(Boolean).join(' · '),scope:scoped?(scopes.length===1?scopes[0]:`${scopes.length} 个限定范围，进入档案查看`):''}
}

const sentences=new Intl.Segmenter('zh',{granularity:'sentence'})
export function firstSentence(text){
 return sentences.segment(text?.trim()??'')[Symbol.iterator]().next().value?.segment.trim()??''
}

export function cardIntro(description,summary){
 const text=firstSentence(description||summary)
 const lead=text.split(/[；;](?!\s*(?:但|却|而|否则|然而|直到|其实))/u)[0]
 // Later appearance details can sit in the dossier. Keep qualifications and plot reversals intact.
 const concise=lead.replace(/，(?:拥有|留着|身穿|头戴)[^，。]*(?:，(?:正在|目前)[^，。]*)?[。]?$/u,'')
 return concise===text?text:concise.replace(/[，、\s]+$/u,'')+'。'
}

// Only a stated chapter range belongs on the small card. The full scope stays in the record.
export function chapterRange(scope){
 const matches=[...scope.matchAll(/(?:第\s*)?([0-9零〇一二三四五六七八九十百千两]+)\s*(?:[-—–~～至到])\s*(?:第\s*)?([0-9零〇一二三四五六七八九十百千两]+)\s*章/gu)]
 if(matches.length===1)return `第 ${matches[0][1]}–${matches[0][2]} 章`
 return matches.length?'':(scope.match(/前\s*[0-9零〇一二三四五六七八九十百千两]+\s*章/u)?.[0]??'')
}

// A topic is a protocol key. Only expose named records that are actually
// reachable in this directory, including alternative candidate updates.
export function observationLinks(row,directory){
 const later=[]
 for(const {id,approval} of directory[row.id]?.successors??[]){
  const to=directory[id]
  if(!to?.title||to.type!==row.type||!['confirmed','candidate'].includes(approval))continue
  later.push({id,title:to.title,status:term(approval)})
 }
 const t=row.story_time
 const begin=directory[t?.after_event],end=directory[t?.before_event]
 const interval=t?.kind==='interval'&&begin?.type==='event'&&end?.type==='event'&&begin.title&&end.title?
  `“${begin.title}”之后，“${end.title}”之前`:''
 return {later,interval}
}

// Only declared reference fields can become links. The dedicated source
// inspector may show original IDs, but must never link to a different edition.
export function displayValue(value,{directory,reference=false,source=false}){
 if(!reference)return {text:term(String(value))}
 if(source)return {text:String(value)}
 const target=Object.hasOwn(directory,value)&&directory[value]
 return target?.title?{text:target.title,id:value}:{text:'当前范围暂无可查看的记录',missing:true}
}

export function previousLabel(type){return {knowledge:'此前认知',relation:'此前关系',state:'此前状态'}[type]??'前序记录'}

export function evidenceLabel(display){
 const chapters=display?.source_chapters??[display?.source?.chapter]
 const numbers=[...new Set(chapters.filter(n=>Number.isSafeInteger(n)&&n>0))].sort((a,b)=>a-b)
 return numbers.length?'依据 第 '+numbers.join('、')+' 章':''
}
export function recordQualifier(record){
 if(record.type==='knowledge')return record.payload.topic?`认知主题：${record.payload.topic}`:'认知主题未登记'
 if(record.type==='revelation')return ({narration:'旁白披露',statement:'人物陈述',hint:'暗示',correction:'纠正先前信息',reveal:'揭晓'})[record.payload.presentation]??''
 return ''
}

const terms={core:'核心人物',major:'重要人物',supporting:'配角',minor:'次要人物',protagonist:'主角',antagonist:'对抗者',mentor:'导师',ally:'伙伴',other:'其他角色',simultaneous:'同时',overlaps:'重叠',range:'时间范围',candidate:'候选',confirmed:'作者已确认',rejected:'已拒绝',withdrawn:'已撤回',text:'文本呈现',character_statement:'人物说法',inference:'分析推测',author:'作者设定',current:'来源有效',stale:'来源已变化',invalid:'证据校验失败',unavailable:'来源不可用',character:'人物',group:'势力',place:'地点',object:'物品',concept:'概念',believes:'相信',doubts:'怀疑',denies:'否认',uncertain:'尚未确定',experience:'亲历',told:'被告知',read:'阅读',unknown:'未知',narration:'旁白',statement:'人物陈述',hint:'暗示',correction:'纠正',reveal:'揭晓',conflict:'冲突',mystery:'悬念',foreshadowing:'伏笔',relationship:'关系',goal:'目标',possible:'可能线索',open:'未解决',resolved:'已回收',abandoned:'已放弃',book:'全书',arc:'阶段',chapter:'章节',scene:'场景',option:'备选',selected:'选定',cancelled:'取消',desire:'欲望',value:'价值取向',fear:'恐惧',behavior:'行为倾向',voice:'表达习惯',contradiction:'内在矛盾',growth:'变化',summary:'概括',rhythm:'节奏',emotion:'情绪',style:'文风',theme:'主题',logic:'逻辑',viewpoint:'视角',constraint:'约束',preference:'偏好',must:'必须',prefer:'倾向',before:'先于',causes:'导致',enables:'促成',obstructs:'阻碍',supports:'支持',contradicts:'质疑',reveals:'揭示',pays_off:'回收',part_of:'属于',motivates:'驱动',all:'全时期',relative:'相对时间',interval:'时间区间'}
export const term=v=>terms[v]??v

// Project committed, public conversation events into an author's working view.
import {briefSection,readBrief} from './brief.js'
import {linkedPlan} from './plan-file.js'
import {createHash} from 'node:crypto'

const clean = s => String(s ?? '').replace(/\*\*|__/g, '').trim()
const publicText = message => (message?.content ?? []).filter(p => p.type === 'text').map(p => p.text).join('\n')
const key = s => createHash('sha256').update(s).digest('hex').slice(0,20)
export const initialView = () => ({turn:0,steps:[],questions:[],answers:{},outline:[]})

export function extractQuestions(text) {
  const found = [], lines = text.replace(/^```[^\n]*\n[\s\S]*?(?:^```[^\n]*$|(?![\s\S]))/gm,'').split('\n')
  let inList = false
  for (const raw of lines) {
    if (/^\s*>/.test(raw)) continue
    const line = clean(raw), heading = line.replace(/^#{1,6}\s*/, '')
    if (/^(?:[一二三四五六七八九十\d]+[.、）)．]\s*)?(?:(?:还|仍)?需要(?:你|您|作者)(?:来)?(?:确认|拍板|决定|选择)|待(?:你|作者)?(?:拍板|确认|决定)|请(?:你|作者)?(?:拍板|确认))(?:的.{0,20}|[：:]?)$/.test(heading)) {
      inList = true
      continue
    }
    if (!line) continue
    const item = line.match(/^(?:[-*•]|\d+[.、)）])\s*(.+)/)
    if (inList && item) found.push(item[1])
    else {
      inList = false
      if (/^(?:请(?:你|您|作者)(?:确认|决定|选择|拍板)|(?:需要|想请)(?:你|您|作者)(?:确认|决定|选择|拍板))/.test(heading)) found.push(heading)
    }
  }
  return [...new Set(found)].slice(0,12)
}

// Earlier projections kept only 500 characters. Recover an unambiguous match
// from the original public message while retaining the previously issued id.
export function restoreQuestionNotes(view, events) {
  for (const q of view.questions) {
    if (q.note?.length !== 500) continue
    const event = events[q.seq]
    if (event?.seq !== q.seq || event.type !== 'assistant/message' || event.data.interrupted || event.data.message?.role !== 'assistant') continue
    const matches = extractQuestions(publicText(event.data.message).slice(-40000)).filter(text => text.startsWith(q.note))
    if (matches.length === 1) q.note = matches[0]
  }
}

// A chapter range describes an arc. It supplies no individual chapter contents.
function outlineTables(lines){
  const arcs=new Map()
  let columns=null
  for(const raw of lines){
    const line=clean(raw)
    if(!line.startsWith('|')||!line.endsWith('|')){columns=null;continue}
    const cells=line.slice(1,-1).split('|').map(clean)
    if(cells.every(c=>/^:?-{2,}:?$/.test(c)))continue
    if(!columns){
      const arc=cells.findIndex(c=>/^(?:幕|情节|情节名称|故事线|场景)$/.test(c))
      if(arc<0)continue
      columns={arc,chapter:cells.findIndex(c=>/^(?:章号|章节|章节范围|章次)$/.test(c)),description:cells.findIndex(c=>/^(?:情节梗概|主要情节|核心事件|梗概|情节内容|章节内容|内容|本章内容|核心冲突|核心)$/.test(c))}
      continue
    }
    const title=cells[columns.arc],detail=cells[columns.description]??'',chapter=cells[columns.chapter]??''
    if(!title||title.length>160||(!detail&&!chapter))continue
    const arc=arcs.get(title)??{id:'arc:'+key(title),title,note:'',status:'planned',chapters:[]}
    const single=chapter.match(/^(?:第\s*)?(\d{1,6})\s*章?$/)
    if(single&&+single[1]>0&&detail){
      arc.chapters.push({id:'chapter:'+single[1],number:+single[1],title:detail.slice(0,160),note:detail.length>160?detail.slice(0,500):'',status:'planned'})
    }else if(detail||chapter){arc.note=[chapter,detail].filter(Boolean).join(' · ').slice(0,500)}
    arcs.set(title,arc)
    if(arcs.size>=24)break
  }
  return [...arcs.values()]
}

// Only explicitly labelled arcs with numbered chapters have an unambiguous parent.
export function extractOutline(text) {
  const beats = []
  let arc, fenced = false
  for (const raw of text.split('\n')) {
    if (/^\s*```/.test(raw)) {fenced=!fenced;continue}
    if (fenced || /^\s*>/.test(raw)) continue
    const line = clean(raw).replace(/^(?:#{1,6}\s*|[-*]\s*)/,'')
    const parent = line.match(/^((?:情节|场景|故事线|段落)\s*[一二三四五六七八九十\d]+|第[一二三四五六七八九十\d]+幕)\s*[：:·、｜|—-]\s*(.{1,160})$/)
    if (parent) {
      if (beats.length===24) break
      arc={id:'arc:'+key(line),title:parent[2],note:'',status:'planned',chapters:[]};beats.push(arc);continue
    }
    const chapter=line.match(/^第\s*(\d{1,6})\s*章\s*[：:·、｜|—-]?\s*(.{1,500})$/)
    if (arc && chapter && arc.chapters.length<40 && +chapter[1]>0) {
      const [title,...detail]=chapter[2].split(/\s*[：:｜|]\s*|\s+—\s+/)
      arc.chapters.push({id:'chapter:'+chapter[1],number:+chapter[1],title:title.slice(0,160),note:detail.join('：'),status:'planned'})
    } else if (/^#/.test(raw) || /^\|/.test(line)) arc=undefined
  }
  const nested=beats.filter(b=>b.chapters.length)
  const outline=nested.length?nested:outlineTables(text.replace(/^```[^\n]*\n[\s\S]*?(?:^```[^\n]*$|(?![\s\S]))/gm,'').split('\n'))
  const chapters=outline.flatMap(b=>b.chapters)
  return chapters.length<=120 && new Set(chapters.map(c=>c.number)).size===chapters.length ? outline : []
}

export function foldEvent(view, event) {
  const {type,data,seq}=event
  if (type==='turn/start') {view.turn=data.turn;view.steps=[];view.request='';view.brief=[];view.authorReply=null}
  if(type==='user/message' && data.source?.kind==='runtime-context'){
    const section=data.source.sections?.find(s=>s.name===briefSection)
    view.brief=readBrief(section?.text,view.turn)
  }
  if (type==='todo/write') view.steps=(data.todos??[]).slice(0,24).map(t=>({title:t.content,status:({completed:'done',in_progress:'running',pending:'queued'})[t.status]}))
  if (type==='user/message' && data.source?.kind==='user') {
    const request=publicText(data).trim()
    if(request)view.request=request.slice(0,160)
    const reply=request.match(/^【作者答复 ([\w:-]{1,80})】\n([^\n]+)\n决定：([\s\S]{1,1200})$/)
    view.authorReply=reply?.[3]??null
    if (reply) {
      view.request=reply[3].slice(0,160)
      view.answers[reply[1]]={title:reply[2],answer:reply[3],seq}
      view.answers=Object.fromEntries(Object.entries(view.answers).slice(-96))
      return {id:reply[1],...view.answers[reply[1]]}
    }
  }
  if (type!=='assistant/message'||data.interrupted||data.message?.role!=='assistant') return
  const message=publicText(data.message)
  // A persisted board already owns its tasks and cards. Re-parsing option
  // examples from the same reply invents a second plan before an author click.
  if(/^情节规划草案 · 工作板 v\d+(?:\n|$)/u.test(message))return
  const text=message.slice(-40000), outline=extractOutline(text)
  if (outline.length) view.outline=outline
  const plan=linkedPlan(text)
  if(plan)view.planLink=plan
  const chapter=text.match(/第\s*(\d{1,6})\s*章(?:的)?(?:草案|草稿|试稿|候选)/)
  if(chapter)view.workingChapter=+chapter[1]
  const questions=extractQuestions(text)
  const topic=q=>q.split(/[：:？?]/,1)[0].trim()
  const recent=view.questions.filter(q=>q.seq===view.questions.at(-1)?.seq&&!view.answers[q.id])
  if(questions.length>=3&&recent.length===questions.length){
    const topics=new Set(questions.map(topic))
    if(recent.filter(q=>topics.has(topic(q.note))).length>=Math.ceil(0.8*questions.length))view.questions=view.questions.filter(q=>!recent.includes(q))
  }
  for (const question of questions) {
    const open=view.questions.some(q=>q.note===question&&!view.answers[q.id])
    const prefix='ask:'+seq+':'
    const legacyId=prefix+key(question.slice(0,500))
    const id=view.questions.some(q=>q.id===legacyId && q.note!==question)?prefix+key(question):legacyId
    if (!open) view.questions.push({id,title:question.slice(0,160),note:question,kind:'author_review',status:'waiting',seq})
  }
  view.questions=view.questions.slice(-48)
}

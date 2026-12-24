import {createHash,randomUUID} from 'node:crypto'
import {anchorLabel,comparePlan,driftLabel,touchesDraft} from './planning-drift.js'
import {repairNumbers} from './planning-batches.js'
import {applyReviews} from './event-review.js'
import {continuityFindings} from './story-continuity.js'
import {savedWork,restoreWork} from './planning-handoff.js'
import {assessPlanning} from './planning-outcome.js'
import {renderChapterReply} from './chapter-work.js'

const keep='保留原安排',accept='按此调整继续'
const key=a=>JSON.stringify([a.from,a.to,a.expected])
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Evaluate a promise when its chapters exist, not merely because a later page
// has not been requested yet. Declared changes are reviewable immediately.
export function draftComparison(work,board,final=false){
  const cards=board.beats.flatMap(b=>b.chapters)
  const cross=continuityFindings(cards,work.staged?.conflicts??work.conflicts)
  if(!work.anchors?.length&&!cross.length)return
  const target=work.contract?.cards
  const relevant=(work.anchors??[]).filter(a=>!target?.from||a.from>=target.from&&a.to<=target.to)
  const result=comparePlan(relevant,board,work.outline,!final)??{total:0,exact:0,similar:0,findings:[]}
  for(const change of work.staged?.changes??[]){
    const original=work.anchors[change.anchor-1]
    result.findings=result.findings.filter(f=>key(f)!==key(original)||f.kind==='declared'||f.outline)
    result.findings.push({...original,kind:'declared',chapter:change.chapter,proposal:change.passage,reason:change.reason})
  }
  result.findings.push(...cross)
  if(cross.length)result.crossChecks=cross.length
  const accepted=new Set(work.decisions?.filter(d=>d.answer===accept).flatMap(d=>d.versions))
  const findings=[]
  for(const f of result.findings){
    const scoped=cards.filter(c=>c.number===f.earlier||c.number===f.chapter||c.number>=f.from&&c.number<=f.to)
    // A rephrased explanation of the same pair is not a new author choice.
    const identity=f.kind==='continuity'?[f.kind,f.earlier,f.chapter]:f
    const version=hash([identity,f.outline?null:scoped.map(c=>[c.number,c.title,c.note])])
    if(accepted.has(version))continue
    const chapter=scoped.find(c=>c.number===f.chapter)??scoped[0]
    const proposal=f.proposal??(f.kind==='check'&&scoped.length>1?scoped.map(c=>'第 '+c.number+' 章 · '+c.title).join('，'):chapter?.note)
    findings.push({...f,version,...proposal?{proposal}:{}})
  }
  return applyReviews({...result,findings},work.assessments)
}

// Only project the affected, already drafted cards into the review panel.
// Show no private checkpoints, undrafted chapters or unrelated passages.
export function reviewView(state){
  if(state?.kind!=='drift')return null
  const rows=state.rows??state.work.staged?.rows??state.work.pending?.board.beats.flatMap(b=>b.chapters)??[]
  return {id:state.id,...state.focus?{focus:state.focus.number}:{},findings:state.findings.map(f=>{
    const cards=rows.filter(c=>c.number===state.focus?.number||touchesDraft(f,c.number)).map(({number,title,note})=>({number,title,note}))
    return {...f,cards,editNumbers:state.focus?[]:repairNumbers([f],rows),...f.kind==='check'&&!f.verdict&&cards.length?{proposal:undefined}:{}}
  })}
}

function description(f){
  if(f.kind==='continuity')return '第 '+f.earlier+' 章「'+f.expected+'」\n第 '+f.chapter+' 章「'+f.proposal+'」\n'+f.reason
  return anchorLabel(f)+'原定「'+f.expected+'」\n'+driftLabel(f)+(f.proposal?'。草案写作「'+f.proposal+'」':'')
}

// The board only receives a question. Unverified pages and source material
// are kept in the private checkpoint and cannot become chapter cards here.
export function suspendDraft(store,id,work,before,comparison,callId){
  // Unrelated chapters get their own decision. A move is one decision
  // spanning both locations. A future outline has no cards to rewrite.
  const rows=work.staged?.rows??work.pending?.board.beats.flatMap(b=>b.chapters)??[]
  const scopeKey=f=>repairNumbers([f],rows).join(',')
  const first=scopeKey(comparison.findings[0])
  const findings=comparison.findings.filter(f=>scopeKey(f)===first)
  const remaining=comparison.findings.filter(f=>scopeKey(f)!==first)
  const decisionId='drift:'+randomUUID()
  const scope=anchorLabel(findings[0])
  const title=findings.length===1&&findings[0].earlier?
    '第 '+findings[0].earlier+'、'+findings[0].chapter+' 章的衔接需要确认':scope+(findings.length>1?'等 '+findings.length+' 项':'')+'的安排需要确认'
  const note=findings.map(description).join('\n\n')
  const task={id:decisionId,title,note:note.length>1000?findings.map(f=>anchorLabel(f)+' · '+driftLabel(f)).join('\n').slice(0,990):note,
    kind:'author_review',status:'waiting',choices:[keep,accept]}
  const state={kind:'drift',id:decisionId,work:savedWork(work),findings,
    ...remaining.length?{remaining:{...comparison,findings:remaining}}:{}}
  const next=store.update(id,before.revision,{...before.board,tasks:[...before.board.tasks,task]},'agent',state)
  const {steps,outcome}=assessPlanning(work,work.plan)
  steps.at(-1).status='waiting'
  Object.assign(outcome,{status:'waiting',pending:1,comparison,cardStatus:'waiting',
    drafted:work.staged?.rows.length??work.pending?.changed.length??0})
  store.record(id,{key:'drift:'+next.revision,role:'coordinator',source:'board',at:new Date().toISOString(),
    status:'waiting',summary:title,steps,outcome,plannedChoices:[{id:decisionId,title}],
    ...work.outline?{outline:work.outline}:{}})
  work.outcome=outcome
  work.reply={step:work.step,revision:next.revision,callId,accepted:false,
    pause:'已暂拟 '+outcome.drafted+' 张章卡，尚未写入工作板。\n\n'+note.replace(/([\\`*_[\]<>!|#])/g,'\\$1')+
      '\n\n请在面板选择「'+keep+'」或「'+accept+'」。选择只影响本次规划草案。'}
  work.candidate=null
  work.planning=null
  work.pending=null
  work.plan=null
  return {saved:false,waiting:true,revision:next.revision,question:task.title}
}

// An explicit single-card change can also remove an intervening permission.
// Compare the two boards before writing. Existing concerns are not reopened.
export function reviewFocusedEdit(store,id,work,before,draft,callId){
  const cards=board=>board.beats.flatMap(b=>b.chapters)
  const number=work.focus.number,rows=cards(draft)
  const identity=f=>hash([f.earlier,f.chapter,f.reason])
  const prior=new Set(continuityFindings(cards(before.board)).map(identity))
  const findings=continuityFindings(rows).filter(f=>!prior.has(identity(f))).map(f=>({...f,version:identity(f)}))
  if(!findings.length)return
  const {title,note}=rows.find(c=>c.number===number)
  const task={id:'drift:'+randomUUID(),title:'第 '+number+' 章的新改动会影响前后衔接，是否保留？',
    kind:'author_review',status:'waiting',choices:[keep,accept],note:findings.map(description).join('\n\n').slice(0,990)}
  const state={kind:'drift',id:task.id,focus:{number,title,note},findings,
    rows:rows.filter(c=>c.number===number||findings.some(f=>touchesDraft(f,c.number)))}
  const next=store.update(id,before.revision,{...before.board,tasks:[...before.board.tasks,task]},'agent',state)
  work.edit=null
  work.stopStatus='waiting'
  work.reply={step:work.step,revision:next.revision,callId,accepted:false,
    pause:'第 '+number+' 章暂未改动。'+findings.map(f=>'第 '+f.earlier+'、'+f.chapter+' 章 · '+f.reason).join('\n\n')+
      '\n\n请在面板选择「'+keep+'」放弃新稿，或「'+accept+'」只更新第 '+number+' 章。'}
  store.record(id,{key:'drift:'+next.revision,role:'coordinator',source:'board',at:new Date().toISOString(),
    status:'waiting',summary:task.title,plannedChoices:[{id:task.id,title:task.title}]})
  return {saved:false,waiting:true,revision:next.revision,question:task.title}
}

function resolveFocusedEdit(store,id,before,state,answer,turn,step){
  const {number,title,note}=state.focus
  const board={...before.board,tasks:before.board.tasks.map(t=>t.id===state.id?{...t,status:'done'}:t)}
  if(answer===accept)board.beats=board.beats.map(b=>({...b,chapters:b.chapters.map(c=>c.number===number?{...c,title,note}:c)}))
  const next=store.update(id,before.revision,board,'author')
  const summary='第 '+number+' 章 · '+(answer===accept?'已按选择更新章卡':'保留原安排，未更改任何章卡')
  store.record(id,{key:'drift-answer:'+next.revision,role:'coordinator',source:'board',at:new Date().toISOString(),
    status:'done',revision:next.revision,summary})
  const waitingNotice=answer===accept?renderChapterReply(next,before.board,answer):summary+'。'
  return {turn,step,waitingNotice}
}

export function continueDraft(store,teams,agent,answer,turn,step,messageId){
  const before=store.read(agent.id),state=store.progress(agent.id,before.revision)
  const task=before.board.tasks.find(t=>t.id===answer[1])
  if(state?.kind!=='drift'||state.id!==task?.id||task.title!==answer[2]||task.status!=='waiting'||
     !task.choices.includes(answer[3]))return
  if(state.focus)return resolveFocusedEdit(store,agent.id,before,state,answer[3],turn,step)
  const work=restoreWork(state,turn,step,messageId)
  work.candidate.revision=before.revision
  teams.checkPlan(agent,work.candidate)
  const choice={answer:answer[3],title:task.title,versions:state.findings.map(f=>f.version),
    changes:state.findings.map(({version,...change})=>change)}
  work.decisions=[...work.decisions??[],choice]
  const board={...before.board,tasks:before.board.tasks.map(t=>t.id===task.id?{...t,status:'done'}:t)}
  if(answer[3]===keep){
    const pending=work.pending?.board
    const rows=work.staged?.rows??pending?.beats.flatMap(b=>b.chapters)??[]
    const numbers=repairNumbers(state.findings,rows)
    if(work.outline&&state.findings.some(f=>f.outline)){
      work.outline=work.outline.map(s=>{
        if(!state.findings.some(f=>f.outline&&(s.from<=f.to&&s.to>=f.from||s.from===f.actualFrom)))return s
        const original=work.anchors.filter(a=>a.from<=s.to&&a.to>=s.from).map(a=>a.expected).join('；')
        if(!original||original.length>1000)return s
        return {...s,summary:original}
      })
      if(work.staged)work.staged.rows=rows.map(c=>{
        const part=work.outline.find(s=>s.from===c.number)
        return part?{...c,summary:part.summary}:c
      })
    }
    if(numbers.length){
      if(work.conflicts)work.conflicts=work.conflicts.filter(c=>!numbers.includes(c.chapter)&&!numbers.includes(c.earlier))
      work.edit={numbers,...!work.staged?{board:pending}:{}}
      work.pending=null
    }
  }else if(work.pending){
    work.pending.board.tasks=board.tasks
    work.pending.id=randomUUID()
    work.pending.revision=before.revision+1
    work.pending.comparison=draftComparison(work,work.pending.board,true)
  }
  const next=store.update(agent.id,before.revision,board,'author')
  work.candidate.revision=next.revision
  if(answer[3]===accept&&state.remaining){
    suspendDraft(store,agent.id,work,next,state.remaining,null)
    work.waitingNotice=work.reply.pause
    return work
  }
  const progress=assessPlanning(work,work.plan)
  store.record(agent.id,{key:'drift-answer:'+next.revision,role:'coordinator',source:'agent',at:new Date().toISOString(),
    status:'reported',summary:task.title+' · '+choice.answer,...work.outline?{outline:work.outline}:{},...progress})
  return work
}

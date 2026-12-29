import {createHash,randomUUID} from 'node:crypto'
import {anchorLabel,comparePlan,requiresOrder,driftLabel,touchesDraft,eventBody,quotedEvent} from './planning-drift.js'
import {crossChapterChecks,hasKnowledgeChannel} from './cross-chapter-logic.js'
import {settledAttributions} from './chapter-audit.js'
import {refreshPlot} from './plot-synopsis.js'
import {repairNumbers} from './planning-batches.js'
import {applyReviews,beginReview} from './event-review.js'
import {continuityFindings,sameConflict} from './story-continuity.js'
import {savedWork,restoreWork} from './planning-handoff.js'
import {assessPlanning} from './planning-outcome.js'
import {renderChapterReply} from './chapter-work.js'

const keep='保留原安排',accept='按此调整继续'
const key=a=>JSON.stringify([a.from,a.to,a.expected])
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

const wording=text=>text.normalize('NFKC').replace(/\s+/gu,'').replace(/[，。；,.]+$/gu,'')
const legacyDeclaration=f=>hash([f.kind,key(f),f.chapter,wording(f.proposal)])
// A quoted line can stay unchanged while its proposed destination changes.
const declarationId=f=>hash([legacyDeclaration(f),wording(f.reason)])

// Only unambiguous, bounded chapter moves are reusable. A caption such as
// "author agreed" carries no authority, and any other change stays visible.
function destination(reason,scope){
  const text=wording(reason).replace(/(?:未|不)取消/gu,'')
  if(!scope||/如果|假如|倘若|若|除非|前提|才可|可能|或许|暂定|取消|改由|改派|改成|改为|换成|替换|接替|不再|放弃|另加|新增|改口|推翻|撤回|拒绝|[未不没]同意|没有同意|[未不没](?:顺延|推迟|改期|移|挪|延后|延期|提前)|或(?:者)?第?\d|[?？]/u.test(text))return
  const moves=[...text.matchAll(/(?:顺延|延后|推迟|延期|移|提前|改期|改|挪)(?:到|至|在)第?(\d{1,4})章?(?:[—–~至到-]第?(\d{1,4})章?)?(?![\d—–~至到-])/gu)]
  if(moves.length!==1)return
  const from=Number(moves[0][1]),to=Number(moves[0][2]??from)
  if(from>=scope.from&&from<=to&&to<=scope.to)return {from,to}
}

// Rebuild the grant from the author's recorded decision AND its still-live
// declaration. Old checkpoints can be upgraded only with the original reason.
function confirmedMoves(work,declarations,accepted){
  const moves=new Map()
  for(const d of work.decisions??[]){
    for(const [i,f] of (d.changes??[]).entries()){
      if(f.kind!=='declared')continue
      moves.delete(key(f))
      const id=declarationId(f),version=d.versions?.[i]
      if(d.answer!==accept||version!==id&&version!==legacyDeclaration(f)||
        !declarations.some(c=>declarationId(c)===id))continue
      accepted.add(id)
      const target=destination(f.reason,work.contract?.cards)
      if(target&&(f.from!==target.from||f.to!==target.to))moves.set(key(f),{...target,original:f,declarations:[]})
    }
  }
  return moves
}

// A short quote can omit the actor or a preceding negation. Pin the
// surrounding sentence as well, without tying approval to unrelated scenes.
function quoteContext(scoped,chapter,quote){
  const card=scoped.find(c=>c.number===chapter)
  if(!card)return null
  return wording(quotedEvent(card.note,quote)??eventBody(card.note))
}

// A version represents the decision, not how many other chapters have
// arrived. Keep dates, negations and the actual replacement. An outline can
// become a card without changing the question. For unresolved comparisons
// without a grounded proposal all relevant notes remain necessary.
function decisionVersion(f,scoped,source){
  if(f.kind==='declared')return declarationId(f)
  if(f.kind==='conditional'){
    return hash([f.kind,key(f),f.chapter,wording(f.proposal)])
  }
  if(f.kind==='source'||f.kind==='continuity'){
    return hash([f.kind,f.kind==='source'?source:null,f.earlier,f.paragraph,f.chapter,f.character,
      wording(f.expected),wording(f.proposal),quoteContext(scoped,f.earlier,f.expected),quoteContext(scoped,f.chapter,f.proposal)])
  }
  return hash([f,f.outline?null:scoped.map(c=>[c.number,c.title,c.note])])
}

// Evaluate a promise when its chapters exist, not merely because a later page
// has not been requested yet. Declared changes are reviewable immediately.
export function draftComparison(work,board,final=false){
  const cards=board.beats.flatMap(b=>b.chapters)
  const cross=continuityFindings(cards,work.staged?.conflicts??work.conflicts,work.candidate?.basis?.chapters,work.candidate?.basis?.characterHistory)
  if(!work.anchors?.length&&!cross.length)return
  const target=work.contract?.cards
  const relevant=(work.anchors??[]).filter(a=>!target?.from||a.from>=target.from&&a.to<=target.to)
  const result=comparePlan(relevant,board,work.outline,!final)??{total:0,exact:0,similar:0,findings:[]}
  const accepted=new Set(work.decisions?.filter(d=>d.answer===accept).flatMap(d=>d.versions))
  const declarations=(work.staged?.changes??[]).map(c=>({...work.anchors[c.anchor-1],kind:'declared',
    chapter:c.chapter,proposal:c.passage,reason:c.reason}))
  const moves=confirmedMoves(work,declarations,accepted)
  for(const f of declarations){
    const move=moves.get(key(f))
    // A declaration replaces the soft match at the old date, never an
    // independent conflict, condition or an unverified order of events.
    result.findings=result.findings.filter(item=>key(item)!==key(f)||item.kind==='declared'||
      item.kind==='conditional'||item.outline||item.explicit||item.order&&!move)
    if(move&&f.chapter>=move.from&&f.chapter<=move.to&&f.chapter!==move.original.chapter){
      const target=destination(f.reason,work.contract.cards)
      if(target?.from===move.from&&target.to===move.to){
        move.declarations.push({chapter:f.chapter,passage:f.proposal,reason:f.reason})
        continue
      }
    }
    result.findings.push(f)
  }
  // Granting a date never grants the event. Require evidence from the
  // destination even when the writer correctly omits a repeat declaration.
  for(const {from,to,original,declarations:reports} of moves.values()){
    const complete=cards.filter(c=>c.number>=from&&c.number<=to).length===to-from+1
    if(!complete&&!final)continue
    const {expected}=original
    result.findings.push({kind:complete?'check':'missing',from,to,expected,
      schedule:{from:original.from,to:original.to,declarations:reports},...requiresOrder(expected)?{order:'before'}:{}})
  }
  result.findings.push(...cross)
  if(cross.length)result.crossChecks=cross.length
  const findings=[]
  let settled
  const typed=new Set([...work.audit?.issues??[],...work.audit?.resolved??[]].filter(i=>i.attribution).map(i=>i.version))
  for(const f of result.findings){
    const scoped=cards.filter(c=>c.number===f.earlier||c.number===f.chapter||c.number>=f.from&&c.number<=f.to)
    const source=work.candidate?.source?.fingerprint
    const version=decisionVersion(f,scoped,source)
    if(accepted.has(version)&&!typed.has(version))continue
    // A re-quote may reuse a vote only if the exact original decision
    // still matches the current two events, including their subjects.
    if((f.kind==='source'||f.kind==='continuity')&&work.decisions?.some(d=>d.answer===accept&&
      d.changes?.some((v,i)=>v.kind===f.kind&&v.character===f.character&&sameConflict(v,f,scoped)&&
        !typed.has(d.versions?.[i])&&d.versions?.[i]===decisionVersion(v,scoped,source))))continue
    if(f.kind==='continuity'&&typed.size){
      settled??=settledAttributions(work,board)
      if(settled(f))continue
    }
    const chapter=scoped.find(c=>c.number===f.chapter)??scoped[0]
    const proposal=f.proposal??(f.kind==='check'&&scoped.length>1?scoped.map(c=>'第 '+c.number+' 章 · '+c.title).join('，'):chapter?.note)
    findings.push({...f,version,...proposal?{proposal}:{}})
  }
  return applyReviews({...result,findings},work.assessments)
}

const draftRows=work=>work.staged?.rows??(work.pending?.board??work.edit?.board)?.beats.flatMap(b=>b.chapters)??[]

// Only project the affected, already drafted cards into the review panel.
// Show no private checkpoints, undrafted chapters or unrelated passages.
export function reviewView(state){
  if(state?.kind!=='drift')return null
  const rows=state.rows??draftRows(state.work)
  return {id:state.id,...state.focus?{focus:state.focus.number}:{},findings:state.findings.map(f=>{
    const cards=rows.filter(c=>c.number===state.focus?.number||touchesDraft(f,c.number)).map(({number,title,note})=>({number,title,note}))
    return {...f,cards,editNumbers:state.focus?[]:repairNumbers([f],rows),...f.kind==='check'&&!f.verdict&&cards.length?{proposal:undefined}:{}}
  })}
}

function description(f){
  if(f.kind==='source')return (f.character?'涉及第 '+f.affected.join('、')+' 章。':'')+'正文第 '+f.earlier+' 章第 '+f.paragraph+' 段「'+f.expected+'」\n暂拟第 '+f.chapter+' 章「'+f.proposal+'」\n'+f.reason
  if(f.kind==='continuity')return '第 '+f.earlier+' 章「'+f.expected+'」\n第 '+f.chapter+' 章「'+f.proposal+'」\n'+f.reason
  if(f.order==='before'&&f.before&&f.before.chapter>f.chapter)
    return anchorLabel(f)+'原定「'+f.expected+'」\n应先发生 · 第 '+f.before.chapter+' 章「'+f.before.passage+
      '」\n应后发生 · 第 '+f.chapter+' 章「'+f.proposal+'」\n'+f.reason
  return anchorLabel(f)+'原定「'+f.expected+'」\n'+driftLabel(f)+(f.proposal?'。草案写作「'+f.proposal+'」':'')
}

// The board only receives a question. Unverified pages and source material
// are kept in the private checkpoint and cannot become chapter cards here.
export function suspendDraft(store,id,work,before,comparison,callId){
  // Unrelated chapters get their own decision. A move is one decision
  // spanning both locations. A future outline has no cards to rewrite.
  const rows=draftRows(work)
  const scopeKey=f=>f.kind==='source'||f.kind==='continuity'?f.version:repairNumbers([f],rows).join(',')
  const first=scopeKey(comparison.findings[0])
  const findings=comparison.findings.filter(f=>scopeKey(f)===first)
  const remaining=comparison.findings.filter(f=>scopeKey(f)!==first)
  const decisionId='drift:'+randomUUID()
  const scope=anchorLabel(findings[0])
  const title=findings.length===1&&findings[0].character?scope+' · '+findings[0].character+'的出场依据待核对':
    findings.length===1&&findings[0].kind==='source'?scope+'与前文条件需要核对':
    findings.length===1&&findings[0].earlier?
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
export function reviewFocusedEdit(store,id,work,before,draft,callId,chapters=[],receipt,history=[]){
  const cards=board=>board.beats.flatMap(b=>b.chapters)
  const number=work.focus.number,rows=cards(draft)
  const identity=(f,scope)=>hash([decisionVersion(f,scope,receipt?.source?.fingerprint),f.affected?.includes(number)])
  const old=cards(before.board)
  // Removing a witness between two unchanged cards can break a later
  // deduction. Re-evaluate both snapshots, including soft two-source checks.
  // With unchanged endpoints only losing the last valid channel reopens a
  // question. A different receipt, an unrelated edit or a pre-existing gap
  // does not, and this guard never excuses a new conclusion.
  const lost=p=>p.kind==='attribution'&&number<=p.chapter&&hasKnowledgeChannel(p,old)&&!hasKnowledgeChannel(p,rows)
  const inspect=(cards,previous=false)=>[
    ...continuityFindings(cards,[],chapters,history),
    ...crossChapterChecks(cards).filter(p=>p.earlier&&!(previous&&lost(p))).map(({earlier,chapter,prior,passage,reason})=>({
      kind:'continuity',earlier,chapter,from:chapter,to:chapter,expected:prior,proposal:passage,reason}))
  ]
  const prior=new Set(inspect(old,true).map(f=>identity(f,old)))
  const findings=inspect(rows).map(f=>({...f,version:identity(f,rows)})).filter(f=>!prior.has(f.version))
  if(!findings.length)return
  const {title,note}=rows.find(c=>c.number===number)
  const task={id:'drift:'+randomUUID(),title:'第 '+number+' 章的新改动会影响前后衔接，是否保留？',
    kind:'author_review',status:'waiting',choices:[keep,accept],note:findings.map(description).join('\n\n').slice(0,990)}
  const state={kind:'drift',id:task.id,focus:{number,title,note},findings,receipt,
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
  if(answer===accept)board.beats=board.beats.map(b=>refreshPlot(b,b.chapters.map(c=>c.number===number?{...c,title,note}:c)))
  const next=store.update(id,before.revision,board,'author',state.receipt,'focused')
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
  if(state.focus){
    if(state.receipt&&answer[3]===accept)teams.planningChapters(agent,state.receipt,before.revision)
    return resolveFocusedEdit(store,agent.id,before,state,answer[3],turn,step)
  }
  const work=restoreWork(state,turn,step,messageId)
  work.candidate.revision=before.revision
  teams.checkPlan(agent,work.candidate)
  const choice={answer:answer[3],title:task.title,versions:state.findings.map(f=>f.version),
    changes:state.findings.map(({version,...change})=>change)}
  work.decisions=[...work.decisions??[],choice]
  const board={...before.board,tasks:before.board.tasks.map(t=>t.id===task.id?{...t,status:'done'}:t)}
  if(answer[3]===keep){
    const pending=work.pending?.board??work.edit?.board
    const rows=draftRows(work)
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
  let remaining=state.remaining
  // The destination can already be on this page. Rebuild this checkpoint
  // before showing a queued question computed prior to the author's vote.
  if(answer[3]===accept&&work.staged&&choice.changes.some(f=>
    f.kind==='declared'&&destination(f.reason,work.contract.cards))){
    remaining=work.pending?.comparison??draftComparison(work,{beats:[{chapters:work.staged.rows}]})
    if(remaining?.findings.length&&beginReview(work,remaining,next.revision)){
      work.review.step=-1
      remaining=null
    }
  }
  // One quote can be accepted and another rejected on the same card.
  // Collect those decisions before replacing that card, not afterwards when
  // stageEdits has already invalidated the old quotations.
  if(work.edit&&remaining?.findings.length){
    const rows=draftRows(work)
    remaining={...remaining,findings:remaining.findings.filter(f=>repairNumbers([f],rows).join(',')===work.edit.numbers.join(','))}
  }
  if((answer[3]===accept||work.edit)&&remaining?.findings.length){
    suspendDraft(store,agent.id,work,next,remaining,null)
    work.waitingNotice=work.reply.pause
    return work
  }
  const progress=assessPlanning(work,work.plan)
  store.record(agent.id,{key:'drift-answer:'+next.revision,role:'coordinator',source:'agent',at:new Date().toISOString(),
    status:'reported',summary:task.title+' · '+choice.answer,...work.outline?{outline:work.outline}:{},...progress})
  return work
}

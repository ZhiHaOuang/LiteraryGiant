import {outcomeLines} from './planning-outcome.js'
import {anchorLabel,driftLabel} from './planning-drift.js'
// Solo reports advance sequentially. A real member receipt can satisfy more
// than one promised deliverable, but cannot prove a save or an author choice.
export function reportChapterStep(work, steps, delivery) {
  if (!Array.isArray(steps) || steps.length<2 || steps.length>6) throw Error('章节规划需要 2—6 个具体步骤，最后一步为写入章节卡。')
  if (new Set(steps.map(s=>s.title.trim())).size!==steps.length) throw Error('每个步骤需要不同的标题。')
  const previous=work.plan
  if (previous && delivery && delivery!==work.delivery) throw Error('本轮章节交付方式已经确定。')
  if (previous && work.step<=work.reportStep) throw Error('先等待前一步回执，再在下一轮工具调用中更新步骤。')
  if (previous && (previous.length!==steps.length || steps.some((s,i)=>s.title!==previous[i].title))) {
    throw Error('请使用上次回执中的 steps 原标题逐步更新。')
  }
  if(previous&&work.candidate&&work.contract&&work.openingAccepted){
    const live=steps.filter(s=>['running','waiting'].includes(s.status))
    if(live.length!==1||steps.at(-1).status==='done'||steps.some((s,i)=>
       previous[i].status==='done'&&s.status!=='done'||
       s.status==='done'&&work.contract.deliverables[i].kind==='choice'&&!work.authorAnswer)){
      throw Error('保留已交回项目，标明当前一步。作者选择和写卡由实际回执确认。')
    }
    work.plan=steps.map(s=>({...s}))
    work.reportStep=work.step
    return
  }
  const active=previous?previous.findIndex(s=>s.status==='running')+1:0
  if(active>=steps.length || steps.some((s,i)=>s.status!==(i<active?'done':i===active?'running':'queued'))){
    throw Error(previous?'本次只完成上一个 running 步骤，并启动下一步。最后一步由写卡成功完成。':'首报只启动第一步，其余 queued，尚未工作的步骤不能标为 done。')
  }
  work.delivery=delivery??work.delivery
  work.plan=steps.map(s=>({...s}))
  work.reportStep=work.step
}

export function requireWriteStep(work) {
  if(work.plan&&work.contract&&work.candidate&&(work.resumedPlan||work.openingAccepted&&work.step>work.reportStep))return
  if (!work.plan || work.plan.at(-1).status!=='running' || work.reportStep>=work.step) {
    throw Error('先用 lg_chat_progress 声明 delivery、提交本轮拆分并逐步推进；最后一步 running 的回执返回后，再单独写入章节卡。')
  }
}

const quote=text=>String(text??'').replace(/([\\\x60*_[\]<>!|#])/g,'\\$1').replace(/\n/g,'\n\n')
// Match the card's single line break in the rendered Markdown answer.
const noteText=text=>text.split('\n').map(quote).join('  \n')
export function renderChapterReply(snapshot, before, authorAnswer, outcome, alternatives) {
  const {revision,board}=snapshot
  const old=new Map(before.beats.flatMap(b=>b.chapters.map(c=>[c.id,c])))
  const lines=['情节规划草案 · 工作板 v'+revision]
  lines.push(...outcomeLines(outcome))
  for(const c of outcome?.evidence??[])if(c.verdict!=='supported')
    lines.push('待核实 · '+quote(c.question)+'　'+quote(c.reason))
  if(authorAnswer)lines.push('**本轮作者答复**',quote(authorAnswer))
  if(outcome?.decisions?.length)lines.push('**拟卡中的作者决定**',...outcome.decisions.map(d=>quote(d.title)+' · '+quote(d.answer)))
  if(outcome?.comparison?.findings.length){
    lines.push('**与已选方案核对**')
    lines.push(outcome.comparison.findings.map(item=>'- '+anchorLabel(item)+'原定「'+quote(item.expected)+'」 · '+quote(driftLabel(item))).join('\n'))
  }
  if(outcome?.expected>1&&alternatives?.length){
    lines.push('**规划成员的候选**')
    for(const a of alternatives){
      lines.push('**'+quote(a.title)+'**　'+quote(a.premise)+(a.tradeoffs?.length?'　取舍：'+quote(a.tradeoffs.join('、')):''))
      if(outcome.pending&&!outcome.changedCards&&a.beats?.length)lines.push(a.beats.map(b=>'- '+quote(b)).join('\n'))
    }
  }
  for (const beat of board.beats) {
    const earlier=before.beats.find(b=>b.id===beat.id)
    const chapters=beat.chapters.filter(c=>!earlier?.chapters.some(p=>p.id===c.id)||JSON.stringify(old.get(c.id))!==JSON.stringify(c))
    if(!chapters.length&&earlier&&earlier.title===beat.title&&earlier.note===beat.note)continue
    lines.push('## '+quote(beat.title))
    if(beat.note)lines.push(noteText(beat.note))
    for(const chapter of chapters){
      lines.push('**第 '+chapter.number+' 章 · '+quote(chapter.title)+'**')
      if(chapter.note)lines.push(noteText(chapter.note))
    }
  }
  const chapterIds=new Set(board.beats.flatMap(b=>b.chapters.map(c=>c.id)))
  for(const c of old.values())if(!chapterIds.has(c.id))lines.push('已从规划移除第 '+c.number+' 章「'+quote(c.title)+'」。')
  const waiting=board.tasks.filter(t=>t.kind==='author_review'&&t.status==='waiting')
  if(waiting.length){
    lines.push('**待作者决定**')
    for(const item of waiting)lines.push(quote(item.title)+(item.note?'　'+quote(item.note):''))
  }
  return lines.join('\n\n')
}

// DSH stores these chunks as the native reply. No new inference or usage is generated.
export function* chapterReplyStream(text,signal) {
  signal?.throwIfAborted()
  yield {type:'block-start',index:0,blockType:'text'}
  yield {type:'text-delta',index:0,text}
  yield {type:'block-end',index:0,block:{type:'text',text}}
  yield {type:'finish',reason:{kind:'stop'},lgOrigin:'chapter-receipt'}
}


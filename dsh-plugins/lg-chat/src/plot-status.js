import {panelProgress} from './activity.js'
export const literaryKinds={characters:'Characters',conflict:'Conflict',foreshadowing:'Foreshadowing'}

export function goalRuns(beats){
  return beats.filter(b=>b.goalProposal).map(b=>({id:'goal:'+b.id,goalBeatId:b.id,title:(b.goal?'调整目标 · ':'确认目标 · ')+b.title,
    note:'当前：'+(b.goal||'尚未确认')+'\n建议：'+b.goalProposal.text+'\n原因：'+b.goalProposal.reason,status:'waiting',needsReply:true}))
}

export function plotStatus(snapshot,beat,{running=false,pending=false,stale=false,progress}={}){
  const results=[]
  if(beat){
    for(const event of snapshot.activity??[])if(event.result?.beatId===beat.id)results.push({...event.result,key:event.key,at:event.at,
      summary:event.result.label==='Saved Plan'&&event.summary?event.summary:event.result.summary})
    const chapters=new Set(beat.chapters.map(c=>c.id))
    for(const member of [...snapshot.members??[],...snapshot.linkedMembers??[]]){
      if(member.status!=='completed'||!member.summary||!snapshot.board.tasks.some(t=>t.teamTaskId===member.id&&(t.beatId===beat.id||chapters.has(t.chapterId))))continue
      results.push({key:'member:'+member.id,at:member.completed_at??member.updated_at,summary:member.summary,detail:member.objective+'\n'+member.summary,label:'Candidate',beatId:beat.id})
    }
  }
  results.sort((a,b)=>String(b.at).localeCompare(String(a.at)))
  const work=progress??panelProgress(snapshot,{running,pending,stale})
  const completed=work.steps.filter(s=>s.status==='done')
  const report=work.report?.source==='agent'&&!work.report.result&&completed.length?work.report:null
  const sessionWork=report?{key:report.key,label:'Session Report',unscoped:true,at:report.at,summary:report.summary,detail:report.detail||report.summary}:completed.length?{key:'session-steps',label:'Session Steps',unscoped:true,at:work.report?.at,
    summary:completed.map(s=>s.title).join('；'),detail:completed.map(s=>'✓ '+s.title).join('\n')}:null
  const goal=beat?.goal?{label:'Plot Goal',text:beat.goal,confirmed:true}:
    beat?.note?{label:'Plot Outline',text:beat.note,confirmed:false}:
    snapshot.board.goal?{label:'Session Brief',text:snapshot.board.goal,confirmed:false}:null
  return {goal,chapter:beat?.chapters.find(c=>c.status==='current'),sessionWork,
    position:work.thisTurn.findLast(e=>e.source==='context'&&e.position)?.position,
    step:work.active,status:work.status,live:work.status==='running',
    results:results.slice(0,5).map(r=>({...r,earlierGoal:r.goal!==undefined&&r.goal!==beat?.goal}))}
}

// Only explicitly linked records are fetched, on demand, through the existing Books reader.
export async function loadPlotRecords(path,kind,ids,read,signal){
  if(!Object.hasOwn(literaryKinds,kind))throw Error('未知文学资料类别')
  if(!ids.length)return []
  if(!path)throw Error('此会话尚未关联已登记作品，无法读取文学资料。')
  const pages=await Promise.all(ids.map(id=>read({action:'story-data',path,options:{id,limit:1}},signal)))
  signal?.throwIfAborted()
  if(pages.some(p=>p.book_id!==pages[0].book_id||p.data_revision!==pages[0].data_revision))throw Error('资料在读取期间已变化，请重新打开。')
  return pages.map((page,i)=>{
    const record=page.records.find(r=>r.id===ids[i])
    if(!record)return {id:ids[i],unavailable:true}
    const valid=kind==='characters'?record.type==='entity'&&record.payload.entity_kind==='character':
      kind==='conflict'?record.type==='thread'&&record.payload.thread_kind==='conflict':record.type==='thread'&&record.payload.thread_kind==='foreshadowing'
    if(!valid)return {id:ids[i],unavailable:true}
    return record
  })
}

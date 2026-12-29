import React,{useState,useRef,useEffect} from 'react'
import {Plus,X} from 'lucide-react'
import {IconButton,statusNames} from './ui.jsx'
import {beatStates,taskStates,kinds,chapterNoteLimit} from './board.js'
const kindNames={analysis:'分析',planning:'规划',writing:'创作',review:'自检',foreshadowing:'伏笔',style:'文风',author_review:'作者审阅',preparation:'准备'}
const uid=()=>crypto.randomUUID()
const option=(s)=><option key={s} value={s}>{statusNames[s]??s}</option>
export function PlanEditor({snapshot,section,onSave,onClose}){
 const [board,setBoard]=useState(()=>structuredClone(snapshot.board)),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const dialog=useRef(null),plot=section==='plot'
 useEffect(()=>{dialog.current.showModal();return()=>dialog.current?.close()},[])
 const beat=(id,patch)=>setBoard(b=>({...b,beats:b.beats.map(r=>r.id===id?{...r,...patch}:r)}))
 const task=(id,patch)=>setBoard(b=>({...b,tasks:b.tasks.map(r=>r.id===id?{...r,...patch}:r)}))
 const chapter=(bid,id,patch)=>setBoard(b=>({...b,beats:b.beats.map(r=>r.id===bid?{...r,chapters:r.chapters.map(c=>c.id===id?{...c,...patch}:c)}:r)}))
 async function save(e){e.preventDefault();setBusy(true);setError('');try{const tasks=board.tasks.map(t=>t.choices?{...t,choices:t.choices.map(v=>v.trim()).filter(Boolean)}:t);await onSave(snapshot.revision,{...board,tasks,version:2});onClose()}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <dialog className="lgc-editor" ref={dialog} aria-label={plot?'编辑情节与章节':'编辑阶段待办'} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}><form onSubmit={save}><header><b>{plot?'情节与章节规划':'阶段待办'}</b><IconButton label="关闭编辑" disabled={busy} onClick={onClose}><X/></IconButton></header>
 <label>本次创作目标<input maxLength={240} value={board.goal} onChange={e=>setBoard({...board,goal:e.target.value})}/></label>
 <div className="lgc-editor-scroll">
 {plot?board.beats.map(row=><fieldset key={row.id}><label>情节标题<input aria-label="情节标题" required maxLength={160} value={row.title} onChange={e=>beat(row.id,{title:e.target.value})}/></label><label>状态<select aria-label="情节状态" value={row.status} onChange={e=>beat(row.id,{status:e.target.value})}>{beatStates.map(option)}</select></label><label className="lgc-wide">情节梗概<textarea aria-label="情节梗概" value={row.note} maxLength={1000} rows={2} onChange={e=>beat(row.id,{note:e.target.value,synopsisOrigin:'author'})}/></label>
 <div className="lgc-editor-chapters lgc-wide">{row.chapters.map(ch=><div className="lgc-chapter-fields" key={ch.id}><label>章号<input aria-label="章号" type="number" min={1} required value={ch.number} onChange={e=>chapter(row.id,ch.id,{number:Number(e.target.value)})}/></label><label>章节标题<input aria-label="章节标题" value={ch.title} maxLength={160} required onChange={e=>chapter(row.id,ch.id,{title:e.target.value})}/></label><label>章节状态<select aria-label="章节状态" value={ch.status} onChange={e=>chapter(row.id,ch.id,{status:e.target.value})}>{beatStates.map(option)}</select></label><label className="lgc-wide">本章准备写什么<textarea aria-label="章节内容" rows={2} value={ch.note} maxLength={chapterNoteLimit} onChange={e=>chapter(row.id,ch.id,{note:e.target.value})}/></label><button className="lgc-link" type="button" onClick={()=>beat(row.id,{chapters:row.chapters.filter(c=>c.id!==ch.id)})}>移出章节规划</button></div>)}<button type="button" className="lgc-link" disabled={row.chapters.length>=40} onClick={()=>beat(row.id,{chapters:[...row.chapters,{id:uid(),number:Math.max(0,...board.beats.flatMap(b=>b.chapters.map(c=>c.number)))+1,title:'',note:'',status:'planned'}]})}><Plus/>添加章节分支</button></div>
 <button type="button" className="lgc-link" onClick={()=>setBoard({...board,beats:board.beats.filter(b=>b.id!==row.id)})}>移出情节规划</button></fieldset>):board.tasks.map(row=><fieldset key={row.id}><label>待办事项<input aria-label="待办事项" required maxLength={160} value={row.title} onChange={e=>task(row.id,{title:e.target.value})}/></label><label>状态<select aria-label="待办状态" value={row.status} onChange={e=>task(row.id,{status:e.target.value})}>{taskStates.map(option)}</select></label><label>类型<select value={row.kind} onChange={e=>task(row.id,{kind:e.target.value,choices:e.target.value==='author_review'?row.choices:undefined,teamTaskId:e.target.value==='author_review'?'':row.teamTaskId})}>{kinds.map(k=><option key={k} value={k}>{kindNames[k]}</option>)}</select></label><label>关联情节<select value={row.beatId} onChange={e=>task(row.id,{beatId:e.target.value,chapterId:''})}><option value="">未指定</option>{board.beats.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select></label><label>关联章节<select value={row.chapterId} onChange={e=>task(row.id,{chapterId:e.target.value})}><option value="">未指定</option>{board.beats.filter(b=>!row.beatId||b.id===row.beatId).flatMap(b=>b.chapters).map(c=><option key={c.id} value={c.id}>第 {c.number} 章 · {c.title}</option>)}</select></label><label>跟踪成员任务<select disabled={row.kind==='author_review'} value={row.teamTaskId} onChange={e=>task(row.id,{teamTaskId:e.target.value})}><option value="">手动／Main 更新</option>{snapshot.members.map(t=><option key={t.id} value={t.id}>{t.objective}</option>)}</select></label>
 {row.kind==='author_review'&&<label className="lgc-wide">答复选项（每行一个）<textarea aria-label="答复选项" rows={2} maxLength={323} value={(row.choices??[]).join('\n')} onChange={e=>task(row.id,{choices:e.target.value.split('\n')})}/></label>}
 <div className="lgc-scope-fields lgc-wide"><label>起始章<input type="number" min={1} aria-label="起始章" value={row.scope.from??''} onChange={e=>task(row.id,{scope:{...row.scope,from:e.target.value?Number(e.target.value):null}})}/></label><span>—</span><label>截至章<input type="number" min={1} aria-label="截至章" value={row.scope.to??''} onChange={e=>task(row.id,{scope:{...row.scope,to:e.target.value?Number(e.target.value):null}})}/></label></div><label className="lgc-wide">说明<textarea aria-label="待办说明" rows={2} maxLength={1000} value={row.note} onChange={e=>task(row.id,{note:e.target.value})}/></label><button type="button" className="lgc-link" onClick={()=>setBoard({...board,tasks:board.tasks.filter(t=>t.id!==row.id)})}>移出待办</button></fieldset>)}
 </div>
 <button type="button" className="lgc-add" disabled={busy||(plot?board.beats.length>=24:board.tasks.length>=48)} onClick={()=>setBoard(plot?{...board,beats:[...board.beats,{id:uid(),title:'',note:'',status:board.beats.length?'planned':'current',chapters:[]}]}:{...board,tasks:[...board.tasks,{id:uid(),title:'',note:'',kind:'preparation',status:'queued',scope:{from:null,to:null},beatId:'',chapterId:'',teamTaskId:''}]})}><Plus/>{plot?'添加情节':'添加待办'}</button>
 <p className="lgc-muted">这里只保存工作草稿；不会采用正文或确认正式剧情。</p>{error&&<p role="alert" className="lgc-error">{error}</p>}<footer><button type="button" onClick={onClose} disabled={busy}>取消</button><button className="lgc-primary" disabled={busy}>{busy?'正在保存…':'保存计划'}</button></footer></form></dialog>
}

/** The author edits a pinned revision; a concurrent proposal never replaces this form. */
export function GoalEditor({snapshot,beatId,onSave,onClose,running}){
 const beat=snapshot.board.beats.find(b=>b.id===beatId),proposal=beat.goalProposal
 const [value,setValue]=useState(proposal?.text??beat.goal??''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const dialog=useRef(null)
 useEffect(()=>{const node=dialog.current;node.showModal();return()=>node.close()},[])
 async function save(reject=false){
  if(busy)return
  setBusy(true);setError('')
  const goal=reject?beat.goal:value.trim()
  try{await onSave(snapshot.revision,{...snapshot.board,beats:snapshot.board.beats.map(b=>b.id===beatId?{...b,goal,goalProposal:null}:b)});onClose()}
  catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <dialog ref={dialog} className="lgc-editor lgc-goal-editor" aria-label="情节目标" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}><form onSubmit={e=>{e.preventDefault();void save()}}>
  <header><b>{beat.title} · Goal</b><IconButton label="关闭目标编辑" disabled={busy} onClick={onClose}><X/></IconButton></header>
  <div className="lgc-editor-scroll">
   <p className="lgc-muted">当前生效目标</p><p className="lgc-goal-current">{beat.goal||'尚未确认'}</p>
   {proposal&&<><p className="lgc-muted">Main 的建议</p><p>{proposal.text}</p><p className="lgc-muted">原因：{proposal.reason}</p></>}
   <label>情节目标<textarea aria-label="情节目标" autoFocus required maxLength={240} rows={3} value={value} onChange={e=>setValue(e.target.value)}/></label>
   <p className="lgc-muted">保存后成为生效目标；正文与故事事实仍需分别采用。{running?'Main 将在下一步读取变更，已在执行的任务不会被强制中断。':''}</p>
  </div>
  {error&&<p role="alert" className="lgc-error">{error}</p>}
  <footer>{proposal&&<button type="button" disabled={busy} onClick={()=>save(true)}>{beat.goal?'保留原目标':'拒绝建议'}</button>}<button type="button" disabled={busy} onClick={onClose}>取消</button><button className="lgc-primary" disabled={busy||!value.trim()}>{busy?'正在保存…':proposal?'确认目标':'保存目标'}</button></footer>
 </form></dialog>
}

import React,{useEffect,useRef,useState} from 'react'
import {X} from 'lucide-react'
import {IconButton} from './ui.jsx'
import {Badge} from '@/components/ui/badge-clean'

const stances={believes:'相信',doubts:'怀疑',denies:'否认',uncertain:'不确定'}
const comparison={single:'行动候选',agree:'选择一致',conflict:'选择分歧',incomplete:'未完整交稿'}
const blank=()=>({subject:'',profile:'',motive:''})
const initial=()=>({people:[blank()],event:'',phase:'after',scene:'',options:['','']})

function Result({participant:{name,payload,uncertain},answer}){
 return <article>
  <strong>{name}</strong>
  {answer?.failed?<p>未提交有效选择</p>:answer?<>
    <b>{answer.option}</b>
    <p>{answer.action}</p>
    {answer.line&&<blockquote>“{answer.line}”</blockquote>}
    <small>代价</small><p>{answer.cost}</p>
    {answer.basis.length>0&&<small>引用的认知</small>}
  </>:<>
    <p>{payload.profile}</p><small>动机</small><p>{payload.motive}</p>
    <small>此时的认知</small>
  </>}
  {!answer?.failed&&payload.knowledge.map((k,i)=>!answer||answer.basis.includes(i+1)?
    <p key={i}><Badge>{stances[k.stance]}</Badge> {k.proposition}</p>:null)}
  {!answer&&uncertain>0&&<small>{uncertain} 条时间不确定的认知已排除</small>}
 </article>
}

function handoff(form,result){
 return ['请把以下人物行动作为备选，结合当前章卡讨论，暂不改动章卡或正文。',
  '共同情境 · '+form.scene,...result.results.map(a=>a.name+'选择「'+a.option+'」。'+a.action+
   (a.line?'“'+a.line+'”':'')+'可能的代价是'+a.cost)].join('\n')
}

export function CharacterStudy({request,discuss,disabled,revision}){
 const dialog=useRef(),scroll=useRef(),operation=useRef()
 const [menu,setMenu]=useState(null),[through,setThrough]=useState(''),[form,setForm]=useState(initial)
 const [preview,setPreview]=useState(),[result,setResult]=useState(),[error,setError]=useState(''),[pending,setPending]=useState('')
 const [base,setBase]=useState(revision)
 const stale=base!==revision,locked=!!pending||disabled||stale
 const ready=!!menu?.events.length&&!!menu.people.length&&Number(through)===menu.through_chapter
 const valid=ready&&form.event&&form.scene.trim()&&form.options.every(s=>s.trim())&&form.people.every(p=>p.subject&&p.profile.trim()&&p.motive.trim())
 const reset=()=>{setPreview(null);setResult(null);setError('')}
 const patch=change=>{setForm({...form,...change});reset()}
 const person=(i,change)=>patch({people:form.people.map((p,j)=>i===j?{...p,...change}:p)})
 async function send(action,data,done){
   if(operation.current)return
   const controller=new AbortController()
   operation.current={controller,cancel:()=>{
     controller.abort()
     if(action==='run')void request('cancel',revision,{ticket:data.ticket}).catch(()=>{})
   }}
   setPending(action);setError('')
   try{
     const value=await request(action,revision,data,controller.signal)
     if(!controller.signal.aborted){done(value);scroll.current?.scrollTo({top:0})}
   }catch(e){
     if(!controller.signal.aborted){setError(e.message);if(action==='run')setPreview(null)}
   }finally{
     if(operation.current?.controller===controller){operation.current=null;setPending('')}
   }
 }
 function load(through_chapter){
   reset();setMenu(null);setForm(initial())
   return send('menu',{through_chapter},data=>{setThrough(String(data.through_chapter));setMenu(data)})
 }
 function open(){
   setBase(revision);setThrough('');dialog.current.showModal();void load()
 }
 function close(){
   operation.current?.cancel();operation.current=null;setPending('');dialog.current.close()
 }
 useEffect(()=>()=>operation.current?.cancel(),[])
 return <>
  <button type="button" className="lgc-link" disabled={disabled} onClick={open}>人物推演</button>
  <dialog className="lgc-editor lgc-study" ref={dialog} aria-label="人物推演" onCancel={e=>{e.preventDefault();close()}}>
   <form onSubmit={e=>e.preventDefault()}>
    <header><strong>人物推演</strong>
     {preview&&<Badge tone={result?.comparison==='conflict'?'warning':'neutral'}>{result?comparison[result.comparison]:'视角预览'}</Badge>}
     <IconButton label="关闭人物推演" onClick={close}><X/></IconButton>
    </header>
    <div className="lgc-editor-scroll" ref={scroll}>
     {!preview?<fieldset disabled={locked}>
      <div className="lgc-study-time">
       <label>阅读至第几章<input type="number" value={through} min={1} max={menu?.chapters} onChange={e=>setThrough(e.target.value)}/></label>
       <button type="button" className="lgc-link" disabled={!Number.isSafeInteger(Number(through))||Number(through)<1} onClick={()=>load(Number(through))}>读取范围</button>
       {ready&&<>
        <label>故事事件<select value={form.event} onChange={e=>patch({event:e.target.value})}>
         <option value="">选择事件</option>{menu.events.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
        </select></label>
        <label>时点<select value={form.phase} onChange={e=>patch({phase:e.target.value})}><option value="before">发生前</option><option value="after">发生后</option></select></label>
       </>}
      </div>
      {menu&&(!menu.people.length||!menu.events.length)&&<p role="status">这个范围缺少已确认的人物或事件。请先在资料页核对，候选资料不会用于推演。</p>}
      {ready&&<>
       <label>共同可见的情境<input value={form.scene} onChange={e=>patch({scene:e.target.value})} maxLength={600} placeholder="只写当场能观察到的事"/></label>
       <div className="lgc-study-grid">
        {form.options.map((o,i)=><label key={i}>互斥选项 {i+1}<input maxLength={80} value={o} onChange={e=>patch({options:form.options.map((v,j)=>j===i?e.target.value:v)})}/></label>)}
       </div>
       <div className="lgc-study-grid">
        {form.people.map((p,i)=><article key={i}>
         <label>人物 {i+1}<select value={p.subject} onChange={e=>person(i,{...blank(),subject:e.target.value})}>
          <option value="">选择人物</option>
          {menu.people.map(v=><option key={v.id} value={v.id} disabled={form.people.some((q,j)=>j!==i&&q.subject===v.id)}>{v.name}</option>)}
         </select></label>
         <label>性格与处境<input maxLength={300} value={p.profile} onChange={e=>person(i,{profile:e.target.value})}/></label>
         <label>当前动机<input maxLength={160} value={p.motive} onChange={e=>person(i,{motive:e.target.value})}/></label>
         {i===1&&<button className="lgc-link" type="button" onClick={()=>patch({people:form.people.slice(0,1)})}>移除第二人</button>}
        </article>)}
        {form.people.length===1&&menu.people.length>1&&<button type="button" className="lgc-link lgc-study-plus" onClick={()=>patch({people:[...form.people,blank()]})}>＋ 加入第二人</button>}
       </div>
      </>}
     </fieldset>:<>
      <p>{form.scene}</p>
      <p className="lgc-study-options">{form.options.join('　/　')}</p>
      <div className="lgc-study-grid">
       {preview.participants.map((p,i)=><Result key={i} participant={p} answer={result?.results[i]}/>)}
      </div>
     </>}
     {stale&&<p role="alert">工作板有变动，请重新打开人物推演。</p>}
     {error&&<p role="alert">{error}</p>}
    </div>
    <footer>
     {pending?<><Badge tone="success" live>{pending==='run'?'独立推演中':'读取资料中'}</Badge><button type="button" onClick={close}>停止</button></>:preview?<><small>{preview.provider} / {preview.model}</small>
       <button type="button" onClick={reset}>返回设定</button>
       {result?result.comparison!=='incomplete'&&<button type="button" className="lgc-study-primary" disabled={locked} onClick={()=>{close();discuss(handoff(form,result))}}>放入对话框</button>:
        <button type="button" disabled={locked} className="lgc-study-primary" onClick={()=>send('run',{ticket:preview.ticket},setResult)}>独立推演 · {form.people.length} 个模型任务</button>}
     </>:<><small>预览不调用模型</small><button type="button" disabled={!valid||locked} className="lgc-study-primary"
        onClick={()=>send('preview',{form:{...form,through_chapter:Number(through)}},setPreview)}>预览人物视角</button></>}
    </footer>
   </form>
  </dialog>
 </>
}

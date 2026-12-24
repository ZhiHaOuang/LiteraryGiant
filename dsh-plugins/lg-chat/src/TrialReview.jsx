import React,{useState} from 'react'
import {X} from 'lucide-react'
import {Badge} from '@/components/ui/badge-clean'
import {IconButton} from './ui.jsx'

const steps={evidence:'核对参考章',write:'试写',review:'独立审读',revise:'局部修订'}
export function TrialReview({value,stale,busy,save,acceptance,compareTrial,discuss,dialog}){
 const [pending,setPending]=useState(false),[error,setError]=useState('')
 const [preview,setPreview]=useState(null),[confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState('')
 const [pair,setPair]=useState(null),[rating,setRating]=useState({})
 const waiting=value.status==='waiting'
 const retained=value.status==='retained'
 const applied=value.publication==='applied',archived=value.publication==='archived'
 const conflicts=preview?.supervision?.reports.flatMap(r=>r.conflicts)??[]
 const failed=['failed','cancelled','interrupted'].includes(value.status)
 const locked=stale||busy||pending
 const submit=async()=>{
   setPending(true);setError('')
   try{await save(value.id,value.revision,!value.hasTarget)}catch(e){setError(e.message)}finally{setPending(false)}
 }
 const clear=()=>{setPreview(null);setConfirmed(false);setError('');setPair(null);setRating({})}
 async function rate(submit){
   if(locked)return
   setPending(true);setError('')
   try{
     const data=await compareTrial(value.id,value.revision,submit?{...rating,key:pair.key}:undefined)
     setPair(data);setRating(data.response??{})
   }catch(e){setError(e.message)}finally{setPending(false)}
 }
 async function compare(commit){
   if(locked||commit&&(!confirmed||!preview||conflicts.length))return
   setPending(true);setError('')
   try{
     const result=await acceptance(value.id,commit?preview:undefined)
     if(commit){
       clear()
       const warnings=[result.syncError,result.publicationError].filter(Boolean)
       setNotice(warnings.length?'正文已采用，仍需处理 · '+warnings.join(' / '):'已采用为第 '+value.chapter+' 章正文')
     }else{setPreview(result);setConfirmed(false)}
   }catch(e){clear();setError(e.message)}finally{setPending(false)}
 }
 const choose=command=>{dialog.current.close();discuss(command)}
 const state=applied?'已采用':archived?'已处理':stale?'章卡已变':retained?'已留会话':value.saved?'已存候选':waiting?'待审阅':failed?'未完成':steps[value.step]
 return <div className="lgc-trial" aria-label="试稿进度">
   <span>第 {value.chapter} 章试稿</span>
   <Badge tone={stale||waiting&&!value.saved?'warning':failed?'danger':'success'} live={!stale&&!waiting&&!failed&&busy}>{state}</Badge>
   {value.text&&<>
     <button type="button" className="lgc-link" onClick={()=>dialog.current.showModal()}>查看试稿{value.findings?.length?' · '+value.findings.length+' 项':''}</button>
     <dialog ref={dialog} className="lgc-editor lgc-plot-detail" aria-label="试稿与审读" onClose={clear}>
       <header><b>第 {value.chapter} 章 · 试稿</b><IconButton label="关闭试稿" onClick={()=>dialog.current.close()}><X/></IconButton></header>
       {pair?<><div className="lgc-detail-scroll" key="pair">
         {pair.texts.map((text,i)=><section key={i}><h3>稿件 {i?'B':'A'}</h3><p>{text}</p></section>)}
         <fieldset disabled={locked||!!pair.response} className="lgc-rating">
           <label>偏好<select value={rating.choice??''} onChange={e=>setRating({...rating,choice:e.target.value})}>
             <option value="">选择</option><option>A</option><option>B</option><option value="neither">均不满意</option><option value="equal">无法区分</option>
           </select></label>
           <label>采用程度<select value={rating.use??''} onChange={e=>setRating({...rating,use:e.target.value})}>
             <option value="">选择</option><option value="ready">直接采用</option><option value="minor">少量修改</option><option value="major">需要大改</option><option value="unusable">不可用</option>
           </select></label>
           <label className="lgc-wide">主要原因<textarea rows={2} maxLength={300} value={rating.reason??''} onChange={e=>setRating({...rating,reason:e.target.value})}/></label>
         </fieldset>
         {error&&<p role="alert">{error}</p>}
        </div>
        <footer><small>{pair.response?'已记录 · '+pair.revised+' 是修订稿':'评阅不改变候选与正文'}</small>
          <button type="button" disabled={pending} onClick={clear}>返回试稿</button>
          {!pair.response&&<button type="button" disabled={locked||!rating.choice||!rating.use||!rating.reason?.trim()} onClick={()=>rate(true)}>记录评阅</button>}
        </footer></>:<><div className="lgc-detail-scroll" key={preview?'compare':'read'}>
         {preview&&<><h3>当前正文 · {preview.title}</h3><p>{preview.original||'本章为空'}</p>
           <h3>拟采用的整章内容</h3></>}
         <p>{value.text}</p>
         {value.summary&&<h3>独立审读</h3>}
         {value.summary&&<p>{value.summary}</p>}
         {value.findings?.map((f,i)=><article key={i}>
           <b>{f.claim}</b>
           {f.evidence.map((e,j)=><blockquote key={j}>{e.candidate_task_id?'试稿':'第 '+e.chapter+' 章'}第 {e.paragraph} 段 · {e.quote}</blockquote>)}
           {f.command&&!preview&&!applied&&!archived&&<button type="button" disabled={locked} className="lgc-link" onClick={()=>choose(f.command)}>只修第 {f.paragraph} 段并复核</button>}
         </article>)}
         {[...value.questions??[],...value.unknowns??[]].map((q,i)=><p key={i}>待核实 · {q}</p>)}
         {error&&<p role="alert">{error}</p>}
         {notice&&<p role="status">{notice}</p>}
         {conflicts.map((c,i)=><p key={i} role="alert">正式设定冲突 · {c.explanation}</p>)}
       </div>
       <footer>
         {preview&&!applied&&!archived&&!conflicts.length?<label className="lgc-accept-check">
           <input type="checkbox" checked={confirmed} disabled={locked} onChange={e=>setConfirmed(e.target.checked)}/>
           用此试稿替换第 {value.chapter} 章全文
         </label>:<small>{applied?'当前正文 · 版本 '+value.saved:archived?'此版本已处理':stale?'请按最新章卡重新试写。':
           conflicts.length?'请先在文学审阅中处理正式设定冲突。':value.saved?'候选版本 '+value.saved+' · 正文未变':
           retained?'已在会话保留，不创建正文章节。':!value.hasTarget?'尚无对应正文章节。':'正文未变'}</small>}
         {value.publication==='candidate'&&(preview?<><button type="button" disabled={pending} onClick={clear}>返回试稿</button>
           <button type="button" disabled={locked||!confirmed||!!conflicts.length} onClick={()=>compare(true)}>确认采用整章</button></>:
           <button type="button" disabled={locked} onClick={()=>compare(false)}>对照正文</button>)}
         {value.retry&&<button type="button" disabled={locked} onClick={()=>choose(value.retry)}>重新审读</button>}
         {value.comparable&&!preview&&!applied&&!archived&&<button type="button" disabled={locked} onClick={()=>rate(false)}>{value.rated?'查看评阅':'匿名比较两稿'}</button>}
         {!value.saved&&waiting&&<button type="button" disabled={locked} onClick={submit}>{value.hasTarget?'保存为候选':'保留会话试稿'}</button>}
       </footer></>}
     </dialog>
   </>}
 </div>
}

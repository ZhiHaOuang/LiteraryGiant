import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, Play, Quote, ScanText } from 'lucide-react'
import { ReviewStack } from './ToastStack.jsx'
import { ChoiceGroup } from './review-toolbar.jsx'
import { checkers, runWritingChecks, replaceFinding } from './writing-checks.js'

const shortNames={repetition:'Repeats',lieflat:'Lieflat'}
const icons={punctuation:Quote,repetition:Copy,lieflat:ScanText}
const statusOptions = [['open','Open'],['all','All statuses']]

export function useWritingChecks(text, source, saved, expanded, onReport, onApply) {
  const [enabled,setEnabled]=useState(()=>saved?.enabled ?? checkers.map(c=>c.id))
  const [report,setReport]=useState(saved?.report ?? null), [error,setError]=useState('')
  const [active,setActive]=useState('')
  const stale=!!report && report.source!==text
  function publish(report, providers=enabled) {
    setReport(report);onReport({report,enabled:providers})
  }
  const scan=useCallback(()=>{
    try {
      const next=runWritingChecks(text,enabled)
      if (text===source) next.findings=next.findings.map(item=>({...item,anchor:[item.start,item.end]}))
      setError('');setActive('')
      return next
    } catch(e){setError(e.message);return null}
  },[text,source,enabled])
  useEffect(()=>{
    if (!enabled.length || (report && (!stale || expanded))) return
    // Let the chapter paint first and coalesce edits made while the stack is folded.
    const timer=setTimeout(()=>{
      const next=scan()
      if(next)setReport(next)
    },stale?200:0)
    return ()=>clearTimeout(timer)
  },[scan,enabled,report,stale,expanded])
  function run() {
    const next=scan()
    if(next)publish(next)
  }
  function apply(id,replacement) {
    try {
      const next=replaceFinding(report,text,id,replacement)
      setReport(next);setError('');setActive('')
      onApply(next.source,{report:next,enabled})
    } catch(e){setError(e.message)}
  }
  function decide(id,status) {
    if(stale)return
    publish({...report,findings:report.findings.map(item=>item.id===id?{...item,status}:item)})
    if(active===id)setActive('')
  }
  return {enabled,report,error,active,setActive,stale,run,apply,decide,
    toggle(id){
      const next=enabled.includes(id)?enabled.filter(v=>v!==id):[...enabled,id]
      setEnabled(next);publish(null,next);setActive('');setError('')
    },
    reset(){setReport(null);setActive('');setError('')},
  }
}

function Suggestion({item,viewingDraft,disabled,onApply,onDecide,onLocate}) {
  const [replacement,setReplacement]=useState(item.replacement ?? item.quote)
  const open=item.status==='open'
  return <>
    <blockquote>{item.quote}</blockquote><p>{item.message}</p>
    {open ? <>
      <label>{item.replacement===null?'Your replacement':'Replacement'}<textarea aria-label={'Replacement for '+item.title} maxLength={4000} value={replacement}
        disabled={disabled} onChange={e=>setReplacement(e.target.value)}/></label>
      <div className="lgrv-inline"><button disabled={disabled} onClick={onLocate}>{viewingDraft || item.anchor?'Locate':'Locate in draft'}</button>
        <button disabled={disabled||replacement===item.quote} onClick={()=>onApply(replacement)}>{replacement===''?'Remove from draft':'Accept into draft'}</button>
        <button disabled={disabled} onClick={()=>onDecide('ignored')}>Ignore</button></div>
    </> : <div className="lgrv-inline"><span>{item.status==='applied'?'Applied to draft':item.status==='ignored'?'Ignored':'Overlaps an edit — run checks again'}</span>
      {item.status==='ignored' && <button disabled={disabled} onClick={()=>onDecide('open')}>Restore suggestion</button>}</div>}
  </>
}

export function CheckSettings({checks,disabled,filter,onFilter,onToggle,onRun}) {
  return <>
    <div className="lgrv-checker-row lgrv-options" role="group" aria-label="Checkers">
      {checkers.map(checker=>{
        const Icon=icons[checker.id]
        return <button type="button" key={checker.id} disabled={disabled} aria-label={checker.name}
        title={checker.name} aria-pressed={checks.enabled.includes(checker.id)} onClick={()=>onToggle(checker.id)}>
        <Icon className="lgrv-check-icon" size={13} aria-hidden="true"/><span className="lgrv-check-text">{shortNames[checker.id] ?? checker.name}</span>
      </button>})}
    </div>
    <div className="lgrv-check-actions">
      <ChoiceGroup compact label="Show suggestions" choices={statusOptions} value={filter}
        onChange={onFilter}/>
      <span className="lgrv-options lgrv-tool-action"><button type="button" disabled={disabled||!checks.enabled.length} onClick={onRun} aria-label="Run checks" title="Run checks"><Play size={12} aria-hidden="true" className="lgrv-check-icon"/><span className="lgrv-check-text">Run checks</span></button></span>
    </div>
  </>
}

export function ReviewChecks({id,target,onSelect,icon,checks,disabled,onLocate,expanded,viewingDraft,filter,limit,setLimit}) {
  const container=useRef(null)
  const {report,stale}=checks
  const items=report?.findings ?? [], visible=items.filter(item=>filter==='all'||item.status==='open')
  useLayoutEffect(()=>{
    if(!expanded||!checks.active)return
    const index=visible.findIndex(item=>item.id===checks.active)
    if(index>=limit){setLimit(index+1);return}
    const card=[...container.current?.querySelectorAll('[data-check-card]') ?? []].find(el=>el.dataset.checkCard===checks.active)
    card?.scrollIntoView({block:'nearest',behavior:'instant'})
  },[checks.active,report,limit,filter,expanded])
  const messages=visible.slice(0,limit).map(item=>({
    id:item.id, preview:[item.title,item.quote].filter(Boolean).join(" · "), className:'lgrv-check-card'+(item.id===checks.active?' selected':''),
    attrs:{'data-check-card':item.id,tabIndex:-1},
    header:<div className="lgrv-card-head"><strong>{item.title}</strong><span>{checkers.find(c=>c.id===item.provider)?.name}</span></div>,
    body:<Suggestion item={item} viewingDraft={viewingDraft} disabled={disabled||stale}
      onApply={replacement=>checks.apply(item.id,replacement)} onDecide={status=>checks.decide(item.id,status)} onLocate={()=>onLocate(item)}/>,
  }))
  const count=!checks.enabled.length?0:report && !stale?visible.length:null
  const status=checks.error || 'Checking suggestions'
  return <div className="lgrv-checks" ref={container}>
    <ReviewStack name="suggestions" id={id} label="Suggestions" icon={icon} items={messages} count={count}
      badge={count ?? <span aria-label={status} title={status}>{checks.error?'!':'…'}</span>}
      expanded={expanded} target={target} onSelect={onSelect} disabled={disabled} notice={<>
        {checks.error && <p role="alert">{checks.error}</p>}
        {stale && <p role="status">Text changed. These suggestions are out of date; run checks again.</p>}
        {report && (report.coverage.truncated||report.coverage.skippedLines>0) && <p role="status">Partial scan: {report.coverage.truncated?'the 200-suggestion limit was reached. ':''}{report.coverage.skippedLines} line(s) over 4,000 characters skipped.</p>}
        {report && !visible.length && <p className="lgrv-empty">{items.length?'No open suggestions.':'No suggestions.'}</p>}
      </>}
      footer={visible.length>limit && <button onClick={()=>setLimit(n=>n+30)}>Show more suggestions</button>}/>
  </div>
}

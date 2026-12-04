import React, { useLayoutEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'

// The disclosure belongs to the first message. That message keeps its identity in both layouts.
export function ReviewStack({name,id,label,icon,items,count=items.length,badge=count,expanded,target,onSelect,disabled,notice,footer}) {
  const toggle=useRef(null),hadFocus=useRef(false)
  const front=items[0]
  useLayoutEffect(()=>{
    const button=toggle.current
    if(button && hadFocus.current && button.ownerDocument.activeElement===button.ownerDocument.body)
      button.focus({preventScroll:true})
  },[front?.id])
  const backs=expanded?0:Math.min(2,Math.max(0,(count ?? 0)-1))
  const heading=<button ref={toggle} type="button" className="lgrv-stack" data-stack={name}
    aria-label={(expanded?'Collapse ':'Expand ')+label.toLowerCase()} aria-expanded={expanded}
    aria-controls={id+'-detail'} aria-describedby={!expanded && front?.preview?id+'-preview':undefined}
    title={(expanded?'Collapse ':'Expand ')+label.toLowerCase()} disabled={disabled} onFocus={()=>{hadFocus.current=true}}
    onBlur={event=>{if(event.relatedTarget)hadFocus.current=false}}
    onClick={()=>onSelect(target===name?null:name)}>
    <span className="lgrv-stack-face">{(!expanded || !front) && <span className="lgrv-stack-icon" aria-hidden="true">{front?.icon ?? icon}</span>}
      <span className="lgrv-stack-copy"><strong>{label}</strong>{!expanded && front?.preview && <span id={id+'-preview'}>{front.preview}</span>}</span>
      {badge!=null && (!expanded || !front) && <small>{badge}</small>}<ChevronDown size={14} className="lgrv-stack-arrow" aria-hidden="true"/>
    </span>
  </button>
  return <section className="lgrv-stack-panel" role="region" aria-label={label} data-group={name}
    data-expanded={expanded} style={{'--back-count':backs}}>
    {Array.from({length:backs},(_,i)=><span key={'back'+i} className="lgrv-stack-back" aria-hidden="true"
      style={{'--depth':backs-i}}/>)}
    {items.length ? items.map((item,i)=><section key={item.id} {...item.attrs} className={item.className?'lgrv-card '+item.className:'lgrv-card'}
      hidden={i>0 && !expanded} data-front={i===0 || undefined}>
      <div className="lgrv-message-heading">
        {expanded && item.header}{i===0 && heading}
      </div>
      <div id={i===0?id+'-detail':undefined} className="lgrv-message-detail" hidden={!expanded}>
        {i===0 && notice}{item.body}
      </div>
    </section>) : <div className="lgrv-empty-stack" data-front>{heading}
      <div id={id+'-detail'} className="lgrv-stack-notice" hidden={!expanded}>{notice}</div>
    </div>}
    {expanded && footer}
  </section>
}


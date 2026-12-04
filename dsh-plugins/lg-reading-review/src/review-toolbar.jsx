import React, { useLayoutEffect, useRef, useState } from 'react'
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives'

import { ChevronDown,SlidersHorizontal } from 'lucide-react'
import { RollingCounter } from './RollingCounter.jsx'

const fontKeys=['serif','sans','kai']
const fontLabels=['Serif','Sans serif','Kai']
const compactFonts=['Serif','Sans','Kai']
const versionStates={candidate:'Candidate',rejected:'Rejected',draft:'Draft',accepted:'Accepted'}

// Reserve the current choice first, then fill the remaining space with its neighbors.
function fitChoices(widths, current, room, gap, moreWidth) {
  const visible = widths.map(() => true)
  const fullWidth = widths.reduce((sum,width) => sum + width, 0) + gap * (widths.length - 1)
  if (widths.length <= 1 || fullWidth <= room) return visible
  visible.fill(false)
  visible[current] = true
  let left = room - moreWidth - gap - widths[current]
  const neighbors = widths.map((_,i) => i).filter(i => i !== current)
    .sort((a,b) => Math.abs(a-current) - Math.abs(b-current))
  for (const i of neighbors) {
    if (widths[i] + gap > left) continue
    visible[i] = true
    left -= widths[i] + gap
  }
  return visible
}

const shortLabels = { 'Font size':'Size', 'Line height':'Line', 'Paragraph spacing':'Spacing' }

export function ChoiceGroup({label, unit, choices, value, onChange, disabled = false, compact = false}) {
  const slot = useRef(null), row = useRef(null), more = useRef(null)
  const [visible,setVisible] = useState([]), [menuOpen,setMenuOpen] = useState(false)
  useLayoutEffect(() => {
    const container = slot.current, track = row.current
    const buttons = [...track.querySelectorAll(':scope > button')]
    if (!buttons.length) return
    const current = Math.max(0,choices.findIndex(([key]) => key === value))
    function fit() {
      if (!container.clientWidth) { setMenuOpen(false); return }
      const style = getComputedStyle(track), buttonStyle = getComputedStyle(buttons[0])
      const padding = parseFloat(buttonStyle.paddingLeft) + parseFloat(buttonStyle.paddingRight)
      const widths = buttons.map(button => button.firstElementChild.getBoundingClientRect().width + padding)
      const room = container.clientWidth - (track.offsetWidth - track.clientWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const next = fitChoices(widths,current,room,parseFloat(style.columnGap),more.current.getBoundingClientRect().width)
      setVisible(old => old.length === next.length && old.every((v,i) => v === next[i]) ? old : next)
      if (next.every(Boolean)) setMenuOpen(false)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    container.ownerDocument.fonts.addEventListener('loadingdone',fit)
    return () => { observer.disconnect(); container.ownerDocument.fonts.removeEventListener('loadingdone',fit) }
  }, [choices,value])
  const nameOf = text => unit ? text + ' ' + unit : text
  const hiddenChoices = choices.flatMap(([,text,unavailable],i) => visible[i] === false
    ? [{id:String(i),label:nameOf(text),disabled:unavailable}] : [])
  const open = menuOpen && !disabled && hiddenChoices.length > 0
  const moreLabel = 'More ' + label.toLowerCase() + ' options'
  return <div className={compact?'lgrv-filter':'lgrv-setting'} role="group" aria-label={label}>
    {!compact && <div className="lgrv-setting-label" title={label}>
      <span className={shortLabels[label] ? 'lgrv-label-long' : undefined}>{label}</span>
      {shortLabels[label] && <span className="lgrv-label-short">{shortLabels[label]}</span>}
      {unit && <small>{unit}</small>}
    </div>}
    <div className="lgrv-option-slot" ref={slot}><div className="lgrv-options" ref={row}>
      {choices.map(([key, text, unavailable, shortText],i) => {
        const name = nameOf(text)
        return <button type="button" key={key} data-folded={visible[i] === false || undefined}
          title={name} aria-label={name} aria-pressed={key === value}
          disabled={disabled || unavailable} onClick={() => onChange(key)}>
          <span>{shortText ?? text}{shortText && <span className="lgrv-option-detail">{text.slice(shortText.length)}</span>}</span>
        </button>
      })}
      <Menu className={'lgrv-more' + (hiddenChoices.length ? '' : ' lgrv-more-hidden')} open={open} items={hiddenChoices}
        portal compact autoFocus align="end" onClose={() => setMenuOpen(false)}
        onSelect={id => { setMenuOpen(false); onChange(choices[Number(id)][0]) }}
        anchor={<button type="button" ref={more} title={moreLabel} aria-label={moreLabel} aria-haspopup="menu"
          aria-expanded={open} disabled={disabled} onClick={() => setMenuOpen(!open)}>···</button>}/>
    </div></div>
  </div>
}

function BookChoice({books,book,onBook,disabled}) {
  const [open,setOpen]=useState(false)
  const title=book?.name || book?.path || 'Book'
  return <div className="lgrv-setting lgrv-source" role="group" aria-label="Book">
    <span className="lgrv-setting-label">Book</span><div className="lgrv-options">
      <Menu open={open && !disabled} compact portal autoFocus align="start" onClose={()=>setOpen(false)}
        items={books.map(b=>({id:b.path,label:b.name || b.path,disabled:!!b.error}))}
        onSelect={path=>{setOpen(false);onBook(path)}}
        anchor={<button type="button" className="lgrv-book-button" title={title} aria-label={title} aria-pressed="true"
          aria-haspopup={books.length>1?'menu':undefined} aria-expanded={books.length>1?open:undefined}
          disabled={disabled} onClick={()=>setOpen(books.length>1 && !open)}>
          <span>{title}</span>{books.length>1 && <ChevronDown size={11}/>}</button>}/>
    </div>
  </div>
}

function VersionChoice({data,onVersion,disabled}) {
  const [open,setOpen]=useState(false)
  // The service orders all states by revision number, including unadopted candidates.
  const [latest,...older]=data.versions
  const historySelected=data.selected.id!==latest.id
  const remembered=useRef(null)
  const historical=historySelected?data.selected:older.find(v=>v.id===remembered.current) ?? older[0]
  useLayoutEffect(()=>{if(historySelected) remembered.current=data.selected.id},[historySelected,data.selected.id])
  const describe=v=>v.id===data.document.activeVersion?'Current manuscript':versionStates[v.state] ?? v.state
  return <div className="lgrv-setting lgrv-source" role="group" aria-label="Version">
    <span className="lgrv-setting-label">Version</span><div className="lgrv-options lgrv-versions">
      <button type="button" disabled={disabled} aria-pressed={!historySelected} title={describe(latest)}
        onClick={()=>onVersion(latest.id)}>Latest</button>
      <span className="lgrv-history" data-selected={historySelected || undefined}>
        <button type="button" disabled={disabled||!historical} aria-pressed={historySelected} title={historical?describe(historical):'No historical versions'}
          onClick={()=>onVersion(historical.id)}>History</button>
        {older.length>1 && <Menu open={open && !disabled} portal compact autoFocus align="end" onClose={()=>setOpen(false)}
          items={older.map(v=>({id:String(v.id),label:[describe(v),v.created_at?.replace("T"," ").slice(0,19),v.reason].filter(Boolean).join(" · ")}))}
          onSelect={id=>{setOpen(false);onVersion(older.find(v=>String(v.id)===id).id)}}
          anchor={<button type="button" disabled={disabled} aria-label="Choose historical version" aria-haspopup="menu"
            aria-expanded={open} onClick={()=>setOpen(!open)}><ChevronDown size={12}/></button>}/>}
      </span>
    </div>
  </div>
}

export function ReviewSettings({books,book,onBook,data,onVersion,disabled,children}) {
  return <section className="lgrv-settings" aria-label="Reading toolbar">
    {books.length>0 && <div className="lgrv-sources">
      <BookChoice books={books} book={book} onBook={onBook} disabled={disabled}/>
      {data && <VersionChoice key={book.path+'|'+data.document.id} data={data} onVersion={onVersion} disabled={disabled}/>}
      {children}
    </div>}
  </section>
}

export function Typography({type,onChange}) {
  const set=(name,value)=>onChange({...type,[name]:value})
  const root=useRef(null), trigger=useRef(null)
  const [count,setCount]=useState(5),[more,setMore]=useState(false)
  useLayoutEffect(()=>{
    const row=root.current
    const settings=[...row.querySelectorAll('.lgrv-setting')]
    function fit() {
      const room=row.clientWidth
      if (!room) return
      const gap=parseFloat(getComputedStyle(row).columnGap)
      function widths() {
        return settings.map(el=>{
          const css=getComputedStyle(el)
          return [...el.children].reduce((sum,child)=>sum+child.getBoundingClientRect().width,0)
            +parseFloat(css.columnGap)+parseFloat(css.paddingLeft)+parseFloat(css.paddingRight)
            +parseFloat(css.borderLeftWidth)+parseFloat(css.borderRightWidth)
        })
      }
      row.removeAttribute('data-compact')
      let sizes=widths()
      if (sizes.reduce((a,b)=>a+b,0)+gap*(sizes.length-1)>room) {
        row.setAttribute('data-compact','')
        sizes=widths()
      }
      let used=0, visible=0
      for (const size of sizes) {
        const next=used+(visible?gap:0)+size
        const reserve=visible===sizes.length-1?0:gap+trigger.current.getBoundingClientRect().width
        if (next+reserve>room) break
        used=next;visible++
      }
      setCount(visible)
      if(visible===sizes.length)setMore(false)
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(row)
    const fonts=row.ownerDocument.fonts
    fonts.addEventListener('loadingdone',fit)
    return ()=>{observer.disconnect();fonts.removeEventListener('loadingdone',fit)}
  },[count,type.font,type.size,type.line,type.gap,type.width])
  const controls=[
    <RollingCounter key="Font" label="Font" words={fontLabels} shortWords={compactFonts} value={Math.max(0,fontKeys.indexOf(type.font))}
      min={0} max={fontKeys.length-1} onChange={i=>set('font',fontKeys[i])}/>,
    <RollingCounter key="Font size" label="Font size" shortLabel="Size" value={type.size} min={10} max={64} unit="px" onChange={n=>set('size',n)}/>,
    <RollingCounter key="Line height" label="Line height" shortLabel="Line" value={type.line} min={1} max={3.5} precision={2}
      step={.05} unit="×" onChange={n=>set('line',n)}/>,
    <RollingCounter key="Paragraph spacing" label="Paragraph spacing" shortLabel="Spacing" value={type.gap} min={0} max={3} precision={2}
      step={.05} unit="em" onChange={n=>set('gap',n)}/>,
    <RollingCounter key="width" label="Text width" shortLabel="Width" unit="CJK" value={type.width}
      min={16} max={72} onChange={n=>set('width',n)}/>
  ]
  return <section ref={root} className="lgrv-typography" aria-label="Reading settings"
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMore(false)}}
    onKeyDown={e=>{if(e.key==='Escape' && more){setMore(false);root.current.querySelector('.lgrv-more-type')?.focus()}}}>
    {controls.slice(0,count)}
    <button ref={trigger} className="lgrv-more-type" data-inactive={count===5 || undefined} type="button" aria-label="More reading settings" title="More reading settings" aria-expanded={more}
      onClick={()=>setMore(!more)}><SlidersHorizontal size={15}/></button>
    <div className="lgrv-type-pop lgrv-popup" data-inactive={!more || undefined} inert={!more}>{controls.slice(count)}</div>
  </section>
}

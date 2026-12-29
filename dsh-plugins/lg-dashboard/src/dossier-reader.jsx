import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft} from 'lucide-react'
import {ProtocolRail} from '../../lg-storydata/src/protocol-rail.jsx'
import {StorySlide} from './story-slide.jsx'
import {useReducedMotion} from '../../shared/motion.js'

// The first Characters page keeps its keyboard shortcut without a visible button.
export function useDossierEscape(target,onBack){
 useLayoutEffect(()=>{
  if(!onBack)return
  function escape(event){
   const node=target.current
   if(event.key!=='Escape'||event.defaultPrevented||!node||node.closest('[inert],[hidden]'))return
   const owner=node.closest('.lgd-story-module')
   if(!owner||event.target!==document.body&&!owner.contains(event.target))return
   const active=[...owner.querySelectorAll('.lgd-dossier-back')].filter(b=>!b.closest('[inert],[hidden]'))
   if(active.length&&active.at(-1)!==node)return
   if(event.target.closest('input:not([type=radio]),select,textarea,[contenteditable=true],[role=dialog]'))return
   event.preventDefault()
   onBack()
  }
  document.addEventListener('keydown',escape)
  return ()=>document.removeEventListener('keydown',escape)
 },[target,onBack])
}

export function DossierBack({label,onBack,children}){
 const button=useRef(null)
 useDossierEscape(button,onBack)
 return <button type="button" className="lgd-dossier-back" ref={button} aria-label={label} title={label+' (Esc)'} aria-keyshortcuts="Escape" onClick={onBack}>
  <ArrowLeft aria-hidden="true" size={16}/>{children??<span>返回</span>}
 </button>
}

export function DossierTabs({label,bands,areas,active,onSelect,resetKey,toolbar,scrollLabel,children}){
 const groupId=useId(),contentId=useId(),last=useRef({})
 const options=areas.filter(item=>item.band===active.band)
 function selectBand(band){
  if(band===active.band)return
  last.current[active.band]=active.id
  const match=areas.find(item=>item.band===band&&item.id===last.current[band])??areas.find(item=>item.band===band)
  if(match)onSelect(match.id)
 }
 return <div className="lg-protocol-browser">
  <nav aria-label={label+'资料栏目'}>
   <ProtocolRail label={label+'分组'} items={bands.filter(b=>areas.some(c=>c.band===b.id))} selected={active.band} controls={groupId} onSelect={selectBand} plain horizontal/>
   <div id={groupId}><ProtocolRail label={label+'分类'} items={options} selected={active.id} controls={contentId} onSelect={onSelect} horizontal/></div>
  </nav>
  <div className="lg-protocol-example" id={contentId} data-toolbar={toolbar?true:undefined}>
   {toolbar}
   <StorySlide immediate route={active.id} order={areas.indexOf(active)}>
    {scrollLabel?<div key={resetKey} className="lgd-source-scroll" role="region" aria-label={scrollLabel} tabIndex={0}>{children}</div>:
     <DossierReader key={resetKey} label={active.label}>{children}</DossierReader>}
   </StorySlide>
  </div>
 </div>
}

// The browser flows text across pages at the actual available width, including long custom fields.
export function DossierReader({label,children}){
 const windowRef=useRef(null),flowRef=useRef(null),target=useRef(0)
 const reduced=useReducedMotion()
 const [index,setIndex]=useState(0),[count,setCount]=useState(1)
 useLayoutEffect(()=>{
  const box=windowRef.current,flow=flowRef.current
  let frame,anchor,width=0
  function measure(){
   // Columns retain fractional widths. Rounding per page drifts on long notes.
   const nextWidth=box.getBoundingClientRect().width
   if(!nextWidth)return
   const pages=Math.max(1,Math.ceil((box.scrollWidth-1)/nextWidth))
   const focused=anchor&&anchor===flow.ownerDocument.activeElement&&flow.contains(anchor)
   const rect=focused&&anchor.getClientRects()[0]
   anchor=null
   const location=rect?Math.floor((rect.left-box.getBoundingClientRect().left+box.scrollLeft+1)/nextWidth):target.current
   const page=Math.max(0,Math.min(location,pages-1))
   // Reflow and a shortened record may change the destination. Unrelated
   // content mutations must not cancel an in-progress native scroll.
   if(rect||width!==nextWidth||page!==target.current)box.scrollLeft=page*nextWidth
   width=nextWidth;target.current=page
   setIndex(page);setCount(pages)
  }
  function schedule(records){
   // Opening a disclosure can move its summary to a new column after
   // focusin. Follow only that interaction, never unrelated updates.
   const focus=flow.ownerDocument.activeElement
   if(focus?.matches('details > summary')&&Array.isArray(records)&&
     records.some(change=>change.target===focus.parentElement))anchor=focus
   cancelAnimationFrame(frame);frame=requestAnimationFrame(measure)
  }
  const resize=new ResizeObserver(measure),changes=new MutationObserver(schedule)
  resize.observe(box);changes.observe(flow,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['open','hidden','aria-busy']})
  flow.addEventListener('load',schedule,true);measure()
  return ()=>{cancelAnimationFrame(frame);resize.disconnect();changes.disconnect();flow.removeEventListener('load',schedule,true)}
 },[reduced])
 function show(page,instant=reduced){
  const box=windowRef.current
  target.current=page;setIndex(page)
  box.scrollTo({left:page*box.getBoundingClientRect().width,behavior:instant?'instant':'smooth'})
 }
 function reveal(e){
  const box=windowRef.current,rect=e.target.getClientRects()[0]
  const {left,width}=box.getBoundingClientRect()
  if(!rect||!width)return
  const page=Math.floor((rect.left-left+box.scrollLeft+1)/width)
  // Native focus can scroll a hidden column into view before focusin.
  // Keep the pager in sync even if the browser already moved the window.
  if(page>=0&&page<count&&(page!==target.current||Math.abs(box.scrollLeft-page*width)>1))show(page,true)
 }
 return <div className="lgd-dossier-reader">
  <div ref={windowRef} className="lgd-dossier-window" onFocusCapture={reveal}><div ref={flowRef} className="lgd-dossier-flow">{children}</div></div>
  {count>1&&<nav className="lgd-reader-pages" aria-label={label+'翻页'}>
   <button type="button" disabled={!index} onClick={()=>show(index-1)}>上一页</button>
   <small aria-live="polite">{index+1} / {count}</small>
   <button type="button" disabled={index>=count-1} onClick={()=>show(index+1)}>下一页</button>
  </nav>}
 </div>
}

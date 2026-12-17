import React,{useLayoutEffect,useRef,useState} from 'react'

const key='lg-chat.panel-sizes.v1'
const labels={side:'调整信息栏与对话宽度',workflow:'调整协作与情节高度',plot:'调整情节与待办高度',details:'调整当前情节详情高度'}
const minimum=[170,184,108]
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))

function readSizes(){
 const sizes={}
 try{
  const value=JSON.parse(localStorage.getItem(key))
  for(const field of ['side','details'])if(Number.isFinite(value?.[field])&&value[field]>0&&value[field]<20000)sizes[field]=value[field]
  if(Array.isArray(value?.rows)&&value.rows.length===3&&value.rows.every(n=>Number.isFinite(n)&&n>=1&&n<20000))sizes.rows=value.rows
 }catch{}
 return sizes
}

export function usePanelSizes(){
 const [sizes,setSizes]=useState(readSizes)
 function update(next,save=true){
  setSizes(next)
  if(save)try{localStorage.setItem(key,JSON.stringify(next))}catch{}
 }
 const style={
  '--lgc-side-width':sizes.side&&sizes.side+'px',
  '--lgc-detail-height':sizes.details&&sizes.details+'px',
  '--lgc-row-sizes':sizes.rows?.map((n,i)=>'minmax('+minimum[i]+'px,'+n+'fr)').join(' var(--lgc-panel-gap) '),
 }
 const divider=part=><Divider part={part} sizes={sizes} update={update}/>
 return {style,divider,sized:!!sizes.rows,reset:()=>update({}),custom:!!(sizes.rows||sizes.side||sizes.details)}
}

// Measure on press. Store the three heights as relative grid weights so that
// a window resize retains the proportions without clipping the last panel.
function measure(el,part){
 const parent=el.parentElement
 if(part==='side'){
  const a=el.previousElementSibling,b=el.nextElementSibling
  return {value:a.offsetWidth,min:292,max:a.offsetWidth+b.offsetWidth-340,apply:side=>({side})}
 }
 if(part==='details'){
  const outer=parent.parentElement
  const padding=parseFloat(getComputedStyle(outer).paddingTop)
  return {value:parent.offsetHeight,min:104,max:Math.max(104,Math.floor((outer.clientHeight-2*padding)*.55)),apply:details=>({details})}
 }
 const heights=Array.from(parent.querySelectorAll(':scope > .lgc-card'),card=>card.getBoundingClientRect().height)
 const i=part==='workflow'?0:1,total=heights[i]+heights[i+1]
 return {value:heights[i],min:minimum[i],max:total-minimum[i+1],apply:value=>{
  const rows=[...heights]
  rows[i]=value;rows[i+1]=total-value
  return {rows}
 }}
}

function Divider({part,sizes,update}){
 const ref=useRef(null),drag=useRef(null)
 const vertical=part==='side',axis=vertical?'clientX':'clientY'
 const reset=()=>update({...sizes,[vertical||part==='details'?part:'rows']:undefined})
 useLayoutEffect(()=>{
  const el=ref.current
  const observer=new ResizeObserver(()=>{
   if(!el.getClientRects().length)return
   const {value,min,max}=measure(el,part)
   el.setAttribute('aria-valuemin',String(min))
   el.setAttribute('aria-valuemax',String(Math.round(max)))
   el.setAttribute('aria-valuenow',String(Math.round(value)))
   el.setAttribute('aria-valuetext',Math.round(value)+' 像素')
  })
  observer.observe(el.parentElement)
  if(part!=='details'){
   observer.observe(el.previousElementSibling)
   observer.observe(el.nextElementSibling)
  }
  return ()=>observer.disconnect()
 },[part])
 function press(e){
  if(e.button!==0||drag.current)return
  e.preventDefault()
  const el=e.currentTarget
  el.focus({preventScroll:true})
  el.setPointerCapture(e.pointerId)
  drag.current={...measure(el,part),start:e[axis],original:sizes,pointer:e.pointerId}
  el.dataset.dragging=''
 }
 function move(e,commit){
  const d=drag.current
  if(!d||d.pointer!==e.pointerId)return
  const delta=e[axis]-d.start
  const next=delta?{...d.original,...d.apply(clamp(d.value+delta,d.min,d.max))}:d.original
  update(next,commit)
  if(commit){drag.current=null;delete e.currentTarget.dataset.dragging}
 }
 function cancel(){
  if(!drag.current)return
  update(drag.current.original,false);drag.current=null;delete ref.current.dataset.dragging
 }
 function keydown(e){
  const decrease=vertical?'ArrowLeft':'ArrowUp',increase=vertical?'ArrowRight':'ArrowDown'
  if(![decrease,increase,'Home','End','Enter','Escape'].includes(e.key))return
  if(e.key==='Escape'&&!drag.current)return
  e.preventDefault();e.stopPropagation()
  if(e.key==='Escape')return cancel()
  if(drag.current)return
  if(e.key==='Enter')return reset()
  const m=measure(e.currentTarget,part)
  const value=e.key==='Home'?m.min:e.key==='End'?m.max:m.value+(e.key===decrease?-1:1)*(e.shiftKey?24:8)
  update({...sizes,...m.apply(clamp(value,m.min,m.max))})
 }
 return <div ref={ref} role="separator" tabIndex={0} className="lgc-divider" data-part={part}
  title={labels[part]+' · 双击还原'} aria-label={labels[part]} aria-orientation={vertical?'vertical':'horizontal'}
  onPointerDown={press} onPointerMove={e=>move(e,false)} onPointerUp={e=>move(e,true)}
  onPointerCancel={cancel} onLostPointerCapture={cancel} onDoubleClick={reset} onKeyDown={keydown}/>
}

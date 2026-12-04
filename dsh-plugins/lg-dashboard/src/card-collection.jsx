import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {motion} from 'framer-motion'
import {peopleLayout} from './story-sections-data.js'
import {createPeopleReflow} from './people-reflow.js'
import css from './people-collection.css'

const views=['list','card','pack']

// Reuse the same keyed cards for all three layouts; Motion continues interrupted moves.
export function CardCollection({records,columns,reflow,awaitingResize,partialPage,view='card',onView,controls,initialSelected='',noun,titleOf,renderFace,guide,onOpen}){
 const prefix=useId(),tabs=useRef(null)
 const [reduced,setReduced]=useState(true),[selected,setSelected]=useState(initialSelected)
 const pack=view==='pack'
 const at=Math.max(0,records.findIndex(r=>r.id===selected)),selectedRecord=records[at]
 useEffect(()=>{
  const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
  const update=()=>setReduced(preference.matches||document.hidden||document.body.dataset.dshClaudeMotion==='reduced')
  update();const observer=new MutationObserver(update)
  observer.observe(document.body,{attributes:true,attributeFilter:['data-dsh-claude-motion']})
  document.addEventListener('visibilitychange',update)
  preference.addEventListener('change',update)
  return()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);preference.removeEventListener('change',update)}
 },[])
 const grid=useRef(null),previousPage=useRef(null)
 useLayoutEffect(()=>{
  if(pack||reduced)return
  const el=grid.current,width=el.parentElement.clientWidth
  const controller=createPeopleReflow(el)
  controller.resize(width,peopleLayout(width,view).columns)
  reflow.current=controller
  return ()=>{reflow.current=null;controller.destroy()}
 },[reflow,view,pack,reduced])
 useLayoutEffect(()=>{
  const el=grid.current
  el.style.minHeight=''
  const last=previousPage.current
  if(last?.view===view&&(awaitingResize||(partialPage&&last.columns===columns))){el.style.minHeight=last.height+'px';return}
  const size={view,columns,height:el.offsetHeight}
  previousPage.current=size
  const observer=new ResizeObserver(([entry])=>{size.height=entry.borderBoxSize[0].blockSize})
  observer.observe(el)
  return ()=>observer.disconnect()
 },[records,view,columns,partialPage,awaitingResize])
 function keyboard(event,index){
  const next={ArrowRight:(index+1)%3,ArrowLeft:(index+2)%3,Home:0,End:2}[event.key]
  if(next===undefined)return
  event.preventDefault();onView(views[next]);tabs.current.children[next].focus()
 }
 return <div className="lgd-people-collection" data-view={view} data-collection={noun} style={{'--people-columns':columns}}>
  <style>{css}</style>
  <div className="lgd-people-toolbar">
   <div ref={tabs} role="tablist" aria-label={noun+'展示方式'} className="lgd-segment">{views.map((id,i)=><button key={id} type="button" role="tab" id={`${prefix}-${id}`} aria-controls={`${prefix}-panel`} aria-selected={view===id} tabIndex={view===id?0:-1} onClick={()=>onView(id)} onKeyDown={e=>keyboard(e,i)}>
    {id[0].toUpperCase()+id.slice(1)} View
   </button>)}</div>
   {controls}
  </div>
  <div id={`${prefix}-panel`} role="tabpanel" aria-labelledby={`${prefix}-${view}`} className="lgd-people-layout">
   {pack&&guide(selectedRecord,'left')}
   <div className="lgd-people-main">
    <div className="lgd-people-grid" ref={grid}>
     {records.map((r,i)=>{
      const depth=(i-at+records.length)%records.length,front=!pack||depth===0
      return <motion.button key={r.id} type="button" layout={!reduced} layoutDependency={view} initial={false} className="lgd-person-row" data-person-id={noun==='人物'?r.id:undefined} data-record-id={r.id} aria-label={`${titleOf(r)} · 打开${noun}资料`} aria-hidden={!front||undefined} tabIndex={front?0:-1} disabled={!front} onClick={()=>onOpen(r)}
       style={{zIndex:pack?records.length-depth:1,pointerEvents:front?'auto':'none'}}
       animate={{x:pack&&depth===1?-8:pack&&depth===2?8:0,y:pack?Math.min(depth,2)*7:0,rotate:pack&&depth===1?-5:pack&&depth===2?5:0,opacity:!pack||depth<3?1:0}}
       transition={reduced?{duration:0}:{duration:.45,ease:[.22,.8,.25,1]}}>
       {renderFace(r,view)}
      </motion.button>
     })}
    </div>
    {pack&&selectedRecord&&<nav className="lgd-pack-picker" aria-label={'切换卡叠'+noun}><button type="button" aria-label={'上一个'+noun} disabled={records.length<2} onClick={()=>setSelected(records[(at+records.length-1)%records.length].id)}>‹</button><span><strong>{titleOf(selectedRecord)}</strong><small>本页 {at+1} / {records.length}</small></span><button type="button" aria-label={'下一个'+noun} disabled={records.length<2} onClick={()=>setSelected(records[(at+1)%records.length].id)}>›</button></nav>}
   </div>
   {pack&&guide(selectedRecord,'right')}
  </div>
 </div>
}

export function CardHeading({image,title,subtitle}) {
 return <span className="lgd-person-head">{image}<span className="lgd-person-name">
  <strong title={title}>{title}</strong>{subtitle&&<small title={subtitle}>{subtitle}</small>}
 </span></span>
}

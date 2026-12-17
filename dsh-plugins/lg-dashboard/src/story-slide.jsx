import React,{createContext,useContext,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react'
import {CollectionToolbar} from './card-collection.jsx'

import {useReducedMotion} from '../../shared/motion.js'
import {moveHeight,stopHeight} from './panel-height.js'

const Ready=createContext(null)
export function useStoryReady(ready){
 const reveal=useContext(Ready)
 useLayoutEffect(()=>{if(ready)reveal?.()},[ready,reveal])
}

export function EntryLoading(){
 return <div role="status" aria-label="正在读取故事资料" className="lgd-entry-loading">
  <i/><i/><i/><i/><i/><i/>
 </div>
}

// Preserve the mounted panes until their edge leaves the viewport. A new
// destination can reuse either pane, or enter beside the visible pair.
export function StorySlide({route,order,toolbar,children,immediate=false}){
 const parentReady=useContext(Ready),parentToolbar=useContext(CollectionToolbar)
 const tools=toolbar===undefined?parentToolbar:toolbar
 const viewport=useRef(null),shown=useRef([]),motion=useRef(null)
 const reduced=useReducedMotion()
 const [,redraw]=useReducer(n=>n+1,0)
 const token=useMemo(()=>({}),[route])
 const [loaded,setLoaded]=useState(null)
 const previous=shown.current,prior=previous.at(-1)
 const existing=previous.some(p=>p.route===route)
 const waiting=previous.length>0&&!existing&&!immediate&&loaded!==token
 const active={route,order,children}
 const panes=reduced&&!waiting?[active]:[...previous.filter(p=>p.route!==route),active]
 const sliding=!waiting&&panes.length>1
 useLayoutEffect(()=>{
  const box=viewport.current
  return ()=>{motion.current?.stop();motion.current=null;stopHeight(box)}
 },[])
 useLayoutEffect(()=>{
  if(reduced){
   motion.current?.stop()
   motion.current=null
   stopHeight(viewport.current)
  }
  if(waiting)return
  shown.current=panes
  if(!sliding||prior.route===route)return
  const box=viewport.current,nodes=Array.from(box.children),target=nodes.at(-1)
  const rect=box.getBoundingClientRect(),width=rect.width||1
  const from=motion.current?rect.height:nodes.at(-2).offsetHeight
  const direction=order>prior.order?1:-1
  const positions=nodes.map(node=>(node.getBoundingClientRect().left-rect.left)/width)
  const offset=positions.pop()
  const visible=positions.filter(x=>Math.abs(x)<1)
  const edge=visible.length?(direction>0?Math.max(...visible):Math.min(...visible)):0
  const distance=existing&&Math.abs(offset)<=1?offset:edge+direction
  positions.push(distance)
  const interrupted=Boolean(motion.current)
  motion.current?.stop()
  const placeholder=target.querySelector('.lgd-entry-loading')
  if(placeholder)placeholder.style.height=Math.max(110,from-target.offsetHeight+placeholder.offsetHeight)+'px'
  const duration=Math.min(370,Math.max(110,Math.round(310*Math.sqrt(Math.abs(distance)))))
  const timing={duration,easing:interrupted?'cubic-bezier(.2,.6,.27,1)':'cubic-bezier(.28,.05,.24,1)',fill:'both'}
  const at=x=>({transform:'translate3d('+x*100+'%,0,0)'})
  let height=target.offsetHeight
  const moves=nodes.map((node,i)=>node.animate([at(positions[i]),at(positions[i]-distance)],timing))
  moveHeight(box,from,height,duration)
  const resize=new ResizeObserver(([entry])=>{
   const next=entry.borderBoxSize[0].blockSize
   if(Math.abs(height-next)>=1)moveHeight(box,height,next,180)
   height=next
  })
  resize.observe(target)
  const transition={stop(){
   resize.disconnect()
   for(const move of moves){move.onfinish=null;move.cancel()}
  }}
  motion.current=transition
  moves.at(-1).onfinish=()=>{
   if(motion.current!==transition)return
   resize.disconnect()
   shown.current=shown.current.slice(-1)
   redraw()
  }
 })
 useLayoutEffect(()=>{
  // Cancel filled transforms only after React has removed the other panes.
  if(!sliding&&!waiting){motion.current?.stop();motion.current=null}
 },[sliding,waiting])
 useLayoutEffect(()=>{
  if(sliding||waiting||!immediate||reduced)return
  const box=viewport.current,pane=box.lastElementChild
  const placeholder=pane.querySelector('.lgd-entry-loading')
  if(!placeholder)return
  const height=pane.offsetHeight
  const observer=new MutationObserver(()=>{
   if(pane.contains(placeholder))return
   observer.disconnect()
   moveHeight(box,height,pane.offsetHeight,200)
  })
  observer.observe(pane,{childList:true,subtree:true})
  return ()=>observer.disconnect()
 },[immediate,route,sliding,waiting,reduced])
 return <div ref={viewport} className="lgd-story-stage" data-phase={waiting?'waiting':sliding?'sliding':undefined} aria-busy={waiting}>
  {panes.map(pane=>{
   const current=pane===active,anchor=waiting?pane===prior:current
   return <div key={pane.route} className="lgd-story-pane" data-incoming={current||undefined} data-anchor={anchor||undefined}
    aria-hidden={!anchor||undefined} inert={anchor?undefined:''}>
    <CollectionToolbar.Provider value={anchor?tools:null}>
     <Ready.Provider value={current?(waiting?()=>setLoaded(token):parentReady):null}>{pane.children}</Ready.Provider>
    </CollectionToolbar.Provider>
   </div>
  })}
 </div>
}

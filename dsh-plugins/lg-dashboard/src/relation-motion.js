import {useCallback,useLayoutEffect,useRef} from 'react'
import {reducedMotion,useReducedMotion} from '../../shared/motion.js'
import {spokeInset} from './relation-layout.js'

const portraits=plot=>Array.from(plot.querySelectorAll('[data-portrait-id]'))
const fading=':scope>svg,.lgd-node-label,.lgd-relation-hub strong'
const duration=380
const ease='cubic-bezier(.28,.06,.22,1)'

// Follow a shallow arc so that two people swapping seats pass on opposite sides.
function travel(from,to){
 const x=from.left-to.left+(from.width-to.width)/2,y=from.top-to.top+(from.height-to.height)/2
 const bend=Math.min(.23,23/Math.max(1,Math.hypot(x,y)))
 return Array.from({length:17},(_,i)=>{
  const t=i/16,k=4*t*(1-t)*bend
  const dx=x*(1-t)-y*k,dy=y*(1-t)+x*k
  return {x:to.left+to.width/2+dx,y:to.top+to.height/2+dy,
   transform:'translate('+dx+'px,'+dy+'px) scale('+(1+(from.width/to.width-1)*(1-t))+')'}
 })
}

// Each link follows the same sampled positions as its portraits. Transform
// in screen pixels, then account for the non-square SVG viewBox.
function followLinks(plot,frame,tracks,animate){
 const unitX=frame.width/100,unitY=frame.height/100
 const pins=new Map(portraits(plot).map(el=>{
  const node=el.parentElement.style
  return [el.dataset.portraitId,{x:parseFloat(node.getPropertyValue('--node-x'))*unitX,y:parseFloat(node.top)*unitY}]
 }))
 for(const link of plot.querySelectorAll(':scope>svg>g')){
  const {from,to,kind}=link.dataset
  const a=pins.get(from),b=pins.get(to),start=tracks.get(from),end=tracks.get(to)
  if(!a||!b||!start||!end)continue
  // The diagonal starts a fixed number of pixels inside the hub. Scaling
  // that inset with a long edge would pull the line out of the portrait.
  const inset=kind==='direct'?Math.sign(b.y-a.y)*spokeInset:0
  const ay=a.y+inset,dx=b.x-a.x,dy=b.y-ay,length=dx*dx+dy*dy
  if(!length)continue
  const frames=start.map((p,i)=>{
   const vx=end[i].x-p.x,vy=end[i].y-p.y-inset
   const k=(dx*vx+dy*vy)/length,r=(dx*vy-dy*vx)/length
   const tx=p.x-frame.left-k*a.x+r*ay,ty=p.y+inset-frame.top-r*a.x-k*ay
   return {transform:'matrix('+[k,r*unitX/unitY,-r*unitY/unitX,k,tx/unitX,ty/unitY].join(',')+')'}
  })
  animate(link,frames,duration)
 }
}

// Measure only on a committed change of person. A second click samples the
// actual in-flight positions before the old animations are cancelled.
export function useRelationMotion(id){
 const root=useRef(null),before=useRef(null),reduced=useReducedMotion()
 const capture=useCallback((next,keyboard,back=false)=>{
  const card=root.current,plot=card?.querySelector('.lgd-relation-plot')
  if(!plot||card.dataset.personId===next)return
  const frame=plot.getBoundingClientRect()
  const previous={next,returningFrom:back?card.dataset.personId:null}
  if(keyboard)previous.focus=back?'.lgd-dossier-back':plot.contains(document.activeElement)&&'.lgd-relation-portrait'
  if(frame.width&&frame.height&&!reducedMotion()){
   previous.titleX=card.querySelector('.lgd-dossier-title').getBoundingClientRect().left
   previous.frame=frame
   previous.positions=new Map(portraits(plot).map(el=>[el.dataset.portraitId,el.getBoundingClientRect()]))
   const layer=plot.cloneNode(true)
   if(plot.hasAttribute('data-moving')){
    // Clones have no running animations. Freeze a partial exit at the visible
    // opacity and transform instead of flashing its final positions.
    delete layer.dataset.moving
    const selector=fading+',[data-portrait-id]'
    const copies=layer.querySelectorAll(selector)
    plot.querySelectorAll(selector).forEach((node,i)=>{
     const {opacity,transform}=getComputedStyle(node)
     Object.assign(copies[i].style,{opacity,transform})
    })
   }
   previous.layer=layer
  }
  before.current=previous
 },[])
 useLayoutEffect(()=>{
  const previous=before.current
  before.current=null
  const card=root.current,plot=card.querySelector('.lgd-relation-plot')
  if(!plot||previous?.next!==id)return
  if(previous.focus)(card.querySelector(previous.focus)??plot.querySelector('.lgd-relation-portrait'))?.focus({preventScroll:true})
  const {positions,frame,layer}=previous
  if(reduced||!positions)return
  const map=plot.parentElement,box=map.getBoundingClientRect(),current=plot.getBoundingClientRect()
  if(!current.width||!current.height)return
  const targets=portraits(plot).map(el=>[el,el.getBoundingClientRect()])
  const active=new Set(targets.map(([el])=>el.dataset.portraitId))
  const moves=[]
  function animate(node,frames,ms,delay=0){
   if(node)moves.push(node.animate(frames,{duration:ms,delay,easing:ease,fill:'backwards'}))
  }
  // Retire only the previous links, labels and departing contacts. Shared
  // portraits are drawn once, by the new graph, throughout the move.
  for(const el of portraits(layer))if(active.has(el.dataset.portraitId))el.style.visibility='hidden'
  layer.inert=true
  layer.setAttribute('aria-hidden','true')
  Object.assign(layer.style,{position:'absolute',margin:'0',pointerEvents:'none',opacity:'0',
   left:frame.left-box.left-map.clientLeft+'px',top:frame.top-box.top-map.clientTop+'px',
   width:frame.width+'px',height:frame.height+'px'})
  map.append(layer)
  plot.dataset.moving=''
  animate(layer,[{opacity:1},{opacity:0}],150)
  moves[0].onfinish=()=>layer.remove()
  // On another page the returning person may be out of view. Use the
  // departing hub's restored slot for the other half of the exchange.
  if(previous.returningFrom&&!positions.has(id)){
   const slot=targets.find(([el])=>el.dataset.portraitId===previous.returningFrom)
   if(slot){
    positions.set(id,slot[1])
    animate(plot.querySelector('.lgd-relation-portrait'),[{opacity:0},{opacity:1}],150)
   }
  }
  const tracks=new Map()
  for(const [el,to] of targets){
   const id=el.dataset.portraitId,from=positions.get(id)
   const path=travel(from??to,to)
   tracks.set(id,path)
   if(from?.width&&to.width)animate(el,path.map(({transform})=>({transform})),duration)
   else animate(el,[{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'scale(1)'}],220,90)
  }
  for(const [id,pos] of positions)if(!active.has(id))tracks.set(id,travel(pos,pos))
  followLinks(layer,frame,tracks,animate)
  followLinks(plot,current,tracks,animate)
  for(const node of plot.querySelectorAll(fading))
   animate(node,[{opacity:0},{opacity:1}],200,node.tagName==='svg'?66:135)
  // The title fills the row again when the back button disappears. Fade it
  // in there: moving that full-width box right would scroll the book canvas.
  const title=card.querySelector('.lgd-dossier-title')
  const dx=Math.min(0,previous.titleX-title.getBoundingClientRect().left)
  animate(title,[{opacity:.4,transform:'translateX('+dx+'px)'},{opacity:1,transform:'none'}],260)
  animate(card.querySelector('.lgd-dossier-head>.lgd-dossier-back'),[{opacity:0},{opacity:1}],160,dx<-10?120:0)
  for(const node of card.querySelectorAll('.lgd-dossier-body>.lg-protocol-browser,.lgd-relation-reading'))
   animate(node,[{opacity:.45,transform:'translateY(4px)'},{opacity:1,transform:'none'}],240)
  const finish=()=>{layer.remove();delete plot.dataset.moving}
  Promise.allSettled(moves.map(a=>a.finished)).then(finish)
  return ()=>{for(const move of moves)move.cancel();finish()}
 },[id,reduced])
 return {root,capture}
}

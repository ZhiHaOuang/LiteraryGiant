import { useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotion as useReducedDeckMotion } from '../../shared/motion.js'
export { useReducedDeckMotion }

// Animate the group's occupied height so neighboring stacks follow it in normal flow.
function deal(body, group, closing, interrupted) {
  const stack=body.querySelector('[data-group="'+group+'"]')
  const face=stack?.querySelector('.lgrv-stack-face')
  const openHeight=stack?.offsetHeight
  if (!face || !openHeight) return []
  const cards=[...stack.querySelectorAll(':scope > .lgrv-card')]
  const style=getComputedStyle(stack), gap=parseFloat(style.rowGap)
  const faceHeight=parseFloat(style.getPropertyValue("--preview-height"))
  const foldedHeight=faceHeight+2+Math.min(2,Math.max(0,cards.length-1))*gap
  if (Math.abs(foldedHeight-openHeight)<1) return []
  const front=cards[0], viewport=body.getBoundingClientRect(), visible=[]
  for(const card of cards){
    const bounds=card.getBoundingClientRect()
    if(card!==front && bounds.top>=viewport.bottom)break
    if(card===front || bounds.bottom>=viewport.top)visible.push({card,bounds})
  }
  const frontBox=visible[0]?.bounds
  const step=Math.min(42,160/Math.max(1,visible.length-1))
  const duration=closing?170:215
  const easing=closing?'cubic-bezier(.4,0,.7,.4)':'cubic-bezier(.2,.7,.25,1)'
  const heightStart=(closing?openHeight:foldedHeight)+'px',heightEnd=(closing?foldedHeight:openHeight)+'px'
  const animations=[stack.animate([{height:interrupted.get(stack)?.height ?? heightStart},{height:heightEnd}],
    {duration:duration+step*Math.max(0,visible.length-1),easing,fill:'both'})]
  if(front) {
    const closed=(faceHeight+2)+'px', open=frontBox.height+'px'
    animations.push(front.animate([{height:interrupted.get(front)?.height ?? (closing?open:closed)},{height:closing?closed:open}],
      {duration:duration+step*Math.max(0,visible.length-1),easing,fill:'both'}))
  }
  visible.forEach(({card,bounds},i)=>{
    // The front stays anchored while the following cards unfold from its lower edge.
    const node=card===cards[0]?card.querySelector('.lgrv-message-detail'):card
    const dy=card===cards[0]?0:Math.min(0,frontBox.bottom-bounds.top)
    const folded={opacity:0,transform:'translateY('+dy+'px)'}, flat={opacity:1,transform:'none'}
    animations.push(node.animate([interrupted.get(node) ?? (closing?flat:folded),closing?folded:flat],
      {duration,delay:(closing?visible.length-1-i:i)*step,easing,fill:'both'}))
  })
  return animations
}

export function useReviewDeck(body, initial, shown) {
  const [requested,select]=useState(initial),[group,setGroup]=useState(initial)
  const [settledGroup,setSettledGroup]=useState(initial)
  const latest=useRef(requested), interrupted=useRef(new Map())
  latest.current=requested
  const closing=group!==requested
  const reduced=useReducedDeckMotion()
  useLayoutEffect(()=>{
    const el=body.current
    if (!el) return
    const animations=shown && group && !reduced?deal(el,group,closing,interrupted.current):[]
    interrupted.current.clear()
    let current=true
    const finish=()=>{
      if (!current) return
      for(const event of ['pointerdown','focusin','input']) el.removeEventListener(event,startEditing,true)
      if (closing) setGroup(latest.current)
      else {
        animations.forEach(a=>a.cancel())
        el.dataset.phase='idle';setSettledGroup(group)
      }
    }
    function startEditing(event) {
      if (!closing && event.target.closest('.lgrv-message-detail')) animations.forEach(a=>a.finish())
    }
    if (animations.length) {
      el.dataset.phase=closing?'collecting':'dealing'
      setSettledGroup(undefined)
      for(const event of ['pointerdown','focusin','input']) el.addEventListener(event,startEditing,true)
      Promise.all(animations.map(a=>a.finished)).then(finish,()=>{})
    } else finish()
    return ()=>{
      current=false
      for(const event of ['pointerdown','focusin','input']) el.removeEventListener(event,startEditing,true)
      // Read the whole interrupted pose before canceling any height effect.
      // Interleaving the two forces a fresh layout for each card.
      for (const animation of animations) {
        const node=animation.effect.target
        if (node.isConnected && animation.playState!=='idle') {
          const style=getComputedStyle(node)
          interrupted.current.set(node,(node.hasAttribute("data-group") || node.hasAttribute("data-front"))?{height:style.height}:{transform:style.transform,opacity:style.opacity})
        }
      }
      animations.forEach(animation=>animation.cancel())
    }
  },[body,group,closing,reduced,shown])
  return {group,requested,select,settled:settledGroup===group && !closing}
}


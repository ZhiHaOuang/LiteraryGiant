// Height changes affect the panels below. On interruption measure the actual
// visible height before canceling, and let normal flow take over at rest.
const running=new WeakMap()
export function stopHeight(element){
 running.get(element)?.animation.cancel()
 running.delete(element)
}
export function moveHeight(element,from,to,duration=250){
 const pending=running.get(element)
 if(pending?.to===to)return
 const start=pending?element.getBoundingClientRect().height:from
 stopHeight(element)
 if(!duration||Math.abs(start-to)<1)return
 const animation=element.animate([start,to].map(h=>({height:h+'px',overflow:'clip'})),{
  duration,easing:'cubic-bezier(.24,.56,.25,1)',
 })
 running.set(element,{animation,to})
 animation.onfinish=()=>{if(running.get(element)?.animation===animation)running.delete(element)}
}

// Observe natural content, animate its parent. Measuring the animated node in
// the observer would restart it on each frame. Width follows a live drag.
export function followHeight(content){
 const box=content.parentElement
 let last,settling
 const observer=new ResizeObserver(([{contentRect:next}])=>{
  if(last&&last.width!==next.width){
   stopHeight(box)
   // The grid applies its new columns in the same observer delivery.
   // The resulting height may arrive in a second layout pass.
   cancelAnimationFrame(settling)
   settling=requestAnimationFrame(()=>{settling=requestAnimationFrame(()=>{settling=0})})
  }else if(last&&!settling&&last.height!==next.height&&!box.closest('.lgd-story-stage[data-phase]')){
   moveHeight(box,last.height,next.height)
  }
  last=next
 })
 observer.observe(content)
 return ()=>{observer.disconnect();cancelAnimationFrame(settling);stopHeight(box)}
}

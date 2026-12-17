import {useSyncExternalStore} from 'react'

// One subscription per mounted plugin, shared by its panels and controls.
const listeners=new Set()
const query='(prefers-reduced-motion: reduce)'
let media,observer

export function reducedMotion(){
 return document.hidden||document.body.dataset.dshClaudeMotion==='reduced'||(media??window.matchMedia(query)).matches
}
function notify(){
 for(const listener of listeners)listener()
}
export function watchMotion(listener){
 listeners.add(listener)
 if(listeners.size===1){
  media=window.matchMedia(query)
  media.addEventListener('change',notify)
  document.addEventListener('visibilitychange',notify)
  observer=new MutationObserver(notify)
  observer.observe(document.body,{attributes:true,attributeFilter:['data-dsh-claude-motion']})
 }
 return ()=>{
  if(!listeners.delete(listener)||listeners.size)return
  media.removeEventListener('change',notify)
  document.removeEventListener('visibilitychange',notify)
  observer.disconnect()
  media=observer=undefined
 }
}
export function useReducedMotion(){
 return useSyncExternalStore(watchMotion,reducedMotion,()=>true)
}

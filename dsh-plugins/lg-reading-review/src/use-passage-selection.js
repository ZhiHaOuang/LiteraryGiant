import { useEffect, useLayoutEffect, useRef } from 'react'
import { selectedPassage } from './review-text.js'

// Let a pointer drag finish before opening Notes. Keyboard and touch-handle selections
// can also change without a pointer starting on the article.
export function usePassageSelection(prose, source, onPassage) {
  const notify=useRef(onPassage),last=useRef(null)
  useLayoutEffect(()=>{notify.current=onPassage})
  useEffect(()=>{
    const el=prose.current,doc=el.ownerDocument,win=doc.defaultView
    let pointer=null,timer=0
    last.current=null
    function finish() {
      if(pointer!==null)return
      const range=selectedPassage(el,source)
      if(!range){last.current=null;return}
      const key=range.start+'-'+range.end
      if(key!==last.current){last.current=key;notify.current(range)}
    }
    function schedule(){
      win.clearTimeout(timer)
      if(doc.getSelection()?.isCollapsed){last.current=null;return}
      if(pointer===null)timer=win.setTimeout(finish,65)
    }
    function down(e){if(e.isPrimary && e.button===0){pointer=e.pointerId;last.current=null;win.clearTimeout(timer)}}
    function up(e){if(pointer===e.pointerId){pointer=null;schedule()}}
    function cancel(){pointer=null;win.clearTimeout(timer)}
    el.addEventListener('pointerdown',down)
    doc.addEventListener('pointerup',up,true)
    doc.addEventListener('pointercancel',cancel,true)
    doc.addEventListener('selectionchange',schedule)
    win.addEventListener('blur',cancel)
    return ()=>{
      cancel()
      el.removeEventListener('pointerdown',down)
      doc.removeEventListener('pointerup',up,true)
      doc.removeEventListener('pointercancel',cancel,true)
      doc.removeEventListener('selectionchange',schedule)
      win.removeEventListener('blur',cancel)
    }
  },[prose,source])
  return ()=>{last.current=null}
}


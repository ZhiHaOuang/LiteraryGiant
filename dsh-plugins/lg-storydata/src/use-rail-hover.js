import {useLayoutEffect,useRef} from 'react'

// A sibling can take over after the pointer rests there. While travelling towards
// the next column, its near edge and the last point on the active row form a triangle.
const restMs=240
function headsIntoColumn(origin,forward,point,edge){
  if(!edge||point.x<=origin.x||point.x>=edge.left||point.x<forward.x-2)return false
  if(point.x<=forward.x&&Math.abs(point.y-forward.y)>5)return false
  const across=(point.x-origin.x)/(edge.left-origin.x)
  return point.y>=origin.y+across*(edge.top-6-origin.y)&&point.y<=origin.y+across*(edge.bottom+6-origin.y)
}

export function useRailHover(selected,controls,onSelect,horizontal=false){
  const path=useRef(null),timer=useRef(null)
  function cancel(){
    clearTimeout(timer.current)
    timer.current=null
  }
  function reset(){
    cancel()
    path.current=null
  }
  // A selection changed by keyboard, a chat action, or unmount supersedes a pending hover.
  useLayoutEffect(()=>{
    if(path.current?.id!==selected)reset()
    return cancel
  },[selected])
  function move(event){
    if(event.pointerType!=='mouse'||event.buttons!==0){reset();return}
    const row=event.target.closest('[data-option]')
    if(!row){cancel();return}
    const id=row.dataset.option
    // The same transit corridor points down when the next panel is under the choices.
    const point=horizontal?{x:event.clientY,y:event.clientX}:{x:event.clientX,y:event.clientY}
    function remember(){
      cancel()
      path.current={id,origin:point,forward:point}
    }
    if(id===selected){remember();return}
    const track=path.current
    if(track?.id===selected){
      const next=event.currentTarget.ownerDocument.getElementById(controls)
      const rect=next?.getBoundingClientRect()
      const edge=horizontal&&rect?{left:rect.top,top:rect.left,bottom:rect.right}:rect
      if(headsIntoColumn(track.origin,track.forward,point,edge)){
        const advances=point.x>track.forward.x
        if(advances)track.forward=point
        if(advances||track.row!==row||timer.current===null){
          cancel()
          track.row=row
          timer.current=setTimeout(()=>{
            timer.current=null
            const doc=row.ownerDocument
            if(!doc.hidden&&row.contains(doc.elementFromPoint(horizontal?point.y:point.x,horizontal?point.x:point.y))){remember();onSelect(id)}
          },restMs)
        }
        return
      }
    }
    remember()
    onSelect(id)
  }
  return {onPointerMove:move,onPointerUp:move,onPointerLeave:reset,onPointerCancel:reset,
    onPointerDown:reset,onKeyDownCapture:reset,onFocusCapture:reset,onScroll:reset,onWheel:reset}
}


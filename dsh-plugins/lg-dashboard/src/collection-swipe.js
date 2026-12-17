// Only the track moves during a gesture. The outgoing page stays visible while the next read finishes.
export function attachCollectionSwipe(viewport, track, options) {
  let drag, wheel, frame, idle, animation, offset = 0, width = 1, suppressClick = false, pending = false
  const ghosts = new Map()
  const translate = x => 'translate3d(' + x + 'px,0,0)'
  const axis = (x,y) => Math.abs(x) > 1.4*Math.abs(y) ? 'x' : Math.abs(y) > 1.2*Math.abs(x) ? 'y' : ''
  const threshold = () => Math.max(36,Math.min(68,width*.1))
  const paint = () => { frame = 0; track.style.transform = offset ? translate(offset) : '' }
  function freeze() {
    clearTimeout(idle)
    cancelAnimationFrame(frame)
    if (animation) {
      const transform = getComputedStyle(track).transform
      offset = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41
      animation.onfinish = null
      animation.cancel()
      animation = null
    }
    paint()
    width = Math.max(1,viewport.clientWidth)
    return offset
  }
  function reset() {
    pending = false
    clearTimeout(idle)
    cancelAnimationFrame(frame)
    if (animation) { animation.onfinish = null; animation.cancel(); animation = null }
    offset = 0; paint()
    for (const node of ghosts.keys()) node.remove()
    ghosts.clear()
    track.style.willChange = ''
  }
  function settle(duration) {
    if (options().reduced || Math.abs(offset)<.5) { reset(); return }
    const start = offset
    offset = 0; paint()
    animation = track.animate([{transform:translate(start)},{transform:translate(0)}],{
      duration,easing:'cubic-bezier(.2,.72,.22,1)'
    })
    animation.onfinish = reset
  }
  function follow(delta, origin) {
    if (options().reduced) return
    const {page,pages} = options()
    const edge = delta>0 ? page===0 : page+1>=pages
    const reach = width*(edge ? .07 : .42)
    offset = origin + Math.sign(delta)*reach*(1-Math.exp(-Math.abs(delta)*(edge ? .45 : 1)/reach))
    track.style.willChange = 'transform'
    if (!frame) frame = requestAnimationFrame(paint)
  }
  function release(delta) {
    // Hold the release position until the page commits. An arbitrary timeout
    // would reverse the drag and then lurch forward on a slow read.
    const accepted = Math.abs(delta)>=threshold() && options().onPageStep?.(delta<0?1:-1)
    pending = accepted && !options().reduced
    if (pending) clearTimeout(idle)
    else { freeze(); settle(190) }
  }
  function down(e) {
    if (pending || !options().onPageStep || !e.isPrimary || e.button!==0) return
    suppressClick = false
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,axis:'',origin:0}
  }
  function move(e) {
    if (drag?.id!==e.pointerId) return
    const x=e.clientX-drag.x,y=e.clientY-drag.y
    if (!drag.axis && Math.max(Math.abs(x),Math.abs(y))>=8) {
      drag.axis=axis(x,y)
      if (drag.axis==='x') { drag.origin=freeze(); viewport.setPointerCapture(e.pointerId) }
    }
    if (drag.axis!=='x') return
    suppressClick = true
    if (e.cancelable) e.preventDefault()
    follow(x,drag.origin)
  }
  function up(e) {
    if (drag?.id!==e.pointerId) return
    const gesture=drag; drag=null
    if (gesture.axis==='x') release(e.clientX-gesture.x)
  }
  function cancel(e) {
    if (drag?.id!==e.pointerId) return
    const moved=drag.axis==='x'; drag=null
    if (moved) { freeze(); settle(190) }
  }
  function click(e) {
    if (suppressClick && e.detail>0) { e.preventDefault(); e.stopPropagation() }
    suppressClick=false
  }
  function scroll(e) {
    if (!options().onPageStep || e.ctrlKey || e.metaKey || drag) return
    const unit=e.deltaMode===1?16:e.deltaMode===2?viewport.clientWidth:1
    if (!wheel || e.timeStamp-wheel.last>180) wheel={x:0,y:0,axis:'',turned:false,origin:0}
    wheel.last=e.timeStamp; wheel.x+=e.deltaX*unit; wheel.y+=e.deltaY*unit
    if (!wheel.axis && Math.max(Math.abs(wheel.x),Math.abs(wheel.y))>=4) {
      wheel.axis=axis(wheel.x,wheel.y)
      if (wheel.axis==='x') wheel.origin=freeze()
    }
    if (wheel.axis!=='x') return
    if (e.cancelable) e.preventDefault()
    if (pending || wheel.turned) return
    follow(-wheel.x,wheel.origin)
    clearTimeout(idle)
    if (Math.abs(wheel.x)>=threshold()) { wheel.turned=true; release(-wheel.x) }
    else idle=setTimeout(()=>{ freeze(); settle(190) },125)
  }
  const controller=new AbortController(),events={signal:controller.signal}
  for (const [name,fn] of Object.entries({pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,
    lostpointercapture:e=>{if(e.target===viewport)cancel(e)},pointerleave:e=>{if(!viewport.hasPointerCapture(e.pointerId))cancel(e)}}))
    viewport.addEventListener(name,fn,events)
  viewport.addEventListener('click',click,{...events,capture:true})
  viewport.addEventListener('wheel',scroll,{...events,passive:false})
  return {
    snapshot() {
      if (options().reduced) return null
      freeze()
      const copy=track.firstElementChild.cloneNode(true)
      copy.classList.replace('lgd-people-grid','lgd-grid-preview')
      copy.inert=true; copy.setAttribute('aria-hidden','true')
      for (const el of copy.querySelectorAll('[id],[data-record-id],[data-person-id]')) {
        el.removeAttribute('id'); el.removeAttribute('data-record-id'); el.removeAttribute('data-person-id')
      }
      return copy
    },
    slide(copy,direction) {
      pending = false
      if (!copy) { reset(); return }
      // Retain an interrupted slide's visible neighbor at the same screen coordinate.
      for (const [el,place] of ghosts) {
        const next=place-direction
        if (next===0 || Math.abs(next)>2) { el.remove(); ghosts.delete(el) }
        else { el.style.left=next*100+'%'; ghosts.set(el,next) }
      }
      copy.style.left=-direction*100+'%'; ghosts.set(copy,-direction); track.append(copy)
      offset+=direction*width
      track.style.willChange='transform'
      settle(290)
    },
    cancelRead() {
      if (pending) { pending = false; freeze(); settle(190) }
    },
    reset,
    destroy() { controller.abort(); reset() }
  }
}

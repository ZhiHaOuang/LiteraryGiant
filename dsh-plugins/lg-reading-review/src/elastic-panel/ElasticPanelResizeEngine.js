const DEFAULT_SPLIT = { min: .276, initial: .3865, max: .5 }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const svgNS = 'http://www.w3.org/2000/svg'
const noise = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><path fill="#888" filter="url(#n)" d="M0 0h160v160H0z"/></svg>'
const css = `
.lg-elastic-scene {position:relative;isolation:isolate;overflow:hidden;box-sizing:border-box;width:100%;max-width:100%;aspect-ratio:1;background:#efefef}
.lg-elastic-scene::before {content:"";position:absolute;inset:0;background-image:url("data:image/svg+xml,${encodeURIComponent(noise)}");background-size:160px 160px;mix-blend-mode:soft-light;filter:contrast(4);opacity:.65;pointer-events:none}
.lg-elastic-panel {position:absolute;left:var(--lg-elastic-edge,38.65%);inset-block:17px;right:17px;border:1px solid #d4d4d4;border-radius:40px;background:#fbfbfb;box-shadow:0 2px 4px #0000000a,inset 0 0 0 1px #ffffffb3}
.lg-elastic-handle {position:absolute;z-index:2;inset-block:var(--lg-elastic-inset,17px);left:var(--lg-elastic-edge,38.65%);width:var(--lg-elastic-hit,32px);transform:translateX(-50%);touch-action:none;cursor:ew-resize;user-select:none;-webkit-user-select:none;outline:none!important}
.lg-elastic-handle svg {position:absolute;left:50%;top:50%;width:80px;height:160px;transform:translate(-50%,-50%);pointer-events:none;overflow:visible}
.lg-elastic-handle:focus-visible::after {content:"";position:absolute;left:50%;top:50%;width:48px;height:132px;max-height:90%;box-sizing:border-box;transform:translate(-50%,-50%);border:2px solid #666;border-radius:24px;pointer-events:none}
.lg-elastic-live {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;font-family:Arial,Helvetica,sans-serif}
`

// The scene owns the geometry. The panel may contain arbitrary framework-managed children.
export function mountElasticDivider(scene, panel, options = {}, bounds = DEFAULT_SPLIT) {
  const doc = scene.ownerDocument, win = doc.defaultView
  if (!(0 <= bounds.min && bounds.min < bounds.max && bounds.max <= 1 &&
        bounds.initial >= bounds.min && bounds.initial <= bounds.max)) throw RangeError('Invalid split bounds')
  const style = doc.createElement('style')
  style.textContent = css
  const handle = doc.createElement('div'), live = doc.createElement('span')
  const svg = doc.createElementNS(svgNS, 'svg')
  svg.setAttribute('viewBox', '0 0 80 160')
  svg.setAttribute('aria-hidden', 'true')
  const paths = ['white', '#c6c6c6'].map(color => {
    const path = doc.createElementNS(svgNS, 'path')
    path.setAttribute('stroke', color)
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke-linecap', 'round')
    svg.append(path)
    return path
  })
  handle.className = 'lg-elastic-handle'
  handle.tabIndex = 0
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', 'vertical')
  const previousId = panel.id
  if (!previousId) panel.id = 'lg-elastic-' + win.crypto.randomUUID()
  handle.setAttribute('aria-controls', panel.id)
  handle.setAttribute('aria-valuemin', String(Number(((1-bounds.max)*100).toFixed(1))))
  handle.setAttribute('aria-valuemax', String(Number(((1-bounds.min)*100).toFixed(1))))
  live.className = 'lg-elastic-live'
  live.setAttribute('aria-live', 'polite')
  live.setAttribute('aria-atomic', 'true')
  handle.append(svg)
  scene.append(style, handle, live)
  const previousEdge = scene.style.getPropertyValue('--lg-elastic-edge')
  const media = win.matchMedia('(prefers-reduced-motion: reduce)')
  let width = scene.getBoundingClientRect().width || 1000
  const initialRatio=Number.isFinite(options.startRatio)?clamp(options.startRatio,bounds.min,bounds.max):bounds.initial
  let target = initialRatio*width, position = target, velocity = 0
  let bend = 0, offset = 0, bendSpeed = 0, offsetSpeed = 0
  let length = 60, stroke = 0, reveal = 0
  let drag = null, hover = false, focused = false, hideTimer = 0, visible = false
  let frame = 0, lastFrame = 0, disposed = false
  const reduced = () => options.reducedMotion ?? media.matches
  const percent = () => (100*(1-target/width)).toFixed(1)
  let paintedEdge, reportedWidth
  function geometry() {
    const edge=100*position/width+'%'
    if (edge!==paintedEdge) { scene.style.setProperty('--lg-elastic-edge',edge); paintedEdge=edge }
    if (reportedWidth===percent()) return
    reportedWidth=percent()
    handle.setAttribute('aria-valuenow', percent())
    handle.setAttribute('aria-valuetext', percent()+'% panel width')
  }
  function paint(intensity) {
    const x = 40+offset
    const d = 'M'+x+' '+(80-length/2)+' Q'+(x+2*bend)+' 80 '+x+' '+(80+length/2)
    for (const path of paths) path.setAttribute('d', d)
    paths[0].setAttribute('stroke-width', String(stroke+2*reveal))
    paths[1].setAttribute('stroke-width', String(stroke))
    const gray = Math.round(198-39*intensity)
    paths[1].setAttribute('stroke', 'rgb('+[gray,gray,gray].join(',')+')')
    svg.style.opacity = String(reveal)
  }
  function animate(now) {
    frame = 0
    const dt = Math.min(lastFrame ? (now-lastFrame)/1000 : 1/60, 1/30)
    lastFrame = now
    const still = reduced()
    const direction = !still && drag && now-drag.time < 70 ? clamp(drag.speed/60,-1,1) : 0
    const excess = !still && drag ? drag.excess : 0
    const q = clamp(Math.abs(excess)/80,0,1)
    const m = Math.max(Math.abs(direction)*(1-q),q)
    const b = 4.5*direction*(1-q), o = 9*direction*(1-q)+6*Math.sign(excess)*q
    const l = 60+30*m+21*q, r = Number(visible), s = (15-10*m-2*q)*r
    if (still) {
      position=target; velocity=0; bend=offset=bendSpeed=offsetSpeed=0
      length=l; stroke=s; reveal=r
    } else {
      const h = dt/4
      for (let i=0; i<4; i++) {
        if (!drag) {
          velocity += ((target-position)*400-velocity*26)*h
          position += velocity*h
        }
        bendSpeed += ((b-bend)*680-bendSpeed*34)*h
        offsetSpeed += ((o-offset)*680-offsetSpeed*34)*h
        bend += bendSpeed*h
        offset += offsetSpeed*h
      }
      const mix = 1-Math.exp(-32*dt)
      length += (l-length)*mix; stroke += (s-stroke)*mix; reveal += (r-reveal)*mix
    }
    const settled = (drag || (Math.abs(target-position)<.01 && Math.abs(velocity)<.05)) &&
      Math.abs(b-bend)<.01 && Math.abs(o-offset)<.01 && Math.abs(bendSpeed)<.03 && Math.abs(offsetSpeed)<.03 &&
      Math.abs(l-length)<.01 && Math.abs(s-stroke)<.01 && Math.abs(r-reveal)<.001 && !direction
    if (settled) {
      if (!drag) position=target
      velocity=bendSpeed=offsetSpeed=0; bend=b; offset=o; length=l; stroke=s; reveal=r; lastFrame=0
    }
    geometry()
    paint(m)
    if (!settled) wake()
  }
  function wake() { if (!disposed && !frame) frame = win.requestAnimationFrame(animate) }
  function visibility() {
    win.clearTimeout(hideTimer)
    if (drag || hover || focused) { visible=true; wake() }
    else hideTimer=win.setTimeout(()=>{visible=false; wake()},450)
  }
  function resize(next) {
    if (!next || next===width) return
    const ratio = next/width
    target*=ratio; position*=ratio; velocity*=ratio
    if (drag) {
      drag.start*=ratio; drag.raw*=ratio; drag.excess*=ratio
      drag.grab=drag.clientX-scene.getBoundingClientRect().left-drag.raw
      drag.speed=0
    }
    width=next
    geometry(); wake()
  }
  function down(event) {
    if (drag || event.button!==0 || !event.isPrimary) return
    const rect = scene.getBoundingClientRect()
    resize(rect.width)
    const x = event.clientX-rect.left
    drag={id:event.pointerId,start:target,grab:x-position,raw:position,excess:0,speed:0,
      time:win.performance.now(),clientX:event.clientX}
    velocity=0
    handle.setPointerCapture(event.pointerId)
    event.preventDefault()
    visibility()
  }
  function move(event) {
    if (!drag || event.pointerId!==drag.id) return
    const raw = event.clientX-scene.getBoundingClientRect().left-drag.grab
    const now = win.performance.now()
    drag.speed=clamp((raw-drag.raw)/Math.max((now-drag.time)/1000,.008),-2200,2200)
    drag.time=now; drag.raw=raw; drag.clientX=event.clientX
    target=clamp(raw,width*bounds.min,width*bounds.max)
    drag.excess=raw-target
    position=target+(reduced()?0:Math.sign(drag.excess)*15*(1-Math.exp(-Math.abs(drag.excess)/35)))
    geometry(); wake()
  }
  function finish(cancel, event) {
    if (!drag || (event && event.pointerId!==drag.id)) return
    const {id,start}=drag
    if (cancel) target=start
    drag=null; velocity=0
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
    hover=!!event && event.pointerType!=='touch' && handle.contains(doc.elementFromPoint(event.clientX,event.clientY))
    if (reduced()) position=target
    geometry(); visibility(); wake()
    if(!cancel)options.onCommit?.(target/width)
    live.textContent=(cancel?'Resize canceled. ':'')+handle.getAttribute('aria-valuetext')
  }
  function settle(value) {
    target=clamp(value,width*bounds.min,width*bounds.max)
    if (reduced()) position=target
    geometry(); wake()
    live.textContent=handle.getAttribute('aria-valuetext')
    options.onCommit?.(target/width)
  }
  let copyRequest=0
  async function copyWidth() {
    const request=++copyRequest
    const value=percent()+'%'
    let message
    try { await win.navigator.clipboard.writeText(value);message='Copied panel width '+value }
    catch { message='Could not copy panel width.' }
    if (!disposed && request===copyRequest) live.textContent=message
  }
  function key(event) {
    if (!drag && (event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='c') {
      event.preventDefault();void copyWidth();return
    }
    if (drag || event.altKey || event.metaKey || event.ctrlKey) return
    const step = width*(event.shiftKey ? .06 : .02)
    const keys={ArrowLeft:target-step,ArrowRight:target+step,Home:width*bounds.min,End:width*bounds.max,Escape:width*bounds.initial}
    if (!(event.key in keys)) return
    event.preventDefault();event.stopPropagation();settle(keys[event.key])
  }
  const controller = new win.AbortController()
  const listen=(el,name,fn,capture=false)=>el.addEventListener(name,fn,{signal:controller.signal,capture})
  listen(handle,'pointerdown',down); listen(handle,'pointermove',move)
  listen(handle,'pointerup',e=>finish(false,e)); listen(handle,'pointercancel',e=>finish(true,e))
  listen(handle,'lostpointercapture',e=>finish(false,e))
  listen(handle,'pointerenter',e=>{hover=e.pointerType!=='touch'; visibility()})
  listen(handle,'pointerleave',()=>{hover=false; visibility()})
  listen(handle,'focus',()=>{focused=true;visibility()})
  listen(handle,'blur',()=>{focused=false;visibility()})
  listen(handle,'keydown',key)
  listen(win,'keydown',e=>{if(drag && e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(true)}},true)
  listen(handle,'dblclick',()=>settle(width*bounds.initial))
  function syncMotion() {
    if (reduced()) {
      win.cancelAnimationFrame(frame);frame=0;lastFrame=0
      animate(win.performance.now())
    } else wake()
  }
  listen(media,'change',syncMotion)
  const observer=new win.ResizeObserver(()=>resize(scene.getBoundingClientRect().width))
  observer.observe(scene)
  function update(next = {}) {
    if (disposed) return
    options=next
    handle.setAttribute('aria-label',options.label || 'Panel width')
    syncMotion()
  }
  geometry();paint(0);update(options)
  return {update,destroy(){
    if(disposed)return
    disposed=true
    controller.abort();observer.disconnect();win.clearTimeout(hideTimer);win.cancelAnimationFrame(frame)
    if(drag && handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id)
    drag=null
    handle.remove();live.remove();style.remove()
    if (!previousId) panel.removeAttribute('id')
    if (previousEdge) scene.style.setProperty('--lg-elastic-edge',previousEdge)
    else scene.style.removeProperty('--lg-elastic-edge')
  }}
}

export function mountElasticPanel(host, options = {}) {
  const scene=host.ownerDocument.createElement('div'), panel=host.ownerDocument.createElement('div')
  scene.className='lg-elastic-scene'; panel.className='lg-elastic-panel'
  scene.append(panel);host.append(scene)
  const divider=mountElasticDivider(scene,panel,options)
  function update(next = {}) {
    scene.style.height=typeof next.height==='number'?next.height+'px':next.height ?? ''
    divider.update(next)
  }
  update(options)
  return {update,destroy(){divider.destroy();scene.remove()}}
}


import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import { useReducedDeckMotion } from './review-deck.js'

const clamp=(value,min,max)=>Math.min(max,Math.max(min,value))
const cell=20
const digits=Array.from({length:11},(_,i)=>i%10)

// Each column counts whole tens, hundreds, etc. The extra zero lets 9 → 10 roll forward.
function Digit({count,place,still}) {
  const strip=useRef(null),position=useRef(count),speed=useRef(0)
  useLayoutEffect(()=>{
    const el=strip.current
    const paint=()=>{
      const index=((position.current%10)+10)%10
      el.style.transform='translateY('+(-index*cell)+'px)'
      el.style.filter=Math.abs(speed.current)>.2?'blur('+Math.min(1.5,Math.abs(speed.current))+'px)':''
    }
    if(still || position.current===count){position.current=count;speed.current=0;paint();return}
    let frame=0,last=0
    function roll(time) {
      const dt=last?Math.min(2,(time-last)/16.67):1
      last=time
      const gap=count-position.current
      if(Math.abs(gap)>24)position.current+=Math.trunc(gap/10)*10
      speed.current=(speed.current+(count-position.current)*.19*dt)*Math.pow(.69,dt)
      position.current+=speed.current*dt
      if(Math.abs(count-position.current)<.008 && Math.abs(speed.current)<.008){
        position.current=count;speed.current=0;paint();return
      }
      paint();frame=requestAnimationFrame(roll)
    }
    paint()
    const timer=setTimeout(()=>{frame=requestAnimationFrame(roll)},place*45)
    return ()=>{clearTimeout(timer);cancelAnimationFrame(frame)}
  },[count,place,still])
  return <span className="lgrv-digit"><span className="lgrv-roll-strip" ref={strip}>
    {digits.map((n,i)=><span key={i}>{n}</span>)}
  </span></span>
}

export function RollingCounter({label,shortLabel=label,value,min,max,step=1,precision=0,unit,words,shortWords=words,onChange}) {
  const still=useReducedDeckMotion()
  const current=useRef(value),callback=useRef(onChange),hold=useRef(0),fling=useRef(0),drag=useRef(null)
  current.current=value;callback.current=onChange
  const factor=10**precision
  function moveTo(next) {
    next=clamp(Math.round(next*factor)/factor,min,max)
    if(next===current.current)return false
    current.current=next;callback.current(next);return true
  }
  const bump=n=>moveTo(current.current+n*step)
  function stop(){clearTimeout(hold.current);cancelAnimationFrame(fling.current)}
  useEffect(()=>stop,[])
  useEffect(()=>{if(still)stop()},[still])
  function press(event,direction) {
    if(event.button!==0 || !event.isPrimary)return
    stop();event.currentTarget.setPointerCapture(event.pointerId)
    bump(direction)
    const start=performance.now()
    function repeat() {
      const ms=performance.now()-start
      if(bump(direction*(ms>1500 && !words?5:1)))hold.current=setTimeout(repeat,ms>900?60:100)
    }
    hold.current=setTimeout(repeat,380)
  }
  function startDrag(event) {
    if(event.button!==0 || !event.isPrimary)return
    stop();event.currentTarget.setPointerCapture(event.pointerId)
    drag.current={id:event.pointerId,y:event.clientY,t:performance.now(),speed:0,rest:0}
  }
  function advance(g,dy){
    g.rest+=dy
    const n=Math.trunc(g.rest/9)
    g.rest-=n*9
    return !n || bump(n)
  }
  function track(event) {
    const g=drag.current
    if(!g || event.pointerId!==g.id)return
    const now=performance.now(),dy=g.y-event.clientY
    g.speed=.55*g.speed+.45*dy/Math.max(8,now-g.t)
    g.y=event.clientY;g.t=now
    advance(g,dy)
  }
  function end(event) {
    const g=drag.current
    if(!g || event.pointerId!==g.id)return
    drag.current=null
    if(still || words || event.type!=='pointerup' || performance.now()-g.t>90)return
    let speed=g.speed,last=performance.now()
    function coast(now){
      const dt=Math.min(32,now-last);last=now
      speed*=Math.exp(-dt/130)
      if(Math.abs(speed)>.04 && advance(g,speed*dt))fling.current=requestAnimationFrame(coast)
    }
    fling.current=requestAnimationFrame(coast)
  }
  function key(event){
    const changes={ArrowUp:step,ArrowRight:step,ArrowDown:-step,ArrowLeft:-step,PageUp:step*5,PageDown:-step*5}
    if(event.key in changes || event.key==='Home' || event.key==='End'){
      event.preventDefault();stop()
      moveTo(event.key==='Home'?min:event.key==='End'?max:current.current+changes[event.key])
    }
  }
  function button(direction) {
    const Icon=words?(direction>0?ChevronUp:ChevronDown):(direction>0?Plus:Minus)
    return <button type="button" aria-label={(direction>0?'Increase ':'Decrease ')+label.toLowerCase()}
      disabled={direction>0?value>=max:value<=min} onPointerDown={e=>press(e,direction)}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onClick={e=>{if(e.detail===0)bump(direction)}}><Icon aria-hidden="true" size={12}/></button>
  }
  const text=words?words[value]:value.toFixed(precision),scaled=Math.round(value*factor)
  return <div className="lgrv-setting" role="group" aria-label={label}>
    <div className="lgrv-setting-label" title={label}><span className="lgrv-label-long">{label}</span>
      <span className="lgrv-label-short">{shortLabel}</span></div>
    <div className="lgrv-counter">{button(-1)}
      <div role="spinbutton" className="lgrv-roll-value" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max}
        aria-valuenow={value} aria-valuetext={text+(unit?' '+unit:'')} onKeyDown={key}
        onPointerDown={startDrag} onPointerMove={track} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
        {words?<span aria-hidden="true" className="lgrv-word-window"><span className="lgrv-roll-strip"
          style={{transform:'translateY('+(-value*cell)+'px)',transition:still?'none':undefined}}>
          {words.map((word,i)=><span key={word}><span className="lgrv-word-long">{word}</span><span className="lgrv-word-short">{shortWords[i]}</span></span>)}</span></span>:
          <span className="lgrv-digit-row" aria-hidden="true">{[...text].map((character,i)=>{
            if(character==='.')return <span key="decimal">.</span>
            const place=text.length-1-i-(precision && i<text.indexOf('.')?1:0)
            return <Digit key={place} place={place} count={Math.floor(scaled/10**place)} still={still}/>
          })}</span>}
      </div>{button(1)}
    </div>
  </div>
}


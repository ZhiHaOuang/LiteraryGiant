import React, {type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {animate, motion, useMotionValue} from 'framer-motion';
import {useReducedMotion} from '../../../shared/motion.js';
import {agentStacks,INPUT_HEIGHT,OUTPUT_HEIGHT,BASE_LIFT} from './agent-stacks.js';
import {short,percent,seconds,roleColors} from '../team-data.js';
import {timelineCapacity,timeTooltip,timelinePairs,coarsenTimeline} from './time-stacks.js';
import {createResizeSettler} from '../resize-settle.js';
// Bencho Stacked bars, copyright (c) 2026 Lorenzo Cabra, MIT. See ../../LICENSE-bencho.
// The supplied demo, including its original explanatory comments, is retained in StackedBarsDemo.tsx.

/* ══ Stacked bars ═════════════════════════════════════════
   LG: each time bucket has two stacks sharing one fine baseline.
   Input grows upward; Output grows downward. Both use recorded
   time-bucket totals; only their composition is estimated.

   ── RUN ALONG IT ────────────────────────────────────────
   The column under the pointer gets a ring round its whole stack,
   the rest step back (their colour mixed toward the slab, never
   faded), and one tooltip glides beside it on a spring with the
   date, the total and what made it up.
   LG: the tooltip identifies time + side for the selected Agent(s).

   ── RANGE / BOOK ────────────────────────────────────────
   Each stack grows from the baseline as a unit. Its segments keep
   their relative positions throughout the entrance. */
const SPRING={type:'spring' as const,stiffness:380,damping:34};
const TOTAL_HEIGHT=INPUT_HEIGHT+1+OUTPUT_HEIGHT;
type Part={key:string;label:string;color:string;value:number};
type Side={value:number|null;parts:Part[]};
type Pair={role:string;input:Side;output:Side;missing:number;from:number;to:number;label:string};
const numberFormat=new Intl.NumberFormat('en',{maximumFractionDigits:1})
const full=(value:number|null)=>value===null?'Unavailable':numberFormat.format(value);

export function StackedBars({timeline:sourceTimeline,groupRole='all',title='Summarizer',onCapacity,showScale=false,mode='tokens'}:{timeline:any;groupRole?:string;title?:string;onCapacity?:(n:number)=>void;showScale?:boolean;mode?:string}){
 const paired=mode==='tokens',metricLabel=({context:'Context',requests:'Requests',time:'Duration'} as Record<string,string>)[mode]??'Input',unit=mode==='time'?'':mode==='requests'?'Requests':'Tokens'
 const metricValue=mode==='time'?seconds:full
 const heading=useRef<HTMLSpanElement|null>(null);
 const root=useRef<HTMLDivElement|null>(null),plot=useRef<HTMLDivElement|null>(null);
 const [width,setWidth]=useState(300),[seen,setSeen]=useState(false),[at,setAt]=useState<string|null>(null),[pinned,setPinned]=useState<string|null>(null);
 const followCursor=useRef<(() => void)|null>(null);
 const selected=pinned?.split(':')[0];
 const capacity=timelineCapacity(width);
 const timeline=useMemo(()=>coarsenTimeline(sourceTimeline,capacity),[sourceTimeline,capacity]);
 const pairs=useMemo(()=>timelinePairs(timeline,groupRole,mode),[timeline,groupRole,mode]);
 useEffect(()=>{setPinned(null);setAt(null)},[timeline?.from,timeline?.to]);
 const reduced=useReducedMotion();
 useEffect(()=>{
  const el=plot.current;if(!el)return;
  // CSS stretches the same buckets during a drag. Rebin once, at the final
  // width, so the time represented by a bar doesn't flicker under the pointer.
  let initial=true;
  const measure=(next:number)=>{
   const label=heading.current;
   if(label)label.toggleAttribute('data-clipped',label.scrollWidth>label.clientWidth+1);
   setWidth(next);
  };
  const update=createResizeSettler(window,(next:number)=>{
   measure(next);onCapacity?.(timelineCapacity(next));
  });
  const observer=new ResizeObserver(([entry])=>{
   const next=entry.contentRect.width;
   if(next<1)return;
   if(initial){measure(next);initial=false;}
   followCursor.current?.();
   update.schedule(next);
  });
  observer.observe(el);
  return()=>{observer.disconnect();update.dispose();};
 },[onCapacity]);
 /* grow in once, the first time the card is on screen */
 useEffect(()=>{
  const el=root.current;if(!el||seen)return;
  if(typeof IntersectionObserver==='undefined'){setSeen(true);return;}
  const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){setSeen(true);observer.disconnect();}},{threshold:.3});
  observer.observe(el);return()=>observer.disconnect();
 },[seen]);
 const {columns,maxima,barWidth}=useMemo(()=>agentStacks(pairs,width,paired),[pairs,width,paired]);
 // Pointer travel changes the cursor, never the accessible labels of every bucket.
 const labels=useMemo(()=>columns.map(c=>
  `${timeTooltip(Number(c.role))} ${paired?(c.side==='input'?'Input':'Output'):metricLabel}: ${metricValue(c.value)} ${unit}`
 ),[columns,paired,metricLabel,metricValue,unit])
 const cur=columns.find(c=>c.id===at),r=Math.min(2.5,barWidth/2);
 const ringX=useMotionValue(0),ringY=useMotionValue(0),ringH=useMotionValue(0),tipX=useMotionValue(0),tipWidth=useMotionValue(250);
 const was=useRef<string|null>(null);
 /* ring and tooltip: placed at once when they appear, glide after */
 useLayoutEffect(()=>{
  if(!cur){was.current=null;return;}
  const h=seen?cur.height:0;
  const y=cur.side==='input'?INPUT_HEIGHT-BASE_LIFT-h:INPUT_HEIGHT+1+BASE_LIFT;
  const controls:ReturnType<typeof animate>[]=[];
  const go=(mv:typeof ringX,value:number)=>{if(was.current===null||was.current===cur.id||reduced)mv.jump(value);else controls.push(animate(mv,value,SPRING));};
  // A focused bar can stay active during resize. Follow its live position
  // without rerendering the other stacks. The whole group bounds the tooltip.
  const align=()=>{
   const el=plot.current!;
   const box=el.getBoundingClientRect(),host=(el.closest('.lgt-time-groups')??el).getBoundingClientRect();
   const scale=box.width/width,left=cur.left*scale,right=left+barWidth*scale+8;
   const size=Math.min(250,host.width),minX=host.left-box.left,maxX=host.right-box.left-size;
   tipWidth.jump(size);
   go(ringX,left-3);
   go(tipX,Math.max(minX,Math.min(maxX,right<=maxX?right:left-8-size)));
  };
  align();followCursor.current=align;
  go(ringY,y-3);go(ringH,Math.max(6,h+6));was.current=cur.id;
  return()=>{followCursor.current=null;controls.forEach(control=>control.stop());};
 },[cur,seen,barWidth,width,tipWidth,reduced]);
 const choose=(id:string)=>setPinned(current=>current===id?null:id);
 const pick=(event:React.PointerEvent<HTMLDivElement>)=>{
  const bounds=event.currentTarget.getBoundingClientRect();if(!pairs.length||!bounds.width)return;
  const index=Math.max(0,Math.min(pairs.length-1,Math.floor((event.clientX-bounds.left)*pairs.length/bounds.width)));
  setAt(pairs[index].role+':'+(!paired||event.clientY-bounds.top<=INPUT_HEIGHT?'input':'output'));
 };
 return <div ref={root} className="lgd-stacked-bars stb stb-agent stb-group" data-group={groupRole} data-mode={mode} data-scale={showScale||undefined} data-period={timeline?.period} data-reduced={reduced||undefined} data-scrub={cur?'':undefined}
  style={{'--stb-heading':roleColors[groupRole]??'var(--lgd-accent,#d97757)','--stb-r':r+'px','--stb-rr':r+3+'px'} as CSSProperties}>
  <div className="lgt-bars-head" title={paired?'Input above / Output below. Independent scales; composition estimated.':metricLabel+' by time bucket'}><span title={title}><span ref={heading} className="lgt-heading-text">{title}</span></span></div>
  <div className="stb-agent-chart">
   {showScale&&<div className="stb-agent-side stb-agent-input"><span>{mode==='time'?'Time':mode==='requests'?'Calls':metricLabel}</span><small>{mode==='time'?seconds(maxima.input):short(maxima.input)}</small></div>}
   {showScale&&paired&&<div className="stb-agent-side stb-agent-output"><span>Output</span><small>{short(maxima.output)}</small></div>}
   <div ref={plot} className="stb-plot" role="group" aria-label={paired?`${title}: Input above, Output below. Independent scales.`:`${title}: ${metricLabel} over time.`}
    style={{height:paired?TOTAL_HEIGHT:INPUT_HEIGHT+8}} onPointerMove={pick} onPointerLeave={()=>setAt(null)} onPointerCancel={()=>setAt(null)}>
    <span className="stb-base" style={{top:INPUT_HEIGHT}}/>
    {columns.map((column,index)=>{
     const top=column.side==='input'?0:INPUT_HEIGHT+1,half=column.side==='input'?INPUT_HEIGHT:OUTPUT_HEIGHT;
     return <div key={column.id} className="stb-col stb-agent-col" data-on={cur?.id===column.id||undefined} data-selected={selected===column.role||undefined}
      data-bucket={column.role} data-side={column.side} data-total={column.value??'unknown'}
      style={{left:column.left/width*100+'%',width:column.width/width*100+'%','--i':Math.floor(index/2),top,height:half,bottom:'auto'} as CSSProperties}>
      {column.parts.length>0&&<span className="stb-stack" data-seen={seen||undefined}>
       {column.parts.map(part=><span key={part.key} className="stb-bar" data-part={part.key} data-value={part.value}
        style={{'--c':part.color,height:part.height,...column.side==='input'?{bottom:BASE_LIFT+part.offset}:{top:BASE_LIFT+part.offset}} as CSSProperties}/>)}
      </span>}
      {!column.parts.length&&column.value===null&&<span className="stb-zero" style={column.side==='input'?{bottom:BASE_LIFT}:{top:BASE_LIFT}}>{column.value===null?'—':'0'}</span>}
      {selected===column.role&&<span className="stb-selection" style={{height:Math.max(6,column.height+6),...column.side==='input'?{bottom:0}:{top:0}}}/>}
      <button type="button" className="stb-hit" aria-pressed={selected===column.role} aria-label={labels[index]}
       onFocus={()=>setAt(column.id)} onBlur={()=>setAt(null)} onClick={()=>choose(column.id)}
       onKeyDown={event=>{if(event.key==='Escape'){setAt(null);setPinned(null);return;}const step=event.key==='ArrowRight'?(paired?2:1):event.key==='ArrowLeft'?-(paired?2:1):event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;if(step){event.preventDefault();root.current?.querySelectorAll<HTMLButtonElement>('.stb-hit')[Math.max(0,Math.min(columns.length-1,index+step))]?.focus();}}}/>
     </div>;
    })}
    <motion.span className="stb-ring" aria-hidden style={{x:ringX,y:ringY,height:ringH,width:`calc(${barWidth/width*100}% + 6px)`}}/>
    <motion.div className="stb-tip" style={{x:tipX,width:tipWidth}} aria-hidden={!cur}>
     {cur&&<><div className="stb-tip-head"><span>{title} · {paired?(cur.side==='input'?'Input':'Output'):metricLabel}</span><b>{metricValue(cur.value)}</b></div>
      <div className="stb-tip-range">{timeTooltip(Number(cur.role))} – {timeTooltip((pairs.find(p=>p.role===cur.role)?.to??Number(cur.role))-1)}</div>
      {cur.parts.map(part=><div className="stb-tip-row" key={part.key}><i style={{'--c':part.color} as CSSProperties}/><span>{part.label}</span><b>{part.key==='unknown'||mode==='time'||mode==='requests'?'':'≈'}{percent(part.value,cur.value)}</b></div>)}
      {cur.value===null?<div className="stb-tip-note">Token usage unavailable</div>:cur.value===0?<div className="stb-tip-note">No usage</div>:<div className="stb-tip-note">{paired?`Tokens · ${cur.side==='input'?'includes cache':'output'} · composition estimated`:mode==='context'?'Estimated context tokens':mode==='time'?'Request time · excludes tool execution':'Requests'}</div>}
      {cur.missing>0&&<div className="stb-tip-note">{cur.missing} requests missing usage</div>}
     </>}
    </motion.div>
   </div>
  </div>
 </div>;
}

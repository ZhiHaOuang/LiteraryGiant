import {Icon} from './icons.jsx'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {pollOverview,requestTeams} from './api.js'

export const number = value => Number(value ?? 0).toLocaleString()
export const palette = ['var(--lgd-primary, #327dff)', 'var(--lgd-accent, var(--dsw-alias-brand-primary, #d97757))', '#8b50ff', '#18b49b']
export function Card({title,meta,secondaryMeta=false,children,className='',icon='book'}) {
  return <section className={'lgd-card '+className}><div className="lgd-section-head"><h2><Icon name={icon}/><span className="lgd-card-title" title={typeof title==='string'?title:undefined}>{title}</span></h2>{meta&&<div className={'lgd-meta'+(secondaryMeta?' lgd-meta-secondary':'')}>{meta}</div>}</div>{children}</section>
}
export function Composition({title,rows,total,label,icon='data'}) {
  const parts=rows.map((row,i)=>({...row,share:total>0?100*row.value/total:0,color:palette[i]}))
  return <Card title={title} icon={icon} className="lgd-composition-card">
    <div className="lgd-composition">
      <div className="lgd-composition-total"><b>{number(total)}</b> <small>{label}</small></div>
      <div className="lgd-progress-track" aria-hidden="true">{parts.map(p=><i key={p.label} style={{width:p.share+'%',background:p.color}}/>)}</div>
      <dl className="lgd-legend">{parts.map(p=><div key={p.label}>
        <dt><i style={{background:p.color}}/>{p.label}</dt>
        <dd>{number(p.value)} <small>{total>0?p.share.toFixed(1)+'%':'—'}</small></dd>
      </div>)}</dl>
    </div>
  </Card>
}
export function ChapterChart({chapters,path,projectId,t,onChoose}) {
  const [metric,setMetric]=useState('words'),[page,setPage]=useState(0)
  const [usage,setUsage]=useState(undefined),tokens=metric==='tokens'
  useEffect(()=>{
    if(!tokens)return
    const controller=new AbortController()
    const poll=pollOverview(()=>requestTeams({action:'chapter-usage',path,projectId},controller.signal),setUsage,()=>setUsage(null))
    void poll.refresh()
    return ()=>{poll.dispose();controller.abort()}
  },[tokens,path,projectId])
  const attribution=useMemo(()=>{
    if(!usage)return null
    const ids=new Set(chapters.map(c=>String(c.id))),unassigned={...usage.unassigned}
    let hasMeasured=false,missing=0
    for(const [id,group] of Object.entries(usage.chapters)){
      missing+=group.requests-group.measured
      if(ids.has(id))hasMeasured||=group.measured>0
      else for(const key of ['requests','measured','tokens'])unassigned[key]+=group[key]
    }
    missing+=usage.multi.requests-usage.multi.measured+usage.unassigned.requests-usage.unassigned.measured
    return {hasMeasured,unassigned,missing}
  },[usage,chapters])
  const pageSize=16, pages=Math.max(1,Math.ceil(chapters.length/pageSize)), current=Math.min(page,pages-1)
  const start=current*pageSize, rows=chapters.slice(start,start+pageSize)
  const valueOf=c=>tokens?(usage?.chapters[c.id]?.measured?usage.chapters[c.id].tokens:null):c.source==='unavailable'?null:c[metric]
  const max=Math.max(1,...rows.map(c=>valueOf(c)??0))
  const showBars=rows.length>0&&(!tokens||attribution?.hasMeasured)
  const bars=useRef(null),[tickStride,setTickStride]=useState(1)
  useLayoutEffect(()=>{
    const plot=bars.current
    if(!plot)return
    // With tabular numerals the last chapter number is a widest tick on this page.
    const lastTick=plot.lastElementChild.querySelector('small')
    const measure=()=>{
      if(plot.clientWidth)setTickStride(Math.max(1,Math.ceil((lastTick.offsetWidth+4)*rows.length/plot.clientWidth)))
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(plot)
    observer.observe(lastTick)
    return ()=>observer.disconnect()
  },[start,rows.length,showBars])
  const summary=group=>group.measured?number(group.tokens)+' Tokens':t('noUsageRecord')
  return <Card title={t(tokens?'chapterTokenTitle':'chapterDistribution')} icon="data" meta={<div className="lgd-segment" aria-label={t('chartMetric')}>{['words','acceptedWords','tokens'].map(key=><button key={key} aria-pressed={metric===key} onClick={()=>setMetric(key)}>{t(key)}</button>)}</div>}>
    {showBars?<div className="lgd-chart"><div className="lgd-chart-axis">{[1,.75,.5,.25,0].map(n=><span key={n}>{number(Math.round(max*n))}</span>)}</div>
      <div className="lgd-bars" ref={bars} data-sparse={tickStride>1}>{rows.map((c,i)=>{
        const remaining=rows.length-1-i
        const showTick=i===0||remaining===0||(i%tickStride===0&&remaining>=tickStride)
        const value=valueOf(c),label=c.title+' · '+(value===null?t(tokens?'noUsageRecord':'textUnavailable'):t(metric)+' '+number(value))
        return <button key={c.id} className="lgd-bar-column" onClick={()=>onChoose(c)} aria-label={label} title={label}>
          <span className="lgd-bar-space">{value===null?<em>—</em>:<i style={{height:`${value/max*100}%`,background:palette[metric==='acceptedWords'?0:1]}}/>}</span>
          <small aria-hidden="true" className={showTick?undefined:'lgd-tick-hidden'}>{start+i+1}</small>
        </button>
      })}</div></div>:<p role="status" className="lgd-muted lgd-token-chart-status">{t(!tokens?'noChapters':usage===undefined?'loading':usage===null?'chapterUsageUnavailable':'chapterUsageEmpty')}</p>}
      {(rows.length>0||tokens)&&<div className="lgd-chart-foot"><small>{t(tokens?'chapterTokenHint':'chartHint')}</small>{showBars&&pages>1&&<nav className="lgd-pager"><button disabled={!current} onClick={()=>setPage(current-1)} aria-label={t('previous')}>‹</button><span>{current+1}/{pages}</span><button disabled={current+1>=pages} onClick={()=>setPage(current+1)} aria-label={t('next')}>›</button></nav>}</div>}
      {tokens&&attribution&&<div className="lgd-chips">{[['crossChapter',usage.multi],['noChapter',attribution.unassigned]].filter(([,g])=>g.requests>0).map(([key,g])=><span key={key}>{t(key)} <b>{summary(g)}</b></span>)}{attribution.missing>0&&<span>{t('unmeteredRequests')} <b>{number(attribution.missing)}</b></span>}</div>}
  </Card>
}

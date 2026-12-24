import React,{useState,useEffect,useRef,useId} from 'react'
import {Badge} from '@/components/ui/badge-clean'
import {Maximize2,Minimize2,X,ChevronDown,ChevronUp,ChevronRight,PenLine,BookOpen,History} from 'lucide-react'
import {IconButton,StatusBadge} from './ui.jsx'
import {literaryKinds,plotStatus,loadPlotRecords} from './plot-status.js'
import {requestStory} from '../../lg-dashboard/src/story-read.js'

const workLabels={'Saved Plan':'规划已保存','Main Report':'工作汇报',Candidate:'候选成果','Session Report':'会话汇报','Session Steps':'会话步骤'}

/** The strip and its disclosure share the same plot and chapter plan. */
export function CurrentPlot({snapshot,beat,running,progress,compact,onCompact,onGoal,onPlan,disabled,spacingControl,detailsHandle}){
  const [detail,setDetail]=useState(null),[expanded,setExpanded]=useState(false)
  const contentId=useId()
  const status=plotStatus(snapshot,beat,{running,progress,stale:!!snapshot.error})
  const latest=status.results[0]??status.sessionWork,chapter=status.chapter
  const position=!beat&&status.position
  const title=beat?.title||(position?'第 '+position.after+' 章之后'+(position.latest&&position.latest!==position.after?' · 最近正文第 '+position.latest+' 章':''):'尚未指定当前情节')
  const chapterNumber=chapter&&'第 '+chapter.number+' 章'
  const sameTitle=chapter&&title.replace(/\s/g,'')===(chapterNumber+chapter.title).replace(/\s/g,'')
  const showLatest=()=>setDetail({kind:'latest',results:status.results.length?status.results:[latest],beat})
  const refs=JSON.stringify(beat?.storyRefs??{})
  useEffect(()=>{setDetail(null);setExpanded(false)},[beat?.id,snapshot.bookPath])
  const outlineSource=beat&&!snapshot.board.beats.some(b=>b.id===beat.id)?snapshot.conversationView?.outlineFile||'Conversation Outline':null
  return <section className="lgc-current lgc-card" aria-label="当前情节" data-expanded={expanded||undefined}>
    <header>
      <h2><BookOpen/>Current Plot</h2>
      <button type="button" className="lgc-current-location" aria-expanded={expanded} aria-controls={contentId}
        aria-label={expanded?'收起情节内容':'展开情节内容'} aria-describedby={contentId+'-location'} onClick={()=>setExpanded(v=>!v)}>
        <span id={contentId+'-location'} className="lgc-current-path">
          {!sameTitle&&<span className="lgc-current-title" title={title}>{title}</span>}
          {chapter&&<>{!sameTitle&&<ChevronRight/>}<span className="lgc-current-number">{chapterNumber}</span><span className="lgc-current-name" title={chapter.title}>{chapter.title}</span></>}
        </span>
        {expanded?<ChevronUp/>:<ChevronDown/>}
      </button>
      <div className="lgc-current-indicators">
        {status.position&&!status.position.anchorAvailable&&<Badge tone="warning">第 {status.position.after} 章缺正文</Badge>}
        {snapshot.error?<Badge tone="warning">同步异常</Badge>:snapshot.review?<Badge tone="warning" dot>改动待确认</Badge>:(status.step||['waiting','partial','failed'].includes(status.status))&&<StatusBadge status={status.status}/>}
        {beat&&<button type="button" className="lgc-strip-goal" disabled={disabled} onClick={()=>onGoal(beat.id)} aria-label="编辑当前目标">
          <Badge tone={status.goal?.confirmed?'success':'neutral'} dot>{status.goal?.confirmed?'目标已确认':'设定目标'}</Badge>
        </button>}
        {latest&&<button type="button" className="lgc-link lgc-strip-work" onClick={showLatest} aria-label="打开最近工作">
          <History/>{snapshot.review?'上次记录':latest.earlierGoal?'旧目标成果':workLabels[latest.label]||'最近工作'}
        </button>}
      </div>
      <IconButton label="编辑当前情节规划" disabled={disabled} onClick={onPlan}><PenLine/></IconButton>
      {spacingControl}
      <IconButton label={compact?'展开工作面板':'专注对话'} onClick={onCompact}>{compact?<Minimize2/>:<Maximize2/>}</IconButton>
    </header>
    <div className="lgc-current-scroll" id={contentId} hidden={!expanded}>
      <div className="lgc-current-body">
        <div className="lgc-current-goal">
          <div className="lgc-current-label"><span>{status.goal?.label||'Plot Goal'}</span>{status.goal?.confirmed&&<Badge tone="success">Confirmed</Badge>}
            {beat&&<button className="lgc-link" type="button" disabled={disabled} onClick={()=>onGoal(beat.id)} aria-label="修改情节目标">{beat.goal?'Edit Goal':'Set Goal'}</button>}</div>
          {beat&&<strong className="lgc-current-heading">{title}</strong>}
          <p className="lgc-current-text">{status.goal?.text||(beat?'尚无情节说明，可从现有规划补充。':'选择当前情节后，在这里查看目标与章节安排。')}</p>
          {!status.goal?.confirmed&&beat&&<small>情节目标尚未确认{outlineSource?' · '+outlineSource:''}</small>}
        </div>
        <div className="lgc-current-chapter">
          <div className="lgc-current-label"><span>Chapter Plan</span>{chapter&&<span>第 {chapter.number} 章 · {chapter.title}</span>}</div>
          <p className="lgc-current-text">{chapter?.note||(chapter?'本章尚未补充内容安排。':beat?'本情节尚未指定当前章节。':'暂无当前章节。')}</p>
        </div>
        <div className="lgc-current-result">
          <div className="lgc-current-label"><span>Latest Work</span>{latest&&<Badge tone={latest.earlierGoal?'warning':'neutral'}>{latest.earlierGoal?'Earlier Goal':latest.label}</Badge>}</div>
          {latest?<button className="lgc-current-text lgc-current-result-link" type="button" onClick={showLatest} aria-label="查看最新成果">{latest.summary}</button>:<p className="lgc-current-text">尚无已完成工作记录，章节安排见当前规划。</p>}
          {latest?.unscoped&&<small>{latest.label==='Session Report'?'本会话工作汇报':'本会话已完成步骤'} · 未关联到具体情节</small>}
          {status.step&&<div className="lgc-current-step"><StatusBadge status={status.status}/><span>{status.step.title}</span></div>}
        </div>
      </div>
      {beat&&<LiteraryContext key={JSON.stringify([snapshot.bookPath,beat.id,refs])} beat={beat} path={snapshot.bookPath} refs={refs}/>}
    </div>
    {expanded&&detailsHandle}
    {detail&&<PlotDetail {...detail} onClose={()=>setDetail(null)}/>}
  </section>
}

function LiteraryContext({beat,path,refs}){
  const [records,setRecords]=useState({}),[detail,setDetail]=useState(null),[refresh,setRefresh]=useState(0)
  const linked=Object.values(JSON.parse(refs)).some(ids=>ids.length)
  useEffect(()=>{
    if(!linked)return
    const controller=new AbortController(),ids=JSON.parse(refs)
    setRecords(Object.fromEntries(Object.keys(literaryKinds).map(kind=>[kind,{loading:true,rows:[],error:''}])))
    // Only explicit references; no timers and no reload on the board's one-second poll.
    Promise.all(Object.keys(literaryKinds).map(async kind=>{
      try{return [kind,{loading:false,rows:await loadPlotRecords(path,kind,ids[kind]??[],requestStory,controller.signal),error:''}]}
      catch(error){return [kind,{loading:false,rows:[],error:error.message}]}
    })).then(rows=>{if(!controller.signal.aborted)setRecords(Object.fromEntries(rows))})
    return()=>controller.abort()
  },[path,refs,linked,refresh])
  if(!linked)return <div className="lgc-current-unlinked">Characters · Conflict · Foreshadowing<span>尚未关联本情节的文学资料</span></div>
  return <div className="lgc-current-literary" aria-label="本情节文学信息">{Object.entries(literaryKinds).map(([kind,label])=>{
    const state=records[kind],rows=state?.rows??[]
    return <button key={kind} type="button" onClick={()=>setDetail(kind)} aria-label={label}>
      <span className="lgc-current-label">{label}{rows.length>1&&<Badge count={rows.length}/>}</span>
      {!state||state.loading?<span className="lgc-current-text">正在读取关联资料…</span>:state.error?<span className="lgc-current-text" role="alert">{state.error}</span>:!rows.length?<span className="lgc-current-text lgc-muted">未关联</span>:rows.map(r=><span className="lgc-current-reference" key={r.id}>{r.unavailable?'关联记录不可用：'+r.id:<><span><b>{r.display?.title||r.title}</b>{r.approval!=='confirmed'&&<Badge>{r.approval==='candidate'?'Candidate':r.approval}</Badge>}{(r.freshness!=='current'||r.related_changed?.length>0)&&<Badge tone="warning">Needs Review</Badge>}</span><span className="lgc-current-text">{r.summary||r.payload.description||r.payload.question}</span></>}</span>)}
    </button>
  })}{detail&&<PlotDetail kind={detail} beat={beat} records={records} onRefresh={()=>setRefresh(v=>v+1)} onClose={()=>setDetail(null)}/>}</div>
}

function PlotDetail({kind,beat,results,records,onRefresh,onClose}){
  const dialog=useRef(null),[category,setCategory]=useState(kind)
  const state=records?.[category]??{loading:true,rows:[],error:''}
  useEffect(()=>{const node=dialog.current;node.showModal();return()=>node.close()},[])
  return <dialog ref={dialog} className="lgc-editor lgc-plot-detail" aria-label={kind==='latest'?'最新成果详情':'本情节文学信息'} onCancel={e=>{e.preventDefault();onClose()}}>
    <header><b>{kind==='latest'?'Latest Results':beat.title}</b><IconButton label="关闭详情" onClick={onClose}><X/></IconButton></header>
    {kind!=='latest'&&<div className="lgc-relay-tabs">{Object.entries(literaryKinds).map(([key,label])=><button type="button" aria-pressed={category===key} key={key} onClick={()=>setCategory(key)}>{label}</button>)}</div>}
    <div className="lgc-detail-scroll">
      {kind==='latest'?results.map(r=><article key={r.key}><div className="lgc-detail-meta"><Badge>{r.label}</Badge>{r.earlierGoal&&<Badge tone="warning">Earlier Goal</Badge>}{r.at&&<time>{new Date(r.at).toLocaleString()}</time>}</div>{r.unscoped&&<small>本会话记录，未关联到具体情节；不代表正文已采用。</small>}<p>{r.detail||r.summary}</p>{r.goal&&<small>产出时的目标：{r.goal}</small>}</article>):<>
        {state.loading?<p>正在读取关联资料…</p>:state.error?<p role="alert">{state.error}</p>:!state.rows.length?<p>此情节尚未关联{literaryKinds[category]}资料，Main 可根据大纲与已有记录补充关联。</p>:state.rows.map(r=><article key={r.id}>{r.unavailable?<p>关联记录不可用或类型不匹配：{r.id}</p>:<>
          <div className="lgc-detail-meta"><b>{r.display?.title||r.title}</b><Badge tone={r.approval==='confirmed'?'success':'neutral'}>{r.approval==='confirmed'?'Confirmed':r.approval==='candidate'?'Candidate':r.approval}</Badge>{(r.freshness!=='current'||r.related_changed?.length>0)&&<Badge tone="warning">Needs Review</Badge>}</div>
          <p>{r.summary||r.payload.description||r.payload.question}</p>
          {r.type==='thread'&&<><p>进展：{{possible:'待验证',open:'推进中',resolved:'已解决',abandoned:'已放弃'}[r.payload.progress]??r.payload.progress}</p>{r.payload.planned_payoff&&<p>计划回收：{r.payload.planned_payoff}</p>}{r.payload.actual_payoff?.length>0&&<p>已关联 {r.payload.actual_payoff.length} 条回收记录</p>}</>}
          {r.evidence?.length>0&&<details><summary>原文依据 · {r.evidence.length}</summary>{r.evidence.map((e,i)=><blockquote key={i}>{e.quote}</blockquote>)}</details>}
        </>}</article>)}
        <p className="lgc-muted">仅显示本情节明确关联的 Story Data，关联不代表完整出场统计或正式采用。</p><button className="lgc-link" type="button" onClick={onRefresh}>Refresh Records</button>
      </>}
    </div>
  </dialog>
}

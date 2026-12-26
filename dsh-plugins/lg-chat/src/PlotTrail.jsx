import React, {useLayoutEffect, useRef, useState} from 'react'
import {ArrowUpRight, ChevronDown, PenLine, X} from 'lucide-react'
import {Badge} from '@/components/ui/badge-clean'
import {IconButton, statusNames} from './ui.jsx'

import {anchorLabel,driftLabel,touchesDraft} from './planning-drift.js'
import {PlotTrailFlow, TrailStop} from './PlotTrailFlow.jsx'

// Keep the title and its event preview together when reopening a beat.
// Move only this scroller and only far enough to expose the clipped lines.
function revealCurrent(preview) {
  const viewport = preview?.closest('.lgc-plot-scroll')
  if (!viewport?.clientHeight) return
  const bottom = preview.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom
  if (bottom > 0) viewport.scrollTop += Math.ceil(bottom)
}

function preview(note) {
  const event=note.match(/【(?:章内事件|核心事件|主要事件|本章内容|梗概)】\s*([^【\n]+)/u)?.[1]
  const line=(event??note).trim().split(/\n|【/u)[0].trim()
  // Never turn a disclaimer into an assertion about the manuscript.
  const provisional=/【(?:待核实|草案事件|假设|草案去向)】/.test(note)
  if(!line)return provisional?'待核实 · 查看章卡':''
  const sentence=line.match(/^.{1,48}?[。！？]/u)?.[0]??line
  return (provisional?'待核实 · ':'')+sentence
}

function PlotNote({beat,chapter,discuss,onClose,findings,trialRevision}) {
  const dialog=useRef(null)
  const [refs,setRefs]=useState('')
  const references=refs.trim().replace(/[，,]/gu,'、')
  const readable=!references||/^[1-9]\d*(?:\s*[-至]\s*[1-9]\d*)?(?:\s*、\s*[1-9]\d*(?:\s*[-至]\s*[1-9]\d*)?)*$/u.test(references)
  useLayoutEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  const name=chapter?'第 '+chapter.number+' 章 · '+chapter.title:beat.title
  const note=(chapter??beat).note
  const issues=chapter?findings.filter(x=>touchesDraft(x,chapter.number)):findings
  return <dialog ref={dialog} className="lgc-editor lgc-plot-detail lgc-note" aria-label={chapter?'章卡详情':'情节详情'}
    onCancel={e=>{e.preventDefault();onClose()}}>
    <header><b>{name}</b><IconButton label="关闭详情" onClick={onClose}><X/></IconButton></header>
    <div className="lgc-detail-scroll"><p>{note||'暂无说明'}</p>
      {issues.map((item,i)=><article key={i}>
        <Badge tone="warning">{item.character?'出场依据待核对':item.kind==='source'?'前文条件待核对':'原方案待核对'}</Badge>
        <p>{item.kind==='source'?'正文第 '+item.earlier+' 章第 '+item.paragraph+' 段':anchorLabel(item)} · {item.expected}</p>
        <small>{driftLabel(item)}</small>
      </article>)}
    </div>
    {chapter?.number>1&&trialRevision!=null&&<label className="lgc-trial-refs">试写参考章（选填，最多 8 章）
      <input value={refs} maxLength={64} placeholder="不填只用章卡，例 1、3-5" onChange={e=>setRefs(e.target.value)} aria-invalid={!readable}/>
    </label>}
    <footer>{chapter&&trialRevision!=null&&<button type="button" className="lgc-link" disabled={!readable} onClick={()=>{
      onClose()
      discuss('按第'+chapter.number+'章章卡试写并独立审读'+(references?'，参考第'+references+'章':'')+'。【工作板 v'+trialRevision+'】')
    }}>试写并审读<ArrowUpRight/></button>}
    <button type="button" className="lgc-link" aria-label={chapter?'讨论第 '+chapter.number+' 章 '+chapter.title:'讨论情节'}
      onClick={()=>{
        onClose()
        const check=issues.map(x=>(x.kind==='source'?'正文第 '+x.earlier+' 章第 '+x.paragraph+' 段':anchorLabel(x)+'原定')+'「'+x.expected+'」，'+driftLabel(x)+'。').join('')
        if(check){discuss('请核对'+name+'与已选方案的差异。'+check+'先说明影响，暂不修改章卡。');return}
        discuss(chapter?'请围绕情节「'+beat.title+'」中的'+name+'讨论：'+note+'。先读取面板并保留其他安排。'
          :'请围绕情节「'+beat.title+'」继续讨论：'+note+'。先读取工作面板，保持其他情节安排。')
      }}>{chapter?'讨论本章':'讨论情节'}<ArrowUpRight/></button></footer>
  </dialog>
}

function Chapters({beat, onDetail,findings}) {
  const [showAll, setShowAll] = useState(false)
  const chapters = beat.chapters
  const currentIndex = chapters.findIndex(chapter => chapter.status === 'current')
  const fold = chapters.length > 6
  const start = Math.max(0, Math.min(currentIndex - 2, chapters.length - 5))
  const visible = fold && !showAll ? chapters.slice(start, start + 5) : chapters
  return <>
    <ol className="lgc-chapters" aria-label={beat.title + '的章节'}>
      {visible.map(chapter => {
        const current = chapter.status === 'current'
        const name = '第 ' + chapter.number + ' 章 · ' + chapter.title
        const summary=current&&chapter.note&&preview(chapter.note)
        return <li key={chapter.id} data-state={chapter.status}>
          <button className="lgc-chapter" type="button" aria-haspopup="dialog" onClick={()=>onDetail(chapter.id)}
            aria-label={name + '，' + statusNames[chapter.status]} aria-current={current ? 'step' : undefined}>
              <TrailStop id={chapter.id} state={chapter.status} level="chapter"/>
              <span className="lgc-chapter-num">第 {chapter.number} 章</span>
              <span className="lgc-chapter-title" title={chapter.title}>{chapter.title}</span>
              {findings.some(x=>chapter.number>=x.from&&chapter.number<=x.to)&&<Badge tone="warning">核对</Badge>}
              {current && <span className="lgc-trail-here">当前</span>}
              {chapter.status === 'needs_author' && <span>待确认</span>}
          </button>
          {summary && <p className="lgc-chapter-preview" ref={revealCurrent}>{summary}</p>}
        </li>
      })}
    </ol>
    {fold && <button type="button" className="lgc-link lgc-show-chapters" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
      {showAll ? '收起章节列表' : '查看全部 ' + chapters.length + ' 章'}
    </button>}
  </>
}

function PlotStep({beat, defaultOpen, discuss,comparison,trialRevision}) {
  const [open, setOpen] = useState(defaultOpen)
  const [detail,setDetail]=useState(null)
  const current = beat.status === 'current'
  const chapters = beat.chapters
  const completed = chapters.filter(chapter => chapter.status === 'completed').length
  const first=chapters[0]?.number,last=chapters.at(-1)?.number
  const span=chapters.length>1&&last-first+1===chapters.length?first+'–'+last+' 章':''
  const selected=chapters.find(ch=>ch.id===detail)
  const findings=comparison?.findings.filter(x=>chapters.some(c=>c.number>=x.from&&c.number<=x.to))??[]
  return <li data-state={beat.status}>
    <button className="lgc-beat" type="button" aria-expanded={open} aria-current={current ? 'step' : undefined}
      aria-label={beat.title + '，' + statusNames[beat.status]} onClick={() => setOpen(!open)}>
      <TrailStop id={beat.id} state={beat.status}/>
      <span className="lgc-beat-title">{beat.title}</span>
      {span&&<small className="lgc-beat-range">{span}</small>}
      {findings.length>0&&<Badge tone="warning">{findings.length} 待核对</Badge>}
      {current && <Badge tone="info">当前</Badge>}
      {beat.status === 'needs_author' && <Badge tone="warning">待确认</Badge>}
      <ChevronDown className="lgc-disclosure" aria-hidden="true"/>
    </button>
    {open && <div className="lgc-branch">
      <div className="lgc-branch-head">
        {chapters.length>0?<span className="lgc-chapter-count">已完成 {completed} / {chapters.length} 章</span>
          :<span className="lgc-beat-note">{preview(beat.note||'')}</span>}
        <button className="lgc-link" type="button" aria-haspopup="dialog" onClick={()=>setDetail(true)}>情节详情</button>
      </div>
      {chapters.length>0&&<Chapters beat={beat} findings={findings} onDetail={setDetail}/>}
      {(selected||detail===true)&&<PlotNote beat={beat} findings={findings} chapter={selected} discuss={discuss} trialRevision={trialRevision} onClose={()=>setDetail(null)}/>}
    </div>}
  </li>
}

function DraftOutline({outline,drafted=0,review}){
  const cursor=outline[0].from+drafted
  return <ol className="lgc-draft-outline" aria-label="暂拟情节分段">
    {outline.map(s=><li key={s.from}>
      <div><small>{anchorLabel(s)}</small>
        {review?.findings.some(f=>touchesDraft(f,s.from,s.to))?<Badge tone="warning" dot>待确认</Badge>:
          s.to<cursor?<Badge>已拟</Badge>:!review&&s.from<=cursor&&<Badge tone="success" live>拟卡中</Badge>}
      </div>
      <details><summary>{s.title}</summary><p>{s.summary}</p></details>
    </li>)}
  </ol>
}

function DraftCards({draft,running,blocked}) {
  const {cards,total,next,outline=[]}=draft
  return <section className="lgc-saved-draft" aria-label="暂拟章卡">
    <div role="status">
      <Badge tone={running?'success':'warning'} live={running} dot={!running}>{running?'暂拟':'已暂停'}</Badge>
      <b>{cards.length} / {total} 张暂稿</b>
      <span>未写入工作板</span>
    </div>
    <p>{blocked?'本轮请求额度已用尽或已关闭':draft.action}{next&&!draft.action.startsWith('从第 ')?' · 下一批从第 '+next+' 章开始':''}</p>
    {cards.map(card=>{
      const plot=outline.find(p=>p.from===card.number)
      return <div key={card.number}>
        {plot&&<h3>{anchorLabel(plot)}　{plot.title}</h3>}
        <details><summary>第 {card.number} 章 · {card.title}</summary><p>{card.note}</p></details>
      </div>
    })}
  </section>
}

export function PlotTrail({beats, outline, drafted, draft, budgetBlocked, review, comparison, current, loading, enabled, source, legacy, onEdit, discuss, pane, compact, running,trialRevision}) {
  const scroll = useRef(null)
  const chapter = current?.chapters.find(item => item.status === 'current')
  useLayoutEffect(() => {
    const viewport = scroll.current
    const row = viewport?.querySelector('.lgc-chapter[aria-current]') ?? viewport?.querySelector('.lgc-beat[aria-current]')
    if (!row || !viewport.clientHeight) return
    const offset = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    if (offset < 0 || offset + row.offsetHeight > viewport.clientHeight)
      viewport.scrollTop += offset - viewport.clientHeight / 2
  }, [current?.id, chapter?.id, pane, compact, loading])
  const currentIndex = beats.findIndex(beat => beat.id === current?.id)
  const previous = beats[currentIndex - 1]
  const nextPlot = beats[currentIndex + 1]
  const completed = beats.filter(beat => beat.status === 'completed').length
  return <section className="lgc-plot lgc-card" aria-label="情节与章节规划">
    <header><h2>情节进度</h2><span className="lgc-plot-count">{!loading && beats.length > 0 && <>已完成 <Badge>{completed} / {beats.length}</Badge> 个情节</>}</span>
      <IconButton label="编辑情节计划" disabled={!enabled} onClick={onEdit}><PenLine/></IconButton>
    </header>
    <div className="lgc-plot-scroll" ref={scroll}>
      {!loading&&draft&&<DraftCards draft={draft} running={running} blocked={budgetBlocked}/>}
      {loading ? <p className="lgc-empty">正在读取计划…</p> : beats.length ? <PlotTrailFlow outline={beats} running={running}><ol className="lgc-timeline" aria-label="情节顺序">
        {beats.map((beat,i) => <PlotStep key={beat.id + ':' + (beat.status === 'current')} beat={beat}
          defaultOpen={current ? beat.id === current.id : i === 0} comparison={comparison} discuss={discuss} trialRevision={trialRevision}/>)}
      </ol></PlotTrailFlow> : draft ? null : outline?.length ? <DraftOutline outline={outline} drafted={drafted} review={review}/> : <div className="lgc-empty"><p>尚无情节规划</p><button className="lgc-link" disabled={!enabled} onClick={onEdit}>添加情节计划</button></div>}
      {source && <p className="lgc-migration">规划来源 · {source}</p>}
      {legacy && <p className="lgc-migration">旧版单层计划，可在编辑器中整理章节。</p>}
    </div>
    {currentIndex >= 0 ? <footer className="lgc-plot-neighbors" aria-label="当前情节的大纲衔接" title="工作草稿 · 由作者决定正式采纳">
      <div><small>前一情节</small><span title={previous?.title}>{previous?.title ?? '大纲起点'}</span></div>
      <div><small>后一情节</small><span title={nextPlot?.title}>{nextPlot?.title ?? '暂无后续规划'}</span></div>
    </footer> : <footer>工作草稿 · 由作者决定正式采纳</footer>}
  </section>
}

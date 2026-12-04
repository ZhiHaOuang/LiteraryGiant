import React,{useMemo,useState} from 'react'
import {bytes,PanelHeader} from './usage-card.jsx'
import {categories,sumParts} from './space-categories.js'

const number=new Intl.NumberFormat('en-US')
const pageSize=12
const manuscriptColor=categories.find(category=>category.key==='manuscript').color

// Two equally spaced, whole-word intervals on the same scale for every page.
function wordAxis(chapters){
  const peak=chapters.reduce((maximum,chapter)=>Math.max(maximum,chapter.words),0)
  if(!peak)return [0]
  const half=Math.max(1,peak/2),base=10**Math.floor(Math.log10(half))
  const increment=Math.max(1,base/2),step=Math.ceil(half/increment)*increment
  return [2*step,step,0]
}

function ChapterPlot({data}){
  const {chapters,words}=data
  const [selectedId,setSelectedId]=useState(null)
  const index=Math.max(0,chapters.findIndex(chapter=>chapter.id===selectedId))
  const start=index-index%pageSize,visible=chapters.slice(start,start+pageSize),selected=chapters[index]
  const ticks=useMemo(()=>wordAxis(chapters),[chapters])
  const ranges=useMemo(()=>Array.from({length:Math.ceil(chapters.length/pageSize)},(_,page)=>{
    const first=page*pageSize,last=Math.min(first+pageSize,chapters.length)
    return <option key={first} value={first}>{number.format(first+1)}{first+1<last?'–'+number.format(last):''}</option>
  }),[chapters.length])

  function moveFocus(event,i){
    const keys={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:visible.length-1}
    if(!Object.hasOwn(keys,event.key))return
    event.preventDefault()
    const next=Math.max(0,Math.min(visible.length-1,keys[event.key]))
    event.currentTarget.parentElement.children[next]?.focus()
  }
  return <>
    <dl className="lg-book-stats">
      <div><dt>Manuscript Words</dt><dd>{number.format(words)}</dd></div>
      <div><dt>Chapters</dt><dd>{number.format(chapters.length)}</dd></div>
      <div><dt>Avg. per Chapter</dt><dd>{chapters.length?number.format(Math.round(words/chapters.length)):'—'}</dd></div>
    </dl>
    {!selected?<p className="lg-book-notice">No chapters in this book yet.</p>:<>
      <div className="lg-book-chart" role="group" aria-label="Chapter word counts" style={{'--book-manuscript':manuscriptColor}}>
        <div className="lg-book-y" aria-hidden="true">{ticks.map(tick=><span key={tick}>{number.format(tick)}</span>)}</div>
        <div className="lg-book-plot">
          <div className="lg-book-gridlines" aria-hidden="true">{ticks.map(tick=><i key={tick} style={{bottom:(tick/(ticks[0]||1)*100)+'%'}}/>)}</div>
          <div className="lg-book-bars" style={{'--book-columns':Math.min(pageSize,chapters.length)}}>
            {visible.map((chapter,i)=><button type="button" key={chapter.id} aria-pressed={chapter.id===selected.id}
              aria-label={'Chapter '+(start+i+1)+', '+chapter.title+', '+number.format(chapter.words)+(chapter.words===1?' word':' words')}
              onKeyDown={e=>moveFocus(e,i)} onFocus={()=>setSelectedId(chapter.id)} onPointerEnter={e=>{if(e.pointerType==='mouse')setSelectedId(chapter.id)}}
              onClick={()=>setSelectedId(chapter.id)}>
              <i aria-hidden="true" data-empty={!chapter.words} style={{height:(chapter.words/(ticks[0]||1)*100)+'%'}}/>
              <small aria-hidden="true">{start+i+1}</small>
            </button>)}
          </div>
        </div>
      </div>
      <div className="lg-book-selected">
        <span>{selected.title||('Chapter '+(index+1))}</span>
        <strong>{number.format(selected.words)} <small>{selected.words===1?'word':'words'}</small></strong>
      </div>
      {chapters.length>pageSize&&<div className="lg-book-pages">
        <label>Chapters <select aria-label="Chapter range" value={start} onChange={e=>setSelectedId(chapters[Number(e.target.value)].id)}>{ranges}</select> of {number.format(chapters.length)}</label>
        <div><button type="button" aria-label="Previous chapters" disabled={!start} onClick={()=>setSelectedId(chapters[start-pageSize].id)}>‹</button>
          <button type="button" aria-label="Next chapters" disabled={start+pageSize>=chapters.length} onClick={()=>setSelectedId(chapters[start+pageSize].id)}>›</button></div>
      </div>}
    </>}
  </>
}

function FolderUsage({measurement}){
  const {files,parts}=measurement,total=sumParts(parts)
  const used=categories.filter(c=>parts[c.key]>0).sort((a,b)=>parts[b.key]-parts[a.key])
  return <>
    <div className="lg-book-size"><strong title={number.format(total)+' bytes'}>{bytes(total)}</strong>
      <small>{number.format(files)} {files===1?'file':'files'}</small></div>
    {used.length>0?<>
      <div className="lg-book-stack" aria-hidden="true">{used.map(c=><i key={c.key} style={{flexGrow:parts[c.key],background:c.color}}/>)}</div>
      <ul className="lg-book-breakdown" aria-label="Storage by category">{used.map(c=>
        <li key={c.key}><i aria-hidden="true" style={{background:c.color}}/><span>{c.label}</span>
          <b title={number.format(parts[c.key])+' bytes'}>{bytes(parts[c.key])}</b></li>)}</ul>
    </>:<p className="lg-book-notice">No stored bytes in this folder.</p>}
  </>
}

export function BookMetrics({chapters,storage,path}){
  const measured=storage.value?.byBook?.find(book=>book.path===path)
  return <div className="lg-book-metrics">
    <section className="lg-space-card" aria-label="Words per Chapter"><PanelHeader title="Words per Chapter" trend/>
      {chapters.value?<ChapterPlot data={chapters.value}/>:<p className="lg-book-notice" role={chapters.error?'alert':'status'}>{chapters.error||'Reading chapters…'}</p>}
    </section>
    <section className="lg-space-card" aria-label="Book Storage"><PanelHeader title="Book Storage"/>
      {measured?<FolderUsage measurement={measured}/>:<p className="lg-book-notice" role={storage.error?'alert':'status'}>
        {storage.error||(storage.value?'Storage measurement unavailable for this book.':'Measuring book folders…')}</p>}
    </section>
  </div>
}

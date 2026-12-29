import React,{useMemo,useState} from 'react'
import {storySectionLabels} from '../../lg-books/src/story-data/labels.js'
import {bytes,Modes,PanelHeader} from './usage-card.jsx'
import {beliefTopic,beliefTopicIssue} from './registration.js'
import {BeliefBasis,BeliefIndex,BeliefStatement,RecordLocation} from './registration-value.jsx'
import {useInventory} from './use-inventory.js'
import {categories,sumParts} from './space-categories.js'

const number=new Intl.NumberFormat('en-US')
const pageSize=12
const measureLink=count=>number.format(count)+' linked '+(count===1?'record':'records')
const measureMain=count=>number.format(count)+' Main '+(count===1?'entry':'entries')
const barColor={words:categories.find(c=>c.key==='manuscript').color,records:categories.find(c=>c.key==='archives').color,
  mainEntries:categories.find(c=>c.key==='main').color}

// Two equally spaced, whole-number intervals on the same scale for every page.
function chapterAxis(chapters,metric){
  const peak=chapters.reduce((maximum,chapter)=>Math.max(maximum,chapter[metric]),0)
  if(!peak)return [0]
  const half=Math.max(1,peak/2),base=10**Math.floor(Math.log10(half))
  const increment=Math.max(1,base/2),step=Math.ceil(half/increment)*increment
  return [2*step,step,0]
}

// Keep the chart's complete chapter order. Jump straight to the exceptions
// without creating a button for every unwritten chapter in a long plan.
function ChapterGaps({indices,label,selected,choose}){
  if(!indices.length)return null
  const page=5,position=indices.findIndex(i=>i>=selected)
  const start=Math.floor((position<0?indices.length-1:position)/page)*page
  return <div role="group" aria-label={label+' by chapter'} className="lg-chapter-gaps">
    <span>{label}{indices.length>page?' ('+number.format(indices.length)+')':''}</span>
    <div>
      {indices.length>page&&<button type="button" disabled={!start} aria-label={'Earlier chapters · '+label}
        onClick={()=>choose(indices[start-page])}>‹</button>}
      {indices.slice(start,start+page).map(i=><button key={i} type="button" aria-pressed={i===selected}
        aria-label={'Go to chapter '+(i+1)+', '+label} onClick={()=>choose(i)}>{i+1}</button>)}
      {indices.length>page&&<button type="button" disabled={start+page>=indices.length} aria-label={'Later chapters · '+label}
        onClick={()=>choose(indices[start+page])}>›</button>}
    </div>
  </div>
}

function SourceValue({label,value,belief}){
  return <div>
    <b>{label}</b>
    {value.pending?<span>独审待核</span>:<>
      {belief?<span><BeliefStatement value={value}/> · {value.method}</span>:<span>{value.value??'已撤下'}</span>}
      <RecordLocation chapters={value.chapters} sources={value.sourcePositions}/>
      {belief&&<BeliefBasis proof={value} value={value}/>}
    </>}
  </div>
}

function EarlierPage({path,groups,chapter,number}){
  const [offset,move]=useState(0)
  const {value,error}=useInventory('earlier',path,{chapter,number,offset})
  if(error)return <p role="alert">{error}</p>
  if(!value)return <p role="status">Checking earlier sources…</p>
  const skill=groups.get('core@2.ability')?.facets.find(f=>f.id==='skill')
  return <>
    {value.items.map((item,i)=>{
      const belief=item.facet==='knowledge'
      const subject=belief?item.target+(item.targetAmbiguous?'（同名待辨）':''):item.name
      const conditional=belief&&[item.current,item.previous].filter(v=>!v.pending)
        .map(v=>({...v,topic:item.topic})).find(beliefTopicIssue)
      const attribute=belief?(conditional?beliefTopic(conditional):item.topic):
        skill?.shape?.members?.find(m=>m.id===item.member)?.label??item.member
      return <article lang="zh" key={i}>
        <strong>{item.title} · {subject} · {attribute}</strong>
        <div className="lg-source-pair">
          <SourceValue label={'旧版 v'+item.previous.revision} value={item.previous} belief={belief}/>
          <SourceValue label="当前" value={item.current} belief={belief}/>
        </div>
        {conditional&&<BeliefIndex value={conditional}/>}
      </article>
    })}
    {value.limited&&<p>Showing the six most recent changes per field linked to this chapter.</p>}
    {!value.items.length&&<p>{offset||value.next?'No matches on this page.':'No verified earlier changes linked here.'}</p>}
    {(offset>0||value.next!=null)&&<div className="lg-book-pages">
      <button type="button" disabled={!offset} onClick={()=>move(offset-8)}>Previous results</button>
      <button type="button" disabled={value.next==null} onClick={()=>move(value.next)}>More results</button>
    </div>}
  </>
}

function EarlierSources({number,...props}){
  const [open,setOpen]=useState(false)
  return <details className="lg-earlier-sources" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Earlier skills &amp; beliefs · Ch. {number}</summary>
    {open&&<EarlierPage number={number} {...props}/>}
  </details>
}

function ChapterPlot({data,metric,onRecords,recordCount,history}){
  const {words,sectionTotals}=data
  const [category,selectCategory]=useState('')
  const section=metric!=='words'&&sectionTotals?.[category]?category:''
  const chapters=useMemo(()=>section?data.chapters.map(c=>({...c,
    records:c.bySection?.[section]?.records??0,mainEntries:c.bySection?.[section]?.mainEntries??0
  })):data.chapters,[data,section])
  const [selectedId,setSelectedId]=useState(null)
  const index=Math.max(0,chapters.findIndex(chapter=>chapter.id===selectedId))
  const start=index-index%pageSize,visible=chapters.slice(start,start+pageSize),selected=chapters[index]
  const byRecord=metric!=='words',byMain=metric==='mainEntries'
  const ticks=useMemo(()=>chapterAxis(chapters,metric),[chapters,metric])
  const cited=byRecord?chapters.filter(c=>c[metric]>0).length:0
  const gaps=useMemo(()=>{
    const zero=[],unavailable=[],withoutMain=[],withoutExtracts=[]
    chapters.forEach((c,i)=>{
      if(c.source==='unavailable')unavailable.push(i)
      else if(c.words===0)zero.push(i)
      // These are links to the latest records, not a checklist for promotion.
      // An earlier version may still cite chapters without current Main links.
      if(c.records>0&&c.mainEntries===0)withoutMain.push(i)
      if(c.records===0&&c.words>0&&c.source!=='unavailable')withoutExtracts.push(i)
    })
    return {zero,unavailable,withoutMain,withoutExtracts,written:chapters.length-zero.length-unavailable.length}
  },[chapters])
  const jump=i=>setSelectedId(chapters[i].id)
  const measure=c=>byMain?measureMain(c.mainEntries):byRecord?measureLink(c.records):c.source==='unavailable'?'Text unavailable':number.format(c.words)+(c.words===1?' word':' words')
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
    <div className="lg-chapter-summary">
    <dl className="lg-book-stats">
      {byRecord?<>
        <div><dt>{byMain?'Main Entries':'Extracted Records'}</dt><dd>{number.format(section?sectionTotals[section][metric]:recordCount)}</dd></div>
        <div><dt>Chapters cited</dt><dd>{number.format(cited)}</dd></div>
        <div><dt>Without links</dt><dd>{number.format(chapters.length-cited)}</dd></div>
      </>:<>
      <div><dt>Manuscript Words</dt><dd>{number.format(words)}</dd></div>
      <div><dt>Chapters</dt><dd>{number.format(chapters.length)}</dd></div>
      <div><dt>{gaps.written===chapters.length?'Avg. per Chapter':'Avg. with text'}</dt><dd>{gaps.written?number.format(Math.round(words/gaps.written)):'—'}</dd></div>
      {data.acceptedWords!=null&&<div><dt>Accepted Words</dt><dd>{number.format(data.acceptedWords)}</dd></div>}
      </>}
    </dl>
    {byRecord&&sectionTotals&&<select className="lg-chapter-section" aria-label="Chapter section" value={section}
      onChange={e=>selectCategory(e.target.value)}>
      <option value="">All sections</option>
      {Object.entries(storySectionLabels).map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select>}
    </div>
    {byMain&&<ChapterGaps indices={gaps.withoutMain} label="Extracted, no Main link" selected={index} choose={jump}/>}
    {metric==='records'&&<ChapterGaps indices={gaps.withoutExtracts} label="Text, no extraction link" selected={index} choose={jump}/>}
    {!byRecord&&<>
      <ChapterGaps indices={gaps.zero} label="0 words" selected={index} choose={jump}/>
      <ChapterGaps indices={gaps.unavailable} label="Unavailable" selected={index} choose={jump}/>
    </>}
    {!selected?<p className="lg-book-notice">No chapters in this book yet.</p>:<>
      <div className="lg-book-chart" role="group" aria-label={byMain?'Main entries by chapter':byRecord?'Linked records by chapter':'Chapter word counts'} style={{'--book-series':barColor[metric]}}>
        <div className="lg-book-y" aria-hidden="true">{ticks.map(tick=><span key={tick}>{number.format(tick)}</span>)}</div>
        <div className="lg-book-plot">
          <div className="lg-book-gridlines" aria-hidden="true">{ticks.map(tick=><i key={tick} style={{bottom:(tick/(ticks[0]||1)*100)+'%'}}/>)}</div>
          <div className="lg-book-bars" style={{'--book-columns':Math.min(pageSize,chapters.length)}}>
            {visible.map((chapter,i)=><button type="button" key={chapter.id} aria-pressed={chapter.id===selected.id}
              aria-label={'Chapter '+(start+i+1)+', '+chapter.title+', '+measure(chapter)}
              onKeyDown={e=>moveFocus(e,i)} onFocus={()=>setSelectedId(chapter.id)}
              onPointerMove={e=>{
                // A scroll or range change can put another bar under a stationary pointer.
                if(e.pointerType==='mouse'&&(e.movementX||e.movementY))setSelectedId(chapter.id)
              }}
              onClick={()=>setSelectedId(chapter.id)}>
              <i aria-hidden="true" data-empty={!chapter[metric]} style={{height:(chapter[metric]/(ticks[0]||1)*100)+'%'}}/>
              <small aria-hidden="true">{start+i+1}</small>
            </button>)}
          </div>
        </div>
      </div>
      <div className="lg-book-selected">
        <span>{selected.title||('Chapter '+(index+1))}</span>
        <strong>{measure(selected)}</strong>
      </div>
      {selected.source&&<div className="lg-chapter-meta">
        {byRecord&&selected.source!=='unavailable'&&<span>{number.format(selected.words)} {selected.words===1?'word':'words'}</span>}
        {selected.source==='unavailable'?byRecord&&<span>Text unavailable</span>:selected.words>0&&<span>{selected.source==='scenes'?'Scene text':'Chapter text'}</span>}
        {selected.state&&<span>{selected.state}</span>}
        {selected.source==='chapter'&&selected.version!=null&&<span>v{selected.version}</span>}
        {!!selected.pendingVersions&&<span>{number.format(selected.pendingVersions)} pending</span>}
        {selected.mainEntries>0&&<button type="button" onClick={()=>onRecords(selected.id,'book',section||undefined)}>
          {byMain?'View Main':measureMain(selected.mainEntries)} ↓</button>}
        {selected.records>0&&<button type="button" onClick={()=>onRecords(selected.id,'extracted',section||undefined)}>
          {metric==='records'?'View records':measureLink(selected.records)} ↓</button>}
        {!byRecord&&!selected.records&&!selected.mainEntries&&<span>No linked records</span>}
      </div>}
      {chapters.length>pageSize&&<div className="lg-book-pages">
        <label>Chapters <select aria-label="Chapter range" value={start} onChange={e=>setSelectedId(chapters[Number(e.target.value)].id)}>{ranges}</select> of {number.format(chapters.length)}</label>
        <div><button type="button" aria-label="Previous chapters" disabled={!start} onClick={()=>setSelectedId(chapters[start-pageSize].id)}>‹</button>
          <button type="button" aria-label="Next chapters" disabled={start+pageSize>=chapters.length} onClick={()=>setSelectedId(chapters[start+pageSize].id)}>›</button></div>
      </div>}
      {byMain&&(!section||section==='people')&&data.earlier&&history&&selected.words>0&&selected.source!=='unavailable'&&
        <EarlierSources key={JSON.stringify([history.path,history.refresh,index,selected.id])}
          path={history.path} groups={history.groups} chapter={selected.id} number={index+1}/>}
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
          <small>{parts[c.key]/total<.001?'<0.1':number.format(Math.round(parts[c.key]/total*1000)/10)}%</small>
          <b title={number.format(parts[c.key])+' bytes'}>{bytes(parts[c.key])}</b></li>)}</ul>
    </>:<p className="lg-book-notice">No stored bytes in this folder.</p>}
  </>
}

export function ChapterMetrics({chapters,onRecords,recordCount,mainCount,history}){
  const [view,setView]=useState('words')
  const available=chapters.value?.chapters.length>0&&chapters.value.chapters.every(c=>Number.isSafeInteger(c.records))
  const hasMain=available&&Number.isSafeInteger(mainCount)&&chapters.value.chapters.every(c=>Number.isSafeInteger(c.mainEntries))
  const metric=available&&(hasMain||view!=='mainEntries')?view:'words'
  const title=metric==='mainEntries'?'Main per Chapter':metric==='records'?'Records per Chapter':'Words per Chapter'
  const modes=hasMain?[['words','Words'],['mainEntries','Main'],['records','Extracted']]:[['words','Words'],['records','Records']]
  return <section className="lg-space-card lg-chapter-card" aria-label={title}>
      <PanelHeader title={title} trend>
        {available&&<Modes name="Chapter metric" items={modes} value={metric} onChange={setView}/>}
      </PanelHeader>
      {chapters.value?<ChapterPlot data={chapters.value} history={history} metric={metric} recordCount={metric==='mainEntries'?mainCount:recordCount} onRecords={onRecords}/>:<p className="lg-book-notice" role={chapters.error?'alert':'status'}>{chapters.error||'Reading chapters…'}</p>}
    </section>
}

export function BookStorage({storage,path}){
  const measured=storage.value?.byBook?.find(book=>book.path===path)
  return <section className="lg-space-card lg-storage-card" aria-label="Book Storage"><PanelHeader title="Book Storage"/>
      {measured?<FolderUsage measurement={measured}/>:<p className="lg-book-notice" role={storage.error?'alert':'status'}>
        {storage.error||(storage.value?'Storage measurement unavailable for this book.':'Measuring book folders…')}</p>}
    </section>
}

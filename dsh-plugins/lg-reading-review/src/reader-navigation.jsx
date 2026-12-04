import React, {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowDownToLine,ArrowLeft,ArrowUpToLine,BookOpen,Bookmark,BookmarkPlus,ChevronLeft,ChevronRight,Search,X} from 'lucide-react'
import {passageMatches} from './reading-search.js'
import {readLocal,writeLocal,selectedPassage} from './review-text.js'
import {rangeForPassage} from './passage-highlights.js'

export function capturePlace(scene,data,hit) {
  const viewport=scene.querySelector('.lgrv-scroll-paper'),prose=viewport.querySelector('.lgrv-prose')
  const area=viewport.getBoundingClientRect(),paras=[...prose.children]
  const selected=selectedPassage(prose,data.selected.content)
  const paragraph=paras.find(p=>p.getBoundingClientRect().bottom>area.top+2)
  const found=hit?.quote && rangeForPassage(prose,hit.start,hit.end)?.getBoundingClientRect()
  const matchVisible=found && found.bottom>area.top && found.top<area.bottom
  let start=selected?.start ?? (matchVisible?hit.start:Number(paragraph?.dataset.textStart ?? 0))
  if(!selected && !matchVisible && paragraph && paragraph.getBoundingClientRect().top<area.top) {
    const caret=prose.ownerDocument.caretRangeFromPoint(paragraph.getBoundingClientRect().left+2,area.top+8)
    if(caret && paragraph.contains(caret.startContainer)){
      const prefix=caret.cloneRange()
      prefix.selectNodeContents(paragraph);prefix.setEnd(caret.startContainer,caret.startOffset)
      start+=prefix.toString().length
    }
  }
  const max=viewport.scrollHeight-viewport.clientHeight
  return {document:data.document.id,version:data.selected.id,
    title:data.document.title,start,excerpt:data.selected.content.slice(start,start+46),ratio:max>0?viewport.scrollTop/max:0}
}

export function revealPlace(viewport,prose,place) {
  if(place.restore){viewport.scrollTop=place.ratio*(viewport.scrollHeight-viewport.clientHeight);return}
  const range=rangeForPassage(prose,place.start,place.end ?? place.start+1)
  const rect=range?.getClientRects()[0]
  if(rect) viewport.scrollTop+=rect.top-viewport.getBoundingClientRect().top-Math.min(60,viewport.clientHeight*.2)
  else viewport.scrollTop=(place.ratio ?? 0)*(viewport.scrollHeight-viewport.clientHeight)
}

export function useBookmarks(path) {
  const [,refresh]=useState(0),key='lg.reading.bookmarks.'+path
  const reload=()=>refresh(n=>n+1)
  useEffect(()=>{
    const sync=e=>{if(e.key===key)reload()}
    window.addEventListener('storage',sync)
    window.addEventListener('lg-bookmarks-changed',reload)
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('lg-bookmarks-changed',reload)}
  },[key])
  const read=()=>{const value=readLocal(key,[]);return Array.isArray(value)?value:[]}
  const update=items=>{writeLocal(key,items);window.dispatchEvent(new Event('lg-bookmarks-changed'))}
  return {items:read(),add(place){
    const items=read(),id=[place.document,place.version,place.start].join(':')
    if(!items.some(b=>b.id===id))update([{...place,id},...items])
  },remove(id){update(read().filter(b=>b.id!==id))}}
}

export function BookmarkList({bookmarks,jump,disabled}) {
  return <div className="lgrv-bookmarks">
    {bookmarks.items.map(b=><div key={b.id}><button type="button" disabled={disabled} onClick={()=>jump(b)}>
      <strong>{b.title}</strong><span>{b.excerpt}</span></button>
      <button type="button" disabled={disabled} aria-label={'Remove bookmark: '+b.title} onClick={()=>bookmarks.remove(b.id)}><X size={13}/></button></div>)}
    {!bookmarks.items.length && <p className="lgrv-empty">No bookmarks.</p>}
  </div>
}

export function ChapterNavigation({chapters,index,onChapter,disabled}) {
  const chapter=chapters[index]
  if(!chapter)return null
  return <div className="lgrv-setting lgrv-chapter-nav" role="group" aria-label="Chapter navigation">
    <span className="lgrv-setting-label">Chapter</span>
    <div className="lgrv-options">
      <span className="lgrv-chapter-number">{index+1} / {chapters.length}</span>
      <button type="button" title="Previous chapter" aria-label="Previous chapter" disabled={disabled || index===0}
        onClick={()=>onChapter(chapters[index-1].id)}><ChevronLeft size={14}/></button>
      <span className="lgrv-current-title" title={chapter.title}>{chapter.title}</span>
      <button type="button" title="Next chapter" aria-label="Next chapter" disabled={disabled || index===chapters.length-1}
        onClick={()=>onChapter(chapters[index+1].id)}><ChevronRight size={14}/></button>
    </div>
  </div>
}

export function ReadingPosition({percent,onSeek,disabled,inline=false}) {
  const unavailable=disabled || percent===null
  return <div className={inline?'lgrv-position lgrv-position-inline':'lgrv-position lgrv-position-toolbar lgrv-setting'} role="group" aria-label="Reading position">
    {!inline && <span className="lgrv-setting-label">Position</span>}
    <div className="lgrv-options">
      <button type="button" title="Chapter start" aria-label="Chapter start" disabled={unavailable} onClick={()=>onSeek(0)}><ArrowUpToLine size={13}/></button>
      <input type="range" min="0" max="100" step="1" value={percent ?? 100} disabled={unavailable}
        aria-label="Position in chapter" aria-valuetext={(percent ?? 100)+'%'} style={{'--position-progress':(percent ?? 100)+'%'}}
        onChange={event=>onSeek(event.target.valueAsNumber)}/>
      {!inline && <span className="lgrv-position-value">{percent ?? 100}%</span>}
      <button type="button" title="Chapter end" aria-label="Chapter end" disabled={unavailable} onClick={()=>onSeek(100)}><ArrowDownToLine size={13}/></button>
    </div>
  </div>
}

export function NavigationActions({scope,onScope,bookmarkCount,onBookmark,onBookmarks,back,disabled,children}) {
  return <>
    <div className="lgrv-setting lgrv-find-setting" role="group" aria-label="Find">
      <span className="lgrv-setting-label">Find</span><div className="lgrv-options">
        <button type="button" data-find-scope="chapter" title="Find in manuscript (⌘/Ctrl F)" aria-label="Find in manuscript"
          aria-pressed={scope==='chapter'} aria-expanded={!!scope} disabled={disabled}
          onClick={()=>onScope(scope==='chapter'?null:'chapter')}><Search size={13}/><span>Chapter</span></button>
        <button type="button" data-find-scope="book" title="Find in whole book" aria-label="Whole book"
          aria-pressed={scope==='book'} aria-expanded={!!scope} disabled={disabled}
          onClick={()=>onScope(scope==='book'?null:'book')}><BookOpen size={13}/><span>Book</span></button>
        {back && <button type="button" title="Return to reading position" aria-label="Return to reading position"
          disabled={disabled} onClick={back}><ArrowLeft size={13}/></button>}
      </div>
      {children}
    </div>
    <div className="lgrv-setting lgrv-bookmark-setting" role="group" aria-label="Bookmark">
      <span className="lgrv-setting-label">Bookmark</span><div className="lgrv-options">
        <button type="button" title="Bookmark this position" aria-label="Bookmark this position" disabled={disabled}
          onMouseDown={e=>e.preventDefault()} onClick={onBookmark}><BookmarkPlus size={13}/><span>Save</span></button>
        <button type="button" className="lgrv-saved-marks" title="View saved bookmarks" aria-label={'View saved bookmarks ('+bookmarkCount+')'} disabled={disabled}
          onClick={onBookmarks}><Bookmark size={13}/><span className="lgrv-bookmark-count">{bookmarkCount}</span></button>
      </div>
    </div>
  </>
}

// Chapter search is local. Book search pages through the registered book on demand.
export function FindPanel({book,data,scope,onScope,onJump,onClose,disabled}) {
  const [query,setQuery]=useState('')
  const [result,setResult]=useState({items:[],next:null}),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const field=useRef(null),pending=useRef(null)
  useLayoutEffect(()=>{field.current.focus()},[scope])
  async function search(cursor,append) {
    pending.current?.abort()
    const controller=new AbortController();pending.current=controller
    setBusy(true);setError('')
    try {
      let items,next
      if(scope==='chapter') {
        const hits=passageMatches(data.selected.content,query,cursor?.offset ?? 0)
        next=hits[40]?{offset:hits[40].start}:null
        items=hits.slice(0,40).map(hit=>({...hit,document:data.document.id,version:data.selected.id,title:data.document.title}))
      } else {
        const res=await fetch('api/lg/reading-find',{method:'POST',signal:controller.signal,headers:{'content-type':'application/json'},
          body:JSON.stringify({path:book.path,document:data.document.id,version:data.selected.id,query,cursor})})
        const payload=await res.json()
        if(!payload.ok)throw Error(payload.error || 'Search failed.')
        items=payload.value.items;next=payload.value.next
      }
      if(!controller.signal.aborted)setResult(old=>({items:append?[...old.items,...items]:items,next}))
    } catch(e){if(!controller.signal.aborted)setError(e.message)}
    finally{if(!controller.signal.aborted)setBusy(false)}
  }
  useEffect(()=>{
    setResult({items:[],next:null});setError('');setBusy(!!query.trim())
    const timer=query.trim()?setTimeout(()=>search(null,false),150):0
    return ()=>{clearTimeout(timer);pending.current?.abort()}
  },[book.path,data.document.id,data.selected.id,query,scope])
  return <section className="lgrv-find lgrv-popup" role="search" aria-label="Manuscript search" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose()}}}>
    <div className="lgrv-inline"><Search size={15}/><input ref={field} type="search" aria-label="Search manuscript text" placeholder="Find in manuscript…" maxLength={160} value={query} onChange={e=>setQuery(e.target.value)}/>
      <button title="Close search" aria-label="Close search" onClick={onClose}><X size={13}/></button></div>
    <div className="lgrv-options lgrv-find-scopes" role="group" aria-label="Search scope">
      <button type="button" aria-pressed={scope==='chapter'} onClick={()=>onScope('chapter')}>This chapter</button>
      <button type="button" aria-pressed={scope==='book'} onClick={()=>onScope('book')}>Whole book</button>
    </div>
    {error && <p role="alert">{error} <button onClick={()=>search(null,false)}>Retry</button></p>}
    {busy && <p role="status">Searching…</p>}
    {!busy && !error && query.trim() && !result.items.length && <p role="status">No matches.</p>}
    <div className="lgrv-find-results">{result.items.map(hit=><button key={hit.document+':'+hit.start} disabled={disabled} onClick={()=>onJump(hit)}>
      <strong>{hit.title}</strong><span>{hit.before}<b>{hit.quote}</b>{hit.after}</span></button>)}
      {result.next && <button disabled={busy} onClick={()=>search(result.next,true)}>More matches</button>}
    </div>
  </section>
}


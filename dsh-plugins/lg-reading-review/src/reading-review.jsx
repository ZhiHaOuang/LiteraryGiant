import React, { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { request } from '../../lg-review/src/api.js'
import { ReviewChapter, requestReadingNotes } from './review-chapter.jsx'
import {BookmarkList,ChapterNavigation,ReadingPosition,NavigationActions,FindPanel,capturePlace,useBookmarks} from './reader-navigation.jsx'
import { ReviewSettings } from './review-toolbar.jsx'
import { defaultType, readLocal, writeLocal } from './review-text.js'
import { mountElasticDivider } from './elastic-panel/ElasticPanelResizeEngine.js'
import { reducedMotion, watchMotion } from '../../shared/motion.js'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import styles from './reading-review.css'
import { receiptStatus } from './receipt-status.js'

// Keep unsaved work for the lifetime of this window, including when its reader page closes.
const versionDrafts=new Map()
const draftListeners=new Set()
function subscribeDrafts(listener) {
  draftListeners.add(listener)
  return ()=>draftListeners.delete(listener)
}

export const readingReviewTitle = 'Reading Review'

export function ReadingReview({pageChrome,initialTarget, lockPage, updatePage}) {
  const [books,setBooks] = useState([]), [book,setBook] = useState(null), [data,setData] = useState(null)
  const [busy,setBusy] = useState(true), [locked,setLocked] = useState(false), [error,setError] = useState('')
  const [query,setQuery] = useState(''), [mobileContents,setMobileContents] = useState(false)
  const [directoryCollapsed,setDirectoryCollapsed] = useState(()=>readLocal('lg.reading.directoryCollapsed',false))
  const directoryId=useId(), reviewPanelId=useId(), workarea=useRef(null)
  const root=useRef(null)
  const [findScope,setFindScope]=useState(null),[directory,setDirectory]=useState('chapters')
  const [place,setPlace]=useState(null),[origin,setOrigin]=useState(null)
  const [position,setPosition]=useState(null)
  function seekPosition(percent) {
    const viewport=workarea.current?.querySelector('.lgrv-scroll-paper')
    if(!viewport)return
    const distance=viewport.scrollHeight-viewport.clientHeight
    if(distance>0){
      viewport.scrollTop=distance*percent/100
      setPosition(Math.round(100*viewport.scrollTop/distance))
    }
  }
  const bookmarks=useBookmarks(book?.path)
  const hasChapter=!!data
  useLayoutEffect(()=>{
    if (!hasChapter) return
    const scene=workarea.current
    const options=()=>({label:'Review width',reducedMotion:reducedMotion(),onCommit:value=>writeLocal('lg.reading.split',value)})
    const divider=mountElasticDivider(scene,scene.querySelector('.lgrv-notes'),
      {...options(),startRatio:readLocal('lg.reading.split',.66)}, {min:.42,initial:.66,max:.74})
    const unwatch=watchMotion(()=>divider.update(options()))
    return ()=>{unwatch();divider.destroy()}
  },[hasChapter])
  const [showNotes,setShowNotes] = useState(()=>readLocal('lg.reading.showReview',true))
  useEffect(()=>writeLocal('lg.reading.showReview',showNotes),[showNotes])
  useEffect(()=>writeLocal('lg.reading.directoryCollapsed',directoryCollapsed),[directoryCollapsed])
  const [receipt,setReceipt] = useState(null)
  const [type,setType] = useState(() => ({...defaultType,...readLocal('lg.reading.type',{})}))
  const active = useRef(null), lastRequest = useRef(null), pageAPI = useRef(null)
  pageAPI.current = {lockPage,updatePage}
  const scopeKey=data && JSON.stringify([book.path,data.document.id,data.selected.id])
  const entry=useSyncExternalStore(subscribeDrafts,()=>versionDrafts.get(scopeKey))
  function updateDraft(patch) {
    const record={...versionDrafts.get(scopeKey),...patch}
    if (record.note || record.manuscript) versionDrafts.set(scopeKey,record)
    else versionDrafts.delete(scopeKey)
    for (const listener of draftListeners) listener()
  }
  function lock(value) {setLocked(value);pageAPI.current.lockPage?.(value)}
  async function open(target = {}, currentBook, saved = null) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    lastRequest.current = {target,currentBook,saved}
    const fetchData = input => request(input,controller.signal)
    setBusy(true); setError('')
    try {
      let path = target.path
      if (!currentBook && (!path || !books.length)) {
        const list = await fetchData({action:'list'})
        if (controller.signal.aborted) return
        setBooks(list)
        if (!path) {
          const saved = readLocal('lg.reading.book','')
          path = list.find(b => b.path === saved && !b.error)?.path ?? list.find(b => !b.error)?.path
        }
        if (!path) { setBook(null); setData(null); setReceipt(null); return }
      }
      const next = currentBook?.path === path ? currentBook : await fetchData({action:'read',path})
      const remembered = readLocal('lg.reading.chapter.'+path,null)
      const document = target.document ?? next.chapters.find(c => c.id===remembered)?.id ?? next.chapters[0]?.id
      const value = document ? await fetchData({action:'manuscript',path,document,version:target.version}) : null
      if (controller.signal.aborted) return
      let readingNotes = [], notesError = ''
      if (value) {
        try {
          readingNotes = await requestReadingNotes({path,document:value.document.id,version:value.selected.id},{action:'list'},controller.signal)
        } catch (e) { notesError = e.message }
      }
      if (controller.signal.aborted) return
      const nextChapter = value?.parts.find(c => c.kind==='chapter')?.id
      if (book?.path!==path) {setQuery('');setDirectory('chapters')}
      setFindScope(null)
      setPlace(target.place ?? null)
      if(!target.place || target.place.restore)setOrigin(null)
      if (book?.path!==path || nextChapter!==chapter?.id) setMobileContents(false)
      setBook(next); setData(value && {...value,readingNotes,notesError}); setReceipt(saved)
      writeLocal('lg.reading.book',path)
      if (nextChapter!=null) writeLocal('lg.reading.chapter.'+path,nextChapter)
    } catch(e) { if (!controller.signal.aborted) { setError(e.message); if (saved) setReceipt(saved) } }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }
  useEffect(() => {
    pageAPI.current.updatePage?.({title:readingReviewTitle})
    void open(initialTarget)
    return () => active.current?.abort()
  }, [initialTarget])
  useEffect(()=>{
    const controller=new AbortController()
    const refresh=async()=>{
      try {
        const list=await request({action:'list'},controller.signal)
        if(controller.signal.aborted)return
        setBooks(list)
        const current=list.find(item=>item.path===book?.path)
        // Update only metadata; preserve the current chapter and any unsaved edit.
        if(current) setBook(value=>({...value,name:current.name}))
      } catch(error){if(!controller.signal.aborted)setError(error.message)}
    }
    window.addEventListener('lg-books-changed',refresh)
    return()=>{controller.abort();window.removeEventListener('lg-books-changed',refresh)}
  },[book?.path])
  const chapters = book?.chapters ?? []
  const chapter = data?.parts.find(c => c.kind==='chapter')
  const index = chapters.findIndex(c => c.id===chapter?.id)
  const chapterRows = chapters.filter(c => c.title.toLowerCase().includes(query.trim().toLowerCase()))
  const changeChapter = id => {
    if (busy || id !== data?.document.id) void open({path:book.path,document:id},book)
  }
  const retry = () => {
    const {target,currentBook,saved} = lastRequest.current
    void open(target,currentBook,saved)
  }
  function closeTool(){
    setFindScope(null)
    const button=root.current?.querySelector('[data-find-scope="'+findScope+'"]')
    const trigger=button?.getClientRects().length?button:root.current?.querySelector('[data-find-scope="chapter"]')
    trigger?.focus({preventScroll:true})
  }
  useEffect(()=>{
    const el=root.current
    function shortcut(event) {
      if(!(event.metaKey || event.ctrlKey) || event.key.toLowerCase()!=='f' || event.altKey || !data || el.offsetWidth===0)return
      const doc=el.ownerDocument
      if(!el.contains(doc.activeElement) && [...doc.querySelectorAll('[data-lg-page]')].filter(node=>node.offsetWidth).length>1)return
      event.preventDefault();setFindScope(scope=>scope ?? 'chapter')
      el.querySelector('[aria-label="Search manuscript text"]')?.focus()
    }
    el.ownerDocument.addEventListener('keydown',shortcut)
    return ()=>el.ownerDocument.removeEventListener('keydown',shortcut)
  },[!!data])
  useEffect(()=>{
    if(!findScope)return
    const doc=root.current.ownerDocument
    const outside=e=>{if(!root.current.querySelector('.lgrv-find-setting')?.contains(e.target))setFindScope(null)}
    doc.addEventListener('pointerdown',outside)
    return ()=>doc.removeEventListener('pointerdown',outside)
  },[findScope])
  function jump(target){
    if(locked || busy)return
    if(!target.restore && !origin)setOrigin(capturePlace(workarea.current,data))
    setFindScope(null);setMobileContents(false)
    if(target.document===data.document.id && target.version===data.selected.id){
      setPlace({...target})
      if(target.restore)setOrigin(null)
    } else void open({path:book.path,document:target.document,version:target.version,place:target},book)
  }
  function showBookmarks(){
    setDirectory('bookmarks');setDirectoryCollapsed(false);setMobileContents(true);setFindScope(null)
  }
  const settings=<ReviewSettings books={books} book={book} onBook={path=>{if (busy || path!==book?.path) void open({path})}} data={data} disabled={locked}
    onVersion={version=>{if (busy || version!==data.selected.id) void open({path:book.path,document:data.document.id,version},book)}}>
    {data && <>
      <ChapterNavigation chapters={chapters} index={index} onChapter={changeChapter} disabled={busy||locked}/>
      <NavigationActions scope={findScope} onScope={setFindScope} bookmarkCount={bookmarks.items.length}
        onBookmark={()=>{bookmarks.add(capturePlace(workarea.current,data,place));showBookmarks()}} onBookmarks={showBookmarks}
        back={origin && (()=>jump({...origin,restore:true}))} disabled={busy||locked}>
        {findScope && <FindPanel book={book} data={data} scope={findScope} onScope={setFindScope} onJump={jump} onClose={closeTool} disabled={busy||locked}/>}
      </NavigationActions>
      <ReadingPosition percent={position} onSeek={seekPosition} disabled={busy||locked}/>
    </>}
  </ReviewSettings>
  return <main className="lgrv" ref={root}><style>{styles}</style><div className="lgrv-inner">
    {!pageChrome?.actions && <header className="lgrv-top"><h1>{readingReviewTitle}</h1></header>}
    {settings}
    {error && <p role="alert">{error} <button disabled={locked||busy} onClick={retry}>Reload</button></p>}
    {busy && !book && <p role="status">Loading book…</p>}
    {receipt && <p role="status">{receipt.action==='edit'?'Author edit saved':'Candidate saved'}. {receiptStatus(receipt)}</p>}
    {!busy && !book && !error && <p className="lgrv-empty">No books yet. Choose your Books folder in Global Dashboard.</p>}
    {book && <div className={'lgrv-grid'+(showNotes?'':' without-notes')+(mobileContents?' contents-open':'')+(directoryCollapsed?' directory-collapsed':'')} aria-busy={busy}>
      <section className="lgrv-contents lgrv-panel" aria-label="Table of Contents"><div className="lgrv-panel-head"><h2>Table of Contents <small>{chapters.length}</small></h2>
        <button type="button" className="lgrv-wide-toggle" aria-label={directoryCollapsed?'Expand Table of Contents':'Collapse Table of Contents'}
          title={directoryCollapsed?'Expand Table of Contents':'Collapse Table of Contents'} aria-controls={directoryId} aria-expanded={!directoryCollapsed}
          onClick={()=>setDirectoryCollapsed(!directoryCollapsed)}>{directoryCollapsed?<PanelLeftOpen size={15}/>:<PanelLeftClose size={15}/>}</button>
        <button type="button" className="lgrv-mobile-toggle" aria-controls={directoryId} aria-expanded={mobileContents} onClick={() => setMobileContents(!mobileContents)}>{mobileContents?'Collapse':'Expand'}</button></div>
        <div className="lgrv-directory" id={directoryId}>
          <div className="lgrv-options lgrv-directory-tabs">{['chapters','bookmarks'].map(tab=><button key={tab} aria-pressed={directory===tab}
            onClick={()=>setDirectory(tab)}>{tab==='chapters'?'Chapters':'Bookmarks'}</button>)}</div>
          {directory==='bookmarks'?<BookmarkList bookmarks={bookmarks} jump={jump} disabled={busy||locked}/>:<><input type="search" aria-label="Filter chapters" placeholder="Filter chapters…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <div className="lgrv-list">{chapterRows.map(c => <button key={c.id} disabled={locked} aria-current={c.id===chapter?.id?'page':undefined}
            onClick={() => changeChapter(c.id)}>{c.title}</button>)}
            {!chapterRows.length && <p className="lgrv-empty">{query?'No matching chapters.':'No chapters yet.'}</p>}</div></>}
        </div></section>
      {data && <div className="lgrv-workarea" ref={workarea}><ReviewChapter reviewPanelId={reviewPanelId} key={scopeKey} entry={entry} updateDraft={updateDraft}
        onType={value=>{setType(value);writeLocal('lg.reading.type',value)}}
        pageChrome={pageChrome} path={book.path} data={data} type={type} navigating={busy||locked} onLock={lock} showNotes={showNotes} onShowNotes={setShowNotes}
        chapterIndex={index} total={chapters.length} place={place}
        position={position} onPosition={setPosition} onSeek={seekPosition}
        onSaved={receipt=>open({path:book.path,document:data.document.id,version:receipt.version},book,receipt)}/></div>}
      {!busy && !data && <p className="lgrv-empty">This book has no chapters to review.</p>}
    </div>}
  </div></main>
}

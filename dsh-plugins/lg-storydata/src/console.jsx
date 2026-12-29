import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {BookOpen} from 'lucide-react'
import {baseRegistration} from './registration.js'
import {PanelHeader,UsageCard} from './usage-card.jsx'
import {BookUsage} from './book-records.jsx'
import {useInventory} from './use-inventory.js'
import {InformationProtocolPanel} from './character-protocol-panel.jsx'
import readerStyles from './book-records.css'
import css from './console.css'
import fieldStyles from './protocol-fields.css'
import chatStyles from './protocol-chat.css'
import conversationStyles from './styles.css'

import {storySectionLabels as sections} from '../../lg-books/src/story-data/labels.js'
const format=n=>n.toLocaleString('en-US')
export const panelTitle='Story Data'

function Metric({label,n,hint}){
  return <div><dt aria-description={hint}>{label}</dt><dd>{n==null?'—':format(n)}</dd></div>
}
function Overview({data,storage,registration,onApplied,onBook}){
  const metricsRef=useRef(null)
  const {books,totals}=data,readable=books.filter(b=>!b.error)
  const subjects=readable.flatMap(book=>book.subjects??[]),space=storage.value
  const archived=readable.filter(book=>book.archived).length
  return <>
    <div className="lg-data-overview-top">
      <dl ref={metricsRef} className="lg-data-metrics lg-data-kpis" aria-label="Overview Metrics">
        <Metric label="Books" n={readable.length} hint="Active and archived"/>
        <Metric label="Chapters" n={space?.chapters} hint="Across measured books"/>
        <Metric label="Active Books" n={readable.length-archived}/>
        <Metric label="Archived Books" n={archived}/>
        <Metric label="Book Files" n={space?.files} hint="Across measured books"/>
        <Metric label="Main Entries" n={totals.main} hint="Current reviewed entries"/>
        {Object.entries(sections).map(([key,title])=><Metric key={key} label={title}
          n={readable.every(b=>b.subjects)?subjects.filter(row=>row.section===key).reduce((sum,row)=>sum+row.count,0):null} hint="Distinct Main dossiers"/>)}
        <Metric label="Extracted Records" n={totals.records} hint="Current record versions"/>
      </dl>
      <UsageCard storage={storage} books={readable} onBook={onBook}/>
    </div>
    <InformationProtocolPanel metricsRef={metricsRef} registration={registration} onApplied={onApplied}/>
  </>
}

// Keep totals for visited books until the next bookshelf snapshot. One
// Main edit should not remeasure disk usage or open every other book.
function withUsage(shelf,updates) {
  if(!shelf||updates?.shelf!==shelf)return shelf
  const totals={...shelf.totals}
  const books=shelf.books.map(book=>{
    const counts=updates.books.get(book.path)
    if(!counts||book.error)return book
    totals.main+=counts.main-book.main
    totals.records+=counts.records-book.records
    return {...book,...counts}
  })
  return {...shelf,books,totals}
}

export function StoryDataConsole({page,pageChrome,updatePage}){
  const records=useRef(null)
  const [applied,setApplied]=useState(null)
  const [refresh,setRefresh]=useState(0),[path,setPath]=useState('')
  useEffect(()=>{
    if(page && page.title!==panelTitle)updatePage?.({title:panelTitle})
  },[page,updatePage])
  useEffect(()=>{
    const changed=()=>setRefresh(n=>n+1)
    window.addEventListener('lg-books-changed',changed)
    return()=>window.removeEventListener('lg-books-changed',changed)
  },[])
  const {value:shelf,error}=useInventory('overview',undefined,{locale:'zh',includeArchived:true},refresh)
  const [updates,setUpdates]=useState()
  const onUsage=useCallback((path,counts)=>setUpdates(last=>{
    const books=new Map(last?.shelf===shelf?last.books:[])
    books.set(path,counts)
    return {shelf,books}
  }),[shelf])
  const value=useMemo(()=>withUsage(shelf,updates),[shelf,updates])
  const storage=useInventory('storage',undefined,{},refresh)
  const registration=applied&&applied.revision>(value?.registration?.revision??-1)?applied:(value?.registration??baseRegistration)
  const books=value?.books.filter(b=>!b.error)??[],book=books.find(b=>b.path===path)??books.find(b=>!b.archived)??books[0]
  const refreshButton=<button type="button" className="lg-data-refresh" onClick={()=>setRefresh(n=>n+1)}>Refresh</button>
  return <main className="lg-data" aria-label={panelTitle} lang="en"><style>{css + fieldStyles + chatStyles + conversationStyles + readerStyles}</style><div className="lg-data-wrap">
    {pageChrome?.actions ? pageChrome.actions(refreshButton) : <header className="lg-data-title"><h1>{panelTitle}</h1>{refreshButton}</header>}
    {error?<p role="alert">{error}</p>:!value?<p role="status">Loading bookshelf…</p>:<>
      <Overview data={value} storage={storage} registration={registration} onApplied={setApplied} onBook={selected=>{
        setPath(selected)
        records.current.focus({preventScroll:true})
        records.current.scrollIntoView({block:'start'})
      }}/>
      <section className="lg-data-book-records" aria-label="Book Records" ref={records} tabIndex={-1}>
        <PanelHeader title="Book Records" icon={<BookOpen size={14} strokeWidth={1.6} aria-hidden="true"/>}>
          {book&&<label className="lg-data-picker">Book
            <select aria-label="Book" value={book.path} onChange={e=>setPath(e.target.value)}>
              {books.map(b=><option key={b.path} value={b.path}>{b.name}{b.archived?' (archived)':''}</option>)}
            </select>
          </label>}
        </PanelHeader>
        {value.books.some(b=>b.error)&&<p className="lg-book-unreadable" role="status">Unavailable · {value.books.filter(b=>b.error).map(b=>b.name||'Unknown book').join(' · ')}</p>}
        {book?<BookUsage onUsage={onUsage} registration={registration} key={book.path} book={book} protocol={value.protocol} storage={storage} refresh={refresh}/>
          :<p>No readable books on the bookshelf.</p>}
      </section>
    </>}
  </div></main>
}

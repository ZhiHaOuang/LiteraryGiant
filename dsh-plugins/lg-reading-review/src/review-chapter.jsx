import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListChecks, StickyNote } from 'lucide-react'
import { paragraphs, readLocal, writeLocal } from './review-text.js'
import { ReviewEdit } from './review-edit.jsx'
import { NoteSticker, StickerArt } from './review-sticker.jsx'
import { ReviewStack } from './ToastStack.jsx'
import { ReadingPosition, revealPlace } from './reader-navigation.jsx'
import { usePassageSelection } from './use-passage-selection.js'
import { useReviewDeck } from './review-deck.js'
import { ChoiceGroup, Typography } from './review-toolbar.jsx'
import { trackPassageHighlights } from './passage-highlights.js'
import { CheckSettings, ReviewChecks, useWritingChecks } from './review-checks.jsx'

export async function requestReadingNotes(scope, input, signal) {
  const response = await fetch('api/lg/reading-notes', { method: 'POST', signal,
    headers: {'content-type':'application/json'}, body: JSON.stringify({...scope,...input}) })
  const result = await response.json()
  if (!result.ok) throw Error(result.error || 'Could not load notes.')
  return result.value
}
const fonts = {
  serif: '"Songti SC","Noto Serif CJK SC",serif',
  sans: '"PingFang SC","Microsoft YaHei",sans-serif',
  kai: 'KaiTi,"Kaiti SC","STKaiti",serif',
}
const noteFilters = [['all','All notes'],['open','Open'],['done','Resolved']]
export function ReviewChapter({ reviewPanelId, pageChrome, path, data, type, onType, entry, updateDraft, navigating, onLock, showNotes, onShowNotes, chapterIndex, total, place, position, onPosition, onSeek, onSaved }) {
  const content = data.selected.content
  const scope = { path, document: data.document.id, version: data.selected.id }
  const positionKey = 'lg.reading.position.' + JSON.stringify([path,scope.document,scope.version])
  const [notes,setNotes] = useState(data.readingNotes), [ready,setReady] = useState(!data.notesError)
  const pendingNote=entry?.note, draft=pendingNote?.dismissed?null:pendingNote
  const setDraft=note=>updateDraft({note})
  const [selectionError,setSelectionError]=useState('')
  const focusComposer=useRef(false)
  const [active,setActive] = useState(''), [filter,setFilter] = useState('all')
  const [error,setError] = useState(data.notesError), [saving,setSaving] = useState(false)
  const [retry,setRetry] = useState(0)
  const [editing,setEditing] = useState(false)
  const [editPending,setEditPending] = useState(false)
  const manuscript=entry?.manuscript, editText=manuscript?.text ?? content, reason=manuscript?.reason ?? ''
  function changeManuscript(text,reason,extra={}) {
    updateDraft({...extra,manuscript:text!==content || reason ? {text,reason,token:manuscript?.token ?? data.token} : null})
  }
  const reviewId=useId(), notesId=reviewId+'-notes', suggestionsId=reviewId+'-suggestions'
  const [checkFilter,setCheckFilter]=useState('open'),[limit,setLimit]=useState(30)
  const [inspectId,setInspectId]=useState(null)
  const manuscriptEditor = useRef(null)
  const body = useRef(null), viewport = useRef(null), cards = useRef(null), editor = useRef(null)
  const highlightLayer = useRef(null)
  const busyRef = useRef(false)
  const deck=useReviewDeck(cards,(data.notesError || draft)?'notes':null,showNotes)
  const reviewGroup=deck.group,notesOpen=reviewGroup==='notes',suggestionsOpen=reviewGroup==='suggestions'
  const lastTool=useRef('notes')
  useLayoutEffect(()=>{if(reviewGroup) lastTool.current=reviewGroup},[reviewGroup])
  const settingsTool=reviewGroup ?? lastTool.current
  const [reviewedSuggestions,setReviewedSuggestions]=useState(!!entry?.checks?.report)
  const checks=useWritingChecks(editText,content,entry?.checks,suggestionsOpen,
    snapshot=>{if(manuscript) updateDraft({checks:snapshot})},
    (text,snapshot)=>{changeManuscript(text,reason,{checks:snapshot})})
  const checkedSpans=useMemo(()=>reviewedSuggestions && !checks.stale && !notesOpen
    ? (checks.report?.findings ?? []).filter(item=>item.status==='open' && item.anchor)
        .map(item=>({...item,id:'check|'+item.id,start:item.anchor[0],end:item.anchor[1]}))
    : [],[checks.report,checks.stale,notesOpen,reviewedSuggestions])
  const rows = useMemo(() => paragraphs(content,[...notes,...checkedSpans]),[content,notes,checkedSpans])
  // The service returns newest first. Older notes keep their number when a new one is added.
  const numbers = useMemo(() => new Map(notes.map((note,i)=>[note.id,notes.length-i])),[notes])
  const chapterNotes = notes.filter(note=>!note.quote)
  const visible = notes.filter(note => filter === 'all' || (filter === 'done') === Boolean(note.resolved))
  const locked = saving || navigating
  const readOnly = locked || editPending
  const groupLocked = readOnly
  const typeStyle = {fontFamily:fonts[type.font],fontSize:type.size,lineHeight:type.line,'--paragraph-gap':type.gap+'em'}
  const draftStart=draft?.revision ? undefined : draft?.start, draftEnd=draft?.end
  const hit=place?.quote?place:null
  useLayoutEffect(() => trackPassageHighlights(body.current,highlightLayer.current,draftStart,draftEnd,hit), [rows,type,active,editing,draftStart,draftEnd,hit])
  useEffect(() => {
    setNotes(data.readingNotes); setReady(!data.notesError); setError(data.notesError)
  }, [data])
  useEffect(() => {
    if (!retry) return
    const controller = new AbortController()
    setReady(false)
    requestReadingNotes(scope,{action:'list'},controller.signal).then(value => {
      if (!controller.signal.aborted) { setNotes(value); setReady(true); setError('') }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [path,scope.document,scope.version,retry])
  useLayoutEffect(() => {
    const el = viewport.current
    el.scrollTop = (el.scrollHeight - el.clientHeight) * readLocal(positionKey,0)
    function report(){
      const max=el.scrollHeight-el.clientHeight
      onPosition(max>0?Math.round(100*Math.min(1,Math.max(0,el.scrollTop/max))):null)
    }
    report()
    const observer=new ResizeObserver(report);observer.observe(el);observer.observe(el.firstElementChild)
    let timer
    const remember = () => {
      const max = el.scrollHeight - el.clientHeight
      if (max > 0) writeLocal(positionKey,Math.max(0,Math.min(1,el.scrollTop/max)))
    }
    const scroll = () => { report();clearTimeout(timer); timer = setTimeout(remember,150) }
    el.addEventListener('scroll',scroll)
    return () => { observer.disconnect();el.removeEventListener('scroll',scroll); if (timer) { clearTimeout(timer); remember() } }
  }, [positionKey,onPosition])
  useLayoutEffect(()=>{
    if(place)revealPlace(viewport.current,body.current,place)
  },[place])
  const resetSelection=usePassageSelection(body,content,range=>{
    if (readOnly || !ready || draft?.revision) return
    openGroup('notes')
    if(range.quote.length>4000){setSelectionError('Select up to 4,000 characters.');return}
    setSelectionError('')
    if(draft?.start===range.start && draft?.end===range.end && draft.quote===range.quote)return
    setDraft({id:pendingNote?.id ?? crypto.randomUUID(),note:pendingNote?.note ?? '',...range})
  })
  useEffect(()=>{
    if(focusComposer.current && draft && notesOpen && showNotes){
      editor.current?.focus();focusComposer.current=false
    }
  },[draft?.id,notesOpen,showNotes])
  useLayoutEffect(()=>{
    if (!inspectId || !deck.settled || !showNotes) return
    const check=inspectId.startsWith('check|'),id=check?inspectId.slice(6):inspectId
    if ((check?'suggestions':'notes')!==reviewGroup) return
    const card=[...cards.current.querySelectorAll(check?'[data-check-card]':'[data-note]')]
      .find(node=>(check?node.dataset.checkCard:node.dataset.note)===id)
    if (card) {card.focus({preventScroll:true});card.scrollIntoView({block:'nearest',behavior:'instant'});setInspectId(null)}
  },[inspectId,deck.settled,showNotes,reviewGroup,limit])
  function openGroup(group) {
    deck.select(group)
    if (group) onShowNotes(true)
    if (group==='suggestions') setReviewedSuggestions(true)
  }
  function foldWithEscape(event) {
    if (!reviewGroup || groupLocked || event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
      !event.currentTarget.contains(event.target)) return
    event.stopPropagation()
    event.currentTarget.querySelector('.lgrv-stack[aria-expanded=true]')?.focus({preventScroll:true})
    deck.select(null)
  }
  function start(row) {
    if (readOnly || pendingNote) return
    setError('');setSelectionError('');focusComposer.current=true;openGroup('notes')
    setDraft(row ? {...row} : { id:crypto.randomUUID(), start:0,end:0,quote:'',note:'' })
  }
  function clearPassage() {
    resetSelection()
    const selection=body.current.ownerDocument.getSelection()
    if(body.current.contains(selection?.anchorNode))selection.removeAllRanges()
    setSelectionError('')
  }
  function discard() {clearPassage();setDraft(null)}
  useEffect(()=>{
    const root=body.current.closest('.lgrv')
    let down=null
    const track=e=>{down=[e.clientX,e.clientY]}
    function blank(event) {
      if(readOnly || event.detail>1 || event.target.closest('button,input,textarea,select,mark,a,form,[role=separator],[role=spinbutton],.lgrv-card,.lgrv-popup'))return
      if(!down || Math.hypot(event.clientX-down[0],event.clientY-down[1])>3)return
      if(!root.ownerDocument.getSelection()?.isCollapsed && event.target.closest('.lgrv-prose'))return
      setActive('');setSelectionError('')
      if(draft?.quote && !draft.revision){
        clearPassage()
        setDraft(draft.note.trim()?{...draft,dismissed:true}:null)
      }
    }
    root.addEventListener('pointerdown',track,true);root.addEventListener('click',blank)
    return ()=>{root.removeEventListener('pointerdown',track,true);root.removeEventListener('click',blank)}
  },[draft,readOnly])

  async function save(row, action, resolved) {
    if (busyRef.current || navigating) return
    busyRef.current = true; setSaving(true); onLock(true); setError('')
    try {
      const value = await requestReadingNotes(scope,{...row, action, resolved:!!resolved})
      clearPassage();setNotes(value)
      if(row.id===pendingNote?.id)setDraft(null)
      setActive(row.id);setFilter('all')
    } catch(e) { setError(e.message) }
    finally { busyRef.current = false; setSaving(false); onLock(false) }
  }
  function locate(note) {
    setActive(note.id)
    const sticker = viewport.current.querySelector('[data-note-number="'+numbers.get(note.id)+'"]')
    sticker?.focus({preventScroll:true})
    sticker?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
  }
  function inspect(id) {
    if (readOnly) return
    if (id.startsWith('check|')) {
      const checkId=id.slice(6)
      openGroup('suggestions');checks.setActive(checkId);setActive(id)
      setInspectId(id)
      return
    }
    openGroup('notes')
    setFilter('all'); setActive(id)
    setInspectId(id)
  }
  function openSticker(id) {
    if (id.startsWith('check|')) return null
    return <NoteSticker key={id} number={numbers.get(id)} action="Open" disabled={readOnly} onClick={()=>inspect(id)}/>
  }
  function inspectPassage(ids) {
    if (!window.getSelection()?.isCollapsed) return
    // On a shared span the underline opens the suggestion. The sticker opens its note.
    const selectedCheck='check|'+checks.active
    const checkId=ids.includes(selectedCheck)?selectedCheck:ids.find(id=>id.startsWith('check|'))
    inspect(checkId ?? (ids.includes(active)?active:ids[0]))
  }
  function locateCheck(item) {
    checks.setActive(item.id);setActive('check|'+item.id)
    if (editing || !item.anchor) {
      setEditing(true)
      requestAnimationFrame(()=>{
        const field=manuscriptEditor.current
        field?.focus();field?.setSelectionRange(item.start,item.end)
      })
    } else {
      const mark=[...body.current.querySelectorAll('mark')].find(el=>el.dataset.noteIds.split(' ').includes('check|'+item.id))
      mark?.scrollIntoView({block:'center',behavior:'instant'})
    }
  }
  function closeEdit() {setEditing(false);setEditPending(false)}
  function discardManuscript() {closeEdit();updateDraft({manuscript:null,checks:null});checks.reset()}
  const actions=<div className="lgrv-page-actions">
    {!editing && <button type="button" disabled={readOnly} onClick={()=>{setEditing(true)}}>{manuscript?'Review draft':'Edit text'}</button>}
    <button type="button" disabled={groupLocked} onClick={()=>openGroup('suggestions')}>Check writing</button>
    <button type="button" aria-pressed={showNotes} disabled={locked} onClick={()=>onShowNotes(!showNotes)}>{showNotes?'Hide review':'Show review'}</button>
  </div>
  const noteItems=visible.map(note=>({
    id:note.id, preview:note.note, icon:<StickerArt number={numbers.get(note.id)}/>,
    attrs:{'data-note':note.id,tabIndex:-1,'aria-label':'Note '+numbers.get(note.id)},
    className:note.id===active?'selected':'',
    header:<div className="lgrv-card-head"><div className="lgrv-card-title">
        <NoteSticker number={numbers.get(note.id)} action="Locate" onClick={()=>locate(note)}/>
        <strong>{note.quote?'Passage note':'Chapter note'}</strong>
      </div><span>{note.resolved?'Resolved':'Open'}</span></div>,
    body:<>
      {note.quote && <blockquote>{note.quote}</blockquote>}<p>{note.note}</p>
      <div className="lgrv-inline"><button onClick={()=>locate(note)}>Locate</button>
        <button disabled={readOnly||!!pendingNote} onClick={()=>start(note)}>Edit</button>
        <button disabled={readOnly||!!draft} onClick={()=>save(note,'update',!note.resolved)}>{note.resolved?'Reopen':'Resolve'}</button></div>
    </>,
  }))
  if (draft) {
    const message=noteItems.find(item=>item.id===draft.id) ?? {id:draft.id}
    message.preview=draft.note || draft.quote || 'Chapter note'
    message.header=<strong id={notesId+'-draft-title'}>{draft.revision?'Edit note':draft.quote?'Passage note':'Chapter note'}</strong>
    message.body=<form className="lgrv-draft" aria-labelledby={notesId+'-draft-title'} onSubmit={event=>{event.preventDefault();void save(draft,draft.revision?'update':'create',draft.resolved)}}>
      {draft.quote && <blockquote>{draft.quote}</blockquote>}
      <textarea aria-label="Note" ref={editor} placeholder="Write your review…" maxLength={4000} value={draft.note}
        disabled={saving} onChange={e=>setDraft({...draft,note:e.target.value})}/>
      <div className="lgrv-inline"><button type="submit" className="lgrv-primary" disabled={!draft.note.trim()||saving||!!selectionError}>{saving?'Saving…':'Save note'}</button>
        <button type="button" disabled={saving} onClick={discard}>Cancel</button></div>
    </form>
    if(!noteItems.includes(message)) noteItems.unshift(message)
  }
  return <>
    <Typography type={type} onChange={onType}/>
    {showNotes && <section className="lgrv-tool-settings" aria-label={settingsTool==='notes'?'Notes settings':'Suggestions settings'}>
      {settingsTool==='notes' ? <>
        <div className="lgrv-setting-label">Notes</div>
        <div className="lgrv-check-actions">
          <ChoiceGroup compact label="Show notes" choices={noteFilters} value={filter} onChange={value=>{setFilter(value);openGroup('notes')}}/>
        </div>
      </> : <CheckSettings checks={checks} disabled={groupLocked} filter={checkFilter}
        onFilter={value=>{setCheckFilter(value);setLimit(30);openGroup('suggestions')}}
        onToggle={id=>{openGroup('suggestions');checks.toggle(id)}}
        onRun={()=>{openGroup('suggestions');checks.run();setLimit(30)}}/>}
    </section>}
    <section className="lgrv-paper lgrv-panel" aria-label="Chapter reader">
      {navigating && <span className="lgrv-opening" role="status">Opening…</span>}
      {pageChrome?.actions ? pageChrome.actions(actions) : <div className="lgrv-panel-head"><h2>{editing?'Edit text':'Text'}</h2>{actions}</div>}
      <div className="lgrv-scroll-paper" ref={viewport} tabIndex={0} aria-label="Manuscript">
        <div className="lgrv-sheet" style={{'--measure':type.width*type.size+'px'}}><div className="lgrv-byline">Chapter {chapterIndex+1} / {total} · <span aria-label="Chapter progress">{position ?? 100}%</span>
          <ReadingPosition inline percent={position} onSeek={onSeek} disabled={navigating}/></div>
          <div className="lgrv-chapter-title"><h3>{data.document.title}</h3>
            <button type="button" className="lgrv-chapter-note" aria-label="Annotate chapter" title="Annotate chapter"
              disabled={!ready||readOnly||!!pendingNote} onClick={()=>start()}><StickyNote size={14}/></button>
            {chapterNotes.map(note=>openSticker(note.id))}</div>
          <div className="lgrv-text-surface">
            <div className="lgrv-highlights" ref={highlightLayer} aria-hidden="true"/>
            <article ref={body} className="lgrv-prose" style={typeStyle}>
              {rows.map(row => <p key={row.start} data-text-start={row.start}>{row.pieces.map(part => part.ids.length
                ? <mark key={part.text ? part.start : part.anchors[0]} data-note-ids={part.ids.join(' ')} data-saved={part.ids.some(id=>numbers.has(id)) || undefined}
                    className={(part.ids.includes(active)?'active ':'')+(part.ids.some(id=>id.startsWith('check|'))?'lgrv-check-mark':'')}
                    onClick={() => inspectPassage(part.ids)}>
                    {part.anchors.map(openSticker)}{part.text}</mark>
                : <React.Fragment key={part.start}>{part.text}</React.Fragment>)}</p>)}
            </article>
          </div>{!rows.length && <p className="lgrv-empty">This version is empty. You can still add a chapter note.</p>}</div>
      </div>
      {editing && <ReviewEdit path={path} data={data} style={typeStyle} text={editText} reason={reason}
        onText={text=>changeManuscript(text,reason)} onReason={value=>changeManuscript(editText,value)}
        baseToken={manuscript?.token} textAreaRef={manuscriptEditor} onPending={setEditPending} onSaving={onLock}
        onSaved={receipt=>{discardManuscript();onSaved(receipt)}} onClose={closeEdit} onDiscard={discardManuscript}/>}
    </section>
    <aside id={reviewPanelId} hidden={!showNotes} className="lgrv-notes lgrv-panel" aria-label="Chapter review" onKeyDown={foldWithEscape}>
      <div className="lgrv-notes-body lgrv-stacks" role="group" aria-label="Review tools" ref={cards}>
        <ReviewStack name="notes" id={notesId} label="Notes" icon={<StickyNote size={19}/>}
          items={noteItems} count={ready?noteItems.length:null} expanded={notesOpen} target={deck.requested}
          onSelect={openGroup} disabled={groupLocked} notice={<>
            {error && <div role="alert">{error} <button disabled={saving} onClick={() => setRetry(n=>n+1)}>Reload notes</button></div>}
            {selectionError && <p role="alert">{selectionError}</p>}
            {pendingNote?.dismissed && <button type="button" onClick={()=>{focusComposer.current=true;setDraft({...pendingNote,dismissed:false})}}>Resume note</button>}
            {!draft && !visible.length && (!ready || notes.length>0) && <p className="lgrv-empty">{!ready?(error?'':'Loading notes…'):'No notes with this status.'}</p>}
          </>}/>
        <ReviewChecks id={suggestionsId} target={deck.requested} onSelect={openGroup} icon={<ListChecks size={19}/>}
          checks={checks} filter={checkFilter} limit={reviewedSuggestions?limit:1} setLimit={setLimit} viewingDraft={editing}
          expanded={suggestionsOpen} disabled={groupLocked} onLocate={locateCheck}/>
      </div>
    </aside>
  </>
}

import React,{useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {BookOpen,ChevronLeft,ChevronRight} from 'lucide-react'
import {DossierReader} from './dossier-reader.jsx'
import {Icon} from './icons.jsx'
import {PersonAvatar} from './person-avatar.jsx'
import {RegistrationField,RegistrationValue} from '../../lg-storydata/src/registration-value.jsx'
import {relationNetwork,readCharacterRelations,relationFields} from './character-relations.js'
import {relationAt,relationLayout,relationPaths} from './relation-layout.js'
import {plotRequest,StoryPages} from './story-preload.js'

function RelationPlot({person,name,layout,selected,select,characters,onOpen,pending}){
 const plot=useRef(null),[size,setSize]=useState({})
 useLayoutEffect(()=>{
  const el=plot.current
  function measure(){
   const {clientWidth:width,clientHeight:height}=el
   setSize(s=>s.width===width&&s.height===height?s:{width,height})
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(el)
  return ()=>observer.disconnect()
 },[])
 const paths=useMemo(()=>relationPaths(layout,size.width,size.height),[layout,size])
 const {center,nodes,lines}=paths
 const place=({x,y})=>({'--node-x':x+'%',top:y+'%'})
 const origin=edge=>edge.indirect?edge.origin.name:name
 const endpoint=id=>selected?.id===id||selected?.origin.id===id
 function hit(event){
  const target=event.target,control=target.closest('[data-choice]')
  if(target.closest('.lgd-relation-portrait'))return ''
  if(target.closest('.lgd-node-label,.lgd-peer-portrait')||plot.current.hasAttribute('data-moving')&&target.closest('.lgd-relation-hit'))return control.dataset.choice
  const rect=event.currentTarget.getBoundingClientRect()
  const key=relationAt(paths,event.clientX-rect.left,event.clientY-rect.top,rect.width,rect.height,
   (event.pointerType??event.nativeEvent.pointerType)==='touch')
  return key||target.closest('.lgd-relation-node')?.dataset.choice||''
 }
 function move(event){
  if(event.pointerType==='touch'||event.type==='pointerenter'&&event.currentTarget.hasAttribute('data-moving'))return
  select(hit(event))
 }
 // Resolve the pointer once for the whole surface. Individual overlapping
 // SVG strokes cannot reliably arbitrate a junction or a fast transition.
 return <div ref={plot} className="lgd-relation-plot" role="group" aria-label={name+'的关系网络'}
   onPointerMove={move} onPointerEnter={move}
   onClick={e=>select(e.detail===0?e.target.closest('[data-choice]')?.dataset.choice:hit(e))}
   onFocus={e=>{if(e.target.matches(':focus-visible'))select(e.target.closest('[data-choice]')?.dataset.choice)}}>
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="人物关系连线">
   {lines.map(({edge,kind,d})=>{
    return <g key={edge.key} data-kind={kind} data-from={edge.origin.id} data-to={edge.id} data-selected={selected.key===edge.key}
     data-connected={selected.key!==edge.key&&(endpoint(edge.id)&&edge.id!==person.id||endpoint(edge.origin.id)&&edge.origin.id!==person.id)||undefined}>
     <path className="lgd-relation-line" vectorEffect="non-scaling-stroke" d={d}/>
     <path className="lgd-relation-hit" d={d} vectorEffect="non-scaling-stroke" data-choice={edge.key}
      role="button" tabIndex={0} aria-label={origin(edge)+'与'+edge.name+' · '+edge.notes[0].kind}
      aria-pressed={selected.key===edge.key}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(edge.key)}}}/>
    </g>
   })}
  </svg>
  <div className="lgd-relation-hub" style={place(center)}>
   <span className="lgd-relation-portrait" data-portrait-id={person.id} tabIndex={-1} role="group" aria-label={name+'，当前人物'}><PersonAvatar id={person.id} description={person.payload.description}/></span>
   <strong title={name}>{name}</strong>
  </div>
  {nodes.map(({peer,point,side,outer})=>{
   const portrait=<PersonAvatar id={peer.id} description={peer.description}/>
   return <div key={peer.id} className="lgd-relation-node" style={place(point)}
    data-side={side} data-choice={peer.key} data-active={endpoint(peer.id)||undefined} data-outer={outer||undefined}>
    {characters.has(peer.id)?<button type="button" className="lgd-peer-portrait" data-portrait-id={peer.id}
     aria-label={peer.name+' · 打开人物资料'} aria-busy={pending===peer.id}
     onClick={e=>{e.stopPropagation();select(peer.key);onOpen(peer,characters.get(peer.id),e.detail===0)}}>
     {portrait}
    </button>:<span className="lgd-peer-portrait" data-portrait-id={peer.id}>{portrait}</span>}
    <button type="button" className="lgd-node-label" aria-pressed={selected.key===peer.key}
     aria-label={outer?'查看'+peer.origin.name+'与'+peer.name+'的关系':'查看与'+peer.name+'的关系'}>
     <b title={peer.name}>{peer.name}</b>
     <small title={peer.notes[0].kind}>{outer?'经 '+peer.origin.name:peer.notes[0].kind}</small>
    </button>
   </div>
  })}
 </div>
}

function RelationNote({note,own,peer}){
 const [from,to]=note.direction==='in'?[peer,own]:[own,peer]
 return <div className="lgd-relation-note">
  <div className="lgd-note-pair" data-direction={note.direction} role="group"
    aria-label={from+(note.direction==='mutual'?' ↔ ':note.direction?' → ':' · ')+to+' · '+note.kind}>
   <span><b title={from}>{from}</b><i aria-hidden="true"/></span>
   <strong title={note.kind}>{note.kind}</strong>
   <span><i aria-hidden="true"/><b title={to}>{to}</b></span>
  </div>
  {note.detail&&<DossierReader label="关系说明"><p>
   {note.bond?.attitude&&<small>{note.incoming?peer:own}的态度</small>}{note.detail}
  </p></DossierReader>}
  <div className="lgd-note-source">
   {note.scope&&<small title={note.scope}><BookOpen aria-hidden="true" size={12}/><span>{note.scope}</span></small>}
   <span>{note.status}</span>
  </div>
 </div>
}

export function useCharacterRelations(path,person,registered,previous,revision,visit){
 const cache=useContext(StoryPages)
 const [data,setData]=useState(null),[archive,setArchive]=useState(null),[attempt,retry]=useState(0)
 const [error,setError]=useState(''),[archiveError,setArchiveError]=useState('')
 const [cursor,setCursor]=useState(null)
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  setError('');setArchiveError('')
  // The author's timeline already contains active people, aliases and bonds.
  // Large books outside its event limit fall back to paged relation reads.
  async function read(){
   if(cache){
    try{return await cache.read(plotRequest(path),signal)}
    catch{signal.throwIfAborted()}
   }
   return readCharacterRelations(path,undefined,signal)
  }
  read().then(value=>{if(!signal.aborted)setData(value)})
   .catch(e=>{if(!signal.aborted){setError(e.message);setData(null)}})
  cache?.relations().then(value=>{if(!signal.aborted)setArchive(value)})
   .catch(e=>{if(!signal.aborted){setArchiveError(e.message);setArchive(null)}})
  return ()=>controller.abort()
 },[path,cache,attempt,revision])
 const network=useMemo(()=>relationNetwork(person,data,registered,previous,
  archive&&archive.book_id===data?.book_id?archive.items:[]),[person,data,registered,previous,archive])
 // Back restores the visited graph page. A new visit starts on the reverse link.
 const {peers,characters}=network,pages=Math.ceil(peers.length/6)
 const via=network.direct.get(visit?.via)
 const position=cursor?.visit===visit?cursor:visit?.restore
 const page=position?.page??Math.max(0,Math.floor(peers.indexOf(via)/6))
 const current=Math.min(page,Math.max(0,pages-1))
 const layout=useMemo(()=>relationLayout(network,current),[network,current])
 const chosen=position?.key??via?.key
 const selected=layout.lines.find(l=>l.edge.key===chosen)?.edge??layout.first
 function select(key){if(key&&key!==selected?.key)setCursor({visit,page:current,key})}
 function setPage(page){setCursor({visit,page,key:chosen})}
 return {peers,characters,layout,selected,current,pages,setPage,select,
  error:error||archiveError,loading:!data,retry:()=>retry(n=>n+1)}
}

export function RelationDetails({name,peer}){
 return <section className="lgd-dossier-panel" aria-label="关系资料" aria-live="polite">
  <dl className="lg-example-record lg-example-fields">
   {relationFields(name,peer).map(([label,value])=><RegistrationField key={label} label={label}>
    <RegistrationValue shape="text" value={value}/>
   </RegistrationField>)}
  </dl>
 </section>
}

export function CharacterRelations({person,name,graph,graphOnly,dossierPending,dossierError,onOpen,pending}){
 const {peers,characters,layout,selected,current,pages,setPage,select,error,loading,retry}=graph
 const origin=selected?.indirect?selected.origin.name:name
 return <aside className="lgd-relation-map" aria-label="人物关系图" data-graph-only={graphOnly||undefined}>
  <div className="lgd-relation-head">
   <h4><Icon name="agent"/>人物关系</h4>
   {peers.length>0&&<small>直接 {peers.length}{layout.nodes.some(n=>n.outer)&&' · 间接 1'}</small>}
   {pages>1&&<nav className="lgd-relation-pages" aria-label="关联人物分页">
    <button type="button" aria-label="上一页" disabled={!current} onClick={()=>setPage(current-1)}><ChevronLeft/></button>
    <span aria-live="polite">{current+1} / {pages}</span>
    <button type="button" aria-label="下一页" disabled={current+1>=pages} onClick={()=>setPage(current+1)}><ChevronRight/></button>
   </nav>}
  </div>
  {error&&<p role="alert">{error} <button type="button" onClick={retry}>重试</button></p>}
  {(selected||!loading&&!dossierPending)&&<RelationPlot {...{person,name,layout,selected,select,characters,onOpen,pending}}/>}
  {selected?<>
   {!graphOnly&&<div className="lgd-relation-reading" role="region" aria-live="polite" aria-label={(selected.indirect?origin:'')+'与'+selected.name+'的关系'}>
    <RelationNote key={selected.key} note={selected.notes[0]} own={origin} peer={selected.name}/>
   </div>}
  </>:!error&&<p className="lgd-muted" role="status">{loading||dossierPending?'正在读取人物关系…':dossierError?'人物关系登记暂时无法读取。':'尚无已登记的人物关系。'}</p>}
 </aside>
}

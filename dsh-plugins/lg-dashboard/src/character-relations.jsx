import React,{useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {BookOpen,ChevronLeft,ChevronRight} from 'lucide-react'
import {ExtractedQuotes,MainQuotes} from '../../lg-storydata/src/main-quotes.jsx'
import {DossierReader} from './dossier-reader.jsx'
import {Icon} from './icons.jsx'
import {PersonAvatar} from './person-avatar.jsx'
import {RegistrationField,RegistrationValue} from '../../lg-storydata/src/registration-value.jsx'
import {relationView,readCharacterRelations,relationFields,relationsAtChapter} from './character-relations.js'
import {relationAt,relationLayout,relationPaths} from './relation-layout.js'
import {plotRequest,StoryPages} from './story-preload.js'

function RelationPlot({person,name,layout,selected,note,select,characters,onOpen,pending}){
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
 const label=edge=>(selected?.key===edge.key?note:edge.notes[0]).kind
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
  // A resized plot can move underneath a stationary mouse. Electron then
  // emits enter and move with zero movement, even during a citation read.
  if(event.pointerType==='touch'||event.pointerType==='mouse'&&!event.movementX&&!event.movementY)return
  select(hit(event))
 }
 // Resolve the pointer once for the whole surface. Individual overlapping
 // SVG strokes cannot reliably arbitrate a junction or a fast transition.
 return <div ref={plot} className="lgd-relation-plot" role="group" aria-label={name+'的关系网络'}
   onPointerMove={move}
   onClick={e=>select(e.detail===0?e.target.closest('[data-choice]')?.dataset.choice:hit(e))}
   onFocus={e=>{if(e.target.matches(':focus-visible'))select(e.target.closest('[data-choice]')?.dataset.choice)}}>
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="人物关系连线">
   {lines.map(({edge,kind,d})=>{
    return <g key={edge.key} data-kind={kind} data-from={edge.origin.id} data-to={edge.id} data-selected={selected.key===edge.key}
     data-connected={selected.key!==edge.key&&(endpoint(edge.id)&&edge.id!==person.id||endpoint(edge.origin.id)&&edge.origin.id!==person.id)||undefined}>
     <path className="lgd-relation-line" vectorEffect="non-scaling-stroke" d={d}/>
     <path className="lgd-relation-hit" d={d} vectorEffect="non-scaling-stroke" data-choice={edge.key}
      role="button" tabIndex={0} aria-label={origin(edge)+'与'+edge.name+' · '+label(edge)}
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
     aria-label={peer.name+(onOpen?' · 打开人物资料':' · 查看此关系')} aria-busy={pending===peer.id}
     onClick={e=>{e.stopPropagation();select(peer.key);onOpen?.(peer,characters.get(peer.id),e.detail===0)}}>
     {portrait}
    </button>:<span className="lgd-peer-portrait" data-portrait-id={peer.id}>{portrait}</span>}
    <button type="button" className="lgd-node-label" aria-pressed={selected.key===peer.key}
     aria-label={outer?'查看'+peer.origin.name+'与'+peer.name+'的关系':'查看与'+peer.name+'的关系'}>
     <b title={peer.name}>{peer.name}</b>
     <small title={label(peer)}>{outer?'经 '+peer.origin.name:label(peer)}</small>
    </button>
   </div>
  })}
 </div>
}

export function RelationPages({graph}){
 const {selected,index,choose}=graph
 const count=selected?.notes.length
 if(!count||count<2)return null
 return <nav className="lgd-relation-pages" aria-label="关系记录切换">
  <button type="button" aria-label="上一条关系记录" disabled={!index} onClick={()=>choose(index-1)}><ChevronLeft size={14}/></button>
  <span aria-live="polite">{index+1} / {count}</span>
  <button type="button" aria-label="下一条关系记录" disabled={index===count-1} onClick={()=>choose(index+1)}><ChevronRight size={14}/></button>
 </nav>
}

function RelationNote({graph,own,peer}){
 const {note}=graph
 const scope=note.scope||(note.main&&note.main.title+'的档案')
 const [from,to]=note.direction==='in'?[peer,own]:[own,peer]
 return <div className="lgd-relation-note">
  <div className="lgd-note-pair" data-direction={note.direction} role="group"
    aria-label={from+(note.direction==='mutual'?' ↔ ':note.direction?' → ':' · ')+to+' · '+note.kind}>
   <span><b title={from}>{from}</b><i aria-hidden="true"/></span>
   <strong title={note.kind}>{note.kind}</strong>
   <span><i aria-hidden="true"/><b title={to}>{to}</b></span>
  </div>
  {note.detail&&<DossierReader key={note.key} label="关系说明"><p>
   {note.bond?.attitude&&<small>{note.incoming?peer:own}的态度</small>}{note.detail}
  </p></DossierReader>}
  <div className="lgd-note-source">
   {scope&&<small title={scope}><BookOpen aria-hidden="true" size={12}/><span>{scope}</span></small>}
   <span>{note.status}</span>
   <RelationPages graph={graph}/>
  </div>
 </div>
}

export function useCharacterRelations(path,person,registered,previous,dossierPages,visit){
 const cache=useContext(StoryPages)
 const [data,setData]=useState(null),[archive,setArchive]=useState(null),[attempt,retry]=useState(0)
 const [error,setError]=useState(''),[archiveError,setArchiveError]=useState('')
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  setError('');setArchiveError('')
  // The author's timeline already contains active people, aliases and bonds.
  // Large books outside its event limit fall back to paged relation reads.
  async function read(){
   if(cache&&!cache.limited){
    try{return await cache.read(plotRequest(path),signal)}
    catch{signal.throwIfAborted()}
   }
   return readCharacterRelations(path,undefined,signal)
  }
  read().then(value=>{if(!signal.aborted)setData({pages:cache,value})})
   .catch(e=>{if(!signal.aborted){setError(e.message);setData(null)}})
  cache?.relations().then(value=>{if(!signal.aborted)setArchive({pages:cache,value})})
   .catch(e=>{if(!signal.aborted){setArchiveError(e.message);setArchive(null)}})
  return ()=>controller.abort()
 },[path,cache,attempt])
 const network=useMemo(()=>relationView(cache,{person,pages:dossierPages,registered,previous},data,archive),
  [cache,person,dossierPages,registered,previous,data,archive])
 const selection=useRelationSelection(network,visit)
 return {...selection,error:error||archiveError,loading:network.loading,retry:()=>retry(n=>n+1)}
}

function useRelationSelection(network,visit=null){
 const [cursor,setCursor]=useState(null)
 // Back restores the visited graph page. A new visit starts on the reverse link.
 const {peers,characters}=network,pages=Math.ceil(peers.length/6)
 const via=network.direct.get(visit?.via)
 const position=cursor?.visit===visit?cursor:visit?.restore
 const page=position?.page??Math.max(0,Math.floor(peers.indexOf(via)/6))
 const current=Math.min(page,Math.max(0,pages-1))
 const layout=useMemo(()=>relationLayout(network,current),[network,current])
 const chosen=position?.key??via?.key
 const selected=layout.lines.find(l=>l.edge.key===chosen)?.edge??layout.first
 // Both surfaces follow the same note by identity, even if a late bond
 // changes its index. Changing the selected edge starts a new comparison.
 const index=selected&&position?.key===selected.key&&position?.noteKey?
  Math.max(0,selected.notes.findIndex(n=>n.key===position.noteKey)):0
 const note=selected?.notes[index]
 function choose(i){
  if(selected?.notes[i])setCursor({visit,page:current,key:selected.key,noteKey:selected.notes[i].key})
 }
 function select(key){if(key&&key!==selected?.key)setCursor({visit,page:current,key})}
 function setPage(page){setCursor({visit,page,key:chosen})}
 return {peers,characters,layout,selected,note,index,choose,current,pages,setPage,select,identify:network.identify,notice:network.notice}
}

// The selection component is remounted at each reading boundary. Aborting
// stale reads keeps the previous graph from flashing beneath an earlier list.
export function ChapterRelations({path,id,through}){
 const pages=useContext(StoryPages)
 const [state,setState]=useState(null),[attempt,retry]=useState(0)
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  setState(null)
  readCharacterRelations(path,undefined,signal,pages?.read,Number(through)).then(page=>{
   if(signal.aborted)return
   if(pages?.stamp?.data_revision&&page.data_revision!==pages.stamp.data_revision)throw Error('人物关系已变动，请重新读取。')
   setState({pages,view:relationsAtChapter(id,page)})
  }).catch(e=>{if(!signal.aborted)setState({pages,error:e.message})})
  return ()=>controller.abort()
 },[path,id,through,attempt,pages])
 const current=state?.pages===pages?state:null
 if(current?.view)return <ChapterGraph {...current.view} through={through}/>
 return <aside className="lgd-relation-map" aria-label="人物关系图">
  <div className="lgd-relation-head"><h4><Icon name="agent"/>人物关系 · 第 {through} 章止</h4></div>
  {current?.error?<p role="alert">{current.error} <button onClick={()=>retry(n=>n+1)}>重试</button></p>:
   <p className="lgd-muted" role="status">{current?'此范围暂无该人物的提取资料。':'正在读取人物关系…'}</p>}
 </aside>
}

function ChapterGraph({person,name,network,through}){
 const graph=useRelationSelection(network)
 return <CharacterRelations person={person} name={name} graph={graph} through={through}/>
}

export function RelationDetails({name,peer,note,path}){
 return <section className="lgd-dossier-panel" aria-label="关系资料" aria-live="polite">
  <dl className="lg-example-record lg-example-fields">
   {relationFields(name,peer,note).map(([label,value])=><RegistrationField key={label} label={label}>
    <RegistrationValue shape="text" value={value}/>
   </RegistrationField>)}
  </dl>
  {note?.main&&<MainQuotes path={path} item={note.main}/>}
  {note?.proof&&<ExtractedQuotes path={path} item={note.proof} chapters={note.proof.chapters} compact={false}/>}
 </section>
}

export function CharacterRelations({person,name,graph,graphOnly,dossierPending,dossierError,onOpen,pending,through}){
 const {peers,characters,layout,selected,current,pages,setPage,select,error,loading,retry,notice}=graph
 const origin=selected?.indirect?selected.origin.name:name
 return <aside className="lgd-relation-map" aria-label="人物关系图" data-graph-only={graphOnly||undefined}>
  <div className="lgd-relation-head">
   <h4><Icon name="agent"/>人物关系{through&&` · 第 ${through} 章止`}</h4>
   {peers.length>0&&<small>直接 {peers.length}{layout.nodes.some(n=>n.outer)&&' · 间接 1'}</small>}
   {pages>1&&<nav className="lgd-relation-pages" aria-label="关联人物分页">
    <button type="button" aria-label="上一页" disabled={!current} onClick={()=>setPage(current-1)}><ChevronLeft/></button>
    <span aria-live="polite">{current+1} / {pages}</span>
    <button type="button" aria-label="下一页" disabled={current+1>=pages} onClick={()=>setPage(current+1)}><ChevronRight/></button>
   </nav>}
  </div>
  {error&&<p role="alert">{error} <button type="button" onClick={retry}>重试</button></p>}
  {(selected||!loading&&!dossierPending)&&<RelationPlot {...{person,name,layout,selected,note:graph.note,select,characters,onOpen,pending}}/>}
  {selected?<>
   {!graphOnly&&<div className="lgd-relation-reading" role="region" aria-live="polite" aria-label={(selected.indirect?origin:'')+'与'+selected.name+'的关系'}>
    <RelationNote key={selected.key} graph={graph} own={origin} peer={selected.name}/>
   </div>}
   {notice&&<small className="lgd-muted" role="status">{notice}</small>}
  </>:!error&&<p className="lgd-muted" role="status">{loading||dossierPending?'正在读取人物关系…':dossierError?'人物关系登记暂时无法读取。':notice||'尚无已登记的人物关系。'}</p>}
 </aside>
}

import React,{useId,useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {useReducedMotion} from '../../shared/motion.js'
import {followHeight} from './panel-height.js'
import {peopleLayout} from './story-sections-data.js'
import {createPeopleReflow} from './people-reflow.js'
import {attachCollectionSwipe} from './collection-swipe.js'

const views=['list','card']
export const CollectionToolbar=React.createContext(undefined)

export function CollectionFrame({noun,view,onView,sort,onSort,sortLabel,primarySort,primaryLabel,children}){
 const prefix=useId(),tabs=useRef(null),content=useRef(null)
 const reduced=useReducedMotion()
 useLayoutEffect(()=>{if(!reduced)return followHeight(content.current)},[reduced])
 const toolbar=React.useContext(CollectionToolbar)
 function keyboard(event,index){
  const count=views.length
  const next={ArrowRight:(index+1)%count,ArrowLeft:(index+count-1)%count,Home:0,End:count-1}[event.key]
  if(next===undefined)return
  event.preventDefault();onView(views[next]);tabs.current.children[next].focus()
 }
 const controls=<div className="lgd-people-toolbar">
   <div ref={tabs} role="tablist" aria-label={noun+'展示方式'} className="lgd-segment">{views.map((id,i)=><button key={id} type="button" role="tab" id={`${prefix}-${id}`} aria-controls={`${prefix}-panel`} aria-selected={view===id} tabIndex={view===id?0:-1} onClick={()=>onView(id)} onKeyDown={e=>keyboard(e,i)}>
    {id[0].toUpperCase()+id.slice(1)} View
   </button>)}</div>
   <div role="group" aria-label={sortLabel} className="lgd-segment">
    {[[primarySort,primaryLabel],['name','A-Z']].map(([id,label])=><button key={id} type="button" aria-pressed={sort===id} onClick={()=>onSort(id)}>{label}</button>)}
   </div>
 </div>
 return <div className="lgd-people-collection" data-view={view} data-collection={noun}>
  {onView&&(toolbar===undefined?controls:toolbar&&createPortal(controls,toolbar))}
  <div id={prefix+'-panel'} role="tabpanel" aria-labelledby={prefix+'-'+view}><div ref={content} className="lgd-collection-content">{children}</div></div>
 </div>
}

// Capture the committed DOM before React replaces the page, including async reads and button paging.
class PageViewport extends React.Component {
 viewport=React.createRef()
 track=React.createRef()
 componentDidMount(){
  this.swipe=attachCollectionSwipe(this.viewport.current,this.track.current,()=>this.props)
  this.setupLayout()
 }
 setupLayout(){
  if(this.props.reduced)return
  const width=this.props.reflow.width
  this.layout=createPeopleReflow(this.track.current.firstElementChild)
  this.layout.resize(width,peopleLayout(width,this.props.view).columns)
  this.props.reflow.current=this.layout
 }
 stopLayout(){
  this.layout?.destroy()
  this.props.reflow.current=this.layout=null
 }
 getSnapshotBeforeUpdate(prev){
  if(!this.layout||this.props.reduced)return null
  const {view,columns,page,records}=this.props
  if(view===prev.view&&columns===prev.columns&&page!==prev.page)return {page:this.swipe.snapshot()}
  if(view!==prev.view||columns===prev.columns&&records.some((r,i)=>prev.records[i]&&prev.records[i].id!==r.id))
   return {cards:this.layout.snapshot()}
  return null
 }
 componentDidUpdate(prev,_,snapshot){
  if(this.props.reduced!==prev.reduced){this.stopLayout();this.setupLayout()}
  if(snapshot?.page)this.swipe.slide(snapshot.page,Math.sign(this.props.page-prev.page))
  else if(snapshot?.cards||this.props.page!==prev.page||this.props.reduced!==prev.reduced||this.props.columns!==prev.columns)this.swipe.reset()
  else if(prev.reading&&!this.props.reading)this.swipe.cancelRead()
  if(snapshot?.cards){
   const width=this.props.reflow.width
   this.layout.resize(width,peopleLayout(width,this.props.view).columns,snapshot.cards)
  }
 }
 componentWillUnmount(){this.swipe.destroy();this.stopLayout()}
 render(){return <div className="lgd-people-main" ref={this.viewport}><div className="lgd-swipe-track" ref={this.track}>{this.props.children}</div></div>}
}

export function CardCollection({records,columns,reflow,awaitingResize,partialPage,view='card',page=0,pages=1,reading,onPageStep,noun,titleOf,renderFace,onOpen}){
 const reduced=useReducedMotion()
 const grid=useRef(null),previousPage=useRef(null)
 useLayoutEffect(()=>{
  const el=grid.current
  const last=previousPage.current
  if(last?.view===view&&(awaitingResize||(partialPage&&last.columns===columns))){el.style.minHeight=last.height+'px';return}
  el.style.minHeight=''
  const observer=new ResizeObserver(([entry])=>{
   const height=entry.borderBoxSize[0].blockSize
   if(height)previousPage.current={view,columns,height}
  })
  observer.observe(el)
  return ()=>observer.disconnect()
 },[view,columns,partialPage,awaitingResize])
 return <div className="lgd-people-layout" style={{'--people-columns':columns}}>
   <PageViewport {...{page,pages,reading,onPageStep,view,columns,reduced,reflow,records}}>
    <div className="lgd-people-grid" ref={grid}>
     {records.map(r=><button key={r.id} type="button"
      className="lgd-person-row" data-person-id={noun==='人物'?r.id:undefined} data-record-id={r.id}
      aria-label={`${titleOf(r)} · 打开${noun}资料`} onClick={()=>onOpen(r)}>
      {renderFace(r,view)}
     </button>)}
    </div>
   </PageViewport>
  </div>
}

export function CardHeading({image,title,subtitle}) {
 return <span className="lgd-person-head">{image}<span className="lgd-person-name">
  <strong title={title}>{title}</strong>{subtitle&&<small title={subtitle}>{subtitle}</small>}
 </span></span>
}

import React,{useId,useRef,useLayoutEffect} from 'react'
import {BookOpen,GitBranch,MapPin,UserRound} from 'lucide-react'
import {colorFor} from './protocol-colors.js'
import {useRailHover} from './use-rail-hover.js'

const icons={people:UserRound,plot:GitBranch,world:MapPin}

export function ProtocolRail({label,items,selected,controls,onSelect,domains=false,horizontal=false,plain=false}){
  const name=useId(),hover=useRailHover(selected,controls,onSelect,horizontal)
  const marker=useRef(null),previousRail=useRef(null)
  const rail=items.map(item=>item.id+':'+(item.band??'')).join('|')
  useLayoutEffect(()=>{
    const highlight=marker.current
    if(!highlight)return
    const row=highlight.parentElement.querySelector('label[data-selected]')
    if(!row){previousRail.current=null;highlight.hidden=true;return}
    function place(slide){
      const position=horizontal?'translate('+row.offsetLeft+'px, '+row.offsetTop+'px)':'translateY('+row.offsetTop+'px)'
      const width=horizontal?row.offsetWidth+'px':'',height=row.offsetHeight+'px'
      if(highlight.style.transform===position && highlight.style.height===height && highlight.style.width===width)return
      highlight.toggleAttribute('data-slide',slide||highlight.getAnimations().some(a=>a.playState==='running'))
      Object.assign(highlight.style,{height,width,transform:position})
    }
    highlight.hidden=false
    place(previousRail.current===rail)
    previousRail.current=rail
    const observer=new ResizeObserver(()=>place(false))
    observer.observe(highlight.parentElement)
    for(const child of highlight.parentElement.children)if(child!==highlight)observer.observe(child)
    return ()=>observer.disconnect()
  },[rail,selected,horizontal])
  return <div {...hover} className={'lg-protocol-rail '+(domains?'domains':'groups')} role="radiogroup" aria-orientation={horizontal?'horizontal':'vertical'} aria-label={label}>
    {items.map((item,index)=>{
      const Icon=domains&&(icons[item.id]??BookOpen)
      const band=item.band==='inner'?'人物内在':item.band==='outer'?'人物外在':null
      return <React.Fragment key={item.id}>
        {!horizontal&&band&&item.band!==items[index-1]?.band&&<div className="lg-protocol-band">{band}</div>}
        <label className="lg-protocol-option" data-option={item.id} data-selected={item.id===selected||undefined}>
          <input type="radio" name={name} aria-label={item.label} aria-controls={controls} checked={item.id===selected} onChange={()=>onSelect(item.id)}/>
          {Icon?<Icon size={16} strokeWidth={1.6} aria-hidden="true"/>:!plain&&<i aria-hidden="true" style={{backgroundColor:colorFor(item,item.colorIndex??index)}}/>}
          <span>{item.label}</span>
        </label>
      </React.Fragment>
    })}
    <span ref={marker} className="lg-protocol-marker" aria-hidden="true"/>
  </div>
}

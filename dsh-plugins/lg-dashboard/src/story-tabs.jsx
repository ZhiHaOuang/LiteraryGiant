import React,{useLayoutEffect,useRef} from 'react'

// Share the selected segment's actual geometry with the module switch, filters
// and vocabulary. ResizeObserver also covers a late font or label change.
export function useStoryMarker(nav,value){
 useLayoutEffect(()=>{
  const row=nav.current,button=row.querySelector('[aria-pressed=true]')
  if(!button)return
  const position=()=>{
   row.style.setProperty('--active-x',button.offsetLeft+'px')
   row.style.setProperty('--active-y',button.offsetTop+'px')
   row.style.setProperty('--active-width',button.offsetWidth+'px')
  }
  position()
  const observer=new ResizeObserver(position)
  observer.observe(row)
  for(const item of row.children)observer.observe(item)
  return ()=>observer.disconnect()
 },[nav,value])
}

export function StoryTabs({label,items,value,onChange,dropdown=false}){
 const nav=useRef(null)
 useStoryMarker(nav,value)
 return <>
  <nav ref={nav} className="lgd-segment lgd-section-tabs lgd-sliding-tabs" aria-label={label} hidden={dropdown}>
   {items.map(([id,title])=><button type="button" key={id} aria-pressed={value===id} onClick={()=>onChange(id)}>{title}</button>)}
  </nav>
  <select aria-label={label} className={'lgd-compact-tabs'+(dropdown?' lgd-filter-select':'')} value={value} onChange={e=>onChange(e.target.value)}>
   {items.map(([id,title])=><option key={id} value={id}>{title}</option>)}
  </select>
 </>
}

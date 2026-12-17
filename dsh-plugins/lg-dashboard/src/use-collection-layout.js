import {createContext,useContext,useLayoutEffect,useState} from 'react'
import {peopleLayout} from './story-sections-data.js'

// The three landing pages share a content box. Seed new panes with its
// last measurement, then let their own observer handle local width changes.
export const CollectionWidth=createContext(null)
export function useCollectionLayout(browser,view,enabled){
 const hint=useContext(CollectionWidth)
 const [reflow]=useState(()=>({current:null,width:hint?.width??0}))
 const [layout,setLayout]=useState(()=>reflow.width?peopleLayout(reflow.width,view):{columns:1,pageSize:8})
 const [capacity,setCapacity]=useState(()=>reflow.width?{view,size:layout.pageSize}:null)
 useLayoutEffect(()=>{
  if(!enabled)return
  const el=browser.current
  let previousWidth=0,previousColumns=0,timer
  function measure(width){
   if(width<=0||width===previousWidth)return
   reflow.width=previousWidth=width
   const layout=peopleLayout(width,view)
   reflow.current?.resize(width,layout.columns)
   if(layout.columns===previousColumns&&!timer)return
   if(layout.columns!==previousColumns)setLayout(old=>old.columns===layout.columns&&old.pageSize===layout.pageSize?old:layout)
   clearTimeout(timer)
   const commit=()=>{
    timer=undefined
    setCapacity(old=>old?.view===view&&old.size===layout.pageSize?old:{view:view,size:layout.pageSize})
   }
   if(previousColumns)timer=setTimeout(commit,150)
   else commit()
   previousColumns=layout.columns
  }
  if(reflow.width)measure(reflow.width)
  const observer=new ResizeObserver(([entry])=>measure(entry.contentRect.width));observer.observe(el)
  return ()=>{observer.disconnect();clearTimeout(timer)}
 },[enabled,view,browser,reflow])
 const pageSize=enabled?(capacity?.size??8):8,ready=!enabled||capacity?.view===view
 return {layout,reflow,pageSize,ready}
}

import {useLayoutEffect,useRef,useState} from 'react'
import {peopleLayout} from './story-sections-data.js'

export function useCollectionLayout(browser,view,enabled){
 const reflow=useRef(null)
 const [layout,setLayout]=useState({columns:1,pageSize:8}),[capacity,setCapacity]=useState(null)
 useLayoutEffect(()=>{
  if(!enabled)return
  const el=browser.current
  let previousWidth=0,previousColumns=0,timer
  function measure(width){
   if(width<=0||width===previousWidth)return
   previousWidth=width
   const layout=peopleLayout(width,view)
   reflow.current?.resize(width,layout.columns)
   if(layout.columns===previousColumns&&!timer)return
   if(layout.columns!==previousColumns)setLayout(layout)
   clearTimeout(timer)
   const commit=()=>{
    timer=undefined
    setCapacity(old=>old?.view===view&&old.size===layout.pageSize?old:{view:view,size:layout.pageSize})
   }
   if(previousColumns)timer=setTimeout(commit,150)
   else commit()
   previousColumns=layout.columns
  }
  measure(el.clientWidth)
  const observer=new ResizeObserver(([entry])=>measure(entry.contentRect.width));observer.observe(el)
  return ()=>{observer.disconnect();clearTimeout(timer)}
 },[enabled,view,browser])
 const pageSize=enabled?(capacity?.size??8):8,ready=!enabled||capacity?.view===view
 return {layout,reflow,pageSize,ready}
}

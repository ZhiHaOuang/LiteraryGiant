import {useEffect,useState} from 'react'

const dataVersions={storage:'lg.storydata.space.v1',chapters:'lg.storydata.chapters.v1',extracted:'lg.storydata.extracted.v1'}

export function useInventory(action,path,options,refresh) {
  const [state,setState]=useState({})
  const key=JSON.stringify({action,path,options})
  useEffect(()=>{
    const controller=new AbortController()
    async function load(){
      const response=await fetch('api/lg/storydata',{method:'POST',signal:controller.signal,headers:{'content-type':'application/json'},body:key})
      const {ok,value,error}=await response.json()
      if(!ok || !response.ok)throw Error(error && /^[\x20-\x7e]+$/.test(error)?error:'Could not read the book inventory. Refresh the bookshelf and try again.')
      const version=dataVersions[action]??'lg.storydata.inventory.v1'
      if(value?.version!==version)throw Error('Unsupported Story Data format.')
      if(!controller.signal.aborted)setState({key,value})
    }
    load().catch(error=>{if(!controller.signal.aborted)setState({key,error:error.message})})
    return ()=>controller.abort()
  },[key,refresh])
  return state.key===key?state:{}
}

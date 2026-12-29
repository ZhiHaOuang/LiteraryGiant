import {createContext,useContext,useEffect,useState} from 'react'

// Open proof panels depend on the edition of the containing record page.
// This is a local read key only, never sent with a protocol request.
export const RecordEdition=createContext(null)

const dataVersions={extractionComparisons:'lg.storydata.extraction-comparisons.v1',extractionQuotes:'lg.storydata.extraction-quotes.v1',extractionPassages:'lg.storydata.extraction-passages.v1',reviewPassages:'lg.storydata.review-passages.v1',passageRecords:'lg.storydata.passage.v1',retiredBeliefs:'lg.storydata.retired-beliefs.v1',mainQuotes:'lg.storydata.main-quotes.v1',summaryChange:'lg.storydata.summary-change.v1',nameQuotes:'lg.storydata.name-quotes.v1',nameSources:'lg.storydata.name-sources.v1',references:'lg.storydata.references.v1',earlier:'lg.storydata.earlier.v1',study:'lg.storydata.study.v1',storage:'lg.storydata.space.v1',chapters:'lg.storydata.chapters.v1',extracted:'lg.storydata.extracted.v1'}

export function useInventory(action,path,options,refresh) {
  const [state,setState]=useState({})
  const edition=useContext(RecordEdition)
  const key=JSON.stringify({action,path,options})
  useEffect(()=>{
    const controller=new AbortController()
    async function load(){
      const response=await fetch('api/lg/storydata',{method:'POST',signal:controller.signal,headers:{'content-type':'application/json'},body:key})
      const {ok,value,error}=await response.json()
      if(!ok || !response.ok)throw Error(error && /^[\x20-\x7e]+$/.test(error)?error:'Could not read the book inventory. Refresh the bookshelf and try again.')
      const version=dataVersions[action]??'lg.storydata.inventory.v1'
      if(value?.version!==version)throw Error('Unsupported Story Data format.')
      if(!controller.signal.aborted)setState({key,edition,value,refresh})
    }
    load().catch(error=>{if(!controller.signal.aborted)setState({key,edition,error:error.message})})
    return ()=>controller.abort()
  },[key,refresh,edition])
  return state.key===key&&state.edition===edition?state:{}
}

import {useEffect,useMemo,useRef,useState} from 'react'
import {pollOverview} from './api.js'
import {fetchOverviewBatch,rowsOfSnapshot,sessionsSnapshotOf,workspacesSnapshotOf} from './context-data.js'
import {pricesBookOf} from '../../dsh-context/src/client/modelPrices'
import priceSnapshot from 'lg-offline-prices'
import {unpackPrices} from './offline-prices.js'

export const offlinePrices=pricesBookOf(unpackPrices(priceSnapshot))

export function useContextRows(slotProps){
  const [batch,setBatch]=useState(),[error,setError]=useState(false)
  const snapshot=sessionsSnapshotOf(slotProps),workspaces=workspacesSnapshotOf(slotProps)
  const rows=useMemo(()=>rowsOfSnapshot(snapshot,workspaces,batch),[snapshot,workspaces,batch])
  const polling=useRef(null)
  useEffect(()=>{
    const poll=pollOverview(fetchOverviewBatch,value=>{setBatch(value);setError(false)},()=>setError(true))
    polling.current=poll
    void poll.refresh()
    return ()=>{poll.dispose();polling.current=null}
  },[])
  return {rows,ready:rows!==null&&snapshot?.phase!=='pending'&&batch!==undefined&&!error,error:error||(batch!==undefined&&rows===null),refresh:()=>polling.current?.refresh()}
}

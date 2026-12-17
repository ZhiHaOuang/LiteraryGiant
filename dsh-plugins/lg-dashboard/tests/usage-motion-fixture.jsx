// Synthetic render-only fixture; never written to an App ledger.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {makeOverviewUsage} from '../src/usage.tsx'
import styles from '../src/style.css'
import globalStyles from '../src/global.css'
import {StackedBars} from '../src/components/StackedBars.tsx'
import stackStyles from '../src/components/StackedBars.css'
const Usage=makeOverviewUsage({t:key=>({'ov.usage.title':'Last 7 Days','ov.usage.tokens':'Tokens','ov.usage.cost':'Cost','ov.usage.costTip':'Cost','ov.usage.empty':'No usage'}[key]??key),fmt:n=>String(n)})
const keys=Array.from({length:7},(_,i)=>'2026-11-'+String(6+i).padStart(2,'0'))
const initial=Object.fromEntries(keys.map((k,i)=>[k,{tokens:(i+1)*100,cost:i===2?null:(i+1)*.01}]))
function App(){const [days,setDays]=useState(initial);return <div className="lgd-page" style={{width:620,height:270,'--lgd-accent':'#d97757','--dsw-alias-bg-layer-1':'#fff','--dsw-alias-label-primary':'#222','--dsw-alias-label-secondary':'#777','--dsw-alias-border-l2':'#ddd'}}><style>{styles+globalStyles}</style><button onClick={()=>setDays({...days,[keys[6]]:{tokens:2000,cost:.8}})}>Change fixture</button><Usage days={days} currency="USD" today="2026-11-12"/></div>}
const step=3_600_000
const timeline={version:1,from:0,to:96*step,step,buckets:Array.from({length:96},(_,i)=>({
 from:i*step,to:(i+1)*step,roles:[{role:'writing',requests:1,known:1,input:100,output:20,
  inputAllocation:{system:60,schemas:40},outputAllocation:{text:15,reasoning:5}}]
}))}
createRoot(document.getElementById('root')).render(<><App/><section className="lgt-time-groups" style={{width:640}}>
 <style>{stackStyles}</style><StackedBars timeline={timeline} groupRole="writing" title="Writing"/>
</section></>)

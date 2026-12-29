import React from 'react'
import {useQuoteNavigation} from './main-quotes.jsx'
import {ReviewDisclosure} from './registration-value.jsx'
import {summaryCitations} from './record-examples.js'
import {useInventory} from './use-inventory.js'

function Quotes({path,reference,target,groups,reload}){
  const [{offset,edition},turn]=React.useState({offset:0})
  const {value,error}=useInventory('nameQuotes',path,{...reference,offset,edition})
  const navigation=useQuoteNavigation(value,error)
  const changed=<div role="alert">同名依据可能已变化。<button type="button" onClick={reload}>重新核对</button></div>
  if(error)return changed
  if(!value)return <small role="status">正在核对原引…</small>
  const {items,limit,total,mentions}=value
  if(JSON.stringify(value.groups)!==JSON.stringify(groups)||value.offset!==offset||!value.edition||
    edition&&value.edition!==edition||limit!==4||!Number.isSafeInteger(total)||total<=offset||
    !Number.isSafeInteger(mentions)||mentions<0||mentions>total||
    !Array.isArray(items)||items.length!==Math.min(limit,total-offset))return changed
  const rows=items.map((row,i)=>{
    if(!Number.isSafeInteger(row?.group)||typeof row.quote!=='string'||!row.quote.trim()||
      !groups[row.group-1]?.some(p=>p.chapter===row.chapter&&p.scene===row.scene&&
        p.paragraph===row.paragraph&&p.sceneParagraph===row.sceneParagraph))return null
    const cite=summaryCitations({freshness:'current',sourcePositions:[row]})[0]
    if(!cite)return null
    const kind=row.mentioned?'含称呼':'上下文'
    return <blockquote key={offset+i}>
      <cite>资料 {row.group} · {cite} · {kind}</cite>{row.quote}
    </blockquote>
  })
  if(!rows.every(Boolean))return changed
  const go=to=>turn({offset:to,edition:value.edition})
  return <>
    <small>{total} 条中有 {mentions} 条含“{target}”，仅供比对。</small>
    {rows}
    {navigation(go)}
  </>
}

function Locations({path,group,reload}){
  const {id,revision,key}=group
  const {value,error}=useInventory('nameSources',path,{id,revision,key})
  if(error)return <div role="alert">资料已变更或暂不可读。<button type="button" onClick={reload}>重新核对</button></div>
  if(!value)return <small role="status">正在核对同名记录…</small>
  const rows=Array.isArray(value.items)?value.items.map(sourcePositions=>
    summaryCitations({freshness:'current',sourcePositions})):[]
  if(rows.length<2||rows.some(row=>!row.length))return <small>同名或别名有重合，暂无可完整对照的提取依据。</small>
  return <>
    <small>同名记录可能指同一人，请核对提取依据。</small>
    {rows.map((lines,i)=><div key={i}><small>资料 {i+1} · {lines.join(' / ')}</small></div>)}
    <div className="lg-main-quotes" tabIndex={-1}>
      <ReviewDisclosure label="对照提取原引">
        <Quotes path={path} reference={{id,revision,key}} target={group.target} groups={value.items} reload={reload}/>
      </ReviewDisclosure>
    </div>
  </>
}

export function NameSources({path,group}){
  const [attempt,reload]=React.useState(0)
  return <ReviewDisclosure key={JSON.stringify([path,group])} label={group.target+' · 同名待辨'}>
    <div><small>这些判断按称呼登记，尚未绑定具体人物。</small></div>
    <Locations key={attempt} path={path} group={group} reload={()=>reload(i=>i+1)}/>
  </ReviewDisclosure>
}

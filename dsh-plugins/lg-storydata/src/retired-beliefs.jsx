import React,{useState} from 'react'
import {beliefHeading,BeliefStatement,ReviewDisclosure} from './registration-value.jsx'
import {summaryCitations} from './record-examples.js'
import {useInventory} from './use-inventory.js'

function Context({rows,label}){
  return rows.map((row,i)=><blockquote key={i}>
    <cite>{label} · {summaryCitations({freshness:'current',sourcePositions:[row]})[0]}</cite>
    {row.quote}
  </blockquote>)
}

function RetiredItem({item}){
  const {title,revision,status,value,targetAmbiguous,original,withdrawal}=item
  return <article>
    <small>{title} · v{revision-1} → v{revision}</small>
    {status==='verified'?<>
      <div><strong>{beliefHeading(value)}</strong>{targetAmbiguous&&<small> · 同名待辨</small>}</div>
      <div>曾经<BeliefStatement value={value}/> · {value.method}</div>
      <Context label="原依据" rows={original}/>
      <Context label="撤下依据" rows={withdrawal}/>
    </>:<div>来源已变化，暂不展示旧判断和引文。</div>}
  </article>
}

function History({path,scope,compact}){
  const [page,go]=useState({offset:0})
  const [attempt,retry]=useState(0)
  const {value,error}=useInventory('retiredBeliefs',path,{...scope,...page},attempt)
  const {offset,edition,items,more,limit}=value??{}
  if(error||value&&(offset!==page.offset||page.edition&&edition!==page.edition||limit!==3||
    !Array.isArray(items)||items.length>limit||more&&(!edition||items.length!==limit))){
    return <div role="alert">{compact?'Refresh to verify the history.':'请刷新后核对历史。'}
      <button type="button" onClick={()=>{go({offset:0});retry(n=>n+1)}}>{compact?'Retry':'重试'}</button>
    </div>
  }
  if(!value)return <small role="status">{compact?'Checking sources…':'正在核对…'}</small>
  if(!items.length)return <small>{compact?'No retired beliefs.':'还没有撤下的判断。'}</small>
  return <>
    <small>仅供回看。撤下不代表人物已相信相反的结论。</small>
    {items.map((item,i)=><RetiredItem key={offset+i} item={item}/>)}
    {!!(offset||more)&&<div className="lg-quote-nav">
      <button type="button" disabled={!offset} onClick={()=>go({offset:offset-limit,edition})}>{compact?'Previous':'上一页'}</button>
      <small aria-live="polite">{offset+1}–{offset+items.length}</small>
      <button type="button" disabled={!more} onClick={()=>go({offset:offset+limit,edition})}>{compact?'Next':'下一页'}</button>
    </div>}
  </>
}

// Book-level history remains accessible even after a person's last belief
// leaves Main. Opening either disclosure is the only way to fetch quotes.
export function RetiredBeliefs({path,item,refresh,compact=false}){
  if(!path||!compact&&(!item?.id||item.revision<2||item.module!=='core@2.state'))return null
  const scope=compact?{}:{id:item.id,revision:item.revision}
  return <div className="lg-main-quotes lg-retired-beliefs">
    <ReviewDisclosure key={JSON.stringify([path,scope,refresh])} label={compact?'Retired beliefs · entire book':'查看已撤下判断'}>
      <History {...{path,scope,compact}}/>
    </ReviewDisclosure>
  </div>
}

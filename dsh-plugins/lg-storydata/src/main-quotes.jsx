import {isNarrative} from './narrative-items.js'
import React,{useState} from 'react'
import {baseRegistration} from './registration.js'
import {ReviewDisclosure} from './registration-value.jsx'
import {summaryCitations} from './record-examples.js'
import {useInventory} from './use-inventory.js'

function memberLabels(category,facet){
  const field=baseRegistration.categories.find(g=>g.id===category).fields.find(f=>f.id===facet)
  return new Map(field.shape.members.map(m=>[m.id,m.label]))
}
const skill=memberLabels('ability','skill'),bond=memberLabels('relation','bond')
function describe(row,entry,owner){
  const line=summaryCitations({freshness:'current',sourcePositions:[row]})[0]
  if(!line||typeof row.quote!=='string'||!row.quote)return
  const labels=(row.members??[]).map(member=>{
    if(member==='uses'&&row.uses?.length)return row.uses.join('、')
    const name=entry?.facet==='bond'&&member==='attitude'&&owner?owner+'的态度':
      (entry?.facet==='bond'?bond:skill).get(member)
    return name&&entry.structured?.[member]===null?'撤下'+name:name
  })
  return [...labels,line].filter(Boolean).join(' · ')
}

// Changing pages unmounts the controls while sources are rechecked.
// Park keyboard focus locally. Restore it only if the reader stayed here.
export function useQuoteNavigation(value,error){
  const pending=React.useRef(null)
  React.useLayoutEffect(()=>{
    if(!pending.current||!value&&!error)return
    const {box,direction}=pending.current
    pending.current=null
    if(box.ownerDocument.activeElement!==box)return
    const next=box.querySelector('.lg-quote-nav button:'+direction+'-child:enabled')??
      box.querySelector('.lg-quote-nav button:enabled, [role="alert"] button')??box.querySelector('summary')
    next?.focus()
  },[value,error])
  return (turn,compact=false)=>{
    const {total,offset,limit,items}=value
    if(total<=limit)return null
    const change=(event,direction,to)=>{
      const box=event.currentTarget.closest('.lg-main-quotes')
      if(box&&event.detail===0){
        pending.current={box,direction}
        box.focus({preventScroll:true})
      }
      turn(to)
    }
    return <div className="lg-quote-nav">
      <button type="button" disabled={!offset} onClick={e=>change(e,'first',offset-limit)}>{compact?'Previous':'上一页'}</button>
      <small aria-live="polite">{offset+1}–{offset+items.length} / {total}</small>
      <button type="button" disabled={offset+limit>=total} onClick={e=>change(e,'last',offset+limit)}>{compact?'Next':'下一页'}</button>
    </div>
  }
}

function Excerpts({path,options,entry,owner,places,verified,compact,inline,extraction,children}){
  const [offset,turn]=useState(0)
  const [attempt,retry]=useState(0)
  const {value,error}=useInventory(extraction?'extractionQuotes':'mainQuotes',path,{...options,offset},attempt)
  const navigation=useQuoteNavigation(value,error)
  if(error)return <div role="alert">{compact?'Could not verify the source.':'暂时无法核对原引。'}
    <button type="button" onClick={()=>retry(n=>n+1)}>{compact?'Retry':'重试'}</button></div>
  if(!value)return <small role="status">{compact?'Checking sources…':'正在核对…'}</small>
  const {items,total,limit}=value
  const captions=Array.isArray(items)&&items.map(row=>describe(row,entry,owner))
  // The book may have been reordered since the card loaded.
  const listed=(points,row)=>points?.some(p=>p.chapter===row.chapter&&p.scene===row.scene&&
    p.paragraph===row.paragraph&&p.sceneParagraph===row.sceneParagraph)
  function moved(row){
    if(extraction){
      if(!extraction.chapters.includes(row.chapter))return true
      if(options.chapter)return value.sourceTotal!==extraction.count||total>value.sourceTotal||
        value.chapter!==options.chapter.number||row.chapter!==value.chapter
      return extraction.count!==total
    }
    if(!verified)return places?.length&&!listed(places,row)
    if(!row.members?.length||row.members.some(k=>!listed(verified.fields[k],row)))return true
    return row.uses?.some(label=>!listed(verified.uses.find(use=>use.label===label)?.positions,row))
  }
  if(!captions?.length||value.scope!==options.scope||value.offset!==offset||!Number.isSafeInteger(total)||limit!==4||
    items.length!==Math.min(limit,total-offset)||!captions.every(Boolean)||items.some(moved))
    return <small role="alert">{compact?'Refresh to locate these sources.':'请刷新后核对当前章段。'}</small>
  return <>
    {items.map((row,i)=><blockquote key={offset+i}>{(!inline||total>1)&&<cite>{captions[i]}</cite>}{row.quote}</blockquote>)}
    {navigation(turn,compact)}
    {children}
  </>
}

export function ExtractedQuotes({path,item,chapters,compact=true,chapter,children}){
  const {id,revision,citationCount:count}=item
  if(!path||!count||!chapters.length)return null
  const label=chapter?'Cited text · Ch. '+chapter.number:compact?'Cited text · '+count:
    (children?'原引与同段登记':'原引')+' · '+count+' 处'
  return <div className="lg-main-quotes" tabIndex={-1}>
    <ReviewDisclosure key={JSON.stringify([path,id,revision,chapters,chapter])} label={label}>
      <Excerpts compact={compact} path={path} options={{id,revision,chapter}} extraction={{chapters,count}}>{children}</Excerpts>
    </ReviewDisclosure>
  </div>
}

export function MainQuotes({path,item,entry=item,compact=false,inline=false}){
  const {id,module,section,revision}=item
  const summary=isNarrative(section,module)&&['plot','world'].includes(section)
  const typed=section==='people'&&(module==='core@2.state'&&entry.facet==='knowledge'||
    module==='core@2.ability'&&entry.facet==='skill'||module==='core@2.relation'&&entry.facet==='bond')
  const proof=typed&&(item.entryProof?.[entry.key]??item.beliefProof??item.skillProof)
  const partial=typed&&entry.facet==='skill'&&proof?.freshness==='stale'&&proof.fieldPositions?.name?.length>0
  if(!path||!id||!revision||(!summary&&!typed)||entry.suspended||proof?.reviewPending||
    !partial&&(proof?.freshness??item.freshness)!=='current')return null
  const options={id,module,section,revision,...typed&&{key:entry.key},...partial&&{scope:'verified-members'}}
  const places=proof?.sourcePositions??item.sourcePositions
  const verified=partial&&{
    fields:{...proof.fieldPositions,uses:proof.fieldPositions.uses??
      [...proof.usePositions??[],...proof.useGroups??[]].flatMap(group=>group.positions)},
    uses:entry.structured?.uses?.length===1?[{label:entry.structured.uses[0],positions:proof.fieldPositions.uses}]:proof.usePositions??[]
  }
  const label=partial?(compact?'Verified sources only':'查看仍有效的原句'):
    compact?'Source text':entry.facet==='bond'&&item.title?'查看原句 · '+item.title+'的档案':'查看原句'
  const body=<Excerpts owner={item.title} {...{path,options,entry,places,verified,compact,inline}}/>
  return <div className="lg-main-quotes" tabIndex={-1}>
    {inline?body:<ReviewDisclosure key={JSON.stringify([path,options,places,verified])} label={label}>
      {body}
    </ReviewDisclosure>}
  </div>
}

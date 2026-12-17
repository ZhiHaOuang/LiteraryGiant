import React,{useState} from 'react'
import {Card,number} from './charts.jsx'
import {Icon} from './icons.jsx'

const pageSize=4

export function AuthorDocuments({book,t,state}){
 const [selected,setSelected]=useState('characters'),[page,setPage]=useState(0)
 const [preview,setPreview]=useState(null)
 const groups=[
  {id:'characters',icon:'person',rows:book.characters},
  {id:'plans',icon:'plot',rows:book.outlines},
 ]
 const active=groups.find(g=>g.id===selected&&g.rows.length)||groups.find(g=>g.rows.length)
 const pages=Math.ceil((active?.rows.length??0)/pageSize),current=Math.max(0,Math.min(page,pages-1))
 const go=index=>{setPage(index);setPreview(null)}
 const menu=<div className={active?'lgd-segment lgd-doc-types':'lgd-doc-types'} role="group" aria-label={t('storyMaterials')}>
  {groups.map(({id,icon,rows})=>{
   const label=<><Icon name={icon}/>{t(id)}<b>{number(rows.length)}</b></>
   return active?<button type="button" key={id} disabled={!rows.length} aria-pressed={id===active.id}
    onClick={()=>{if(id!==active.id){setSelected(id);go(0)}}}>{label}</button>:<span key={id}>{label}</span>
  })}
 </div>
 return <Card icon="edit" title={t('storyMaterials')} className="lgd-author-docs" meta={menu}>
  {active&&<div className="lgd-doc-list" role="list" aria-label={t(active.id)}>
   {active.rows.slice(current*pageSize,(current+1)*pageSize).map(doc=>{
    const expandable=doc.summary&&active.rows.length>1,open=!expandable||preview===doc.id
    const title=<><strong>{doc.title}</strong><span className="lgd-badge">{state(doc.state)}</span></>
    return <div key={doc.id} role="listitem">
     {expandable?<button type="button" className="lgd-doc-title" aria-expanded={open} onClick={()=>setPreview(open?null:doc.id)}>
      <span aria-hidden="true">{open?'−':'+'}</span>{title}
     </button>:<div className="lgd-doc-title">{title}</div>}
     {doc.summary&&open&&<p>{doc.summary}</p>}
    </div>
   })}
  </div>}
  {pages>1&&<nav className="lgd-pager" aria-label={t('storyMaterials')}>
   <button type="button" disabled={!current} onClick={()=>go(current-1)}>{t('previous')}</button>
   <span aria-live="polite">{current+1} / {pages}</span>
   <button type="button" disabled={current+1>=pages} onClick={()=>go(current+1)}>{t('next')}</button>
  </nav>}
 </Card>
}

import React,{useState} from 'react'
import {ChevronRight} from 'lucide-react'
import {storySectionLabels as sections} from '../../lg-books/src/story-data/labels.js'

const format=n=>n.toLocaleString('en-US')

// The server groups IDs within the active search, before applying this
// selection. The counts therefore stay comparable across pages and groups.
export function MainIdIndex({index,selected,onChange}){
  const [open,setOpen]=useState(!!selected)
  const rows=Object.entries(sections)
  const total=key=>rows.reduce((n,[id])=>n+index[id][key],0)
  const same=index&&total('same'),separate=index&&total('separate')
  const label=(id,kind)=>id+' · '+(kind==='same'?'Same ID':'No match')
  const toggle=id=>{if(index)onChange(selected===id?undefined:id)}
  const count=n=>index?format(n):'…'
  const cell=(id,title,kind,n)=>{
    const key=id?id+'.'+kind:kind
    return <td><button type="button" aria-pressed={selected===key} disabled={!!index&&!n&&selected!==key}
      aria-disabled={!index||!n&&selected!==key} aria-label={label(title,kind)+' · '+count(n)}
      onClick={()=>toggle(key)}>{count(n)}</button></td>
  }
  const [group,kind]=selected?.split('.')??[]
  const active=selected==='other'?'Other records':selected&&label(kind?sections[group]:'All',kind??group)
  return <details className="lg-character-fields lg-main-id-index" aria-busy={!index}
    open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary><ChevronRight size={14} aria-hidden="true"/>Compare Main IDs
      {index&&<small>{active??(format(same)+' of '+format(same+separate)+' matched · '+format(index.other)+' other')}</small>}
    </summary>
    <section className="lg-id-body">
      <table aria-label="Extracted records by Main ID">
        <thead><tr><th scope="col">Section</th><th scope="col">Same ID</th><th scope="col">No match</th></tr></thead>
        <tbody>{rows.map(([id,title])=><tr key={id}><th scope="row">{title}</th>
          {cell(id,title,'same',index?.[id].same)}{cell(id,title,'separate',index?.[id].separate)}
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th>{cell('','All','same',same)}{cell('','All','separate',separate)}</tr></tfoot>
      </table>
      <aside>
        <button type="button" aria-pressed={selected==='other'} disabled={!!index&&!index.other&&selected!=='other'}
          aria-disabled={!index||!index.other&&selected!=='other'}
          onClick={()=>toggle('other')}>Other types or inactive · {count(index?.other)}</button>
        <p>IDs only. Open Main to see which details were kept.</p>
      </aside>
    </section>
  </details>
}

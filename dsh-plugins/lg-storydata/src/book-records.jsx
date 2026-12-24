import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {ChartNoAxesCombined,ChevronRight,ClipboardList,ListFilter} from 'lucide-react'
import {storyFieldLabels,storySectionLabels as sections} from '../../lg-books/src/story-data/labels.js'
import {term} from './record-examples.js'
import {englishCharacterGroups} from './character-core-labels.js'
import {moduleFor} from './registration.js'
import {RegistrationValue} from './registration-value.jsx'
import {BookStorage,ChapterMetrics} from './book-metrics.jsx'
import {Modes,PanelHeader} from './usage-card.jsx'
import {useInventory} from './use-inventory.js'

const types={entity:'Entity',role_assignment:'Narrative Role',portrait:'Character Profile',state:'State',knowledge:'Knowledge',relation:'Relationship',event:'Event',analysis:'Analysis',thread:'Plot Thread',plan:'Plan',requirement:'Requirement',revelation:'Revelation',world_rule:'World Rule',scene:'Scene'}
const approvals={candidate:'Candidate',confirmed:'Confirmed',rejected:'Rejected',withdrawn:'Withdrawn'}
const format=n=>n==null?'—':n.toLocaleString('en-US')
const sum=(rows,key,value)=>rows.reduce((n,row)=>n+(row[key]===value?row.count:0),0)
const iconProps={size:14,strokeWidth:1.6,'aria-hidden':true}

function Progress({label,value,total}){
  return <div className="lg-book-progress">
    <span>{label}</span><b>{format(value)} / {format(total)}</b>
    <div aria-hidden="true"><i style={{width:(total?100*value/total:0)+'%'}}/></div>
  </div>
}

function BookStatus({book,chapters,onFilter}){
  const data=chapters.value
  const signals=[['candidates','Candidate versions'],['facts','Canonical facts'],['proposals','Fact proposals'],
    ['foreshadowing','Open or planned threads'],['issues','Open review issues']]
  return <>
    <section className="lg-space-card" aria-label="Book Status">
      <PanelHeader title="Book Status" icon={<ChartNoAxesCombined {...iconProps}/>}/>
      {data?.written!=null&&<>
        <Progress label="Chapters with text" value={data.written} total={data.chapters.length}/>
        <Progress label="Chapters cited" value={data.chapters.filter(c=>c.records>0).length} total={data.chapters.length}/>
      </>}
      {data?.counts?<dl>{signals.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{format(data.counts[key])}</dd></div>)}</dl>
        :<p>{chapters.error?'Book status unavailable.':data?'Refresh to load book status.':'Reading book…'}</p>}
    </section>
    <section className="lg-space-card" aria-label="Record Breakdown">
      <PanelHeader title="Record Breakdown" icon={<ListFilter {...iconProps}/>}/>
      <h3>Main entries</h3>
      {Object.entries(sections).map(([id,title])=>{
        const count=sum(book.groups,'section',id)
        return <button key={id} type="button" className="lg-book-tally" disabled={!count}
          onClick={()=>onFilter('book',{section:id})}><span>{title}</span><strong>{format(count)}</strong></button>
      })}
      <h3>Extracted records</h3>
      {Object.entries(approvals).map(([id,title])=>{
        const count=sum(book.extracted,'approval',id)
        return <button key={id} type="button" className="lg-book-tally" disabled={!count}
          onClick={()=>onFilter('extracted',{approval:id})}><span>{title}</span><strong>{format(count)}</strong></button>
      })}
    </section>
  </>
}

function Filter({label,all,items,value,onChange}){
  return <select aria-label={label} value={value??''} onChange={e=>onChange(e.target.value||undefined)}>
    <option value="">{all}</option>
    {items.map(([id,text])=><option key={id} value={id}>{text}</option>)}
  </select>
}

// A field is in use once per book, no matter how many values or people use it.
// The two character catalogs are independent and do not share a denominator.
function CharacterFields({book,groups,onFilter}){
  const counts=new Map(book.groups.filter(r=>r.section==='people'&&r.facet)
    .map(r=>[r.module+'/'+r.facet,r.count]))
  if(!counts.size)return null
  return ['core@2.','core@1.'].map(prefix=>{
    const modules=[...groups].filter(([id,group])=>id.startsWith(prefix)&&group.facets.length)
    const fields=modules.flatMap(([id,group])=>group.facets.map(f=>id+'/'+f.id))
    const used=fields.filter(key=>counts.has(key)).length
    if(!used)return null
    return <details key={prefix} className="lg-character-fields">
      <summary><ChevronRight {...iconProps}/>{prefix==='core@2.'?'Character fields':'Legacy character fields'}
        <small>{used} / {fields.length} used</small>
      </summary>
      {modules.map(([id,group])=><div key={id} role="group" aria-label={group.label}>
        <strong>{group.label}</strong>
        <div>{group.facets.map(f=>{
          const n=counts.get(id+'/'+f.id)
          return <button key={f.id} type="button" disabled={!n} onClick={event=>{
            event.currentTarget.closest('details').open=false
            onFilter('book',{section:'people',module:id,facet:f.id})
          }}>{f.label}{n?' · '+format(n):''}</button>
        })}</div>
      </div>)}
    </details>
  })
}

function RecordFilters({book,chapters,extracted,groups,filters,change}){
  const [input,setInput]=useState(filters.query??'')
  const group=groups.get(filters.module)
  const rows=book.groups.filter(r=>!filters.section||r.section===filters.section)
  const moduleIds=[...new Set(rows.map(r=>r.module))]
  const fields=group?.facets.filter(f=>rows.some(r=>r.module===filters.module&&r.facet===f.id))
  const typesInUse=[...new Set(book.extracted.map(row=>row.type))]
  const typed=book.extracted.filter(r=>!filters.approval||r.approval===filters.approval)
  const typeOptions=typesInUse.map(id=>[id,(types[id]??id)+
    (filters.query||filters.chapter?'':' · '+format(sum(typed,'type',id)))])
  const links=chapters?.chapters.flatMap((c,i)=>c.records?[[c.id,(i+1)+' · '+c.title]]:[])??[]
  useEffect(()=>{
    if(input.trim()===(filters.query??''))return
    const timer=setTimeout(()=>change({query:input.trim()||undefined}),220)
    return ()=>clearTimeout(timer)
  },[input,filters.query,change])
  return <div className="lg-record-filters">
    <input type="search" aria-label="Search records" placeholder={extracted?'Title or summary':'Title or value'}
      maxLength={100} value={input} onChange={e=>setInput(e.target.value)}/>
    {extracted?<><Filter label="Record type" all="All types" items={typeOptions}
      value={filters.type} onChange={type=>change({type})}/>
      <Filter label="Approval" all="All statuses" items={Object.entries(approvals)}
        value={filters.approval} onChange={approval=>change({approval})}/>
      {!!links.length&&<Filter label="Source chapter" all="All chapters" items={links}
        value={filters.chapter} onChange={chapter=>change({chapter:chapter?Number(chapter):undefined})}/>}</>
    :<><Filter label="Section" all="All sections" items={Object.entries(sections)}
        value={filters.section} onChange={section=>change({section,module:undefined,facet:undefined})}/>
      <Filter label="Module" all="All modules" value={filters.module} onChange={module=>change({module,facet:undefined})}
        items={moduleIds.map(id=>[id,(groups.get(id)?.label??id)+' · '+format(sum(rows,'module',id))])}/>
      {!!fields?.length&&<Filter label="Category" all="All categories" value={filters.facet}
        onChange={facet=>change({facet})} items={fields.map(f=>[f.id,f.label+' · '+format(sum(rows.filter(r=>r.module===filters.module),'facet',f.id))])}/>}</>}
  </div>
}

// One heading per dossier on this page. A dossier can span several modules.
function MainEntries({items,groups}){
  const dossiers=new Map()
  for(const item of items){
    const key=JSON.stringify([item.section,item.id])
    if(!dossiers.has(key))dossiers.set(key,[])
    dossiers.get(key).push(item)
  }
  return Array.from(dossiers,([key,entries])=>{
    const {title,section}=entries[0]
    return <article className="lg-record-item" key={key}>
      <header><strong>{title}</strong><small>{sections[section]}</small></header>
      <dl className="lg-main-fields">{entries.map(item=>{
        const group=groups.get(item.module),field=group?.facets.find(f=>f.id===item.facet)
        return <div key={JSON.stringify([item.module,item.key])} data-shared-label={field?.label&&field.shape?.members?.[0]?.label===field.label||undefined}>
          <dt>{field?.label??item.facet??group?.label??item.module}</dt>
          <dd>{item.structured!==undefined&&field?.shape?
            <RegistrationValue shape={field.shape} value={item.structured} compact/>:<span>{item.value}</span>}
            {(item.scope||item.tags.length>0||item.suspended)&&<small>{[item.suspended&&'暂停 · '+item.suspended,item.scope,...item.tags].filter(Boolean).join(' · ')}</small>}
          </dd>
        </div>
      })}</dl>
    </article>
  })
}

function ExtractedEntry({item,order}){
  const positions=item.chapters.map(id=>order.get(id)).filter(Boolean).sort((a,b)=>a-b)
  return <details className="lg-record-item lg-extracted">
    <summary>
      <ChevronRight {...iconProps}/>
      <span><strong>{item.title}</strong>
        <small>{positions.length?'Ch. '+positions.join(', '):item.chapters.length?'Chapter unavailable':'No linked chapter'}
          {item.versionChanged&&<b> · Source version changed</b>}</small>
      </span>
      <small>{types[item.type]??item.type}</small>
      <small className="lg-record-approval" data-state={item.approval}>{approvals[item.approval]}</small>
    </summary>
    {item.summary&&item.summary.replace(/[。.]$/,'')!==item.title&&<p>{item.summary}</p>}
    <dl className="lg-main-fields" lang="zh-CN">{item.attributes?.map(({id,values,choice})=>
      <div key={id}><dt>{storyFieldLabels[id]??id}</dt><dd>{(choice?values.map(term):values).join('、')}</dd></div>)}</dl>
  </details>
}

function RecordPage({state,extracted,groups,chapters,move,clear}){
  const {value,error}=state
  const order=useMemo(()=>new Map(chapters?.chapters.map((c,i)=>[c.id,i+1])),[chapters])
  if(error)return <p role="alert">{error}</p>
  if(!value)return <p role="status">Reading records…</p>
  const {offset,total,limit,items}=value
  if(!total&&!clear)return <p role="status">{extracted?'No extracted records yet.':'No reviewed entries yet.'}</p>
  const reset=clear&&<button type="button" className="lg-reset-filters" onClick={clear}>Clear filters</button>
  if(!total)return <div className="lg-book-pages">
    <span role="status">{extracted?'No extracted records match these filters.':'No reviewed entries match these filters.'}</span>
    {reset}
  </div>
  return <>
    <div className="lg-book-pages">
      <span role="status">{format(offset+1)}–{format(Math.min(offset+limit,total))} of {format(total)}</span>
      {reset}
      {total>limit&&<div>
        <button type="button" aria-label="Previous records" disabled={offset===0} onClick={()=>move(offset-limit)}>‹</button>
        <button type="button" aria-label="Next records" disabled={offset+limit>=total} onClick={()=>move(offset+limit)}>›</button>
      </div>}
    </div>
    {extracted?items.map(r=><ExtractedEntry key={r.revision??r.id} item={r} order={order}/>):<MainEntries items={items} groups={groups}/>}
  </>
}

export function BookUsage({book,protocol,registration,storage,refresh}){
  const chapters=useInventory('chapters',book.path,{details:true},refresh)
  const groups=useMemo(()=>new Map([
    ['core@1.summary',{label:'Summary',facets:[]}],
    ...englishCharacterGroups(protocol.groups).map(g=>[g.module,g]),
    ...registration.categories.map(c=>[moduleFor(c.id),{label:c.label,facets:c.fields}])
  ]),[protocol,registration])
  const [action,setAction]=useState(book.main||!book.records?'book':'extracted')
  const [filters,setFilters]=useState({}),[generation,setGeneration]=useState(0)
  const [offset,setOffset]=useState(0),reader=useRef(null)
  const extracted=action==='extracted'
  const filtered=Object.values(filters).some(v=>v!==undefined)
  const state=useInventory(action,book.path,{...filters,offset,...!extracted&&{limit:8,pageOnly:true}},refresh)
  useEffect(()=>{
    if(offset&&state.value&&offset>=state.value.total)setOffset(0)
  },[offset,state.value])
  const change=useCallback(patch=>{
    setOffset(0)
    setFilters(current=>({...current,...patch}))
  },[])
  function browse(view,selected){
    setAction(view);setFilters(selected??{});setOffset(0);setGeneration(n=>n+1)
    if(selected){
      reader.current.focus({preventScroll:true})
      reader.current.scrollIntoView({block:'start'})
    }
  }
  return <div className="lg-book-library">
    <div className="lg-book-primary">
      <ChapterMetrics chapters={chapters} recordCount={book.records} onRecords={chapter=>browse('extracted',{chapter})}/>
      <section className="lg-space-card lg-record-list" aria-label="Story Records" ref={reader} tabIndex={-1}>
        <PanelHeader title="Story Records" icon={<ClipboardList {...iconProps}/>}>
          <Modes name="Record view" value={action} onChange={view=>browse(view)}
            items={[['book','Main · '+format(book.main)],['extracted','Extracted · '+format(book.records)]]}/>
        </PanelHeader>
        {!extracted&&<CharacterFields book={book} groups={groups} onFilter={browse}/>}
        {(filtered||(extracted?book.records:book.main)>0)&&<RecordFilters key={generation} book={book}
          chapters={chapters.value} groups={groups} filters={filters} extracted={extracted} change={change}/>}
        <RecordPage state={state} extracted={extracted} groups={groups} chapters={chapters.value} move={setOffset}
          clear={filtered?()=>browse(action):null}/>
      </section>
    </div>
    <div className="lg-book-side">
      <BookStorage storage={storage} path={book.path}/>
      <BookStatus book={book} chapters={chapters} onFilter={browse}/>
    </div>
  </div>
}

import {domainLabel,isNarrative,progressModule,ruleModule,tracks} from './narrative-items.js'
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {ChartNoAxesCombined,ChevronRight,ClipboardList,ListFilter} from 'lucide-react'
import {storyFieldLabels,storyTypeSections,storySectionLabels as sections} from '../../lg-books/src/story-data/labels.js'
import {term} from './record-examples.js'
import {englishCharacterGroups} from './character-core-labels.js'
import {moduleFor} from './registration.js'
import {BeliefBasis,BeliefCheck,BeliefEdition,beliefHeading,BeliefStatement,ReviewLocations,RecordLocation,RegistrationValue,ReviewDisclosure,SummaryValue} from './registration-value.jsx'
import {ExtractedQuotes,MainQuotes} from './main-quotes.jsx'
import {RetiredBeliefs} from './retired-beliefs.jsx'
import {NameSources} from './name-sources.jsx'
import {sameNameGroup} from './name-sources-view.js'
import {ExtractedPassages,SummaryReferences} from './summary-references.jsx'
import {MainIdIndex} from './main-id-index.jsx'
import {BookStorage,ChapterMetrics} from './book-metrics.jsx'
import {Modes,PanelHeader} from './usage-card.jsx'
import {observeStory} from '../../lg-books/src/story-data/observe.js'
import {RecordEdition,useInventory} from './use-inventory.js'

const types={entity:'Entity',role_assignment:'Narrative Role',portrait:'Character Profile',state:'State',knowledge:'Knowledge',relation:'Relationship',event:'Event',analysis:'Analysis',thread:'Plot Thread',plan:'Plan',requirement:'Requirement',revelation:'Revelation',world_rule:'World Rule',scene:'Scene'}
const approvals={candidate:'Candidate',confirmed:'Confirmed',rejected:'Rejected',withdrawn:'Withdrawn'}
const linkStates={...approvals,changed:'Target revised',unavailable:'Target unavailable'}
const format=n=>n==null?'—':n.toLocaleString('en-US')
const sum=(rows,key,value)=>rows.reduce((n,row)=>n+(row[key]===value?row.count:0),0)
const iconProps={size:14,strokeWidth:1.6,'aria-hidden':true}

function Progress({label,value,total}){
  return <div className="lg-book-progress">
    <span>{label}</span><b>{format(value)} / {format(total)}</b>
    <div aria-hidden="true"><i style={{width:(total?100*value/total:0)+'%'}}/></div>
  </div>
}

function StudyCounts({counts}){
  return <dl className="lg-study-counts">
    <div><dt>Available characters</dt><dd>{format(counts.characters)}</dd></div>
    <div><dt>Available events</dt><dd>{format(counts.events)}</dd></div>
  </dl>
}

function CheckedStudy({path}){
  const {value,error}=useInventory('study',path)
  if(error)return <p role="alert">Could not check study sources. Try again.</p>
  return value?<StudyCounts counts={value}/>:<p>Checking sources…</p>
}

function StudySources({path,state}){
  const [request,setRequest]=useState(0)
  if(!['empty','unchecked'].includes(state))return null
  const empty=state==='empty'
  return <div className="lg-study-sources" role="group" aria-label="Character Study">
    <div><h3>Character Study</h3>
      {!empty&&<button type="button" onClick={()=>setRequest(i=>i+1)}>Check sources</button>}
    </div>
    <div aria-live="polite">
      {empty?<StudyCounts counts={{characters:0,events:0}}/>:request>0&&<CheckedStudy key={request} path={path}/>}
    </div>
    <p>Requires a confirmed character and event. Main reviews are separate.</p>
  </div>
}

function BookStatus({book,chapters,onFilter,refresh}){
  const data=chapters.value
  const beliefs=book.groups.find(r=>r.section==='people'&&r.module==='core@2.state'&&r.facet==='knowledge')?.count
  const label=beliefs?format(beliefs)+(beliefs===1?' belief':' beliefs'):''
  const signals=[['candidates','Candidate versions'],['facts','Canonical facts'],['proposals','Fact proposals'],
    ['foreshadowing','Open or planned threads'],['issues','Open manuscript issues']]
  return <>
    <section className="lg-space-card" aria-label="Book Status">
      <PanelHeader title="Book Status" icon={<ChartNoAxesCombined {...iconProps}/>}/>
      {data?.written!=null&&<>
        <Progress label="Chapters with text" value={data.written} total={data.chapters.length}/>
        {data.chapters.some(c=>c.mainEntries!=null)&&<Progress label="Main · linked chapters" value={data.chapters.filter(c=>c.mainEntries>0).length} total={data.chapters.length}/>}
        <Progress label="Extracted · linked chapters" value={data.chapters.filter(c=>c.records>0).length} total={data.chapters.length}/>
      </>}
      {data?.counts?<dl>{signals.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{format(data.counts[key])}</dd></div>)}</dl>
        :<p>{chapters.error?'Book status unavailable.':data?'Refresh to load book status.':'Reading book…'}</p>}
      {beliefs>0&&<button type="button" className="lg-book-tally lg-belief-link"
        aria-label={'Belief checks, view '+label}
        onClick={()=>onFilter('book',{section:'people',module:'core@2.state',facet:'knowledge'})}>
        <span>Belief checks</span><strong>View {label} ↓</strong>
      </button>}
    </section>
    <section className="lg-space-card" aria-label="Record Breakdown">
      <PanelHeader title="Record Breakdown" icon={<ListFilter {...iconProps}/>}/>
      <h3>Main entries</h3>
      {Object.entries(sections).map(([id,title])=>{
        const count=sum(book.groups,'section',id)
        const profiles=id==='people'&&book.subjects?.find(row=>row.section===id)?.count
        const detail=profiles?' · '+format(profiles)+(profiles===1?' profile':' profiles'):''
        return <button key={id} type="button" className="lg-book-tally" disabled={!count}
          aria-label={title+detail+', '+format(count)+(count===1?' Main entry':' Main entries')}
          onClick={()=>onFilter('book',{section:id})}><span>{title}{detail&&<small>{detail}</small>}</span>
          <strong>{format(count)}</strong></button>
      })}
      <h3>Extracted · latest revisions</h3>
      {Object.entries(approvals).map(([id,title])=>{
        const count=sum(book.extracted,'approval',id)
        return <button key={id} type="button" className="lg-book-tally" disabled={!count}
          onClick={()=>onFilter('extracted',{approval:id})}><span>{title}</span><strong>{format(count)}</strong></button>
      })}
      <StudySources key={refresh} path={book.path} state={data?.study}/>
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

function RecordFilters({book,chapters,extracted,groups,filters,change,input,setInput}){
  const [composing,setComposing]=useState(false)
  const query=input.trim()||undefined
  const group=groups.get(filters.module)
  const rows=book.groups.filter(r=>!filters.section||r.section===filters.section)
  const moduleIds=[...new Set(rows.map(r=>r.module))]
  const fields=group?.facets.filter(f=>rows.some(r=>r.module===filters.module&&r.facet===f.id))
  const typesInUse=[...new Set(book.extracted.map(row=>row.type))].filter(id=>
    !filters.section||(id==='entity'?filters.section!=='plot':storyTypeSections[id]===filters.section))
  const typed=book.extracted.filter(r=>!filters.approval||r.approval===filters.approval)
  const typeOptions=typesInUse.map(id=>[id,(types[id]??id)+
    (filters.query||filters.chapter||filters.section||filters.sourceStatus||filters.refersTo||filters.mainMatch?'':' · '+format(sum(typed,'type',id)))])
  const links=chapters?.chapters.flatMap((c,i)=>{
    const counts=filters.section&&chapters.sectionTotals?c.bySection?.[filters.section]:c
    return c.id===filters.chapter||(extracted?counts?.records:counts?.mainEntries)?[[c.id,(i+1)+' · '+c.title]]:[]
  })??[]
  useEffect(()=>{
    if(composing||query===filters.query)return
    const timer=setTimeout(()=>change({query}),220)
    return ()=>clearTimeout(timer)
  },[composing,query,filters.query,change])
  return <><div className="lg-record-filters">
    <input type="search" aria-label="Search records" placeholder={extracted?(filters.searchFields?'Title, summary or field':'Title or summary'):'Title or value'}
      aria-description="Separate terms with spaces to match them in the same record. Use double quotes for an exact phrase."
      maxLength={100} value={input} onChange={e=>setInput(e.target.value)}
      onCompositionStart={()=>setComposing(true)}
      onCompositionEnd={e=>{setInput(e.currentTarget.value);setComposing(false)}}
      onKeyDown={e=>{
        if(e.key==='Enter'&&!composing&&!e.nativeEvent.isComposing&&query!==filters.query){
          e.preventDefault()
          change({query})
        }
      }}/>
    {extracted?<><Filter label="Section" all="All sections" items={Object.entries(sections)}
      value={filters.section} onChange={section=>change({section,type:undefined,mainMatch:undefined})}/>
      <Filter label="Record type" all="All types" items={typeOptions}
      value={filters.type} onChange={type=>change({type})}/>
      <Filter label="Approval" all="All latest revisions" items={Object.entries(approvals)}
        value={filters.approval} onChange={approval=>change({approval})}/>
      <Filter label="Source status" all="All sources" items={[
        ['changed','Changed sources'],['linked','Changed links'],['unavailable','Unavailable'],
        ...book.groups.some(r=>['knowledge','skill'].includes(r.facet))?[['shared','Shared paragraphs']]:[]]}
        value={filters.sourceStatus} onChange={sourceStatus=>change({sourceStatus})}/>
    </>:<><Filter label="Section" all="All sections" items={Object.entries(sections)}
        value={filters.section} onChange={section=>change({section,module:undefined,facet:undefined})}/>
      <Filter label="Module" all="All modules" value={filters.module} onChange={module=>change({module,facet:undefined})}
        items={moduleIds.map(id=>[id,(groups.get(id)?.label??id)+' · '+format(sum(rows,'module',id))])}/>
      {!!fields?.length&&<Filter label="Category" all="All categories" value={filters.facet}
        onChange={facet=>change({facet})} items={fields.map(f=>[f.id,f.label+' · '+format(sum(rows.filter(r=>r.module===filters.module),'facet',f.id))])}/>}</>}
    {!extracted&&<Filter label="Source status" all="All sources" items={[['stale','Changed sources'],['current','Current sources']]}
      value={filters.freshness} onChange={freshness=>change({freshness})}/>}
    {!!links.length&&<Filter label="Source chapter" all="All chapters" items={links}
      value={filters.chapter} onChange={chapter=>change({chapter:chapter?Number(chapter):undefined})}/>}
  </div>
  {extracted&&filters.query&&<label className="lg-record-search-scope">
    <input type="checkbox" checked={filters.searchFields===true}
      onChange={e=>change({searchFields:e.target.checked||undefined})}/>
    Include fields and linked names
  </label>}</>
}

// One heading per dossier on this page. A dossier can span several modules.
function BeliefTrail({item}){
  const [open,setOpen]=useState(false)
  const proof=item.beliefProof
  if(!proof?.previousBelief||proof.freshness!=='current'||item.suspended||item.freshness!=='current')return null
  const rows=[proof.previousBelief,...(proof.earlierBeliefs??[])]
  return <details className="lg-record-trail" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{rows.length===1?'上次判断 · 已审 v'+rows[0].revision:'判断记录 · '+rows.length+' 个已审旧版'}</summary>
    {open&&rows.map(row=><div key={row.revision}>
      <small>v{row.revision} · {row.method}</small>
      {row.chapters.length>0&&<RecordLocation chapters={row.chapters} sources={row.sourcePositions}/>}
      <div><BeliefStatement value={row}/></div>
      <BeliefBasis proof={row} value={row}/>
    </div>)}
  </details>
}

function MainEntries({items,groups,order,path,onCompare}){
  const dossiers=new Map()
  for(const item of items){
    const key=JSON.stringify([item.section,item.id])
    if(!dossiers.has(key))dossiers.set(key,[])
    dossiers.get(key).push(item)
  }
  return Array.from(dossiers,([key,entries])=>{
    const {title,displayTitle,section}=entries[0]
    const names=path&&sameNameGroup(entries.filter(i=>i.module==='core@2.state'&&i.facet==='knowledge'))
    return <article className="lg-record-item" key={key}>
      <header><strong>{displayTitle??title}</strong><small>{sections[section]}</small></header>
      {names&&<NameSources group={names} path={path}/>}
      {entries.map(item=>(item.beliefProof?.lastCheck||item.beliefProof?.earlierCheck)&&<BeliefCheck key={item.key+'-'+item.revision}
        record={{path,id:item.id,key:item.key,revision:item.revision}}
        name={item.structured.target+(!names&&item.targetAmbiguous?'（同名待辨）':'')} check={item.beliefProof.lastCheck??item.beliefProof.earlierCheck}/>)}
      <dl className="lg-main-fields">{entries.map(item=>{
        const group=groups.get(item.module),field=group?.facets.find(f=>f.id===item.facet)
        const pending=field?.kind==='belief'&&item.structured&&(item.suspended||item.freshness==='stale')
        const challenged=!pending&&field?.kind==='belief'&&item.beliefProof?.reviewPending
        const heldSkill=item.skillProof?.reviewPending
        const displayed=item.targetAmbiguous&&item.structured&&(!names&&field?.kind==='belief'||item.facet==='bond')?
          {...item.structured,target:item.structured.target+'（同名待辨）'}:item.structured
        const skill=item.skillProof&&field?.id==='skill'&&(Object.keys(item.skillProof.fields).length||item.suspended||item.freshness==='stale')?item:undefined
        const review=item.reviewLocations??item.skillProof?.reviewLocations
        const positions=item.chapters?.map(id=>order.get(id)).filter(Boolean).sort((a,b)=>a-b)
        return <div key={JSON.stringify([item.module,item.key])} data-shared-label={field?.label&&field.shape?.members?.[0]?.label===field.label||undefined}>
          <dt>{pending?'认知 · 待复核':challenged?'认知 · 待核':heldSkill?'技能 · 待核':domainLabel(item.module)??item.sourceVoice??field?.label??item.facet??group?.label??item.module}
            {!pending&&item.beliefProof&&<BeliefEdition revision={item.revision} entry={item} proof={item.beliefProof}/>}
          </dt>
          <dd>{isNarrative(item.section,item.module)?<SummaryValue compact module={item.module} fact={item.fact} key={item.revision} plotCheck={item.plotCheck} text={item.value} freshness={item.freshness} revision={item.revision}/>:
            heldSkill?<><span>{item.structured.name}</span>
              <ReviewDisclosure key={item.revision} label="独审待核 · 查看已登记技能">
                <RegistrationValue shape={field.shape} value={displayed} compact skill={skill}/>
              </ReviewDisclosure>
            </>:challenged?<><span>{beliefHeading(item.structured,displayed.target)}</span>
              <ReviewDisclosure key={item.revision}><RegistrationValue shape={field.shape} value={displayed} compact belief/></ReviewDisclosure>
            </>:pending?<span>{beliefHeading(item.structured,displayed.target)}</span>:item.structured!==undefined&&field?.shape?
            <RegistrationValue shape={field.shape} value={displayed} compact skill={skill} belief={field.kind==='belief'}/>:<span>{item.value}</span>}
            {(item.scope||item.tags.length>0||item.suspended)&&<small>{[item.suspended&&'暂停 · '+item.suspended,item.scope,...item.tags].filter(Boolean).join(' · ')}</small>}
            {item.freshness==='stale'?(review?.length?<ReviewLocations compact key={item.revision+'-review'} points={review}/>:<small>Source changed · review needed</small>):
              !skill&&!!positions?.length&&<RecordLocation key={item.revision} chapters={positions} sources={item.sourcePositions}/>}
            <MainQuotes compact path={path} item={item}/>
            <SummaryReferences compact item={item} path={path} onCompare={onCompare}/>
            {!pending&&item.beliefProof?.freshness==='current'&&<BeliefBasis proof={item.beliefProof} value={item.structured}/>}
            {!pending&&item.beliefProof?.previousBelief&&<BeliefTrail key={item.beliefProof.previousBelief.revision+'-history'} item={item}/>}
          </dd>
        </div>
      })}</dl>
    </article>
  })
}

function ExtractedEntry({item,order,onReferences,onMatch,targetId,path,focus}){
  const [open,setOpen]=useState(false)
  const positions=item.chapters.map(id=>order.get(id)).filter(Boolean).sort((a,b)=>a-b)
  const across=focus.chapter&&positions.length>1&&positions.includes(focus.chapter)
  const details=<>
    <ReviewLocations compact points={item.reviewLocations}/>
    {item.summary&&item.summary.replace(/[。.]$/,'')!==item.title&&<p>{item.summary}</p>}
    <dl className="lg-main-fields" lang="zh-CN">{item.attributes?.map(({id,values,choice,linked,linkStates:states})=>
      <div key={id}><dt>{storyFieldLabels[id]??id}</dt><dd>{linked?values.map((value,i)=>
        <div key={i}>{targetId===value&&states?.[i]==='changed'
          ?'所选条目的旧版'
          :<>{value} <small lang="en">({linkStates[states?.[i]]??'Status unknown'})</small></>}</div>
      ):(choice?values.map(term):values).join('、')}</dd></div>)}</dl>
    {open&&<ExtractedQuotes path={path} item={item} chapters={positions}/>}
  </>
  return <details className="lg-record-item lg-extracted" data-revision={item.revision}
    onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open)}}>
    <summary>
      <ChevronRight {...iconProps}/>
      <span><strong>{item.displayTitle??item.title}</strong>
        <small>{positions.length?'Ch. '+positions.join(', '):item.sourceUnavailable?'Source unavailable':item.chapters.length?'Chapter unavailable':'No linked chapter'}
          {positions.length>0&&item.sourceUnavailable&&<b> · Some sources unavailable</b>}
          {item.summaryMatch&&<span> · Summary match</span>}
          {item.matchedFields?.length>0&&<span> · Field match · <span lang="zh-CN">{item.matchedFields.map(f=>storyFieldLabels[f]??f).join('、')}</span>
            {across&&' · May include other chapters'}</span>}
          {item.referenceFields&&<span lang="zh-CN"> · {item.referenceFields.map(key=>storyFieldLabels[key]??key).join('、')||'条目关联'}</span>}
          {item.versionChanged&&<b> · Source version changed</b>}
          {item.linkChanged&&<b> · Link changed</b>}
          {item.mainSection&&<span> · Same ID in Main</span>}
          {item.retainsConfirmation&&<b> · Earlier confirmation on file</b>}</small>
      </span>
      <small>{types[item.type]??item.type}</small>
      <small className="lg-record-approval" data-state={item.approval}>{approvals[item.approval]}</small>
    </summary>
    {across?<>
      <ReviewDisclosure key={focus.id} label={'Full record · '+positions.length+' chapters'+
        (positions.at(-1)>focus.chapter?' · Includes later chapters':'')}>{details}</ReviewDisclosure>
      {open&&<ExtractedQuotes path={path} item={item} chapters={positions} chapter={{id:focus.id,number:focus.chapter}}/>}
    </>:details}
    {open&&<ExtractedPassages path={path} item={item} chapters={positions} focus={focus}/>}
    {item.mainSection&&onMatch&&<button type="button" className="lg-reset-filters lg-extraction-links lg-main-match"
      onClick={()=>onMatch(item)}>Open Main · {sections[item.mainSection]} <ChevronRight {...iconProps}/></button>}
    {item.referenceCount>0&&onReferences&&<button type="button" className="lg-reset-filters lg-extraction-links"
      onClick={()=>onReferences(item)}>{format(item.referenceCount)} direct {item.referenceCount===1?'reference':'references'} <ChevronRight {...iconProps}/></button>}
  </details>
}

function ReferenceCounts({counts}){
  if(!counts)return null
  const {total,sourceChanges,linkChanges,both}=counts
  const parts=[[sourceChanges-both,'source only'],[linkChanges-both,'link only'],[both,'source + link']]
    .filter(([n])=>n).map(([n,kind])=>format(n)+' '+kind)
  return <div className="lg-reference-counts">
    <strong>{format(total)} direct {total===1?'reference':'references'}</strong>
    <span>{parts.length?'Changed · '+parts.join(' · '):'No source or link changes'}</span>
  </div>
}

// Page controls unmount while the next page loads. Restore only the
// requested control, and only if the reader has not focused another field.
function useRecordPaging(value,move){
  const pending=useRef(),form=useRef()
  useEffect(()=>{
    if(!value||!pending.current)return
    const {offset,control}=pending.current
    pending.current=null
    const el=form.current
    if(!el||offset!==value.offset||el.ownerDocument.activeElement!==el.ownerDocument.body)return
    const button=el.elements.namedItem(control)
    const target=button?.disabled?el.querySelector('input,button:enabled'):button
    target?.focus({preventScroll:true})
  },[value])
  if(!value||value.total<=value.limit)return null
  const {offset,total,limit}=value
  const page=1+Math.floor(offset/limit),pages=Math.ceil(total/limit)
  function go(number,control){
    if(!Number.isSafeInteger(number)||number<1||number>pages||number===page)return
    const offset=(number-1)*limit
    pending.current={offset,control}
    move(offset)
  }
  return <form className="lg-record-pager" ref={form} key={page} onSubmit={e=>{
    e.preventDefault()
    go(e.currentTarget.elements.namedItem('page')?.valueAsNumber,'page')
  }}>
    <button type="button" name="prev" aria-label="Previous records" disabled={page===1} onClick={()=>go(page-1,'prev')}>‹</button>
    {pages>2&&<>
      <label><input type="number" name="page" aria-label="Record page" min={1} max={pages} step={1}
        required inputMode="numeric" enterKeyHint="go" defaultValue={page}
        onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();e.currentTarget.value=String(page)}}}/>
        <span>/ {format(pages)}</span></label>
      <button type="submit" aria-label="Go to record page">Go</button>
    </>}
    <button type="button" name="next" aria-label="Next records" disabled={page===pages} onClick={()=>go(page+1,'next')}>›</button>
  </form>
}

function RecordPage({state,extracted,groups,chapters,move,clear,beliefsOnly,path,comparing,onCompare,onReferences,onMatch,targetId,filters}){
  const {value,error}=state
  const pager=useRecordPaging(value,move)
  const order=useMemo(()=>new Map(chapters?.chapters.map((c,i)=>[c.id,i+1])),[chapters])
  if(error)return <p role="alert">{error}</p>
  if(!value)return <p role="status">Reading records…</p>
  const {offset,total,limit,items}=value
  const several=filters.query&&/\s/u.test(filters.query)&&!/^"[^"]+"$/u.test(filters.query)
  const focus=extracted&&{shared:filters.sourceStatus==='shared',chapter:order.get(filters.chapter),id:filters.chapter}
  if(!total&&comparing)return <p role="status">This record is no longer available.</p>
  if(!total&&!clear)return <p role="status">{extracted?'No extracted records yet.':'No reviewed entries yet.'}</p>
  const reset=clear&&<button type="button" className="lg-reset-filters" onClick={clear}>Clear filters</button>
  if(!total)return <div className="lg-book-pages">
    <span role="status">{extracted?'No extracted records match these filters.':'No reviewed entries match these filters.'}</span>
    {filters.query&&<span>{several?'All terms must match one entry.':'Use spaces to find terms together in one entry.'}</span>}
    {reset}
  </div>
  return <>
    <div className="lg-book-pages">
      <span role="status">{format(offset+1)}–{format(Math.min(offset+limit,total))} of {format(total)}</span>
      {several&&<span>All terms</span>}
      {reset}
      {pager}
    </div>
    {beliefsOnly&&items.some(i=>i.beliefProof?.freshness==='current')&&
      !items.some(i=>i.beliefProof?.lastCheck||i.beliefProof?.earlierCheck||i.beliefProof?.reviewPending)&&
      <p className="lg-book-notice">No linked review alerts on this page. A book copy may lack task history.</p>}
    {extracted?items.map(r=><ExtractedEntry key={r.revision??r.id} focus={focus} path={path} item={r} order={order} onReferences={onReferences} onMatch={onMatch} targetId={targetId}/>):<MainEntries items={items} groups={groups} order={order} path={path} onCompare={onCompare}/>}
  </>
}

// Subscribe before the first page read, so a commit made while opening the
// panel cannot slip between a lookup and its initial version. Older hosts
// and slow connections still have the manual Refresh path.
export function BookUsage({book,refresh,...rest}){
  const [stamp,setStamp]=useState()
  useEffect(()=>{
    const fallback=()=>setStamp(prior=>prior??'manual')
    const timer=setTimeout(fallback,700)
    const stop=observeStory(book.path,version=>{
      clearTimeout(timer)
      setStamp(JSON.stringify([version.book_id,version.data_revision,version.outline_revision]))
    },{unavailable:fallback})
    return ()=>{clearTimeout(timer);stop()}
  },[book.path])
  if(!stamp)return <p role="status">Loading book records…</p>
  return <CurrentBook {...rest} book={book} refresh={JSON.stringify([refresh,stamp])}/>
}

function CurrentBook({book,protocol,registration,storage,refresh,onUsage}){
  const chapters=useInventory('chapters',book.path,{details:true,includeUsage:true,includeSections:true},refresh)
  const usage=chapters.value?.usage
  useEffect(()=>{if(usage)onUsage?.(book.path,usage)},[book.path,usage,onUsage])
  const groups=useMemo(()=>new Map([
    ['core@1.summary',{label:'Summary',facets:[]}],
    [progressModule,{label:'Event progress',facets:[]}],[ruleModule,{label:'Rule attribution',facets:[]}],
    ...tracks.map(t=>[t.module,{label:t.en,facets:[]}]),
    ...englishCharacterGroups(protocol.groups).map(g=>[g.module,g]),
    ...registration.categories.map(c=>[moduleFor(c.id),{label:c.label,facets:c.fields}])
  ]),[protocol,registration])
  const [action,setAction]=useState(book.main||!book.records?'book':'extracted')
  const [filters,setFilters]=useState({}),[generation,setGeneration]=useState(0)
  const [input,setInput]=useState('')
  const searching=input.trim()!==(filters.query??'')
  const [back,setBack]=useState(null)
  const [offset,setOffset]=useState(0),reader=useRef(null)
  const extracted=action==='extracted'
  const historyRelevant=(!filters.section||filters.section==='people')&&
    (!filters.module||filters.module==='core@2.state')&&(!filters.facet||filters.facet==='knowledge')
  const resume=useRef(null)
  const filtered=Object.entries(filters).some(([key,v])=>key!=='refersTo'&&v!==undefined)
  const state=useInventory(action,book.path,{...filters,offset,sourceDetails:true,
    ...filters.query&&{allTerms:true},
    ...extracted?{linkDetails:true,...!back&&{mainDetails:true}}:{limit:8,pageOnly:true,skillProofs:true}},refresh)
  useEffect(()=>{
    if(!resume.current||!state.value)return
    const {revision,fromMatch}=resume.current
    const row=[...reader.current.querySelectorAll('.lg-extracted')].find(r=>r.dataset.revision===revision)
    resume.current=null
    if(row){
      row.open=true
      const control=row.querySelector(fromMatch?'.lg-main-match':'.lg-extraction-links:not(.lg-main-match)')??row.querySelector('summary')
      control.focus({preventScroll:true})
      row.scrollIntoView({block:'nearest'})
    }
  },[state.value])
  useEffect(()=>{
    if(offset&&state.value&&offset>=state.value.total)setOffset(0)
  },[offset,state.value])
  const change=useCallback(patch=>{
    setOffset(0)
    setFilters(current=>({...current,...patch,...('query'in patch&&!patch.query)&&{searchFields:undefined}}))
  },[])
  function compare({id,section},title){
    browse('book',{id,section},{filters,offset,title})
  }
  function references({id,revision,title,displayTitle}){
    browse('extracted',{refersTo:{id,revision}},{filters,offset,title:displayTitle??title,revision})
  }
  function match({id,mainSection:section,revision,title,displayTitle}){
    browse('book',{id,section,matchRevision:revision},{filters,offset,title:displayTitle??title,revision,fromMatch:true})
  }
  function returnToRecord(){
    browse(back.fromMatch?'extracted':action,back.filters,null,back.offset)
    if(back.revision)resume.current={revision:back.revision,fromMatch:back.fromMatch}
  }
  function switchView(view){
    if(back)return browse(view)
    if(view===action)return
    // Keep the author's subject and chapter. Facets and approval filters
    // have different meanings on the two sides of this comparison.
    const {chapter,section}=filters
    browse(view,{query:input.trim()||undefined,chapter,section},null,0,false)
  }
  function browse(view,selected,previous=null,start=0,scroll=true){
    resume.current=null
    setBack(previous)
    setInput(selected?.query??'')
    setAction(view);setFilters(selected??{});setOffset(start);setGeneration(n=>n+1)
    if(selected&&scroll){
      reader.current.focus({preventScroll:true})
      reader.current.scrollIntoView({block:'start'})
    }
  }
  return <div className="lg-book-library">
    <div className="lg-book-primary">
      <ChapterMetrics chapters={chapters} history={{path:book.path,groups,refresh}} recordCount={book.records} mainCount={book.main} onRecords={(chapter,view,section)=>browse(view,{chapter,section})}/>
      <section className="lg-space-card lg-record-list" aria-label="Story Records" ref={reader} tabIndex={-1}>
        <PanelHeader title="Story Records" icon={<ClipboardList {...iconProps}/>}>
          <Modes name="Record view" value={action} onChange={switchView}
            items={[['book','Main · '+format(book.main)],['extracted','Extracted · '+format(book.records)]]}/>
        </PanelHeader>
        {back&&<div className="lg-book-pages">
          <button type="button" className="lg-reset-filters lg-reference-back"
            onClick={returnToRecord}>Back to {back.title}</button>
          {back.fromMatch&&<small>Same ID · approval and sources are independent</small>}
          {extracted&&<ReferenceCounts counts={state.value?.references}/>}
        </div>}
        {!back&&!extracted&&<CharacterFields book={book} groups={groups} onFilter={browse}/>}
        {extracted&&!back&&!state.error&&(!state.value||state.value.mainIndex)&&
          <MainIdIndex index={state.value?.mainIndex} selected={filters.mainMatch} onChange={mainMatch=>change({mainMatch})}/>}
        {(!back||extracted)&&(filtered||(extracted?book.records:book.main)>0)&&<RecordFilters key={generation} book={book}
          chapters={chapters.value} groups={groups} filters={filters} extracted={extracted} change={change} input={input} setInput={setInput}/>}
        {extracted&&filters.sourceStatus==='shared'&&<p className="lg-book-notice">
          These records cite the same character and paragraph as a belief or skill, including earlier versions. Open a record to compare the evidence.
        </p>}
        {/* React 18 needs the HTML string for inert. Keep old rows in place but out of reach. */}
        <div className="lg-record-results" inert={searching?'inert':undefined} aria-busy={searching||!state.value&&!state.error}>
          <RecordEdition.Provider value={state.refresh}>
          <RecordPage path={book.path} targetId={filters.refersTo?.id} comparing={!!back&&!extracted} onCompare={back?undefined:compare} onReferences={back?undefined:references} onMatch={back?undefined:match} state={state} extracted={extracted} groups={groups} chapters={chapters.value} move={setOffset}
            filters={filters}
            beliefsOnly={!extracted&&filters.module==='core@2.state'&&filters.facet==='knowledge'}
            clear={filtered&&(!back||extracted)?()=>browse(action,back?{refersTo:filters.refersTo}:undefined,back):null}/>
          </RecordEdition.Provider>
        </div>
        {!extracted&&!back&&historyRelevant&&<RetiredBeliefs path={book.path} refresh={refresh} compact/>}
      </section>
    </div>
    <div className="lg-book-side">
      <BookStorage storage={storage} path={book.path}/>
      <BookStatus book={book} chapters={chapters} onFilter={browse} refresh={refresh}/>
    </div>
  </div>
}

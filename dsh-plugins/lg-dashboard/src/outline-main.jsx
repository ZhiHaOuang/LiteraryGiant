import React,{useContext,useEffect,useState} from 'react'
import {StoryPages,outlineRequest,readOutline} from './story-preload.js'
import {Card} from './charts.jsx'
import {RegistrationField,SummaryValue,ReviewLocations} from '../../lg-storydata/src/registration-value.jsx'
import {domainLabel} from '../../lg-storydata/src/narrative-items.js'
import {MainQuotes} from '../../lg-storydata/src/main-quotes.jsx'
import {SummaryReferences} from '../../lg-storydata/src/summary-references.jsx'
import {StorySlide,useStoryReady} from './story-slide.jsx'
import {summaryBasis,summaryCitations,summaryFrame} from './story-sections-data.js'
import {linkedCharacterPage} from './character-sections.js'
import {FieldValues} from './character-values.jsx'

function Summary({item,path,onFollow,canCompare}){
 const {detail}=item
 const citations=detail?[]:summaryCitations(item)
 return <article className="lgd-dossier">
  <h3>{item.title}</h3>
  <div>
   {detail&&<small className="lgd-dossier-meta">{detail.status?detail.status+' · v'+item.revision:summaryBasis(item)}</small>}
   {detail?.direct&&<div className="lg-example-record lgd-dossier-direct" role="group" aria-label={detail.direct.label}>
    <FieldValues path={path} field={detail.direct} direct/>
   </div>}
   <dl className="lg-example-record lg-example-fields">
    {detail?detail.fields.filter(f=>f!==detail.direct).map(f=>
     <RegistrationField label={f.label} key={f.id}><FieldValues path={path} field={f} continuous={f.kind==='belief'}/></RegistrationField>
    ):<RegistrationField label={[domainLabel(item.module),summaryBasis(item)].filter(Boolean).join(' · ')}>
     <SummaryValue module={item.module} key={item.revision} plotCheck={item.plotCheck} fact={item.fact} text={item.text} freshness={item.freshness}/>
     {item.freshness==='stale'&&<ReviewLocations key={item.revision+'-review'} points={item.reviewLocations}/>}
    </RegistrationField>}
    {citations.length>0&&<RegistrationField label="原文依据">
     <span className="lgd-summary-citations">{citations.map(line=><span key={line}>{line}</span>)}</span>
     <MainQuotes path={path} item={item}/>
     <SummaryReferences item={item} path={canCompare?path:undefined} onCompare={({id,section,title})=>onFollow({id,section,title,offset:0})}/>
    </RegistrationField>}
    {item.related.length>0&&<RegistrationField label={item.freshness==='stale'?'上次登记的关联':'关联档案'}>
     <nav aria-label="关联档案">{item.related.map(target=>target.freshness==='stale'?
      <span key={target.id}>{target.title} · 关联来源待复核</span>:<button className="lgd-data-link" type="button" key={target.id}
      onClick={()=>onFollow({...target,section:item.related_sections?.[target.id],offset:0})}>{target.title}</button>)}</nav>
    </RegistrationField>}
   </dl>
  </div>
 </article>
}

export function OutlineMain({path,section,id,otherModules=false,label,inline=false}) {
 const previews=useContext(StoryPages)
 const [home,setHome]=useState({section,id,offset:0,title:label,otherModules}),[target,setTarget]=useState(null)
 const query=target??home
 const [shown,setShown]=useState(()=>({query:home,previews,page:previews?.peek(outlineRequest(path,section,id,0,otherModules))}))
 const [error,setError]=useState(''),[attempt,retry]=useState(0)
 useEffect(()=>{
  const controller=new AbortController(),read=previews?.read??readOutline
  setError('')
  read(outlineRequest(path,query.section,query.id,query.offset,query.otherModules),controller.signal)
   .then(page=>query.id&&query.section==='people'&&!query.otherModules&&!controller.signal.aborted?
    linkedCharacterPage(page,path,query.id,controller.signal):page)
   .then(page=>{if(!controller.signal.aborted)setShown({query,previews,page})})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[path,query,attempt,previews])
 const {page,visible,pending}=summaryFrame(shown,query,previews,error)
 // A dedicated tab must settle even on a missing plugin or an empty book.
 // A supplemental card, in contrast, must not reveal the primary pane early.
 useStoryReady(inline&&Boolean(page||error))
 if(!inline&&!id&&!target&&!home.offset&&!error&&!shown.page?.total)return null
 function turn(offset){(target?setTarget:setHome)({...query,offset})}
 const back=target&&<button type="button" onClick={()=>setTarget(null)}>{section==='plot'?'返回情节摘要':section==='people'?'返回人物摘要':'返回环境摘要'}</button>
 const content=<>
  {error&&<p role="alert">{error} <button type="button" onClick={()=>retry(n=>n+1)}>重试</button></p>}
  {!page&&!error&&<p role="status">正在读取已审摘要…</p>}
  {page&&<StorySlide immediate route={JSON.stringify([visible.section,visible.id,visible.offset])} order={visible.id?Number.MAX_SAFE_INTEGER:visible.offset}>
   <div aria-busy={pending}>
    {!page.items.length&&<p className="lgd-section-empty">{!visible.id&&section==='plot'&&!page.offset?
     '暂无已审情节摘要。提取记录可在「具体情节」等栏目查看。':'此范围暂无已审查的摘要。'}</p>}
    <div className="lgd-outline-grid">{page.items.map(item=><Summary key={item.id+'/'+item.module} item={item} path={path} canCompare={!target&&!pending} onFollow={setTarget}/>)}</div>
    {(page.offset>0||page.offset+page.limit<page.total)&&<nav className="lgd-pager" aria-label="摘要分页">
     <button disabled={pending||!page.offset} onClick={()=>turn(Math.max(0,page.offset-page.limit))}>上一页</button>
     <span aria-live="polite">{Math.floor(page.offset/page.limit)+1} / {Math.ceil(page.total/page.limit)}</span>
     <button disabled={pending||page.offset+page.limit>=page.total} onClick={()=>turn(page.offset+page.limit)}>下一页</button>
    </nav>}
   </div>
  </StorySlide>}
 </>
 if(inline)return <section className="lgd-outline-main" aria-label={visible.title}>
  {back&&<div className="lgd-data-order">{back}</div>}
  {content}
 </section>
 return <Card title={visible.title} icon="review" className="lgd-outline-main" meta={back}>{content}</Card>
}

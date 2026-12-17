import React,{useContext,useEffect,useState} from 'react'
import {StoryPages,outlineRequest,readOutline} from './story-preload.js'
import {Card} from './charts.jsx'
import {RegistrationField} from '../../lg-storydata/src/registration-value.jsx'
import {StorySlide} from './story-slide.jsx'

function Summary({item,onFollow}){
 const basis=[item.basis==='inference'?'推断':'据原文','v'+item.revision,item.freshness==='stale'&&'来源已变化，待复核'].filter(Boolean)
 return <article className="lgd-dossier">
  <h3>{item.title}</h3>
  <dl className="lg-example-record lg-example-fields">
   <RegistrationField label={basis.join(' · ')}>{item.text}</RegistrationField>
   {item.related.length>0&&<RegistrationField label="关联档案">
    <nav aria-label="关联档案">{item.related.map(target=><button className="lgd-data-link" type="button" key={target.id}
     onClick={()=>onFollow({...target,section:item.related_sections?.[target.id],offset:0})}>{target.title}</button>)}</nav>
   </RegistrationField>}
  </dl>
 </article>
}

export function OutlineMain({path,section,id,otherModules=false,label}) {
 const previews=useContext(StoryPages)
 const [home,setHome]=useState({section,id,offset:0,title:label,otherModules}),[target,setTarget]=useState(null)
 const query=target??home
 const [shown,setShown]=useState(()=>({query:home,page:previews?.peek(outlineRequest(path,section,id,0,otherModules))}))
 const [error,setError]=useState(''),[attempt,retry]=useState(0)
 useEffect(()=>{
  const controller=new AbortController(),read=previews?.read??readOutline
  setError('')
  read(outlineRequest(path,query.section,query.id,query.offset,query.otherModules),controller.signal)
   .then(page=>{if(!controller.signal.aborted)setShown({query,page})})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message)})
  return ()=>controller.abort()
 },[path,query,attempt,previews])
 const {page,query:visible}=shown
 if(!id&&!target&&!home.offset&&!error&&!page?.total)return null
 const pending=!error&&visible!==query
 function turn(offset){(target?setTarget:setHome)({...query,offset})}
 return <Card title={visible.title} icon="review" className="lgd-outline-main"
   meta={target&&<button type="button" onClick={()=>setTarget(null)}>返回环境摘要</button>}>
  {error&&<p role="alert">{error} <button type="button" onClick={()=>retry(n=>n+1)}>重试</button></p>}
  {page&&<StorySlide immediate route={JSON.stringify([visible.section,visible.id,visible.offset])} order={visible.id?Number.MAX_SAFE_INTEGER:visible.offset}>
   <div aria-busy={pending}>
    {!page.items.length&&<p>此范围暂无已审查的摘要。</p>}
    <div className="lgd-outline-grid">{page.items.map(item=><Summary key={item.id+'/'+item.module} item={item} onFollow={setTarget}/>)}</div>
    {(page.offset>0||page.offset+page.limit<page.total)&&<nav className="lgd-pager" aria-label="摘要分页">
     <button disabled={pending||!page.offset} onClick={()=>turn(Math.max(0,page.offset-page.limit))}>上一页</button>
     <span aria-live="polite">{Math.floor(page.offset/page.limit)+1} / {Math.ceil(page.total/page.limit)}</span>
     <button disabled={pending||page.offset+page.limit>=page.total} onClick={()=>turn(page.offset+page.limit)}>下一页</button>
    </nav>}
   </div>
  </StorySlide>}
 </Card>
}

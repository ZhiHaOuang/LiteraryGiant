import {fingerprint} from './contracts.js'
import {beliefChecks,chapterOrder,chapterProof,sourcePositions} from './service.js'
import {initialized,sourceCheck} from './storage.js'

const invalid=()=>{throw Error('核对记录已变更，请重新打开')}
const positive=n=>Number.isSafeInteger(n)&&n>0
const state='core@2.state'

// A global paragraph can be rebuilt only when the parent, all scene
// editions, their text and order still match the reviewed reading window.
// Read one requested chapter at a time, only after validating the citation.
function sceneReader(db){
  const cached=new Map()
  return (q,location,point)=>{
    if(!point.sceneStamp)return
    const parent=db.prepare(`SELECT d.id,d.active_version_id AS version FROM documents d
      JOIN documents s ON s.parent_id=d.id WHERE s.id=? AND d.kind='chapter'`).get(q.document_id)
    if(!parent)return
    if(!cached.has(parent.id)){
      const parts=[],offsets=new Map()
      let offset=0,bytes=0
      const rows=db.prepare(`SELECT d.id,v.id AS version,
          CASE WHEN length(CAST(v.content AS BLOB))<=1048576 THEN v.content END AS content
        FROM documents d JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
        WHERE d.parent_id=? AND d.kind='scene' AND d.state IN ('draft','accepted','final')
          AND v.state IN ('draft','accepted','final')
        ORDER BY d.sequence IS NULL,d.sequence,d.id LIMIT 1001`)
      for(const {id,version,content} of rows.iterate(parent.id)){
        bytes+=Buffer.byteLength(content??'')
        if(content==null||parts.length>=1000||bytes>1048576){
          cached.set(parent.id,null)
          return
        }
        offsets.set(id,offset)
        parts.push([id,version,fingerprint(content)])
        offset+=content.split(/\r?\n/u).filter(line=>line.trim()).length
      }
      cached.set(parent.id,{offsets,stamp:fingerprint([location.chapter,parent.id,parent.version,parts])})
    }
    const layout=cached.get(parent.id)
    if(!layout||layout.stamp!==point.sceneStamp||layout.offsets.get(q.document_id)+q.paragraph!==point.paragraph)return
    return {scene:location.scene,sceneParagraph:q.paragraph}
  }
}

// A receipt supplies locations and comparison stamps, never text. Only an
// independently committed book version may supply the statement and quote.
// Comparing with an old version requires a continuous history of the same key.
export function reviewPassages(books,path,options,lookup){
  const {id,key,revision,positions,atRevision,follow}=options??{}
  if(follow!==undefined&&(typeof follow!=='string'||!/^[0-9a-f]{64}$/u.test(follow)))invalid()
  const historical=atRevision!==undefined
  if(historical&&(!positive(atRevision)||atRevision>=revision))invalid()
  if(!lookup||typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)||
    typeof key!=='string'||!key||key.length>120||!positive(revision)||Object.keys(options).length!==4+Number(historical)+Number(follow!==undefined)||
    !Array.isArray(positions)||!positions.length||positions.length>8||
    !positions.every(p=>Array.isArray(p)&&p.length===4&&p.slice(0,3).every(positive)&&
      Number.isSafeInteger(p[3])&&p[3]>=0&&p[3]<=p[2]))invalid()
  return books.readState(path,db=>{
    if(!initialized(db)||!db.prepare('SELECT 1 FROM lg_outline_heads WHERE id=? AND module=? AND revision=?')
      .get(id,state,revision))invalid()
    const read=db.prepare(`SELECT r.item,r.token FROM lg_outline_revisions r
      JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer
      WHERE r.id=? AND r.module=? AND r.revision=? AND r.section='people'`)
    const memo=new Map()
    function snapshot(n){
      if(!memo.has(n)){
        const record=read.get(id,state,n)
        if(!record)return
        const item=JSON.parse(record.item)
        if(item.id!==id||item.module!==state||item.expected_revision!==n-1||item.section!=='people')return
        memo.set(n,{...item,token:record.token})
      }
      return memo.get(n)
    }
    const head=snapshot(revision),anchor=head?.entries.find(e=>e.key===key)
    if(!anchor?.structured?.target||anchor.facet!=='knowledge')invalid()
    const check=sourceCheck(db,{manuscript:true}),order=chapterOrder(db)
    const fresh=(item,refs)=>refs?.length>0&&refs.every(n=>{
      const q=positive(n)&&item.evidence[n-1]
      return q&&order.has(q.document_id)&&check(q)
    })
    const sameSubject=e=>e.facet==='knowledge'&&!e.suspended&&e.structured?.target===anchor.structured.target
    const entries=head.entries.filter(e=>sameSubject(e)&&fresh(head,e.sources))
    if(!entries.includes(anchor))invalid()
    let index
    const [review]=beliefChecks(db,{...head,entries,revision},scope=>{
      const result=lookup({path,...scope,includeReviewIndex:true})
      index=result?.reviewIndex
      return result
    },historical)
    if(historical&&review?.earlierCheck?.atRevision!==atRevision)invalid()
    const received=(historical?review.earlierCheck:review?.lastCheck)?.findingPositions?.map(p=>[p.chapter,p.paragraph,p.count,p.methodDifferences??0])
    if(JSON.stringify(received)!==JSON.stringify(positions))invalid()

    // A dated check describes exactly its own window. Newer sibling
    // edits were checked separately and never use up its 24-edition limit.
    const checkedAt=atRevision??revision,checked=snapshot(checkedAt)
    if(!checked)invalid()
    // Absence is not a retirement. Require the reviewed operation and its
    // own still-current evidence. A key reused after a break is not followed.
    const vote=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_item_reviews'").get()&&
      db.prepare(`SELECT 1 FROM lg_outline_item_reviews
        WHERE token=? AND id=? AND module=? AND item_key=? AND decision='approved'`)
    const differs=(a,b)=>['stance','method','conclusion'].some(k=>a.structured[k]!==b.structured[k])
    const trace=(earlier,at)=>{
      if(review.held.has(earlier.key))return
      let prior=earlier,change
      for(let n=at+1;n<=checkedAt;n++){
        const item=snapshot(n)
        if(!item)return
        const next=item.entries.find(e=>e.key===earlier.key)
        if(!next){
          if(!prior)continue
          const op=item.operations?.find(o=>o.key===earlier.key&&o.op==='retire')
          if(!op||!fresh(item,op.sources)||!vote?.get(item.token,id,state,earlier.key))return
          change={revision:n,item,refs:op.sources}
        }else{
          if(!prior||!sameSubject(next)||next.target_id!==earlier.target_id||
            next.structured.topic!==earlier.structured.topic||!fresh(item,next.sources))return
          if(differs(prior,next)){
            const op=item.operations?.find(o=>o.key===earlier.key&&o.op==='update')
            change=op?.sources?.length&&vote?.get(item.token,id,state,earlier.key)&&
              fingerprint(op.sources)===fingerprint(next.sources)?{revision:n,item,refs:op.sources,entry:next}:undefined
          }
        }
        prior=next
      }
      if(!prior)return {status:'retired',change}
      return differs(earlier,prior)?{status:'updated',change}:{status:'current'}
    }
    // No later text in the comparison. Recompute the selector on demand
    // from the original group, record edition and independently reviewed
    // update. A caller cannot select another key or an arbitrary revision.
    let selected
    function link(stamp,status,change){
      if(!change)return
      const {revision:n,item,refs,entry}=change,value=entry?.structured
      const sources=refs.map(index=>{
        const e=item.evidence[index-1]
        return {...sourcePositions(order,[e])[0],quote:e.quote}
      })
      const ref=fingerprint([path,id,key,revision,checkedAt,positions,stamp,status,n,item.token,value??null,sources])
      if(ref===follow){
        if(selected)invalid()
        selected={revision:n,status,sources}
        if(value){
          const {conclusion,stance,method}=value
          selected.statement={conclusion,stance,method}
          const meta=item.entryMeta?.find(m=>m.key===entry.key)
          if(method==='转述'&&stance==='相信'&&meta?.revision===n){
            const inspect=chapterProof(db,check,order,true,scope=>lookup({path,...scope}))
            const {basisHistory,basisLead}=inspect(item.evidence,entry,meta,id)
            if(basisHistory)selected.basisHistory=basisHistory
            else if(basisLead)selected.basisLead=basisLead
          }
        }
      }
      return {ref,revision:n}
    }
    const groups=[],locateScene=sceneReader(db)
    for(const [chapter,paragraph,,differences] of positions){
      const point=index?.find(p=>p.chapter===chapter&&p.paragraph===paragraph)
      if(!positive(point?.revision)||point.revision>checkedAt||checkedAt-point.revision>=24)continue
      const item=snapshot(point.revision)
      if(!item)continue
      const items=[]
      let scene
      for(const entry of item.entries){
        if(!sameSubject(entry)||entry.target_id!==anchor.target_id||entry.sources.length!==1)continue
        const {target,topic,conclusion,stance,method}=entry.structured
        const stamp=fingerprint([point.revision,chapter,paragraph,entry.key,target,topic,conclusion,stance,method])
        if(!point.stamps.includes(stamp)||!fresh(item,entry.sources))continue
        const q=item.evidence[entry.sources[0]-1],location=order.get(q.document_id)
        if(location.chapter!==chapter)continue
        if(location.scene){
          const local=locateScene(q,location,point)
          if(!local)continue
          scene=local
        }else if(point.sceneStamp||q.paragraph!==paragraph)continue
        const result=trace(entry,point.revision)
        if(!result)continue
        const later=link(fingerprint([stamp,q.quote]),result.status,result.change)
        const sameQuoteMethod=Array.isArray(point.methodCitations)&&point.methodCitations.length<=differences&&
          point.methodCitations.includes(fingerprint([stamp,q.quote]))
        items.push({topic,conclusion,stance,method,status:result.status,quote:q.quote,
          ...later&&{follow:later},...sameQuoteMethod&&{sameQuoteMethod}})
      }
      if(items.length)groups.push({chapter,paragraph,...scene,revision:point.revision,items})
    }
    if(follow&&!selected)invalid()
    return {version:'lg.storydata.review-passages.v1',...follow?{change:selected}:{groups}}
  })
}

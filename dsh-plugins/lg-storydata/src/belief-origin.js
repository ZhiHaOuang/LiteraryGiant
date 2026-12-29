import {bookId,sourceCheck} from './storage.js'
import {fingerprint} from './contracts.js'

// An inference is not direct evidence of the later statement. An origin
// may annotate that statement only if conclusion, stance and method share
// the same unambiguous direct citation.
function statement(evidence,entry,meta){
  if(entry?.facet!=='knowledge'||entry.suspended||entry.structured?.method!=='转述'||entry.structured.stance!=='相信')return
  const refs=key=>meta?.fields?meta.fields[key]:entry.sources
  const direct=refs('conclusion')
  if(direct?.length!==1||!refs('method')?.includes(direct[0])||!refs('stance')?.includes(direct[0]))return
  return evidence[direct[0]-1]
}

function matches(row,report){
  return report&&report.document_id===row.document_id&&report.version_id===row.version_id&&
    report.paragraph===row.reported&&Number.isSafeInteger(row.paragraph)&&row.paragraph>0&&row.paragraph<row.reported&&
    typeof row.quote==='string'&&row.quote.trim()!==''&&row.quote.length<=300
}
const earlier=(report,row)=>({...report,paragraph:row.paragraph,quote:row.quote})
const order=(a,b)=>a.ref.localeCompare(b.ref)||a.paragraph-b.paragraph||(a.quote<b.quote?-1:a.quote>b.quote?1:0)

export function splitBeliefOrigins(input){
  if(!input||!Object.hasOwn(input,'basisHistory'))return {decision:input}
  const {basisHistory, ...decision}=input
  if(!Array.isArray(basisHistory)||!basisHistory.length||basisHistory.length>48)throw Error('推断依据列表无效')
  return {decision,origins:basisHistory}
}

export function approvedOrigins(db,proposal,reviews,origins,checkCurrent){
  if(!origins)return []
  const [item]=proposal.changes
  const check=checkCurrent&&sourceCheck(db,{manuscript:true})
  const rows=[]
  for(const row of origins){
    const review=reviews.find(r=>r.ref===row?.ref)
    const key=review?.key
    const entry=item.entries?.find(e=>e.key===key)
    const report=statement(item.evidence,entry,item.entryMeta?.find(m=>m.key===key))
    if(proposal.changes.length!==1||item.module!=='core@2.state'||item.section!=='people'||
       !key||review.decision!=='approved'||review.id!==item.id||review.module!==item.module||
       !item.operations?.some(o=>o.key===key&&['create','update'].includes(o.op))||
       Object.keys(row).sort().join()!=='document_id,paragraph,quote,ref,reported,version_id'||
       !matches(row,report)||check&&(!check(report)||!check(earlier(report,row))))
      throw Error('推断依据必须早于同一版本内获批的转述，且两处引文均可核实')
    if(!rows.some(r=>r.ref===row.ref&&r.paragraph===row.paragraph&&r.quote===row.quote))rows.push(row)
  }
  return rows.sort(order)
}

export function saveBeliefOrigins(db,token,rows){
  if(!rows.length)return
  const insert=db.prepare(`INSERT INTO lg_outline_belief_origins
    (token,ref,document_id,version_id,paragraph,quote,reported) VALUES(?,?,?,?,?,?,?)`)
  for(const r of rows)insert.run(token,r.ref,r.document_id,r.version_id,r.paragraph,r.quote,r.reported)
}

const available=db=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_belief_origins'").get()
export function readBeliefOrigins(db,token){
  if(!available(db))return []
  return db.prepare('SELECT ref,document_id,version_id,paragraph,quote,reported FROM lg_outline_belief_origins WHERE token=?')
    .all(token).sort(order)
}

// Only the author's detailed view may see this chronology, as locations.
// Never add the earlier quote to Main, planning context or direct sources.
export function beliefOrigins(db,check,positions){
  if(!available(db))return ()=>undefined
  const query=db.prepare(`SELECT p.document_id,p.version_id,p.paragraph,p.quote,p.reported
    FROM lg_outline_revisions r JOIN lg_outline_changes c USING(token)
    JOIN lg_outline_item_reviews v USING(token) JOIN lg_outline_belief_origins p USING(token,ref)
    WHERE r.id=? AND r.module='core@2.state' AND r.revision=? AND r.section='people'
      AND v.id=r.id AND v.module=r.module AND v.item_key=? AND v.decision='approved' AND c.status='committed'`)
  return (id,evidence,entry,meta)=>{
    const report=statement(evidence,entry,meta)
    if(!report||!meta?.revision||!check(report))return
    const rows=query.all(id,meta.revision,entry.key)
    if(!rows.length||!rows.every(row=>matches(row,report)&&check(earlier(report,row))))return
    const inferred=positions(rows.map(row=>earlier(report,row)))
    const reported=positions([report])?.[0]
    if(inferred?.length&&reported)return {inferred,reported}
  }
}

// A single reader's earlier marker is not reviewed evidence. There is no
// import into the book. Bind the task to its actual vote and verify both
// passages against this edition before returning location-only guidance.
export function beliefLeads(db,check,positions,lookup){
  if(!lookup||!check.lineStamp||
      !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_item_reviews'").get())return ()=>undefined
  const book_id=bookId(db)
  const vote=db.prepare(`SELECT c.token,c.reviewer,v.ref FROM lg_outline_revisions r
    JOIN lg_outline_changes c USING(token) JOIN lg_outline_item_reviews v USING(token)
    WHERE r.id=? AND r.module='core@2.state' AND r.revision=? AND r.section='people'
      AND v.id=r.id AND v.module=r.module AND v.item_key=? AND v.decision='approved'
      AND c.status='committed' AND c.actor<>c.reviewer`)
  return (id,evidence,entry,meta)=>{
    const q=statement(evidence,entry,meta)
    if(!q||q.paragraph<=1||!meta?.revision||!check(q))return
    const {target:subject,conclusion}=entry.structured
    const approval=vote.get(id,meta.revision,entry.key)
    if(!approval)return
    const {leads}=lookup({book_id,id,revision:meta.revision,subject,
      earlierBasis:{...approval,key:entry.key}})??{}
    if(!Array.isArray(leads)||!leads.length||leads.length>4)return
    const rows=[]
    for(const {paragraph,stamp} of leads){
      if(!Number.isSafeInteger(paragraph)||paragraph<1||paragraph>=q.paragraph)return
      const line=check.lineStamp(q,paragraph)
      if(!line||stamp!==fingerprint([subject,conclusion,q.document_id,q.version_id,q.paragraph,q.quote,paragraph,line]))return
      rows.push({...q,paragraph})
    }
    const earlier=positions(rows),reported=positions([q])?.[0]
    if(earlier?.length&&reported)return {earlier,reported}
  }
}

import {crossChapterChecks,hasKnowledgeChannel} from './cross-chapter-logic.js'
import {eventBody} from './planning-drift.js'

// A card may have several unrelated issues. Bind the current instruction to
// the quoted claim, not merely to the chapter or the last decision in a book.
function openClaims(work){
  const rows=work.staged?.rows
  if(!work.edit||work.focus||!rows?.length||!work.decisions?.length)return []
  const claims=crossChapterChecks(rows).filter(p=>p.kind==='attribution'&&p.actor&&
    work.edit.numbers.includes(p.chapter)&&!hasKnowledgeChannel(p,rows))
  return claims.filter(p=>{
    const vote=work.decisions.findLast(d=>d.changes?.some(c=>c.kind==='continuity'&&
      c.chapter===p.chapter&&c.proposal?.includes(p.passage)&&
      (!p.earlier||c.earlier===p.earlier)))
    return vote?.answer==='保留原安排'
  })
}

export function repairNeeds(work){
  return openClaims(work).map(p=>({chapter:p.chapter,observer:p.actor,principal:p.principal}))
}

// An earlier sentence was removed, or an editorial comment was appended,
// but the same character still makes the very same unsupported claim.
// Leave genuinely different accounts and author-approved changes to audit.
export function unaddressedClaim(work,patches){
  // An authorised repair spanning multiple cards can add the missing link
  // to a different scene. Let the independent cross-card review judge it.
  if(patches.size!==1)return
  const open=openClaims(work)
  if(!open.length)return
  const rows=work.staged.rows,next=rows.map(c=>patches.get(c.number)??c)
  const checks=crossChapterChecks(next)
  const normalize=s=>s.replace(/[\s。；，、,;]+/gu,'').replace(/据此|由此|因此|因而/gu,'')
  function prefix(list,p){
    const body=eventBody(list.find(c=>c.number===p.chapter).note)
    const i=body.indexOf(p.passage)
    if(i<0||i!==body.lastIndexOf(p.passage))return
    return normalize(body.slice(0,i))
  }
  for(const p of open){
    const same=checks.filter(q=>q.kind==='attribution'&&q.chapter===p.chapter&&q.principal===p.principal&&
      q.actor===p.actor&&normalize(q.passage)===normalize(p.passage))
    if(same.length!==1||hasKnowledgeChannel(same[0],next))continue
    const before=prefix(rows,p),after=prefix(next,same[0])
    if(before!==undefined&&after!==undefined&&before.startsWith(after))return p.chapter
  }
}

import {crossChapterChecks,knowledgeProof} from './cross-chapter-logic.js'
import {appearanceProof} from './character-presence.js'
import {eventBody} from './planning-drift.js'

// These are questions for the reviewer, not findings. The source names and
// locations come from the same versioned receipt used by the author prompt.
export function auditPoints(work,rows){
  const points=crossChapterChecks(rows)
  for(const {name,status,evidence} of work.candidate?.basis?.characterHistory??[]){
    if(!name||!['injury','missing','death'].includes(status))continue
    const source=evidence?.find(e=>e.kind===status&&e.quote.includes(name)&&
      e.document_id!=null&&e.version_id!=null)
    if(!source)continue
    for(const {number,note} of rows){
      if(number<=source.chapter||!eventBody(note).includes(name))continue
      points.push({kind:'appearance',chapter:number,name,status,earlier:source.chapter,
        paragraph:source.paragraph,prior:source.quote})
    }
  }
  // Chapter-local numbering stays stable when another chapter is edited.
  const counts=new Map()
  return points.map(p=>{
    const index=(counts.get(p.chapter)??0)+1
    counts.set(p.chapter,index)
    return {...p,index}
  })
}

export const proofSchema={type:'array',description:'本章 crossChecks 中已解释或仅提及的项。有疑点时改填 conflicts。',
  items:{type:'object',additionalProperties:false,required:['index','verdict','chapter','passage','reason'],properties:{
    index:{type:'integer',minimum:1},verdict:{type:'string',enum:['mention','explained']},
    chapter:{type:'integer',minimum:1,description:'证明此判定的章卡号，不是正文来源号'},
    passage:{type:'string',minLength:3,maxLength:240},reason:{type:'string',minLength:6,maxLength:160}
  }}}

const content=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.length<=max
const match=(a,b)=>a.includes(b)||b.includes(a)
function grounded(point,item,row,rows){
  if(!item||Object.keys(item).some(k=>!Object.hasOwn(proofSchema.items.properties,k))||
    !content(item.passage,3,240)||!content(item.reason,6,160))return false
  const {chapter,passage,verdict}=item
  if(!Number.isSafeInteger(chapter)||chapter>row.chapter||chapter!==row.chapter&&!row.links?.includes(chapter))return false
  const note=rows.find(r=>r.number===chapter)?.note
  if(!note||!eventBody(note).includes(passage))return false
  if(verdict==='mention')return point.kind==='appearance'&&chapter===row.chapter&&appearanceProof(point,note,item)
  if(verdict!=='explained')return false
  if(point.kind==='appearance')return appearanceProof(point,note,item)
  if(point.kind!=='attribution')return true
  // An actor's conclusion and the narrator's order are not evidence of
  // receipt. Include the actual channel and principal in the quoted text.
  if(chapter===point.earlier&&point.prior?.includes(passage)||
    chapter===row.chapter&&point.passage.includes(passage))return false
  return knowledgeProof(point,chapter,note,passage,rows)
}

export function coversPoints(points,row,rows,conflicts=[]){
  const relevant=points.filter(p=>p.chapter===row.chapter)
  const proofs=row.proofs??[]
  if(!Array.isArray(proofs)||new Set(proofs.map(r=>r?.index)).size!==proofs.length||
    proofs.some(r=>!relevant.some(p=>p.index===r?.index)))return false
  if(!relevant.length)return true
  if(!content(row.check,6,160))return false
  return relevant.every(p=>{
    if(p.earlier&&!p.paragraph&&!row.links?.includes(p.earlier))return false
    const proof=proofs.find(r=>r.index===p.index)
    if(!proof&&p.confirmed)return true
    if(proof)return grounded(p,proof,row,rows)
    // With no explicit dispatch, the claim itself is still not a source.
    // A reviewed conflict can instead cite where the character's trail ends.
    // One shared excerpt cannot stand for two observers. Require a
    // specific quote per claim or an independently validated proof.
    const identifies=c=>match(p.passage,c.passage)&&(p.kind!=='attribution'||
      !relevant.some(q=>q!==p&&q.kind==='attribution'&&match(q.passage,c.passage)))
    if(!p.earlier&&p.kind==='attribution')return conflicts.some(c=>
      c.chapter===row.chapter&&c.earlier<c.chapter&&content(c.prior,2,240)&&content(c.reason,6,240)&&
      c.passage?.includes(p.principal)&&c.passage.length>p.principal.length+1&&identifies(c)&&
      (c.paragraph||row.links?.includes(c.earlier)&&rows.some(r=>r.number===c.earlier&&eventBody(r.note).includes(c.prior))))
    if(!p.earlier)return row.passage?.length>=3&&match(p.passage,row.passage)
    return conflicts.some(c=>c.chapter===row.chapter&&c.earlier===p.earlier&&c.paragraph===p.paragraph&&
      content(c.reason,6,240)&&match(p.prior,c.prior)&&
      (p.name?c.passage.includes(p.name):identifies(c)))
  })
}

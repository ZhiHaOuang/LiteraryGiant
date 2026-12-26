import {compactPlanningPacket} from './chapter-audit.js'

// Only the outgoing draft request is projected. Checkpoints, review, edits and
// drift detection still use the complete original handoff and chapter objects.
function draftBasis(basis,assignment){
  const copy={...basis}
  if(copy.brief===assignment.request)delete copy.brief
  if(copy.authorAnswer===assignment.answer)delete copy.authorAnswer
  // Keep explicit paragraph numbers (including gaps). Unknown fields such as
  // speaker annotations must survive, so never project a richer paragraph.
  if(copy.chapters?.every(c=>Array.isArray(c.paragraphs)&&c.paragraphs.every(p=>
    Number.isInteger(p?.paragraph)&&typeof p.text==='string'&&Object.keys(p).length===2))){
    copy.chapters=copy.chapters.map(c=>({...c,paragraphs:c.paragraphs.map(p=>[p.paragraph,p.text])}))
  }
  return copy
}

export function draftPacket(result,range){
  const {revision,staged,authorDecisions,lastError,assignment,outcome,steps,...packet}=result
  compactPlanningPacket(packet)
  const {basis,artifact,outline,originalChapters=[]}=packet
  if(basis)packet.basis=draftBasis(basis,assignment)
  // A member can also supply distinct beats. Only fold the exact rendering
  // produced by planning-refinement, never a similar or partially shared plan.
  if(artifact?.alternatives){
    const beats=JSON.stringify(outline.map(s=>'第 '+s.from+'—'+s.to+' 章 · '+s.title+'。'+s.summary))
    packet.artifact={...artifact,alternatives:artifact.alternatives.map(option=>{
      if(JSON.stringify(option.beats)!==beats)return option
      const {beats:lines,...identity}=option
      return {...identity,beatsFrom:'outline'}
    })}
  }
  const overlaps=s=>s.from<=range.to&&range.from<=s.to
  const spans=outline.flatMap((s,i)=>overlaps(s)?[{
    part:i+1,from:Math.max(s.from,range.from),to:Math.min(s.to,range.to)
  }]:[])
  const anchors=originalChapters.flatMap((s,i)=>overlaps(s)?[i+1]:[])
  // Put the live cursor last. Nothing is cached across authors, decisions or
  // revisions. In particular, every earlier chapter stays available verbatim.
  const gaps=steps?.flatMap((s,i)=>['missing','partial'].includes(s.status)?[{step:i+1,status:s.status}]:[])
  return {...packet,assignment,gaps:gaps?.length?gaps:undefined,evidenceReview:outcome?.evidence,revision,
    authorDecisions,lastError,staged,draftPage:{...range,spans,anchors}}
}

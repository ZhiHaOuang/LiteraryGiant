import {compactPlanningPacket} from './chapter-audit.js'

// Only the outgoing draft request is projected. Checkpoints, review, edits and
// drift detection still use the complete original handoff and chapter objects.
// A frozen source can include other candidate outlines. Only the Teams
// handoff knows whether this is a complete, independent author replacement.
// Keep the original for review and checkpoints. Never infer it by title.
function creativeBasis(basis,assignment,contract){
  const {archivedPrior:archive,...copy}=basis
  const prev=copy.previous,plan=copy.narrative?.priorPlan
  if(archive?.archivedCounts&&prev?.authored&&prev.alternatives?.length===1&&
    prev.alternatives[0].id===prev.selected&&plan?.approval==='candidate'&&
    plan.from===contract?.cards?.from&&plan.from===archive.from&&plan.to===archive.to&&
    plan.sha256&&archive.sha256===plan.sha256&&archive.approval===plan.approval&&
    Array.isArray(plan.chapters)&&plan.chapters.length===archive.archivedCounts.chapters&&
    Array.isArray(plan.arcs)&&plan.arcs.length===archive.archivedCounts.arcs){
    const {chapters,arcs,...receipt}=plan
    copy.narrative={...copy.narrative,priorPlan:{...receipt,archivedCounts:archive.archivedCounts}}
  }
  if(copy.brief===assignment.request)delete copy.brief
  if(copy.authorAnswer===assignment.answer)delete copy.authorAnswer
  return copy
}

function foldOutline(packet){
  const {artifact,basis,outline}=packet
  if(!artifact?.alternatives||!outline)return
  const previous=basis?.previous
  const beats=JSON.stringify(outline.map(s=>'第 '+s.from+'—'+s.to+' 章 · '+s.title+'。'+s.summary))
  packet.artifact={...artifact,alternatives:artifact.alternatives.map(option=>{
    if(JSON.stringify(option.beats)!==beats)return option
    const {beats:lines,...identity}=option
    const selected=previous?.alternatives?.find(a=>a.id===option.id)
    if(selected&&previous.selected===option.id&&previous.alternatives.length===1){
      const {beats:old,...terms}=selected
      if(JSON.stringify(terms)===JSON.stringify(identity))return {id:option.id,termsFrom:'basis.previous',beatsFrom:'outline'}
    }
    return {...identity,beatsFrom:'outline'}
  })}
}

// Edits already use compactPlanningPacket. Keep the same original chapter
// objects, including any speaker annotations and non-contiguous locators.
export function repairPacket(result){
  const packet={...result}
  if(packet.basis)packet.basis=creativeBasis(packet.basis,packet.assignment,packet.contract)
  foldOutline(packet)
  return packet
}

function draftBasis(basis,assignment,contract){
  const copy=creativeBasis(basis,assignment,contract)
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
  const {basis,outline,originalChapters=[]}=packet
  if(basis)packet.basis=draftBasis(basis,assignment,packet.contract)
  foldOutline(packet)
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

import {chapterPoint,localPoint} from './manuscript.js'
import {checkNamedWrite,includesBelief} from './belief-scope.js'
import {beliefWording} from './outline-facts.js'
import {verifySkillWrite} from './skill-proof.js'
import {isDeepStrictEqual} from 'node:util'
import {hash,objectSchema} from './contracts.js'
import {basisLeads,correctionLimit} from './outline-audit.js'
import {priorSummary,reviewTarget} from './outline.js'
import {routedTools,runRoutedMember} from './chapter-review.js'
import {memberRequestLimit} from './store.js'

export const syncSchema=objectSchema({
  source_id:{type:'string',minLength:1},operation:{type:'string',minLength:1,maxLength:100},
  commit_approved:{type:'boolean',description:'true 表示作者明确要求更新档案（reviewed_update），仍须逐项独审，不能自行批准。false 只梳理或预览，不提交。'}
})

function fieldEvidence(item,entry){
  if(!entry)return
  const fields=item.entryMeta?.find(m=>m.key===entry.key)?.fields??{}
  return Object.fromEntries(Object.keys(entry.structured).map(field=>[
    field,(fields[field]??entry.sources??[]).map(n=>item.evidence[n-1])
  ]))
}

// Only a conclusion's own verified text supports dating that judgment.
// The batch end, the module revision and other fields can all be later.
export function beliefCitations(source,item,entry){
  const proof=fieldEvidence(item,entry)?.conclusion
  if(!proof?.length)throw Error('认知事项缺少结论引文')
  return proof.map(e=>{
    const point=chapterPoint(source,e)
    const ch=point&&source.chapters.find(c=>c.number===point.chapter)
    if(!ch||!e.quote||!ch.paragraphs[point.paragraph-1]?.includes(e.quote))
      throw Error('认知引文未能定位到本次原文版本')
    return point
  })
}

// A reader can return the current rows verbatim as discoveries. Only skip
// proposal work for a unique match on the same judgment AND its own proof.
// This never alters the original scan or dispenses with the second reader.
export function repeatsCurrent(source,prior,findings){
  const {subject}=source.outline_target
  if(!subject||!prior?.item||!findings.length)return false
  const rows=prior.item.entries.filter(e=>e.facet==='knowledge'&&!e.suspended&&includesBelief(source,e))
  return findings.every(({claim,method,stance,evidence})=>{
    if(!stance||!method||!claim||!evidence?.quote)return false
    const chapter=source.chapters.find(c=>c.number===evidence.chapter&&!c.evidence_only)
    if(!chapter?.paragraphs[evidence.paragraph-1]?.includes(evidence.quote))return false
    const literal=beliefWording(claim,subject)
    const hits=rows.filter(({structured:v})=>beliefWording(v.conclusion,subject)===literal&&v.method===method&&v.stance===stance)
    if(hits.length!==1)return false
    const fields=fieldEvidence(prior.item,hits[0])
    const at=localPoint(chapter,evidence.paragraph)
    return ['conclusion','method','stance'].every(k=>fields[k]?.some(e=>
      e?.document_id===at.document_id&&e.version_id===at.version_id&&
      e.paragraph===at.paragraph&&e.quote===evidence.quote))
  })
}

// A decision is not a write receipt. Compare the frozen review with the
// effective values returned from the head, including rejected siblings.
export function verifyWrite(prior,diff,review,source){
  if(prior.revision!==review.audit.revision+1)throw Error('提交后 Main 版本不符，须重新核实')
  checkNamedWrite(source,diff,prior.item)
  const {before,after}=diff.changes[0],written=[]
  for(const {ref,key,op} of diff.review_items){
    const approved=review.approved.includes(ref)
    const expected=(approved?after:before)?.entries.find(e=>e.key===key)
    const actual=prior.item?.entries.find(e=>e.key===key)
    if(!isDeepStrictEqual(expected?.structured,actual?.structured)||actual?.suspended!==expected?.suspended||
        approved&&(op==='retire'?!!actual:!actual))throw Error('提交后 Main 事项与审查结果不符：'+ref)
    if(!isDeepStrictEqual(fieldEvidence(approved?after:before,expected),fieldEvidence(prior.item,actual)))
      throw Error('提交后 Main 事项引文与审查结果不符：'+ref)
    if(approved){
      const old=before?.entries.find(e=>e.key===key)
      const previous=op==='update'&&old&&old.structured?.target===source.outline_target?.subject&&
        {...old.structured,evidence:beliefCitations(source,before,old)}
      written.push({ref,key,op,...previous&&{previous},...actual&&{value:actual.structured,evidence:beliefCitations(source,prior.item,actual)}})
    }
  }
  if(!written.length||written.length!==review.approved.length)throw Error('没有核对到全部批准事项')
  return written
}

// A replacement reviewer first reads the manuscript blind. At comparison
// time add only previously sealed checks, never votes, private feedback,
// writer bindings or an older reader's permission to change a value.
export function recoveryChecks(task,failed,revision,carry){
  const scan=failed.audit_scan
  if(!task.token_recovery||!task.outline_blind||task.outline_action!=='review'||
    failed.id!==task.recovered_review||failed.child===task.child||failed.operation+'-retry'!==task.operation||
    failed.status!=='failed'||failed.stop_reason!=='max-tokens'||failed.sync_step!=='lg_outline_review'||
    failed.artifact||failed.token_recovery||failed.verdict_retry||!failed.outline_blind||
    failed.outline_action!=='review'||failed.owner!==task.owner||failed.source_id!==task.source_id||
    failed.outline_round!==task.outline_round||failed.belief_sync!==task.belief_sync||failed.skill_sync!==task.skill_sync||
    task.inputs.length!==1||!isDeepStrictEqual(task.inputs,failed.inputs)||scan?.revision!==revision)
    throw Error('中断前的独立初读与本轮提议或版本不符')
  return {...carry,findings:[...(carry?.findings??[]),...scan.findings],
    previous:[...(carry?.previous??[]),...scan.previous.filter(p=>!['keep','suggest'].includes(p.action))]}
}

export async function syncItems({ctx,agent,source,outline,signal,route,active,store},args){
  const {id,module}=source.outline_target
  const read=()=>priorSummary(outline,source,id,module)
  const invoke=routedTools(ctx,agent,signal,route)
  const operation=(source.outline_target.skill?'skill-':'belief-')+hash(args.operation).slice(0,32)
  const run=async(action,inputs,round=0)=>{
    const op=operation+'-'+round+'-'+action
    const perform=key=>runRoutedMember(ctx,agent,{assignment:{
      role:'analysis',source_id:args.source_id,operation:key,
      objective:source.brief,outline_action:action,inputs
    }},signal,route,active,store)
    try{return await perform(op)}
    catch(error){
      signal.throwIfAborted()
      const failed=store.tasks(agent.id).find(t=>t.operation===op)
      // Replacing a reviewer is safe only while the proposal is still open.
      // A provider-protocol failure is not a verdict or a rejected tool call.
      const malformedReview=action==='review'&&failed?.stop_reason==='error'&&
        failed.malformed_response===true&&!failed.audit_scan&&!failed.outline_errors&&!failed.correction
      if(!source.author_request?.selection_id||failed?.status!=='failed'||failed.artifact||failed.verdict_retry||
        failed.stop_reason!=='max-tokens'&&!malformedReview||failed.sync_requests>=memberRequestLimit)throw error
      if(action==='review'){
        const proposal=store.task(inputs[0]).artifact
        if(proposal?.token?outline.inspect(source.path,proposal.token).status!=='pending':proposal?.status!=='no_change')throw error
      }
      route.recovery={review:action==='review'&&failed.audit_scan?failed.id:undefined}
      try{return await perform(op+'-retry')}finally{delete route.recovery}
    }
  }
  const discovery=await run('discover',[])
  const previous=store.task(discovery.id).sync_receipt
  if(previous){
    if(previous.revision!==read().revision)throw Error('上次登记后 Main 已变化，请重新查漏')
    if(previous.commit_approved!==args.commit_approved)throw Error('本次操作已有回执，不可改变提交范围')
    return previous
  }
  const rounds=[]
  let independent
  function finish(status,gaps,extra={}){
    const count=rounds.reduce((n,r)=>n+r.written.length,0)
    const receipt={status,discovery:discovery.id,...independent&&{empty_check:independent.id},commit_approved:args.commit_approved,
      initial_revision:discovery.artifact.revision,revision:read().revision,count,rounds,...gaps&&{gaps},...extra}
    store.update(discovery.id,{sync_receipt:receipt})
    return receipt
  }
  // Never ask a writer to fill an empty schema. A separate reader sees
  // the same evidence and prior, with no hint that the first found nothing.
  const empty=({artifact:{gaps}})=>!gaps.previous.length&&
    (!gaps.findings.length||!source.outline_target.skill&&repeatsCurrent(source,read(),gaps.findings))
  if(source.author_request?.selection_id&&empty(discovery)){
    independent=await run('discover',[],1)
    if(store.task(independent.id).child===store.task(discovery.id).child||
      independent.artifact.revision!==discovery.artifact.revision||read().revision!==discovery.artifact.revision)
      throw Error('零变化须由不同成员在同一版本独立核实')
    if(empty(independent))return finish('no_change')
  }
  let pending=independent?.id??discovery.id
  let deferred=[]
  for(let round=0;round<=correctionLimit+1;round++){
    let proposal,result
    try{
      proposal=await run('propose',[pending],round)
      result=await run('review',[proposal.id],round)
    }catch(error){
      signal.throwIfAborted()
      if(!rounds.some(r=>r.written.length))throw error
      return finish('interrupted',store.task(pending).artifact.gaps,{
        pending,stage:proposal?'review':'propose',...proposal&&{unreviewed:proposal.id},
        message:'本轮补提或复审未完成。仅 written 列表已经提交并核对，请重新查漏。'
      })
    }
    const review=result.artifact
    const part={proposal:proposal.id,review:result.id,approved:review.approved,rejected:review.rejected,written:[]}
    if(round>correctionLimit)part.supplement=true
    rounds.push(part)
    if(args.commit_approved&&review.commit_first){
      const diff=reviewTarget(outline,store,source,store.task(result.id))
      if(diff.status!=='committed'&&read().revision!==review.audit.revision)throw Error('审查后 Main 已变化，请重新查漏')
      const receipt=await invoke('lg_team_outline_commit',{review_task_id:result.id})
      if(receipt.status!=='committed'||receipt.token!==review.token)throw Error('未取得本次提交回执')
      part.written=source.outline_target.skill?
        verifySkillWrite(read(),diff,review,source,receipt):verifyWrite(read(),diff,review,source)
      if(source.outline_target.subject){
        const keys=part.written.filter(w=>w.op!=='retire').map(w=>w.key)
        const leads=basisLeads(source,diff.changes[0].after,keys,{
          discover:store.task(independent?.id??discovery.id).audit_scan,review:store.task(result.id).audit_scan
        },review.audit.basis_history)
        if(leads.length)part.basis_leads=leads
      }
    }
    if(args.commit_approved&&review.audit.basis_history?.length)
      part.basis_history=review.audit.basis_history.map(({claim,chapter,inferred,reported})=>({claim,chapter,inferred,reported}))
    if(review.next==='repair'&&(args.commit_approved||!review.commit_first)){
      if(review.supplement)deferred=review.gaps.findings.filter(f=>!review.supplement.includes(f.ref))
      pending=result.id
      continue
    }
    let gaps=review.gaps
    if(deferred.length){
      // Old disputes were withheld from this last writer, never dismissed.
      // Keep them even if an independent reader did not bring them up again.
      const identity=f=>hash([f.claim,f.stance,f.method,f.evidence])
      const merged=new Map([...deferred,...(gaps?.findings??[])].map(f=>[identity(f),f]))
      gaps={previous:gaps?.previous??[],findings:[...merged.values()].map((f,i)=>({...f,ref:'f'+(i+1)}))}
    }
    const status=!args.commit_approved&&review.commit_first?'preview':gaps?'author':
      rounds.some(r=>r.written.length)?'written':'no_change'
    return finish(status,gaps)
  }
  throw Error('待修事项未收口，请交作者判断')
}

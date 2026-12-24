import {isDeepStrictEqual} from 'node:util'
import {hash,objectSchema} from './contracts.js'
import {correctionLimit} from './outline-audit.js'
import {priorSummary,reviewTarget} from './outline.js'
import {routedTools,runRoutedMember} from './chapter-review.js'

export const syncSchema=objectSchema({
  source_id:{type:'string',minLength:1},operation:{type:'string',minLength:1,maxLength:100},
  commit_approved:{type:'boolean',description:'只在作者明确要求登记到 Main 时为 true。false 只审查候选，不提交。'}
})

// A decision is not a write receipt. Compare the frozen review with the
// effective values returned from the head, including rejected siblings.
export function verifyWrite(prior,diff,review){
  if(prior.revision!==review.audit.revision+1)throw Error('提交后 Main 版本不符，须重新核实')
  const {before,after}=diff.changes[0],written=[]
  for(const {ref,key,op} of diff.review_items){
    const approved=review.approved.includes(ref)
    const expected=(approved?after:before)?.entries.find(e=>e.key===key)
    const actual=prior.item?.entries.find(e=>e.key===key)
    if(!isDeepStrictEqual(expected?.structured,actual?.structured)||actual?.suspended!==expected?.suspended||
        approved&&(op==='retire'?!!actual:!actual))throw Error('提交后 Main 事项与审查结果不符：'+ref)
    if(approved)written.push({ref,key,op,...actual&&{value:actual.structured}})
  }
  if(!written.length||written.length!==review.approved.length)throw Error('没有核对到全部批准事项')
  return written
}

export async function syncBeliefs({ctx,agent,source,outline,signal,route,active,store},args){
  const {id,module}=source.outline_target
  const read=()=>priorSummary(outline,source,id,module)
  const invoke=routedTools(ctx,agent,signal,route)
  const operation='belief-'+hash(args.operation).slice(0,32)
  const run=(action,inputs,round=0)=>runRoutedMember(ctx,agent,{assignment:{
    role:'analysis',source_id:args.source_id,operation:operation+'-'+round+'-'+action,
    objective:source.brief,outline_action:action,inputs
  }},signal,route,active,store)
  const discovery=await run('discover',[])
  const previous=store.task(discovery.id).sync_receipt
  if(previous){
    if(previous.revision!==read().revision)throw Error('上次登记后 Main 已变化，请重新查漏')
    if(previous.commit_approved!==args.commit_approved)throw Error('本次操作已有回执，不可改变提交范围')
    return previous
  }
  const rounds=[]
  function finish(status,gaps,extra={}){
    const count=rounds.reduce((n,r)=>n+r.written.length,0)
    const receipt={status,discovery:discovery.id,commit_approved:args.commit_approved,
      initial_revision:discovery.artifact.revision,revision:read().revision,count,rounds,...gaps&&{gaps},...extra}
    store.update(discovery.id,{sync_receipt:receipt})
    return receipt
  }
  let pending=discovery.id
  for(let round=0;round<=correctionLimit;round++){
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
    rounds.push(part)
    if(args.commit_approved&&review.commit_first){
      const diff=reviewTarget(outline,store,source,store.task(result.id))
      if(diff.status!=='committed'&&read().revision!==review.audit.revision)throw Error('审查后 Main 已变化，请重新查漏')
      const receipt=await invoke('lg_team_outline_commit',{review_task_id:result.id})
      if(receipt.status!=='committed'||receipt.token!==review.token)throw Error('未取得本次提交回执')
      part.written=verifyWrite(read(),diff,review)
    }
    if(review.next==='repair'&&(args.commit_approved||!review.commit_first)){
      pending=result.id
      continue
    }
    const status=!args.commit_approved&&review.commit_first?'preview':review.gaps?'author':
      rounds.some(r=>r.written.length)?'written':'no_change'
    return finish(status,review.gaps)
  }
  throw Error('待修事项未收口，请交作者判断')
}

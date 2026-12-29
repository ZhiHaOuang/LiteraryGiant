import {checkUpdateFields} from './planning-tools.js'

// Only the transport envelope is repairable. The original request is still
// metered as failed. Never repair an author choice, a patch or a generic tool.
const tool='lg_chat_update'

// Pin only the non-writing page call. The public update still requires a
// revision and the store still compares it with the current board on use.
export function bindBatchVersion(work,request){
  const keys=work?.phaseKeys
  if(!work?.batchMode||work.pending||work.review||work.edit||work.focus||
    keys?.length!==2||!keys.includes('revision')||!keys.includes('batch')||
    request.purpose!=='lg-chat-plan-integration'||request.tools.length!==1)return
  const {revision,task_id}=work.candidate??{}
  const item=request.tools[0],schema=item.parameters
  if(!Number.isSafeInteger(revision)||revision<0||!task_id||item.name!==tool||!schema.properties.batch)return
  const parameters={...schema,properties:{batch:schema.properties.batch},required:['batch']}
  return {revision,task_id,step:work.step,request:{...request,tools:[{...item,parameters}]}}
}

function recover(tail,work,field,pin){
  const [start,...rest]=tail
  const finish=rest.pop(),usage=rest.pop(),end=rest.pop()
  const failure=finish?.reason?.failure
  const extra=finish?.reason?.kind==='error'&&failure?.code==='MALFORMED_RESPONSE'&&
    failure.message==='DeepSeek Messages stream: tool input is invalid JSON'
  const bound=pin&&field==='batch'&&work.candidate?.revision===pin.revision&&work.candidate?.task_id===pin.task_id&&
    work.step===pin.step&&!work.pending&&!work.review&&!work.edit&&!work.focus
  if(pin&&!bound||finish?.type!=='finish'||!extra&&(!bound||finish.reason?.kind!=='tool-calls'||failure)||
    usage?.type!=='usage'||!usage.usage||end?.type!=='block-end'||end.index!==start.index)return
  const {id,name,arguments:raw,type}=end.block??{}
  if(type!=='tool-call'||name!==tool||typeof id!=='string'||!id||typeof raw!=='string'||!raw.trimEnd().endsWith('}')||
    rest[0]?.name!==name||rest.some(d=>d.type!=='tool-call-delta'||d.index!==start.index||d.id!==id||
      d.name!==undefined&&d.name!==name||typeof d.argumentsDelta!=='string')||
    extra&&!rest.at(-1).argumentsDelta.endsWith('}')||rest.map(d=>d.argumentsDelta).join('')!==raw)return

  // Never replace a model-supplied version, even if it appears to be a typo.
  // Lossless comparison rejects duplicate keys, alternate escapes, rounding,
  // and any ambiguous reinterpretation. Preserve spaces inside strings.
  let args=extra?raw.slice(0,-1):raw
  let value
  try{
    value=JSON.parse(args)
    if(JSON.stringify(value)!==args.replace(/"(?:[^"\\]|\\.)*"|[\t\r\n ]+/gu,m=>m.startsWith('"')?m:''))return
    if(bound&&!Object.hasOwn(value,'revision')){
      if(!value?.batch||!/^\s*\{/u.test(args))return
      const head='{"revision":'+pin.revision+','
      const at=rest.findIndex(d=>d.argumentsDelta.includes('{'))
      if(at<0)return
      rest[at]={...rest[at],argumentsDelta:rest[at].argumentsDelta.replace('{',head)}
      args=args.replace('{',head)
      value={...value,revision:pin.revision}
    }else if(!extra)return
    value=checkUpdateFields(work,value)
  }catch{return}
  if(!Number.isSafeInteger(value?.revision)||value.revision!==work.candidate.revision||
    !value[field]||typeof value[field]!=='object'||Array.isArray(value[field]))return
  if(field==='verification'){
    if(!work.pending?.id||work.pending.selecting||value.verification.candidateId!==work.pending.id||
      Object.keys(value.verification).some(k=>!['candidateId','coverage','evidenceReview','conflicts'].includes(k)))return
  }else if(work.pending||!Number.isSafeInteger(work.contract?.cards?.from)||
    value.batch.from!==work.contract.cards.from+(work.staged?.rows.length??0)||!Array.isArray(value.batch.chapters))return

  if(extra){
    const last=rest.pop()
    rest.push({...last,argumentsDelta:last.argumentsDelta.slice(0,-1)})
  }
  return [start,...rest,{...end,block:{...end.block,arguments:args}},usage,
    extra?{type:'finish',reason:{kind:'tool-calls'}}:finish]
}

// Forward progress immediately. Buffer just a single candidate tool frame
// until we know whether its provider rejected the terminal delimiter.
export async function* planningEnvelope(stream,work,signal,record,pin){
  const keys=work?.phaseKeys
  const field=keys?.length===2&&keys.includes('revision')&&keys.find(k=>k==='batch'||k==='verification')
  if(!field||!work.batchMode||!work.candidate||work.edit||work.review||work.focus){yield*stream;return}
  let tail,disabled=false,size=0
  for await(const part of stream){
    if(!disabled&&!tail&&part.type==='block-start'&&part.blockType==='tool-call')tail=[]
    if(!tail){
      if(part.type!=='reasoning-delta'&&part.blockType!=='reasoning'&&part.block?.type!=='reasoning')disabled=true
      yield part
      continue
    }
    tail.push(part)
    size+=part.argumentsDelta?.length??0
    if(size>262144||tail.length>32768||part.type==='block-start'&&tail.length>1){
      yield*tail
      disabled=true
      tail=undefined
    }
  }
  if(!tail)return
  const corrected=!signal?.aborted&&recover(tail,work,field,pin)
  if(corrected&&tail.at(-1).reason?.kind==='error')record(field)
  yield* (corrected||tail)
}

import {assistantStreamFirstTokenTime,lastAssistantStreamChunk} from '@deepseek-ai/dsh-llm/assistant-stream'
import {captureContext} from './context-capture.js'
import {presetIds} from '../presets/roles.js'

const rolesByPreset=new Map(Object.entries(presetIds).map(([role,preset])=>[preset,role]))
const count=n=>Number.isSafeInteger(n)&&n>=0

function identityFor(header,bindings,paths){
  const bound=bindings.get(header.id)
  if(bound)return bound
  const path=paths.find(p=>header.cwd===p||header.cwd?.startsWith(p+'/'))
  if(!path)return null
  let role=rolesByPreset.get(header.agentPreset)
  if(!role&&!header.parentSession&&header.origin!=='subagent'&&(!header.agentPreset||header.agentPreset==='standard'))role='coordinator'
  return role?{role,path,task:null}:null
}

// Keep only the numeric cost of each visible message. Replacements remove the
// old nodes before the next request, including replacements across a fork cut.
function adjust(state,entry,sign){
  for(const metric of ['tokens','items']){
    const totals=state[metric]
    for(const [key,value] of Object.entries(entry[metric]))if(value)totals[key]=(totals[key]??0)+sign*value
  }
}

function foldUsage(state,events,from,through,inherited){
  for(let i=from;i<=through;i++){
    const event=events[i],data=event.data??{}
    if(event.type==='request/header'&&Array.isArray(data.header?.tools)){
      const {tokens,items}=captureContext({tools:data.header.tools})
      state.tokens.schemas=tokens.schemas
      state.items.schemas=items.schemas
    }
    if(event.type==='step/start')state.step={turn:data.turn,step:data.step,time:event.time}
    if(event.type==='step/end')state.step=null
    // A terminal usage chunk survives an invalid tool payload in assistant/attempt.
    const attempt=event.type==='assistant/attempt'
    const messageEvent=event.type==='assistant/message'
    const end=(messageEvent||attempt)&&Array.isArray(data.stream)?lastAssistantStreamChunk(data.stream,'finish'):undefined
    // Exclude only the explicit host-only envelope. An unmetered provider reply
    // or an old record without this marker remains an unknown request.
    const receipt=messageEvent&&!data.usage&&!data.interrupted&&end?.reason?.kind==='stop'&&
      end.lgOrigin==='chapter-receipt'&&!lastAssistantStreamChunk(data.stream,'usage')
    if(i>=inherited&&(messageEvent||attempt)&&!receipt&&Number.isFinite(event.time)){
      const step=state.step?.turn===data.turn&&state.step?.step===data.step?state.step:null
      const start=Number.isFinite(step?.time)&&step.time<=event.time?step.time:event.time
      const source=data.message?.source
      const usage=attempt&&Array.isArray(data.stream)?lastAssistantStreamChunk(data.stream,'usage')?.usage:data.usage
      const first=Array.isArray(data.stream)?assistantStreamFirstTokenTime(data.stream):undefined
      const finish=end?.reason?.kind
      const outputChars={}
      for(const block of data.message?.content??[]){
        const kind=block.type==='tool-call'?'toolarg':block.type
        if(!['text','reasoning','toolarg'].includes(kind))continue
        const value=kind==='toolarg'?block.arguments:block.text
        if(typeof value==='string')outputChars[kind]=(outputChars[kind]??0)+value.length
      }
      const context={turn:data.turn,step:data.step}
      if(Object.values(state.items).some(n=>n>0))Object.assign(context,{version:1,tokens:{...state.tokens},items:{...state.items}})
      const telemetry={version:1,context,outputChars}
      if(step&&Number.isFinite(first)&&first>=start&&first<=event.time){
        telemetry.ttftMs=first-start
        telemetry.generationMs=event.time-first
        telemetry.stages={ttft:first-start}
      }
      state.rows.push({seq:event.seq,started:new Date(start).toISOString(),finished:new Date(event.time).toISOString(),
        elapsedMs:step?event.time-start:null,purpose:'agent-step',status:attempt||data.interrupted||finish&&!['stop','tool-calls'].includes(finish)?'failed':'completed',telemetry,provider:source?.provider,model:source?.model,
        usage:count(usage?.inputTokens)&&count(usage?.outputTokens)?Object.fromEntries(
          ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens'].filter(k=>count(usage[k])).map(k=>[k,usage[k]])):null})
    }
    const op=event.surfaceOp
    if(!op)continue
    if(op.op==='replace'){
      for(const [seq,entry] of state.nodes)if(seq>=op.startSeq&&seq<=op.endSeq){
        adjust(state,entry,-1)
        state.nodes.delete(seq)
      }
    }
    const message=event.type==='user/message'?data:data.message
    if(!message?.role||!message.content?.length)continue
    const {tokens,items}=captureContext({messages:[message]})
    const entry={tokens,items}
    state.nodes.set(event.seq,entry)
    adjust(state,entry,1)
  }
}

export function createBookUsageReader(){
  const cache=new Map()
  return async function read(query,path,books,bindings,signal){
    if(!query||!books.some(b=>b.path===path&&!b.error))return []
    const paths=books.filter(b=>!b.error).map(b=>b.path).sort((a,b)=>b.length-a.length)
    const rows=[]
    for(const {header,formatStatus} of await query.listSessions(signal)){
      const identity=identityFor(header,bindings,paths)
      if(identity?.path!==path||formatStatus==='migration-required')continue
      let view
      try{
        view=await query.observeSession(header.id,{signal,projectionMode:'none'})
      }catch(error){
        if(error.code==='SESSION_QUERY_SESSION_NOT_FOUND'){cache.delete(header.id);continue}
        throw error
      }
      try{
        const previous=cache.get(header.id)
        const reusable=previous&&previous.created===header.createdAt&&previous.source===view.source&&
          (view.source==='live'?previous.cursor<=view.cursor:previous.revision===view.revision&&previous.cursor===view.cursor)
        const state=reusable?previous.state:{nodes:new Map(),tokens:{},items:{},rows:[],step:null}
        const from=reusable?previous.cursor+1:0
        if(from<=view.cursor)foldUsage(state,view.events,from,view.cursor,view.inheritedEventCount)
        cache.delete(header.id)
        cache.set(header.id,{created:header.createdAt,source:view.source,revision:view.revision,cursor:view.cursor,state})
        if(cache.size>32)cache.delete(cache.keys().next().value)
        for(const row of state.rows)rows.push({...row,id:'dsh:'+header.id+':'+row.seq,session:header.id,role:identity.role,path,task:identity.task})
      }catch(error){
        cache.delete(header.id)
        throw error
      }finally{view[Symbol.dispose]()}
    }
    return rows
  }
}

const tokenKeys=['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens']
const equalUsage=(a,b)=>a&&b&&tokenKeys.every(k=>(a[k]??0)===(b[k]??0))
const stepKey=c=>count(c?.turn)&&count(c?.step)?c.turn+'/'+c.step:null
// Only add paid streams forwarded to a native assistant/message. Never
// reconcile unrelated auxiliary calls (e.g. a simultaneous title request).
const forwarded=new Set([
  'lg-team-chapter-review','lg-chat-opening-plan','lg-chat-chapter-step','lg-chat-step-receipt',
  'lg-chat-event-review','lg-chat-plot-selection','lg-chat-card-edit','lg-chat-plan-integration','lg-team-refinement'
])

function insert(map,key,value){
  if(!map.has(key))map.set(key,[])
  map.get(key).push(value)
}
function firstAtOrAfter(entries,field,time){
  let lo=0,hi=entries.length
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2)
    if(entries[mid][field]<time)lo=mid+1
    else hi=mid
  }
  return lo
}

// Teams has authoritative request identities, including failed, auxiliary and
// archived calls. Use the committed DSH step only for uncovered usage. Legacy
// ledger entries without positions are matched inside the step's time window.
export function mergeSessionUsage(stored,native){
  const bySession=new Map(),byFinish=new Map(),byPosition=new Map(),used=new Set(),result=new Map()
  for(const {row,archived} of stored){
    if(!archived)result.set(row.id,row)
    if(row.purpose&&row.purpose!=='agent-step'&&!forwarded.has(row.purpose))continue
    const key=stepKey(row.telemetry?.context)
    const entry={row,archived,key,opened:Date.parse(row.started),closed:Date.parse(row.finished)}
    insert(bySession,row.session,entry)
    if(Number.isFinite(entry.closed))insert(byFinish,row.session,entry)
    if(key)insert(byPosition,row.session+':'+key,entry)
  }
  for(const entries of bySession.values())entries.sort((a,b)=>a.opened-b.opened)
  for(const entries of byFinish.values())entries.sort((a,b)=>a.closed-b.closed)
  for(const sample of native){
    const end=Date.parse(sample.finished),start=Date.parse(sample.started),key=stepKey(sample.telemetry.context)
    const noStart=sample.elapsedMs==null,field=noStart?'closed':'opened'
    const entries=(noStart?byFinish:bySession).get(sample.session)??[]
    const candidates=new Set(key?byPosition.get(sample.session+':'+key):[])
    // A few historical messages lack step/start. Exact usage and a matching
    // finish still identify the request, without choosing an arbitrary old call.
    const lower=(noStart?end:start)-1000,upper=noStart?end+1000:end
    for(let i=firstAtOrAfter(entries,field,lower);i<entries.length&&entries[i][field]<=upper;i++){
      const e=entries[i]
      if(key&&e.key&&e.key!==key)continue
      if(noStart&&(!equalUsage(e.row.usage,sample.usage)||e.opened>end))continue
      const overlaps=Number.isFinite(e.closed)?e.closed>=start-1000&&e.closed<=end+1000:e.opened>=start
      if(overlaps)candidates.add(e)
    }
    let match,nearest=Infinity,step,receipt
    for(const e of candidates){
      if(used.has(e.row.id))continue
      // A failed attempt with an unknown bill is not the next successful reply.
      if(e.row.status==='failed'&&sample.status==='completed')continue
      if(sample.status==='failed'&&e.row.status==='completed'&&!equalUsage(e.row.usage,sample.usage))continue
      if(e.row.purpose==='lg-chat-chapter-step')step=e
      if(e.row.purpose==='lg-chat-step-receipt')receipt=e
      if(e.row.usage&&sample.usage&&!equalUsage(e.row.usage,sample.usage))continue
      const distance=(key&&e.key===key?0:1e12)+Math.abs((Number.isFinite(e.closed)?e.closed:end)-end)+Math.abs(e.opened-start)
      if(distance<nearest){match=e;nearest=distance}
    }
    // Chat can forward combined usage from the chapter step and its receipt.
    // Both underlying calls are already represented by their ledger rows.
    if(!match&&step?.row.usage&&receipt?.row.usage&&sample.usage&&tokenKeys.every(k=>
      (step.row.usage[k]??0)+(receipt.row.usage[k]??0)===(sample.usage[k]??0))){
      used.add(step.row.id);used.add(receipt.row.id);continue
    }
    if(!match){result.set(sample.id,sample);continue}
    const {row,archived}=match
    used.add(row.id)
    if(!archived)result.set(row.id,{...row,usage:row.usage??sample.usage,telemetry:row.telemetry??sample.telemetry,elapsedMs:row.elapsedMs??sample.elapsedMs})
  }
  return [...result.values()].sort((a,b)=>a.started.localeCompare(b.started))
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {createBookUsageReader,mergeSessionUsage} from '../src/session-usage.js'
import {TeamStore} from '../src/store.js'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const book='/shelf/book',nested=book+'/side',other=book+'-two'
const time=Date.parse('2026-02-01T08:00:00Z')
const iso=offset=>new Date(time+offset).toISOString()
const usage={inputTokens:30,cacheReadTokens:20,cacheWriteTokens:5,outputTokens:12}
function record(seq,type,data,offset=seq*100,op){
  return {type,data,seq,time:time+offset,surfaceOp:op}
}
const user=text=>({role:'user',content:[{type:'text',text}]})
const assistant=(step,counts=usage)=>({turn:1,step,usage:counts,message:{role:'assistant',content:[{type:'text',text:'private response'}],source:{kind:'model',provider:'test',model:'local'}},
  stream:[{type:'text-chunks',time0:time+225,index:0,dt:[],texts:['x']}]})
const seed=()=>[record(0,'user/message',user('private prompt'),0,'append'),record(1,'request/header',{header:{tools:[{name:'tool',description:'private tool'}]}}),
  record(2,'step/start',{turn:1,step:1}),record(3,'assistant/message',assistant(1),300,'append')]
function fixture(entries){
  let reads=0,disposed=0;const opened=[]
  const query={async listSessions(){return entries},async observeSession(id){
    const entry=entries.find(e=>e.header.id===id)
    opened.push(id)
    return {source:'live',cursor:entry.events.length-1,inheritedEventCount:entry.inherited??0,
      get events(){reads++;return entry.events},[Symbol.dispose](){disposed++}}
  }}
  return {query,opened,stats:()=>[reads,disposed]}
}
const entry=(id,cwd,extra={},events=seed())=>({header:{id,cwd,createdAt:time,agentPreset:'standard',...extra},events})

test('book usage replays only scoped sessions, skips inherited charges and preserves measured cache and timing',async()=>{
  const root=entry('root',book+'/chapters'),child=entry('child',book,{parentSession:'root',agentPreset:'lg-analysis'})
  child.inherited=4;child.events.push(record(4,'step/start',{turn:1,step:2}),record(5,'assistant/message',assistant(2)))
  const f=fixture([root,child,entry('bound',other),entry('other',other),entry('nested',nested),entry('unknown-child',book,{parentSession:'root'}),entry('redirect',book)])
  const bindings=new Map([['bound',{path:book,role:'writing',task:'write-task'}],['redirect',{path:other,role:'planning'}]])
  const read=createBookUsageReader(),run=()=>read(f.query,book,[{path:book},{path:nested},{path:other}],bindings)
  const rows=await run()
  assert.deepEqual(rows.map(r=>[r.role,r.session,r.seq]),[['coordinator','root',3],['analysis','child',5],['writing','bound',3]])
  assert.equal(rows[2].task,'write-task')
  assert.deepEqual(rows[0].usage,usage);assert.equal(rows[0].telemetry.ttftMs,25)
  assert.equal(rows[0].telemetry.context.items.user,1);assert.equal(rows[0].telemetry.context.items.schemas,1)
  assert.doesNotMatch(JSON.stringify(rows),/private/)
  await run();assert.deepEqual(f.stats(),[3,6])
  root.events.push(record(4,'user/message',user('x'),400,{op:'replace',startSeq:0,endSeq:0}),record(5,'step/start',{turn:1,step:3}),record(6,'assistant/message',assistant(3)))
  const more=await run();assert.equal(more.length,4);assert.equal(more[1].telemetry.context.items.user,1)
  assert.deepEqual(f.stats(),[4,9])
  assert.deepEqual(await read(f.query,'/unregistered',[{path:book}],bindings),[])
})

test('deduplicates archived and older reservations individually while keeping same-session new work and separate title calls',async t=>{
  const store=new TeamStore(mkdtempSync(join(tmpdir(),'lg-native-usage-')),'test',null);t.after(()=>store.close())
  const f=fixture([entry('root',book)])
  const read=createBookUsageReader()
  const [native]=await read(f.query,book,[{path:book}],new Map())
  const second={...native,id:'dsh:root:9',started:iso(2300),finished:iso(3300),telemetry:{...native.telemetry,context:{turn:2,step:1}}}
  store.bind('root','coordinator',book)
  function reserve(purpose,start,finish,counts){
    const row=store.reserve({sessionId:'root',purpose})
    const saved={...row,status:'completed',started:iso(start),finished:iso(finish),usage:counts}
    store.db.prepare('UPDATE requests SET started=?,json=? WHERE id=?').run(saved.started,JSON.stringify(saved),row.id)
    return row.id
  }
  const archived=reserve('agent-step',210,296,usage),title=reserve('session-title',212,250,usage)
  store.db.prepare('INSERT INTO dashboard_archives VALUES(?,?,?)').run(archived,'test',iso(500))
  const visible=store.overview({path:book,period:'all',buckets:8},[native,second])
  assert.equal(visible.requests,2);assert.equal(visible.tokens,134)
  assert.deepEqual(visible.monitoring.series.map(r=>r.id),[title,second.id])
  assert.equal(visible.budget.used,2)
  assert.equal(visible.monitoring.timeline.buckets.flatMap(b=>b.roles).reduce((n,r)=>n+r.requests,0),2)
  assert.equal(store.overview({path:other},[native,second]).requests,0)
  assert.equal(store.requestSnapshot('root').conversation.requests,2)
  const richer={...native,id:'real-ledger-id',telemetry:{version:1,context:{turn:1,step:1},outputChars:{reasoning:7}},usage:null}
  const [combined]=mergeSessionUsage([{row:richer,archived:false}],[native])
  assert.equal(combined.id,richer.id);assert.deepEqual(combined.usage,usage);assert.deepEqual(combined.telemetry,richer.telemetry)
})

test('a forwarded chapter step and receipt are two provider calls even when DSH commits their combined usage once',async()=>{
  const f=fixture([entry('root',book)])
  const [sample]=await createBookUsageReader()(f.query,book,[{path:book}],new Map())
  const step={...sample,id:'step',started:iso(201),finished:iso(250),purpose:'lg-chat-chapter-step',telemetry:null,usage:{inputTokens:8,outputTokens:2}}
  const receipt={...step,id:'receipt',started:iso(251),finished:iso(299),purpose:'lg-chat-step-receipt',usage:{inputTokens:22,cacheReadTokens:20,cacheWriteTokens:5,outputTokens:10}}
  const title={...step,id:'title',purpose:'session-title',usage}
  assert.deepEqual(mergeSessionUsage([{row:step},{row:receipt,archived:true},{row:title}],[sample]).map(r=>r.id),['step','title'])
  const review={...step,id:'review',purpose:'lg-team-chapter-review',usage}
  assert.deepEqual(mergeSessionUsage([{row:review},{row:title}],[sample]).map(r=>r.id),['review','title'])
  const legacy={...sample,started:sample.finished,elapsedMs:null}
  const early={...step,started:iso(-8000),finished:iso(285),purpose:'agent-step',usage}
  assert.equal(mergeSessionUsage([{row:early,archived:true}],[legacy]).length,0)
})

test('native-only historical and current steps fall in the selected rolling interval with matching timeline and role totals',async t=>{
  const store=new TeamStore(mkdtempSync(join(tmpdir(),'lg-native-period-')),'usage',null);t.after(()=>store.close())
  const f=fixture([entry('root',book)])
  const [sample]=await createBookUsageReader()(f.query,book,[{path:book}],new Map())
  const at=(age,id,role)=>({...sample,id,role,started:new Date(Date.now()-age*86400000).toISOString()})
  const rows=[at(1,'a','analysis'),at(9,'p','planning'),at(40,'w','writing')]
  for(const [period,count] of [['7d',1],['30d',2],['all',3]]){
    const v=store.overview({path:book,period,buckets:8},rows)
    assert.equal(v.requests,count);assert.equal(v.tokens,count*67);assert.equal(v.budget.used,0)
    assert.equal(v.monitoring.timeline.buckets.flatMap(b=>b.roles).reduce((sum,r)=>sum+r.input+r.output,0),v.tokens)
  }
})

test('a failed session read is retried and never shown as zero usage; removing a session during listing is tolerated',async()=>{
  const f=fixture([entry('root',book),entry('removed',book)])
  const observe=f.query.observeSession.bind(f.query)
  let unavailable=true
  f.query.observeSession=async id=>{
    if(id==='removed')throw Object.assign(Error('removed'),{code:'SESSION_QUERY_SESSION_NOT_FOUND'})
    if(unavailable)throw Error('unavailable')
    return observe(id)
  }
  const read=createBookUsageReader(),run=()=>read(f.query,book,[{path:book}],new Map())
  await assert.rejects(run(),/unavailable/)
  unavailable=false
  assert.equal((await run()).length,1)
  assert.deepEqual(f.stats(),[1,1])
})

const stream=(...chunks)=>chunks.map((chunk,i)=>({type:'chunk',time:time+230+i,chunk}))

test('failed attempts and retries have separate bills, including a terminal usage chunk before malformed tool JSON',async()=>{
  const terminal={type:'finish',reason:{kind:'error'}}
  const events=seed().slice(0,3)
  events.push(record(3,'assistant/attempt',{turn:1,step:1,stream:stream({type:'usage',usage},terminal)}),
    record(4,'assistant/attempt',{turn:1,step:1,stream:stream(terminal)}),
    record(5,'assistant/message',assistant(1)))
  const f=fixture([entry('root',book,{},events)])
  const rows=await createBookUsageReader()(f.query,book,[{path:book}],new Map())
  assert.deepEqual(rows.map(r=>[r.seq,r.status,r.usage]),[[3,'failed',usage],[4,'failed',null],[5,'completed',usage]])
  const stored=rows.map((r,i)=>({row:{...r,id:'call-'+i,purpose:'lg-chat-plot-selection'}}))
  assert.deepEqual(mergeSessionUsage(stored,rows).map(r=>r.id),['call-0','call-1','call-2'])
  assert.deepEqual(mergeSessionUsage([stored[1]],rows).map(r=>r.status).sort(),['completed','failed','failed'])
  stored[2].archived=true
  assert.equal(mergeSessionUsage(stored,rows).length,2)
})

test('only a marked local receipt is free, not legacy or interrupted unmetered responses',async()=>{
  const events=seed().slice(0,3)
  const finish={type:'finish',lgOrigin:'chapter-receipt',reason:{kind:'stop'}}
  const receipt={...assistant(1,null),stream:stream(finish)}
  events.push(record(3,'assistant/message',receipt),record(4,'assistant/message',{...receipt,stream:stream({...finish,lgOrigin:undefined})}),
    record(5,'assistant/message',{...receipt,interrupted:true}),record(6,'assistant/message',{...receipt,usage}))
  const f=fixture([entry('root',book,{},events)])
  const rows=await createBookUsageReader()(f.query,book,[{path:book}],new Map())
  assert.deepEqual(rows.map(r=>[r.seq,r.status,r.usage]),[[4,'completed',null],[5,'failed',null],[6,'completed',usage]])
})

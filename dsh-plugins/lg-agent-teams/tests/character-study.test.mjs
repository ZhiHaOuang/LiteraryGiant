import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {perspectiveMenu,readPerspective} from '../../lg-books/src/story-data/queries.js'
import {TeamStore} from '../src/store.js'
import {createCharacterStudies,prepareStudy,interpretChoice} from '../src/character-study.js'
import {createCharacterFixture,scenario} from './character-fixture.mjs'

const answer={choice:1,action:'伸手去拿信。',line:'给我。',basis:[1],cost:'冒犯收信人'}
const setup=(t,limit=2)=>{
 const path=realpathSync(mkdtempSync(join(tmpdir(),'lg-study-'))),fixture=createCharacterFixture(path)
 const binding={owner:'author',path,revision:5},seen=[]
 const books={perspectiveMenu,perspectiveAt:readPerspective,list:()=>[{path,id:'test-book'}]}
 const store=new TeamStore(join(path,'teams'),'test',limit)
 const ctx={literaryBooks:books,get:name=>name==='literaryChat'?{read:()=>binding}:undefined,llm:{async *stream(options){
   assert.equal(service.allowed({...options,tools:[{name:'shell'}]}),false)
   assert.equal(service.allowed(options),true)
   assert.equal(service.allowed(options),false)
   seen.push(options)
   const row=store.reserve(options)
   store.finish(row.id,{status:'completed',usage:{inputTokens:20,outputTokens:5}})
   const text=JSON.stringify({...answer,choice:seen.length===1?2:1})
   yield {type:'text-delta',text}
   yield {type:'block-end',block:{type:'text',text}}
   yield {type:'finish',reason:{kind:'stop'}}
 }}}
 const service=createCharacterStudies(ctx,store,{provider:'fixture',model:'test'})
 t.after(()=>{service.dispose();store.close()})
 return {path,ctx,books,store,service,fixture,seen,binding}
}

test('only author-approved, event-bound subjective information is supplied to two isolated choices',async t=>{
 const {service,path,binding,store,seen}=setup(t)
 assert.equal(service.menu(path,1).people.length,1)
 assert.equal(service.menu(path,3).events.length,2)
 const preview=service.prepare(binding,scenario)
 assert.equal(seen.length,0)
 assert.equal(preview.participants[0].payload.knowledge[0].stance,'believes')
 await assert.rejects(service.run({...binding,owner:'another'},preview.ticket),/预览/)
 const first=service.run(binding,preview.ticket)
 await assert.rejects(service.run(binding,preview.ticket),/预览/)
 const result=await first
 assert.equal(result.comparison,'conflict')
 assert.deepEqual(result.results.map(a=>a.option),['原封交还','现在拆信'])
 assert.equal(new Set(seen.map(s=>s.sessionId)).size,2)
 for(const [i,options] of seen.entries()){
   assert.deepEqual(options.tools,[])
   assert.equal(options.messages.length,1)
   const text=options.messages[0].content[0].text
   assert.deepEqual(JSON.parse(text),preview.participants[i].payload)
   assert.doesNotMatch(text,/医馆|严守秘密|伤口|人物档案|event:|person:|伸手去拿信|author/)
 }
 assert.match(JSON.stringify(seen[0].messages),/父亲已经死亡/)
 assert.doesNotMatch(JSON.stringify(seen[0].messages),/查清去向|船夫|铜钥匙/)
 assert.doesNotMatch(JSON.stringify(seen[1].messages),/守灯人|避开旧事|父亲/)
 assert.match(JSON.stringify(seen[1].messages),/铜钥匙/)
 assert.equal(store.requestSnapshot(binding.owner).conversation.by_role.character,2)
 assert.equal(store.overview().tokens,50)
 await assert.rejects(service.run(binding,preview.ticket),/过期/)
})
test('missing time, ambiguous evidence, conflicting records, repeated actors and excess inputs stop before spending',t=>{
 const {books,path}=setup(t)
 for(const edit of [{phase:'before'},{through_chapter:1},{people:[scenario.people[0],scenario.people[0]]},
   {options:['选','选']},{hidden:'future'},{event:'event:absent'}])assert.throws(()=>prepareStudy(books,path,{...scenario,...edit}))
 for(const field of ['withheld','conflicts']){
   const scoped={...books,perspectiveAt:(...args)=>({...readPerspective(...args),[field]:1})}
   assert.throws(()=>prepareStudy(scoped,path,scenario),/分歧|容量/)
 }
})
test('new evidence invalidates the preview before spending or between people and withdraws stale output',async t=>{
 for(const atStart of [true,false]){
   const {ctx,service,fixture,binding,seen,store}=setup(t)
   const preview=service.prepare(binding,scenario)
   if(atStart)fixture.invalidate()
   else{
     const original=ctx.llm.stream
     ctx.llm.stream=async function*(o){yield* original(o);fixture.invalidate()}
   }
   await assert.rejects(service.run(binding,preview.ticket),/变化/)
   assert.equal(seen.length,atStart?0:1)
   assert.equal(store.tasks().some(t=>t.status==='completed'),false)
 }
})
test('a cancellation from the initiating session stops the next actor; the preview cannot be replayed',async t=>{
 const {ctx,service,binding,store}=setup(t)
 const {ticket}=service.prepare(binding,scenario)
 const entered=Promise.withResolvers()
 let calls=0
 ctx.llm.stream=async function*(o){
   calls++
   entered.resolve(o.signal)
   await new Promise(resolve=>o.signal.addEventListener('abort',resolve,{once:true}))
   o.signal.throwIfAborted()
 }
 const run=service.run(binding,ticket)
 const signal=await entered.promise
 service.cancel('other',ticket)
 service.cancel(binding.owner,'wrong-ticket')
 assert.equal(signal.aborted,false)
 service.cancel(binding.owner,ticket)
 await assert.rejects(run,/停止/)
 assert.equal(calls,1)
 assert.equal(store.tasks()[0].status,'cancelled')
 await assert.rejects(service.run(binding,ticket),/过期/)
})
test('no unplanned calls after a partial failure, malformed output, insufficient quota or abort',async t=>{
 const one=setup(t,1)
 await assert.rejects(one.service.run(one.binding,one.service.prepare(one.binding,scenario).ticket),/不足/)
 assert.equal(one.seen.length,0)
 const only={...scenario,people:scenario.people.slice(0,1)}
 const abort=AbortSignal.abort()
 await assert.rejects(one.service.run(one.binding,one.service.prepare(one.binding,only).ticket,abort),/停止/)
 assert.equal(one.seen.length,0)
 assert.equal((await one.service.run(one.binding,one.service.prepare(one.binding,only).ticket)).comparison,'single')
 const {ctx,service,binding,seen}=setup(t)
 const original=ctx.llm.stream
 ctx.llm.stream=async function*(o){
   if(!seen.length){yield* original(o);return}
   seen.push(o);yield {type:'tool-call-delta',name:'bash'}
 }
 const result=await service.run(binding,service.prepare(binding,scenario).ticket)
 assert.equal(result.comparison,'incomplete')
 assert.equal(result.results[1].failed,true)
 assert.equal(seen.length,2)
 for(const change of [{choice:0},{choice:'1'},{line:null},{action:'x\nskip'},{cost:''},{basis:[1,2]},{basis:[1,1]},{plan:'bad'}]){
   assert.throws(()=>interpretChoice(JSON.stringify({...answer,...change}),[{}]))
 }
})

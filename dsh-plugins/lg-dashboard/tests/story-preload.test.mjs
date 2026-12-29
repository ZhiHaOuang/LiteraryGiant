import test from 'node:test'
import assert from 'node:assert/strict'
import {readMaterialOverview,createStoryPages,outlineRequest,plotRequest} from '../src/story-preload.js'
import {observeStory} from '../src/story-watch.js'

const path='/synthetic/book-a',plot=plotRequest(path),outline=outlineRequest(path)
const world={action:'story-data',path,options:{active_only:true,type:'world_rule',sort:'recommended',limit:8,offset:0}}
test('material totals require the requested source boundary and the same book edition',async()=>{
 const book={book_id:'a',data_revision:'v1',chapters:[{id:12},{id:47},{id:86}]}
 const expected={...book,coverage:{chapters:book.chapters.slice(0,2)}}
 const read=async input=>{
  assert.deepEqual(input,{action:'story-overview',path,options:{active_only:true,through_chapter:2}})
  return expected
 }
 assert.equal(await readMaterialOverview(path,book,'2',read),expected)
 for(const through of [null,0,'4','bad'])await assert.rejects(readMaterialOverview(path,book,through,read),/不可用/)
 for(const change of [{book_id:'b'},{data_revision:'v2'},{coverage:{chapters:book.chapters}},{coverage:{chapters:[{id:12},{id:86}]}}])
  await assert.rejects(readMaterialOverview(path,book,2,async()=>({...expected,...change})),/已变化/)
})

const people={...world,options:{...world.options,type:'entity',entity_kind:'character',sort:'importance'}}
const page=data_revision=>({book_id:'a',data_revision})
const stamp=(revision='1',outline_revision='v1')=>({...page(revision),outline_revision})

test('preloads share one in-flight operation per landing page, including the outline',async()=>{
 const wait=Promise.withResolvers(),calls=[]
 const read=async input=>{calls.push(input.action);await wait.promise;return page('1')}
 const pages=createStoryPages(path,{story:read,outline:read})
 const first=pages.read(people),primed=pages.prime(8)
 const subscriber=new AbortController()
 const plotRead=pages.read(plot,subscriber.signal)
 subscriber.abort()
 assert.equal(pages.read(plot),plotRead)
 assert.equal(pages.peek(plot),undefined)
 wait.resolve()
 await primed
 assert.equal(pages.peek(people),await first)
 for(const request of [plot,world,people,outline]){
  assert.equal((await pages.read(request)).data_revision,'1')
  assert.equal(pages.peek(request),await pages.read(request))
 }
 assert.deepEqual(calls.sort(),['main','story-data','story-data','story-time'])
})

test('reviewed plots load on demand and never consume extracted events or the environment preview',async()=>{
 const calls=[]
 const pages=createStoryPages(path,{
  story:async()=>page('1'),
  outline:async({options})=>{calls.push([options.section,options.offset]);return {items:[options.section]}}
 })
 await pages.prime(8)
 assert.deepEqual(calls,[['world',0]])
 const main=outlineRequest(path,'plot')
 assert.equal(main.action,'main')
 assert.equal(pages.peek(main),undefined)
 assert.deepEqual((await pages.read(main)).items,['plot'])
 await pages.read(outlineRequest(path,'plot',undefined,12))
 assert.deepEqual(calls,[['world',0],['plot',0],['plot',12]])
 assert.deepEqual(pages.peek(outline).items,['world'])
 assert.equal(pages.peek(plot).data_revision,'1')
})

test('other books, searches, page sizes and reading ranges cannot consume a preview',async()=>{
 const pages=createStoryPages(path,{story:async()=>page('1'),outline:async()=>({})})
 await pages.prime(8)
 assert.throws(()=>pages.read({...world,path:'/other'}),/作品不匹配/)
 for(const change of [{query:'灯塔'},{offset:8},{reader_visibility:'revealed'},{through_chapter:3},{limit:12},{sort:'name'}]){
  const input={...world,options:{...world.options,...change}}
  assert.equal(pages.peek(input),undefined)
 }
 for(const change of [{query:'灯塔'},{offset:8},{reader_visibility:'revealed'}]){
  const input={...world,options:{...world.options,...change}}
  await pages.read(input)
  assert.equal(pages.peek(input),undefined)
 }
 assert.equal(pages.peek(world).data_revision,'1')
})

test('unchanged story pages survive a year and repeated watch snapshots without a refetch',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000})
 const calls=[],read=async input=>{calls.push(input.action);return page('1')}
 const pages=createStoryPages(path,{story:read,outline:read})
 const overview={action:'story-overview',path,options:{active_only:true}}
 await pages.prime(8)
 await pages.read(overview)
 for(const elapsed of [31000,365*86400000]){
  t.mock.timers.tick(elapsed)
  assert.equal(pages.update(stamp()),false)
  await pages.prime(8)
  for(const input of [people,world,plot,outline,overview])assert.equal(await pages.read(input),pages.peek(input))
 }
 assert.equal(calls.length,5)
 assert.equal(pages.update(stamp('1','v2')),true)
 assert.equal(pages.peek(outline),undefined)
 await pages.prime(8)
 await pages.read(overview)
 assert.deepEqual(calls.slice(5),['main'])
})

test('a revision invalidates all landing pages and a late read cannot refill the new cache',async()=>{
 const gate=Promise.withResolvers()
 let revision='1'
 const pages=createStoryPages(path,{story:async input=>input===plot?gate.promise:page(revision),outline:async()=>({items:[]})})
 pages.update(stamp())
 const stale=pages.read(plot)
 await pages.read(world)
 await pages.read(outline)
 revision='2'
 assert.equal(pages.update(stamp('2')),true)
 assert.equal(pages.peek(plot),undefined)
 assert.equal(pages.peek(world),undefined)
 assert.equal(pages.peek(outline),undefined)
 await pages.prime(8)
 gate.resolve(page('1'))
 await assert.rejects(stale,{name:'AbortError'})
 for(const input of [plot,world,people])assert.equal(pages.peek(input).data_revision,'2')
 assert.equal(pages.update(stamp('2')),false)
})

test('a first watch snapshot fences an older in-flight response, even before any read has completed',async()=>{
 const gate=Promise.withResolvers()
 let count=0
 const pages=createStoryPages(path,{story:async()=>++count===1?gate.promise:page('2')})
 const late=pages.read(plot)
 assert.equal(pages.update(stamp('2')),false)
 gate.resolve(page('1'))
 assert.equal((await late).data_revision,'2')
 assert.equal(count,2)
})

test('an old response cannot roll back the book after an intervening source edit',async()=>{
 const gate=Promise.withResolvers()
 let count=0
 const pages=createStoryPages(path,{story:async()=>++count===1?gate.promise:page('new')})
 const slow=pages.read(plot)
 await pages.read(people)
 gate.resolve(page('old'))
 assert.equal((await slow).data_revision,'new')
 assert.equal(pages.peek(people).data_revision,'new')
 assert.equal(count,3)
})

test('failed preloads can retry and closing a book aborts shared reads',async()=>{
 let calls=0
 const pages=createStoryPages(path,{story:async(input,signal)=>{
  if(++calls===1)throw Error('temporary failure')
  if(calls===2)return page('1')
  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 }})
 await assert.rejects(pages.read(plot),/temporary failure/)
 assert.equal((await pages.read(plot)).data_revision,'1')
 const reading=pages.read(people)
 pages.clear()
 await assert.rejects(reading,{name:'AbortError'})
 assert.equal(pages.peek(plot),undefined)
 assert.equal(pages.peek(people),undefined)
})

test('the reviewed relation index is shared, paged and invalidated by either book revision',async()=>{
 const calls=[]
 const pages=createStoryPages(path,{outline:async({options})=>{
  calls.push(options)
  return {book_id:'a',total:2,offset:options.offset,items:[{id:'p'+options.offset,module:'core@2.relation'}]}
 }})
 pages.update(stamp())
 const a=pages.relations(),b=pages.relations()
 assert.equal(a,b)
 assert.equal((await a).items.length,2)
 assert.deepEqual(calls.map(o=>[o.section,o.relations_only,o.offset]),[['people',true,0],['people',true,1]])
 pages.update(stamp())
 assert.equal(a,pages.relations())
 pages.update(stamp('1','v2'))
 await pages.relations()
 pages.update(stamp('2','v2'))
 await pages.relations()
 assert.equal(calls.length,6)
})

test('legacy hosts keep the newer module, a mismatched page is rejected, and failed reads can retry',async()=>{
 const items=[{id:'p',module:'core@1.relationships'},{id:'p',module:'core@2.relation'},{id:'p',module:'core@2.profile'}]
 let mixed=true
 const pages=createStoryPages(path,{outline:async({options})=>{
  if(options.relations_only)throw Error('Main 仅支持作者当前视图，请使用有效的查询条件')
  const offset=options.offset
  return {book_id:offset&&mixed?'b':'a',total:3,offset,items:[items[offset]]}
 }})
 await assert.rejects(pages.relations(),/变化/)
 mixed=false
 assert.deepEqual((await pages.relations()).items,[items[1]])
})

test('closing the book cancels outstanding relation-index reads',async()=>{
 const gate=Promise.withResolvers(),pages=createStoryPages(path,{outline:()=>gate.promise})
 const read=pages.relations()
 pages.clear()
 gate.resolve({book_id:'a',offset:0,total:0,items:[]})
 await assert.rejects(read,{name:'AbortError'})
})

test('the watch decodes split notifications, resynchronizes after hiding and stops on unmount',async()=>{
 const view=new EventTarget(),streams=[],received=[]
 const post=async(endpoint,input,signal)=>{
  assert.equal(endpoint,'books')
  assert.deepEqual(input,{action:'story-watch',path})
  return new Response(new ReadableStream({start(c){
   streams.push({signal,write:s=>c.enqueue(new TextEncoder().encode(s))})
   signal.addEventListener('abort',()=>c.close(),{once:true})
  }}))
 }
 const stop=observeStory(path,value=>received.push(value),{view,post})
 try{
  const line=JSON.stringify(stamp())+'\n'
  streams[0].write(line.slice(0,6))
  streams[0].write(line.slice(6)+JSON.stringify(stamp('2'))+'\n')
  await new Promise(setImmediate)
  assert.deepEqual(received,[stamp(),stamp('2')])
  view.hidden=true
  view.dispatchEvent(new Event('visibilitychange'))
  assert.ok(streams[0].signal.aborted)
  view.hidden=false
  view.dispatchEvent(new Event('visibilitychange'))
  streams[1].write(JSON.stringify(stamp('3'))+'\n')
  await new Promise(setImmediate)
  assert.deepEqual(received.at(-1),stamp('3'))
 }finally{stop()}
 assert.ok(streams[1].signal.aborted)
 view.dispatchEvent(new Event('visibilitychange'))
 assert.equal(streams.length,2)
})

test('an unavailable book stream allows manual reads and cancellation stops any reconnect',async()=>{
 const view=new EventTarget(),fallback=Promise.withResolvers()
 let tries=0
 const stop=observeStory(path,()=>assert.fail('no version'),{view,
  post:async()=>{tries++;return new Response(null,{status:404})},
  unavailable:fallback.resolve})
 try{await fallback.promise}finally{stop()}
 view.dispatchEvent(new Event('visibilitychange'))
 await new Promise(setImmediate)
 assert.equal(tries,1)
})

test('leaving the book discards any remaining versions in the same chunk',async()=>{
 const view=new EventTarget(),received=[],ready=Promise.withResolvers()
 const post=async()=>new Response([stamp(),stamp('2')].map(x=>JSON.stringify(x)+'\n').join(''))
 const stop=observeStory(path,value=>{
  received.push(value)
  stop()
  ready.resolve()
 },{view,post})
 await ready.promise
 await new Promise(setImmediate)
 assert.deepEqual(received,[stamp()])
})

test('a long book warms one event page after the overview and shares it only with the global listing',async()=>{
 const wait=Promise.withResolvers(),calls=[]
 const read=async input=>{calls.push(input);return input.action==='story-overview'?wait.promise:page('1')}
 const pages=createStoryPages(path,{story:read,outline:read})
 const overview=pages.read({action:'story-overview',path,options:{active_only:true}})
 const first=pages.prime(8)
 assert.equal(calls.some(i=>i.action==='story-time'),false)
 wait.resolve({...page('1'),capabilities:{timeline_limit:'events'}})
 await Promise.all([overview,first])
 assert.equal(calls.some(i=>i.action==='story-time'),false)
 const events={...world,options:{...world.options,type:'event'}}
 assert.equal(pages.peek(events)?.data_revision,'1')
 assert.equal(await pages.read(events),pages.peek(events))
 assert.equal(pages.peek({...events,options:{...events.options,participant:'x'}}),undefined)
 assert.equal(pages.peek(plot),undefined)
 assert.equal(calls.filter(i=>i.options.type==='event').length,1)
 pages.clear()
})

test('closing a book during overview cannot trigger a late time or event preload',async()=>{
 const wait=Promise.withResolvers(),requests=[]
 const read=async input=>{requests.push(input);return input.action==='story-overview'?wait.promise:page('1')}
 const pages=createStoryPages(path,{story:read,outline:read})
 const overview=pages.read({action:'story-overview',path,options:{active_only:true}})
 const primed=pages.prime(8)
 pages.clear()
 wait.resolve({...page('1'),capabilities:{timeline_limit:'records'}})
 await assert.rejects(overview,{name:'AbortError'})
 await primed
 assert.equal(requests.some(i=>i.action==='story-time'||i.options.type==='event'),false)
})

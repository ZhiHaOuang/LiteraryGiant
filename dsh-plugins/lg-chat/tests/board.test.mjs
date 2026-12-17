import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBoardStore} from '../src/store.js'
import {emptyBoard} from '../src/board.js'
import {apply} from '../index.js'

const plan=()=>({...emptyBoard(),goal:'保留身份悬念',beats:[{id:'arrival',title:'第一次交锋',note:'来访者尚不知道主角身份',status:'current'}]})
test('plans persist per session and stale author/agent writes cannot overwrite one another',()=>{
  const file=join(mkdtempSync(join(tmpdir(),'lg-chat-')),'test.sqlite3')
  let store=createBoardStore(file)
  const first=store.update('session-a',0,plan(),'author')
  assert.equal(first.revision,1)
  assert.equal(store.read('session-b').board.goal,'')
  assert.throws(()=>store.update('session-a',0,{...plan(),goal:'过期覆盖'},'agent'),/已被更新/)
  assert.equal(store.read('session-a').board.goal,'保留身份悬念')
  store.close();store=createBoardStore(file)
  assert.equal(store.read('session-a').history[0].actor,'author')
  const next=store.update('session-a',1,{...plan(),mode:'review'},'agent')
  assert.equal(next.revision,2);assert.equal(next.history[1].actor,'agent');store.close()
})
test('invalid plans fail atomically, including duplicate current beats and oversize output',()=>{
  const store=createBoardStore(':memory:')
  assert.throws(()=>store.update('../outside',0,plan(),'author'),/标识/)
  assert.throws(()=>store.update('a',0,{...plan(),beats:[...plan().beats,{...plan().beats[0],id:'second'}]},'agent'),/只能设置一个/)
  assert.throws(()=>store.update('a',0,{...plan(),goal:'长'.repeat(241)},'agent'),/过长/)
  assert.equal(store.read('a').revision,0);store.close()
})
test('tools bind to the invoking main session and reject child agents',async()=>{
  const registrations=new Map(),cleanups=[],services={}
  const ctx={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-chat-host-'))},
    get:name=>services[name],provide(name,value){services[name]=value},
    tools:{register(tool){registrations.set(tool.name,tool);return()=>registrations.delete(tool.name)}},
    effect(fn){const result=fn();if(typeof result==='function')cleanups.push(result)},
    inject(names,fn){if(names[0]==='tools')fn(this)},
  }
  apply(ctx)
  const root={agent:{id:'main',session:{header:{}}}}
  const update=registrations.get('lg_chat_update'),read=registrations.get('lg_chat_read')
  update.execute({revision:0,board:plan(),sessionId:'other'},root)
  assert.equal(read.execute({},root).revision,1)
  const result=await registrations.get('lg_chat_progress').execute({summary:'准备安排第一次交锋',steps:[{title:'安排来访者的试探',status:'queued'}]},root)
  assert.equal(result.revision,1);assert.equal(result.board.goal,plan().goal)
  assert.equal(result.authorAnswer,null)
  assert.equal(services.literaryChat.read('other').revision,0)
  assert.throws(()=>update.execute({revision:1,board:plan()},{agent:{id:'child',session:{header:{parentSession:'main'}}}}),/主会话/)
  cleanups.reverse().forEach(fn=>fn())
})

test('member progress is owner-bound and cannot update plans or link another conversation task',()=>{
 const registrations=new Map(),cleanups=[],services={literaryTeams:{store:{tasks:()=>[{id:'owned',owner:'main',role:'analysis',status:'running',inputs:[]}],taskForChild:id=>id==='child'?{id:'owned',owner:'main',role:'analysis',status:'running'}:null}}}
 const ctx={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-chat-identity-'))},get:name=>services[name],provide(name,value){services[name]=value},tools:{register(t){registrations.set(t.name,t);return()=>registrations.delete(t.name)}},effect(fn){const off=fn();if(typeof off==='function')cleanups.push(off)},inject(){}}
 apply(ctx)
 const main={agent:{id:'main',session:{header:{}}}},child={agent:{id:'child',session:{header:{parentSession:'main'}}}}
 registrations.get('lg_chat_progress').execute({summary:'正在核对人物认知'},child)
 assert.equal(services.literaryChat.read('main').activity[0].role,'analysis')
 assert.equal(services.literaryChat.read('other').activity.length,0)
 assert.throws(()=>registrations.get('lg_chat_update').execute({revision:0,board:plan()},child),/主会话/)
 assert.throws(()=>registrations.get('lg_chat_progress').execute({summary:'越权'},{agent:{id:'intruder',session:{header:{parentSession:'main'}}}}),/身份/)
 const value={...plan(),tasks:[{id:'r',title:'核对',kind:'review',status:'queued',teamTaskId:'foreign'}]}
 assert.throws(()=>registrations.get('lg_chat_update').execute({revision:0,board:value},main),/不属于/)
 assert.equal(services.literaryChat.read('main').revision,0)
 cleanups.reverse().forEach(fn=>fn())
})

test('stream stage reflects real content, stays session-local and clears on abort',async()=>{
 const services={},hooks={},cleanups=[]
 const ctx={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-chat-stage-'))},get:k=>services[k],provide(k,v){services[k]=v},
  tools:{register(){return ()=>{}}},effect(fn){const off=fn();if(typeof off==='function')cleanups.push(off)},
  inject(names,fn){if(names[0]==='llm')fn({agents:{get:()=>({session:{header:{}}})},on:(k,f)=>hooks[k]=f})}}
 apply(ctx)
 const options={sessionId:'main',tools:[{name:'lg_chat_progress'}]}
 const read=()=>services.literaryChat.read('main')
 const source=async function*(){yield {type:'block-start'};yield {type:'reasoning-delta',text:'private'};throw Error('interrupted')}
 const stream=hooks['llm/stream'](options,source)
 await stream.next();assert.equal(read().modelPhase,'waiting')
 await stream.next();assert.equal(read().modelPhase,'receiving');assert.doesNotMatch(JSON.stringify(read()),/private/)
 assert.equal(services.literaryChat.read('other').modelPhase,null)
 await assert.rejects(stream.next(),/interrupted/);assert.equal(read().modelPhase,null)
 const aux=hooks['llm/stream']({...options,purpose:'title'},source)
 await aux.next();assert.equal(read().modelPhase,null);await aux.return()
 cleanups.reverse().forEach(fn=>fn())
})

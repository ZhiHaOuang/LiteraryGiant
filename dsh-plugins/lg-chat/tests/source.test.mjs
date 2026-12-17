import test from 'node:test'
import assert from 'node:assert/strict'
import {createBoardSource} from '../src/source.js'
const response=value=>({ok:true,json:async()=>({ok:true,value})})
test('an old read cannot replace a saved plan and each request retains its session identity',async()=>{
  const calls=[]
  const source=createBoardSource('session-a',{request:(_url,options)=>new Promise(resolve=>calls.push({resolve,body:JSON.parse(options.body)})),interval:100000,visible:()=>true})
  const unsubscribe=source.subscribe(()=>{})
  const save=source.save(0,{goal:'新计划'})
  assert.equal(calls[1].body.sessionId,'session-a')
  calls[1].resolve(response({revision:1,board:{goal:'新计划'},history:[],members:[]}));await save
  calls[0].resolve(response({revision:0,board:{goal:'旧计划'},history:[],members:[]}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(source.getSnapshot().revision,1)
  unsubscribe();source.dispose()
})
test('failed reads retain the previous plan and provide a recoverable visible error',async()=>{
  let fail=false
  const source=createBoardSource('session-a',{request:async()=>fail?{ok:false,json:async()=>({error:'离线'})}:response({revision:2,board:{goal:'已有计划'},members:[],history:[]}),visible:()=>true})
  await source.refresh();fail=true;await source.refresh()
  assert.equal(source.getSnapshot().board.goal,'已有计划')
  assert.equal(source.getSnapshot().error,'离线')
  fail=false;await source.refresh();assert.equal(source.getSnapshot().error,null);source.dispose()
})


test('polling and repeated author saves cannot abort an in-flight save',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const calls=[]
 const source=createBoardSource('session-a',{request:(_url,options)=>new Promise(resolve=>calls.push({resolve,options})),interval:10,visible:()=>true})
 const off=source.subscribe(()=>{})
 calls[0].resolve(response({revision:0,board:{goal:'旧计划'},history:[],members:[]}))
 await new Promise(resolve=>setImmediate(resolve))
 const save=source.save(0,{goal:'作者修改'})
 t.mock.timers.tick(20);await source.refresh()
 assert.equal(calls.length,2)
 assert.equal(calls[1].options.signal.aborted,false)
 await assert.rejects(source.save(0,{goal:'重复保存'}),/正在保存/)
 calls[1].resolve(response({revision:1,board:{goal:'作者修改'},history:[],members:[]}));await save
 assert.equal(source.getSnapshot().revision,1)
 off();source.dispose()
})

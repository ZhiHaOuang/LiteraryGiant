import {test} from 'node:test'
import assert from 'node:assert/strict'
import {projectRuns} from '../src/runs.js'

test('idle or waiting main session cannot keep a plan live; child execution remains independent',()=>{
  const tasks=[{id:'x',title:'描写',status:'running'}],members=[{id:'x',objective:'核对',status:'running'}]
  assert.deepEqual(projectRuns(tasks,members).map(r=>[r.id,r.status,r.label]),[['member:x','running','运行中'],['plan:x','paused','待继续']])
  assert.equal(projectRuns(tasks,[],{running:true})[0].status,'running')
  assert.equal(projectRuns(tasks,[],{running:true,pending:true})[0].label,'待回应')
})
test('failure, cancellation, interruption and unknown status do not become successful or live',()=>{
  const statuses=['starting','running','completed','failed','cancelled','interrupted','future']
  const members=statuses.map((status,i)=>({id:String(i),status,objective:status,error:status==='failed'?'执行失败':null,summary:'候选'}))
  const rows=projectRuns([],members)
  assert.deepEqual(rows.map(r=>r.status),['queued','running','done','failed','cancelled','interrupted','unknown'])
  assert.equal(rows[3].note,'执行失败')
  assert.equal(rows[2].note,'候选')
})
test('stale execution records never claim to be live; completed records retain their outcome',()=>{
  const rows=projectRuns([{id:'p',status:'running'}],[{id:'a',status:'running'},{id:'b',status:'starting'},{id:'c',status:'completed'}],{running:true,stale:true})
  assert.deepEqual(rows.map(r=>r.status),['unknown','unknown','done','unknown'])
  assert.equal(rows[0].label,'待刷新')
})
test('same task IDs from different sources stay distinct; input state is not changed',()=>{
  const task=Object.freeze({id:'a',title:'核对',status:'blocked',note:'等待确认'})
  const member=Object.freeze({id:'a',objective:'核对',status:'failed',error:'失败原因'})
  const result=projectRuns(Object.freeze([task]),Object.freeze([member]))
  assert.equal(new Set(result.map(r=>r.id)).size,2)
  assert.deepEqual(result.map(r=>[r.source,r.status]),[['member','failed'],['plan','waiting']])
  assert.deepEqual(projectRuns([],[]),[])
})

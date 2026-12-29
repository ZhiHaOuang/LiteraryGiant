import test from 'node:test'
import assert from 'node:assert/strict'
import {recordPreparation} from '../src/planning-outcome.js'

// These are the distinct shapes produced by recentProse. In particular,
// an out-of-range request also puts its boundary into the missing array.
function recorded(overrides){
  const p={after:8,recent:[],anchorAvailable:false,latest:null,missing:[2],omitted:[],coverage:{},...overrides}
  const before=structuredClone(p)
  let event
  recordPreparation({record:(_,e)=>{event=e}},'t','m',p)
  assert.deepEqual(p,before)
  return event
}

test('a chapter skipped by the read budget has no missing-prose claim',()=>{
  const e=recorded({omitted:[8]})
  assert.match(e.summary,/第 8 章.*未读/)
  assert.match(e.detail,/未读第 8 章/)
  assert.match(e.detail,/缺第 2 章/)
})

test('the requested boundary outside the book is not a missing manuscript slot',()=>{
  const e=recorded({outOfRange:true,missing:[2,8]})
  assert.match(e.summary,/第 8 章超出作品/)
  assert.match(e.detail,/缺第 2 章/)
  assert.doesNotMatch(e.detail,/8/)
  assert.doesNotMatch(recorded({outOfRange:true,missing:[8]}).detail,/缺第/)
})

test('only the exact slot determines missing, read or unresolved at the boundary',()=>{
  assert.match(recorded({missing:[2,8],omitted:[6]}).summary,/第 8 章缺正文/)
  assert.match(recorded({anchorAvailable:true,recent:[8],latest:8}).summary,/从第 8 章续接/)
  assert.match(recorded({}).summary,/第 8 章未取得正文/)
})

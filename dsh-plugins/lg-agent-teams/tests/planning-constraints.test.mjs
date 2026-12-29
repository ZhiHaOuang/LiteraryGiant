import test from 'node:test'
import assert from 'node:assert/strict'
import {planningView,planningBasis} from '../src/context.js'
import {parseRefinement,correctionFor,correctedText} from '../src/planning-refinement.js'

const chosen={id:'b',title:'渡河',premise:'涨水前渡河',beats:['先找船'],tradeoffs:['放弃走山路']}
const cards={from:3,to:14,total:12},checks=['水位如何','有船吗']
const constraints=['渡船必定在岸边','不新增人物','涨水前渡河','只规划第3—14章']
const previous={selected:'b',alternatives:[chosen],constraints,brief:'不新增人物',cards,checks}
const contract={cards,checks,optionCount:1}
const source={chapters:[{number:1,paragraphs:['雨停了。']}],plan:{previous,contract}}

test('a clean click keeps the proposal, but a changed scope or abandoned choice reopens its conditions',()=>{
  assert.deepEqual(planningView(source),source)
  for(const plan of [
    {previous,contract:{...contract,cards:{...cards,to:18,total:16}}},
    {previous:{...previous,selected:null},contract}
  ]){
    const view=planningView({...source,plan})
    assert.deepEqual(view.plan.previous.constraints,[])
    assert.deepEqual(view.plan.previous.unverifiedConstraints,constraints)
    assert.equal(view.plan.previous.brief,previous.brief)
  }
})

test('an old frozen receipt is projected again during correction without promoting aligned text or changing its source',()=>{
  const old={...source,plan:{contract,previous:{...previous,priorRisks:[{question:checks[1],verdict:'unsupported'}]}}}
  const frozen=structuredClone(old)
  const prior={evidence:[1,2].map(check=>({check,chapter:1,paragraph:1,quote:'雨停了。'}))}
  const draft='摘要|找船渡河\n情节|3-6|找船|沿岸查找\n情节|7-14|渡河|过河\n依据|1|1|1\n待核|2|是否有船'
  const repair=correctionFor(draft,old,prior,'缺末行',()=>{})
  assert.ok(repair.finalize)
  const {artifact}=parseRefinement(correctedText('交稿',repair),old,prior)
  const branch=planningBasis(old,artifact).previous
  assert.deepEqual(branch.constraints,[previous.brief])
  assert.deepEqual(artifact.constraints,branch.constraints)
  assert.deepEqual(branch.unverifiedConstraints,[constraints[0],chosen.premise,constraints[3]])
  assert.deepEqual(artifact.evidence,[prior.evidence[0]])
  assert.deepEqual(old,frozen)
})

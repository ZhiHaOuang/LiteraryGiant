import test from 'node:test'
import assert from 'node:assert/strict'
import {checkBindings,planningChecks} from '../src/planning-evidence.js'
import {reviewResults} from '../../lg-chat/src/evidence-review.js'

const chapter=number=>({number,paragraphs:['门已封死。','她找到一纸命令。','她不知是谁下的命令。']})
const check=(question,chapters=[2,4,6],missing=[3])=>({
  chapters:chapters.map(chapter),through_chapter:6,narrative:{missing,omitted:[5]},
  plan:{contract:{checks:[question],cards:{from:7,to:10}}}
})
const cite=(n)=>({check:1,chapter:n,paragraph:2,quote:'她找到一纸命令。'})
test('preserves each question, separating missing prose, readings outside scope and missing citations',()=>{
  const source=check('第2、3、4、5章分别写了什么，能否支持第7章的决定？')
  const [p]=checkBindings(source)
  assert.deepEqual(p.sourceChapters,[2,3,4,5])
  assert.deepEqual(p.draftChapters,[7])
  assert.deepEqual(p.missingProse,[3])
  assert.deepEqual(p.notProvided,[5])
  const checks=planningChecks(source,{evidence:[cite(2)]})
  assert.deepEqual(checks[0].missingChapters,[3,4,5])
  assert.deepEqual(checks[0].missingProse,[3])
  assert.deepEqual(checks[0].notProvided,[5])
  const [v]=reviewResults({candidate:{basis:{checks}},contract:source.plan.contract,
    evidenceReview:[{index:1,verdict:'supported',passage:'门已封死',reason:'能回答。'}]})
  assert.equal(v.verdict,'unsupported')
  assert.match(v.reason,/第 3 章缺正文/)
  assert.match(v.reason,/第 5 章未读/)
  assert.match(v.reason,/缺第 4 章引文/)
})
test('a missing anchor is not a missing quotation and an omitted file is not an absent chapter',()=>{
  const s=check('第3章如何收尾？')
  const [r]=planningChecks(s,{evidence:[cite(4)]})
  assert.deepEqual(r.missingProse,[3])
  assert.equal(r.notProvided,undefined)
  assert.equal(r.missingChapter,3)
  const [outside]=planningChecks(check('第5章发生了什么？'),{evidence:[]})
  assert.deepEqual(outside.notProvided,[5])
  assert.equal(outside.missingProse,undefined)
})
test('optional range still allows a single relevant witness and does not credit a future card',()=>{
  const s=check('第2—5章中有什么人物知情的例子？')
  const [r]=planningChecks(s,{evidence:[cite(4)]})
  assert.equal(r.missingChapter,undefined)
  assert.equal(r.missingProse,undefined)
  assert.match(planningChecks(check('第7章有何决定'),{evidence:[cite(4)]})[0].issue,/续写目标/)
})

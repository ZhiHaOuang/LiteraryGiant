import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runWritingChecks,replaceFinding} from '../src/writing-checks.js'

test('checker groups have exact UTF-16 spans, including emoji and CRLF',()=>{
  const text='😀她的的书，，\r\n说白了，这是一次测试。'
  const r=runWritingChecks(text)
  for(const item of r.findings)assert.equal(text.slice(item.start,item.end),item.quote)
  assert.deepEqual(new Set(r.findings.map(i=>i.provider)),new Set(['repetition','punctuation','lieflat']))
  assert.equal(r.findings.find(i=>i.quote==='的的').start,3)
  assert.equal(r.findings.find(i=>i.title==='起手式').replacement,null)
})
test('dialogue, quotations, code, Markdown headings and lists are protected',()=>{
  const text='“不是我杀了他，而是你。的的”\n> 说白了，这是引用。\n# 的的\n- 的的\n```txt\n的的\n```\n「了了」\n`的的`\n她的的书。'
  const report=runWritingChecks(text)
  assert.deepEqual(report.findings.map(i=>i.quote),['的的'])
  assert.equal(report.findings[0].start,text.lastIndexOf('的的'))
  assert.equal(runWritingChecks('“她的的书\n她的的信').findings.length,0)
})
test('short selections are checked without whole-text density or AI scores',()=>{
  assert.equal(runWritingChecks('的的',['repetition']).findings.length,1)
  assert.equal(runWritingChecks('的的',[]).findings.length,0)
  assert.throws(()=>runWritingChecks('的的',['unknown']),/Unknown/)
  assert.throws(()=>runWritingChecks('字'.repeat(400001)),/400,000/)
})
test('accepting one finding rebases later findings; original report is immutable',()=>{
  const source='😀她的的书，，他了了心愿。'
  const before=runWritingChecks(source,['repetition','punctuation'])
  const first=before.findings[0]
  const after=replaceFinding(before,source,first.id,'的')
  assert.equal(before.source,source)
  assert.equal(after.source,'😀她的书，，他了了心愿。')
  for(const item of after.findings.filter(i=>i.status==='open'))assert.equal(after.source.slice(item.start,item.end),item.quote)
  const punctuation=after.findings.find(i=>i.provider==='punctuation')
  assert.equal(replaceFinding(after,after.source,punctuation.id,'，').source,'😀她的书，他了了心愿。')
  assert.throws(()=>replaceFinding(after,after.source,first.id,'的'),/no longer/)
})
test('stale snapshots and changed locations cannot replace another passage',()=>{
  const r=runWritingChecks('她的的书。')
  assert.throws(()=>replaceFinding(r,'他的的书。',r.findings[0].id,'的'),/changed/)
  assert.throws(()=>replaceFinding(r,r.source,r.findings[0].id,'的的'),/different/)
  const ignored={...r,findings:r.findings.map(i=>({...i,status:'ignored'}))}
  assert.throws(()=>replaceFinding(ignored,r.source,r.findings[0].id,'的'),/no longer/)
})
test('overlapping hints are invalidated and empty replacement is explicit',()=>{
  const text='说白了，，今晚要走。', r=runWritingChecks(text)
  const hint=r.findings.find(i=>i.provider==='lieflat')
  const next=replaceFinding(r,text,hint.id,'')
  assert.equal(next.source,'，今晚要走。')
  assert.equal(next.findings.find(i=>i.provider==='punctuation').status,'stale')
})
test('scan limits are explicit and findings never exceed the UI bound',()=>{
  const r=runWritingChecks(('的的。\n').repeat(210),['repetition'])
  assert.equal(r.findings.length,200);assert.equal(r.coverage.truncated,true)
  const long=runWritingChecks('字'.repeat(4001)+'的的\n他的的信。',['repetition'])
  assert.equal(long.coverage.skippedLines,1);assert.equal(long.findings.length,1)
})

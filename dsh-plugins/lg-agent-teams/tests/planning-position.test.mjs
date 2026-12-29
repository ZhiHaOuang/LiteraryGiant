import test from 'node:test'
import assert from 'node:assert/strict'
import {planningChecks} from '../src/planning-evidence.js'

function check(question,positions){
  const source={chapters:[{number:8,paragraphs:Array(10).fill('闻蝶在场。')}],plan:{contract:{checks:[question]}}}
  const evidence=positions.map(paragraph=>({check:1,chapter:8,paragraph,quote:'闻蝶在场。'}))
  return planningChecks(source,{evidence})[0]
}
for(const [phase,near,far] of [['章末',9,2],['的章末',10,4],['章初',2,9],['初',1,10],['开篇',1,7],['章首',2,8]]){
  test('a located quote must respect 第8章'+phase,()=>{
    const q='第8章'+phase+'，闻蝶本人还在现场吗？'
    assert.ok(check(q,[far]).issue)
    assert.deepEqual(check(q,[far,near]).direct,[2])
    assert.equal(check(q,[near]).issue,undefined)
  })
}
test('an explicitly requested first or last paragraph is narrower than an opening or closing window',()=>{
  for(const [label,exact,near] of [['最后一段',10,9],['末段',10,9],['第一段',1,2],['首段',1,2]]){
    const q='第八章的'+label+'，谁在值班？'
    assert.ok(check(q,[near]).issue,label)
    assert.equal(check(q,[exact]).issue,undefined,label)
  }
})
test('initial occurrence and chapter-wide questions do not mean the beginning of a chapter',()=>{
  for(const q of ['第8章初次出现的工具','第8章首次提及归期','第8章初步调查结论','第8章中谁曾在场？']){
    assert.equal(check(q,[7]).issue,undefined,q)
  }
})

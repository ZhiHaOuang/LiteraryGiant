import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkedConflicts} from '../src/story-continuity.js'
import {beginSelection,completeSelection,readingFor} from '../src/plot-selection.js'
import {projectPlots,isProjected} from '../src/plot-synopsis.js'

function sample(){
  const chapters=['云层压低。灯塔失去供电。','守塔人升起旗帜。乌云散去。','渡船见旗停止入港。船长写信。']
    .map((note,i)=>({note,number:22+i}))
  const board=projectPlots({beats:[{id:'one',title:'停航',chapters}]})
  const w={step:2,batchMode:true,pending:{id:'a',revision:3,step:1,board}}
  beginSelection(w)
  return w
}
const input=(link,lines=[1,5])=>({revision:3,candidateId:'a',selections:[{from:22,lines,link}]})
const link={before:3,after:5,kind:'knowledge',reason:'看到旗帜后才停船'}
test('the reader can restore a distant trigger without adding invented text',()=>{
  const w=sample()
  completeSelection(w,input(link))
  const b=w.pending.board.beats[0]
  assert.deepEqual(b.synopsisLines,[1,3,5])
  assert.ok(isProjected(b))
  assert.equal(readingFor(w,b).before.chapter,23)
  assert.equal(readingFor(w,b).after.chapter,24)
  assert.ok(!b.note.includes(link.reason))
  b.chapters[0].note='灯塔恢复供电。'
  assert.equal(readingFor(w,b),undefined)
})
test('no inference by adjacency for an uncertain or parallel pair',()=>{
  for(const kind of ['unclear','parallel']){
    const w=sample()
    completeSelection(w,input({...link,kind}))
    const b=w.pending.board.beats[0]
    assert.deepEqual(b.synopsisLines,[1,5])
    assert.equal(readingFor(w,b).kind,kind)
  }
})
test('wrong span, excessive length, repeated or unsorted references never save',()=>{
  for(const args of [[{...link,after:100}],[{...link,after:3}],[{...link,reason:'x'.repeat(141)}],
    [{...link,kind:'adopt'}],[{...link,content:'invented'}],[link,[5,1]],[link,[1,1,5]]]){
    const w=sample()
    assert.throws(()=>completeSelection(w,input(...args)))
    assert.equal(w.plotRead,undefined)
  }
})
test('rejected semantic opinions are retained separately, never as accepted findings or invented citations',()=>{
  const prior='旅人听说老家已经下雪'
  const passage='他听说江水封冻'
  const rows=[{number:1,note:prior+'。'},{number:4,note:passage+'。'}]
  const c={earlier:1,chapter:4,prior,passage,reason:'消息是否来自同一个人？'}
  const q=[]
  assert.deepEqual(checkedConflicts([c],rows,undefined,[],[],[],q),[])
  assert.deepEqual(q,[{earlier:1,chapter:4,prior,passage}])
  assert.throws(()=>checkedConflicts([{...c,prior:'虚构引文'}],rows,undefined,[],[],[],q))
  assert.equal(q.length,1)
})

test('an explicit agent referral requires two real, unique, unclipped clauses, and never counts twice',()=>{
  const prior='林澈听说港口已封'
  const passage='她听说船长已出发'
  const rows=[{number:2,note:prior+'。'},{number:6,note:passage+'。'}]
  const c={earlier:2,chapter:6,prior,passage,reason:'她在出发前如何得知封港？'}
  const q=[],notes=[]
  assert.deepEqual(checkedConflicts([{...c,gap:'knowledge'}],rows,undefined,[],[],notes,q),[c])
  assert.deepEqual([q,notes],[[],[]])
  for(const override of [{gap:'approved'},{prior:'港口已封'},{passage:'她听说船长'},{reason:'缺'}]){
    assert.throws(()=>checkedConflicts([{...c,gap:'knowledge',...override}],rows))
  }
  assert.throws(()=>checkedConflicts([{...c,gap:'knowledge'}],[rows[0],{number:6,note:passage+'。'+passage+'。'}]))
})
test('an ordinary direct conflict is not re-reported as an advisory',()=>{
  const prior='林澈踩碎了玉环',passage='他仍戴着完好的玉环'
  const rows=[{number:4,note:prior+'。'},{number:7,note:passage+'。'}]
  const c={earlier:4,chapter:7,prior,passage,reason:'玉环是如何复原的？'},q=[]
  assert.deepEqual(checkedConflicts([c],rows,undefined,[],[],[],q),[c])
  assert.deepEqual(q,[])
})

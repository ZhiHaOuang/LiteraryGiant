import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {apply} from '../index.js'
import {createBoardStore} from '../src/store.js'
import {emptyBoard,validateBoard,boardSchema,withPlotFields} from '../src/board.js'
import {projectPlots,refreshPlot,synopsis} from '../src/plot-synopsis.js'
import {stageEdits} from '../src/planning-batches.js'
import {continueDraft} from '../src/plan-review.js'
import {renderChapterReply} from '../src/chapter-work.js'

const fixtures=()=>projectPlots(validateBoard({...emptyBoard(),mode:'planning',beats:[
  {id:'a',title:'渡口',status:'current',chapters:[
    {id:'c1',title:'河岸',number:1,note:'船队起航。',status:'current'},
    {id:'c2',title:'海湾',number:2,note:'水面上亮起了灯。',status:'planned'}
  ]},
  {id:'b',title:'城下',status:'planned',chapters:[
    {id:'c3',title:'城外',number:3,note:'城门紧闭。',status:'planned'}
  ]}
]}))
const repair=(board,note)=>stageEdits({focus:{number:2},edit:{board,numbers:[2]}},board,[{number:2,note}]).draft
const update=(s,who,fn,mode)=>{
  const {revision,board}=s.read('s')
  fn(board)
  return s.update('s',revision,board,who,undefined,mode)
}
function context(t){
  const store=createBoardStore(':memory:')
  t.after(()=>store.close())
  store.update('s',0,fixtures(),'agent',undefined,'batch')
  return store
}
test('a hand-written note can be identical, blank, or different; no automatic rights survive saving it',t=>{
  for(const note of [fixtures().beats[0].note,'','另一条航线。']){
    const db=context(t)
    update(db,'author',b=>Object.assign(b.beats[0],{note,synopsisOrigin:'author'}))
    const before=db.read('s')
    assert.equal(before.board.beats[0].synopsisOrigin,'author')
    const draft=repair(before.board,'灯火熄灭。')
    const result=db.update('s',before.revision,draft,'agent')
    assert.equal(result.board.beats[0].note,note)
    assert.equal(result.board.beats[0].synopsisOrigin,'author')
    assert.deepEqual(result.board.beats[1],before.board.beats[1])
    assert.equal(result.board.beats[0].chapters[1].note,'灯火熄灭。')
    const reply=renderChapterReply(db.read('s'),before.board)
    assert.ok(reply.includes('灯火熄灭。'))
    if(note)assert.ok(reply.includes(note))
    assert.doesNotMatch(reply,/第 1 章|第 3 章/u)
  }
})
test('old board, single card summary or ordinary agent input cannot grant automatic updates, even by exact match',t=>{
  assert.equal(boardSchema.properties.beats.items.properties.synopsisOrigin,undefined)
  for(const claimed of [undefined,'cards-v1','cards-v0','author']){
    const store=createBoardStore(':memory:')
    t.after(()=>store.close())
    const input=fixtures()
    for(const b of input.beats)b.synopsisOrigin=claimed
    const old=input.beats[0]
    if(!claimed)assert.equal(refreshPlot(old,old.chapters.slice(0,1)).note,old.note)
    store.update('s',0,input,'agent',{kind:'written'})
    const board=store.read('s').board
    assert.equal(board.beats[0].synopsisOrigin,undefined)
    assert.equal(repair(board,'灯火熄灭。').beats[0].note,old.note)
    update(store,'agent',b=>{b.beats[0].synopsisOrigin='cards-v1'})
    assert.equal(store.read('s').board.beats[0].synopsisOrigin,undefined)
    update(store,'author',b=>{b.beats[0].synopsisOrigin='cards-v1'})
    assert.notEqual(store.read('s').board.beats[0].synopsisOrigin,'cards-v1')
  }
})
test('verified automatic updates survive title and task changes, a marker omitted by tools and multiple reads',t=>{
  const db=context(t)
  update(db,'author',b=>{b.beats[0].goal='尽早登岸'})
  update(db,'agent',b=>{b.beats[0].title='登岸';for(const a of b.beats)delete a.synopsisOrigin})
  update(db,'author',b=>{b.tasks.push({id:'t1',kind:'review',title:'回看',note:'',status:'queued'})})
  const {board,revision}=db.read('s')
  const other=board.beats[1],old=board.beats[0]
  assert.equal(old.synopsisOrigin,'cards-v1')
  const draft=repair(board,'灯火熄灭。')
  assert.equal(draft.beats[0].note,'船队起航。灯火熄灭。')
  assert.deepEqual(draft.beats[1],other)
  db.update('s',revision,draft,'agent')
  const prior=db.read('s')
  assert.equal(prior.board.beats[0].synopsisOrigin,'cards-v1')
  update(db,'author',b=>{b.beats[0].chapters[1].note='船长拒绝入港。'})
  const current=db.read('s')
  assert.equal(current.board.beats[0].note,'船队起航。船长拒绝入港。')
  assert.equal(current.board.beats[0].synopsisOrigin,'cards-v1')
  assert.throws(()=>db.update('s',prior.revision,prior.board,'author'),/重新读取/)
  assert.deepEqual(db.read('s'),current)
})
test('incoming fields cannot convert a hand-written note back to a projection or erase it',t=>{
  const db=context(t)
  update(db,'author',b=>{b.beats[0].note='从北门入城。'})
  const mine=db.read('s')
  assert.equal(mine.board.beats[0].synopsisOrigin,'author')
  update(db,'agent',b=>{b.beats[0].synopsisOrigin='cards-v1'})
  assert.equal(db.read('s').board.beats[0].synopsisOrigin,'author')
  assert.throws(()=>update(db,'agent',b=>{b.beats[0].note=synopsis(b.beats[0].chapters)}),/作者/)
  assert.throws(()=>update(db,'agent',b=>{b.beats.shift()}),/作者/)
  assert.deepEqual(db.read('s').board,mine.board)
})
test('accepting or declining a held one-card correction respects the same provenance as immediate changes',t=>{
  for(const manual of [true,false])for(const yes of [true,false]){
    const db=context(t)
    if(manual)update(db,'author',b=>{b.beats[0].synopsisOrigin='author'})
    const {revision,board}=db.read('s'),before=board.beats[0]
    const decision={id:'drift:held',kind:'author_review',title:'调整?',note:'',status:'waiting',choices:['保留原安排','按此调整继续']}
    const state={kind:'drift',id:decision.id,focus:{number:2,title:'海湾',note:'灯火熄灭。'}}
    db.update('s',revision,{...board,tasks:[decision]},'agent',state)
    const answer=decision.choices[Number(yes)]
    const result=continueDraft(db,{},{id:'s'},['',decision.id,decision.title,answer],4,1,'selected')
    const actual=db.read('s').board.beats[0]
    assert.equal(actual.note,yes&&!manual?'船队起航。灯火熄灭。':before.note)
    assert.equal(actual.synopsisOrigin,manual?'author':'cards-v1')
    assert.equal(actual.chapters[1].note,yes?'灯火熄灭。':'水面上亮起了灯。')
    if(yes)assert.ok(result.waitingNotice.includes(actual.note))
  }
})
test('missing or stale provenance never proves that the prior text is still the current projection',t=>{
  const store=createBoardStore(':memory:')
  t.after(()=>store.close())
  const draft=fixtures()
  draft.beats[0].note='从前的梗概。'
  store.update('s',0,draft,'agent',undefined,'batch')
  const b=store.read('s').board
  assert.notEqual(b.beats[0].synopsisOrigin,'cards-v1')
  assert.equal(repair(b,'灯火熄灭。').beats[0].note,'从前的梗概。')
})

test('neither a tool call nor a public update can grant a batch projection, even with a complete copied payload',t=>{
  const registrations=new Map(),services={}
  apply({
    profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-origin-host-'))},
    get:k=>services[k],provide(k,v){services[k]=v},
    effect(fn){const off=fn();if(typeof off==='function')t.after(off)},
    inject(){},tools:{register(tool){registrations.set(tool.name,tool);return ()=>registrations.delete(tool.name)}}
  })
  const board=fixtures(),main={agent:{id:'main',session:{header:{}}}}
  const request={revision:0,board,operation:'batch'}
  registrations.get('lg_chat_update').execute(request,main)
  services.literaryChat.update('other',0,board,'agent',false,{kind:'written'},'batch')
  for(const session of ['main','other']){
    const result=services.literaryChat.read(session)
    assert.equal(result.revision,1)
    assert.ok(result.board.beats.every(b=>!b.synopsisOrigin))
    assert.equal(repair(result.board,'灯火熄灭。').beats[0].note,board.beats[0].note)
  }
})
test('same wording with two different provenances survives a restart and stale writes are refused',t=>{
  const file=join(mkdtempSync(join(tmpdir(),'lg-origin-reload-')),'test.sqlite3')
  let store=createBoardStore(file)
  t.after(()=>store.close())
  for(const id of ['mine','derived']){
    const {board,revision}=store.update(id,0,fixtures(),'agent',undefined,'batch')
    if(id==='mine'){
      board.beats[0].synopsisOrigin='author'
      store.update(id,revision,board,'author')
    }
  }
  store.close();store=createBoardStore(file)
  const a=store.read('mine'),b=store.read('derived')
  assert.equal(a.board.beats[0].note,b.board.beats[0].note)
  assert.throws(()=>store.update('mine',b.revision,b.board,'agent'),/重新读取/)
  for(const [id,row] of [['mine',a],['derived',b]]){
    const next=store.update(id,row.revision,repair(row.board,'灯火熄灭。'),'agent')
    assert.equal(next.board.beats[0].note,id==='mine'?a.board.beats[0].note:'船队起航。灯火熄灭。')
    assert.deepEqual(next.board.beats[1],row.board.beats[1])
  }
})

test('an omitted internal marker cannot create a phantom change of a board already shown to Main',()=>{
  const board=fixtures()
  const input=structuredClone(board)
  for(const beat of input.beats)delete beat.synopsisOrigin
  assert.deepEqual(validateBoard(withPlotFields(board,input)),board)
  assert.deepEqual(validateBoard(withPlotFields(emptyBoard(),board)),input)
})

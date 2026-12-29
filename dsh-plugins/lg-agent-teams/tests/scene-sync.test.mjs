import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runOutlineCase} from './outline-host.mjs'
import {sceneBook} from './scene-source-fixture.mjs'

test('the host registers scene-backed knowledge, setting and plot independently and replays each receipt once',async()=>{
  const book=sceneBook(),path=realpathSync(book.path)
  async function run(brief,lookup,sync){
    const state=realpathSync(mkdtempSync(join(tmpdir(),'lg-scene-host-')))
    const result=await runOutlineCase({path,state,brief,lookup,sync,replay:true})
    assert.deepEqual(result.errors,[])
    assert.equal(result.lookup.can_commit,true)
    assert.equal(result.receipts[0].status,'written')
    assert.deepEqual(result.receipts[1],result.receipts[0])
    if(lookup.section==='plot')
      assert.deepEqual(result.receipts[0].rounds[0].plot_scope,{focus:'西港封锁',stage:'已发生',at:'c2p2'})
    const proposal=result.tasks.find(t=>t.outline_action==='propose')
    const review=result.tasks.find(t=>t.outline_action==='review')
    assert.notEqual(proposal.child,review.child)
    return result.main.items
  }
  const people=await run('截至第2章，梳理林澈对父亲的认知变化，更新到人物档案。',{name:'林澈',subject:'父亲'},(step,data)=>{
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
    if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'亲眼所见'}},coverage:{f1:{match:'r1',reason:'相同命题'}}}
    assert.equal(data.passages.c2p4,book.boat.quote)
    return {previous:[],premise:{claim:'父亲还活着',method:'亲见',cite:'c2p4'}}
  })
  assert.equal(people[0].entries[0].structured.conclusion,'父亲还活着')
  for(const [section,name,brief] of [
    ['world','西港','请整理第2章西港的环境并记进环境档案。'],
    ['plot','西港封锁','请梳理第2章发生的西港封锁事件，登记到情节档案。']
  ]){
    const items=await run(brief,{section,name},(step,data)=>{
      const quote='西港封锁，货船禁航。'
      assert.equal(data.passages.c2p2,quote)
      return step==='lg-team-summary-propose'?{beat:name,comparison:'首次核对本章。',decision:'create',text:quote,
        basis:'text',evidence:[{at:'c2p2',quote}]}:{decision:'approved',reason:'独立复核了引文。',
          ...section==='plot'&&{plot_scope:{focus:name,stage:'已发生',scope:'切题',at:'c2p2',quote}}}
    })
    const current=items.find(m=>m.section===section)
    const plot=section==='plot'
    assert.deepEqual(current.sourcePositions,[{chapter:2,scene:1,sceneParagraph:2,...plot&&{roles:['milestone']}}])
    assert.deepEqual(current.plotCheck,plot?{focus:name,stage:'已发生'}:undefined)
  }
  const rows=book.books.readState(path,db=>db.prepare('SELECT revision,item FROM lg_outline_revisions ORDER BY rowid').all())
  assert.deepEqual(rows.map(row=>row.revision),[1,1,1])
  assert.deepEqual(JSON.parse(rows[0].item).evidence,[book.boat])
})

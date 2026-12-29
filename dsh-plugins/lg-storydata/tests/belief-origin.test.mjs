import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../src/service.js'
import {digest} from '../src/contracts.js'

const invited={target:'林澈',topic:'是否受邀',conclusion:'林澈受船主邀请',stance:'相信',method:'转述'}
const words=['见到渡票，沈枝猜林澈受了船主邀请。','沈枝看到落款，更相信是船主邀请了林澈。','船主对沈枝说：“我请林澈来的。”','沈枝见林澈独自登船。']
const content=words.join('\n\n')
const module='core@2.state'
const approve=(ref='r1')=>({ref,decision:'approved',reason:'已分别核对两处依据'})
const operation={op:'create',key:'invitation',facet:'knowledge',structured:invited,sources:[1]}

function book(document=1){
  const path=mkdtempSync(join(tmpdir(),'lg-origins-'))
  const {db}=createBook(path)
  db.prepare('UPDATE document_versions SET content=? WHERE id=?').run(content,document)
  db.close()
  const edit=f=>accessState(path,true,f)
  const read=f=>accessState(path,false,f)
  const api=createOutline({readState:(p,f)=>read(f),changeState:(p,f)=>edit(f)})
  const place={document_id:document,version_id:document}
  function propose(revision,operations,ps=[3]){
    return api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'登船',
      changes:[{id:'shen',title:'沈枝',section:'people',module,text:'受邀登船',basis:'text',links:[],
        expected_revision:revision,operations,evidence:ps.map(paragraph=>({...place,paragraph,quote:words[paragraph-1],sha256:digest(content)}))}]},'writer').token
  }
  const item=(details=true)=>api.registeredCharacter(path,{id:'shen',sourceDetails:details}).items[0]
  const origin={ref:'r1',...place,paragraph:1,quote:words[0],reported:3}
  const review=(token,basisHistory=[origin],items=[approve()])=>api.review(path,token,{items,basisHistory},'independent')
  const commit=token=>api.commit(path,token)
  const count=()=>read(db=>db.prepare('SELECT count(*) AS n FROM lg_outline_belief_origins').get().n)
  return {path,api,edit,propose,item,origin,review,commit,count}
}

test('approval binds to one item and direct source, not an arbitrary former paragraph',()=>{
  const {path,api,propose,item,origin,review,commit,count}=book()
  const token=propose(0,[operation])
  for(const change of [{paragraph:0},{paragraph:3},{reported:2},{document_id:4},{version_id:4},
    {quote:'并无此句'},{quote:''},{paragraph:2},{ref:'r2'},{target:'另一人'}]){
    assert.throws(()=>review(token,[{...origin,...change}]),/推断依据/)
  }
  assert.throws(()=>review(token,[origin],[{...approve(),decision:'rejected'}]),/推断依据/)
  assert.equal(api.inspect(path,token).status,'pending')
  assert.equal(count(),0)
  assert.equal(item(),undefined)
  const second={...origin,paragraph:2,quote:words[1]}
  review(token,[second,origin,origin])
  assert.equal(count(),2)
  assert.equal(item(),undefined)
  assert.throws(()=>review(token,[origin]),/已经审查/)
  assert.throws(()=>api.review(path,token,{items:[approve()]},'independent'),/已经审查/)
  review(token,[origin,second])
  commit(token)
  commit(token)
  review(token,[second,origin])
  assert.equal(count(),2)
  const current=item()
  assert.equal(current.entries.length,1)
  const proof=current.entryProof.invitation
  const point=paragraph=>({chapter:1,paragraph})
  assert.deepEqual(proof.basisHistory,{inferred:[point(1),point(2)],reported:point(3)})
  assert.deepEqual(proof.sourcePositions,[point(3)])
  assert.deepEqual(api.entrySources(path,{id:'shen',module,revision:1,key:'invitation'}).map(e=>e.quote),[words[2]])
  assert.doesNotMatch(JSON.stringify([item(false),api.main(path),api.history(path,{id:'shen',module})]),/渡票|落款|basisHistory/)
})

test('mixed decisions bind to the approved ref after projection, not the adjacent rejected claim',()=>{
  const {path,api,propose,item,origin,review,commit,count}=book(4)
  const other={...operation,key:'alone',structured:{...invited,topic:'同伴',conclusion:'林澈独自登船',method:'亲见'},sources:[1]}
  const token=propose(0,[other,{...operation,sources:[2]}],[4,3])
  const votes=[{...approve(),decision:'rejected'},approve('r2')]
  assert.throws(()=>review(token,[origin],votes),/推断依据/)
  const history=[{...origin,ref:'r2'}]
  assert.throws(()=>review(token,[{...history[0],document_id:1,version_id:1}],votes),/推断依据/)
  review(token,history,votes)
  commit(token)
  const current=item()
  assert.equal(current.entries.length,1)
  assert.equal(current.entryProof.alone,undefined)
  assert.equal(count(),1)
  const p=sceneParagraph=>({chapter:2,scene:1,sceneParagraph})
  assert.deepEqual(current.entryProof.invitation.basisHistory,{inferred:[p(1)],reported:p(3)})
  assert.deepEqual(api.entrySources(path,{id:'shen',module,revision:1,key:'invitation'}).map(e=>e.quote),[words[2]])
})

test('a new current belief may retain a report with its earlier basis only as history',()=>{
  const {path,api,edit,propose,item,review,commit}=book()
  const token=propose(0,[operation])
  review(token)
  commit(token)
  const support=propose(1,[{op:'support',key:'invitation',sources:[1]}],[4])
  api.review(path,support,{items:[approve()]},'independent')
  commit(support)
  const prior=item().entryProof.invitation.basisHistory
  assert.equal(prior.inferred[0].paragraph,1)
  const changed=propose(2,[{op:'update',key:'invitation',structured:{stance:'怀疑',method:'推断'},sources:[1]}],[4])
  api.review(path,changed,{items:[approve()]},'independent')
  commit(changed)
  const current=item().entryProof.invitation
  assert.equal(current.basisHistory,undefined)
  assert.deepEqual(current.previousBelief.basisHistory,prior)
  assert.equal(item(false).entryProof.invitation.previousBelief.basisHistory,undefined)
  edit(db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(content+'变更'))
  assert.doesNotMatch(JSON.stringify(item()),/basisHistory|渡票/)
})

test('no inference may be attached to an observation, disbelief or a different scene',()=>{
  for(const extra of [{method:'亲见'},{stance:'否认'},{method:'推断'}]){
    const {propose,review,count}=book()
    const token=propose(0,[{...operation,structured:{...invited,...extra}}])
    assert.throws(()=>review(token),/推断依据/)
    assert.equal(count(),0)
  }
  const {edit,propose,item,review,commit}=book(4)
  const token=propose(0,[operation])
  review(token)
  commit(token)
  assert.ok(item().entryProof.invitation.basisHistory)
  edit(db=>db.prepare("UPDATE document_versions SET content='以章正文为准' WHERE id=3").run())
  assert.equal(item().entryProof.invitation.basisHistory,undefined)
})

test('a scene replaced by chapter text after approval cannot publish a stale chain',()=>{
  const {path,api,edit,propose,item,review,commit}=book(4)
  const token=propose(0,[operation])
  review(token)
  edit(db=>db.prepare("UPDATE document_versions SET content='从现在起以章为准' WHERE id=3").run())
  assert.throws(()=>commit(token),/依据|过期|失效/)
  assert.equal(api.inspect(path,token).status,'approved')
  assert.equal(item(),undefined)
})

test('an independent concurrent addition cannot steal or erase another key’s origin',()=>{
  const {path,api,propose,item,review,commit}=book()
  const a=propose(0,[operation])
  const b=propose(0,[{...operation,key:'alone',structured:{...invited,topic:'同伴',conclusion:'林澈独自登船',method:'亲见'}}],[4])
  review(a)
  api.review(path,b,{items:[approve()]},'another')
  commit(b)
  assert.equal(item().entryProof.alone.basisHistory,undefined)
  commit(a)
  const after=item()
  assert.equal(after.revision,2)
  assert.equal(after.entryProof.alone.basisHistory,undefined)
  assert.deepEqual(after.entryProof.invitation.basisHistory.inferred,[{chapter:1,paragraph:1}])
})

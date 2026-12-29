import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {digest} from '../../lg-storydata/src/contracts.js'
import {targetEvidence} from '../src/outline-prior.js'
import {runOutlineCase} from './outline-host.mjs'

function setup(skill,related){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-prior-'))),path=join(root,'book')
  createStoryFixture(path)
  const module=skill?'core@2.ability':'core@2.state'
  const api=createOutline({readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)})
  const quote=skill?'她可以'+(related?'引火':'踏浪')+'。':'她听说'+(related?'父亲':'船夫')+'已经离开幻屿。'
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  const change=db.prepare('UPDATE document_versions SET content=? WHERE id=?')
  change.run(skill?'林澈能在掌心引火，只能点亮一支蜡烛。':'当夜有人将钥匙交给阿远。',3)
  change.run(quote,5)
  db.close()
  const target=related?'父亲':'船夫'
  const structured=skill?{name:related?'引火':'踏浪',performance:quote}:
    {topic:'是否离开',target,conclusion:target+'已离开幻屿',method:'听闻',stance:'相信'}
  const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'旧事项',changes:[
    {id:'person:lin',title:'林澈',section:'people',module,text:'旧档',basis:'text',expected_revision:0,links:[],
     evidence:[{document_id:5,version_id:5,paragraph:1,quote,sha256:digest(quote)}],
     operations:[{op:'create',key:'prior',facet:skill?'skill':'knowledge',structured,sources:[1]}]}]},'writer')
  api.review(path,token,{items:[{ref:'r1',decision:'approved',reason:'已核原文'}]},'reader')
  api.commit(path,token)
  return {path,state:join(root,'team'),read:()=>api.registeredCharacter(path,{id:'person:lin'}).items[0],
    revise:()=>accessState(path,true,d=>d.prepare("UPDATE document_versions SET content='这一章另有内容。' WHERE id=5").run())}
}

const approved={decision:'approved',reason:'本段为证'}
function reply(step,skill){
  if(step.endsWith('-propose'))return {changes:{f1:skill?{op:'apply'}:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
  if(step.endsWith('-verdict'))return {items:{r1:skill?{...approved,performance_proof:{support:'逐项直接支持',required:['c2p1']}}:approved},
    coverage:{f1:{match:'r1',reason:'同一事项'}}}
  return skill?{previous:[],findings:[{member:'performance',claim:'能引火点烛。',cite:'c2p1'}]}:
    {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
}

for(const skill of [false,true])for(const mode of ['other','expired','target','bounded']){
  test((skill?'skill':'belief')+' automatic lookup checks prior evidence in scope: '+mode,async()=>{
    const {path,state,read,revise}=setup(skill,mode==='target')
    const old=read().entries[0]
    if(['expired','target'].includes(mode))revise()
    const bounded=mode==='bounded'
    const packets=[]
    const run=await runOutlineCase({path,state,replay:true,lookup:{name:'林澈',...skill?{skill:'引火'}:{subject:'父亲'},
      ...bounded&&{through_chapter:2}},
      brief:(bounded?'截至第2章，':'')+(skill?'梳理林澈引火能力的变化，把核实的变化更新到林澈的人物档案。':
        '梳理林澈对父亲的认知，把核实的变化更新到林澈的人物档案。'),sync(step,data){
        packets.push(data)
        return reply(step,skill)
      }})
    const current=read(),[receipt]=run.receipts
    assert.deepEqual(current.entries[0],old)
    if(mode==='target'||bounded){
      assert.equal(receipt.status,'partial')
      assert.match(receipt.issue,/现有档案/)
      assert.equal(current.revision,1)
      assert.equal(packets.length,0)
      return
    }
    assert.equal(receipt.status,'written',receipt.issue)
    assert.deepEqual(run.receipts[1],receipt)
    assert.equal(current.revision,2)
    assert.equal(current.entries.length,2)
    assert.equal(current.entryProof.prior.freshness,mode==='expired'?'stale':'current')
    assert.equal(current.entryProof[current.entries[1].key].freshness,'current')
    assert.doesNotMatch(JSON.stringify([packets,receipt]),/踏浪|幻屿|另一章|这一章另有/)
    assert.ok(packets.length&&packets.every(p=>!p.revisited?.includes(3)))
  })
}

const state={section:'people',id:'person:lin',module:'core@2.state'}
const focus={...state,subject:'阿枝'}
const belief=(key,target,...sources)=>({key,facet:'knowledge',structured:{target},sources})

test('do not detach shared, unassigned, bound or retired evidence from the prior check',()=>{
  const item={...state,evidence:[1,2,3,4,5,6,7],entries:[
    belief('a','阿枝',1,2),belief('b','阿英',2,3,4),{...belief('c','阿兰',5),target_id:'person:lan'},
    {key:'d',facet:'condition',sources:[6]}
  ],operations:[{op:'retire',key:'gone',sources:[4]}]}
  assert.deepEqual(targetEvidence(item,focus),[1,2,4,5,6,7])
  for(const other of [undefined,{...focus,id:'other'},{...focus,module:'core@2.ability'}])
    assert.deepEqual(targetEvidence(item,other),item.evidence)
  assert.deepEqual(targetEvidence({...item,entries:[...item.entries,belief('a','阿枝',3)]},focus),item.evidence)
})

test('short, variant and unresolved names do not relax prior checks',()=>{
  const item={...state,evidence:[1,2,3,4],entries:[belief('a','Ａ·枝',1),belief('b','A',2),
    belief('c','a枝小姐',3),belief('d',undefined,4)]}
  assert.deepEqual(targetEvidence(item,{...state,subject:'a枝'}),item.evidence)
})

test('similar skills require clarification before unpinning any proof',()=>{
  const item={...state,module:'core@2.ability',entries:[{key:'a',facet:'skill',structured:{name:'引火术'},sources:[1]}],evidence:[1]}
  assert.throws(()=>targetEvidence(item,{...item,skill:'引火'}),/近似技能/)
})

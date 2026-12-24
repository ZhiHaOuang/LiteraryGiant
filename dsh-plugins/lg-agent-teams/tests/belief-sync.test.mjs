import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {runOutlineCase} from './outline-host.mjs'
import {syncForms,syncProposal,syncRequest,syncScan,syncVerdict} from '../src/belief-sync.js'
import {verifyWrite} from '../src/outline-sync.js'

const target={id:'shen',title:'沈枝',subject:'林澈',module:'core@2.state'}
const source={outline_target:target,chapters:[{number:1,paragraphs:['林澈关上灯。']}]}
const plan={checks:[],revision:0}
const fact={claim:'林澈关上灯',method:'亲见',cite:'c1p1'}
const found={previous:[],premise:fact}
const create={op:'create',topic:'灯的操作',stance:'相信'}
const approve={items:{r1:{decision:'approved',reason:'直接见证'}},coverage:{f1:{match:'r1',reason:'同一判断'}}}
function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-sync-'))),path=join(root,'book')
  createBook(path).db.close()
  return {path,state:join(root,'team'),brief:'核对沈枝对林澈的当前认知',outline_target:target}
}

test('discovery references are mandatory, citations are selected from the frozen manuscript',()=>{
  assert.throws(()=>syncScan(plan,source,{...found,premise:{...fact,cite:'c2p1'}}),/cite/)
  const gaps=syncScan(plan,source,found)
  const submit=changes=>syncProposal(source,{},plan,gaps,{changes})
  assert.throws(()=>submit({}),/遗漏/)
  assert.throws(()=>submit({f2:create}),/编号/)
  assert.throws(()=>submit({f1:create,f2:create}),/多余/)
  const {proposal,dispositions}=submit({f1:create})
  assert.deepEqual(proposal.changes[0].evidence,[{chapter:1,paragraph:1,quote:'林澈关上灯。'}])
  assert.equal(dispositions[0].ref,'f1')
  assert.equal(proposal.changes[0].operations[0].key,dispositions[0].key)
})

test('scoped requests keep model settings, withhold proposals and bind only selected passages',()=>{
  const options={provider:'fixture',model:'daily',reasoningEffort:'high',maxTokens:4800,
    tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const raw='字'.repeat(299)+'🌲'+'林澈关上灯'
  const manuscript={...source,chapters:[{number:3,paragraphs:[raw]}]}
  const request=syncRequest(options,{outline_action:'review'},manuscript,plan,{gaps:{reason:'private'},snapshot:{diff:'private'}})
  assert.equal(request.reasoningEffort,options.reasoningEffort)
  assert.equal(request.maxTokens,4800)
  assert.deepEqual(request.tools.map(t=>t.name),['lg_outline_scan'])
  assert.doesNotMatch(JSON.stringify(request.messages),/private/)
  const body=JSON.parse(request.messages[0].content[0].text)
  assert.equal(Object.values(body.passages).join(''),raw)
  assert.equal(body.passages['c3p1-1'][0]+body.passages['c3p1-1'][1],'🌲')
  const select=cite=>syncScan(plan,manuscript,{previous:[],premise:{...fact,cite}})
  assert.equal(select('c3p1-1：林澈关上灯').findings[0].evidence.quote,'林澈关上灯')
  assert.throws(()=>select('c3p1-1：改写过的引文'),/引文/)
})

test('duplicates need a retained or proposed destination, not another deferral',()=>{
  const gaps=syncScan(plan,source,{...found,secondary:{...fact,claim:'林澈把灯关了'}})
  const duplicate={op:'covered',by:'f1'}
  const submit=f1=>syncProposal(source,{},plan,gaps,{changes:{f1,f2:duplicate}})
  assert.throws(()=>submit({op:'covered',by:'f2'}),/不能循环/)
  assert.throws(()=>submit({op:'defer',reason:'证据不足'}),/没有实际承接/)
  assert.throws(()=>submit({op:'defer',reason:'和 f2 重复'}),/同义/)
  const {dispositions}=submit(create)
  assert.equal(dispositions[0].key,dispositions[1].key)
})

test('a rejected row cannot cover an observation and a receipt must match the actual head',()=>{
  const diff={review_items:[{ref:'r1',key:'lamp',op:'create'}],changes:[{after:{entries:[{key:'lamp',structured:fact}]}}]}
  const rejected={items:{r1:{decision:'rejected',reason:'拒绝'}},coverage:approve.coverage}
  assert.equal(syncVerdict(plan,diff,rejected,[{ref:'f1',method:'亲见'}]).coverage[0].key,'')
  assert.equal(syncVerdict(plan,diff,approve,[{ref:'f1',method:'推断'}]).coverage[0].key,'')
  assert.equal(syncVerdict(plan,diff,approve,[{ref:'f1',method:'亲见'}]).coverage[0].key,'lamp')
  assert.throws(()=>verifyWrite({revision:1,item:{entries:[]}},diff,{approved:['r1'],audit:{revision:0}}),/不符/)
})

test('one LG action drives discovery, correction, blind review and verified commit exactly once',async()=>{
  const run=await runOutlineCase({...fixture(),replay:true,sync(step,data,task,n){
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].claim,fact.claim)
      if(!n)return {changes:{}}
      assert.match(data.correction,/遗漏/)
      return {changes:{f1:create}}
    }
    if(step==='lg-team-belief-verdict'){
      assert.equal(data.candidates[0].value.conclusion,fact.claim)
      return approve
    }
    assert.ok(['lg-team-belief-discover','lg-team-belief-review'].includes(step))
    assert.equal(data.work,undefined)
    assert.equal(data.candidates,undefined)
    assert.equal(data.findings,undefined)
    return found
  }})
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,3)
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.equal(run.receipts[0].status,'written')
  assert.equal(run.receipts[0].revision,1)
  assert.equal(run.receipts[0].rounds[0].written[0].value.conclusion,fact.claim)
  assert.equal(run.errors.length,1)
})

test('independent discovery after an empty proposal spawns a new writer and a new blind reviewer',async()=>{
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[]}
    if(step==='lg-team-belief-propose')return {changes:task.outline_round?{f1:create}:{}}
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      return found
    }
    return task.outline_round?approve:{items:{},coverage:{f1:{match:'missing',reason:'未提议'}}}
  }})
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,5)
  assert.equal(run.receipts[0].rounds.length,2)
  assert.equal(run.receipts[0].count,1)
})

test('preview never advances the head even when an independent reviewer approves',async()=>{
  const run=await runOutlineCase({...fixture(),commit:false,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create}}
    if(step==='lg-team-belief-verdict')return approve
    return found
  }})
  assert.equal(run.receipts[0].status,'preview')
  assert.equal(run.receipts[0].revision,0)
  assert.equal(run.receipts[0].count,0)
})

test('a reversal reuses the old key, a new inference gets its own review and both survive readback',async()=>{
  const config=fixture()
  const first=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:[],premise:{...fact,claim:'林澈准备关灯',method:'推断'}}
  }})
  const old=first.receipts[0].rounds[0].written[0].key
  const second=await runOutlineCase({...config,state:join(config.state,'followup'),sync(step,data){
    assert.equal(data.current[0].current.conclusion,'林澈准备关灯')
    if(step==='lg-team-belief-propose')return {changes:{
      f1:{op:'update',prior:'p1',stance:'相信'},f2:{op:'create',topic:'照明需要',stance:'相信'}
    }}
    if(step==='lg-team-belief-verdict')return {
      items:{...approve.items,r2:{decision:'approved',reason:'独立推断'}},
      coverage:{...approve.coverage,f2:{match:'r2',reason:'另项登记'}}
    }
    assert.equal(data.candidates,undefined)
    return {previous:[{ref:'p1',action:'change',reason:'意图已经成为动作'}],premise:fact,
      inference:{claim:'林澈暂时不需要灯光',method:'推断',cite:'c1p1'}}
  }})
  const [a,b]=second.receipts[0].rounds[0].written
  assert.equal(a.key,old)
  assert.notEqual(b.key,a.key)
  assert.deepEqual([a.value.method,b.value.method],['亲见','推断'])
  assert.equal(second.receipts[0].revision,2)
})

test('declining a finding does not lose it when the independent reviewer still sees a gap',async()=>{
  const run=await runOutlineCase({...fixture(),rounds:3,sync(step,data){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-review')return {previous:[]}
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].claim,fact.claim)
      return {changes:{f1:{op:'defer',reason:'认为是背景'}}}
    }
    return {items:{},coverage:{f1:{match:'missing',reason:'原文直接给出'}}}
  }})
  assert.equal(run.receipts[0].status,'author')
  assert.equal(run.receipts[0].revision,0)
  assert.equal(run.receipts[0].gaps.findings[0].claim,fact.claim)
})

test('a double dissent is recorded, one missed item never implies consent to drop it',async()=>{
  const run=await runOutlineCase({...fixture(),sync(step){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-review')return {previous:[]}
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'defer',reason:'一次性的动作'}}}
    return {items:{},coverage:{f1:{match:'unsupported',reason:'没有证据表明持有人知道此事'}}}
  }})
  assert.equal(run.receipts[0].status,'no_change')
  assert.equal(run.tasks[1].artifact.dispositions[0].reason,'一次性的动作')
  assert.equal(run.tasks[2].artifact.coverage[0].unsupported,true)
})

test('interrupted follow-up review reports only the earlier verified commit',async()=>{
  const other={claim:'林澈暂时不需要灯光',method:'推断',cite:'c1p1'}
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-propose')return {changes:{f1:task.outline_round?{...create,topic:'照明需要'}:create}}
    if(step==='lg-team-belief-review')return task.outline_round?null:{...found,inference:other}
    return {...approve,coverage:{...approve.coverage,f2:{match:'missing',reason:'缺少一个判断'}}}
  }})
  const [result]=run.receipts
  assert.equal(result.status,'interrupted')
  assert.equal(result.count,1)
  assert.equal(result.revision,1)
  assert.equal(result.gaps.findings[0].claim,other.claim)
  assert.equal(result.rounds[0].written[0].value.conclusion,fact.claim)
  assert.equal(result.unreviewed,run.tasks.at(-2).id)
})

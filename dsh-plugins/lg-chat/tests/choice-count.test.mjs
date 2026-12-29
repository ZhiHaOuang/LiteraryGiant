import test from 'node:test'
import assert from 'node:assert/strict'
import {bindOpening,planningContract} from '../src/planning-contract.js'
import {branchOptions,requiresChoice} from '../src/planning-handoff.js'

const intent={brief:'接下来怎么规划？',optionCount:1}
const titles=['核实上回','比较互斥分支','由作者决定','写章卡']
const proposal={stepKinds:['evidence','options','choice','cards'],optionCount:1,checks:['谁在场？']}
test('a first comparison with author choice needs a selectable member contract',()=>{
  const call=bindOpening({titles,summary:'先核实再比较',contract:proposal},intent)
  const contract=planningContract(intent,call.titles,call.contract)
  assert.equal(call.contract.optionCount,2)
  assert.equal(contract.optionCount,2)
  assert.deepEqual(contract.checks,proposal.checks)
  const work={contract,delivery:'chapter_plan',candidate:{artifact:{alternatives:[{id:'left',title:'甲'},{id:'right',title:'乙'}]},metrics:{received:2}}}
  assert.ok(requiresChoice(work))
  assert.deepEqual(branchOptions(work).map(c=>c.id),['left','right'])
  work.candidate.metrics.received=1
  assert.deepEqual(branchOptions(work),[])
})
test('no extra alternatives for single, selected, resumed, or non-comparison work',()=>{
  for(const override of [{optionRange:{min:1,max:1}},{prepared:{selection:{id:'left'}}},{resume:{optionId:'left'}},{reopen:true}]){
    assert.equal(planningContract({...intent,...override},titles,proposal).optionCount,1)
  }
  for(const kinds of [['evidence','outline','choice','cards'],['evidence','options','outline','cards']]){
    assert.equal(planningContract(intent,titles,{...proposal,stepKinds:kinds}).optionCount,1)
  }
  assert.equal(planningContract(intent,titles,{...proposal,optionCount:3}).optionCount,3)
})

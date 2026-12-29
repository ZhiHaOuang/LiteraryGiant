import test from 'node:test'
import assert from 'node:assert/strict'
import {auditPoints,coversPoints} from '../src/audit-points.js'
import {checkedConflicts} from '../src/story-continuity.js'

const inquiry='贺平命人查问航线后，又叫来老船长。'
const order='贺平挑中熟悉水路、又主动请缨的季安，发给一封信，命他前往南港。'
const visit='孟溪只看见信封上有船厂的标记。'
const claim='孟溪由此确认他是贺平派来的探子。'
const cards=(b,a=inquiry)=>[a,b,visit+claim].map((note,i)=>({number:21+i,note}))

test('an order after selection is a review anchor but not a witness',()=>{
  const prior='多名自称熟悉海岸的水手中，'+order
  const rows=cards(prior)
  const points=auditPoints({},rows)
  const [p]=points
  assert.equal(p.earlier,22)
  assert.ok(order.includes(p.prior)&&p.prior.includes('命他'))
  const conflict={chapter:23,earlier:22,prior,passage:claim,reason:'见到船厂信封不能锁定派遣人。'}
  const cv={chapter:23,check:conflict.reason,links:[22],passage:p.passage}
  assert.equal(coversPoints(points,cv,rows,checkedConflicts([conflict],rows)),true)
  assert.equal(coversPoints(points,{...cv,links:[21]},rows,[conflict]),false)
  assert.equal(coversPoints(points,{...cv,proofs:[{index:p.index,chapter:23,verdict:'explained',
    passage:visit,reason:'根据信封标记锁定了派遣人。'}]},rows),false)
})

test('reported, hypothetical, withdrawn and switched-subject orders never win over an earlier instruction',()=>{
  for(const sentence of ['据说，'+order,'如果，'+order,order.replace('。','，随后撤回命令。'),
    order.replace('发给','王安发给'),order.replace('命他','并未命他'),'老陈告诉孟溪，'+order]){
    assert.notEqual(auditPoints({},cards(sentence))[0].earlier,22,sentence)
  }
})

test('two concrete orders remain ambiguous',()=>{
  const [p]=auditPoints({},cards(order,'贺平命令船长清查货物。'))
  assert.equal(p.earlier,undefined)
})
test('a direct attribution including the purpose must be supported by the actual assignment',()=>{
  const action='汪清确认使者是宋河派来清点粮仓的人。'
  const see='汪清看到宋河亲笔签署的'
  const checkRows=note=>[inquiry,note,action].map((note,i)=>({number:7+i,note}))
  for(const [note,valid] of [[see+'手令上写明派使者清点粮仓。',true],
    [see+'命令要使者清点粮仓。',true],[see+'使者调令。',false],
    [see+'手令上写明使者送来布匹。',false],[see+'手令上写明派使者清点粮仓，随后撤销指令。',false],
    ['汪清亲耳听见宋河命令使者清点兵马。',false],['汪清看见宋河的印章。',false]]){
    const rows=checkRows(note)
    const points=auditPoints({},rows)
    const [p]=points
    assert.equal(p.actor,'汪清')
    assert.equal(p.principal,'宋河')
    const review={chapter:9,passage:p.passage,check:'是否知晓受托人和具体任务？',links:[8],
      proofs:[{index:p.index,verdict:'explained',chapter:8,passage:note,reason:'签发的是否为这一次委派？'}]}
    assert.equal(coversPoints(points,review,rows),valid,note)
  }
  assert.equal(auditPoints({},checkRows('汪清亲耳听见宋河命令使者清点粮仓。')).length,0)
})

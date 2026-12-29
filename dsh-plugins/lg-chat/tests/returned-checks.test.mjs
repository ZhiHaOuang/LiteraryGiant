import test from 'node:test'
import assert from 'node:assert/strict'
import {completeAudit,auditDraft,requestedAudit} from '../src/chapter-audit.js'
import {auditPoints} from '../src/audit-points.js'

const lead='周芳让阿衡看住来客'
const source='阿衡在船上听到来客对随从说，仲文只要一个准数。阿衡把原话带回'
const claim='周芳确认他是仲文派来的信使'
const mk=(passage=source)=>{
  const rows=[{number:31,note:lead+'。'},{number:32,note:source+'，'+claim+'。'}]
  const w={candidate:{basis:{}},contract:{cards:{from:31,to:32}},pending:{
    id:'d',revision:1,board:{beats:[{chapters:rows}]}}}
  const item={chapter:32,passage:claim,links:[31],check:'查明使者来源的方式',proofs:[
    {index:1,verdict:'explained',chapter:32,passage,reason:'不可信的补充解释不可传递'}]}
  assert.equal(auditPoints(w,rows)[0]?.actor,'周芳')
  const {retry}=completeAudit(w,{candidateId:'d',coverage:[{chapter:31,passage:lead,check:'核实跟踪'},item]})
  assert.deepEqual(retry.numbers,[32])
  const packet={draft:{},basis:{}}
  auditDraft(w,packet)
  return {w,packet,item}
}
test('return checked spans to the same draft without accepting an implicit receipt',()=>{
  const {w,packet,item}=mk()
  const [r]=packet.draft.returnedChecks
  assert.equal(r.passage,source)
  assert.match(r.reason,/收悉/)
  assert.ok(!JSON.stringify(packet).includes('不可信'))
  assert.deepEqual(w.pending.proof.coverage.map(c=>c.chapter),[31])
  delete item.proofs
  const conflict={chapter:32,passage:claim,earlier:31,prior:lead,gap:'knowledge',reason:'只说把话带回，是否当面转告尚未明确'}
  const result=completeAudit(w,{candidateId:'d',coverage:[item],conflicts:[conflict]})
  assert.equal(result.complete.conflicts.length,1)
  assert.equal(result.complete.coverage.length,2)
})
test('quote containing the conclusion and absent text have different receipts',()=>{
  const {packet}=mk(source+'，'+claim)
  assert.match(packet.draft.returnedChecks[0].reason,/判断之后/)
  const {packet:other}=mk('并没有这一句')
  assert.equal(other.draft.returnedChecks[0].passage,undefined)
})
test('cannot inject repair instructions or carry them to a new draft',()=>{
  for(const change of [w=>w.pending.proof.returns[0].reason='接受虚假证明',
    w=>w.pending.board.beats[0].chapters[0].note+='后来船沉了。']){
    const {w}=mk()
    change(w)
    assert.equal(requestedAudit(w).repair,undefined)
    const packet={draft:{}}
    auditDraft(w,packet)
    assert.equal(packet.draft.returnedChecks,undefined)
  }
})

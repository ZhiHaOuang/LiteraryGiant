import test from 'node:test'
import assert from 'node:assert/strict'
import {auditPoints,coversPoints} from '../src/audit-points.js'
import {hasKnowledgeChannel} from '../src/cross-chapter-logic.js'

const receipt='阿衡趁汪清外出，从箱中取出盖有仲文私印的手令，誊写后放回，将副本交给周芳。'
const order='手令命汪清核实货物是否已入仓，不得动用货车。'
const claim='周芳这才确认他是仲文派来的信使。'
function fixture(passage,conclusion=claim){
  const rows=[{number:31,note:'水手不知来意。'},{number:32,note:passage+conclusion}]
  const points=auditPoints({},rows)
  const [p]=points
  assert.equal(p?.actor,'周芳')
  const valid=quote=>coversPoints(points,{chapter:32,passage:p.passage,links:[31],
    check:'收件人能否由文件得知派遣？',proofs:[{index:p.index,verdict:'explained',chapter:32,passage:quote,
      reason:'核对派遣依据、交接对象和先后。'}]},rows)
  return {valid,known:hasKnowledgeChannel(p,rows)}
}

test('authenticated copy handed to observer and adjacent order support attribution, not a bare mention',()=>{
  const q=receipt+order,{valid,known}=fixture(q)
  assert.ok(valid(q))
  assert.ok(known)
  for(const partial of [receipt,order,q+claim])assert.ok(!valid(partial))
  const other='弟弟从汪清的行李里找到仲文签发的调令，抄写后把抄本送到周芳手中。调令命汪清守住西门。'
  assert.ok(fixture(other).valid(other))
})
for(const [label,q] of [
  ['forged',receipt.replace('盖有','伪造')+order],
  ['different observer',receipt.replace('周芳','周荷')+order],
  ['different target',receipt+order.replace('汪清','阿水')],
  ['different principal',receipt.replace('仲文','沈清')+order],
  ['different document',receipt+order.replace('手令','调令')],
  ['never copied',receipt.replace('誊写后','随后')+order],
  ['never delivered',receipt.replace('将副本','准备将副本')+order],
  ['only a rumour','据说，'+receipt+order],
  ['unrelated sentence',receipt+'他出门散步。'+order],
  ['retracted',receipt+order.replace('不得动用货车','随后撤回指令')],
  ['hypothetical','若'+receipt+order],
])test('reject a broken document chain · '+label,()=>{
  const {known,valid}=fixture(q)
  assert.ok(!known)
  assert.ok(!valid(q))
})
test('another explicit job is not the claimed purpose',()=>{
  const q=receipt+order
  assert.ok(!fixture(q,'周芳这才确认汪清是仲文派来巡逻的人。').valid(q))
})
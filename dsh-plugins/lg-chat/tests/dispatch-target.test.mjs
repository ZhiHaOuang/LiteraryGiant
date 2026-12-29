import test from 'node:test'
import assert from 'node:assert/strict'
import {crossChapterChecks,hasKnowledgeChannel,knowledgeProof} from '../src/cross-chapter-logic.js'
import {checkedConflicts} from '../src/story-continuity.js'
import {auditPoints,coversPoints} from '../src/audit-points.js'

const scene='贺平命人清点染料。'
const watch='孟溪亲耳听见贺平命人清点染料。'
const role='孟溪认定水手是贺平派来的联络员。'
const bare='孟溪认定水手是贺平派来的。'
const duty='贺平命令水手打开西闸。'
const make=(a,b,c)=>[a,b,c].map((note,index)=>({number:index+3,note}))
const bystander='账房回家。'
function probe(a,b,c,allowed,excerpt=b){
  const cards=make(a,b,c)
  const original=crossChapterChecks(make(a,bystander,c)).find(p=>p.kind==='attribution')
  assert.ok(original,'the unresolved claim must first be identifiable')
  const points=auditPoints({},cards)
  const point=points.find(p=>p.kind==='attribution')
  if(!allowed)assert.ok(point,'a conflicting or insufficient witness needs review')
  assert.equal(knowledgeProof(original,4,b,excerpt,cards),allowed,'check the actual quotation')
  assert.equal(hasKnowledgeChannel(original,cards),allowed,'check evidence availability on a local edit')
  if(!point)return
  const links=[3,4]
  const base={chapter:5,links,check:'此人获得的是所述委派的消息吗？',passage:point.passage}
  const proof={index:point.index,chapter:4,passage:excerpt,verdict:'explained',reason:'核对说话者、见证人、实际受托人及任务内容。'}
  assert.equal(coversPoints(points,{...base,proofs:[proof]},cards),allowed)
  if(!allowed){
    const report={earlier:3,prior:point.prior??a,chapter:5,passage:point.passage,reason:'这份消息是否足以辨认委派对象及其具体任务？'}
    const checked=checkedConflicts([report],cards)
    assert.equal(coversPoints(points,base,cards,checked),true,'a reviewer can still submit both anchors')
  }
}
for(const [label,a,b,c,allowed,quote] of [
  ['an unrelated anonymous order does not identify a new role',scene,watch,role,false],
  ['the same mismatch via a messenger',scene,'账房告诉孟溪，贺平命人清点染料。',role,false],
  ['an explicit document about an unrelated task',scene,'孟溪读到贺平亲笔签署的调令，命人清点染料。',role,false],
  ['a short quote cannot hide the document task',scene,'孟溪读到贺平亲笔签署的调令，命人清点染料。',role,false,'孟溪读到贺平亲笔签署的调令'],
  ['a bare signed commission can still support the existing review',scene,'孟溪读到贺平亲笔签署的调令。',role,true],
  ['the same listener and task with a simple recipient conclusion',scene,watch,bare,true],
  ['an expressly identified courier giving the actual message',scene,'账房告诉孟溪，水手是贺平派来的。',role,true],
  ['wrong person despite a shared task',duty,'孟溪亲耳听见贺平命令账房打开西闸。',bare,false],
  ['same person and object but opposite action',duty,'孟溪亲耳听见贺平命令水手关闭西闸。',bare,false],
  ['same person and action, different object',duty,'孟溪亲耳听见贺平命令水手打开东闸。',bare,false],
  ['same recipient, other job',duty,'孟溪亲耳听见贺平命令水手清点染料。',bare,false],
  ['a wrong target is not a match just for mentioning the recipient later',duty,'孟溪亲耳听见贺平命令账房把水手带到西闸。',bare,false],
  ['a new purpose announced by the claim',duty,'孟溪亲耳听见贺平命令水手打开西闸。','孟溪据此断定水手是贺平派来清点染料的。',false],
  ['an explicit matching purpose',duty,'孟溪亲耳听见贺平命令水手打开西闸。','孟溪据此断定水手是贺平派来打开西闸的。',true],
  ['a direct dispatch in advance','贺平派遣水手联络织坊。','孟溪亲耳听见贺平命令水手去联络织坊。',role,true],
  ['same order through an intermediary',duty,'船主告诉孟溪，贺平命令水手打开西闸。',bare,true],
  ['same job with an added directional particle',duty,'孟溪亲耳听见贺平命令水手去打开西闸。',bare,true],
  ['the correct subject and task',duty,'孟溪亲耳听见贺平命令水手打开西闸。',bare,true],
  ['actor personally informed by the sender',duty,'贺平亲口告诉孟溪，水手是我派来的。',bare,true],
  ['someone else receives the real instructions',duty,'贺平亲口告诉大副，水手是我派来的。',bare,false],
  ['conditional order',duty,'假如孟溪亲耳听见贺平命令水手打开西闸。',bare,false],
  ['reported witness',duty,'船主转述孟溪亲耳听见贺平命令水手打开西闸。',bare,false],
  ['denied access',duty,'孟溪没听见贺平命令水手打开西闸。',bare,false],
  ['false signature',duty,'孟溪读到伪造的贺平亲笔签署的调令。',bare,false],
])test('bind the acquired knowledge · '+label,()=>probe(a,b,c,allowed,quote))
for(const [label,a,b,c,allowed] of [
  ['the principal explicitly admits commissioning the worker',duty,'贺平当面告诉孟溪，派水手的就是自己。',bare,true],
  ['a stranger cannot admit on behalf of the principal',duty,'阿柳当面告诉孟溪，派水手的就是自己。',bare,false],
  ['the same admission went to a different person',duty,'贺平当面告诉阿柳，派水手的就是自己。',bare,false],
  ['the admission identified another target',duty,'贺平当面告诉孟溪，派账房的就是自己。',bare,false],
  ['a target name inside a different name is insufficient',duty,'孟溪亲耳听见贺平命令水手长打开西闸。',bare,false],
  ['a generic assignment with explicit role is not knowledge of another job','贺平命人计算矿砂。','孟溪亲耳听见贺平命人计算矿砂。','孟溪认定车夫是贺平派来的伙计。',false],
  ['a direct address with matching action','师父命令采药人打开木门。','徒弟听见师父命令采药人开木门。','徒弟认定采药人是师父派来的。',true],
  ['a direct address with the opposite action','师父命令采药人打开木门。','徒弟听见师父命令采药人关木门。','徒弟认定采药人是师父派来的。',false],
  ['a bare dispatch need not invent a purpose','贺平派遣水手。','孟溪亲耳听见贺平派遣水手。',bare,true],
  ['an unnamed witness assignment with the same object but opposing action','贺平命人打开西闸。','孟溪亲耳听见贺平命人关闭西闸。',bare,false],
  ['a critical identity while no reason for the newly asserted job was given','贺平命令水手清点染料。','孟溪亲耳听见贺平命令水手清点染料。',role,false],
  ['a named order relevant to a new role','贺平命令水手联络织坊。','孟溪亲耳听见贺平命令水手联络织坊。',role,true],
  ['same assignment after a minor wording change','贺平命令水手开西闸。','孟溪亲耳听见贺平命令水手打开西闸。',bare,true],
  ['a counterfeit speaker drawing a false conclusion',duty,'阿柳谎称孟溪亲耳听见贺平命令水手打开西闸。',bare,false],
])test('independent order variation · '+label,()=>probe(a,b,c,allowed))
for(const [label,a,b,c,allowed] of [
  ['a different speaker may report an explicit task to the observer',duty,'船主告诉孟溪，贺平命令水手立即打开西闸。',bare,true],
  ['same instruction in a signed note',duty,'孟溪读到贺平签字的手令，明日派水手打开西闸。',bare,true],
  ['same name in a signed note, different assignment',duty,'孟溪读到贺平签字的手令，明日派水手关闭西闸。',bare,false],
  ['a different recipient before a shared task',duty,'孟溪读到贺平签字的手令，明日派账房打开西闸。',bare,false],
  ['direct confirmation to a bystander is not proof',duty,'贺平当面告诉账房，派水手的就是自己。',bare,false],
  ['a change in title does not grant direct access',duty,'伙计转述孟溪看到贺平签字的调令，明日派水手打开西闸。',bare,false],
  ['the principal acknowledges the assignment without restating the task',duty,'贺平告诉孟溪，派水手的正是我。',bare,true],
  ['same job via explicit role and command','何秋命令向导照看孩子。','商贩亲耳听见何秋命令向导照看孩子。','商贩据此断定向导是何秋派来照看孩子的。',true],
  ['mismatched payload via direct report','何秋命令向导照看孩子。','店主告诉商贩，何秋命令向导寻找孩子。','商贩据此断定向导是何秋派来寻找孩子的。',false],
  ['receipt in the same half of a signed commission','何秋派遣向导寻找孩子。','商贩读到何秋亲笔签署的派遣书，指派向导去寻找孩子。','商贩据此断定向导是何秋派来寻找孩子的。',true],
])test('channel and assignment · '+label,()=>probe(a,b,c,allowed))

// The title may describe an action. Changes in word order and verbs can
// preserve an assignment just as a shared object can hide its reversal.
for(const [id,a,b,c,allowed] of [
  ['P01','段历派遣谷禾护送商队。','沈翎亲耳听见段历命令谷禾护送商队。','沈翎认定谷禾是段历派来的护卫。',true],
  ['P02','卢青命令舟子打开北边水闸。','周孟亲耳听见卢青命令舟子把北边水闸打开。','周孟确认舟子是卢青派来的。',true],
  ['P03','方青派遣匠人翻修长桥。','秋辞亲耳听见方青命令匠人翻修长桥。','秋辞认定匠人是方青派来的。',true],
  ['P04','陈章派遣守军驻守西门。','裴雪亲耳听见陈章命令守军去西门驻守。','裴雪认定守军是陈章派来的。',true],
  ['P05','姜夜命令车夫运走茶叶。','余敏听见姜夜命令车夫把茶叶运走。','余敏认定车夫是姜夜派来的。',true],
  ['P06','应时命令仆人守住粮仓。','苏晨亲耳听到应时命令仆人看守粮仓。','苏晨断定仆人是应时派来的。',true],
  ['P07','司马派遣骑兵巡守村口。','陆员收到司马签字的调令，派骑兵巡守村口。','陆员认定骑兵是司马派来的。',true],
  ['P08','程师命令小梅清点粮袋。','程师告诉村长，小梅是我派来的。','村长认定小梅是程师派来的。',true],
  ['P09','方青派遣匠人翻修长桥。','秋辞亲耳听见方青命令匠人尽快翻修长桥。','秋辞认定匠人是方青派来的。',true],
  ['P10','掌柜命令徒弟转交文书。','账房告诉管事，徒弟是掌柜派来的。','管事确认徒弟是掌柜派来的。',true],
  ['N01','段历派遣谷禾护送商队。','沈翎亲耳听见段历命令谷禾截杀商队。','沈翎认定谷禾是段历派来的护卫。',false],
  ['N02','卢青命令舟子打开北边水闸。','周孟亲耳听见卢青命令舟子封闭北边水闸。','周孟确认舟子是卢青派来的。',false],
  ['N03','方青派遣匠人翻修长桥。','秋辞亲耳听见方青命令匠人翻修旧井。','秋辞认定匠人是方青派来的。',false],
  ['N04','陈章派遣守军驻守西门。','裴雪亲耳听见陈章命令卫兵去西门驻守。','裴雪认定守军是陈章派来的。',false],
  ['N05','姜夜命令车夫运走茶叶。','余敏听见姜夜命令车夫烧掉茶叶。','余敏认定车夫是姜夜派来的。',false],
  ['N06','应时命令仆人守住粮仓。','苏晨亲耳听到应时命令仆人撤离粮仓。','苏晨断定仆人是应时派来的。',false],
  ['N07','司马派遣骑兵巡守村口。','陆员收到司马签字的调令，派骑兵巡守城门。','陆员认定骑兵是司马派来的。',false],
  ['N08','程师命令小梅清点粮袋。','程师告诉村长，小孟是我派来的。','村长认定小梅是程师派来的。',false],
  ['N09','方青派遣匠人翻修长桥。','秋辞亲耳听见方青命令大夫翻修长桥。','秋辞认定匠人是方青派来的。',false],
  ['N10','掌柜命令徒弟转交文书。','账房告诉村长，徒弟是掌柜派来的。','管事确认徒弟是掌柜派来的。',false],
])test('natural phrasing · '+id,()=>probe(a,b,c,allowed))
for(const [firstTask,secondTask,ok] of [
  ['封锁路口','解封路口',false],
  ['守住城楼','弃守城楼',false],
  ['收好文书','没收文书',false],
  ['放行船只','停放船只',false],
  ['驻守码头','到码头驻守',true],
  ['领走战马','将战马领走',true],
  ['领走战马','将战马送回',false],
  ['收起旗帜','收起旗帜',true]
])test('action and object · '+firstTask+' / '+secondTask,()=>{
  probe('韩珏命令士卒'+firstTask+'。','林昭亲耳听见韩珏命令士卒'+secondTask+'。','林昭认定士卒是韩珏派来的。',ok)
})
for(const [x,y,allowed] of [
  ['搬木桶','搬新木桶',false],
  ['开门','开外门',false],
  ['锁房门','锁好房门',true],
  ['打开铁门','开铁门',true],
  ['推开院门','推开内院门',false]
])test('a changed object cannot pass as an aspect marker · '+x+' / '+y,()=>{
  probe('施平命令队长'+x+'。','萧喜亲耳听见施平命令队长'+y+'。','萧喜断定队长是施平派来的。',allowed)
})
test('matching the first character of a role and a routine task does not establish an appointment',()=>{
  probe('张松命令访客护送货队。','陈言亲耳听见张松命令访客护送货队。','陈言确认访客是张松派来的护工。',false)
})

for(const [label,a,b,c,allowed] of [
  ['same first character, different occupation','沈青派遣吴九护送使团。','张惠听见沈青命令吴九护送使团。','张惠确认吴九是沈青派来的护工。',false],
  ['same first character, different field','周吉派遣铜匠修理马车。','小进听见周吉命令铜匠修理马车。','小进确认铜匠是周吉派来的修士。',false],
  ['a relevant professional title is supported','周吉派遣铜匠修理马车。','小进听见周吉命令铜匠修理马车。','小进确认铜匠是周吉派来的修理工。',true],
  ['related repair wording','许丰命令小苏修理木桥。','管家听见许丰命令小苏修缮木桥。','管家确认小苏是许丰派来的。',true],
  ['an unchanged destination follows the task','许丰命令小苏把粮车送到前线。','管家听见许丰命令小苏送粮车去前线。','管家确认小苏是许丰派来的。',true],
  ['a related verb stem with the same object','陈甲命令陈乙看守西门。','杜元听见陈甲命令陈乙镇守西门。','杜元确认陈乙是陈甲派来的。',true],
  ['the same task with an adverbial change','陈甲命令陈乙负责看守西门。','杜元听见陈甲命令陈乙立刻看守西门。','杜元确认陈乙是陈甲派来的。',true],
  ['different destination','许丰命令小苏把粮车送到前线。','管家听见许丰命令小苏送粮车去后方。','管家确认小苏是许丰派来的。',false],
  ['opposite direction','张青命令小楠带回公文。','文川听见张青命令小楠带走公文。','文川确认小楠是张青派来的。',false],
  ['shared directional complement','张青命令小楠送出文书。','文川听见张青命令小楠卖出文书。','文川确认小楠是张青派来的。',false],
])test('assignment evidence · '+label,()=>probe(a,b,c,allowed))

import test from 'node:test'
import assert from 'node:assert/strict'
import {crossChapterChecks} from '../src/cross-chapter-logic.js'
import {checkedConflicts} from '../src/story-continuity.js'
import {auditPoints,coversPoints} from '../src/audit-points.js'
import {auditDraft,completeAudit} from '../src/chapter-audit.js'
import {draftComparison} from '../src/plan-review.js'

const command='柳槐令他借送灯之便查访盐仓'
const judgment='苏童据此认定他是柳槐派来查账的信差'
const premise='一名自称与东家相识的客人被带进厅，'+command+'；信差登船，南岸尚不知情。'
const arrival='侍从与书吏核对来客的印记、行程，'+judgment+'，却没有留人。船上流传的只有旧事。'
const cards=(prior=premise,passage=arrival)=>[prior,'客人沿河问路。',passage].map((note,i)=>({number:i+6,title:'小节'+i,note}))
const conflict=(prior=command,passage=judgment)=>({earlier:6,prior,chapter:8,passage,reason:'苏童通过什么途径了解委派人的身份？'})
const claims=rows=>crossChapterChecks(rows).filter(r=>r.kind==='attribution')

test('the bystander, principal and observer remain three separate roles',()=>{
  const rows=cards()
  const [p,...extra]=claims(rows)
  assert.deepEqual(extra,[])
  assert.deepEqual([p?.earlier,p?.chapter,p?.actor,p?.principal,p?.prior,p?.passage],[6,8,'苏童','柳槐',command,judgment])
  assert.equal(draftComparison({}, {beats:[{chapters:rows}]}),undefined)
})
test('a clipped order, full clause or wider excerpt survives a descriptive identity claim',()=>{
  const rows=cards()
  for(const c of [conflict(),conflict(command.slice(2),judgment.slice(2)),conflict(premise.split('；')[0],arrival.split('。')[0]),conflict(premise,arrival)]){
    assert.deepEqual(checkedConflicts([c],rows),[c])
  }
  assert.deepEqual(checkedConflicts([conflict('自称与东家相识')],rows),[])
})
test('a missing bridge requests the affected row once; two anchored quotations open a decision',()=>{
  const rows=cards()
  const board={beats:[{chapters:rows}]}
  const w={candidate:{basis:{}},contract:{checks:[]},pending:{id:'v',revision:1,board}}
  const coverage=rows.map(({number,note})=>({chapter:number,passage:note,check:'核对行动顺序以及消息来源。',links:number===8?[6]:[]}))
  const result=completeAudit(w,{candidateId:'v',coverage})
  assert.deepEqual(result.retry?.numbers,[8])
  const frame={draft:{},basis:{}}
  assert.deepEqual(auditDraft(w,frame).numbers,[8])
  assert.deepEqual(frame.draft.context.map(c=>c.number),[6,7])
  const complete=completeAudit(w,{candidateId:'v',coverage:[coverage[2]],conflicts:[conflict()]})
  assert.equal(complete.audited?.coverage.length,3)
  assert.deepEqual(complete.complete?.conflicts,[conflict()])
  const findings=draftComparison({conflicts:complete.complete.conflicts},board,true).findings
  assert.deepEqual(findings.map(f=>[f.earlier,f.chapter,f.expected,f.proposal]),[[6,8,command,judgment]])
})
test('the submitted source, wording, order and range remain mandatory',()=>{
  const rows=cards()
  for(const c of [{prior:command+'伪造'},{passage:judgment+'伪造'},{chapter:4},{earlier:8},{paragraph:2},{approved:true}])
    assert.throws(()=>checkedConflicts([{...conflict(),...c}],rows,undefined,[{number:6,paragraphs:[{paragraph:1,text:premise}]}]))
  assert.throws(()=>checkedConflicts([conflict()],rows,{from:9,to:11}))
  assert.throws(()=>checkedConflicts([conflict()],cards('【章内事件】进门。【依据】'+premise)))
  const source={...conflict(),paragraph:1}
  assert.deepEqual(checkedConflicts([source],rows,undefined,[{number:6,paragraphs:[{paragraph:1,text:'据传，'+command}]}]),[])
})
test('the order is not a proof of receipt and a document reaches only its reader',()=>{
  for(const [actor,ok] of [['苏童',true],['侍从',false]]){
    const rows=cards()
    const source=actor+'读到柳槐亲笔签署的密令。'
    rows[1].note=source
    const points=auditPoints({},rows)
    const row={chapter:8,links:[6,7],passage:judgment,check:'核对认定人及其直接知情依据。'}
    const prove=(chapter,passage)=>coversPoints(points,{...row,proofs:[{index:1,chapter,passage,verdict:'explained',reason:'此人是否亲自收到过这道命令？'}]},rows)
    assert.equal(prove(6,command),false)
    assert.equal(prove(8,judgment),false)
    assert.equal(prove(7,source),ok)
  }
})
for(const [label,early] of [
  ['a relative self-description','一位自称熟悉水路的商人进门，'+command+'。'],
  ['a simple order',command+'。'],
  ['a feminine pronoun','一位自称城里来的绣工被引见，柳槐令她前往驿馆。'],
  ['an ordinary command','自称早年见过掌柜的学徒应召上前，柳槐命人查清库银。'],
])test('locate a separate dispatch · '+label,()=>{
  const [p]=claims(cards(early,judgment+'。'))
  assert.equal(p?.earlier,6)
  assert.ok(p.prior.startsWith('柳槐'))
})
for(const [label,early] of [
  ['speaker claims the order','客人自称，'+command+'。'],
  ['the guest reported the order','自称商队护卫的客人说，'+command+'。'],
  ['hearsay frames both','据说，'+premise],
  ['a hypothetical','假如有人到场，'+command+'。'],
  ['a denial','柳槐并未令他借送灯之便查访盐仓。'],
  ['a retracted order',command+'，随后撤回这道命令。'],
  ['quoted speech','书吏说：“'+command+'。”'],
  ['a feeling','柳槐令他失望。'],
  ['a reported second speaker','一位自称来自水寨的商人进门，书吏转述柳槐命人查清库银。']
])test('no unqualified order · '+label,()=>{
  const [p]=claims(cards(early,judgment+'。'))
  assert.equal(p?.actor,'苏童')
  assert.equal(p.earlier,undefined)
})
for(const [label,statement] of [
  ['an unrelated negative action',judgment+'，但他没有开口。'],
  ['another person stays behind',judgment+'，账房并未跟着上船。'],
  ['a separate unfinished action',judgment+'，却尚未进城。'],
  ['a denial about another action',judgment+'，却否认看过书信。'],
  ['a direct claim without a causal connective','苏童认定木匠是柳槐派来的，却没有追问。'],
  ['a comparison before the claim','苏童把货单与印花一对，认定木匠是柳槐派来的，却没有追问。'],
])test('a later action retains the earlier judgment · '+label,()=>{
  const found=claims(cards('柳槐命人查清库银。',statement))
  assert.deepEqual(found.map(p=>[p.actor,p.principal,p.earlier]),[['苏童','柳槐',6]])
})
for(const [label,statement] of [
  ['reported claim','据说，'+judgment+'，却没有留人。'],
  ['conditional claim','如果信物无误，'+judgment+'，却没有留人。'],
  ['negative condition','如果掌柜没有反驳，'+judgment+'。'],
  ['indirect speech','商人转述，'+judgment+'。'],
  ['direct speech','商人说：“'+judgment+'，却没有留人。”'],
  ['denial',judgment.replace('据此认定','据此仍不能认定')+'。'],
  ['negated inference',judgment.replace('据此认定','并未据此认定')+'。'],
  ['negative with a clipped subject',judgment.replace('据此认定','没有据此认定')+'，却没有留人。'],
  ['question',judgment+'吗？'],
  ['a withdrawal',judgment+'，随后撤回了这个判断。'],
  ['a repudiation',judgment+'，转眼又否认了这一结论。'],
  ['quotation only',judgment+'，这只是未经证实的传闻。']
])test('do not turn a report or withdrawn judgment into knowledge · '+label,()=>{
  assert.deepEqual(claims(cards('柳槐命人查清库银。',statement)),[])
})
test('a report cannot escape its surrounding words by shortening both quotations',()=>{
  for(const prior of ['客人自称，'+command+'。','自称看守的客人声称，'+command+'。','据传，'+premise])
    assert.deepEqual(checkedConflicts([conflict()],cards(prior,judgment+'。')),[])
  for(const passage of ['据说，'+judgment+'。','商人说：“'+judgment+'。”',judgment+'，这只是传闻。'])
    assert.deepEqual(checkedConflicts([conflict()],cards(command+'。',passage)),[])
})
test('two independent observers in one sentence require separate quotations',()=>{
  const second='元澈据此认定船主是柳槐派来的'
  const rows=cards('柳槐命人查清库银。',judgment+'，'+second+'，两人都没有拦船。')
  const points=auditPoints({},rows)
  assert.deepEqual(points.map(p=>[p.index,p.actor,p.passage]),[[1,'苏童',judgment],[2,'元澈',second]])
  const first=conflict('柳槐命人查清库银',judgment)
  const another={...first,passage:second}
  const row={chapter:8,links:[6],check:'分别确认两个人的消息从何而来。'}
  assert.equal(coversPoints(points,row,rows,checkedConflicts([first],rows)),false)
  assert.equal(coversPoints(points,row,rows,checkedConflicts([first,another],rows)),true)
})
test('a second observer can withdraw without retracting the first observer’s identification',()=>{
  for(const second of ['元澈据此认定船主是柳槐派来的','元澈断定船主是柳槐派来的']){
    const rows=cards(command+'。',judgment+'，'+second+'，随后元澈撤回这项判断。')
    assert.deepEqual(claims(rows).map(p=>p.actor),['苏童'])
    assert.deepEqual(checkedConflicts([conflict(),conflict(command,second)],rows),[conflict()])
  }
})
test('a nested sentence belongs to the speaker until the closing quotation mark',()=>{
  const spoken=cards(command+'。','商人表示：“雨停了。'+judgment+'。”')
  const separate=cards(command+'。','商人表示：“雨停了。”'+judgment+'。')
  assert.deepEqual(claims(spoken),[])
  assert.deepEqual(checkedConflicts([conflict()],spoken),[])
  assert.deepEqual(claims(separate).map(p=>p.actor),['苏童'])
  assert.deepEqual(checkedConflicts([conflict()],separate),[conflict()])
})
test('a name alone cannot qualify an ambiguous quote on either card',()=>{
  assert.deepEqual(checkedConflicts([conflict('柳槐'),conflict(command,'苏童')],cards()),[])
})
test('a condition or negation stays attached to the claim when the quotation is clipped',()=>{
  for(const statement of ['倘若没有人出面，'+judgment,'如果凭据齐全，'+judgment,
      judgment.replace('据此','并未据此'),judgment.replace('据此','从未据此')]){
    const rows=cards(command+'。',statement+'。')
    const issues=['据此认定他是柳槐派来查账的信差','他是柳槐派来查账的信差'].map(s=>conflict(command,s))
    assert.deepEqual(claims(rows),[])
    assert.deepEqual(checkedConflicts(issues,rows),[])
  }
})
test('an unrelated report and the absence of a retraction do not cancel a named judgment',()=>{
  for(const text of [judgment+'，又听说有人送信',judgment+'，当夜并没有推翻原判','书吏否认见过旅客，'+judgment]){
    const rows=cards(command+'。',text+'。')
    assert.deepEqual(claims(rows).map(p=>p.actor),['苏童'])
    assert.deepEqual(checkedConflicts([conflict()],rows),[conflict()])
  }
})
test('a preceding actor’s denied conclusion cannot disqualify another actor’s affirmative one',()=>{
  const rows=cards(command+'。','元澈并未认定客人是柳槐派来的，'+judgment+'。')
  assert.deepEqual(claims(rows).map(p=>p.actor),['苏童'])
  assert.deepEqual(checkedConflicts([conflict()],rows),[conflict()])
})

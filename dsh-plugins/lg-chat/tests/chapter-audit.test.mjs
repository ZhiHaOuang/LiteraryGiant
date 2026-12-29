import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard,updateSchema} from '../src/board.js'
import {auditScope,auditReceipt,checkAudit,completeAudit,requestedAudit} from '../src/chapter-audit.js'
import {planningIntegration,draftPreview,savedWork,restoreWork} from '../src/planning-handoff.js'
import {stageBatch,stageEdits} from '../src/planning-batches.js'
import {draftComparison} from '../src/plan-review.js'
import {reviewResults} from '../src/evidence-review.js'
import {allowPlanningCall} from '../src/planning-tools.js'
import {projectPlots} from '../src/plot-synopsis.js'

const notes=['北城闭门。','船到南岸。','群鸦惊起。','门卫放行。','信使登船。','巡夜人回府。','关口停战。','水面熄灯。','信使入城。','书吏记录放行时刻。']
const outline=[{from:21,to:25,title:'南岸',summary:'渡口点灯。'},{from:26,to:30,title:'巡查',summary:'入城交信。'}]
const questions=['城门开着吗','谁送信']
function draft(){
  const basis={chapters:[{number:4,version_id:'v1',paragraphs:[{paragraph:1,text:'城门关闭。'}]}],
    checks:questions.map((question,i)=>({question,citations:[{chapter:4,paragraph:1,quote:i?'信使送信':'城门关闭。'}]})),
    records:[{name:'北城',revision:12,approval:'candidate',layer:'belief',summary:'城中有人。'}]}
  const candidate={task_id:'member1',source:{fingerprint:'source1'},revision:0,basis}
  const w={candidate,batchMode:true,anchors:[],outline:structuredClone(outline),step:1,authorAnswer:'南岸路线',delivery:'chapter_plan',
    contract:{optionCount:1,cards:{from:21,to:30,total:10},checks:questions,deliverables:[{kind:'cards'}]},
    plan:[{title:'拟卡',status:'running'}],planning:{brief:'规划下文'}}
  const chapters=notes.map((note,i)=>({number:21+i,title:'题'+i,note}))
  stageBatch(w,emptyBoard(),{from:21,chapters:chapters.slice(0,6)})
  w.step++
  const board=projectPlots(stageBatch(w,emptyBoard(),{from:27,chapters:chapters.slice(6)}).draft)
  w.pending={id:'draft1',board,changed:board.beats.flatMap(b=>b.chapters),revision:0}
  return w
}
const decision={version:'event',earlier:4,paragraph:1,kind:'source',chapter:24,proposal:'门卫放行',expected:'城门关闭',from:24,to:24}
const coverage=w=>w.pending.board.beats.flatMap(b=>b.chapters).map(c=>({chapter:c.number,passage:c.note,check:'逐项核对'+c.title,...c.number===30?{links:[24]}:{}}))
function first(w){
  return {candidateId:w.pending.id,coverage:coverage(w),evidenceReview:[
    {index:1,verdict:'supported',reason:'已明说关闭',passage:'城门关闭'},
    {index:2,verdict:'supported',reason:'缺引文',passage:'书吏送信'}]}
}
function start(w){
  const result=checkAudit(w,first(w))
  w.audit=auditReceipt(w,result,[decision])
  w.decisions=[{answer:'保留原安排',versions:['event'],changes:[decision]}]
  w.edit={numbers:[24]}
  w.pending=null
  return w
}
function amend(w=start(draft())){
  const result=stageEdits(w,emptyBoard(),[{number:24,note:'门卫查验后仍不放行。'}])
  const board=projectPlots(result.draft)
  w.pending={id:'draft2',board,revision:2,changed:board.beats.flatMap(b=>b.chapters)}
  w.candidate.revision=2
  return w
}
function request(w){
  const opts=planningIntegration({tools:[{name:'lg_chat_update',parameters:updateSchema}]},[],w,new Set(['lg_chat_update']))
  const text=opts.messages.at(-1).content[0].text
  return {text,json:JSON.parse(text.split('\n').at(-1)),schema:opts.tools[0].parameters.properties}
}

test('only a complete chapter audit can be reused, not one tool call or a member handoff',()=>{
  const w=draft(),v=first(w)
  assert.equal(auditScope(w).mode,'full')
  assert.deepEqual(request(w).schema.verification.required,['candidateId','coverage','evidenceReview'])
  for(const invalid of [undefined, v.coverage.slice(1),v.coverage.toReversed(),v.coverage.with(3,v.coverage[0]),
    ...[{passage:'其他章的句子'},{check:''},{links:[500]},{links:[24]},{approved:true}].map(fields=>v.coverage.with(3,{...v.coverage[3],...fields}))])
    assert.throws(()=>checkAudit(w,{...v,coverage:invalid}),/coverage/)
  assert.throws(()=>checkAudit(w,{...v,evidenceReview:v.evidenceReview.slice(1)}),/核实题/)
  assert.equal(checkAudit(w,v).coverage.length,10)
})

test('an author repair checks both seams, a remote linked consequence, all other card texts, and the previously invalid source answer',()=>{
  const w=start(draft())
  const {json:repair,schema:editing}=request(w)
  assert.deepEqual(editing.edits.items.properties.number.enum,[24])
  assert.deepEqual(repair.staged.chapters.map(c=>c.number),[23,24,25,30])
  amend(w)
  const {json,schema,text}=request(w)
  const expected={mode:'delta',numbers:[23,24,25,30],changed:[24],questions:[2]}
  assert.match(text,/draft\.context.*最初目的.*亲见或听到.*最终带回.*指定章的 coverage\.check.*verification\.conflicts/u)
  assert.equal(schema.verification.properties.coverage.maxItems,expected.numbers.length)
  assert.equal(schema.edits,undefined)
  assert.deepEqual(auditScope(w),expected)
  assert.deepEqual(json.draft.chapters.map(c=>c.number),expected.numbers)
  assert.equal(json.draft.context.length,6)
  assert.ok(json.draft.context.some(c=>c.note==='北城闭门。'))
  assert.deepEqual(json.basis.chapters,w.candidate.basis.chapters)
  assert.deepEqual(json.basis.checks.map(c=>c.index),[2])
  assert.deepEqual(json.draft.verifiedEvidence.map(e=>e.index),[1])
  assert.deepEqual(json.draft.plots.map(p=>p.note),w.pending.board.beats.map(b=>b.note))
  const {columns,rows}=json.basis.records
  assert.deepEqual(Object.fromEntries(columns.map((key,i)=>[key,rows[0][i]])),w.candidate.basis.records[0])
  assert.deepEqual(schema.verification.properties.evidenceReview.items.properties.index.enum,[2])
  const data={coverage:coverage(w).filter(c=>expected.numbers.includes(c.chapter)),evidenceReview:[
    {index:2,verdict:'supported',reason:'信使送信',passage:'信使送信'}]}
  const result=checkAudit(w,data)
  assert.equal(result.coverage.length,10)
  assert.equal(result.coverage[3].passage,'门卫查验后仍不放行。')
  assert.deepEqual(reviewResults({...w,evidenceReview:result.evidenceReview}).map(e=>e.verdict),['supported','supported'])
  assert.throws(()=>checkAudit(w,{...data,evidenceReview:first(w).evidenceReview}),/核实题/)
  const saved=JSON.parse(JSON.stringify({kind:'retry',work:savedWork(w)}))
  assert.match(draftPreview(saved).action,/23、24、25、30/)
  assert.deepEqual(auditScope(restoreWork(saved,3,1,'new')),expected)
})

test('no reuse after missing/changed receipts, input, unrelated notes, section boundaries, evidence, selection or author decision',()=>{
  for(const change of [w=>delete w.audit,w=>w.audit.coverage.pop(),w=>w.audit.evidence[0].passage='假证据',
    w=>w.candidate.task_id='other',w=>w.candidate.source.fingerprint='changed',w=>w.candidate.basis.chapters[0].version_id=2,
    w=>w.candidate.basis.characterHistory=[{name:'李四'}],w=>w.outline[0].to++,w=>w.pending.board.beats[1].title='其他情节',
    w=>w.pending.board.beats[1].chapters[1].note='传信。',w=>w.decisions[0].versions=['other'],
    w=>w.decisions[0].answer='按此调整继续',w=>w.authorAnswer='更换选案',w=>w.pending.board.beats[0].note='假设落空']){
    const w=amend()
    change(w)
    assert.equal(auditScope(w).mode,'full',String(change))
  }
})
test('a full cross-chapter check still detects a newly introduced conflict with a remote unchanged scene',()=>{
  const w=amend(),b=w.pending.board
  b.beats[0].chapters[3].note='守卫不许阿离出城。'
  b.beats[1].chapters[4].note='阿离走出城门，踏上石桥。'
  const other=draftComparison(w,b,true).findings
  assert.ok(other.some(f=>f.earlier===24&&f.chapter===30))
})

test('only a misquoted chapter and an invalid source answer need a new response. Never drop a prior conflict',()=>{
  const w=draft(),submission=first(w)
  const issue={earlier:4,paragraph:1,prior:'城门关闭',chapter:24,passage:'门卫放行',reason:'缺少开门经过。'}
  submission.conflicts=[issue]
  submission.coverage[7].passage='抄错的原句'
  const firstTry=completeAudit(w,submission)
  assert.deepEqual(firstTry.retry,{numbers:[28],questions:[2]})
  assert.equal(firstTry.audited,undefined)
  assert.equal(w.audit,undefined)
  const {json,schema}=request(w)
  assert.deepEqual(json.draft.chapters.map(c=>c.number),[28])
  assert.equal(json.draft.context.length,9)
  assert.deepEqual(json.basis.checks.map(c=>c.index),[2])
  assert.deepEqual(schema.verification.properties.coverage.items.properties.chapter.enum,[28])
  assert.throws(()=>completeAudit(w,submission),/coverage/)
  const next={candidateId:w.pending.id,coverage:[coverage(w)[7]],evidenceReview:[{index:2,verdict:'supported',reason:'确为信使',passage:'信使送信'}]}
  const saved=restoreWork(JSON.parse(JSON.stringify({work:savedWork(w)})),7,1,'new')
  assert.equal(requestedAudit(saved).repair,true)
  const result=completeAudit(saved,next)
  assert.equal(result.audited.coverage.length,10)
  assert.deepEqual(result.complete.conflicts,[issue])
  assert.equal(result.audited.evidence.length,2)
  w.pending.board.beats[0].chapters[1].note='另一版。'
  assert.equal(requestedAudit(w).repair,undefined)
  assert.throws(()=>completeAudit(w,next),/coverage/)
})

test('an isolated evidence typo never asks for any chapter coverage twice',()=>{
  const w=draft()
  assert.deepEqual(completeAudit(w,first(w)).retry,{numbers:[],questions:[2]})
  const {json,schema}=request(w)
  assert.equal(schema.verification.properties.coverage,undefined)
  assert.equal(json.draft,undefined)
  assert.equal(json.candidateId,w.pending.id)
  assert.equal(schema.verification.properties.conflicts,undefined)
  assert.deepEqual(json.basis.chapters,w.candidate.basis.chapters)
  assert.deepEqual(json.basis.checks.map(c=>c.index),[2])
  assert.ok(!JSON.stringify(json).includes('信使登船'))
  const next=completeAudit(w,{candidateId:w.pending.id,evidenceReview:[{index:2,verdict:'partial',reason:'无法确认姓名'}]})
  assert.equal(next.audited.evidence.length,1)
  assert.equal(next.audited.coverage.length,10)
  assert.equal(next.audited.evidenceReview[1].verdict,'partial')
})

test('questions about the candidate itself are never reused as stable source answers',()=>{
  for(const question of ['第24章沿用了哪条承诺？','新稿符合前文吗','第十章至第二十五章能否过河？']){
    const w=draft()
    w.contract={...w.contract,checks:[question,questions[1]]}
    w.candidate.basis.checks[0].question=question
    const result=checkAudit(w,first(w))
    assert.equal(result.evidence.length,0)
  }
})
test('a mutated proof after interruption invalidates the narrower request',()=>{
  const w=draft()
  assert.ok(completeAudit(w,first(w)).retry)
  w.pending.proof.coverage[1].check='已变化'
  assert.equal(requestedAudit(w).mode,'full')
  assert.equal(requestedAudit(w).numbers.length,10)
})

test('an evidence typo may travel with a real author choice but cannot be accepted or used as a valid source',()=>{
  const w=draft()
  const input={...first(w),conflicts:[{earlier:4,paragraph:1,prior:'城门关闭',chapter:24,passage:'门卫放行',reason:'缺少开门经过。'}]}
  const r=completeAudit(w,input)
  assert.deepEqual(r.retry,{numbers:[],questions:[2]})
  assert.equal(r.audited,undefined)
  assert.deepEqual(r.deferred.audited.evidence.map(e=>e.index),[1])
  assert.equal(r.deferred.conflicts.length,1)
  w.audit=auditReceipt(w,r.deferred.audited,[decision])
  w.decisions=[{answer:'按此调整继续',versions:['event'],changes:[decision]}]
  w.pending.id='fresh'
  assert.deepEqual(requestedAudit(w).questions,[2])
  const rows=coverage(w).filter(c=>requestedAudit(w).numbers.includes(c.chapter))
  assert.throws(()=>completeAudit(w,{candidateId:'fresh',coverage:rows}),/原编号/)
})

test('an issue can name remote evidence on the board without making those chapters writable',()=>{
  const w=draft()
  const finding={...decision,reason:'第4章的限制只在府内生效。第21章称驿站在外，第28章却以违令追责。'}
  w.audit=auditReceipt(w,checkAudit(w,first(w)),[finding])
  w.decisions=[{answer:'保留原安排',versions:['event'],changes:[finding]}]
  w.edit={numbers:[24]}
  w.pending=null
  const {json,schema}=request(w)
  const expected=[21,23,24,25,28,30]
  assert.deepEqual(schema.edits.items.properties.number.enum,[24])
  assert.deepEqual(json.staged.chapters.map(c=>c.number),expected)
  assert.throws(()=>stageEdits(w,emptyBoard(),[{number:21,note:'越界。'}]))
  amend(w)
  assert.deepEqual(auditScope(w).numbers,expected)
  assert.deepEqual(request(w).json.draft.context.map(c=>c.number),[22,26,27,29])
  assert.throws(()=>checkAudit(w,{coverage:coverage(w).filter(c=>[23,24,25,30].includes(c.chapter)),
    evidenceReview:first(w).evidenceReview.slice(1)}),/coverage/)
})

test('chapter references include grouped and ranged indices, but exclude paragraph numbers and amounts',()=>{
  const w=draft()
  const finding={...decision,reason:'第廿段待定。第21、26章和第27—28章在场，第22段有29枚金币。另见第99章。'}
  w.audit=auditReceipt(w,checkAudit(w,first(w)),[finding])
  w.decisions=[{answer:'保留原安排',versions:['event'],changes:[finding]}]
  w.edit={numbers:[24]}
  w.pending=null
  amend(w)
  assert.deepEqual(auditScope(w).numbers,[21,23,24,25,26,27,28,30])
})

test('an attribution check carries the two original passages; if not linked only that card needs another read',()=>{
  const w=draft(),board=w.pending.board
  board.beats[0].chapters[4].note='掌柜命人把契约送往北城。'
  board.beats[1].chapters[1].note='信使看到门上的印记。信使据此断定访客是掌柜派来的。'
  const {json}=request(w)
  const [hint]=json.draft.crossChecks
  assert.deepEqual([hint.kind,hint.earlier,hint.chapter],['attribution',25,27])
  assert.ok(board.beats[0].chapters[4].note.includes(hint.prior))
  assert.ok(board.beats[1].chapters[1].note.includes(hint.passage))
  assert.equal(draftComparison(w,board),undefined)
  const initial=first(w)
  initial.evidenceReview[1].passage='信使送信'
  assert.throws(()=>checkAudit(w,initial),/links/)
  assert.deepEqual(completeAudit(w,initial).retry,{numbers:[27],questions:[]})
  const repair=request(w)
  assert.deepEqual(repair.json.draft.chapters.map(c=>c.number),[27])
  assert.equal(repair.json.draft.context.length,9)
  assert.deepEqual(repair.json.draft.crossChecks,[hint])
  const next={...coverage(w)[6],links:[25],check:'第25章是叙述交代，印记不能证明派遣人。'}
  const issue={earlier:25,chapter:27,prior:hint.prior,passage:hint.passage,reason:next.check}
  const result=completeAudit(w,{candidateId:w.pending.id,coverage:[next],conflicts:[issue]})
  assert.deepEqual(result.complete.conflicts,[issue])
  assert.equal(result.audited.coverage.length,10)
  assert.deepEqual(result.audited.coverage[6],next)
})

test('sourced awareness is allowed without adding a handoff or an author vote',()=>{
  const w=draft()
  w.pending.board.beats[0].chapters[4].note='信使在门口亲耳听到掌柜命令伙计送契约。'
  w.pending.board.beats[1].chapters[1].note='信使据此断定伙计是掌柜派来的。'
  assert.equal(request(w).json.draft.crossChecks,undefined)
  assert.equal(checkAudit(w,first(w)).coverage.length,10)
})

test('repair reuse remains tied to the projection version, not to stable synopsis wording alone',()=>{
  const work=amend()
  assert.equal(auditScope(work).mode,'delta')
  for(const source of [undefined,'author','cards-v0']){
    const w=amend()
    w.pending.board.beats[0].synopsisOrigin=source
    assert.equal(auditScope(w).mode,'full')
  }
})

test('restoring an early chapter preserves source ordering while a citation and conflict are still open',()=>{
  const w=draft(),input=first(w)
  const issue={earlier:4,paragraph:1,prior:'城门关闭',chapter:24,passage:'门卫放行',reason:'开门的经过需要说明。'}
  input.conflicts=[issue]
  input.coverage[0].passage='另一个版本'
  assert.deepEqual(completeAudit(w,input).retry,{numbers:[21],questions:[2]})
  const next=restoreWork(JSON.parse(JSON.stringify({work:savedWork(w)})),3,1,'retry')
  const result=completeAudit(next,{candidateId:w.pending.id,coverage:[coverage(w)[0]],evidenceReview:[input.evidenceReview[1]]})
  assert.deepEqual(result.retry,{numbers:[],questions:[2]})
  assert.deepEqual(result.deferred.audited.coverage,coverage(w))
  assert.deepEqual(result.deferred.conflicts,[issue])
  assert.equal(requestedAudit(next).sourceOnly,true)
  const resolved=completeAudit(next,{candidateId:w.pending.id,evidenceReview:[{index:2,verdict:'supported',passage:'信使送信',reason:'原句在场。'}]})
  assert.equal(resolved.audited.coverage.length,10)
  assert.deepEqual(resolved.complete.conflicts,[issue])
})


test('a chapter link and an empty verdict cannot stand in for evidence of what a character learned',()=>{
  const w=draft()
  const [a,b]=w.pending.board.beats
  a.chapters[4].note='掌柜命人把契约送往北城。'
  b.chapters[1].note='信使看到门上的印记。信使据此断定访客是掌柜派来的。'
  b.chapters[0].note='客栈门前起雾。'
  const init=first(w)
  init.coverage[6].links=[25,26]
  init.coverage[6].check='通过'
  init.evidenceReview[1].passage='信使送信'
  const {json,schema}=request(w)
  assert.ok(schema.verification.properties.coverage.items.properties.proofs)
  assert.equal(json.draft.crossChecks[0].index,1)
  assert.deepEqual(completeAudit(w,init).retry,{numbers:[27],questions:[]})
  const supplied={index:1,verdict:'explained',chapter:25,passage:'掌柜命人把契约送往北城',reason:'读者知道确有这道命令。'}
  const post=proofs=>completeAudit(w,{candidateId:w.pending.id,coverage:[{...init.coverage[6],check:'在此处复核了递送契约的情节。',proofs}]})
  for(const invalid of [supplied,{...supplied,chapter:26,passage:'客栈门前起雾',reason:'此项确认已经成立。'},{...supplied,chapter:27,passage:'据此断定访客是掌柜派来的'}, {...supplied,passage:'无法定位的句子'}])
    assert.deepEqual(post([invalid]).retry.numbers,[27])
  const issue={earlier:25,prior:'掌柜命人把契约送往北城',chapter:27,passage:'据此断定访客是掌柜派来的',reason:'门上印记不能证明是谁派来的。'}
  const r=completeAudit(w,{candidateId:w.pending.id,coverage:[{...init.coverage[6],check:issue.reason}],conflicts:[issue]})
  assert.deepEqual(r.complete.conflicts,[issue])
})
function personReview(){
  const w=draft()
  const evidence=[{kind:'missing',chapter:3,paragraph:7,document_id:7,version_id:4,quote:'初雪前顾南失踪，至今没有消息。'}]
  w.candidate.basis.characterHistory=[{name:'顾南',status:'missing',evidence}]
  w.pending.board.beats[0].chapters[4].note='陈望不确定顾南还在不在城里。'
  w.pending.board.beats[1].chapters[3].note='孩子们记得顾南过去给他们上过课。'
  return w
}
test('a mention must quote the exact subject and context for this chapter; retain settled points on a retry',()=>{
  const w=personReview(),x=first(w)
  x.evidenceReview[1].passage='信使送信'
  const {json}=request(w)
  assert.deepEqual(json.draft.crossChecks.map(q=>[q.chapter,q.index,q.kind]),[[25,1,'appearance'],[29,1,'appearance']])
  const p={index:1,chapter:25,verdict:'mention',passage:'陈望不确定顾南还在不在城里',reason:'只是陈望无法确认去向，没有本人在场。'}
  x.coverage[4].proofs=[p]
  x.coverage[8].proofs=[p]
  const check=completeAudit(w,x)
  assert.deepEqual(check.retry,{numbers:[29],questions:[]})
  assert.deepEqual(request(w).json.draft.crossChecks,[json.draft.crossChecks[1]])
  const again=p=>completeAudit(w,{candidateId:w.pending.id,coverage:[{...x.coverage[8],proofs:[p]}]})
  const fixed={...p,chapter:29,passage:'记得顾南过去给他们上过课',reason:'孩子回忆的是旧事，没有本人近况。'}
  for(const invalid of [{passage:'顾南'},{index:2},{passage:'孩子们记得'},{verdict:'accepted'},{reason:'通过'},{foo:true}])
    assert.deepEqual(again({...fixed,...invalid}).retry.numbers,[29])
  const result=again(fixed)
  assert.equal(result.audited.coverage.length,10)
  assert.deepEqual(result.audited.coverage[4].proofs,[p])
  assert.deepEqual(result.audited.coverage[8].proofs,[fixed])
})
test('an unbridged participation can be returned with both the old and the current quote',()=>{
  const w=personReview()
  w.pending.board.beats[0].chapters[4].note='顾南端来一碗热茶。'
  w.pending.board.beats[1].chapters[3].note='孩子们笑了。'
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  x.conflicts=[{earlier:3,paragraph:7,prior:'初雪前顾南失踪',chapter:25,passage:'顾南端来一碗热茶',reason:'尚未交代失踪后如何回来。'}]
  const checked=completeAudit(w,x)
  assert.equal(checked.complete.conflicts.length,1)
  assert.equal(checked.audited.coverage.length,10)
})

test('partial acceptance advances the retry cursor, repeating a rejected quote does not',()=>{
  const w=draft(),original=first(w)
  original.evidenceReview[1].passage='信使送信'
  const allow=()=>allowPlanningCall(w,{tools:[{name:'lg_chat_update',parameters:{properties:request(w).schema}}]})
  for(let i=0;i<4;i++){
    assert.equal(allow(),true)
    const coverage=original.coverage.slice(i).map((r,j)=>j?{...r,passage:'文字不在本章'}:r)
    const answers=i?[]:original.evidenceReview
    assert.equal(completeAudit(w,{candidateId:w.pending.id,coverage,evidenceReview:answers}).retry.numbers.length,9-i)
  }
  assert.equal(allow(),true)
  for(let i=0;i<3;i++){
    w.step++
    const coverage=original.coverage.slice(4).map(r=>({...r,passage:'不存在'+i}))
    completeAudit(w,{candidateId:w.pending.id,coverage})
    assert.equal(allow(),i<2)
  }
})

test('a removed bridge reopens an indirect dependency even without a previous link or a changed endpoint',()=>{
  const w=draft()
  const rows=w.pending.board.beats.flatMap(b=>b.chapters)
  rows[1].note='郡守命令差役封山。'
  rows[3].note='青竹亲耳听见郡守下令封山。'
  rows[5].note='青竹据此断定幕后主使是郡守。'
  w.pending.board=projectPlots(w.pending.board)
  for(const row of w.staged.rows)row.note=rows.find(r=>r.number===row.number).note
  const next=amend(start(w))
  const check=auditScope(next)
  assert.equal(check.mode,'delta')
  assert.deepEqual(check.numbers,[22,23,24,25,26,30])
  assert.equal(request(next).json.draft.crossChecks[0].chapter,26)
})

test('an attribution proof must reach the actual viewpoint character, not an uninvolved witness',()=>{
  const w=draft()
  const [a,b]=w.pending.board.beats
  a.chapters[4].note='掌柜命人把契约送往北城。'
  b.chapters[0].note='厨师看到掌柜的亲笔委托书。信使没有看到掌柜的亲笔委托书。'
  b.chapters[1].note='信使读到掌柜签字的委托书。信使据此断定访客是掌柜派来的。'
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  const target=x.coverage[6]
  target.links=[25,26]
  target.proofs=[{index:1,chapter:26,verdict:'explained',passage:'厨师看到掌柜的亲笔委托书',reason:'亲笔委托书上有掌柜的名字。'}]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[27])
  const again=(chapter,passage)=>completeAudit(w,{candidateId:w.pending.id,coverage:[{...target,proofs:[{...target.proofs[0],chapter,passage}]}]})
  assert.deepEqual(again(26,'信使没有看到掌柜的亲笔委托书').retry?.numbers,[27])
  assert.deepEqual(again(26,'看到掌柜的亲笔委托书').retry?.numbers,[27])
  assert.equal(again(27,'信使读到掌柜签字的委托书').audited.coverage.length,10)
})

// A named order tells the reader who gave it. The person drawing the
// conclusion needs an independently traceable way of learning that fact.
function attributionCase(event,chapter,passage=event,after=false){
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[4].note='掌柜命人把契约送往北城。'
  const deduction='信使据此断定访客是掌柜派来的。'
  b.chapters[0].note=chapter===26?event+'。':'客栈门前起雾。'
  b.chapters[1].note=chapter===26?deduction:after?deduction+event+'。':event+'。'+deduction
  const item=first(w)
  item.evidenceReview[1].passage='信使送信'
  const target=item.coverage[6]
  target.links=[25,26]
  target.proofs=[{index:1,chapter,verdict:'explained',passage,reason:'在信使作出判断前核对主使和获知途径。'}]
  return {w,item,point:request(w).json.draft.crossChecks?.[0]}
}

for(const chapter of [26,27]){
  for(const [event,quote] of [
    ['厨师看到掌柜的亲笔委托书'],
    ['信使没有看到掌柜的亲笔委托书'],
    ['信使没看到掌柜的亲笔委托书'],
    ['信使转述厨师看到掌柜的亲笔委托书'],
    ['信使告诉厨师访客是掌柜派来的'],
    ['信使知道厨师读到掌柜签字的委托书'],
    ['厨师谎称信使读到掌柜签字的委托书','信使读到掌柜签字的委托书'],
    ['没人告诉信使访客是掌柜派来的','告诉信使访客是掌柜派来的'],
    ['信使看到掌柜的亲笔菜谱'],
    ['厨师说，信使读到掌柜签字的委托书','信使读到掌柜签字的委托书'],
    ['访客向厨师供认主使是掌柜'],
    ['厨师对账房说，信使亲耳听到掌柜下令送契约','信使亲耳听到掌柜下令送契约'],
  ])test('需补核，不能用第'+chapter+'章证明获知 · '+event,()=>{
    const {w,item,point}=attributionCase(event,chapter,quote)
    assert.deepEqual([point?.kind,point?.actor,point?.earlier],['attribution','信使',25])
    assert.equal(draftComparison(w,w.pending.board),undefined)
    assert.deepEqual(completeAudit(w,item).retry?.numbers,[27])
  })
  for(const event of [
    '信使读到掌柜签字的委托书',
    '信使看到掌柜的亲笔委托书',
    '账房明确告诉信使，访客是掌柜派来的',
    '信使被告知访客是掌柜派来的',
    '访客向信使供认主使是掌柜',
  ])test('第'+chapter+'章有直接获知依据 · '+event,()=>{
    const {w,item,point}=attributionCase(event,chapter)
    if(!point)delete item.coverage[6].proofs
    assert.equal(completeAudit(w,item).audited?.coverage.length,10)
  })
}

test('a document read after the deduction cannot justify earlier knowledge',()=>{
  const {w,item}=attributionCase('信使读到掌柜签字的委托书',27,undefined,true)
  assert.deepEqual(completeAudit(w,item).retry?.numbers,[27])
})

for(const [note,expected] of [
  ['译官未读到城主的亲笔委任书，译官因此断定客人是城主派来的。',null],
  ['译官转述水手读到城主的亲笔委任书，译官因此断定客人是城主派来的。',null],
  ['译官亲耳听见城主命令客人来访，译官因此断定客人是城主派来的。','witness'],
  ['海员亲耳听见城主命令客人来访。译官因此断定客人是城主派来的。',null],
  ['译官读到水手亲笔写给城主的委任书。译官因此断定客人是城主派来的。','retry'],
  ['译官读到由城主亲笔签署的委任书。仅凭此书，译官便断定客人是城主派来的。','proof'],
  ['城主亲口告诉译官，派来客人的正是自己。译官因此断定客人是城主派来的。','proof'],
  ['译官读到城主落款的委任书。随从却说此前的“译官读到城主落款的委任书”是谎话。译官因此断定客人是城主派来的。','retry'],
])test('信息来源与实际收件人 · '+note,()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[4].note='城主命令客人来访。'
  b.chapters[1].note=note
  const point=request(w).json.draft.crossChecks?.[0]
  if(expected==='witness')return assert.equal(point,undefined,note)
  assert.deepEqual([point?.actor,point?.principal,point?.earlier],['译官','城主',25],note)
  if(!expected)return
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  const passage=note.split('。')[0]
  x.coverage[6].links=[25]
  x.coverage[6].proofs=[{index:1,chapter:27,verdict:'explained',passage,reason:'直接核对现场的信息传递关系。'}]
  const result=completeAudit(w,x)
  if(expected==='retry')assert.deepEqual(result.retry?.numbers,[27],note)
  else assert.equal(result.audited?.coverage.length,10,note)
})
test('witnessing an unrelated order before the named event leaves a question',()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[2].note='参谋亲耳听到军官下令撤走岗哨。'
  a.chapters[4].note='军官指使手下送一封信给对方。'
  b.chapters[1].note='参谋据此断定访客是军官派来的。'
  assert.equal(request(w).json.draft.crossChecks?.[0].earlier,25)
})

// Receiving an order and witnessing its execution need not share a chapter.
// Ask for another read only when the channel is unresolved or belongs to a
// different order. None of these checks should itself request an author vote.
for(const [name,expected,proof,options={}] of [
  ['first person','allow','我收到秦立签字的调令',{actor:'我'}],
  ['single glyph name','allow','垣读到秦立签字的调令',{actor:'垣'}],
  ['name beginning with a negative particle','allow','未央读到秦立签字的调令',{actor:'未央'}],
  ['reader carried by the clause','allow','林绣读到秦立的亲笔调令',{actor:'',local:'，'}],
  ['unbroken pronoun','allow','林绣读到秦立的亲笔调令',{actor:'她',local:'。'}],
  ['two possible readers','retry','林绣读到秦立的亲笔调令',{actor:'她',next:'林绣和她妹妹一同进屋。'}],
  ['omitting an actor cannot turn denial into a name','retry','林绣没看到秦立的亲笔调令',{actor:'',local:'，'}],
  ['a reported observer cannot be merged into the subject','retry','林绣转述书童看到秦立的亲笔调令',{actor:'她',local:'。'}],
  ['a reporting frame still dominates a short quote','retry','林绣读到秦立的亲笔调令',{intro:'书童宣称，'}],
  ['prior clause with independent negation','allow','林绣读到秦立的亲笔调令',{intro:'门还没开，'}],
  ['subsequent clause with independent negation','allow','林绣读到秦立的亲笔调令',{after:'，没有当场声张'}],
  ['explicit direct speech','allow','侍卫对林绣说：“校尉是秦立派来的。”'],
  ['a quotation addressed to someone else','retry','侍卫对书童说：“校尉是秦立派来的。”'],
  ['advance notice of the same task','allow','林绣读到秦立签字的调令，明日派校尉把守东门',{early:true}],
  ['advance notice of another task','retry','林绣读到秦立签字的调令，明日派营兵修补粮仓',{early:true}],
  ['same day but different order','retry','林绣亲耳听到秦立命令仆人准备午饭'],
  ['target replaced after a witnessed command','retry','林绣亲耳听到秦立命令校尉把守东门',{next:'原来的校尉已被撤换。'}],
  ['the dispatched person withdrew a petition','allow','林绣读到秦立的亲笔调令',{next:'校尉撤回了他的申请。'}],
  ['the seal was later invalidated','retry','林绣读到秦立的亲笔调令',{next:'林绣查出这份调令上秦立的署名是伪造的。'}],
  ['a different document was invalidated','allow','林绣读到秦立的亲笔调令',{next:'林绣查出另一份调令上秦立的署名是伪造的。'}]
])test('knowledge transfer · '+name,()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  const {actor='林绣',local,early,intro='',after='',next='东门外飘起雪。'}=options
  const event=intro+proof+after+(/”$/u.test(proof)?'':'。')
  const chapter=early?23:local?27:25
  a.chapters[3].note='秦立派遣校尉把守东门。'
  if(!local)a.chapters[chapter-21].note=event
  b.chapters[0].note=next
  b.chapters[1].note=(local?proof+local:'')+actor+'据此断定校尉是秦立派来的。'
  const point=request(w).json.draft.crossChecks?.[0]
  if(expected==='retry')assert.equal(point?.kind,'attribution')
  assert.equal(draftComparison(w,w.pending.board),undefined)
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  const row=x.coverage[6]
  row.links=[23,24,25,26]
  if(point)row.proofs=[{index:1,chapter,verdict:'explained',passage:proof,reason:'核实校尉的派遣任务和收件人。'}]
  const result=completeAudit(w,x)
  if(expected==='allow')assert.equal(result.audited?.coverage.length,10)
  else assert.deepEqual(result.retry?.numbers,[27])
})

test('hypotheses, withheld judgments and quoted conclusions do not create extra prompts',()=>{
  for(const phrase of [
    '若有人作证，林绣才会据此断定校尉是秦立派来的。',
    '林绣暂不据此断定校尉是秦立派来的。',
    '仅在假设中，林绣据此断定校尉是秦立派来的。',
    '不知谁在乱说：“林绣据此断定校尉是秦立派来的。”'
  ]){
    const w=draft()
    w.pending.board.beats[1].chapters[1].note=phrase
    assert.equal(request(w).json.draft.crossChecks,undefined)
  }
})

test('a mention must cover the actual chapter, including a later appearance outside the quote',()=>{
  const run=note=>{
    const w=personReview()
    w.pending.board.beats[0].chapters[4].note=note
    w.pending.board.beats[1].chapters[3].note='孩子们笑了。'
    const input=first(w)
    input.evidenceReview[1].passage='信使送信'
    input.coverage[4].proofs=[{index:1,chapter:25,verdict:'mention',passage:'孩子们说起顾南的旧事',reason:'这里只是回忆当年的同学。'}]
    return completeAudit(w,input)
  }
  assert.equal(run('孩子们说起顾南的旧事。门外有人敲门。').audited.coverage.length,10)
  assert.deepEqual(run('孩子们说起顾南的旧事。门忽然开了，顾南走进屋来。').retry?.numbers,[25])
})

test('a linked return needs a source in its own context, not a relative, denied rescue or repeated action',()=>{
  const run=(note,passage,chapter=24)=>{
    const w=personReview()
    const [a,b]=w.pending.board.beats
    a.chapters[3].note=note
    a.chapters[4].note='顾南放下了行李。'
    b.chapters[3].note='孩子们笑了。'
    const input=first(w)
    input.evidenceReview[1].passage='信使送信'
    const proof={index:1,chapter,verdict:'explained',passage,reason:'此前已经交代他怎样回到家中。'}
    if(note.includes('顾南'))input.coverage[3].proofs=[chapter===24?proof:{...proof,chapter:24,passage:note}]
    input.coverage[4].links=[24]
    input.coverage[4].proofs=[proof]
    return completeAudit(w,input)
  }
  assert.equal(run('风停了。顾南被渔民救起，安然归来。','顾南被渔民救起').audited.coverage.length,10)
  for(const note of ['村民不敢确认顾南获救。','老人转述顾南获救。','顾南获救的说法被证伪。','如果顾南获救，也该有消息了。','墙上写着“顾南获救”。'])
    assert.deepEqual(run(note,'顾南获救').retry?.numbers,[24,25],note)
  assert.equal(run('搜救队找到失踪多日的顾南。','搜救队找到失踪多日的顾南').audited.coverage.length,10)
  for(const note of ['顾南的弟弟已经康复','医师救活了顾南的女儿','顾南亲手救回了船工','顾南当场宣布船工已经康复'])
    assert.deepEqual(run(note+'。',note).retry?.numbers,[24,25],note)
  assert.deepEqual(run('顾南获救。另有人说起顾南的旧事。','另有人说起顾南的旧事').retry?.numbers,[24,25])
  assert.deepEqual(run('顾南获救。','顾南放下了行李',25).retry?.numbers,[25])
})

test('tracked prose and history pointers are kept separately from draft dependencies',()=>{
  const w=draft(),proof=first(w)
  w.candidate.basis.characterHistory=[{name:'信使',status:'injury',evidence:[
    {chapter:2,paragraph:1,document_id:9,version_id:11,kind:'witness',quote:'曾有人见过信使。'}]}]
  proof.evidenceReview[1]={index:2,verdict:'supported',passage:'信使送信',reason:'已明说送信人。'}
  proof.coverage[0].links=[4,24,2,4]
  proof.coverage[3].links=[4]
  const result=completeAudit(w,proof)
  assert.equal(result.audited.coverage.length,10)
  const [start,,,source]=result.audited.coverage
  assert.deepEqual(start.links,[24])
  assert.deepEqual(start.sourceLinks,[4,2])
  assert.equal(source.links,undefined)
  assert.deepEqual(source.sourceLinks,[4])
  assert.deepEqual(proof.coverage[0].links,[4,24,2,4])
  // A source chapter is not evidence of an answer and never replaces a declared card link.
  assert.equal(result.audited.evidence.length,2)
  const prior=auditReceipt(w,result.audited,[decision])
  w.audit=prior
  w.decisions=[{answer:'保留原安排',versions:['event'],changes:[decision]}]
  w.edit={numbers:[24]};w.pending=null
  const changed=auditScope(amend(w))
  assert.deepEqual(changed.numbers,[21,23,24,25,30])
})
test('neither an unprovided chapter nor an unversioned history record is a valid pointer',()=>{
  for(const bad of [3,0,9,31,21,'4',4.1]){
    const w=draft(),proof=first(w)
    w.candidate.basis.characterHistory=[{name:'未核',evidence:[{chapter:9,quote:'没有版本'}]}]
    proof.coverage[0].links=[bad]
    assert.throws(()=>checkAudit(w,proof),/coverage/)
  }
})
test('bad links invalidate only their own rows, while real conflicts and accepted review items survive repair',()=>{
  const w=draft(),proof=first(w)
  const issue={earlier:4,paragraph:1,prior:'城门关闭',chapter:24,passage:'门卫放行',reason:'缺少开门经过。'}
  proof.conflicts=[issue]
  proof.coverage[2].links=[4,21]
  proof.coverage[7].links=[77]
  const partial=completeAudit(w,proof)
  assert.deepEqual(partial.retry,{numbers:[28],questions:[2]})
  assert.deepEqual(w.pending.proof.conflicts,[issue])
  assert.deepEqual(w.pending.proof.coverage[2].sourceLinks,[4])
  const saved=restoreWork(JSON.parse(JSON.stringify({work:savedWork(w)})),7,1,'again')
  const corrected=completeAudit(saved,{candidateId:saved.pending.id,coverage:[coverage(w)[7]],
    evidenceReview:[{index:2,verdict:'supported',passage:'信使送信',reason:'已明说送信人。'}]})
  assert.deepEqual(corrected.complete.conflicts,[issue])
  assert.equal(corrected.audited.coverage.length,10)
  assert.deepEqual(corrected.audited.coverage[2].sourceLinks,[4])
  assert.deepEqual(corrected.audited.coverage[2].links,[21])
})
test('source metadata cannot be smuggled into the manuscript or forged as supporting evidence',()=>{
 const w=draft(),proof=first(w)
 proof.coverage[1].sourceLinks=[55]
 assert.throws(()=>checkAudit(w,proof),/coverage/)
 proof.coverage[1].sourceLinks=[21]
 assert.throws(()=>checkAudit(w,proof),/coverage/)
 proof.coverage[1].sourceLinks=[4]
 proof.coverage[1].links=[4]
 assert.deepEqual(completeAudit(w,proof).retry,{numbers:[],questions:[2]})
 assert.equal(w.pending.proof.answers.length,1)
})

const deepOrder='传令官带回东桥的风闻，苏遥翻完来函，向衙役问过城门的情形，命人查清库银失踪的缘由。'
const joinedClaim='账房交出货单，余蓝与侍从听来的话一对，确认他是苏遥派来的说客。'
const directClaim='余蓝认定木匠是苏遥派来的。'
function attributionAtDistance({order=deepOrder,claim=joinedClaim,receipt='',late='',from=21}={}){
  const w=draft(),rows=w.pending.board.beats.flatMap(b=>b.chapters)
  if(order)rows[from-21].note=order
  if(receipt)rows[1].note=receipt
  rows[3].note='余蓝听见木匠提到东桥，得知对方从码头来。'
  rows[7].note=claim+late
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  const target=x.coverage[7]
  target.links=[21,22,24]
  target.check='核对目前角色掌握的委派依据。'
  const expose=(chapter,passage)=>{
    target.proofs=[{index:1,chapter,verdict:'explained',passage,reason:'对照真实收件人、委托者和发生时间。'}]
    return completeAudit(w,x)
  }
  return {w,x,rows,target,expose,point:request(w).json.draft.crossChecks?.find(p=>p.chapter===28)}
}
function confirmedAttribution({answer='按此调整继续',anonymous=false,edit,link=false,reason='余蓝如何确知木匠的派遣人？'}={}){
  const {w,x,point}=attributionAtDistance({claim:directClaim+'木匠在井边等人。'})
  const report={earlier:21,chapter:28,prior:point.prior,passage:anonymous?'木匠是苏遥派来的':point.passage,reason}
  w.pending.board=projectPlots(w.pending.board)
  x.conflicts=[report]
  if(edit){
    const i=edit-21
    if(link==='reverse')x.coverage[i].links=[28]
    else if(link)x.coverage[7].links.push(edit)
    x.conflicts.push({earlier:edit-1,chapter:edit,prior:x.coverage[i-1].passage,
      passage:x.coverage[i].passage,reason:'这两项之间有哪些没有说明的过渡？'})
  }
  w.staged.conflicts=x.conflicts
  const result=completeAudit(w,x)
  const findings=draftComparison(w,w.pending.board,true).findings
  w.audit=auditReceipt(w,result.audited,findings)
  w.decisions=findings.map(({version,...f})=>({answer:f.chapter===edit?'保留原安排':answer,versions:[version],changes:[f]}))
  if(edit){
    const changed=w.pending.board.beats.flatMap(b=>b.chapters).find(c=>c.number===edit)
    x.coverage[edit-21].passage=changed.note='大雨过后，篱笆倒了。'
    w.pending.board=projectPlots(w.pending.board)
  }
  w.pending.id='approved'
  w.candidate.revision=w.pending.revision=2
  function resubmit(){
    const {numbers,questions}=auditScope(w)
    return {candidateId:w.pending.id,coverage:x.coverage.filter(c=>numbers.includes(c.chapter)),
      evidenceReview:x.evidenceReview.filter(e=>questions.includes(e.index))}
  }
  return {w,report,resubmit}
}

test('an explicit decision excuses one unchanged attribution but not the row or its dependency',()=>{
  const {w,resubmit}=confirmedAttribution()
  const before=auditScope(w)
  const {json}=request(w)
  assert.equal(before.mode,'delta')
  assert.ok(before.numbers.includes(28))
  assert.deepEqual(json.draft.confirmed,[{chapter:28,earlier:21,index:1}])
  assert.equal(json.draft.crossChecks,undefined)
  const accepted=completeAudit(w,resubmit())
  assert.equal(accepted.audited?.coverage.length,10)
  assert.deepEqual(accepted.complete?.conflicts,[])
  const again=resubmit()
  again.coverage.find(r=>r.chapter===28).links=[22,24]
  assert.deepEqual(completeAudit(w,again).retry?.numbers,[28])
})

test('approval is not transferable to a rejected, anonymous, stale or unbound check',()=>{
  for(const options of [{answer:'保留原安排'},{anonymous:true},{stale:true},{unbound:true}]){
    const {w,resubmit}=confirmedAttribution(options)
    if(options.stale)w.audit.seal='other'
    if(options.unbound)w.decisions[0].versions=['unrelated']
    const {json}=request(w)
    assert.equal(json.draft.confirmed,undefined)
    assert.equal(json.draft.crossChecks?.[0]?.actor,'余蓝')
    assert.deepEqual(completeAudit(w,resubmit()).retry?.numbers,[28])
  }
})

test('a different issue and a wider quotation that adds another event still reach the author',()=>{
  for(const [passage,reason] of [
    ['木匠在井边等人','前文写明查库，为何转而在井边等人？'],
    [directClaim+'木匠在井边等人。','谁准许他去井边等人？']
  ]){
    const {w,report,resubmit}=confirmedAttribution()
    const conflict={...report,passage,reason}
    const r=completeAudit(w,{...resubmit(),conflicts:[conflict]})
    assert.deepEqual(r.complete?.conflicts,[conflict])
    w.staged.conflicts.push(conflict)
    const comparison=draftComparison(w,w.pending.board,true)
    assert.deepEqual(comparison.findings.map(f=>f.proposal),[passage])
  }
})

test('only unrelated corrections leave a named approval valid',()=>{
  for(const [options,valid] of [
    [{edit:30},true],[{edit:23},false],[{edit:30,link:true},false],[{edit:30,link:'reverse'},false],
    [{edit:30,reason:'第30章也提及木匠的来路，此时余蓝有何确据？'},false]
  ]){
    const {w,resubmit}=confirmedAttribution(options)
    const scope=auditScope(w)
    assert.equal(scope.mode,'delta')
    assert.deepEqual(scope.changed,[options.edit])
    assert.ok(scope.numbers.includes(28)&&scope.numbers.includes(options.edit))
    const r=completeAudit(w,resubmit())
    if(valid)assert.equal(r.audited?.coverage.length,10)
    else assert.deepEqual(r.retry?.numbers,[28])
  }
})

test('a prior decision does not excuse a fabricated proof or a cursory check',()=>{
  for(const patch of [{check:'通过'},
    {proofs:[{index:1,chapter:28,passage:'查无此句。',verdict:'explained',reason:'引用的是不存在的结论。'}]}]){
    const {w,resubmit}=confirmedAttribution()
    const x=resubmit()
    Object.assign(x.coverage.find(c=>c.chapter===28),patch)
    assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
  }
})

test('a distant multi-clause dispatch belongs to the narrator until the viewpoint learns it',()=>{
  const {w,x,point}=attributionAtDistance()
  assert.deepEqual([point?.actor,point?.principal,point?.earlier],['余蓝','苏遥',21])
  assert.ok(deepOrder.includes(point.prior)&&point.prior.startsWith('苏遥')&&point.prior.endsWith('命人查清库银失踪的缘由'))
  assert.ok(joinedClaim.includes(point.passage)&&point.passage.includes('确认他是苏遥派来的'))
  assert.equal(draftComparison(w,w.pending.board),undefined)
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
  const conflict={earlier:21,prior:point.prior,chapter:28,passage:point.passage,reason:'读者看见发令，余蓝获知派遣人还需要确切渠道。'}
  const r=completeAudit(w,{candidateId:w.pending.id,coverage:[x.coverage[7]],conflicts:[conflict]})
  assert.deepEqual(r.complete?.conflicts,[conflict])
})
for(const claim of [directClaim,'余蓝断定幕后主使是苏遥。','余蓝把名单与证词逐一比对，认定木匠是苏遥派来的。','余蓝据此断定木匠是苏遥派来的。']){
  test('a named principal can be identified without a causal connective · '+claim,()=>{
    const {point}=attributionAtDistance({claim})
    assert.deepEqual([point?.actor,point?.principal,point?.earlier],['余蓝','苏遥',21])
  })
}
for(const [name,receipt,quote,ok] of [
  ['another observer','掌柜亲耳听见苏遥命人查清库银失踪的缘由。',null,false],
  ['an unrelated order','余蓝亲耳听见苏遥命人备好车马。',null,false],
  ['a denied receipt','余蓝未曾听见苏遥命人查清库银失踪的缘由。',null,false],
  ['a third party speaks about the observer','掌柜转述余蓝亲耳听见苏遥命人查清库银失踪的缘由。','余蓝亲耳听见苏遥命人查清库银失踪的缘由',false],
  ['an explicit message to someone else','掌柜告诉伙计，苏遥命人查清库银失踪的缘由。',null,false],
  ['a direct message to the right person','掌柜告诉余蓝，苏遥命人查清库银失踪的缘由。',null,true],
  ['the observer already read a signed order','余蓝读到苏遥签字的手令。',null,true],
  ['prior firsthand knowledge of that very job','余蓝亲耳听见苏遥命人查清库银失踪的缘由。',null,true]
])test('the source of a direct attribution · '+name,()=>{
  const {point,expose}=attributionAtDistance({receipt})
  if(ok&&!point)return
  assert.equal(point?.actor,'余蓝')
  const r=expose(22,quote??receipt)
  if(ok)assert.equal(r.audited?.coverage.length,10)
  else assert.deepEqual(r.retry?.numbers,[28])
})
for(const claim of [directClaim,'余蓝据此断定木匠是苏遥派来的。'])test('without a prior order, a repeated conclusion never substitutes for evidence · '+claim,()=>{
  const {w,x,point,rows,target}=attributionAtDistance({order:'',claim})
  assert.equal(point?.kind,'attribution')
  assert.equal(point.earlier,undefined)
  target.passage=point.passage
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
  const conflict={earlier:24,prior:rows[3].note,chapter:28,passage:point.passage,reason:'只知道出发地，何从得知主使？'}
  const r=completeAudit(w,{candidateId:w.pending.id,coverage:[target],conflicts:[conflict]})
  assert.deepEqual(r.complete?.conflicts,[conflict])
})
for(const [title,receipt,ok] of [
  ['the actual dispatch without an older scene','余蓝亲耳听到苏遥命令木匠查清库银失踪的缘由。',true],
  ['an unrelated dispatch without an older scene','余蓝亲耳听到苏遥命令仆人去买菜。',false],
  ['a denial of the same commission','余蓝没有听见苏遥命令木匠查清库银失踪的缘由。',false]
])test(title,()=>{
  const {point,expose}=attributionAtDistance({order:'',claim:directClaim,receipt})
  if(!point&&ok)return
  assert.equal(point?.kind,'attribution')
  const r=expose(22,receipt)
  if(ok)assert.equal(r.audited?.coverage.length,10)
  else assert.deepEqual(r.retry?.numbers,[28])
})
test('later knowledge in the same chapter cannot validate a direct attribution',()=>{
  const late='余蓝听到苏遥命令木匠查清库银失踪的缘由。'
  const {point,expose}=attributionAtDistance({order:'',claim:directClaim,late})
  assert.equal(point?.kind,'attribution')
  assert.deepEqual(expose(28,late).retry?.numbers,[28])
})
test('an intervening subject does not turn someone else’s order into the principal’s',()=>{
  const {point}=attributionAtDistance({order:'侍卫推开门，苏遥翻完来函，杜掌事命人查清库银失踪的缘由。'})
  assert.equal(point?.kind,'attribution')
  assert.equal(point.earlier,undefined)
})
test('a possible source, a denial, a place of origin and a quote are not personal certainty',()=>{
  for(const claim of [
    '余蓝怀疑木匠是苏遥派来的。','余蓝没有确认木匠是苏遥派来的。',
    '余蓝尚不能认定木匠是苏遥派来的。','余蓝确认这是东城派来查账的人。',
    '账房说：“余蓝认定木匠是苏遥派来的。”','余蓝仍在问，木匠是苏遥派来的吗？',
    '若有明文，余蓝才会断定木匠是苏遥派来的。','余蓝暂不确认木匠是苏遥派来的。'
  ])assert.equal(attributionAtDistance({claim}).point,undefined,claim)
})

for(const [reason,claim] of [
  ['negative intention','余蓝未能认定木匠是苏遥派来的。'],
  ['negative revision','余蓝撤销了原先认定木匠是苏遥派来的结论。'],
  ['hearsay through comparison','谣传余蓝把旧帖与回单一对，确认木匠是苏遥派来的。'],
  ['someone else reports an inference','侍从转述余蓝与账房核对，认定木匠是苏遥派来的。'],
  ['an unaccepted hypothesis','余蓝想象自己认定木匠是苏遥派来的情形。'],
  ['a contrast in direct speech','余蓝说：“我认定木匠是苏遥派来的。”'],
  ['an instruction for a future draft','写作提醒：余蓝确认木匠是苏遥派来的。']
])test('preserve uncertainty in a direct attribution · '+reason,()=>{
  assert.equal(attributionAtDistance({claim}).point,undefined)
})
test('retaining the same named order beyond a plot boundary does not erase prior knowledge',()=>{
  const receipt='余蓝亲耳听见苏遥命人查清库银失踪的缘由。'
  const {w,point}=attributionAtDistance({receipt})
  assert.equal(point,undefined)
  assert.equal(checkAudit(w,first(w)).coverage.length,10)
})
test('an earlier source after the scene in chapter order cannot support the present claim',()=>{
  const {w,x,rows,target,point}=attributionAtDistance()
  assert.equal(point?.kind,'attribution')
  const passage='余蓝听到苏遥命人查清库银失踪的缘由。'
  rows[8].note=passage
  x.coverage[8].passage=passage
  target.links.push(29)
  target.proofs=[{index:1,chapter:29,passage,verdict:'explained',reason:'在后章他听到命令全文。'}]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
})
test('a long-range dispatch cannot jump over a missing chapter',()=>{
  const {w,point,rows}=attributionAtDistance()
  assert.equal(point?.earlier,21)
  rows[4].number=rows[3].number
  assert.equal(request(w).json.draft.crossChecks?.find(p=>p.chapter===28)?.earlier,undefined)
})
test('a mere verbal repetition without a source cannot clear a parentless point',()=>{
  const {w,x,target,point}=attributionAtDistance({order:'',claim:directClaim,receipt:directClaim})
  assert.equal(point?.kind,'attribution')
  target.proofs=[{index:1,chapter:22,verdict:'explained',passage:directClaim,reason:'只是此前又这么想了一回。'}]
  assert.ok(completeAudit(w,x).retry?.numbers.includes(28))
})
test('unrelated prior and a fragment containing only the principal cannot bypass a missing source',()=>{
  const {w,x,target,point}=attributionAtDistance({order:'',claim:directClaim})
  target.passage=point.passage
  x.conflicts=[{earlier:21,prior:'北城闭门',chapter:28,passage:'苏遥',reason:'读者尚不确定委派的人。'}]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
})

// A character can assert a commission without any connective such as
// "therefore". Test only literal counterevidence from a specific scene.
const judgment='宋棠认定沈岫派陶然去收药钱。'
const priorLetter='宋棠读到沈岫签字的委托书。'
const contrary=[
  ['宋棠查明陶然手上沈岫署名的委托书系伪造。',judgment],
  ['宋棠看见沈岫撤销这份委托，陶然独自去了药铺。','宋棠断定陶然是受沈岫委托收药钱的。'],
  ['宋棠当时没听见沈岫派陶然去收药钱。',judgment],
  ['宋棠未读信，将沈岫委托陶然去收药钱的原件收好。','宋棠认定陶然奉沈岫之命收药钱。'],
  ['宋棠听见沈岫明确表示没有派陶然去药铺。',judgment]
]
for(const [prior,note] of contrary)test('plain attribution asks for review · '+prior,()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[3].note=priorLetter
  a.chapters[4].note=prior
  b.chapters[1].note=note
  const point=request(w).json.draft.crossChecks?.[0]
  assert.deepEqual([point?.kind,point?.actor,point?.principal,point?.earlier],['attribution','宋棠','沈岫',25])
  assert.ok(prior.includes(point.prior)&&note.includes(point.passage))
  assert.equal(draftComparison(w,w.pending.board),undefined)
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  x.coverage[6].links=[24,25]
  const proof=prior.includes('没听见')||prior.includes('未读')?{chapter:25,passage:prior}:{chapter:24,passage:priorLetter}
  x.coverage[6].proofs=[{index:1,...proof,verdict:'explained',reason:'第一次交稿曾经提到收钱。'}]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[27])
  delete x.coverage[6].proofs
  const issue={earlier:25,prior:point.prior,chapter:27,passage:point.passage,reason:'原来的委托仍然有效吗？'}
  const fixed=completeAudit(w,{candidateId:w.pending.id,coverage:[x.coverage[6]],conflicts:[issue]})
  assert.deepEqual(fixed.complete?.conflicts,[issue])
})
test('another actor, a hypothetical, a negated revocation or a renewed authorization must not decide the scene',()=>{
  for(const [before,after] of [
    ['云黎确认沈岫托陶然收药钱的委托书系伪造。',judgment],
    ['宋棠亲眼见沈岫取消了交给许青的委托。',judgment],
    ['宋棠听见沈岫并没有撤销给陶然的委托。',judgment],
    ['宋棠认为陶然拿来的沈岫的委托书并非伪造。',judgment],
    ['宋棠见沈岫撤销给陶然的委托。','宋棠不敢认定沈岫派陶然去收药钱。'],
    ['宋棠见沈岫撤销给陶然的委托。','宋棠猜测沈岫派陶然去收药钱。'],
    ['宋棠见沈岫撤销给陶然的委托。','宋棠认定沈岫派陶然去收药钱了吗？'],
    ['宋棠看到沈岫撤销给陶然的另一份委托。',judgment]
  ]){
    const w=draft(),[a,b]=w.pending.board.beats
    a.chapters[4].note=before
    b.chapters[1].note=after
    assert.equal(request(w).json.draft.crossChecks,undefined,before+' '+after)
  }
})
test('a named new order after the revocation can resolve the review',()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[4].note=contrary[1][0]
  b.chapters[0].note='宋棠亲耳听见沈岫命令陶然再去收药钱。'
  b.chapters[1].note=judgment
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  x.coverage[6].links=[25,26]
  x.coverage[6].proofs=[{index:1,chapter:26,passage:b.chapters[0].note,verdict:'explained',reason:'后来直接听见了新的命令。'}]
  assert.equal(completeAudit(w,x).audited?.coverage.length,10)
})

test('a prefix match, an unrelated negative and another revoked commission are insufficient',()=>{
  for(const prior of [
    '宋棠没看到病人，却亲眼看见沈岫派陶然去收药钱。',
    '宋棠听见沈岫说没有派陶辛，只有陶然去药铺。',
    '宋棠查明陶然青带来的沈岫署名的委托书系伪造。',
    '宋棠收起未拆的包袱，亲眼看见沈岫派陶然去收药钱。',
    '宋棠听说沈岫撤销了陶然的委托。'
  ]){
    const w=draft(),[a,b]=w.pending.board.beats
    a.chapters[4].note=prior
    b.chapters[1].note=judgment
    assert.equal(request(w).json.draft.crossChecks,undefined,prior)
  }
})
for(const [title,chapter,phrase,allow] of [
  ['same chapter after the disputed order',25,'宋棠亲耳听见沈岫命令陶然再去收药钱。',true],
  ['new order following the same event',26,'宋棠亲耳听见沈岫再次命令陶然去收药钱。',true],
  ['new order for a different person',26,'宋棠亲耳听见沈岫命令周然去收药钱。',false],
  ['a different order for the same person',26,'宋棠亲耳听见沈岫命令陶然修缮仓库。',false]
])test('restoring an explicit commission · '+title,()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[4].note=contrary[1][0]
  w.pending.board.beats.flatMap(b=>b.chapters).find(c=>c.number===chapter).note+=phrase
  b.chapters[1].note=judgment
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  x.coverage[6].links=[25,26]
  x.coverage[6].proofs=[{index:1,chapter,passage:phrase,verdict:'explained',reason:'逐人对照更新后的委托。'}]
  const r=completeAudit(w,x)
  if(allow)assert.equal(r.audited?.coverage.length,10)
  else assert.deepEqual(r.retry?.numbers,[27])
})

test('a second missed channel must not erase an earlier direct, undisputed order',()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[3].note='宋棠亲耳听见沈岫命令陶然去收药钱。'
  a.chapters[4].note=contrary[2][0]
  b.chapters[1].note=judgment
  assert.equal(request(w).json.draft.crossChecks,undefined)
})
test('a missed channel after a revoked order cannot restore an obsolete receipt',()=>{
  const w=draft(),[a,b]=w.pending.board.beats
  a.chapters[3].note='宋棠亲耳听见沈岫命令陶然去收药钱。'
  a.chapters[4].note=contrary[1][0]
  b.chapters[0].note=contrary[2][0]
  b.chapters[1].note=contrary[1][1]
  assert.equal(request(w).json.draft.crossChecks?.[0]?.earlier,25)
  const x=first(w)
  x.evidenceReview[1].passage='信使送信'
  x.coverage[6].links=[24,25,26]
  x.coverage[6].proofs=[{index:1,chapter:24,passage:a.chapters[3].note,verdict:'explained',reason:'仍然只引用第一份委托。'}]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[27])
})

for(const claim of [
  '余蓝核对名册后，断定木匠是苏遥派来的。',
  '余蓝确认木匠受苏遥指使。',
  '余蓝确定木匠是苏遥派来的信使。'
])test('a different surface form preserves speaker and principal · '+claim,()=>{
  const {point}=attributionAtDistance({claim})
  assert.deepEqual([point?.actor,point?.principal,point?.earlier],['余蓝','苏遥',21])
})
for(const [receipt,ok] of [
  ['余蓝早已亲耳听见苏遥命人查清库银失踪的缘由。',true],
  ['苏遥亲口告诉余蓝，木匠是我派来的。',true],
  ['苏遥亲口告诉余蓝，账房是我派来的。',false],
  ['账房亲口告诉余蓝，木匠是我派来的。',false],
  ['苏遥亲口告诉侍从，木匠是我派来的。',false],
  ['侍从告诉余蓝，账房是苏遥派来的。',false]
])test('the message names the same worker and actually reaches the actor · '+receipt,()=>{
  const {point,expose}=attributionAtDistance({claim:directClaim,receipt})
  if(!point&&ok)return
  assert.equal(point?.actor,'余蓝')
  const r=expose(22,receipt)
  if(ok)assert.equal(r.audited?.coverage.length,10)
  else assert.deepEqual(r.retry?.numbers,[28])
})

for(const [order,expected] of [
  ['苏遥在议事厅里下令查清库银失踪的缘由。',21],
  ['苏遥派木匠去核对库银。',21],
  ['苏遥听到掌柜命人查清库银失踪的缘由。',undefined],
  ['苏遥转述县令命人查清库银失踪的缘由。',undefined],
  ['苏遥没有命人查清库银失踪的缘由。',undefined],
  ['提到苏遥时，侍女命人把木匠带走。',undefined]
])test('the dispatch belongs to a grammatical subject · '+order,()=>{
  const {point}=attributionAtDistance({order})
  assert.deepEqual([point?.actor,point?.earlier],['余蓝',expected])
})

test('the reviewer gets the same acquisition rule on the first submission and a scoped repair',()=>{
  const {w,x}=attributionAtDistance({order:'',claim:directClaim})
  const message=()=>planningIntegration({tools:[{name:'lg_chat_update',parameters:updateSchema}]},[],w,new Set(['lg_chat_update'])).messages.at(-1).content[0].text
  for(let i=0;i<2;i++){
    const text=message()
    assert.doesNotMatch(text,/未提供 earlier 时请在 check/)
    assert.match(text,/归因.*无 earlier.*获知渠道.*conflicts/u)
    if(!i)assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
  }
})

test('each attribution needs its own actor and proof even in a single chapter',()=>{
  const second=directClaim.replace('余蓝','沈临')
  const receipt='余蓝读到苏遥签字的手令。'
  const {w,x,point}=attributionAtDistance({claim:directClaim+second,receipt})
  const checks=request(w).json.draft.crossChecks.filter(p=>p.chapter===28)
  assert.deepEqual(checks.map(p=>[p.index,p.actor]),[[1,'余蓝'],[2,'沈临']])
  const proof={index:1,chapter:22,verdict:'explained',passage:receipt,reason:'首位观察者亲自读到了署名手令。'}
  x.coverage[7].proofs=[proof]
  assert.deepEqual(completeAudit(w,x).retry?.numbers,[28])
  const conflict={earlier:21,chapter:28,prior:point.prior,passage:second,reason:'后一位观察者如何知道派遣人？'}
  const r=completeAudit(w,{candidateId:w.pending.id,coverage:[x.coverage[7]],conflicts:[conflict]})
  assert.deepEqual(r.complete?.conflicts,[conflict])
  assert.equal(r.audited?.coverage.length,10)
})
test('a shared fragment or paragraph cannot authorize both claims about one principal',()=>{
  const second=directClaim.replace('余蓝','沈临')
  for(const passage of ['木匠是苏遥派来的',directClaim+second]){
    const {w,x,point}=attributionAtDistance({claim:directClaim+second})
    x.conflicts=[{earlier:21,chapter:28,prior:point.prior,passage,reason:'此人怎么知道谁派了木匠？'}]
    assert.deepEqual(completeAudit(w,x).retry?.numbers,[28],passage)
  }
  const {w,x,point}=attributionAtDistance({claim:directClaim+second})
  x.conflicts=[directClaim,second].map(passage=>({earlier:21,chapter:28,prior:point.prior,passage,reason:'此人怎么知道谁派了木匠？'}))
  assert.deepEqual(completeAudit(w,x).complete?.conflicts,x.conflicts)
})
test('an exact duplicate or a tentative second speaker creates no extra finding',()=>{
  for(const tail of [directClaim,'沈临不敢认定木匠是苏遥派来的。','沈临只是听人说木匠是苏遥派来的。']){
    const {w}=attributionAtDistance({claim:directClaim+tail})
    assert.equal(request(w).json.draft.crossChecks.filter(p=>p.chapter===28).length,1)
  }
})

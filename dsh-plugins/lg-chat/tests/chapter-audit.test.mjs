import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard,updateSchema} from '../src/board.js'
import {auditScope,auditReceipt,checkAudit,completeAudit,requestedAudit} from '../src/chapter-audit.js'
import {planningIntegration,draftPreview,savedWork,restoreWork} from '../src/planning-handoff.js'
import {stageBatch,stageEdits} from '../src/planning-batches.js'
import {draftComparison} from '../src/plan-review.js'
import {reviewResults} from '../src/evidence-review.js'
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
  return {json:JSON.parse(opts.messages.at(-1).content[0].text.split('\n').at(-1)),schema:opts.tools[0].parameters.properties}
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
  const {json,schema}=request(w)
  const expected={mode:'delta',numbers:[23,24,25,30],changed:[24],questions:[2]}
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

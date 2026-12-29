import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard,updateSchema} from '../src/board.js'
import {stageBatch} from '../src/planning-batches.js'
import {planningIntegration} from '../src/planning-handoff.js'

function fixture(){
  const outline=[{from:31,to:39,title:'河岸',summary:'找齐船员，先验封条才许登船。'},
    {from:40,to:44,title:'夜渡',summary:'无人举灯，谁来领航？'}]
  const contract={optionCount:1,cards:{from:31,to:44,total:14},checks:['船长已经回来了？'],
    deliverables:[{kind:'outline',title:'分段'},{kind:'cards',title:'从河岸到夜渡，保持疑点'}]}
  const citation={chapter:9,paragraph:5,quote:'船长没有回来。',check:1}
  const brief='沿着选案写，不要让船长露面。'
  const basis={brief,authorAnswer:'夜渡',narrative:{missing:[30]},characterHistory:[{status:'missing',name:'船长'}],
    chapters:[{number:9,version_id:'v9',paragraphs:[{paragraph:5,text:'船长没有回来。\n不是说他不在？'}]}],
    records:[{layer:'character',approval:'candidate',revision:'v3',summary:'船长已死。',chapters:[5]}],
    checks:[{question:contract.checks[0],citations:[citation],missingChapters:[30]}],
    previous:{constraints:['不要亮灯'],selected:'a',alternatives:[{id:'a',beats:['船长只活在传闻中']}]}}
  const artifact={alternatives:[{id:'a',tradeoffs:['日后再揭晓'],beats:outline.map(s=>'第 '+s.from+'—'+s.to+' 章 · '+s.title+'。'+s.summary)}],
    constraints:basis.previous.constraints,evidence:[citation],open_questions:['是谁在撒谎？']}
  const candidate={task_id:'team',source:{fingerprint:'one'},revision:2,basis,artifact,sections:structuredClone(outline),contract}
  return {batchMode:true,step:1,candidate,outline,contract,planning:{brief},authorAnswer:'夜渡',delivery:'chapter_plan',
    anchors:[{from:31,to:35,expected:'验封'},{from:38,to:39,expected:'找人'},{from:40,to:44,expected:'领航'}],
    plan:contract.deliverables.map(({title},i)=>({title,status:i?'running':'done'}))}
}
function request(work){
  const tool={name:'lg_chat_update',parameters:updateSchema}
  const result=planningIntegration({tools:[tool],reasoningEffort:'max'},[],work,new Set([tool.name]))
  assert.equal(result.reasoningEffort,'max')
  const text=result.messages.at(-1).content[0].text
  return {text,data:JSON.parse(text.split('\n').at(-1)),schema:result.tools[0].parameters.properties}
}
function page(work,from,len=6){
  work.step++
  return stageBatch(work,emptyBoard(),{from,chapters:Array.from({length:len},(_,i)=>({title:'船员'+(from+i),note:'他守着空船，等人回来。'}))})
}

test('a split page targets the intersecting plots and original commitments, without forgetting other chapters',()=>{
  const w=fixture(),first=request(w)
  page(w,31)
  const second=request(w)
  assert.deepEqual(second.data.draftPage,{from:37,to:42,count:6,spans:[{part:1,from:37,to:39},{part:2,from:40,to:42}],anchors:[2,3]})
  assert.deepEqual(second.data.staged.chapters,w.staged.rows)
  assert.deepEqual(second.data.originalChapters,w.anchors)
  assert.match(second.text,/draftPage 与已有的 staged\.chapters.*章界.*前置行动.*最初目的.*最终带回/u)
  assert.doesNotMatch(second.text,/verification\.conflicts/u)
  assert.deepEqual(second.schema.batch.properties.from.enum,[37])
  assert.equal(second.schema.batch.properties.chapters.maxItems,6)
  assert.ok(second.text.startsWith(first.text.slice(0,first.text.indexOf('"revision":2'))))
  assert.ok(first.text.indexOf('"revision":2')>first.text.indexOf('"originalChapters"'))
  assert.doesNotMatch(first.text,/按 contract 逐项核对实际交付/)
  assert.match(second.text,/batch\.conflicts/)
  assert.match(second.text,/batch\.changes/)
  assert.throws(()=>page(w,31),/起始章/)
  page(w,37)
  const final=request(w)
  assert.deepEqual(final.data.draftPage,{from:43,to:44,count:2,spans:[{part:2,from:43,to:44}],anchors:[3]})
  assert.equal(final.schema.batch.properties.chapters.minItems,2)
})

test('draft serialisation retains source numbers, every quote, attributed history, uncertainty and unique member data',()=>{
  const w=fixture(),before=structuredClone(w),{basis,artifact}=w.candidate
  const {data}=request(w)
  assert.deepEqual(w,before)
  assert.equal(data.sections,undefined)
  assert.deepEqual(data.outline,w.outline)
  assert.equal(data.artifact.alternatives[0].beats,undefined)
  assert.deepEqual(data.artifact.alternatives[0].tradeoffs,artifact.alternatives[0].tradeoffs)
  assert.equal(data.artifact.evidence,undefined)
  assert.deepEqual(data.basis.checks,basis.checks)
  assert.deepEqual(data.basis.previous,basis.previous)
  assert.deepEqual(data.basis.characterHistory,basis.characterHistory)
  assert.deepEqual(data.basis.narrative,basis.narrative)
  assert.deepEqual(data.basis.chapters[0].paragraphs,[[5,basis.chapters[0].paragraphs[0].text]])
  assert.equal(data.basis.chapters[0].version_id,'v9')
  const {columns,rows}=data.basis.records
  assert.deepEqual(Object.fromEntries(columns.map((key,i)=>[key,rows[0][i]])),basis.records[0])
  assert.equal(data.assignment.request,basis.brief)
  assert.equal(data.assignment.answer,basis.authorAnswer)
  assert.deepEqual(data.contract,w.contract)
  assert.deepEqual(data.artifact.open_questions,artifact.open_questions)
  basis.chapters[0].paragraphs[0].speaker='旁白'
  basis.brief='独立的委派要求'
  artifact.alternatives[0].beats[0]+='但船长没有露面。'
  artifact.evidence.push({chapter:9,paragraph:5,quote:'不是说他不在？',check:2})
  artifact.constraints=['作者另有交代']
  const next=request(w).data
  assert.deepEqual(next.artifact,artifact)
  assert.equal(next.basis.brief,basis.brief)
  assert.deepEqual(next.basis.chapters,basis.chapters)
})

test('revision, decisions and errors are live on retry, then an independent audit sees every chapter in full',()=>{
  const w=fixture()
  page(w,31)
  w.validationError='请改正本批传闻'
  w.decisions=[{answer:'保留原安排',changes:[{chapter:36,kind:'source',expected:'不得写成死讯'}]}]
  w.candidate.revision=4
  const {data}=request(w)
  assert.equal(data.revision,4)
  assert.equal(data.lastError,w.validationError)
  assert.deepEqual(data.authorDecisions,w.decisions)
  assert.deepEqual(data.staged.chapters,w.staged.rows)
  page(w,37)
  const {draft:board}=page(w,43,2)
  w.pending={id:'all',changed:board.beats.flatMap(b=>b.chapters),board,revision:4}
  const audit=request(w)
  assert.equal(audit.data.draftPage,undefined)
  assert.equal(audit.schema.batch,undefined)
  assert.match(audit.text,/draft\.chapters 与情节梗概.*章界.*前置行动.*最终带回.*coverage\.check.*links.*verification\.conflicts/u)
  assert.deepEqual(audit.data.originalChapters,w.anchors)
  assert.equal(audit.schema.verification.properties.coverage.minItems,14)
  assert.deepEqual(audit.data.basis.chapters,w.candidate.basis.chapters)
  assert.deepEqual(audit.data.draft.chapters.map(c=>c.note),w.staged.rows.map(c=>c.note))
})

test('missing source still overrides a done step and a new source version cannot borrow a prior page',()=>{
  const w=fixture()
  w.contract.deliverables.unshift({kind:'evidence',title:'确认去向'})
  w.plan.unshift({title:'确认去向',status:'done'})
  w.candidate.metrics={missing:30,received:1,checked:1}
  const first=request(w)
  assert.deepEqual(first.data.gaps,[{step:1,status:'missing'}])
  const next=structuredClone(w)
  next.candidate.basis.narrative.missing=[]
  next.candidate.basis.chapters[0].version_id='v10'
  next.candidate.basis.chapters[0].paragraphs[0].text='船长当晚归来。'
  next.candidate.source.fingerprint='two'
  next.candidate.revision++
  const later=request(next).data
  assert.equal(later.source.fingerprint,'two')
  assert.equal(later.basis.chapters[0].version_id,'v10')
  assert.deepEqual(later.basis.chapters[0].paragraphs,[[5,'船长当晚归来。']])
  assert.equal(request(w).text,first.text)
})

test('an authored plan is sent intact once, not repeated in the envelope and answer, without losing instructions',()=>{
  const w=fixture()
  const choice={id:'author-plan',title:'借船',premise:'不点灯。',beats:['第31—39章 渡口验封。','第40—44章 一人领航。'],tradeoffs:['前途未卜。']}
  const text='选用方案《借船》\n前提：不点灯。\n'+choice.beats.join('\n')+'\n取舍：前途未卜。'
  const basis=w.candidate.basis
  const brief='【作者答复 direction:x】\n走哪条路？\n决定：'+text
  w.planning.brief=basis.brief=brief
  w.authorAnswer=basis.authorAnswer=text
  Object.assign(basis.previous,{authored:true,brief:'规划第30章以后的内容',selected:choice.id,alternatives:[choice]})
  const before=structuredClone(w),{data}=request(w)
  assert.deepEqual(w,before)
  assert.equal(data.assignment.request,basis.previous.brief)
  assert.equal(data.assignment.answer,choice.title)
  assert.equal(JSON.stringify(data).split(choice.tradeoffs[0]).length,2)
  assert.deepEqual(data.basis.previous,basis.previous)
  assert.deepEqual(data.basis.checks,basis.checks)
  assert.deepEqual(data.outline,w.outline)
  w.planning.brief=basis.brief=brief+'\n仍需确认借船人身份。'
  assert.equal(request(w).data.assignment.request,w.planning.brief)
  w.planning.brief=basis.brief=brief
  choice.premise='灯已点燃。'
  assert.equal(request(w).data.assignment.answer,text)
  assert.equal(request(w).data.basis.previous.alternatives[0].premise,'灯已点燃。')
})

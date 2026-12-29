import assert from 'node:assert/strict'
import test from 'node:test'
import {emptyBoard,updateSchema} from '../src/board.js'
import {planningIntegration} from '../src/planning-handoff.js'
import {stageEdits} from '../src/planning-batches.js'

function handoff(){
  const chosen={id:'author-plan',title:'雪舟',premise:'出港只走南岸。',beats:['第31—34章 江雾：船夫从北岸送货。','第35—38章 暗号：众人追索船主。'],tradeoffs:['代价是晚归两天。']}
  const outline=[{from:31,to:34,title:'江雾',summary:'客船迟迟不来。'},{from:35,to:38,title:'暗号',summary:'客人先在岸上接头。'}]
  const previous={authored:true,selected:chosen.id,brief:'接续河港故事',alternatives:[chosen],constraints:[],unverifiedConstraints:['旧候选在北门开场。']}
  const old={from:31,to:39,sha256:'a'.repeat(64),approval:'candidate',chapters:[{number:31,title:'码头旧案'}],arcs:[{from:31,to:39,title:'旧案'}]}
  const basis={brief:'接续河港故事',authorAnswer:chosen.title,previous,narrative:{priorPlan:old,latest:30},
    archivedPrior:{from:31,to:39,sha256:old.sha256,approval:'candidate',archivedCounts:{chapters:1,arcs:1}},
    chapters:[{number:30,version_id:'r',paragraphs:[{paragraph:1,text:'江面起雾。'}]}],checks:[],
    records:[{name:'掌柜',layer:'character',approval:'candidate',revision:3}],characterHistory:[{name:'掌柜',status:'missing'}]}
  const artifact={summary:'循水路查出船主。',open_questions:['掌柜是否归来？'],constraints:[],
    alternatives:[{...structuredClone(chosen),beats:outline.map(s=>'第 '+s.from+'—'+s.to+' 章 · '+s.title+'。'+s.summary)}]}
  const contract={optionCount:1,cards:{from:31,to:38,total:8},checks:[],
    deliverables:[{kind:'outline',title:'安排段落'},{kind:'cards',title:'每章拟卡'}]}
  const candidate={task_id:'child',source:{fingerprint:'book'},basis,artifact,sections:structuredClone(outline),revision:1,contract}
  return {candidate,contract,outline,delivery:'chapter_plan',batchMode:true,step:1,planning:{brief:basis.brief},
    authorAnswer:chosen.title,plan:contract.deliverables.map(({title})=>({title,status:'running'}))}
}
function edit(){
  const w=handoff()
  const notes=['船留在岸边。','镇长命人修理客栈。','一位信使匆匆赶到。','白舟确认信使是镇长派来的人。','白舟关上店门。','船灯亮起。','把账册收好。','船已返航。']
  w.staged={rows:notes.map((note,i)=>({number:31+i,title:'水路'+i,note,plot:w.outline[i<4?0:1].title,summary:w.outline[i<4?0:1].summary}))}
  w.edit={numbers:[34]}
  w.decisions=[{answer:'保留原安排',changes:[{kind:'continuity',chapter:34,earlier:32,
    expected:notes[1],proposal:notes[3],reason:'白舟没有看到委派信使的证据。'}]}]
  return w
}
function ask(w){
  const tool={name:'lg_chat_update',parameters:updateSchema}
  const q=planningIntegration({tools:[tool],reasoningEffort:'max'},[],w,new Set([tool.name]))
  const text=q.messages.at(-1).content[0].text
  assert.equal(q.reasoningEffort,'max')
  return {raw:text,system:q.system,data:JSON.parse(text.split('\n').at(-1)),tools:q.tools[0].parameters.properties}
}
test('creative packets follow the selected plan, never publish the replaced branch or repeat identical terms',()=>{
  for(const make of [handoff,edit]){
    const w=make(),saved=structuredClone(w),{data,raw,system}=ask(w)
    assert.deepEqual(w,saved)
    assert.equal(data.basis.narrative.priorPlan.sha256,w.candidate.basis.narrative.priorPlan.sha256)
    assert.equal(data.basis.narrative.priorPlan.archivedCounts.chapters,1)
    assert.doesNotMatch(raw,/码头旧案/)
    assert.equal(raw.split('代价是晚归两天。').length,2)
    assert.equal(raw.split('客船迟迟不来。').length,2)
    assert.deepEqual(data.basis.previous,w.candidate.basis.previous)
    assert.deepEqual(data.basis.characterHistory,w.candidate.basis.characterHistory)
    assert.deepEqual(data.artifact.open_questions,w.candidate.artifact.open_questions)
    assert.match(system,/候选/)
    assert.match(system,/新.{0,9}(?:情节|行动|事件)/)
  }
})
test('a changed member premise, a different file, adopted material, unknown scope or no projection stay complete',()=>{
  for(const modify of [
    b=>{delete b.archivedPrior}, b=>{b.archivedPrior.sha256='b'.repeat(64)},
    b=>{b.narrative.priorPlan.approval='approved'}, b=>{b.previous.authored=false},
    b=>{b.narrative.priorPlan.from=32}, b=>{b.previous.selected='other'},
    b=>{b.narrative.priorPlan.chapters.push({number:32,title:'后来补的疑点'})}
  ]){
    const w=handoff(),b=w.candidate.basis
    modify(b)
    const a=w.candidate.artifact.alternatives[0]
    a.premise='临时改走东岸。'
    const {data}=ask(w)
    assert.equal(data.artifact.alternatives[0].premise,a.premise)
    assert.deepEqual(data.basis.narrative.priorPlan,b.narrative.priorPlan)
  }
})
test('a revision request exposes the rejected attribution, required reader and principal before the next full audit',()=>{
  const w=edit(),before=structuredClone(w)
  const {raw,data,tools}=ask(w)
  assert.deepEqual(w,before)
  assert.deepEqual(tools.edits.items.properties.number.enum,[34])
  assert.deepEqual(data.repairChapters,[34])
  assert.deepEqual(data.authorDecisions,w.decisions)
  assert.deepEqual(data.repairNeeds,[{chapter:34,observer:'白舟',principal:'镇长'}])
  assert.match(raw,/获知/)
  assert.doesNotMatch(raw,/按 contract 逐项核对实际交付/)
  assert.ok(data.staged.chapters.some(c=>c.number===32))
  assert.ok(data.staged.chapters.some(c=>c.number===35))
  assert.deepEqual(w.candidate.basis.chapters[0].paragraphs,[{paragraph:1,text:'江面起雾。'}])
  const old=w.candidate.basis.narrative.priorPlan
  const board=stageEdits(w,emptyBoard(),[{number:34,note:'白舟读到镇长署名的派遣书。白舟确认信使是镇长派来的人。'}]).draft
  w.pending={id:'same',step:2,board,changed:board.beats.flatMap(b=>b.chapters),revision:1}
  const audit=ask(w)
  assert.deepEqual(audit.data.basis.narrative.priorPlan,old)
  assert.deepEqual(audit.data.basis.chapters,w.candidate.basis.chapters)
  assert.equal(audit.tools.verification.properties.coverage.minItems,8)
  assert.equal(audit.data.repairNeeds,undefined)
})
test('an accepted change, another issue or an unconnected target cannot create a knowledge amendment',()=>{
  for(const change of [w=>w.decisions[0].answer='按此调整继续', w=>w.decisions[0].changes[0].proposal='打更人在夜里休息',w=>w.edit.numbers=[37]]){
    const w=edit();change(w)
    assert.equal(ask(w).data.repairNeeds,undefined)
  }
})
test('the same unsupported claim plus editorial commentary does not qualify as a revised event',()=>{
  const w=edit(),before=structuredClone(w)
  assert.throws(()=>stageEdits(w,emptyBoard(),[{number:34,note:w.staged.rows[3].note+'承接：读者知道，白舟没有亲眼看见，不得用作确认依据。'}]),/获知|行动|承接/)
  assert.deepEqual(w,before)
})

test('dropping a clue is no repair, while a genuinely new source or changed conclusion can proceed to review',()=>{
  const w=edit()
  const old='白舟核对账册，发现此人住在镇长名下的院子。白舟据此确认信使是镇长派来的人。'
  w.staged.rows[3].note=old
  w.decisions[0].changes[0].proposal=old
  const attempt=note=>stageEdits(structuredClone(w),emptyBoard(),[{number:34,note}])
  assert.throws(()=>attempt('白舟核对账册。白舟确认信使是镇长派来的人。提醒：不能以传闻为依据。'),/判断/)
  assert.ok(attempt('白舟确认不了信使的身份。').draft)
  assert.ok(attempt('船工拿出随身的密令，背后是约好的印记。白舟据此确认信使是镇长派来的人。').draft)
  w.decisions[0].answer='按此调整继续'
  assert.ok(attempt('白舟确认信使是镇长派来的人。').draft)
})

test('an authorised bridge added one scene earlier is judged with the whole change',()=>{
  const w=edit()
  w.edit.numbers=[33,34]
  const updates=[
    {number:33,note:'白舟从船工手里接过通行证，认出了镇长的信物。'},
    {number:34,note:w.staged.rows[3].note+'他把信使带进船舱。'}
  ]
  assert.ok(stageEdits(w,emptyBoard(),updates).draft)
})

test('explicit draft anchors preserve independent actions and require a concrete link between threads',()=>{
  const w=handoff()
  w.anchors=[{from:31,to:34,expected:'验货，同伴意外失足；找到没用过的旧印。'}]
  const {raw,data}=ask(w)
  assert.deepEqual(data.originalChapters,w.anchors)
  assert.match(raw,/每个动作/u)
  assert.match(raw,/共同线索/u)
  const repair=edit()
  const board=stageEdits(repair,emptyBoard(),[{number:34,note:'白舟拆开派遣书，银章在灯下发亮。'}]).draft
  repair.pending={id:'frozen',step:2,board,changed:board.beats.flatMap(b=>b.chapters),revision:1}
  const audit=ask(repair)
  assert.match(audit.raw,/共同线索/u)
  assert.equal(audit.tools.verification.properties.coverage.minItems,8)
})

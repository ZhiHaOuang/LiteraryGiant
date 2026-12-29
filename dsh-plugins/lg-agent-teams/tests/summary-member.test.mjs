import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewInput,summaryModule} from '../src/outline.js'
import {normalizeSummary,summarySchema} from '../src/summary-record.js'
import {summaryForms,summaryRequest} from '../src/summary-member.js'
import {reportedLines} from '../src/summary-speech.js'

const request={provider:'deepseek-account',model:'daily',sessionId:'member',temperature:0.2,
  signal:new AbortController().signal,reasoningEffort:'max',maxTokens:49152,
  system:'private host',messages:['private prior session'],
  tools:['lg_outline_propose','lg_outline_review','lg_team_outline_commit','shell'].map(name=>
    ({name,description:'private generic instructions',parameters:{secret:'private parameters'}}))}
const source={summary_target:{id:'ferry',section:'world',title:'渡口停航'},brief:'核对渡船何时停航。',through_chapter:5,
  path:'private path',records:[{summary:'private extraction'}],author_request:{selection_id:'private selection'},
  chapters:[{number:2,document_id:12,version_id:72,paragraphs:['船夫收起跳板。','风暴来时临时停航。']},
    {number:5,document_id:15,version_id:95,paragraphs:['风停后复航。']}]}
const old={...source.summary_target,module:summaryModule,text:'风暴期间停航。',basis:'text',expected_revision:0,links:['private-link'],
  evidence:[{document_id:12,version_id:72,paragraph:2,quote:'风暴来时临时停航。'}]}
const prior={revision:1,item:old}
const after={...old,expected_revision:1,text:'风暴期间临时停航，风停复航。',evidence:[...old.evidence,
  {document_id:15,version_id:95,paragraph:1,quote:'风停后复航。'}]}
const target={status:'pending',changes:[{before:old,after}],review_items:[],comparison:'补充复航条件。',actor:'private actor'}
const review={source,request,prior,target,task:{outline_action:'review'}}
const body=r=>JSON.parse(r.messages[0].content[0].text)

test('a single summary proposer sees the frozen source, never the other submission or chat history',()=>{
  const result=summaryRequest({...review,task:{outline_action:'propose'}})
  for(const key of ['provider','model','sessionId','signal','temperature'])assert.equal(result[key],request[key])
  assert.equal(result.reasoningEffort,'high')
  assert.equal(result.maxTokens,16384)
  assert.equal(result.purpose,'lg-team-summary-propose')
  assert.equal(result.messages.length,1)
  assert.deepEqual(result.tools.map(t=>t.name),['lg_outline_propose'])
  assert.deepEqual(result.tools[0].parameters,summarySchema)
  assert.notEqual(result.tools[0].parameters,summarySchema)
  assert.doesNotMatch(JSON.stringify(result),/private|补充复航条件|风停复航|lg_outline_review/)
  assert.match(result.system,/传说/)
  assert.deepEqual(body(result).passages,{c2p1:'船夫收起跳板。',c2p2:'风暴来时临时停航。',c5p1:'风停后复航。'})
  assert.deepEqual(body(result).current.evidence,[{at:'c2p2',quote:'风暴来时临时停航。'}])
  const plot=summaryRequest({...review,task:{outline_action:'propose'},prior:{revision:0,item:null},
    request:{...request,provider:'fixture',maxTokens:3800},source:{...source,summary_target:{...source.summary_target,section:'plot'}}})
  assert.match(plot.system,/因果/)
  assert.equal(plot.tools[0].parameters.properties.text.maxLength,180)
  const world=summaryRequest({...review,task:{outline_action:'propose'},prior:{revision:0,item:null}})
  assert.equal(world.tools[0].parameters.properties.text.maxLength,120)
  assert.equal(summarySchema.properties.text.maxLength,800)
  assert.match(world.system,/不能替代缺失引文/)
  assert.equal(plot.reasoningEffort,'max')
  assert.equal(plot.maxTokens,3800)
  assert.equal(body(plot).current,null)
})

test('one topic within a busy sentence: scope is checked by both members without cropping the source or the candidate',()=>{
  const title='渡船开航间隔'
  const quote='试行期每两天开船一次，遇雾顺延，船夫另去修理仓门。'
  const other='对岸的货船每天开航。'
  const single={...source,brief:'核对渡船开航间隔。',summary_target:{...source.summary_target,title},
    chapters:[{...source.chapters[0],paragraphs:[quote,other]}]}
  const extra={...old,title,text:quote,evidence:[{...old.evidence[0],paragraph:1,quote}]}
  const draft={...target,changes:[{before:null,after:extra}],comparison:'首次登记。'}
  const send=(outline_action,correction)=>summaryRequest({request,source:single,prior:{revision:0,item:null},
    target:draft,task:{outline_action,correction}})
  const reason='c2p1 修理仓门不影响开航间隔，保留试行范围和雾天例外。'
  const proposal=send('propose',reason),audit=send('review')
  for(const step of [proposal,audit]){
    assert.deepEqual(body(step).passages,{c2p1:quote,c2p2:other})
    assert.equal(body(step).title,title)
    assert.match(step.system,/试删.*分句/)
    assert.match(step.system,/临时安排.*时限/)
    assert.match(step.system,/通则.*个案.*建议/)
    assert.match(step.system,/例外.*改变.*适用范围/)
    assert.match(step.system,/直接缘由限定适用范围/)
    assert.doesNotMatch(step.system,/30–80|60–120/)
    assert.equal(step.tools.length,1)
  }
  assert.equal(body(proposal).correction,reason)
  assert.match(proposal.system,/correction.*逐项.*未点名/)
  assert.equal(body(proposal).proposal,undefined)
  assert.equal(body(audit).proposal.text,quote)
  assert.match(audit.system,/引文属实.*旁支.*rejected/)
  assert.match(audit.system,/越界短语或遗漏/)
  assert.match(audit.system,/一次列全.*不能.*首处/)
  assert.match(audit.system,/不因可以更短而退回.*只有证据须逐字/)
  assert.deepEqual(audit.tools[0].parameters.required,['decision','reason'])
})

test('review compares approved-format fields and anchored quotations, with no extraction shortcuts',()=>{
  const result=summaryRequest({...review,task:{...review.task,correction:'请补充具体段号。'}})
  assert.equal(result.purpose,'lg-team-summary-review')
  assert.deepEqual(result.tools.map(t=>t.name),['lg_outline_review'])
  assert.deepEqual(result.tools[0].parameters.required,['decision','reason'])
  assert.deepEqual(summaryForms.lg_outline_review.properties.decision.enum,['approved','rejected'])
  assert.match(result.system,/独立核对/)
  assert.doesNotMatch(JSON.stringify(result),/private|lg_outline_propose/)
  const {current,proposal,correction}=body(result)
  assert.equal(current.text,old.text)
  assert.equal(correction,'请补充具体段号。')
  assert.equal(proposal.comparison,target.comparison)
  assert.equal(proposal.text,after.text)
  assert.equal(proposal.decision,'update')
  assert.deepEqual(proposal.evidence[1],{at:'c5p1',quote:'风停后复航。'})
  const normalized=normalizeSummary({...proposal,beat:'停复航'},source,prior)
  assert.deepEqual(normalized.changes[0].evidence[1],{chapter:5,paragraph:1,quote:'风停后复航。'})
  const verdict={decision:'rejected',reason:'c2p2 条件遗漏，需补正。'}
  assert.deepEqual(reviewInput(verdict),verdict)
})

test('the first submission is checked against the selected text without inventing a previous entry',()=>{
  const result=summaryRequest({...review,prior:{revision:0,item:null},
    target:{status:'pending',changes:[{before:null,after:{...old,links:[]}}],comparison:'登记停航条件。'}})
  assert.equal(body(result).current,null)
  assert.equal(body(result).proposal.decision,'create')
  assert.deepEqual(body(result).proposal.evidence,[{at:'c2p2',quote:'风暴来时临时停航。'}])
})

test('no-change remains subject to omission review even when the dossier is empty',()=>{
  for(const current of [prior,{revision:0,item:null}]){
    const comparison='没有额外依据。'
    const result=summaryRequest({...review,prior:current,target:{status:'no_change',comparison,review_items:[],
      changes:current.item?[{before:old,after:old}]:[]}})
    assert.deepEqual(body(result).proposal,{decision:'unchanged',comparison})
    assert.equal(body(result).current?.text,current.item?.text)
    assert.match(result.system,/查漏/)
  }
})

test('wrong step, version, chapter, target or mixed reviews are refused before the model call',()=>{
  const edited=item=>({...target,changes:[{before:old,after:item}]})
  for(const change of [{task:{outline_action:'discover'}},{request:{...request,tools:[request.tools[0]]}},
    {source:{...source,through_chapter:4}},{source:{...source,outline_target:{id:'other'}}},
    {source:{...source,chapters:[source.chapters[0],source.chapters[0]]}},{prior:{revision:2,item:old}},
    {target:edited({...after,section:'plot'})},{target:edited({...after,id:'another'})},
    {target:edited({...after,evidence:[{...after.evidence[0],quote:'天气晴朗'}]})},
    {target:edited({...after,evidence:[{...after.evidence[0],version_id:99}]})},
    {target:{...target,review_items:[{ref:'r1'}]}},{target:undefined},{target:{...target,status:'no_change'}},
    {target:{...target,changes:[...target.changes,...target.changes]}}])
    assert.throws(()=>summaryRequest({...review,...change}))
})

test('the voice check is presented only when a changed world summary actually cites speech',()=>{
  const speech=structuredClone(source)
  speech.chapters[1].paragraphs=['她说：“风停后复航。”']
  const schema=opts=>summaryRequest(opts).tools[0].parameters.properties
  const request={...review,source:speech}
  assert.ok(schema(request).world_scope.properties.speaker)
  assert.ok(schema(request).world_scope.properties.speaker_at)
  assert.equal(schema(request).plot_scope,undefined)
  assert.match(summaryRequest(request).system,/归属短语/)
  assert.equal(schema(review).world_scope,undefined)
  assert.equal(schema({...request,task:{outline_action:'propose'}}).world_scope,undefined)
  speech.chapters[1].paragraphs=['风停后复航。船夫说：“日安。”']
  assert.equal(schema(request).world_scope,undefined)
})

test('speaker review is bounded to the cited scene and never borrows an earlier opening mark',()=>{
  const chapter={number:3,paragraphs:['守桥人说：“天将黑。','夜过盐桥须出示铜牌。','记住了。”'],
    scenes:[{document_id:21,version_id:31,offset:0,count:1},{document_id:22,version_id:32,offset:1,count:2}]}
  const summary={summary_target:{section:'world'},chapters:[chapter]}
  const evidence=[{document_id:22,version_id:32,paragraph:1,quote:chapter.paragraphs[1]}]
  const target={status:'pending',changes:[{after:{evidence}}]}
  assert.deepEqual(reportedLines(summary,target),[])
  chapter.scenes=[{document_id:22,version_id:32,offset:0,count:3}]
  evidence[0].paragraph=2
  assert.equal(reportedLines(summary,target)[0]?.at,'c3p2')
})

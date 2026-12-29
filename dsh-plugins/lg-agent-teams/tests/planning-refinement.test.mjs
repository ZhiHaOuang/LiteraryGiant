import test from 'node:test'
import assert from 'node:assert/strict'
import {needsRefinement,parseRefinement,refinementRequest,receiveRefinement,correctionFor,correctedText} from '../src/planning-refinement.js'
import {recheckCorrection} from '../src/plan-repair.js'
import {validateArtifact,planningMetrics,planningFeedback,planningParameters} from '../src/contracts.js'

const chosen={id:'b',title:'渡桥',premise:'等信号',beats:['第 5 章离开桥头'],tradeoffs:['错过第一班船']}
const prior={evidence:[{check:1,chapter:1,paragraph:1,quote:'大雾'},{check:2,chapter:1,paragraph:2,quote:'渡船'}]}
const previous={selected:'b',alternatives:[chosen],constraints:['不对外透露身份'],checks:['天气如何','是否有渡船']}
const contract={optionCount:1,cards:{from:3,to:14,total:12},checks:['是否有渡船','天气如何','守卫住在哪里'],deliverables:[{kind:'outline'},{kind:'cards'}]}
const source={plan:{contract,previous},chapters:[{number:1,paragraphs:['清晨有大雾。','昨日渡船刚到。','长'.repeat(501)]}]}
const task={role:'planning',option_count:1}
const lines=['摘要|退到桥边等信号','情节｜第3章至第6章｜桥头｜雾里等信号','情节|7-14|登船|海船靠岸']
const submit=(more=[])=>parseRefinement([...lines,...more,'交稿'].join('\r\n'),source,prior)
const validate=more=>validateArtifact('planning',submit(more).artifact,source,1)

test('only a single, selected long refinement with an explicit card target switches transport',()=>{
  assert.ok(needsRefinement(task,source))
  for(const t of [{role:'analysis',option_count:1},{...task,option_count:2}])assert.ok(!needsRefinement(t,source))
  for(const partial of [{previous:undefined},{contract:{...contract,cards:{total:12}}},
    {contract:{...contract,cards:{from:3,to:8,total:6}}},{contract:{...contract,deliverables:[{kind:'choice'}]}}])
    assert.ok(!needsRefinement(task,{plan:{...source.plan,...partial}}))
  const signal=new AbortController().signal
  const settings={signal,sessionId:'child',model:'test',provider:'offline',maxTokens:6000,tools:[{name:'shell'}],messages:[{text:'not assigned'}]}
  const req=refinementRequest(settings,{source})
  assert.equal(req.sessionId,'child')
  assert.equal(req.signal,signal)
  assert.equal(req.maxTokens,6000)
  assert.deepEqual(req.tools,[])
  assert.deepEqual(JSON.parse(req.messages[0].content[0].text),{source})
})

test('the member supplies story turns, not a replacement branch or author controls',()=>{
  const {sections,artifact}=submit(['依据|1|1|2','待核|3|原文没有交代住处'])
  assert.deepEqual(sections.map(s=>[s.from,s.to]),[[3,6],[7,14]])
  assert.deepEqual(artifact.constraints,previous.constraints)
  assert.deepEqual(artifact.alternatives,[{...chosen,beats:['第 3—6 章 · 桥头。雾里等信号','第 7—14 章 · 登船。海船靠岸']}])
  assert.deepEqual(artifact.evidence,[{check:1,chapter:1,paragraph:2,quote:'昨日渡船刚到。'},{...prior.evidence[0],check:2}])
  assert.equal(artifact.open_questions.length,1)
  assert.equal(planningMetrics(source,validate(['依据|1|1|2','待核|3|没有写到'])).status,'partial')
  assert.equal(validate(['待核|2|大雾时点不明']).evidence[0].check,1)
  assert.equal(validate(['待核|2|大雾时点不明']).evidence.length,1)
  assert.equal(validate(['待核|尚需确认']).evidence.length,0)
})

test('schema, joint feedback and the same-child correction preserve valid rows and unanswered questions',()=>{
  const fields=planningParameters(source,1).properties
  assert.equal(fields.constraints.maxItems,8)
  assert.equal(fields.open_questions.maxItems,6)
  assert.equal(fields.alternatives.items.properties.beats.maxItems,8)
  assert.equal(fields.evidence.maxItems,12)
  const rows=[...lines,...Array(6).fill('依据|1|1|1'),...Array(5).fill('依据|2|1|1'),'待核|3|住处未交代','交稿']
  const rejected=rows.join('\n')
  const artifact=parseRefinement(rejected,source,prior).artifact
  const feedback=planningFeedback({...artifact,constraints:Array(9).fill('约束')},source,1)
  assert.match(feedback,/问题 1 引文 6/)
  assert.match(feedback,/问题 2 引文 5/)
  assert.match(feedback,/约束当前 9/)
  const repair=correctionFor(rejected,source,prior,feedback,()=>{})
  assert.deepEqual(repair.only,[1,2])
  for(const invalid of ['交稿','依据|1|1|1\n交稿','情节|3-8|改写|新方向\n交稿','依据|3|1|2\n交稿']){
    assert.throws(()=>correctedText(invalid,repair))
  }
  const fixed=parseRefinement(correctedText('依据|1|1|2\n依据|2|1|1\n交稿',repair),source,prior)
  assert.deepEqual(fixed.artifact.alternatives,artifact.alternatives)
  assert.deepEqual(fixed.artifact.open_questions,artifact.open_questions)
  assert.equal(validateArtifact('planning',fixed.artifact,source,1).evidence.length,2)
  assert.throws(()=>validateArtifact('planning',parseRefinement(correctedText('依据|1|1|2|捏造\n依据|2|1|1\n交稿',repair),source,prior).artifact,source,1))
})

test('only normally closed public text reaches the submission validator',async()=>{
  const read=async end=>{
    async function* stream(){
      yield {type:'block-end',block:{type:'reasoning',text:'ignored'}}
      yield {type:'block-end',block:{type:'text',text:'唯一公开交稿'}}
      if(end==='error')throw Error('transport interrupted')
      if(end==='tool')yield {type:'block-start',blockType:'tool-call'}
      if(end)yield {type:'finish',reason:{kind:end}}
    }
    const result=receiveRefinement(stream())
    for(;;){const row=await result.next();if(row.done)return row.value}
  }
  assert.equal(await read('stop'),'唯一公开交稿')
  for(const end of ['max-tokens',undefined,'aborted'])assert.equal(await read(end),undefined)
  await assert.rejects(()=>read('error'),/interrupted/)
  await assert.rejects(()=>read('tool'),/工具/)
})

test('truncation, injected controls and invented source references fail before a candidate can be accepted',()=>{
  assert.throws(()=>parseRefinement(lines.join('\n'),source,prior),/完整交稿/)
  for(const bad of ['交稿','摘要|再次摘要','方案|另起炉灶','采纳|确认','依据|1|2|1','依据|2|1|0','待核|4|超范围','情节|4|重复|再次','情节|4-6||缺标题'])
    assert.throws(()=>submit([bad]),bad)
  for(const bad of ['依据|1|1|3','依据|1|1|1|凭空出现','依据|4|1|1'])assert.throws(()=>validate([bad]),bad)
  assert.throws(()=>validate(['依据|1|1|2','依据|1|1|2']),/重复/)
  assert.equal(validate(['依据|1|1|3|长长']).evidence[0].quote,'长长')
})

test('wrong note ordinals plus too many passages are repaired without regenerating the story, quotes or gaps',()=>{
  const book={...source,chapters:[{number:1,paragraphs:['清晨有大雾。','昨日渡船刚到。','日出','风平','潮退','雨停','守卫出巡']}]}
  const notes=['灯未亮','航线待查','谷仓待查','渡口关闭未明','守卫未报']
  const draft=[...lines,'依据|1|1|1',...Array.from({length:6},(_,i)=>'依据|2|1|'+(i+2)),
    ...notes.map((note,i)=>'待核|'+(i+1)+'|'+note),'交稿'].join('\n')
  const repair=correctionFor(draft,book,prior,'原题号越界',()=>{})
  const req=refinementRequest({sessionId:'child'},{task_id:'original',source:book},repair)
  const data=JSON.parse(req.messages[0].content[0].text)
  assert.equal(req.sessionId,'child')
  assert.equal(data.task_id,'original')
  assert.deepEqual(req.tools,[])
  assert.deepEqual(data.notes,notes)
  assert.deepEqual(data.checks.map(x=>x.question),contract.checks)
  assert.deepEqual(data.choices.map(c=>c.check),[2])
  assert.deepEqual(data.choices[0].passages.map(c=>c.quote),book.chapters[0].paragraphs.slice(1))
  assert.ok(!data.source&&!data.previous)
  const choice='选引|2|1，3、4,6',map='归类|0,1,0,1,3'
  const invalid=[['选引|2|1,2,3,4,5',map],['选引|2|1,1',map],['选引|2|7',map],['选引|1|1',map],
    [choice,'归类|0,1,0,1,4'],[choice,'归类|0,1,0,1'],[choice],[map],[choice,choice,map],[choice,map,map],
    [choice,map,'情节|3-14|改写|新结局'],[choice,map,'补充|已确认']]
  for(const rows of invalid)assert.throws(()=>correctedText([...rows,'交稿'].join('\n'),repair))
  const fixed=correctedText([choice,map,'交稿'].join('\n'),repair)
  assert.equal(correctedText(['选引|1,3,4,6',map].join('\n'),repair),fixed)
  assert.deepEqual(fixed.split('\n').slice(0,lines.length),lines)
  const {artifact}=parseRefinement(fixed,book,prior)
  validateArtifact('planning',artifact,book,1)
  assert.deepEqual(artifact.open_questions.map(x=>x.replace(/^第 \d+ 项 · /u,'')),notes)
  assert.deepEqual(artifact.evidence.map(e=>e.paragraph),[1,2,4,5,7])
  assert.equal(correctionFor(draft.replace('依据|2|1|2','依据|2|1|2|伪造'),book,prior,'虚假引文',()=>{}).references,undefined)
  assert.equal(correctionFor(draft,book,prior,'错误分段',()=>{throw Error()}).references,undefined)
})

test('revalidation is bound to the exact saved draft and one sealed, metered answer from its child',()=>{
  const task={id:'t',child:'s',owner:'root'}
  const previous=[lines[0]+'𠮷',...lines.slice(1),'依据|1|1|2','待核|4|没有渡船记录','交稿'].join('\n')
  const repair=correctionFor(previous,source,prior,'题号越界',()=>{})
  const header={id:task.child,parentSession:task.owner}
  function recheck(values,patch={},opts={}){
    const calls=[]
    const events=values.flatMap((text,i)=>{
      const data={turn:1,step:i+1}
      const message={role:'assistant',source:{kind:'model'},content:[{type:'text',text}]}
      calls.push({id:'request-'+i,session:task.child,task:task.id,purpose:'lg-team-refinement',role:'planning',
        started:new Date(10*i+1).toISOString(),finished:new Date(10*i+2).toISOString(),
        status:'completed',finish:'stop',telemetry:{outputChars:{text:[...text].length},toolCalls:0},...(i?patch:{})})
      return [{type:'step/start',time:10*i,data},{type:'assistant/message',seq:i*3+1,time:10*i+3,data:{...data,message}},
        {type:'step/end',time:10*i+4,data}]
    })
    return recheckCorrection(task,repair,calls,{header,events,...opts})
  }
  const actual=[previous,'归类|1','归类|1|<2>']
  const ok=recheck(actual)
  assert.deepEqual(ok.receipt,{draft:'request-0',correction:'request-1',seq:4})
  assert.deepEqual(parseRefinement(ok.text,source,prior).artifact.open_questions,['第 1 项 · 没有渡船记录'])
  for(const bad of [{finish:'length'},{status:'failed'},{role:'coordinator'},{task:'other'},{session:'other'},
    {started:new Date(0).toISOString()},{purpose:'agent-step'}])assert.throws(()=>recheck(actual,bad))
  assert.throws(()=>recheck(actual,{}, {header:{...header,parentSession:'unrelated'}}))
  assert.throws(()=>recheck(actual,{}, {inheritedEventCount:3}))
  assert.throws(()=>recheck([previous,'归类|1','归类|2']),/冲突/)
  assert.throws(()=>recheck(['归类|1',previous]))
})

test('a short paragraph needs only a location; a bad quote must be re-selected or marked unresolved before it can count',()=>{
 const compact={...source,chapters:[{number:1,paragraphs:['清晨有大雾。','昨日渡船刚到。']}]}
 const draft=[...lines,'依据|1|1|2|不在原文里的概括','依据|2|1|1','待核|3|仍待核实','交稿'].join('\n')
 const prompt=refinementRequest({}, {source:compact})
 assert.match(prompt.system,/四列/)
 assert.doesNotMatch(prompt.system,/超过500字|连续短引文/)
 assert.match(refinementRequest({}, {source}).system,/短引文/)
 const parse=value=>parseRefinement(value,compact,prior)
 const checked=value=>validateArtifact('planning',parse(value).artifact,compact,1)
 assert.throws(()=>checked(draft))
 const repair=correctionFor(draft,compact,prior,'原句不匹配',()=>{})
 assert.deepEqual(repair.references.choices.map(g=>g.check),[1])
 const ask=refinementRequest({sessionId:'child'},{task_id:'original',source:compact},repair)
 assert.doesNotMatch(JSON.stringify(ask),/不在原文里的概括|桥头/)
 assert.match(JSON.stringify(ask),/昨日渡船刚到/)
 assert.throws(()=>correctedText('选引|9',repair))
 const selected=correctedText('选引|1',repair)
 assert.deepEqual(parse(selected).sections,parse(draft).sections)
 assert.equal(checked(selected).evidence[0].quote,'昨日渡船刚到。')
 assert.equal(checked(selected).evidence[1].quote,'清晨有大雾。')
 assert.deepEqual(checked(selected).open_questions,['第 3 项 · 仍待核实'])
 const missing=checked(correctedText('选引|0',repair))
 assert.ok(!missing.evidence.some(e=>e.check===1))
 assert.equal(missing.open_questions.length,2)
 assert.throws(()=>correctedText('选引|0,1',repair))
 assert.equal(correctionFor(draft.replace('|1|2|不在','|7|2|不在'),compact,prior,'越界',()=>{}).references,undefined)
 const tooLong=draft.replace('|1|2|不在','|1|3|不在')
 assert.equal(correctionFor(tooLong,source,prior,'不符合',()=>{}).references,undefined)
})

test('the planner binds only a contiguous numbered author replacement, never a free proposal or an unrelated scope',()=>{
 const fixed={...source,plan:{contract,previous:{...previous,authored:true,selected:'author-plan',
   alternatives:[{...chosen,id:'author-plan',beats:['第3—5章 登岸','第6—14章 桥头']}]}}}
 const good=['摘要|雾散后找到渡船','情节|S1|登岸|以为错过渡船','情节|S2|桥头|在桥头看到船灯','依据|1|1|2','交稿']
 const parse=(rows,s=fixed)=>parseRefinement(rows.join('\n'),s,prior)
 const ask=refinementRequest({}, {source:fixed})
 assert.match(ask.system,/情节\|S1\|/)
 assert.match(ask.system,/S2.{1,20}6—14/)
 assert.deepEqual(parse(good).sections.map(s=>[s.from,s.to]),[[3,5],[6,14]])
 const numbered=good.map(s=>s.replace('S1','3-5').replace('S2','6-14'))
 assert.deepEqual(parse(numbered),parse(good))
 assert.throws(()=>parse([...lines,'交稿']),/章界/)
 assert.throws(()=>parse(good.filter(s=>!s.includes('S2'))),/章界/)
 assert.throws(()=>parse([good[0],good[2],good[1],'交稿']),/章界/)
 for(const other of [source,{...fixed,plan:{...fixed.plan,contract:{...contract,cards:{from:3,to:16,total:14}}}},
   {...fixed,plan:{...fixed.plan,previous:{...fixed.plan.previous,authored:false}}}]){
   assert.throws(()=>parse(good,other))
   assert.equal(parse([...lines,'交稿'],other).sections[0].to,6)
 }
})

test('overflowing notes group only within the exact check and never hide uncertainty',()=>{
 const rows=['待核|3|住处未知','待核|1|渡船是否仍在','待核|3|别名未知','待核|2|能见度未知','待核|昨夜行踪未明','待核|尚需问作者','待核|1|水路是否关闭']
 const artifact=validate(rows)
 assert.deepEqual(artifact.open_questions,['第 3 项 · 住处未知\n别名未知','第 1 项 · 渡船是否仍在\n水路是否关闭','第 2 项 · 能见度未知','昨夜行踪未明\n尚需问作者'])
 assert.deepEqual(artifact.evidence,[])
 assert.throws(()=>validate([...rows,'待核|1|'+'水'.repeat(2000)]),/过长/)
 const checks=Array.from({length:6},(_,i)=>'核对'+(i+1))
 const six={...source,plan:{previous,contract:{...contract,checks}}}
 const all=[...lines,...checks.map((q,i)=>'待核|'+(i+1)+'|'+q),'待核|另有未决条件','交稿']
 const distinct=parseRefinement(all.join('\n'),six,prior)
 assert.throws(()=>validateArtifact('planning',distinct.artifact,six,1),/最多 6 项/)
})

test('missing terminator requires a second explicit receipt, not a self-approved draft',()=>{
  const draft=[...lines,'依据|1|1|2','依据|2|1|1','待核|3|住处未明','待核|其他|未见来信'].join('\n')
  const repair=correctionFor(draft,source,prior,'未完整交稿',()=>{})
  assert.ok(repair.finalize)
  const req=refinementRequest({sessionId:'child'},{task_id:'original',source},repair)
  assert.equal(req.sessionId,'child')
  assert.equal(JSON.parse(req.messages[0].content[0].text).task_id,'original')
  for(const invalid of ['','退回','追加说明\n交稿','交稿\n交稿','情节|3-6|替换|新稿\n交稿'])
    assert.throws(()=>correctedText(invalid,repair))
  const sealed=correctedText('交稿',repair)
 const restored={...repair,restored:true}
 const replay=refinementRequest({sessionId:'child'},{task_id:'original',source},restored)
 assert.deepEqual(JSON.parse(replay.messages[0].content[0].text).source,source)
 assert.equal(correctedText(sealed,restored),sealed)
 assert.throws(()=>correctedText(sealed.replace('退到桥边','退回城内'),restored))
 assert.throws(()=>correctedText(sealed,repair))
  assert.deepEqual(parseRefinement(sealed,source,prior).artifact.open_questions,['第 3 项 · 住处未明','未见来信'])
  for(const incomplete of [draft.replace('依据|1|1|2',''),draft+'|注入',draft.replace('1|1|2','1|1|4')]){
    assert.ok(!correctionFor(incomplete,source,prior,'未完整交稿',()=>{}).finalize)
  }
})

test('a member may accept only the exact source proposals; all unflagged content remains frozen',()=>{
  const input=[...lines,'依据|1|1|2','依据|2|1|1','待核|3|第1、2章缺正文，行踪不明','交稿']
  const fix=input[5].replace('1、2','2')
  const validator=(_sections,_target,_brief,_pos,original)=>{
    if(original[5]!==fix)throw Object.assign(Error('章号待核'),{coverageProposals:[{line:6,adjusted:fix}]})
  }
  const repair=correctionFor(input.join('\n'),source,prior,'章号待核',validator)
  assert.ok(repair.finalize)
  for(const invalid of ['交稿','核对|6','核对|1\n交稿','核对|6,6\n交稿','核对|6\n摘要|另写\n交稿'])
    assert.throws(()=>correctedText(invalid,repair))
  assert.deepEqual(correctedText('核对|6\n交稿',repair).split('\n'),input.with(5,fix))
})

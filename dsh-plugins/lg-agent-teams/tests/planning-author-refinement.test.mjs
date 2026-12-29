import test from 'node:test'
import assert from 'node:assert/strict'
import {refinementRequest,parseRefinement,correctedText,correctionFor} from '../src/planning-refinement.js'
import {planningBasis} from '../src/context.js'
import {validateArtifact} from '../src/contracts.js'

const beats=['第3—5章 夜渡：船工登岸，冒险送出货样。','第6—10章 归途：驿卒在城外验货。']
const turns=['水涨淹没栈道，船工用缆绳攀岸，货样却被打湿。','驿卒要求复秤，误了进城时辰。']
const draft=(first='情节|S1|原题|'+turns[0],second='情节|S2|原题|'+turns[1])=>
  ['摘要|货样遇水引来复查',first,second,'依据|1|1|1','待核|2|传闻没有得到证实。','交稿'].join('\n')

function fixture(rows=beats){
  const checks=['潮水几时退？','驿卒已获准验货吗？']
  const chosen={id:'author-plan',title:'运货',premise:'渡河有风险',beats:rows,tradeoffs:['错过关门时辰']}
  const previous={authored:true,selected:chosen.id,alternatives:[chosen],brief:'规划第2章之后的内容',
    constraints:[],checks,priorRisks:[{question:checks[1],verdict:'unsupported'}],
    locations:[{check:1,chapter:1,paragraph:1}],unverifiedConstraints:['传闻验货已取消'],open_questions:['货样的数量待查']}
  const contract={checks,cards:{from:3,to:10,total:8},optionCount:1,deliverables:[{kind:'cards'}]}
  const priorPlan={from:3,to:11,file:'prior.md',sha256:'old-sha',approval:'candidate',
    arcs:[{from:3,to:11,title:'旧案弃船'}],chapters:[{number:3,title:'改道',note:'把货样留在仓库。'}]}
  const source={brief:previous.brief,plan:{contract,previous},narrative:{priorPlan,missing:[2],recent:[1],charactersToCheck:['柳岸']},
    chapters:[{number:1,version_id:'source-version',paragraphs:['午时退潮。','据说驿卒曾获许可。']}],
    records:[{approval:'candidate',name:'云中',summary:'传闻尚未平息'}],characterHistory:[{name:'闻钟',status:'missing'}]}
  const submission={prose:[1],checks:checks.map((question,i)=>({check:i+1,question,sourceChapters:[1],
      priorLocations:i?[]:previous.locations,draftChapters:[3,4]})),
    note:'records、priorPlan 和 previous 仅为参考。将不同阶段写成 beats，不增加方案。',outline:'按起止章分成少数阶段'}
  return {task_id:'child-task',source,submission,inputs:[{id:'analysis',artifact:{summary:'未核实许可'}}]}
}
const prior={evidence:[{check:2,chapter:1,paragraph:2,quote:'据说驿卒曾获许可。'}]}
function request(receipt,repair){
  const call=refinementRequest({sessionId:'same-child'},receipt,repair)
  assert.equal(call.sessionId,'same-child')
  assert.deepEqual(call.tools,[])
  return {data:JSON.parse(call.messages[0].content[0].text),system:call.system}
}

test('an authored continuation keeps the full source and risks, without repeating a superseded candidate',()=>{
  const receipt=fixture(),frozen=structuredClone(receipt)
  const {data,system}=request(receipt)
  assert.deepEqual(receipt,frozen)
  assert.deepEqual(data.source.plan,receipt.source.plan)
  assert.deepEqual(data.submission.checks,receipt.submission.checks)
  assert.deepEqual(data.submission.prose,receipt.submission.prose)
  assert.deepEqual(data.inputs,receipt.inputs)
  for(const field of ['chapters','records','characterHistory'])assert.deepEqual(data.source[field],receipt.source[field])
  const {arcs,chapters,...header}=receipt.source.narrative.priorPlan
  assert.deepEqual(data.source.narrative,{...receipt.source.narrative,priorPlan:{...header,archivedCounts:{arcs:1,chapters:1}}})
  assert.doesNotMatch(JSON.stringify(data),/旧案弃船|把货样留在仓库|previous 仅为参考|分成少数阶段|将不同阶段写成 beats/)
  assert.match(data.submission.note,/作者/)
  assert.match(system,/取消/)
  assert.match(system,/前文|既有/)
  assert.match(system,/传闻/)
  assert.match(system,/动机|阻力|代价/)
  assert.match(system,/取得与交接/)
  assert.match(system,/情节\|S1\|原题\|<[^|>\n]+>\n/u)
  assert.deepEqual(request(receipt,{reason:'重交',previous:'未完成'}).data.source,data.source)
})

test('a clicked choice, an incomplete scope or a malformed handoff never hides old details or fixes titles',()=>{
  for(const mutate of [
    p=>{p.previous.authored=false},p=>{p.previous.selected='other'},p=>{p.contract.cards.to++},
    p=>{p.contract.cards.total--},p=>{p.previous.alternatives[0].beats=[beats[0],beats[1].replace('6','7')]},
    p=>{p.previous.alternatives[0].beats=[beats[0],beats[1].replace('6','5')]},
    p=>{p.previous.alternatives[0].beats=[beats[0].replace('3','4'),beats[1]]},
    p=>{p.previous.alternatives[0].beats=[beats[0],beats[1].replace('10','9')]},
    p=>{p.previous.alternatives[0].beats=['第3—10章 夜渡：送货。']}
  ]){
    const receipt=fixture()
    mutate(receipt.source.plan)
    assert.deepEqual(request(receipt).data,receipt)
    assert.throws(()=>parseRefinement(draft(),receipt.source,prior))
  }
})

test('existing or untraceable plans and explicitly requested reference material stay available',()=>{
  for(const patch of [{approval:'approved'},{approval:'confirmed'},{approval:null},{from:4},{sha256:''},
    {arcs:[{from:3,to:11,title:'旧案弃船',warning:'原件已损坏'}]}]){
    const receipt=fixture(),old=receipt.source.narrative.priorPlan
    Object.assign(old,patch)
    assert.deepEqual(request(receipt).data.source.narrative.priorPlan,old)
  }
  for(const retain of [
    s=>{s.plan.previous.brief='参考旧提案的章节安排'},
    s=>{s.brief='沿用原先的章卡，再补前因。'},
    s=>{s.plan.previous.alternatives[0].premise='沿用上次的方案。'},
    s=>{s.plan.previous.alternatives[0].beats=[beats[0],beats[1]+'保留旧版分段。']},
    s=>{s.plan.previous.alternatives[0].tradeoffs=['与已有规划对照']},
    s=>{s.plan.previous.brief='按之前定的章卡继续'},
    s=>{s.plan.previous.brief='继续按照工作板上的安排'},
    s=>{s.plan.previous.brief='沿用上次的，再增加一个结尾。'},
    s=>{s.plan.previous.brief='继续按 prior.md 展开'}
  ]){
    const receipt=fixture()
    retain(receipt.source)
    assert.deepEqual(request(receipt).data.source.narrative,receipt.source.narrative)
  }
})

test('a reference to existing prose is not a request to resurrect a superseded outline',()=>{
  for(const brief of ['承接第2章，参考第1章的灯号。','对照前文人物，接续这段正文。','参考正文。补足因果。']){
    const receipt=fixture()
    receipt.source.plan.previous.brief=receipt.source.brief=brief
    const {data}=request(receipt)
    assert.equal(data.source.brief,brief)
    assert.equal(data.source.narrative.priorPlan.chapters,undefined)
    assert.deepEqual(data.source.chapters,receipt.source.chapters)
  }
})

test('only the server supplies unambiguous author headings, leaving every original member turn intact',()=>{
  for(const [rows,titles,progress] of [[beats,['夜渡','归途'],turns],
    [['第3章至第5章 失联: 观测站停止回应。','第6章到第10章 回声：调查队收到延迟信号。'],['失联','回声'],
      ['雪崩压坏天线，备用电池只够再发一次报文。','调查队对照时间戳，决定冒险进山寻找发报人。']],
    [['第3章 寒潮：暖炉熄灭。','第4—10章 冰下暗流：冰面浮出气泡。'],['寒潮','冰下暗流'],
      ['夜里供暖中断，巡查员冒险去河边取燃料。','气泡画出一道弧线，巡查员放弃横渡，绕过薄冰。']],
    [['第3—5章 站台上的人：旅客被风雪困在车站。','第6—10章 一个过路的旅客：陌生人前来问路。'],
      ['站台上的人','一个过路的旅客'],['风雪封路，旅客排队领取热水。','陌生人问起早已拆除的旅馆，引起站长警觉。']]]){
    const {source}=fixture(rows)
    const original=draft('情节|S1|原题|'+progress[0],'情节|S2|原题|'+progress[1])
    for(const text of [original,original.replaceAll('|原题|','|另拟题目|'),original.replace('S1',rows===beats?'3-5':'S1')]){
      const {sections,artifact}=parseRefinement(text,source,prior)
      assert.deepEqual(sections.map(s=>s.title),titles)
      assert.deepEqual(sections.map(s=>s.summary),progress)
      assert.deepEqual(artifact.alternatives[0].beats,sections.map(s=>'第 '+s.from+'—'+s.to+' 章 · '+s.title+'。'+s.summary))
      assert.deepEqual(source.plan.previous.alternatives[0].beats,rows)
      assert.deepEqual(artifact.evidence,[{check:1,chapter:1,paragraph:1,quote:'午时退潮。'}])
      assert.deepEqual(artifact.open_questions,['第 2 项 · 传闻没有得到证实。'])
      validateArtifact('planning',artifact,source,1)
    }
  }
})

test('dialogue, address, roles, ordinary sentences and ambiguous headings stay under member control',()=>{
  for(const line of ['夜渡。','上岸后才发现：货样湿透了。','船工说：带上缆绳。','掌柜：先验货。',
    '船长：守好货舱。','守卫：来者止步。','母亲：路上小心。','柳岸：河面起雾。','闻钟：不宜开船。',
    '问路：“哪条路最近？”','青石：我来试试。','原来如此：货物是假的！','本段目标：确认来意。',
    '云中：路线不对。','值班经理：所有人回到岗位。','船夫：明早出发。','她忽然明白：票已过期。',
    '掌柜夫人：货物已到店里。','老船长：水位不够。','副队长：天黑之前到营地。',
    '验货，还是返航：结果待定。','未定：','归途：守在桥边。']){
    const {source}=fixture(['第3—5章 '+line,beats[1]])
    const text=draft('情节|S1|成员构思|'+turns[0],'情节|S2|另一段|'+turns[1])
    assert.equal(parseRefinement(text,source,prior).sections[0].title,'成员构思',line)
    assert.match(request(fixture(['第3—5章 '+line,beats[1]])).system,/情节\|S1\|<独立情节名>/u,line)
  }
})

test('bound sections remain immutable during citation repair and cannot excuse wrong references or missing turns',()=>{
  const receipt=fixture(),{source}=receipt
  const bad=draft().replace('依据|1|1|1','依据|1|1|9')
  assert.throws(()=>parseRefinement(bad,source,prior))
  const repair=correctionFor(bad,source,prior,'段号不符',()=>{})
  assert.deepEqual(repair.only,[1])
  assert.throws(()=>correctedText('情节|S1|另一条路\n依据|1|1|1\n交稿',repair))
  const fixed=correctedText('依据|1|1|1\n交稿',repair)
  assert.deepEqual(parseRefinement(fixed,source,prior),parseRefinement(draft(),source,prior))
  for(const text of [draft().replace('S1','S2'),draft().replace('S2','6-9'),draft().replace(turns[0],''),
    draft().replace('|'+turns[0],''),draft().replace('情节|S1|原题|'+turns[0]+'\n',''),draft().replace('依据|1|1|1','依据|1|3|1')]){
    assert.throws(()=>parseRefinement(text,source,prior))
  }
  const falseQuote=parseRefinement(draft().replace('依据|1|1|1','依据|1|1|1|驿卒已获准'),source,prior)
  assert.throws(()=>validateArtifact('planning',falseQuote.artifact,source,1))
})

test('an untitled section still gets an original name between two parallel author headings',()=>{
  const receipt=fixture([beats[0],'第6章 驿卒在城外验货。','第7—10章 入城：守卫拒绝放行。'])
  const {system}=request(receipt)
  assert.match(system,/情节\|S1\|原题\|/)
  assert.match(system,/情节\|S2\|<独立情节名>\|/)
  assert.match(system,/情节\|S3\|原题\|/)
  const text=draft().replace('S2|原题','S2|复秤').replace('依据|','情节|S3|原题|货单失效，城门紧闭。\n依据|')
  const {sections}=parseRefinement(text,receipt.source,prior)
  assert.deepEqual(sections.map(s=>s.title),['夜渡','复秤','入城'])
})

test('a restored closure keeps the member’s original wording and the full source, even if a title was changed',()=>{
  const receipt=fixture(),{source}=receipt
  const proposed=draft('情节|S1|成员另题|'+turns[0])
  const repair=correctionFor(proposed.slice(0,-3),source,prior,'缺少交稿',()=>{})
  assert.ok(repair.finalize)
  repair.restored=true
  const {data}=request(receipt,repair)
  assert.deepEqual(data.source,source)
  assert.match(data.previous[1],/成员另题/)
  assert.equal(correctedText('交稿',repair),proposed)
  assert.throws(()=>correctedText(proposed.replace('成员另题','改名'),repair))
  const {sections}=parseRefinement(proposed,source,prior)
  assert.equal(sections[0].title,'夜渡')
  assert.equal(sections[0].summary,turns[0])
})

test('Main keeps prior source evidence and only gets an archival header for a complete authored replacement',()=>{
  const {source}=fixture(),before=structuredClone(source)
  const basis=planningBasis(source,prior)
  assert.deepEqual(source,before)
  assert.deepEqual(basis.narrative,before.narrative)
  assert.equal(basis.checks.length,2)
  assert.equal(basis.checks[1].citations[0].quote,prior.evidence[0].quote)
  assert.deepEqual(basis.archivedPrior,{
    from:3,to:11,file:'prior.md',sha256:'old-sha',approval:'candidate',archivedCounts:{arcs:1,chapters:1}
  })
  for(const change of [s=>{s.plan.previous.authored=false},
    s=>{s.plan.previous.brief='请参考原计划安排'},
    s=>{s.plan.previous.alternatives[0].beats.shift()},
    s=>{s.narrative.priorPlan.approval='approved'}]){
    const copy=structuredClone(source)
    change(copy)
    assert.equal(Object.hasOwn(planningBasis(copy,prior),'archivedPrior'),false)
  }
})

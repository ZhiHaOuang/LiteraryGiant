import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard,updateSchema} from '../src/board.js'
import {authoredSelection,bindOpening,planningContract} from '../src/planning-contract.js'
import {stageBatch,stageEdits,validateOutline,batchRequest} from '../src/planning-batches.js'
import {planAnchors,comparePlan} from '../src/planning-drift.js'
import {assessPlanning} from '../src/planning-outcome.js'
import {renderChapterReply} from '../src/chapter-work.js'

const cards={from:11,to:20,total:10}
const sections=[{from:11,to:14,title:'城门',summary:'遇到守门人'},{from:15,to:20,title:'夜航',summary:'寻渡船'}]
const outline=validateOutline(sections,cards)
const make=(from,n)=>({from,chapters:Array.from({length:n},(_,i)=>({title:'桥'+(from+i),note:'桥头没有人。'}))})
const chosen=beats=>({basis:{previous:{selected:'b',alternatives:[{id:'a',beats:['第11章回城']},{id:'b',beats}]}},
  artifact:{alternatives:[{id:'c',beats:['第11章新规划']}]}})
const board=notes=>({beats:[{id:'beat',title:'渡口',chapters:notes.map((note,i)=>({id:'c'+i,number:i+11,title:'渡口'+i,note}))}],tasks:[]})

test('a card span can be declared independently of a title or counted only from a verified continuation',()=>{
  const intent={brief:'规划第 10 章之后的内容',prepared:{after:10},optionCount:1}
  const proposal={optionCount:1,checks:[],stepKinds:['outline','cards']}
  const goal=(title,overrides={},source=intent)=>planningContract(source,['分段',title],{...proposal,...overrides}).cards
  assert.equal(goal('拟章卡'),undefined)
  assert.deepEqual(goal('按情节拟卡',{cardRange:{from:11,to:20}}),cards)
  for(const title of ['写出十章','写入 10 张章卡','拟定10章细纲'])assert.deepEqual(goal(title),cards)
  assert.deepEqual(goal('暂拟三十章'),{from:11,to:40,total:30})
  assert.deepEqual(goal('暂拟三十章',{}, {...intent,prepared:null}),{total:30})
  assert.deepEqual(goal('暂拟三十章',{}, {...intent,brief:'规划第10章之后的内容，写出十章'}),cards)
  assert.deepEqual(goal('暂拟三十章',{cardRange:{from:11,to:40}},{...intent,resume:{optionId:'b',assignment:{cards}}}),cards)
  for(const cardRange of [{from:11,to:131},{from:14,to:11},{from:0,to:1},{from:11,to:12,total:2}])
    assert.throws(()=>goal('拟卡',{cardRange}))
})

test('story boundaries cover the entire scope once and only allow one long plot on explicit request',()=>{
  const only=[{...sections[0],to:20}]
  assert.throws(()=>validateOutline(only,cards,'规划下一段'),/并成一个情节/)
  assert.deepEqual(validateOutline(only,cards,'请只写一个情节'),only)
  for(const change of [{from:14},{from:16},{to:19},{to:21},{from:'15'},{title:'城门'},{summary:' '},{status:'done'}]){
    assert.throws(()=>validateOutline([sections[0],{...sections[1],...change}],cards),JSON.stringify(change))
  }
  assert.throws(()=>validateOutline([{...sections[0],to:51},{...sections[1],from:52,to:54}],{from:11,to:54,total:44}),/40/)
})

test('a transfer page can cross plots, and a plot can cross pages and survive a correction',()=>{
  const work={step:1,contract:{cards},batchMode:true,planning:{brief:'写章卡'}}
  const b=emptyBoard(),tool={parameters:updateSchema}
  assert.deepEqual(batchRequest(tool,work).tool.parameters.required,['revision','outline'])
  assert.throws(()=>stageBatch(work,b,make(11,6)),/跨章/)
  work.outline=outline
  work.outlineStep=1
  assert.throws(()=>stageBatch(work,b,make(11,6)),/单独/)
  work.step++
  const fields=batchRequest(tool,work).tool.parameters.properties.batch.properties.chapters.items.properties
  assert.deepEqual(Object.keys(fields),['number','title','note'])
  const first=stageBatch(work,b,make(11,6))
  assert.deepEqual(first.draft.beats.map(s=>s.chapters.length),[4,2])
  work.step++
  const bad=make(17,4)
  bad.chapters[2].plot='其他情节'
  assert.throws(()=>stageBatch(work,b,bad),/第 19 章/)
  assert.equal(work.staged.rows.length,6)
  const last=stageBatch(work,b,make(17,4))
  assert.deepEqual(last.draft.beats.map(s=>s.chapters.length),[4,6])
  work.step++
  work.pending={id:'review'}
  const fix=make(11,6)
  fix.chapters[4].note='登船。'
  assert.throws(()=>stageBatch(work,b,fix),/重交/)
  work.pending=null
  work.edit={numbers:[15]}
  const revised=stageEdits(work,b,[{number:15,note:fix.chapters[4].note}])
  assert.equal(revised.draft.beats[1].chapters[0].note,'登船。')
  assert.deepEqual(revised.draft.beats.map(s=>s.note),sections.map(s=>s.summary))
  assert.deepEqual(revised.draft.beats[1].chapters.slice(2),last.draft.beats[1].chapters.slice(2))
  assert.deepEqual(b,emptyBoard())
})

test('numbered commitments come only from the original selection, not evidence, conditions, or a later refinement',()=>{
  const anchors=planAnchors(chosen(['条件：第11章接第10章结果。','若第11章遇雨，暂缓。','第10章之后续写',
    '章节卡：11章守卫点灯；第十二章：检查船票；13—15章夜航入城。','第11章守卫点灯']))
  assert.deepEqual(anchors,[{from:11,to:11,expected:'守卫点灯'},{from:12,to:12,expected:'检查船票'},{from:13,to:15,expected:'夜航入城'}])
  assert.deepEqual(planAnchors({artifact:chosen([]).artifact}),[])
  assert.equal(comparePlan([],board([])),undefined)
})

test('matching a name in several other chapters does not prove a move, and a concept may be paraphrased',()=>{
  const anchors=planAnchors(chosen(['11章有灯；12章恒安定缓兵计；13章明月水流试验；14章吴知远再登场']))
  const story=board(['有灯。吴知远定下了缓兵计。','恒安要修渡船。','明月在岸上观察水流的速度，试验还要再做一次。','列队点名。','恒安定下了新规，吴知远离城。'])
  const r=comparePlan(anchors,story)
  assert.equal(r.total,4)
  assert.equal(r.exact,1)
  assert.equal(r.similar,1)
  assert.deepEqual(r.findings.map(x=>[x.from,x.kind,x.chapter]),[[12,'moved',11],[14,'check',undefined]])
  assert.equal(comparePlan(planAnchors(chosen(['第11章公开密信'])),board(['决定暂不公开密信。'])).findings[0].kind,'check')
})

test('a source note, a conditional reference and a negated action do not cover an event',()=>{
  const checks=planAnchors(chosen(['第11章：公开信件；第12章：陈河不透露密道；第13章：到达港口。']))
  const draft=board(['【章内事件】藏起信件【依据】原定公开信件。','陈河透露密道。','到达港口。'])
  assert.equal(checks.length,3)
  assert.deepEqual(comparePlan(checks,draft).findings.map(f=>f.from),[11,12])
})

test('the same plot goal in a different chapter range stays visible as a possible change',()=>{
  const original=planAnchors(chosen(['第11—12章：渡口试探']))
  const draft=board(['等船。','问话。','动身。'])
  draft.beats[0].title='渡口试探'
  const [item]=comparePlan(original,draft).findings
  assert.equal(item.kind,'range')
  assert.equal(item.actualTo,13)
  draft.beats[0].chapters.pop()
  assert.equal(comparePlan(original,draft).exact,1)
})

test('an omitted chapter, a moved event and an uncorrected draft cannot turn green from an unrelated review',()=>{
  const anchors=planAnchors(chosen(['第11章传递密信','第13章夜航进城']))
  const draft=board(['船到桥下。','传递密信。'])
  const comparison=comparePlan(anchors,draft)
  assert.deepEqual(comparison.findings.map(d=>d.kind),['moved','missing'])
  const work={contract:{optionCount:1,checks:[],deliverables:[{kind:'cards'}]},candidate:{metrics:{received:1,checked:0}},pending:{comparison}}
  const result=story=>assessPlanning(work,[{title:'章卡',status:'done'}],emptyBoard(),story)
  const {steps,outcome}=result(draft)
  assert.equal(steps[0].status,'partial')
  assert.equal(outcome.status,'partial')
  const reply=renderChapterReply({revision:2,board:draft},emptyBoard(),'等到天亮',outcome)
  assert.match(reply,/第 11 章原定「传递密信」 · 疑似移至第 12 章/)
  assert.match(reply,/第 13 章原定「夜航进城」 · 缺少对应章卡/)
  const revised=board(['传递密信。','船到桥下。','夜航进城。'])
  work.pending={comparison:comparePlan(anchors,revised)}
  assert.equal(result(revised).outcome.status,'done')
  assert.equal(result(revised).outcome.comparison.findings.length,0)
  assert.equal(comparison.findings.length,2)
})

test('clicking a numbered proposal preserves its span unless the author specified another one',()=>{
  const prepared={after:10,selection:{id:'b',beats:['第11—14章：藏信','第15—18章：开船']}}
  const plan=brief=>planningContract({optionCount:1,prepared,resume:{optionId:'b',assignment:{brief,cards,checks:[]}}},['分段','拟卡']).cards
  assert.deepEqual(plan('规划一下10章之后的内容'),{from:11,to:18,total:8})
  assert.deepEqual(plan('请规划第11—20章'),cards)
  assert.deepEqual(plan('请规划第十一章到第二十章'),cards)
  assert.deepEqual(plan('写出十章'),cards)
  prepared.selection.beats[1]='第16—18章：开船'
  assert.deepEqual(plan('规划后续'),cards)
})

test('a longer selected plan supersedes the old whole range on public labels and member steps',()=>{
  const selection=authoredSelection('选用方案《潮汐》\n前提：封渡口。\n第11—18章 渡船先行。\n第19—23章 复查通行证。',10)
  const checks=['核实第11—20章是否出现该人']
  const planning={optionCount:1,prepared:{after:10,selection},
    resume:{optionId:selection.id,assignment:{brief:'规划第十章之后的内容',cards,checks}}}
  const args={summary:'分批拟卡第11—20章',titles:[checks[0],'细化11—20章的分段与转折','写入第十一至二十章章节卡'],
    contract:{optionCount:1,selection:'refine',cardRange:{from:11,to:23},checks,stepKinds:['evidence','outline','cards']}}
  const original=structuredClone({planning,args})
  const result=bindOpening(args,planning)
  assert.equal(result.summary,'分批拟卡第11—23章')
  assert.deepEqual(result.titles,[checks[0],'细化第11—23章的分段与转折','写入第11—23章章节卡'])
  const next=planningContract(planning,result.titles,result.contract)
  assert.deepEqual(next.cards,{from:11,to:23,total:13})
  assert.deepEqual(next.checks,checks)
  assert.deepEqual(next.deliverables.map(d=>d.title),result.titles)
  assert.deepEqual({planning,args},original)
})

test('the previous scope may still be a real scene, a local batch or quoted text',()=>{
  const selection={id:'b',beats:['第11—20章：送信','第21—23章：渡河']}
  const planning={optionCount:1,prepared:{after:10,selection},
    resume:{optionId:'b',assignment:{brief:'规划后续',cards,checks:[]}}}
  const contract={optionCount:1,stepKinds:['outline','cards'],checks:[],cardRange:{from:11,to:23}}
  for(const label of ['写入第11—18章章卡','首批写入第11—20章章卡','细化第11—20章的告别场景',
    '分段安排第11—20章章卡，再写第21—23章','第11—20章章卡先交，其他稍后','重点核对第11—20章章卡',
    '先完成第11—20章的章卡','“旧案，写入第11—20章章卡”','第11—20章的章卡不能透露叔父身份',
    '分段规划第11—20章和第21—23章','原话“写入第11—20章章卡”','第11—20章商议船费，随后分批拟卡']){
    const args={summary:label,titles:[label,'写入第11—23章章卡'],contract}
    const result=bindOpening(args,planning)
    assert.equal(result.summary,label)
    assert.deepEqual(result.titles,args.titles)
  }
  for(const label of ['第11—20章分批拟卡','写入第11—20章全部章节卡','列出第11—20章的总体安排']){
    const result=bindOpening({summary:label,titles:['分段',label],contract},planning)
    assert.equal(result.summary,label.replace('11—20','11—23'))
    assert.equal(result.titles.at(-1),result.summary)
  }
})

test('match assignments by actor and object, not by list order, and preserve disagreement over the same topic',()=>{
  const same=(expected,note)=>comparePlan([{from:11,to:11,expected}],board([note])).findings.length===0
  const jobs='秋生、陈雨、阿齐分别负责绘制海图、保鲜干粮、模仿船长的说话声'
  assert.ok(same(jobs,'陈雨负责保存干粮，阿齐模仿船长的口音，秋生重画海图。'))
  assert.ok(!same(jobs,'陈雨负责绘制海图，阿齐模仿船长的口音，秋生保存干粮。'))
  assert.ok(!same(jobs,'秋生描绘海图，陈雨拒绝保存干粮，阿齐模仿船长的口音。'))
  const topic='阿雪与小渔就船员的安置以及是否参与航行产生分歧'
  assert.ok(same(topic,'小渔和阿雪为船员的安置、让不让他们参与航行而争论。'))
  assert.ok(!same(topic,'小渔和阿雪对船员的安置、参与航行已没有分歧。'))
  assert.ok(!same(topic,'小渔与阿雪承认在学费和伙食上产生分歧。'))
})

test('compact numbered scenes define the selected span, diagnostics do not force a full page retry',()=>{
 const selected=beats=>planningContract({optionCount:1,prepared:{after:10,selection:{id:'b',beats}},
   resume:{optionId:'b',assignment:{cards,checks:[],brief:'规划第十章之后的内容'}}},['分段','拟卡']).cards
 for(const beats of [['第11章试灯；第12章渡河；第13章登岸。'],['第十一章试灯','第十二章渡河','第十三章登岸'],
    ['第11—12章：第11章试灯；第12章渡河。','第13章登岸。']])
   assert.deepEqual(selected(beats),{from:11,to:13,total:3})
 for(const beats of [['第11章试灯；第13章登岸'],['第十一章之后的安排'],['第11章登岸','第12章以前藏船']])
   assert.deepEqual(selected(beats),cards)
 const w={step:1,contract:{cards},outline}
 const x=make(11,6)
 for(const unsupported of [{check:{verified:true}},{check:'x'.repeat(1001)},{verification:{check:'通过'}},{approved:true}])
   assert.throws(()=>stageBatch(w,emptyBoard(),{...x,...unsupported}))
 const page=stageBatch(w,emptyBoard(),{...x,check:'本批没有发现矛盾。'})
 assert.equal(page.count,6)
 assert.equal(page.next.from,17)
 assert.ok(!JSON.stringify(page.draft).includes('本批没有'))
 assert.equal(w.pending,undefined)
})

test('opposite actions and reversed transfers outrank word overlap, without negating the next clause',()=>{
  const differences=(expected,note)=>comparePlan([{from:11,to:11,expected}],board([note])).findings
  for(const [expected,actual] of [
    ['吕明把账单交给丁叔保管','丁叔把账单交给吕明保管。'],
    ['信使兑现承诺放走门外的俘虏','信使并未兑现承诺放走门外的俘虏。'],
    ['阿离公开告知村民矿洞的真相','阿离没有公开告知村民矿洞的真相。'],
    ['守卫按约定公开船队撤离的真实原因','守卫按约定暂时不公开船队撤离的真实原因。'],
    ['守卫决定不告诉信使铁箱里藏着的秘密','守卫决定告诉信使铁箱里藏着的秘密。'],
    ['读者终于知道门后的人就是失踪的父亲','读者仍不知道门后的人就是失踪的父亲。'],
    ['读者终于知道门后的人就是失踪的父亲','读者终于知道门后的人不是失踪的父亲。']
  ])assert.equal(differences(expected,actual)[0]?.explicit,true,actual)
  assert.deepEqual(differences('守卫公开密信','守卫不再犹豫，守卫公开密信。'),[])
  assert.equal(differences('秋生、陈雨分别负责绘制海图、保存干粮','陈雨妥善存放食物，秋生重绘航线图。')[0].explicit,undefined)
})

test('member source checks cover summaries and gaps without editing original evidence',()=>{
  const prepared={recent:[5,6,8],missing:[7,9,10]}
  const inputs=['摘要|第7—10章缺正文，渡船动向不明','情节|S1|门外|守卫去追人',
    '待核|2|第7至10章缺失，渡船可能未回','依据|1|5|1|老赵说第8章缺失','交稿']
  assert.throws(()=>validateOutline(sections,cards,'',prepared,inputs),err=>{
    assert.deepEqual(err.coverageProposals,[{line:1,adjusted:'摘要|第7、9、10章缺正文，渡船动向不明'},
      {line:3,adjusted:'待核|2|第7、9、10章缺失，渡船可能未回'}])
    return true
  })
  for(const line of ['摘要|第8章缺失','待核|2|第4—10章缺正文']){
    assert.throws(()=>validateOutline(sections,cards,'',prepared,[line]),e=>!e.coverageProposals&&/已读取/.test(e.message))
  }
  assert.deepEqual(validateOutline(sections,cards,'',prepared,['待核|第7、9、10章缺失','依据|1|5|1|第8章缺失']),sections)
})

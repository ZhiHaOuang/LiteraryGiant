import test from 'node:test'
import assert from 'node:assert/strict'
import {chapterPlanInput} from '../src/opening-plan.js'
import {focusedChapter,planningRequest,newPlanningChoices,linkedPlanningChoice,planningChoiceSource} from '../src/planning-request.js'

test('only new planning questions trigger another handoff, including an unnumbered decision',()=>{
 const existing={id:'old',kind:'author_review',title:'审核第 1 章吗？',status:'waiting'}
 const next={id:'letter',kind:'author_review',title:'公开信件吗？',status:'waiting'}
 const board={tasks:[existing,next]}
 const plannedChoices=newPlanningChoices({tasks:[existing]},board)
 const history=[{key:'written:1',plannedChoices,linkedAfter:100},{key:'written:3',plannedChoices:[],linkedAfter:200}]
 assert.equal(planningChoiceSource(history,board,next.id,next.title).linkedAfter,100)
 assert.equal(planningChoiceSource(history,board,existing.id,existing.title),undefined)
 assert.equal(linkedPlanningChoice(history,board,next.id,next.title),true)
 assert.equal(linkedPlanningChoice(history,board,existing.id,existing.title),false)
 assert.equal(linkedPlanningChoice(history,{tasks:[existing]},next.id,next.title),false)
 assert.equal(linkedPlanningChoice(history,board,next.id,'公开信件的内容吗？'),false)
})

const ask=text=>{
 const messages=[{id:'m',source:{kind:'user'},content:[{type:'text',text}]}]
 return planningRequest(messages,chapterPlanInput(messages))
}
test('short planning instructions and book-level outlines are actionable within a registered book',()=>{
 for(const text of ['帮我规划一下','给我规划一下后面的内容','请做个规划','帮我把第一卷分成20章',
  '为这本书做个整体规划','我想做一个新书的规划','我需要给这部小说做一下整体规划','让规划来写一个方案',
  '帮我规划下一章，不要安排创作Agent','不要 Main 自己做，交给规划 Agent 规划下一章',
  '根据第 2 章规划第 3 章','先看看第3章的设定，再规划第4章']){
  assert.equal(ask(text)?.optionCount,1,text)
 }
 assert.equal(ask('先分析第1到3章，再做个规划')?.analysisFirst,true)
})
test('inspecting an existing plan or using it to write prose does not start an opening plan or a handoff',()=>{
 for(const text of ['先看一下第3章的规划','你觉得第3章的规划有问题吗？','第3章的规划合理吗？',
  '别改原有规划，先说第3章的问题','暂时不做规划，只分析第3章','先不改第3章的规划，只审读',
  '按照目前的规划写第3章正文','依据之前的规划给我写第三章','按第 3 章的章纲展开写正文',
  '不做规划，只分析第三章的合理性','不涉及小说，帮我安排一个后续会议','请列出已有的第3章规划']){
  assert.equal(ask(text),null,text)
  assert.equal(chapterPlanInput([{id:'m',source:{kind:'user'},content:[{type:'text',text}]}]),null,text)
 }
})
test('new assignments route to the planner, even when a decision is reserved',()=>{
 for(const text of ['在100章之后的内容，帮我做一个规划','规划一下前后章节的内容',
  '帮我把渡口相遇规划成三章。第 3 章是否公开信件留给我决定。','请帮我规划下一章','规划第 101–110 章的内容',
  '按目前的设定规划后面三个场景。','请让规划 Agent 想一想这次相遇。','帮我构思一下人物弧光','把这段剧情拆成四章',
  '先分析一下，再规划下一章','请给我一份后续剧情大纲','请调整已有的第 3 章章卡。','Plan the next chapter']){
  assert.equal(ask(text)?.optionCount,1,text)
 }
 assert.equal(ask('为下一幕设计两种不同的情节走向').optionCount,2)
 assert.equal(ask('规划下一章，给出三个方案').optionCount,3)
 assert.equal(ask('为这个场景规划三章').optionCount,1)
})
test('mentions, quotations, existing-plan reviews, nonliterary plans and waivers do not dispatch',()=>{
 for(const text of ['总结101章内容，向我说明整体规划','帮我分析一下第100章合理不合理','解释一下第 3 章的安排',
  '说说你之前为什么重新规划了第3章','你觉得这份情节规划怎么样？','不要改章卡，只说说第 3 章的问题',
  '请总结“规划一下前后章节的内容”这句话','> 请帮我规划接下来的剧情','这是原句：\n~~~\n请规划第二章\n~~~',
  '规划一下代码仓库的目录','规划一下明天的会议','帮我规划写作日程','给我改一个错别字',
  '这一段由 Main 自己规划，不用其他成员','别派子 Agent，帮我规划下一章','暂时不要安排剧情，只列问题',
  '只让你规划下一章','请先不要让规划成员参与，帮我安排下一章','不要调用子智能体，规划一下接下来的情节',
  '不要做任何规划，只改第3章的用词','只需要解释一段话','【作者答复 unrelated】\n角色要改名吗？\n决定：暂不公开']){
  assert.equal(ask(text),null,text)
 }
 assert.equal(planningRequest([{id:'a',source:{kind:'runtime-context'},content:[{type:'text',text:'规划下一章'}]}]),null)
 assert.equal(planningRequest([{id:'b',source:{kind:'user'},content:[{type:'image'}]}]),null)
})

test('only an explicit single-card revision narrows authoring to one existing card',()=>{
 const at=text=>focusedChapter([{source:{kind:'user'},id:'a',content:[{type:'text',text}]}])
 for(const q of ['请只改第 102 章，别碰其他几章。','只把第一百零二章改成深夜登船。','只改第102章，其他内容不要改。','请修改一下第102章，其他不要改。','调整第102章的章卡，别提港口。','仅调整102章，改在夜里抵达。', '只调整第102章，保持第103章不动。','参考第101章结尾，只改第102章，呼应第103章。','请把第102章的章卡改成夜色。','不要改第101章，只调整第102章。'])
   assert.equal(at(q),102,q)
 for(const q of ['分析一下第102章的章卡','调整第102章之后的章卡','请调整第102—108章','只改第102章和第103章','只改第102章与103章','不要把第102章的章卡改了','第102章章卡不用改','不要修改第102章的章卡','只改第102章正文','“只改第102章”，这样说对吗？','我只改第102章为什么还要重做其他的？'])
   assert.equal(at(q),undefined,q)
})

test('a card suffix is scoped even when the author separately protects the manuscript',()=>{
 const at=text=>focusedChapter([{source:{kind:'user'},id:'a',content:[{type:'text',text}]}])
 for(const text of [
  '只在第103章章卡末尾新增一条写作提醒：保留沉默。',
  '在第103章的章卡末尾追加一句写作提醒，其他章都不改。',
  '请给第103章章卡最后加一条写作提醒。',
  '第103章的章卡说明末尾另起一行添加「写作提醒：让动作收尾」。正文保持不变。',
  '只修改第103章章卡末尾，不改正文，其他章节也不要动。',
  '请不要改正文，只在第一百零三章的章卡末尾补一句写作提醒。'
 ])assert.equal(at(text),103,text)
 for(const text of [
  '只在第103章末尾新增一条写作提醒。','在第103章正文末尾追加一句。',
  '在第103章的章卡末尾加一句，接着续写正文。','不改正文，在第103章和第104章的章卡末尾加一句。',
  '第101—103章章卡末尾新增写作提醒。','在第103章章卡末尾新增角色会更好吗？',
  '不要在第103章章卡末尾新增写作提醒。','“只在第103章章卡末尾新增一条写作提醒。”',
  '第103章章卡末尾新增了一条写作提醒。','在第103章章卡末尾新增一条，同时修改其他章卡。',
  '第103章章卡末尾增加一句并修改其他章卡。','第103章章卡末尾新增一句，接着续写第一段。',
  '第103章章卡末尾补充了一条写作提醒。','只改第103章的章卡，不改正文，然后调整其他章卡。'
 ])assert.equal(at(text),undefined,text)
})

test('an explicit new chapter can refer to existing records in a later clause',()=>{
 for(const q of ['接着第八章，规划第九章。港务长的权力按已有的环境档案处理。','规划下一章，依照目前的人物资料决定谁守桥。'])
  assert.equal(ask(q)?.brief,q)
 for(const q of ['查看第九章规划，按已有的环境档案核实。','按原来的章卡写第九章正文，参考已有资料。','先不要规划下一章，按已有的情节档案解释。','规划第九章，按已有的环境档案处理，合理吗？','按已有的环境档案分析第九章的规划。'])
  assert.equal(ask(q),null,q)
})

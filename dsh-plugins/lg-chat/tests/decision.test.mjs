import test from 'node:test'
import assert from 'node:assert/strict'
import {authorMessage,decisionView,isCurrentDecision} from '../src/decision.js'
import {validateBoard,boardSchema,emptyBoard,withPlotFields} from '../src/board.js'
import {foldEvent,initialView,restoreQuestionNotes} from '../src/conversation.js'
import {authorRuns} from '../src/activity.js'

test('old assistant decisions show one topic, keep the original explanation and accept compact or historical receipts',()=>{
 const raw='提莉是不是女巫：我建议“不是”，保留她的政治身份；若设定为女巫，需要重写后续。'
 const v=initialView()
 foldEvent(v,{seq:7,type:'assistant/message',data:{message:{role:'assistant',content:[{type:'text',text:'需要作者拍板的两件事\n1. '+raw+'\n2. 本卷终点：建议停在初遇，不称王；若称王则需改写。'}]}}})
 const [q,second]=v.questions
 assert.deepEqual(decisionView(q),{title:'提莉是不是女巫',details:raw.split('：')[1],choices:['是女巫','不是女巫']})
 assert.deepEqual(decisionView(second).choices,['停在初遇，不称王','不采用此建议'])
 const user=text=>({seq:8,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})
 foldEvent(v,user(authorMessage(q,'不是女巫')))
 assert.equal(authorRuns([],v).find(r=>r.id===q.id).answer,'不是女巫')
 assert.equal(authorRuns([],v).find(r=>r.id===second.id).needsReply,true)
 foldEvent(v,user('【作者答复 '+second.id+'】\n'+second.title+'\n决定：采用'))
 assert.equal(authorRuns([],v).find(r=>r.id===second.id).answer,'采用')
})

test('asking for options does not record an author decision or invent story alternatives',()=>{
 const v=initialView(),q={id:'flight',title:'她怎样离开',note:'',status:'waiting',seq:1}
 v.questions=[q]
 assert.deepEqual(decisionView(q).choices,[])
 const text=authorMessage(q,'',true)
 foldEvent(v,{seq:2,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})
 assert.equal(authorRuns([],v)[0].needsReply,true)
 assert.deepEqual(v.answers,{})
})

test('structured choices round-trip; unrelated board edits retain them and changed questions cannot accept old choices',()=>{
 const row={id:'c',title:'信件何时公开',note:'涉及第三章。',status:'waiting',kind:'author_review',choices:['本章公开','暂不公开']}
 const board=validateBoard({...emptyBoard(),tasks:[row]})
 assert.deepEqual(decisionView(board.tasks[0]).choices,row.choices)
 const {choices,...oldWriter}=row
 const rewrite=task=>withPlotFields(board,{...emptyBoard(),tasks:[task]})
 assert.deepEqual(validateBoard(rewrite(oldWriter)).tasks[0].choices,choices)
 assert.equal(validateBoard(rewrite({...oldWriter,note:'新稿已改写'})).tasks[0].choices,undefined)
 assert.ok(isCurrentDecision({board},row))
 assert.ok(!isCurrentDecision({board},{...row,choices:choices.toReversed()}))
 assert.ok(!isCurrentDecision({board:{tasks:[{...row,status:'done'}]}},row))
 for(const invalid of [ ['是',' 是 '],['是'],['','否'],['A\nB','C'],Array(5).fill('A')]){
   assert.throws(()=>validateBoard(rewrite({...row,choices:invalid})))
 }
 assert.ok(boardSchema.properties.tasks.items.properties.choices)
 assert.ok(!boardSchema.properties.tasks.items.required.includes('choices'))
})

test('an explicitly cleared choice list stays clear on the second save pass',()=>{
 const row={id:'c',title:'是否公开',note:'',status:'waiting',kind:'author_review'}
 const board=validateBoard({...emptyBoard(),tasks:[{...row,choices:['公开','保密']}]})
 const next=validateBoard(withPlotFields(board,{...board,tasks:[{...row,choices:[]}]}))
 assert.deepEqual(validateBoard(withPlotFields(board,next)).tasks[0].choices,[])
 assert.equal(decisionView({...row,note:'是否公开：牵涉第二章的反转。'}).details,'牵涉第二章的反转。')
})

test('legacy explicit alternatives keep the offered wording and a qualified binary answer keeps its object',()=>{
 assert.deepEqual(decisionView({title:'来信何时公开',note:'选项：第三章公开 ｜ 等潮退再公开'}).choices,['第三章公开','等潮退再公开'])
 assert.deepEqual(decisionView({title:'是否公开信件',note:''}).choices,['公开信件','不公开信件'])
})

test('long questions keep their final qualification, distinct ids and original author receipts',()=>{
 const prefix='请作者确认'+ '是否暂缓揭晓'.repeat(104)
 const text='待作者确认\n1. '+prefix+'直到天亮\n2. '+prefix+'直到退潮'
 const event={seq:0,type:'assistant/message',data:{message:{role:'assistant',content:[{type:'text',text}]}}}
 const view=initialView()
 foldEvent(view,event)
 const [first,second]=view.questions
 assert.notEqual(first.id,second.id)
 assert.equal(decisionView(first).title,prefix+'直到天亮')
 assert.equal(decisionView(second).details,'')
 assert.ok(authorMessage(first,'采用').includes('\n'+first.title+'\n'))
 const old={...first,note:first.note.slice(0,500)}
 restoreQuestionNotes({questions:[old]},[event])
 assert.equal(old.note.length,500,'ambiguous historical matches are not guessed')
 const one={...event,data:{message:{role:'assistant',content:[{type:'text',text:'待作者确认\n1. '+first.note}]}}}
 restoreQuestionNotes({questions:[old]},[one])
 assert.equal(old.note,first.note)
 assert.equal(old.id,first.id)
})

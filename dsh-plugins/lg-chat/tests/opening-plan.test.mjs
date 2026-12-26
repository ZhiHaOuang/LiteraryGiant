import test from 'node:test'
import assert from 'node:assert/strict'
import {chapterPlanInput,openingPlan,planningPurpose,withOpeningReceipts} from '../src/opening-plan.js'
import {createPlanPresentation} from '../src/plan-presentation.js'

const author=text=>({source:{kind:'user'},content:[{type:'text',text}]})
const tool={name:'lg_chat_progress',parameters:{type:'object',properties:{steps:{type:'array'}}}}
const options={provider:'selected-route',model:'selected-model',reasoningEffort:'high',sessionId:'story',maxTokens:9000,messages:[author('private backstory')]}
function provider(chunks,{off=true}={}){
 const requests=[]
 return {requests,async prepareCall(config,signal,select){
   const controls=select({maxTokens:config.maxTokens},{reasoning:{efforts:off?[{id:'off'}]:[]}})
   return {config:{...config,...controls},async *stream(req){requests.push(req);yield* chunks}}
 }}
}
test('only direct chapter planning or relevant panel replies get an opening request',()=>{
 for(const text of ['请帮我规划成两个情节，每章一个转折。','【作者答复 ch3】\n信件公开\n决定：暂不公开。第 3 章怎样试探？','Outline the next two chapters.'])assert.equal(chapterPlanInput([author(text)]),text)
 for(const text of ['你好','请评估第3章已有规划','请不要改章卡','查看第3章的规划','先不要改第3章章卡','解释“帮我规划成四章”的意思','a'.repeat(4001)])assert.equal(chapterPlanInput([author(text)]),null)
 assert.equal(chapterPlanInput([{source:{kind:'runtime-context'},content:author('请规划每章').content}]),null)
 assert.equal(chapterPlanInput([{...author('请规划每章'),content:[{type:'image'}]}]),null)
})
test('the first request preserves the selected model and actual tool call while isolating execution context',async()=>{
 const chunks=[{type:'block-end',block:{type:'tool-call',name:tool.name,id:'actual-call',arguments:JSON.stringify({titles:['安排视角','写卡'],summary:'本轮计划',delivery:'chapter_plan'})}},{type:'finish',reason:{kind:'tool-calls'}}]
 const llm=provider(chunks),seen=[]
 assert.deepEqual(await openingPlan(llm,options,'请规划每章',tool,c=>seen.push(c)),chunks)
 const [req]=llm.requests
 assert.equal(req.reasoningEffort,'off');assert.equal(req.maxTokens,448)
 assert.equal(req.provider,options.provider);assert.equal(req.model,options.model);assert.equal(req.sessionId,options.sessionId)
 assert.deepEqual(req.messages,[{role:'user',content:[{type:'text',text:'请规划每章'}]}])
 assert.deepEqual(req.tools.map(t=>t.name),[tool.name]);assert.equal(req.purpose,planningPurpose);assert.deepEqual(req.tools[0].parameters.properties.titles.items.type,'string');assert.equal(req.tools[0].parameters.properties.steps,undefined)
 assert.equal(options.reasoningEffort,'high');assert.deepEqual(seen,chunks)
})
test('routed planning prepares Main even without an off mode and carries only the position into its first call',async()=>{
 const contract={optionCount:2,checks:['手中有没有钥匙'],stepKinds:['evidence','cards']}
 const contents={titles:['检查钥匙','写入章节卡'],delivery:'chapter_plan',summary:'先查证再安排',contract}
 const chunks=[{type:'block-end',block:{type:'tool-call',name:tool.name,id:'real',arguments:JSON.stringify(contents)}},{type:'finish',reason:{kind:'tool-calls'}}]
 const llm=provider(chunks,{off:false})
 const planning={prepared:{after:100,anchorAvailable:false,latest:98,fingerprint:'not-for-model'}}
 assert.deepEqual(await openingPlan(llm,options,'请规划100章之后',tool,()=>{},false,planning),chunks)
 const [request]=llm.requests
 assert.equal(request.reasoningEffort,'high')
 assert.equal(request.maxTokens,9000)
 assert.match(request.system,/"latest":98/u)
 assert.doesNotMatch(request.system,/not-for-model/)
 assert.ok(request.tools[0].parameters.properties.contract)
  assert.ok(request.tools[0].parameters.required.includes('contract'))
 contents.contract.stepKinds=['cards']
 chunks[0].block.arguments=JSON.stringify(contents)
 assert.equal((await openingPlan(llm,options,'请规划100章之后',tool,()=>{},false,planning)).at(-1).reason.kind,'error')
})
test('unsupported mode falls through before dispatch and errors never execute a different tool',async()=>{
 const llm=provider([],{off:false})
 assert.equal(await openingPlan(llm,options,'任务',tool,()=>{}),null);assert.equal(llm.requests.length,0)
 const result=await openingPlan(provider([{type:'block-end',block:{type:'tool-call',name:'lg_chat_update'}},{type:'finish',reason:{kind:'tool-calls'}}]),options,'任务',tool,()=>{})
 assert.equal(result.length,1);assert.equal(result[0].reason.kind,'error')
 const aborted={type:'finish',reason:{kind:'aborted'}}
 assert.deepEqual(await openingPlan(provider([aborted]),options,'任务',tool,()=>{}),[aborted])
})
test('paint receipts match a specific report and visible session, expire and support cancellation',async()=>{
 let now=100
 const view=createPlanPresentation({now:()=>now,visibleFor:100,timeout:18})
 assert.deepEqual(await view.wait('a','initial'),{status:'no-view'})
 view.visible('a');let completed=false
 const open=view.wait('a','report').then(v=>{completed=true;return v})
 view.painted('b','report');view.painted('a','another');await Promise.resolve()
 assert.equal(completed,false);now=104;view.painted('a','report')
 assert.deepEqual(await open,{status:'painted',at:104})
 assert.deepEqual(await view.wait('a','hidden'),{status:'unobserved'})
 const c=new AbortController(),aborted=view.wait('a','cancel',c.signal)
 c.abort();await assert.rejects(aborted,{name:'AbortError'})
 now=204;assert.deepEqual(await view.wait('a','later'),{status:'no-view'});view.close()
})

test('thinking-mode replay receives the exact public opening and receipt; original session and ordinary calls are intact',()=>{
 const call={id:'real',name:'lg_chat_progress',type:'tool-call',arguments:'{"summary":"拆分"}'}
 const sent={role:'assistant',content:[call]}
 const receipt={role:'tool',id:'r1',toolCallId:'real',content:[{type:'text',text:JSON.stringify({openingPlan:true,recorded:true,steps:[],presentation:{status:'painted'},revision:4})}]}
 const other={role:'assistant',content:[{type:'reasoning',text:'test fixture'},call]}
 const user=author('约束')
 const source=[user,sent,receipt,other]
 const projected=withOpeningReceipts(source)
 assert.deepEqual(source,[user,sent,receipt,other])
 assert.equal(projected.length,3);assert.equal(projected[0],user);assert.equal(projected[2],other)
 assert.equal(projected[1].source.kind,'runtime-context');assert.ok(projected[1].content[0].text.includes(call.arguments))
 assert.deepEqual(projected[1].content.slice(1),receipt.content)
 const unrelated=[sent,{...receipt,toolCallId:'unrelated'}];assert.equal(withOpeningReceipts(unrelated),unrelated)
 const normal=[user,other];assert.equal(withOpeningReceipts(normal),normal)
})

import {boardDiscussion,discussionRequest,completedDiscussionStep} from '../src/discussion-step.js'
test('self-contained discussion isolates current work and carries forward actual results at the original effort',()=>{
 const original='分成四章，只在对话里讨论'
 assert.ok(boardDiscussion(original,false,true));assert.ok(!boardDiscussion(original,false,false))
 assert.ok(!boardDiscussion('请参考小说原文，'+original,false,true));assert.ok(!boardDiscussion('等我确认再写，'+original,false,true))
 assert.ok(boardDiscussion('【作者答复 x】保密',true,false));assert.ok(!boardDiscussion('【作者答复 x】保密',false,false))
 const work={discussion:true,task:original,delivery:'chapter_plan',step:2,dispatchedStep:2,dispatchedRevision:3,outcomes:[{title:'上一步',summary:'已验明的事实'}],plan:[{title:'想清线索',status:'running'},{title:'尚未执行的写卡',status:'queued'}]}
 const req=discussionRequest(options,work,{beats:[]})
 assert.equal(req.reasoningEffort,'high');assert.equal(req.sessionId,options.sessionId)
 assert.equal(req.tools.length,1);assert.match(req.messages[0].content[0].text,/已验明的事实/)
 assert.doesNotMatch(req.messages[0].content[0].text,/尚未执行的写卡|private backstory/)
 assert.throws(()=>completedDiscussionStep(work,'尚未执行的写卡',3))
 assert.throws(()=>completedDiscussionStep(work,'想清线索',4))
 assert.deepEqual(completedDiscussionStep(work,'想清线索',3).map(s=>s.status),['done','running'])
 assert.deepEqual(work.plan.map(s=>s.status),['running','queued'])
 assert.equal(discussionRequest(options,{...work,delivery:'continue'},{}),null)
 assert.equal(discussionRequest(options,work,{note:'x'.repeat(15000)}),null)
})

import {executeDiscussionStep} from '../src/discussion-step.js'
test('substantive prose alone cannot mark a step complete; Main files its own receipt or leaves it open',async()=>{
 const request={...options,tools:[{name:tool.name,parameters:{properties:{completedTitle:{enum:['核对事实']}}}}]}
 const text=s=>[{type:'block-end',block:{type:'text',text:s}},{type:'finish',reason:{kind:'stop'}}]
 const receipt=[{type:'block-end',block:{type:'tool-call',name:tool.name}},{type:'finish',reason:{kind:'tool-calls'}}]
 for(const variant of ['file','missing','ask']){
  const calls=[];const llm={async *stream(req){calls.push(req);yield* (calls.length===1?text(variant==='ask'?'待确认：哪一版？':'灯已在退潮时熄灭。'):variant==='file'?receipt:text('没有回执'))},async prepareCall(o){return {config:o}}}
  const out=await Array.fromAsync(executeDiscussionStep(llm,Object.freeze(request),()=>{}))
  assert.equal(calls.length,variant==='ask'?1:2)
  if(variant==='file'){assert.deepEqual(out,receipt);assert.match(calls[1].messages[0].content[0].text,/灯已在退潮时熄灭/)}
  if(variant==='missing')assert.equal(out.at(-1).reason.kind,'error')
  if(variant==='ask')assert.deepEqual(out,text('待确认：哪一版？'))
 }
})
test('isolated work cannot forward an unrelated tool and the desktop accounts for both calls on a prose handoff',async()=>{
 const request={...options,tools:[{name:tool.name,parameters:{properties:{completedTitle:{enum:['审读']}}}}]}
 const final=[{type:'block-end',block:{type:'tool-call',name:tool.name}},{type:'usage',usage:{inputTokens:15,outputTokens:5,totalTokens:20}},{type:'finish',reason:{kind:'tool-calls'}}]
 const llm={
  async *stream(){yield {type:'block-end',block:{type:'text',text:'潮退时可以上岸。'}};yield {type:'usage',usage:{inputTokens:100,outputTokens:30,totalTokens:130}};yield {type:'finish',reason:{kind:'stop'}}},
  async prepareCall(config){return {config,stream:async function*(){yield* final}}}
 }
 const out=await Array.fromAsync(executeDiscussionStep(llm,request,()=>{}))
 assert.deepEqual(out.find(c=>c.type==='usage').usage,{inputTokens:115,outputTokens:35,totalTokens:150})
 const invalid={async *stream(){yield {type:'block-end',block:{type:'tool-call',name:'lg_chat_update'}};yield {type:'finish',reason:{kind:'tool-calls'}}}}
 const rejected=await Array.fromAsync(executeDiscussionStep(invalid,request,()=>{}))
 assert.equal(rejected.at(-1).reason.kind,'error');assert.ok(!rejected.some(c=>c.type==='block-end'))
})
import {discussionSummary} from '../src/discussion-step.js'
test('a long work product stays intact and a rejected no-thinking progress call replays as a rejection',()=>{
 const text='潮水已退。'.repeat(58)+'结论在此。'
 const result=discussionSummary(text);assert.ok(result.summary.length<=240);assert.equal(result.detail,text)
 const call={role:'assistant',content:[{type:'tool-call',id:'id',name:'lg_chat_progress',arguments:'{}'}]}
 const failed={id:'r',role:'tool',toolCallId:'id',isError:true,content:[{type:'text',text:'版本不一致'}]}
 const projected=withOpeningReceipts([call,failed])
 assert.equal(projected.length,1);assert.match(projected[0].content[0].text,/拒绝/);assert.deepEqual(projected[0].content.at(-1),failed.content[0])
})
test('a textual preamble cannot mask a valid published plan or become a second deliverable',async()=>{
 const block={type:'tool-call',id:'real-plan-id',name:tool.name,arguments:JSON.stringify({titles:['确认材料','写入章卡'],summary:'根据材料规划',delivery:'chapter_plan'})}
 const chunks=[{type:'block-end',index:0,block:{type:'text',text:'下面是我的计划。'}},{type:'block-end',index:1,block},{type:'usage',usage:{inputTokens:10,outputTokens:5}},{type:'finish',reason:{kind:'tool-calls'}}]
 const plan=await openingPlan(provider(chunks),options,'请规划各章',tool,()=>{})
 assert.equal(plan.find(c=>c.type==='block-end').block,block);assert.equal(plan[0].index,0)
 assert.ok(!plan.some(c=>c.block?.type==='text'));assert.deepEqual(plan.at(-2),chunks.at(-2))
})

test('the genuine opening call, agent plan and member all see the contracted range',async()=>{
  const args={summary:'核对第32—24章旧约',titles:['查第32—24章的原承诺','写入第31—41章章卡'],
    contract:{optionCount:2,checks:['第23—24章的承诺'],cardRange:{from:31,to:39},stepKinds:['evidence','cards']},delivery:'chapter_plan'}
  const chunks=[{type:'block-end',block:{type:'tool-call',id:'authentic',name:tool.name,arguments:JSON.stringify(args)}},
    {type:'usage',usage:{inputTokens:19,outputTokens:15}},{type:'finish',reason:{kind:'tool-calls'}}]
  const planning={prepared:{after:30,recent:[23,24,28],missing:[30]},optionCount:2}
  const result=await openingPlan(provider(chunks),options,'规划后续',tool,()=>{},false,planning)
  const call=result.find(c=>c.type==='block-end').block
  assert.equal(call.id,'authentic')
  assert.deepEqual(result.at(-2),chunks[1])
  const plan=JSON.parse(call.arguments)
  assert.equal(plan.summary,'核对第23—24章旧约')
  assert.deepEqual(plan.titles,['查第23—24章的原承诺','写入第31—39章章卡'])
  assert.deepEqual(plan.contract,args.contract)
})

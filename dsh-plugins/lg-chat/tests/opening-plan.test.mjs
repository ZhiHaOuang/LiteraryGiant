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
test('a chapter number followed by a name or verb is not a request for cards',()=>{
 for(const text of ['请梳理截至第10章卡尔对安娜的认知变化并更新人物档案','整理第十章卡拉的经历','第 2 章卡住了，帮我找下原因','帮我核对这章卡车的去向','上一章卡西的目标是什么？'])assert.equal(chapterPlanInput([author(text)]),null,text)
 for(const text of ['给第10章写章卡','重写第10章卡','调整第十章卡的最后一个场景','把第2章卡改成倒叙','给卡拉写章节卡','写出第10章卡尔的章卡','整理章卡并写明转折'])assert.equal(chapterPlanInput([author(text)]),text,text)
})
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
 const final=[{type:'block-end',block:{type:'tool-call',name:tool.name}},{type:'usage',usage:{inputTokens:15,cacheWriteTokens:2,outputTokens:5,totalTokens:22}},{type:'finish',reason:{kind:'tool-calls'}}]
 const llm={
  async *stream(){yield {type:'block-end',block:{type:'text',text:'潮退时可以上岸。'}};yield {type:'usage',usage:{inputTokens:100,cacheReadTokens:9,outputTokens:30,totalTokens:139}};yield {type:'finish',reason:{kind:'stop'}}},
  async prepareCall(config){return {config,stream:async function*(){yield* final}}}
 }
 const out=await Array.fromAsync(executeDiscussionStep(llm,request,()=>{}))
 assert.deepEqual(out.find(c=>c.type==='usage').usage,{inputTokens:115,cacheReadTokens:9,cacheWriteTokens:2,outputTokens:35,totalTokens:161})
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

test('Main sees only this assignment’s reading window in the verification schema',async()=>{
 const llm=provider([])
 const request=recent=>openingPlan(llm,options,'请规划后续',tool,()=>{},false,{prepared:{after:26,recent,missing:[26]}})
 await request([21,25])
 await request([13,17])
 await request([])
 const schema=llm.requests.map(r=>r.tools[0].parameters.properties.contract.properties.checks.description)
 assert.match(schema[0],/第 21、25 章/u)
 assert.doesNotMatch(schema[0],/13|17|26/)
 assert.match(schema[1],/第 13、17 章/u)
 assert.doesNotMatch(schema[1],/21|25/)
 assert.doesNotMatch(schema[2],/21|25|13|17/)
})

test('a rejected Main plan reports the failed rule without echoing arguments or losing provider usage',async()=>{
 const valid={titles:['查证航线','依次拟卡'],summary:'先查证再拟卡',delivery:'chapter_plan'}
 const contract={optionCount:2,checks:[],stepKinds:['evidence','cards']}
 const bill={type:'usage',usage:{inputTokens:123,outputTokens:71}}
 for(const [delta,match]of [
   [{titles:['重复','重复']},/重复/],[{summary:'超'.repeat(241)},/240/],[{delivery:'private-value'},/交付/],
   [{contract:{...contract,stepKinds:['evidence']}},/数量不一致/],
   [{contract:{...contract,stepKinds:['cards','choice']}},/最后一步/],
   [{contract:{...contract,checks:['private-value'.repeat(12)]}},/核实问题/],
   [{contract:{...contract,optionCount:5}},/候选数量/],
   [{contract:{...contract,cardRange:{from:5,to:3}}},/起止范围/]
 ]){
   const reply={type:'block-end',block:{type:'tool-call',id:'id',name:tool.name,arguments:JSON.stringify({...valid,contract,...delta})}}
   const llm=provider([reply,bill,{type:'finish',reason:{kind:'tool-calls'}}])
   const hints=[]
   const out=await openingPlan(llm,options,'请规划第 5 章',tool,()=>{},false,{},m=>hints.push(m))
   assert.equal(out.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
   assert.match(hints[0],match)
   assert.deepEqual(out.slice(0,-1),[bill])
   assert.doesNotMatch(JSON.stringify(out),/private-value/)
 }
 const errors=[]
 const failure={type:'finish',reason:{kind:'error',failure:{code:'INVALID_CHAPTER_PLAN',message:'private-value'}}}
 await openingPlan(provider([failure]),options,'计划',tool,()=>{},false,{},m=>errors.push(m))
 assert.deepEqual(errors,[])
})

test('a selected long plan is presented once, with its original checks and a bounded reason to repair a rejected format',async()=>{
 const answer=['选用方案《北上》','前提：夜里停船','第11—16章 寻找船只','第17—29章 设法靠岸','取舍：暴露行踪'].join('\n')
 const original='【作者答复 route】\n雇佣还是收买旧部？\n决定：'+answer
 const selection={id:'author-plan',title:'北上',premise:'夜里停船',beats:['第11—16章 寻找船只','第17—29章 设法靠岸'],tradeoffs:['暴露行踪']}
 const checks=['第7章守卫的说法','第8章渡口何时关闭']
 const retry={prepared:{after:10,selection,recent:[7,8],missing:[9,10]},resume:{authored:true,question:'雇佣还是收买旧部？',optionId:selection.id,answer,assignment:{checks,brief:'安排下一段海路'}},optionCount:1}
 const long=['概括|船只','核实|旧说法','分段|上岸','拟卡|北岸','拟卡|南岸','拟卡|水中','拟卡|港口','拟卡|private-output','交稿'].join('\n')
 const flow=text=>[{type:'block-end',block:{type:'text',text}},{type:'usage',usage:{inputTokens:423,outputTokens:156}},{type:'finish',reason:{kind:'stop'}}]
 const llm=provider(flow(long)),hints=[]
 const res=await openingPlan(llm,options,original,tool,()=>{},false,retry,s=>hints.push(s))
 assert.equal(res.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
 assert.match(hints[0],/过多|超过|多次/)
 assert.doesNotMatch(JSON.stringify(res),/private-output/)
 assert.equal(res[0].usage.outputTokens,156)
 const prompt=llm.requests[0]
 assert.equal(JSON.stringify(prompt.messages).match(/夜里停船/g)?.length,1)
 assert.ok(prompt.messages[0].content[0].text.includes(answer))
 assert.doesNotMatch(JSON.stringify(prompt.messages),/收买旧部/)
 assert.match(JSON.stringify(prompt.messages),/安排下一段海路/)
 assert.match(prompt.system,/2 段/)
 assert.doesNotMatch(prompt.system,/首报明确指出起点缺章/)
 for(const [claim,match] of [['起点第11章缺章',/缺章/],['11—16缺正文',/缺章/],['解决三段章界的衔接',/段数/]]){
   const invalid=provider(flow('概括|北上\n核实|核实渡口\n分段|'+claim+'\n拟卡|拟第11—29章卡\n交稿'))
   const issues=[]
   const stopped=await openingPlan(invalid,options,original,tool,()=>{},false,retry,i=>issues.push(i))
   assert.match(issues[0],match)
   assert.equal(stopped.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
 }

 const more=provider(flow(long))
 await openingPlan(more,options,original+'\n保留其他要求',tool,()=>{},false,retry)
 assert.match(JSON.stringify(more.requests[0].messages),/保留其他要求/)
 const ok=provider(flow('概括|北上\n核实|检查渡口和守卫\n分段|找船和靠岸\n拟卡|写第11—29章卡\n交稿'))
 const result=await openingPlan(ok,options,original,tool,()=>{},false,{...retry,retryIssue:hints[0]})
 assert.ok(ok.requests[0].system.includes(hints[0]))
 assert.match(ok.requests[0].system,/各一行|各写一行|仅一行/)
 const parsed=JSON.parse(result.find(c=>c.type==='block-end').block.arguments)
 assert.deepEqual(parsed.contract.checks,checks)
 assert.deepEqual(parsed.contract.cardRange,{from:11,to:29})
 for(const sep of ['：',':','｜']){
   const reply=provider(flow(['概括'+sep+'北上','核实'+sep+'核查渡口','分段'+sep+'找船再靠岸','拟卡'+sep+'交第11—29章卡','交稿'].join('\n')))
   const result=await openingPlan(reply,options,original,tool,()=>{},false,retry)
   assert.equal(result.at(-1).reason.kind,'tool-calls')
 }
 for(const text of ['概括：北上\n分段：分清船和岸\n核实：查证\n拟卡：拟第11—29章\n交稿','概括：任务\n分段：安排\n拟卡：只交卡\n执行：拒绝\n交稿']){
   const raw=await openingPlan(provider(flow(text)),options,original,tool,()=>{},false,retry)
   assert.equal(raw.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
 }
 const short=provider(flow('概括|北上\n分段|船只\n拟卡|拟卡\n交稿'))
 await openingPlan(short,options,'同意，继续。',tool,()=>{},false,retry)
 assert.ok(JSON.stringify(short.requests[0].messages).includes('夜里停船'))
})

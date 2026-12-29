import test from 'node:test'
import assert from 'node:assert/strict'
import {openingPlan} from '../src/opening-plan.js'
import {contractSchema,planningContract} from '../src/planning-contract.js'

const tool={name:'lg_chat_progress',parameters:{type:'object',additionalProperties:false,properties:{
  titles:{type:'array'},steps:{type:'array'},delivery:{type:'string',enum:['chapter_plan','continue']},
  completedTitle:{type:'string'},contract:contractSchema,summary:{type:'string'}}}}
const scope={brief:'请规划第20章之后的内容',prepared:{after:20,recent:[17,18],priorPlan:{from:21,to:50}},optionCount:2}
const steps=[{title:'核实告别时谁在场',kind:'evidence'},{title:'给出三种不同的走向',kind:'options'},
  {title:'作者选择',kind:'choice'},{title:'安排冲突与转折',kind:'outline'},{title:'分批拟卡',kind:'cards'}]
const plan={summary:'查证后提出备选',steps,delivery:'chapter_plan',contract:{optionCount:3,checks:['渡口关门了吗？']}}
const usage={type:'usage',usage:{inputTokens:81,outputTokens:42}}
async function send(value,planning=scope,extra=[]){
  let request,reason
  const llm={async *stream(req){
    request=req
    yield* extra
    yield {type:'block-end',block:{type:'tool-call',name:tool.name,id:'original',arguments:JSON.stringify(value)}}
    yield usage
    yield {type:'finish',reason:{kind:'tool-calls'}}
  }}
  const result=await openingPlan(llm,{model:'test'},planning.brief,tool,()=>{},false,planning,r=>{reason=r})
  const call=result.find(c=>c.type==='block-end')?.block
  return {request,result,call,args:call&&JSON.parse(call.arguments),reason}
}

test('the first unselected planning tool asks for ordered title/kind pairs only',async()=>{
  const before=structuredClone(tool)
  const {request}=await send(plan)
  assert.deepEqual(request.tools.map(t=>t.name),[tool.name])
  const {properties:p,required}=request.tools[0].parameters
  assert.deepEqual(required.slice().sort(),['contract','delivery','steps','summary'])
  assert.deepEqual(Object.keys(p).sort(),required.slice().sort())
  assert.deepEqual(p.steps.items.required.slice().sort(),['kind','title'])
  assert.equal(p.steps.items.additionalProperties,false)
  assert.deepEqual(p.steps.items.properties.kind.enum,['evidence','options','choice','outline','cards'])
  assert.deepEqual(p.contract.required.slice().sort(),['checks','optionCount'])
  assert.equal(p.contract.properties.stepKinds,undefined)
  assert.equal(p.contract.properties.selection,undefined)
  assert.doesNotMatch(request.system,/stepKinds|titles/)
  assert.deepEqual(tool,before)
})

test('a complete row submission preserves Main’s choices, identity and usage, not a host plan',async()=>{
  for(const rows of [steps,[steps[3],steps[4]],[steps[1],steps[0],steps[3],steps[4]]]){
    const value={...plan,steps:rows,delivery:'continue'}
    const {call,args,result}=await send(value,scope,[{type:'block-end',block:{type:'reasoning',text:'private-value'}}])
    assert.equal(call?.id,'original')
    assert.deepEqual(args,{summary:plan.summary,delivery:value.delivery,titles:rows.map(s=>s.title),
      contract:{...plan.contract,stepKinds:rows.map(s=>s.kind)}})
    assert.equal(result.find(c=>c.type==='tool-call-delta').argumentsDelta,call.arguments)
    assert.deepEqual(result.slice(-2),[usage,{type:'finish',reason:{kind:'tool-calls'}}])
    assert.doesNotMatch(JSON.stringify(result),/private-value/)
  }
})

test('reject invalid, mixed or misaligned plans without promoting private blocks or calling a different tool',async()=>{
  const wrong={title:'private-value',kind:'not-a-step'}
  const legacy={...plan,steps:undefined,titles:['题一','写卡'],contract:{...plan.contract,stepKinds:['cards']}}
  for(const delta of [
    {steps:[wrong,steps[4]]},{steps:[null,steps[4]]},{steps:[{title:''},steps[4]]},
    {steps:[{title:'仅有标题'},steps[4]]},{steps:[{kind:'outline'},steps[4]]},
    {steps:[{...steps[1],status:'done'},steps[4]]},{steps:[steps[1],steps[1],steps[4]]},
    {steps:[steps[1],steps[0]]},{steps:[steps[4]]},{steps:[...steps,...steps]},
    {titles:['题一','拟卡']},{contract:{...plan.contract,stepKinds:['evidence','cards']}},
    {contract:{...plan.contract,selection:'expand'}},{contract:undefined},legacy
  ]){
    const {reason,result}=await send({...plan,...delta},scope,[{type:'block-end',block:{type:'reasoning',text:JSON.stringify(plan)}}])
    assert.equal(result.at(-1).reason.failure?.code,'INVALID_CHAPTER_PLAN')
    assert.deepEqual(result.slice(0,-1),[usage])
    assert.ok(reason)
    assert.doesNotMatch(JSON.stringify(result),/private-value/)
  }
})

test('only the validated complete legacy call reaches the loop, never a stray stream fragment',async()=>{
  const legacy={summary:'整理渡口交接',delivery:'chapter_plan',titles:['分段','拟卡'],
    contract:{optionCount:1,checks:[],stepKinds:['outline','cards']}}
  const {result,args}=await send(legacy,scope,[{type:'tool-call-delta',name:'unrelated',argumentsDelta:'private-fragment'}])
  assert.deepEqual(args,legacy)
  assert.doesNotMatch(JSON.stringify(result),/private-fragment|unrelated/)
})

test('a title collision after binding fails with a receipt and no executable tool',async()=>{
  const {result}=await send({...plan,steps:[{title:'写入第21—40章章卡',kind:'outline'},{title:'写入第21—30章章卡',kind:'cards'}],
    contract:{optionCount:1,checks:[],cardRange:{from:21,to:40}}})
  assert.deepEqual(result.slice(0,-1),[usage])
  assert.equal(result.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
})

test('an already selected short direction keeps the selection schema and original tool shape',async()=>{
  const selected={...scope,optionCount:1,prepared:{...scope.prepared,selection:{id:'b',beats:['第21—24章：查船。']}},
    resume:{optionId:'b',assignment:{brief:scope.brief,checks:[]}}}
  const legacy={summary:'确认渡口',delivery:'chapter_plan',titles:['分段','拟卡'],
    contract:{optionCount:1,selection:'expand',checks:[],stepKinds:['outline','cards']}}
  const {request,args}=await send(legacy,selected)
  const p=request.tools[0].parameters.properties
  assert.deepEqual(p.contract.properties.selection.enum,['expand','refine'])
  assert.ok(p.titles&&!p.steps)
  assert.deepEqual(args,legacy)
})

test('respect the complete assignment over a shorter whole-delivery label, never assume the old proposal',async()=>{
  const titles=['按所选方向安排21—30章的推进与收束','将上述安排写入21—30章卡']
  const legacy={summary:'拟定第21—30章章卡',delivery:'chapter_plan',titles,
    contract:{optionCount:1,checks:[],stepKinds:['outline','cards'],cardRange:{from:21,to:50}}}
  const {args}=await send(legacy)
  assert.deepEqual(args.titles,['按所选方向安排第21—50章的推进与收束','将上述安排写入第21—50章卡'])
  assert.equal(args.summary,'拟定第21—50章章卡')
  const actual=planningContract(scope,args.titles,args.contract)
  assert.deepEqual(actual.cards,{from:21,to:50,total:30})
  const explicit=await send(legacy,{...scope,brief:'请规划第21—37章'})
  assert.equal(explicit.args.titles.at(-1),'将上述安排写入第21—37章卡')
  assert.deepEqual(explicit.args.contract.cardRange,{from:21,to:37})
  const inferred=await send({...legacy,contract:{...legacy.contract,cardRange:undefined}})
  assert.deepEqual(inferred.args.titles,titles)
  assert.deepEqual(planningContract(scope,titles,inferred.args.contract).cards,{from:21,to:30,total:10})
  const partial=['首批写入第21—30章章卡','写入第21—30章的过桥场景','先写第21—30章，余下分批','原话“写入第21—30章章卡”','例如写入第21—30章章卡']
  for(const title of partial){
    const {args}=await send({...legacy,titles:[title,titles.at(-1)]})
    assert.equal(args.titles[0],title)
  }
})

test('public missing-source labels cannot turn an available chapter into a gap',async()=>{
  const local={...scope,prepared:{...scope.prepared,missing:[19,20]}}
  const checks=['第18章末是否有过告别？']
  const value={...plan,contract:{...plan.contract,checks},
    steps:[...steps.slice(0,-1),{title:'逐章核对，分出18、19、20缺章风险与易混人物',kind:'cards'}]}
  const {args}=await send(value,local)
  assert.equal(args.titles.at(-1),'逐章核对，分出第19、20章缺章风险与易混人物')
  assert.deepEqual(args.contract.checks,checks)
  for(const summary of ['第18章无正文','请检查第十八章缺章风险','本轮第18、19、12章正文缺失']){
    const result=await send({...plan,summary},local)
    assert.equal(result.call,undefined)
    assert.match(result.reason,/已读/)
    assert.ok(result.result.includes(usage))
  }
  for(const summary of ['作者说“第18章无正文”','第18年缺资料','核对第18章，说明第20章缺正文','第18章不缺正文']){
    assert.equal((await send({...plan,summary},local)).args.summary,summary)
  }
})

test('selected long plan also rejects wrong source claims, keeping provider usage',async()=>{
  const selected={...scope,prepared:{...scope.prepared,selection:{id:'a'},missing:[19,20]},
    resume:{optionId:'a',assignment:{checks:['第17章谁先离开'],cards:{from:21,to:32,total:12}}}}
  const value='概括|已选桥头。\n核实|第18章缺正文，需查证\n分段|按动机拆段\n拟卡|逐章写入第21—32章\n交稿'
  const llm={async *stream(){
    yield {type:'block-end',block:{type:'text',text:value}}
    yield usage
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const result=await openingPlan(llm,{model:'test'},scope.brief,tool,()=>{},false,selected)
  assert.equal(result.at(-1).reason.kind,'error')
  assert.match(result.at(-1).reason.failure.message,/已读/)
  assert.deepEqual(result[0],usage)
})

test('a gap after readable chapters still needs real Main verification questions',async()=>{
  const prepared={...scope.prepared,anchorAvailable:false,latest:18,missing:[19,20]}
  const value={...plan,delivery:'continue',contract:{optionCount:3,checks:[]}}
  const denied=await send(value,{...scope,prepared})
  assert.equal(denied.request.tools[0].parameters.properties.contract.properties.checks.minItems,1)
  assert.equal(denied.call,undefined)
  assert.ok(denied.result.includes(usage))
  assert.match(denied.reason,/核实/)
  const allowed=await send(plan,{...scope,prepared})
  assert.deepEqual(allowed.args.contract.checks,plan.contract.checks)
  const empty=await send(value,{...scope,prepared:{...prepared,latest:null,recent:[]}})
  assert.ok(empty.call)
})

test('an after-chapter request cannot turn a missing source into a card; keep an explicit different author target',async()=>{
  const local={...scope,prepared:{...scope.prepared,anchorAvailable:false,latest:18,missing:[19,20]}}
  const titles=['核实第17—18章的来信','由作者选定第20—35章采用的方向','安排第20—35章的阶段推进','写入第20—35章章卡']
  const raw={summary:'核实第18章，分批规划第20—35章章卡',titles,delivery:'chapter_plan',
    contract:{optionCount:2,checks:['第18章谁接到信？'],stepKinds:['evidence','choice','outline','cards'],cardRange:{from:20,to:35}}}
  const {args}=await send(raw,local)
  assert.deepEqual(args.contract.cardRange,{from:21,to:35})
  assert.deepEqual(args.titles,titles.map(t=>t.replace('20—35','21—35')))
  assert.equal(args.summary,raw.summary.replace('20—35','21—35'))
  const explicit=await send(raw,{...local,brief:'承接第20章之后，另规划第20—35章'})
  assert.deepEqual(explicit.args.contract.cardRange,{from:20,to:35})
  const rejected=await send({...raw,contract:{...raw.contract,cardRange:{from:18,to:20}}},local)
  assert.equal(rejected.call,undefined)
  assert.ok(rejected.result.includes(usage))
  assert.match(rejected.reason,/之后/)
})

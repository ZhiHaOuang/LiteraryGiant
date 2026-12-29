import test from 'node:test'
import assert from 'node:assert/strict'
import {openingPlan} from '../src/opening-plan.js'
import {planningContract} from '../src/planning-contract.js'

const tool={name:'lg_chat_progress',parameters:{type:'object',properties:{delivery:{type:'string'}}}}
const usage={type:'usage',usage:{inputTokens:53,outputTokens:42}}
const position={after:20,next:21,anchorAvailable:false,recent:[14,15,18],latest:18,missing:[16,17,19,20],omitted:[13]}
const steps=[{kind:'evidence',title:'核实码头上有谁目睹放船'},{kind:'options',title:'比较两个渡河走向'},
  {kind:'choice',title:'由作者决定走向'},{kind:'cards',title:'交付分章卡'}]
const checks=['谁亲眼见到放船？']
async function send(summary,p=position,rows=steps,long=false,cardRange,last='交付第21—32章章卡'){
  const assignment={checks,cards:{from:21,to:32,total:12}}
  const planning={brief:'规划后续',optionCount:long?1:2,prepared:p,
    ...long?{prepared:{...p,selection:{id:'b'}},resume:{optionId:'b',assignment}}:{}}
  const original=structuredClone(planning)
  let request,reason
  const chunks=await openingPlan({async *stream(r){
    request=r
    if(long)yield {type:'block-end',block:{type:'text',text:'概括|'+summary+'\n核实|核对渡口\n分段|安排过河与交接\n拟卡|'+last+'\n交稿'}}
    else yield {type:'block-end',block:{type:'tool-call',id:'main-id',name:tool.name,arguments:JSON.stringify({
      delivery:'chapter_plan',summary,steps:rows,contract:{optionCount:2,checks,...cardRange?{cardRange}:{}}})}}
    yield usage
    yield {type:'finish',reason:{kind:long?'stop':'tool-calls'}}
  }},{model:'fixture'},planning.brief,tool,()=>{},false,planning,s=>{reason=s})
  assert.deepEqual(planning,original)
  const call=chunks.find(c=>c.type==='block-end')?.block
  assert.ok(chunks.includes(usage))
  return {request,chunks,call,args:call&&JSON.parse(call.arguments),reason,planning}
}

test('a detachable false boundary in the opening leaves Main’s words and assignment intact',async()=>{
  const summary='先核第14、15、18章衔接点与守夜人在场情况，再给两个不同走向供作者选定，最后按选定方向写入章卡。'
  for(const prefix of ['续写起点第21章正文缺失，','续接起点第 二十一 章缺正文。']){
    const {args,call,chunks,planning}=await send(prefix+summary)
    assert.equal(args?.summary,summary)
    assert.equal(call.id,'main-id')
    assert.ok(!JSON.stringify(chunks).includes(prefix))
    const contract=planningContract(planning,args.titles,args.contract)
    assert.deepEqual(contract.deliverables,steps)
    assert.deepEqual(contract.checks,checks)
    assert.equal(contract.optionCount,2)
  }
})

test('Main gets distinct original and future chapter positions and no instruction to restate a gap',async()=>{
  for(const [p,flag] of [[position,'缺正文'],[{...position,anchorAvailable:true,missing:[],recent:[20],latest:20},'已读'],
    [{...position,omitted:[20],missing:[],recent:[],latest:null},'未读'],
    [{...position,outOfRange:true,recent:[],latest:null},'超出']]){
    const {request}=await send('核实渡口，再比较方向',p)
    assert.match(request.system,new RegExp('第\\s*20\\s*章.{0,8}'+flag))
    assert.match(request.system,/第\s*21\s*章.{0,10}拟卡|拟卡.{0,10}第\s*21\s*章/)
    assert.doesNotMatch(request.system,/续写起点缺正文|首报明确指出起点缺章|起点缺失/)
    assert.match(request.system,/20—40 字/)
  }
})

test('do not publish unsupported positive labels or guess a new chapter number',async()=>{
  for(const [msg,p=position] of [['第21章正文缺失'],['需补写第二十二章缺失的正文'],['第20—22章缺正文'],
    ['缺第21章正文'],['缺少第二十一章正文'],['第 21 章的正文缺失'],['第21章起点缺正文'],['第20—180章缺正文'],
    ['第13章缺正文'],['第5章无正文'],['续写起点第21章正文缺失，因此改写第21章'],
    ['第20章缺正文',{...position,omitted:[20],missing:[],recent:[],latest:null}],
    ['第20章缺正文',{...position,outOfRange:true,recent:[],latest:null}],
    ['第21章正文缺失',{...position,anchorAvailable:true,missing:[],recent:[20],latest:20}]]){
    const {chunks,reason}=await send(msg,p)
    assert.match(reason??'',/缺章|缺失|未读|超出/,msg)
    assert.deepEqual(chunks.slice(0,-1),[usage])
    assert.equal(chunks.at(-1).reason.failure.code,'INVALID_CHAPTER_PLAN')
  }
  const {call}=await send('核实行舟',position,[{...steps[0],title:'第21章正文缺失，需补写'},...steps.slice(1)])
  assert.equal(call,undefined)
})

test('quoted, denied and non-prose claims stay intact for first and selected openings',async()=>{
  for(const msg of ['第20章正文缺失，核实渡口','先核第18章，再从第21章拟卡','第13章未读',
    '第21章不缺正文','并非第21章正文缺失','作者说“第21章正文缺失”','勿把「第21章缺正文」当结论',
    '不是第21章缺章','第21章缺失的人物动机仍需补足','第21年缺少史料','第21章缺正文吗？',
    '第21章正文缺失的说法并不成立','不能断言第21章正文缺失','若第21章缺正文，再讨论','不缺第21章正文']){
    for(const selected of [false,true])assert.equal((await send(msg,position,steps,selected)).args?.summary,msg,msg)
  }
})

test('range alignment cannot rewrite quoted words or a question on an already selected plan',async()=>{
  const title='核实原话"第21—40章缺正文"后交付章卡'
  const {args}=await send('核实渡口',position,[...steps.slice(0,-1),{kind:'cards',title}],false,{from:21,to:32})
  assert.equal(args?.titles.at(-1),title)
  const question='第21章起点缺正文吗？'
  assert.equal((await send(question,position,steps,true)).args?.summary,question)
})

test('selected Main plan checks a joined list of gaps before publishing the final step',async()=>{
  const p={...position,missing:[3,...position.missing]}
  const start='拟并与作者核对第21—32章的12张章卡，标明原稿已至第18章、'
  const submit=title=>send('核实渡口',p,steps,true,undefined,title)
  for(const input of ['缺第3及16—20章','缺第3章与第16至20章','缺少第三和十六到二十章','缺失第3以及16–20章']){
    const {args}=await submit(start+input+'。')
    assert.equal(args?.titles.at(-1),start+input.split('第')[0]+'第3、16、17、19、20章。')
    assert.deepEqual(args.contract.checks,checks)
    assert.deepEqual(args.contract.cardRange,{from:21,to:32})
  }
  for(const input of ['缺第3及13章','缺第3与21章','缺第3和20—16章','原稿已至第18章、第3及16—20章缺正文']){
    const {reason,call}=await submit('交付第21—32章，'+input+'。')
    assert.equal(call,undefined,input)
    assert.match(reason,/缺章|未读|超出/)
  }
})

test('range alignment respects missing-source labels, denials and quoted author words',async()=>{
  const p={...position,missing:[3,...position.missing]}
  for(const caption of ['核对缺第3及16—17章。','核对不缺第3与16—20章。','核对缺第3及16—20章吗？',
    '核对第3以及16—20章缺正文吗？','核对作者原话“缺第3及16—20章。”','核对「缺第3和16—20章」',
    '核对缺第3与16章的出场动机。','查看第3和18人所在位置。']){
    for(const selected of [false,true])
      assert.equal((await send(caption,p,steps,selected)).args?.summary,caption)
  }
  const {args}=await send('第3及16—20章缺正文。',p)
  assert.equal(args.summary,'第3、16、17、19、20章缺正文。')
})

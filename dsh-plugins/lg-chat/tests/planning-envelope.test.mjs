import test from 'node:test'
import assert from 'node:assert/strict'
import {planningEnvelope} from '../src/planning-envelope.js'

const id='reply',name='lg_chat_update'
const batch={revision:7,batch:{from:12,chapters:[{title:'门内',note:'她读到的 “}” 是信中原句。'}]}}
const audit={revision:7,verification:{candidateId:'v7',coverage:[{chapter:12,passage:'门内',check:'已核对。'}]}}
const usage={type:'usage',usage:{inputTokens:310,outputTokens:83}}
const error={type:'finish',reason:{kind:'error',failure:{code:'MALFORMED_RESPONSE',
  message:'DeepSeek Messages stream: tool input is invalid JSON'}}}
function attempt(args){
  return [{type:'block-start',index:1,blockType:'tool-call'},
    {type:'tool-call-delta',index:1,id,name,argumentsDelta:''},
    {type:'tool-call-delta',index:1,id,argumentsDelta:args.slice(0,-1)},
    {type:'tool-call-delta',index:1,id,argumentsDelta:args.slice(-1)},
    {type:'block-end',index:1,block:{type:'tool-call',id,name,arguments:args}},usage,error]
}
async function run(chunks,mode='batch',patch={},aborted=false){
 const work={batchMode:true,candidate:{revision:7},contract:{cards:{from:12}},
   phaseKeys:['revision',mode],...mode==='verification'?{pending:{id:'v7'}}:{},...patch}
 const log=[]
 const result=await Array.fromAsync(planningEnvelope(chunks,work,{aborted},op=>log.push(op)))
 return {log,result}
}
test('the only tolerated defect is one redundant final brace on a frozen planning operation',async()=>{
 for(const [op,body] of [['batch',batch],['verification',audit],['batch',{...batch,check:'本批说明。'}]]){
  const args=JSON.stringify(body,null,1),chunks=attempt(args+'}')
  const original=structuredClone(chunks)
  const {result,log}=await run(chunks,op)
  assert.deepEqual(log,[op])
  assert.equal(result.at(-1).reason.kind,'tool-calls')
  assert.equal(result.at(-2),usage)
  assert.equal(result.at(-3).block.arguments,args)
  assert.equal(result.filter(c=>c.type==='tool-call-delta').map(c=>c.argumentsDelta).join(''),args)
  assert.deepEqual(chunks,original)
 }
})
test('do not invent, concatenate or change operations and never bypass a cancellation or provider failure',async()=>{
 const args=JSON.stringify(batch)
 const chunks=attempt(args+'}')
 const check=async (input,opts={},aborted=false)=>{
   const {log,result}=await run(input,'batch',opts,aborted)
   assert.deepEqual(log,[])
   assert.deepEqual(result,input)
 }
 for(const raw of [args,args.slice(0,-1),args+'}}',args+'x}',args+'{}}',
   args.replace('7','1,"revision":7')+'}',args.replace('7','8')+'}',args.replace('12','13')+'}',
   JSON.stringify({...batch,board:{}})+'}',JSON.stringify({...batch,verification:audit.verification})+'}'])
   await check(attempt(raw))
 for(const opts of [{phaseKeys:['revision','board']},{phaseKeys:['revision','batch','board']},{batchMode:false},
   {edit:{}},{review:{}},{pending:{id:'v7'}},{candidate:undefined}])await check(chunks,opts)
 await check(chunks,{},true)
 for(const seq of [
   chunks.slice(0,-1),chunks.slice(0,-2).concat(error),chunks.concat(usage),
   chunks.slice(0,-2).concat(chunks),[{type:'text-delta',text:'额外消息'},...chunks],
   chunks.with(1,{...chunks[1],name:'other'}),chunks.with(2,{...chunks[2],id:'another'}),
   chunks.with(2,{...chunks[2],argumentsDelta:args+' '}),chunks.with(3,{...chunks[3],index:3}),
   chunks.with(-1,{type:'finish',reason:{kind:'aborted'}}),
   chunks.with(-1,{type:'finish',reason:{kind:'error',failure:{code:'MALFORMED_RESPONSE',message:'unknown'}}}),
   chunks.with(-1,{type:'finish',reason:{kind:'tool-calls'}})])await check(seq)
 for(const data of [{...audit,verification:{...audit.verification,approved:true}},{...audit,revision:2},{...audit,verification:{candidateId:'old'}},{...audit,decision:{}},batch]){
  const input=attempt(JSON.stringify(data)+'}')
  assert.deepEqual(await run(input,'verification'),{log:[],result:input})
 }
})

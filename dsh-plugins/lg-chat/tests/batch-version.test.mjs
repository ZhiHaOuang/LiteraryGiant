import test from 'node:test'
import assert from 'node:assert/strict'
import {bindBatchVersion,planningEnvelope} from '../src/planning-envelope.js'
import {allowPlanningCall,checkUpdateFields} from '../src/planning-tools.js'

const name='lg_chat_update',id='call'
const fixture=()=>({
  work:{step:4,batchMode:true,candidate:{task_id:'task',revision:2},contract:{cards:{from:11}},staged:{rows:[{number:11}]}},
  request:{purpose:'lg-chat-plan-integration',tools:[{name,parameters:{type:'object',properties:{
    revision:{type:'integer'},batch:{type:'object',properties:{from:{enum:[12]}}}
  },required:['revision','batch'],additionalProperties:false}}]}
})
const batch={from:12,chapters:[{title:'风来',note:'“别动。” 她指向纸上的 } 和记号。'}]}
const args=JSON.stringify({batch})
function frame(raw,error=false){
  const reason=error?{kind:'error',failure:{code:'MALFORMED_RESPONSE',message:'DeepSeek Messages stream: tool input is invalid JSON'}}:{kind:'tool-calls'}
  return [{type:'block-start',blockType:'tool-call',index:2},
    ...['',raw.slice(0,1),raw.slice(1,-1),raw.slice(-1)].map((argumentsDelta,i)=>({
      type:'tool-call-delta',index:2,id,...i?{}:{name},argumentsDelta})),
    {type:'block-end',index:2,block:{type:'tool-call',name,id,arguments:raw}},
    {type:'usage',usage:{inputTokens:7,outputTokens:23}},
    {type:'finish',reason}]
}
async function run(parts,change=()=>{},aborted=false){
  const {work,request}=fixture()
  allowPlanningCall(work,request)
  const original=structuredClone(request)
  const pin=bindBatchVersion(work,request)
  assert.deepEqual(request,original)
  const wire=pin.request.tools[0].parameters
  assert.deepEqual(Object.keys(wire.properties),['batch'])
  assert.deepEqual(wire.required,['batch'])
  change(work)
  const found=[]
  const out=await Array.fromAsync(planningEnvelope(parts,work,{aborted},f=>found.push(f),pin))
  return {out,found,work}
}

test('the provider writes only the new page, preserving revision and data on the host',async()=>{
  for(const error of [false,true]){
    const original=frame(args+(error?'}':''),error)
    const {out,found,work}=await run(original)
    const joined=out.filter(x=>x.type==='tool-call-delta').map(x=>x.argumentsDelta).join('')
    assert.equal(joined,out.at(-3).block.arguments)
    assert.deepEqual(checkUpdateFields(work,JSON.parse(joined)),{batch,revision:2})
    assert.deepEqual(found,error?['batch']:[])
    assert.equal(out.at(-2),original.at(-2))
    assert.deepEqual(out.at(-1).reason,{kind:'tool-calls'})
    assert.deepEqual(original,frame(args+(error?'}':''),error))
  }
})
test('a wrong supplied revision or a changed step is never rebound',async()=>{
  for(const raw of [JSON.stringify({batch,revision:3}),JSON.stringify({batch,revision:null}),
    JSON.stringify({batch,board:{}}),JSON.stringify({batch:{...batch,from:13}}),
    '{"batch":{},'+args.slice(1)]){
    const v=frame(raw)
    assert.deepEqual((await run(v)).out,v)
  }
  const v=frame(args)
  for(const parts of [v.slice(0,-1),v.slice(0,-2).concat(v.at(-1)),v.concat(v),
    v.with(2,{...v[2],id:'else'}),v.with(1,{...v[1],name:'wrong'}),v.with(4,{...v[4],argumentsDelta:'x'})]){
    assert.deepEqual((await run(parts)).out,parts)
  }
  for(const edit of [w=>w.step++,w=>w.candidate.revision++,w=>w.candidate.task_id='next',
    w=>w.pending={id:'new'},w=>w.staged.rows.push({number:12})])
    assert.deepEqual((await run(v,edit)).out,v)
  assert.deepEqual((await run(v,()=>{},true)).out,v)
})
test('other requests keep their existing schema and explicit version',()=>{
  for(const edit of [(w,r)=>r.purpose='other',w=>w.review={},w=>w.pending={},w=>w.focus={},w=>w.edit={},
    w=>w.batchMode=false,w=>w.candidate.revision=-1,(w,r)=>r.tools.push({name:'other'}),
    (w,r)=>r.tools[0].parameters.properties.board={}]){
    const {work,request}=fixture()
    edit(work,request)
    allowPlanningCall(work,request)
    assert.equal(bindBatchVersion(work,request),undefined)
  }
})

test('a trailing empty chunk on a normal page is not a format error',async()=>{
 const v=frame('  '+args+'  ')
 v.splice(-3,0,{type:'tool-call-delta',index:2,id,argumentsDelta:''})
 const {out,found}=await run(v)
 assert.deepEqual(JSON.parse(out.at(-3).block.arguments),{batch,revision:2})
 assert.deepEqual(found,[])
})

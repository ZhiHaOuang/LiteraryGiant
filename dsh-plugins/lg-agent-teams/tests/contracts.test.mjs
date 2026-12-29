import test from 'node:test'
import assert from 'node:assert/strict'
import {validateArtifact,missingChoice,resolvePlanningEvidence,planningParameters,artifactSchemas,retainEvidence,restoreEvidence} from '../src/contracts.js'
import {rolePrompt} from '../src/roles.js'
test('choice only · a selected direction or an ordinary partial delivery never asks for more alternatives',()=>{
 const contract={optionCount:2,deliverables:[{kind:'choice'}]}
 const artifact={alternatives:[{id:'a',premise:'去看桥',beats:['过桥']}]}
 for(const plan of [{contract,previous:{selected:'a'}},{contract,authorAnswer:'走作者自己的路线'},
   {contract:{...contract,deliverables:[{kind:'options'}]}},{contract:{...contract,optionCount:1}}])
   assert.equal(missingChoice({plan},artifact),undefined)
})
const source={chapters:[{number:1,document_id:100,paragraphs:['城门已经关闭。她以为守卫仍在桥上。']}]}
test('retained planning references bind task, origin, checks and exact excerpts without retaining prose',()=>{
 const input={...source,fingerprint:'fixed',plan:{contract:{checks:['她看到了什么']}}}
 const task={id:'a',owner:'o',child:'c',source_id:'s'}
 const row={quote:'她以为',chapter:1,check:1,paragraph:1}
 for(const rows of [[],[row,row],[row,{...row,quote:'并不存在'}],[{...row,approved:true}]])
   assert.equal(retainEvidence(task,input,rows),undefined)
 task.savedEvidence=retainEvidence(task,input,[row])
 assert.ok(!JSON.stringify(task.savedEvidence).includes(row.quote))
 assert.deepEqual(restoreEvidence(task,input,{}),{evidence:[row]})
 for(const evidence of [[],null,[{...row,quote:'守卫'}]])
   assert.deepEqual(restoreEvidence(task,input,{evidence}),{evidence})
 for(const field of ['id','owner','child','source_id'])
   assert.throws(()=>restoreEvidence({...task,[field]:'different'},input,{}),/不符/)
 for(const changed of [{fingerprint:'changed'},{plan:{contract:{checks:['不同问题']}}},{chapters:[]}])
   assert.throws(()=>restoreEvidence(task,{...input,...changed},{}),/不符/)
})
const report={summary:'知情范围不一',findings:[{kind:'observation',category:'knowledge',claim:'她相信守卫在桥上',evidence:[{chapter:1,paragraph:1,quote:'她以为守卫仍在桥上'}]}],unknowns:['守卫真实位置']}
test('analysis requires real scoped evidence and separates observation from inference',()=>{
 assert.deepEqual(validateArtifact('analysis',report,source),report)
 for(const change of [{quote:'守卫已经到达城内'},{chapter:2},{paragraph:2}]){
  const bad=structuredClone(report);Object.assign(bad.findings[0].evidence[0],change);assert.throws(()=>validateArtifact('analysis',bad,source),/授权|段落号/)
 }
 const bad=structuredClone(report);bad.findings[0].kind='canonical';assert.throws(()=>validateArtifact('analysis',bad,source),/类型/)
 assert.throws(()=>validateArtifact('analysis',{...report,approved:true},source),/未知字段/)
})
test('planning needs concrete steps; writing preserves full text as a candidate',()=>{
 const plan={summary:'试写方向',alternatives:[{id:'a',title:'查门',premise:'用门闩声反证',beats:['她靠近城门，发现新脚印'],tradeoffs:['保持守卫身份悬念']}],constraints:['不揭露身份'],open_questions:[]}
 assert.deepEqual(validateArtifact('planning',plan,source),plan)
 const bad=structuredClone(plan);bad.alternatives[0].beats=[];assert.throws(()=>validateArtifact('planning',bad,source),/步骤/)
 const draft={summary:'候选',text:'门闩响了。',checks:['没有揭露身份'],open_questions:[]}
 assert.deepEqual(validateArtifact('writing',draft,source),draft)
 assert.throws(()=>validateArtifact('writing',{...draft,text:''},source),/正文/)
})
test('optional method changes only role guidance; no opaque hidden reasoning requirement',()=>{
 for(const role of ['analysis','planning','writing']){
  const base=rolePrompt(role,false),method=rolePrompt(role,true)
  assert.ok(method.startsWith(base));assert.ok(method.length>base.length);assert.match(base,/候选/)
 }
})
test('deterministic length gate rejects false self-reported compliance and counts supplementary Han',()=>{
 const source={constraints:{min_han:5,max_han:8}}
 const short={summary:'自称符合要求',text:'不足。',checks:['500字'],open_questions:[]}
 assert.throws(()=>validateArtifact('writing',short,source),/实测 2 汉字/)
 const valid={...short,text:'城门已关闭𠮷。123😀'}
 assert.deepEqual(validateArtifact('writing',valid,source),valid)
 assert.throws(()=>validateArtifact('writing',{...valid,text:'城门已经关闭但是他还没有回来。'},source),/要求 5—8/)
})

test('repair feedback identifies missing fields together and distinguishes excessive item count',()=>{
 const missing={summary:'概要',alternatives:[{beats:['动作']}],constraints:[],open_questions:[]}
 assert.throws(()=>validateArtifact('planning',missing,source),/id、title、premise、tradeoffs.*完整对象/)
 const plan={summary:'概要',alternatives:[{id:'one',title:'标题',premise:'起点',beats:['动作'],tradeoffs:[]}],constraints:Array(9).fill('约束'),open_questions:[]}
 assert.throws(()=>validateArtifact('planning',plan,source),/约束当前 9 项，最多 8 项/)
})

test('zero findings require closed analysis and valid unknowns',()=>{
 const empty={summary:'无命中',findings:[],unknowns:[]}
 assert.throws(()=>validateArtifact('analysis',empty,source),/1—8/)
 assert.deepEqual(validateArtifact('analysis',empty,source,1,true),empty)
 assert.throws(()=>validateArtifact('analysis',{...empty,unknowns:['']},source,1,true),/未知/)
})

test('draft evidence cannot be supplied as a chapter, an unrelated task, a mixed source or a fabricated quote',()=>{
 const e={candidate_task_id:'draft-1',paragraph:2,quote:'第二行'}
 const drafts=new Map([['draft-1',{paragraphs:['第一行','第二行'],sha256:'fixed'}]])
 const validate=(value,scope=drafts)=>{
  const x=structuredClone(report);x.findings[0].evidence.push(value)
  return validateArtifact('analysis',x,source,1,false,scope)
 }
 assert.equal(validate(e).findings[0].evidence[1].candidate_task_id,'draft-1')
 for(const patch of [{chapter:1},{candidate_task_id:'unrelated'},{paragraph:1},{paragraph:3},{quote:'伪造'}]){
  assert.throws(()=>validate({...e,...patch}))
 }
 assert.throws(()=>validate(e,new Map()),/候选/)
})

test('chapter addresses resolve against the assigned snapshot only, without changing strict artifact validation',()=>{
 const frozen={...source,plan:{contract:{optionCount:1,checks:['城门的状态']}}}
 const anchor={check:1,chapter:1,paragraph:1}
 const input={summary:'规划',alternatives:[{id:'a',title:'渡河',premise:'城门关闭',beats:['在河岸会合'],tradeoffs:['绕路']}],
   constraints:[],open_questions:[],evidence:[anchor]}
 const original=structuredClone(input)
 const validate=(entry,scope=frozen)=>validateArtifact('planning',resolvePlanningEvidence({...input,evidence:[entry]},scope),scope)
 assert.throws(()=>validateArtifact('planning',input,frozen))
 assert.deepEqual(validate(anchor).evidence,[{...anchor,quote:source.chapters[0].paragraphs[0]}])
 assert.deepEqual(input,original)
 const explicit={...anchor,quote:'城门已经关闭。'}
 assert.deepEqual(validate(explicit).evidence,[explicit])
 for(const patch of [{chapter:2},{chapter:'1'},{paragraph:0},{paragraph:2},{paragraph:'1'},{paragraph:1.5},{quote:'城门已经关闭，'},{quote:null},{quote:''},{unexpected:1}])
   assert.throws(()=>validate({...anchor,...patch}))
 const long={...frozen,chapters:[{number:1,paragraphs:['日'.repeat(501)]}]}
 assert.throws(()=>validate(anchor,long))
 assert.equal(validate({...anchor,quote:'日日'},long).evidence[0].quote,'日日')
 for(const correction of [undefined,{checks:[1]}]){
   const item=planningParameters(frozen,1,correction).properties.evidence.items
   assert.deepEqual(item.required,['check','chapter','paragraph'])
   assert.ok(!item.properties.quote)
   assert.equal(planningParameters(long,1,correction).properties.evidence.items.properties.quote.maxLength,500)
 }
 assert.ok(artifactSchemas.planning.properties.evidence.items.required.includes('quote'))
})

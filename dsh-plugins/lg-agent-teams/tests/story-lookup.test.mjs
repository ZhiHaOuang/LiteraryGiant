import test from 'node:test'
import assert from 'node:assert/strict'
import {hash} from '../src/contracts.js'
import {lookupGuide,lookupSchema,readStory,storyGrant,verifyReads} from '../src/story-lookup.js'
import {taskTools} from '../src/outline.js'

function harness(){
  const path='/isolated/book',brief='先核对渡口情况，再安排后续情节。'
  const source={book_id:'one',path,through_chapter:3,brief,author_request:{digest:hash(brief)},
    chapters:[{number:1,document_id:31},{number:2,evidence_only:true,document_id:88},
      {number:3,scenes:[{document_id:64},{document_id:68}]}],records:[]}
  const task={id:'a',owner:'parent',role:'analysis',source_id:'src',path,inputs:[],context_read:true}
  const catalog=new Map(),calls=[]
  const service={searchReviewed(p,scope,args){
    calls.push({path:p,scope})
    return {rows:catalog.get(args.query)??[],available:true}
  }}
  const row=(id,rev=1)=>({stamp:hash([id,rev]),item:{title:'渡口',revision:rev,value:String(id),source:'reviewed_main'}})
  task.story_access=storyGrant(task,source,false,service)
  const store={task:id=>{assert.equal(id,task.id);return task},
    readSource:()=>source,update(id,data){assert.equal(id,task.id);Object.assign(task,data)}}
  const read=(query,opts)=>readStory(store,service,task,source,{query,...opts})
  return {task,source,store,service,catalog,row,calls,read}
}

test('only source-bound author analysis and planning see the on-demand tool',()=>{
  const {task,source,service}=harness()
  const grant=(t,s,routed=false)=>storyGrant({...task,...t},{...source,...s},routed,service)
  assert.equal(task.story_access,'chapters')
  assert.equal(grant({role:'planning'},{author_request:null,continuationFingerprint:'p',narrative:{after:3}},true),'continuation')
  assert.equal(grant({},{author_request:null,continuationFingerprint:'p',narrative:{after:1}},true),'chapters')
  assert.equal(grant({},{brief:'改写的任务'}),undefined)
  for(const t of [{role:'writing'},{closed_check:true},{outline_action:'review'},{trial:{}},{objective:'按角色视角推演'}])
    assert.equal(grant(t,{}),undefined)
  for(const s of [{chapters:[]},{manuscript_only:true},{outline_target:{}},{trial:{}},{summary_target:{}},
    {brief:'只看第1章原文'},{brief:'不要读档案'},{plan:{authorAnswer:'不要参考档案'}}])
    assert.equal(grant({},s,true),undefined)
  assert.equal(storyGrant(task,source,true,null),undefined)
  assert.ok(taskTools(task).includes('lg_story_lookup'))
  assert.ok(!taskTools({...task,evidenceDraft:true}).includes('lg_story_lookup'))
  assert.deepEqual(lookupSchema.required,['query'])
  assert.equal(lookupGuide({...task,story_access:null}),undefined)
})

test('frozen scope, strict arguments, pagination, repeated page, byte and task budgets',()=>{
  const {task,catalog,row,read,calls}=harness()
  task.context_read=false
  assert.throws(()=>read('渡口'),/先核对/)
  task.context_read=true
  for(const query of ['','  ','渡口\n其他','一 二 三 四 五 六 七','岸'.repeat(81)])
    assert.throws(()=>read(query))
  for(const extra of [{path:'x'},{through:10},{scope:{}},{book_id:'y'},{offset:4},{offset:1.5},{section:'writer'},{facet:42}])
    assert.throws(()=>read('渡口',extra))
  assert.equal(calls.length,0)
  catalog.set('渡口',Array.from({length:7},(_,i)=>row(i)))
  const first=read(' 渡口 ')
  assert.equal(first.next,4)
  assert.deepEqual(calls[0],{path:task.path,scope:{book_id:'one',through:3,documents:[31,64,68]}})
  assert.equal(first.items.length,4)
  assert.throws(()=>read('渡口'),/相同/)
  assert.throws(()=>read('渡口',{offset:first.next,facet:'身份'}),/沿用/)
  assert.equal(read('渡口',{offset:first.next}).items.length,3)
  catalog.set('海峡',[row('测'.repeat(2300)),row(1)])
  const large=read('海峡')
  assert.ok(large.oversized)
  assert.equal(large.items[0].value,'1')
  assert.ok(task.story_reads.every(r=>r.bytes<=6144))
  assert.equal(read('山顶').items.length,0)
  assert.throws(()=>read('海边'),/次数/)
  assert.equal(lookupGuide(task).remaining,0)
  assert.ok(!JSON.stringify(task.story_reads).includes('reviewed_main'))
})

test('earlier sources cannot claim a present head, a private key, or lose a candidate qualification',()=>{
  const {source,read,service}=harness()
  service.searchReviewed=()=>({available:false,rows:[]})
  source.records=[{type:'knowledge',layer:'character',name:'云岫',stance:'怀疑',summary:'桥已断',
    approval:'candidate',chapters:[1],validity:'prior_candidate',id:'do-not-echo',holder:'internal'},
    {type:'entity',title:'渡口',approval:'confirmed',payload:{entity_kind:'place'},evidence:[{quote:'隐去此句'}]},
    {type:'state',name:'云岫',summary:'云岫渡河',approval:'withdrawn'}]
  const packet=read('云岫 桥',{section:'people'})
  assert.equal(packet.scope,'selected_records_only')
  assert.deepEqual(packet,JSON.parse(JSON.stringify(packet)),'the native tool rejects undefined optional properties')
  const [hit]=packet.items
  assert.equal(hit.stance,'怀疑')
  assert.equal(hit.approval,'candidate')
  assert.equal(hit.validity,'prior_candidate')
  assert.deepEqual(hit.source_chapters,[1])
  assert.ok(!JSON.stringify(packet).includes('do-not-echo'))
  assert.equal(read('payload').items.length,0)
  assert.equal(read('隐去此句').items.length,0)
  assert.equal(read('渡河').items.length,0)
})

test('submit, inherited analysis and previous-plan receipts all recheck the pages actually consulted',()=>{
  const {task,source,service,store,catalog,row,read}=harness()
  task.story_access='continuation'
  catalog.set('渡口',[row(3)])
  const packet=read('渡口')
  assert.equal(packet.scope,'continuation')
  read('未命中')
  task.status='completed'
  const next={...task,id:'b',role:'planning',inputs:['a'],story_reads:[]}
  catalog.set('别处',[row(4)])
  assert.doesNotThrow(()=>verifyReads(store,service,next))
  catalog.set('渡口',[row(3,2)])
  for(const item of [task,next])assert.throws(()=>verifyReads(store,service,item),/已变化/)
  catalog.set('渡口',[row(3)])
  catalog.set('未命中',[row(2)])
  assert.throws(()=>verifyReads(store,service,next),/已变化/)
  store.readSource=(_,id)=>id==='new'?{...source,plan:{previous:{task_id:'a'}}}:source
  assert.throws(()=>verifyReads(store,service,{...next,source_id:'new',inputs:[]}),/已变化/)
  assert.throws(()=>verifyReads(store,service,{...next,path:'/other'}),/同一书/)
  assert.throws(()=>verifyReads(store,null,task),/已变化/)
})

test('an extraction-only match carries a retrievable filter, never a guess about the registered value',()=>{
 const {read,source,service}=harness()
 const filter={query:'洛明',section:'people',facet:'人物关系'}
 source.records=[{type:'relation',approval:'candidate',title:'洛明和渡船师傅'}]
 service.searchReviewed=(_,scope,args)=>args.facet==='人物关系'
   ?{available:true,rows:[{item:{source:'reviewed_main',title:'洛明',value:'邻居'},stamp:'ok'}]}
   :{available:true,rows:[],suggestions:[filter]}
 const first=read('洛明 师傅')
 assert.equal(first.items[0].approval,'candidate')
 assert.equal(first.remaining,3)
 assert.deepEqual(first.suggestions,[filter])
 assert.ok(!JSON.stringify(first).includes('邻居'))
 const second=read(filter.query,filter)
 assert.equal(second.items[0].value,'邻居')
 assert.equal(second.remaining,2)
 assert.ok(!second.suggestions)
})

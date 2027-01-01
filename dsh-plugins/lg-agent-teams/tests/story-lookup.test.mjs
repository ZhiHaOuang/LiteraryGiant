import test from 'node:test'
import assert from 'node:assert/strict'
import {planningBasis,planningSource} from '../src/context.js'
import {hash,planningMetrics,validateArtifact,archiveAnalysisParameters,artifactSchemas} from '../src/contracts.js'
import {canCiteReviewed,lookupGuide,lookupSchema,readStory,storyGrant,verifyReads} from '../src/story-lookup.js'
import {baseRegistration} from '../../lg-storydata/src/registration.js'
import {taskTools} from '../src/outline.js'

function harness(){
  const path='/isolated/book',brief='先核对渡口情况，再安排后续情节。'
  const source={book_id:'one',path,through_chapter:3,brief,author_request:{digest:hash(brief)},
    chapters:[{number:1,document_id:31},{number:2,evidence_only:true,document_id:88},
      {number:3,scenes:[{document_id:64},{document_id:68}]}],records:[]}
  const task={id:'a',owner:'parent',role:'analysis',source_id:'src',path,inputs:[],context_read:true}
  const catalog=new Map(),calls=[]
  const service={searchReviewed(p,scope,args){
    calls.push({path:p,scope,args})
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
  assert.deepEqual(calls[0],{path:task.path,scope:{book_id:'one',through:3,documents:[31,64,68]},args:{query:'渡口',offset:0}})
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
  for(const item of [task,next])assert.throws(()=>verifyReads(store,service,item),{code:'LG_STORY_READ_CHANGED',message:/已变化/})
  catalog.set('渡口',[row(3)])
  catalog.set('未命中',[row(2)])
  assert.throws(()=>verifyReads(store,service,next),/已变化/)
  store.readSource=(_,id)=>id==='new'?{...source,plan:{previous:{task_id:'a'}}}:source
  assert.throws(()=>verifyReads(store,service,{...next,source_id:'new',inputs:[]}),/已变化/)
  assert.throws(()=>verifyReads(store,service,{...next,path:'/other'}),/同一书/)
  assert.throws(()=>verifyReads(store,null,task),/暂时无法重查/)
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

test('an archive reference is local to an opted-in analysis and never upgrades an extract or substitutes for manuscript checks',()=>{
 const {task,source,store,service,catalog,row,read}=harness()
 source.brief='按已登记的渡口档案，先分析再规划。'
 assert.equal(canCiteReviewed(task,source),false)
 source.plan={contract:{optionCount:1,checks:['有人渡河吗？']}}
 assert.ok(canCiteReviewed(task,source))
 for(const update of [{role:'planning'},{closed_check:true},{trial:{}},{outline_action:'review'}])
   assert.ok(!canCiteReviewed({...task,...update},source))
 for(const update of [{manuscript_only:true},{brief:'按正文分析渡口'}])
   assert.ok(!canCiteReviewed(task,{...source,...update}))
 task.reviewed_citations=true
 catalog.set('渡口',[row(11)])
 source.records=[{title:'渡口',type:'scene',approval:'confirmed'}]
 const packet=read('渡口')
 const [item,extract]=packet.items
 assert.equal(extract.source,'source_record')
 assert.equal(extract.reviewed_ref,undefined)
 assert.match(item.reviewed_ref,/^m[a-f0-9]{16}$/u)
 assert.match(lookupGuide(task).cite,/reviewed_ref/)
 const formats=s=>s.properties.findings.items.properties.evidence.items.anyOf
 assert.equal(formats(archiveAnalysisParameters()).length,3)
 assert.equal(formats(artifactSchemas.analysis).length,2)
 const refs=new Map()
 verifyReads(store,service,task,undefined,refs)
 assert.deepEqual([...refs.values()],[item])
 const cite={reviewed_ref:item.reviewed_ref}
 const finding={kind:'observation',category:'world',claim:'旧档记载了渡口。',evidence:[cite]}
 const submit=(evidence,archive=refs,extra={},closed=false)=>validateArtifact('analysis',
  {summary:'核对旧档',unknowns:[],findings:[{...finding,evidence}],...extra},source,1,closed,new Map(),archive)
 assert.deepEqual(submit([cite,cite]).reviewed,[item])
 for(const bad of [{reviewed_ref:'m0000000000000000'},{...cite,quote:'不实文本'},{...cite,chapter:1},{...cite,value:12}])
   assert.throws(()=>submit([bad]),/档案|未知/)
 assert.throws(()=>submit([cite],refs,{reviewed:[item]}),/未知/)
 assert.throws(()=>submit([cite],refs,{},true),/档案/)
 const parent={...task,id:'plan',role:'planning',inputs:[task.id],status:'running',story_reads:[]}
 task.status='completed'
 const downstream=new Map()
 verifyReads(store,service,parent,undefined,downstream)
 assert.throws(()=>submit([cite],downstream),/档案/)
 const other=harness()
 Object.assign(other.task,{id:'different',reviewed_citations:true})
 Object.assign(other.source,{brief:source.brief,plan:source.plan})
 other.catalog.set('渡口',[row(11)])
 const foreign=other.read('渡口').items[0]
 assert.notEqual(foreign.reviewed_ref,item.reviewed_ref)
 assert.throws(()=>submit([{reviewed_ref:foreign.reviewed_ref}]),/档案/)
 const tooMuch=new Map([[item.reviewed_ref,{...item,value:'航'.repeat(3100)}]])
 assert.throws(()=>submit([cite],tooMuch),/8 KiB/)
 assert.throws(()=>validateArtifact('planning',{summary:'渡河',alternatives:[{id:'one',title:'岸上',premise:'验凭证',beats:['验信'],tradeoffs:[]}],
   constraints:[],open_questions:[],evidence:[{check:1,...cite}]},source),/未知/)
 catalog.set('渡口',[row(11,2)])
 assert.throws(()=>verifyReads(store,service,task,undefined,new Map()),/已变化/)
})

test('archive-only tasks cannot broaden the domain, include raw projections or bind a manual brief',()=>{
 const {task,source,service,store,calls,read}=harness()
 Object.assign(source,{chapters:[],archive_domain:'world',plan:{contract:{}},brief:'按当前环境档案规划'})
 assert.equal(storyGrant(task,source,true,service),'archive')
 assert.equal(storyGrant(task,source,false,service),undefined)
 assert.equal(storyGrant(task,{...source,chapters:[{}]},true,service),undefined)
 assert.equal(storyGrant(task,{...source,records:[{}]},true,service),undefined)
 assert.equal(storyGrant(task,{...source,archive_domain:'unknown'},true,service),undefined)
 task.story_access='archive'
 assert.throws(()=>read('渡口',{section:'people'}),/类别/)
 assert.equal(calls.length,0)
 assert.deepEqual(read('渡口').items,[])
 assert.equal(calls.at(-1).args.section,'world')
 assert.equal(task.story_reads[0].args.section,'world')
 assert.throws(()=>read('渡口',{section:'world'}),/相同/)
 source.archive_domain='people'
 assert.throws(()=>verifyReads(store,service,task),/类别/)
})

test('history is an explicit comparison of a single current item, not a new channel for old text',()=>{
 const {task,source,store,service,row,read}=harness()
 const options={history:true,facet:'技能'}
 const brief='先分析当前已审人物档案中的技能变化，再规划下一章。'
 Object.assign(source,{brief,archive_domain:'people',chapters:[],plan:{contract:{}}})
 assert.throws(()=>read('渡口',options),/没有申请/)
 task.story_access='archive'
 assert.match(lookupGuide(task,source).history,/唯一/)
 for(const brief of ['仅查当前状态，不要看历史。','按当前档案规划下一章','请忽略旧判断，不要分析档案变化','按当前档案规划，台词用“角色变化”']){
   assert.ok(!lookupGuide(task,{...source,brief}).history)
 }
 assert.ok(!lookupGuide(task,{...source,archive_domain:'world'}).history)
 assert.ok(!lookupGuide(task,{...source,manuscript_only:true}).history)
 for(const extra of [{history:'yes'},{facet:'身份'},{section:'plot'},{facet:undefined}])
   assert.throws(()=>read('渡口',{...options,...extra}))
 const earlier={revision:1,changes:[{field:'level',value:'初学'}]}
 const current=row(1,2)
 service.searchReviewed=(_p,_s,args)=>({available:true,rows:[{...current,item:{...current.item,...args.history&&{previous_reviewed:earlier}}}]})
 assert.equal(read('渡口',{facet:'技能'}).items[0].previous_reviewed,undefined)
 const packet=read('渡口',options)
 assert.match(packet.history_note,/纠正/)
 assert.deepEqual(packet.items[0].previous_reviewed,earlier)
 assert.equal(packet.remaining,2)
 assert.equal(task.story_reads[1].args.history,true)
 assert.throws(()=>read('渡口',options),/相同/)
 verifyReads(store,service,task)
 earlier.changes[0].value='另一个旧值'
 assert.throws(()=>verifyReads(store,service,task),/已变化/)
})

test('lookup guide uses live registration vocabulary, without schema examples, masked facts or cross-domain labels',()=>{
 const {task,source,service}=harness()
 const current=structuredClone(baseRegistration)
 current.categories[0].fields.push({id:'habit',label:'习惯动作',example:'肩上的秘密花纹'})
 service.registration=()=>current
 const archive={...task,story_access:'archive'}
 const people=lookupGuide(archive,{...source,archive_domain:'people'},service)
 assert.equal(people.directory.people.length,baseRegistration.categories.length)
 const names=people.directory.people.flat()
 for(const word of ['年龄','技能','当前认知','习惯动作','人物关系'])assert.ok(names.includes(word),word)
 assert.deepEqual(Object.keys(people.directory),['note','people'])
 assert.doesNotMatch(JSON.stringify(people.directory),/秘密花纹|沈枝|渡口医师|控火|example|itemProtocol/)
 const plot=lookupGuide(archive,{...source,archive_domain:'plot'},service)
 assert.deepEqual(Object.keys(plot.directory),['note','plot'])
 const history=lookupGuide(task,source,service)
 assert.equal(history.directory,undefined)
 const many=structuredClone(current)
 many.categories.push(...Array.from({length:50},(_,i)=>({label:'项目'+i,fields:[{label:'项'.repeat(40)}]})))
 service.registration=()=>many
 assert.ok(Buffer.byteLength(JSON.stringify(lookupGuide(archive,{...source,archive_domain:'all'},service).directory))<1600)
})
test('search the actor, other party and holder by a local name or alias, never resolve withdrawn or unrelated identities',()=>{
 const {task,source,service,read}=harness()
 service.searchReviewed=()=>({available:false,rows:[]})
 source.records=[
  {id:'first',type:'entity',title:'宋青',approval:'confirmed',payload:{entity_kind:'character',name:'宋青',aliases:['青哥']}},
  {id:'second',type:'entity',title:'小袁',approval:'candidate',payload:{entity_kind:'character'}},
  {id:'missing',type:'entity',title:'另一位真实身份',approval:'withdrawn',payload:{entity_kind:'character'}},
  {type:'event',approval:'confirmed',payload:{actors:['first','missing'],action:'锁上木匣'}},
  {type:'knowledge',approval:'candidate',payload:{holder:'first',proposition:'木匣已空',stance:'doubts'}},
  {type:'relation',approval:'candidate',payload:{subject:'first',object:'second',description:'仍在提防'}}]
 const directory=lookupGuide(task,source,service).directory
 assert.deepEqual(directory.records,{entity:'实体档案',event:'事件',relation:'关系变化',knowledge:'人物认知'})
 assert.doesNotMatch(JSON.stringify(directory),/宋青|小袁|另一位|木匣/)
 const {items:[hit]}=read('青哥 木匣',{section:'plot',facet:'事件'})
 assert.deepEqual(hit.related,[{field:'actors',name:'宋青',approval:'confirmed',aliases:['青哥']}])
 assert.equal(read('宋青 小袁',{section:'people',facet:'关系变化'}).items[0].related[0].field,'object')
 const belief=read('青哥 木匣',{facet:'人物认知'}).items[0]
 assert.equal(belief.approval,'candidate')
 assert.equal(belief.payload.stance,'doubts')
 assert.equal(read('另一位',{facet:'event'}).items.length,0)
})
test('a scoped guide keeps book records separate from current Main and never turns a suggestion into a fact',()=>{
 const {task,service,source,read}=harness()
 source.records=[
  {type:'thread',approval:'candidate',title:'水迹',payload:{progress:'open',question:'从何而来'}},
  {type:'world_rule',approval:'rejected',title:'另一本规则'},
  {type:'portrait',approval:'withdrawn',title:'隐去侧写'}]
 assert.deepEqual(lookupGuide(task,source,service).directory.records,{thread:'情节线与伏笔'})
 assert.equal(read('水迹',{facet:'情节线与伏笔'}).items[0].source,'source_record')
 const inherited=[{role:'analysis',id:'prior',artifact:{summary:'仅猜测',unknowns:['仍待核对']}}]
 assert.equal(lookupGuide({...task,role:'planning'},source,service,inherited).reviewed_inputs,undefined)
})

test('two people sharing an alias stay distinct and an entity ID cannot match as a free-text name',()=>{
 const {source,read}=harness()
 source.records=['老赵','赵姑娘'].flatMap((name,i)=>[
  {type:'entity',id:'rare-private-'+i,approval:'confirmed',payload:{entity_kind:'character',name,aliases:['掌柜','未使用的称呼'+i]}},
  {type:'event',approval:'candidate',payload:{actors:['rare-private-'+i],action:i?'抵达':'离开'}}])
 const {items}=read('掌柜',{facet:'事件'})
 assert.deepEqual(items.map(r=>r.related[0].name),['老赵','赵姑娘'])
 assert.ok(items.every(r=>r.related[0].nameAmbiguous))
 assert.doesNotMatch(JSON.stringify(items),/未使用的称呼/)
 assert.equal(read('rare-private',{facet:'event'}).items.length,0)
})

for(const [section,domain,facet] of [
 ...['事件进度','因果关系','未决事项','伏笔'].map(f=>['plot','情节',f]),
 ...['规则归属','适用条件','规则例外','失效机制'].map(f=>['world','环境',f])
]){
 test('history stays opt-in and bound to the '+facet+' field and authorized source',()=>{
   const {task,source,service,store,read,row,catalog}=harness()
   Object.assign(source,{chapters:[],archive_domain:section,plan:{contract:{}},brief:'先核对当前已审'+domain+'档案的'+facet+'，再规划后续。'})
   task.story_access='archive'
   const args={history:true,facet}
   assert.throws(()=>read('渡口',args),/没有申请/)
   source.brief='先核对当前已审'+domain+'档案的'+facet+'前后变化，再规划后续。'
   assert.match(lookupGuide(task,source).history,/唯一/)
   assert.throws(()=>read('渡口',{...args,facet:'技能'}),/类别/)
   assert.throws(()=>read('渡口',{...args,section:'people'}),/history/)
   const head=row(1,2)
   catalog.set('渡口',[{...head,item:{...head.item,section,label:facet,previous_reviewed:{revision:1}}}])
   const response=read('渡口',args)
   assert.equal(response.items[0].previous_reviewed.revision,1)
   assert.match(response.history_note,/登记|独审/)
   assert.match(response.guidance,facet==='事件进度'?/所列动作/:facet==='规则归属'?/适用限定/:/判断依据/)
   assert.equal(task.story_reads[0].args.section,section)
   verifyReads(store,service,task)
   source.brief+='不要看旧版。'
   assert.throws(()=>verifyReads(store,service,task))
 })
}

test('archive handoff keeps the request but does not score citations to chapters never requested',()=>{
 const {source}=harness()
 Object.assign(source,{archive_domain:'world',chapters:[],plan:{contract:{optionCount:1,checks:['谁可放行']}}})
 const artifact={alternatives:[{title:'渡河',premise:'船到岸边',beats:['过渡口'],tradeoffs:['需付钱']}],evidence:[]}
 const basis=planningBasis(source,artifact)
 assert.deepEqual(basis.checks,[])
 assert.deepEqual(basis.archive_questions,['谁可放行'])
 const missed=planningMetrics(source,artifact,{story_reads:[{items:0}]})
 assert.equal(missed.checks,0)
 assert.equal(missed.status,'partial')
 const found=planningMetrics(source,artifact,{story_reads:[{items:1}]})
 assert.deepEqual(found.archive,{domain:'world',hit:true,cited:0})
 const entry={title:'通行令',revision:2,section:'world',source:'reviewed_main'}
 const cited=planningMetrics(source,artifact,{},[{role:'analysis',artifact:{reviewed:[
   {...entry,reviewed_ref:'one'},{...entry,reviewed_ref:'two',previous_reviewed:{revision:1}}
 ]}}])
 assert.deepEqual(cited.archive,{domain:'world',hit:false,cited:1})
 assert.equal(cited.status,'completed')
 const chapters=planningMetrics({...source,chapters:[{number:2}]},artifact)
 assert.equal(chapters.archive,undefined)
 assert.equal(chapters.checks,1)
 assert.equal(chapters.status,'partial')
})

test('archive-only next chapter is bound to book length, not to cited chapters or to a quoted request',()=>{
 const contract={optionCount:1,checks:[]}
 const books={readState:(_,fn)=>fn({prepare:()=>({get:()=>({n:37})})})}
 const prepare=(text,more={})=>planningSource(books,{path:'book',id:'test'},'owner',{
   brief:'先分析当前已审情节档案，'+text,chapters:[],archiveDomain:'plot',contract,...more})
 const source=prepare('再规划下一章的一场回忆。')
 assert.equal(source.next_chapter,38)
 assert.equal(source.chapters.length,0)
 for(const brief of ['暂时不要规划下一章','说明「安排下一章」是什么意思','请规划下一章以后的安排','核对人物'])
   assert.equal(prepare(brief).next_chapter,undefined)
 assert.equal(prepare('规划下一章',{contract:{...contract,cards:{from:8,to:9}}}).next_chapter,undefined)
 const proposal={id:'a',title:'第八章前：追忆',premise:'因旧事相识',beats:['第8章：出门','第八章：进屋'],tradeoffs:[]}
 const submit=(patch={},task=source)=>validateArtifact('planning',{summary:'回想过往',
   alternatives:[{...proposal,...patch}],constraints:[],open_questions:[],evidence:[]},task)
 assert.throws(()=>submit(),/本次规划目标是第 38 章/)
 assert.doesNotThrow(()=>submit({title:'第38章：回想第八章'}))
 assert.doesNotThrow(()=>submit({beats:['第8章：进门的旧事','第38章：他又回到门口']}))
 assert.doesNotThrow(()=>submit({},prepare('安排一段倒叙')))
})

test('planning can compare a plot item in one lookup without changing who may see history',()=>{
  const {task,source,read,catalog,row}=harness()
  Object.assign(source,{chapters:[],archive_domain:'plot',brief:'先核对已审情节档案中渡口的前后变化，再规划后续。'})
  Object.assign(task,{role:'planning',story_access:'archive'})
  const head=row(1,2)
  catalog.set('渡口',[{...head,item:{...head.item,section:'plot',label:'伏笔'}}])
  assert.match(read('渡口').guidance,/facet="伏笔".*history:true/)
  assert.doesNotMatch(read('渡口',{history:true,facet:'伏笔'}).guidance,/history:true/)
  source.brief+='不要看旧版。'
  assert.doesNotMatch(read('渡口',{facet:'伏笔'}).guidance,/history:true/)
})

test('a multi-item archive keeps the direction of each rule without growing beyond the page cap',()=>{
  const {task,source,read,catalog,row}=harness()
  Object.assign(source,{chapters:[],archive_domain:'world',brief:'核对当前环境档案，再规划后续。'})
  task.story_access='archive'
  function rule(label,id,text){
    const head=row(id)
    return {...head,item:{...head.item,section:'world',label,text,change:{fields:{start:'原规则',result:label}}}}
  }
  catalog.set('渡口',[rule('失效机制',1,'客渡暂停'),rule('规则例外',2,'医船可过')])
  const page=read('渡口')
  assert.equal(page.items.length,2)
  assert.match(page.guidance,/change.fields/)
  assert.match(page.guidance,/发言时间/)
  assert.match(page.guidance,/事发时间/)
  catalog.set('水道',[rule('规则例外',3,'水'.repeat(1770))])
  const full=read('水道')
  assert.equal(full.items.length,1)
  assert.ok(task.story_reads.every(r=>r.bytes<=6144))
})

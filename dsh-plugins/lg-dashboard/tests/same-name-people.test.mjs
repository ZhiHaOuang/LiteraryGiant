import test from 'node:test'
import {characterLabeler} from '../src/story-fields.js'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {importStoryData} from '../../lg-books/src/story-data/store.js'
import {digest,contractHash} from '../../lg-books/src/story-data/validate.js'
import {readStoryPage,readStoryOverview,readStoryTimeline} from '../../lg-books/src/story-data/read-model.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {relationNetwork} from '../src/character-relations.js'
import {beliefLabels,characterSection,characterAreas,entryView,linkedCharacterPage,profileView,registeredName} from '../src/character-sections.js'
import {timelineItems} from '../src/story-sections-data.js'

const north='person:north',south='person:south',ferry='person:ferry'
function setup(extra=[]){
 const path=mkdtempSync(join(tmpdir(),'same-name-'))
 const {db,document}=createBook(path)
 const pages=[
  '北岸的姜岚在灯塔引火，谨慎的她右臂受伤，仍以为渡船已经靠岸。',
  '南岸的姜岚又叫墨砚，果断的她在船厂修船，左脚扭伤，知道渡船仍在江中。',
  '周涛看到北岸的姜岚仍在灯塔，南岸的姜岚已离开灯塔。他是墨砚的师父，收到一封姜岚寄给他的信，无法确定是哪位。'
 ]
 const evidence=[...pages,...extra].map((quote,i)=>{
  document(20+i,'chapter','第'+(4+i)+'章',quote)
  return {document_id:20+i,version_id:20+i,paragraph:1,sha256:digest(quote),quote}
 })
 db.close()
 const records=[]
 function put(i,id,type,title,payload){
  const record={schema_version:'1.0.0',id,type,title,summary:title+'。',basis:'text',scope:{kind:'book',description:'合成样例书',targets:[]},
   story_time:{kind:'unknown',label:'未知',after_event:null,before_event:null},evidence:[evidence[i]],author_note:'',links:[],payload}
  if(type==='role_assignment')Object.assign(record,{schema_version:'1.1.0',basis:'author',author_note:'合成人物指定身份。'})
  records.push({expected_revision:null,record})
 }
 for(const [i,id] of [north,south].entries()){
  const trait=i?'果断':'谨慎',job=i?'修船':'引火',hurt=i?'左脚扭伤':'右臂受伤',thought=i?'渡船仍在江中。':'渡船已经靠岸。'
  put(i,id,'entity','姜岚',{entity_kind:'character',name:'姜岚',aliases:i?['墨砚']:[],description:i?'住在南岸。':'住在北岸。'})
  put(i,id+'-role','role_assignment','伙伴',{subject:id,prominence:'major',roles:['ally']})
  put(i,id+'-portrait','portrait','姜岚的'+trait,{subject:id,aspect:'behavior',description:'做事'+trait+'。',counterevidence:''})
  put(i,id+'-state','state',hurt,{subject:id,facet:'身体状态',value:hurt+'。',previous_record:null,trigger_event:null})
  put(i,id+'-knowledge','knowledge',thought,{holder:id,proposition:thought,stance:'believes',acquired_by:'unknown',trigger_event:null})
  put(i,id+'-event','event',job,{actors:[id],location:null,action:job+'。',outcome:job+'完成。',motivation:'',scene:null})
 }
 put(2,ferry,'entity','周涛',{entity_kind:'character',name:'周涛',aliases:[],description:'墨砚的师父。'})
 importStoryData(path,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',operation:'names',
  run:{id:'names',producer:'author',method:'合成回归'},coverage:evidence.map(({document_id,version_id,sha256})=>({document_id,version_id,sha256,status:'complete',note:'合成测试'})),records})
 const api=createOutline({readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)})
 const change=(id,category,ev,operations)=>({id,module:'core@2.'+category,section:'people',title:id===ferry?'周涛':'姜岚',text:'人物记录。',basis:'text',
  links:[],expected_revision:0,evidence:[evidence[ev]],operations:operations.map(o=>({op:'create',sources:[1],...o}))})
 const changes=[
  change(north,'ability',0,[{key:'fire',facet:'skill',structured:{name:'引火',performance:'能够在灯塔引火。'}}]),
  change(ferry,'relation',2,[
   {key:'known',facet:'bond',structured:{target:'墨砚',kind:'师徒'}},
   {key:'unknown',facet:'bond',structured:{target:'姜岚',kind:'通信'}}]),
  change(ferry,'state',2,[north,south].map((target_id,i)=>({key:i?'left':'here',facet:'knowledge',target_id,
   structured:{target:'姜岚',topic:'是否在灯塔',conclusion:i?'已经离开。':'仍在灯塔。',stance:'相信',method:'亲见'}})))
 ]
 const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'同名人物',changes},'analyst')
 const items=api.inspect(path,token).review_items.map(({ref})=>({ref,decision:'approved',reason:'核对各自来源。'}))
 api.review(path,token,{items},'reviewer')
 api.commit(path,token)
 const page=options=>readStoryPage(path,{active_only:true,...options})
 const person=id=>page({id}).records[0],read=id=>api.registeredCharacter(path,{id})
 const timeline=readStoryTimeline(path,{include_candidates:true})
 return {path,api,page,person,read,timeline,evidence,changes}
}

test('revising a chapter withholds just the unsupported judgment, never its current sibling or a valid prior',async()=>{
 const {path,api,read,evidence,changes}=setup(['周涛看到北岸的姜岚已经离开。','周涛看到南岸的姜岚回到灯塔。'])
 const state=changes.find(i=>i.module==='core@2.state')
 for(const [i,key] of ['here','left'].entries()){
  const conclusion=i?'回到灯塔。':'离开北岸。'
  const change={...state,evidence:[evidence[3+i]],expected_revision:i+1,text:conclusion,
   operations:[{op:'update',key,sources:[1],structured:{conclusion}}]}
  const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'分别更新',changes:[change]},'analyst')
  const items=api.inspect(path,token).review_items.map(({ref})=>({ref,decision:'approved',reason:'核对各自来源。'}))
  api.review(path,token,{items},'reviewer')
  api.commit(path,token)
 }
 const view=()=>{
  const item=read(ferry).items.find(i=>i.module===state.module)
  return Object.fromEntries(item.entries.map(entry=>[entry.target_id,entryView(item,entry)]))
 }
 const revise=id=>accessState(path,true,db=>db.prepare("UPDATE document_versions SET content='本段已重写。' WHERE id=?").run(id))
 const before=view()
 assert.equal(before[north].proof.previousBelief.conclusion,'仍在灯塔。')
 assert.equal(before[south].proof.previousBelief.conclusion,'已经离开。')
 revise(23)
 const after=view()
 assert.match(after[north].warning,/来源已变化/)
 assert.equal(after[north].current,undefined)
 assert.equal(after[north].proof,undefined)
 assert.deepEqual(after[south],before[south])
 const page=api.main(path,{section:'people',id:ferry})
 const calls=[]
 const linked=await linkedCharacterPage(page,path,ferry,null,(action,p,options)=>{
  calls.push(action)
  return api[action](p,options)
 })
 const stateText=linked.items.find(i=>i.module===state.module).text
 assert.deepEqual(calls,['registration','registeredCharacter'])
 assert.match(stateText,/姜岚（对象 1）.*来源已变化，待复核.*姜岚（对象 2）.*回到灯塔。/)
 assert.doesNotMatch(stateText,/离开北岸。|仍在灯塔。/)
 revise(22)
 assert.equal(view()[south].current.conclusion,'回到灯塔。')
 assert.equal(view()[south].proof.previousBelief,undefined)
})

test('only an active name can replace the directory name',()=>{
 const name={key:'name',facet:'names',structured:{primary:'北辰'}}
 const project=(entry,freshness)=>registeredName({items:[{module:'core@2.profile',freshness:'stale',entries:[entry],entryProof:{name:{freshness}}}]})
 assert.equal(project(name,'current'),'北辰')
 assert.equal(project({...name,suspended:'称谓待定'},'current'),undefined)
 assert.equal(project(name,'stale'),undefined)
 assert.equal(registeredName({items:[]}),undefined)
})

test('a missing Main profile keeps a real summary or extraction and reports a genuinely empty profile',()=>{
 const mainOnly={mainOnly:true},stale={entries:[{}],text:'旧简介',freshness:'stale'}
 assert.equal(profileView(mainOnly,['core@2.ability']).empty,true)
 assert.equal(profileView(mainOnly,['core@1.summary']).empty,false)
 assert.equal(profileView({},[],stale).extracted,true)
 assert.equal(profileView({},[],stale).intro,null)
 assert.equal(profileView({},[],{...stale,freshness:'current'}).intro,'旧简介')
 assert.equal(profileView({},[],{entries:[]}).extracted,false)
})

test('characters on different pages keep separate skills, excerpts, knowledge and event sources',()=>{
 const {path,api,page,read,timeline}=setup()
 assert.deepEqual(readStoryOverview(path,{active_only:true}).quality.possible_duplicates[0].ids.sort(),[north,south])
 const ids=[north,south]
 const labels=['姜岚（同名 1）','姜岚（墨砚）']
 for(const sort of ['importance','name']){
  const options={type:'entity',entity_kind:'character',sort}
  const all=page(options)
  assert.equal(all.total,3)
  for(const [offset,entry] of all.records.entries()){
   const part=page({...options,offset,limit:1})
   assert.equal(part.records.length,1)
   const [row]=part.records,i=ids.indexOf(row.id)
   assert.equal(row.id,entry.id)
   assert.equal(characterLabeler(part.entities)(row.id,row.payload.name),i<0?'周涛':labels[i])
   if(i<0)continue
   assert.equal(row.display.character_portrait.traits[0].label,i?'果断':'谨慎')
   for(const type of ['knowledge','portrait','state']){
    const detail=page({type,subject:row.id,participant:row.id})
    assert.deepEqual(detail.records.map(r=>[r.id,r.display.source.chapter]),[[row.id+'-'+type,4+i]])
   }
   assert.deepEqual(timelineItems(timeline,row.id).map(r=>r.record.title),[i?'修船':'引火'])
  }
 }
 const category=characterAreas().find(c=>c.id==='ability')
 for(const id of [north,south,north]){
  const {fields}=characterSection(category,read(id))
  assert.deepEqual(fields.flatMap(f=>f.rows.map(r=>r.entry.structured.name)),id===north?['引火']:[])
 }
 const source={module:'core@2.ability',key:'fire',revision:1,member:'performance'}
 assert.match(api.entrySources(path,{id:north,...source})[0].quote,/北岸的姜岚/)
 assert.throws(()=>api.entrySources(path,{id:south,...source}),/找不到/)
})

test('ambiguous names do not join nodes and the same belief topic can point at two distinct people',()=>{
 const {path,api,page,person,read,timeline}=setup()
 const archive=api.main(path,{section:'people',relations_only:true}).items
 // The timeline carries aliases on entity records. The paged fallback carries them in its directory.
 for(const data of [timeline,page({type:'relation',limit:1})]){
  const graph=id=>relationNetwork(person(id),data,read(id),null,archive)
  const {peers,identify}=graph(ferry)
  assert.deepEqual(peers.map(p=>[p.id,p.name,p.notes.map(n=>n.kind)]),[[south,'姜岚（墨砚）',['师徒']]])
  assert.deepEqual(graph(north).peers,[])
  assert.deepEqual(graph(south).peers.map(p=>p.id),[ferry])
  const entries=read(ferry).items.find(r=>r.module==='core@2.state').entries
  assert.deepEqual(entries.map(e=>[identify(e.target_id,e.structured.target),e.structured.conclusion]),[
   ['姜岚（同名 1）','仍在灯塔。'],['姜岚（墨砚）','已经离开。']
  ])
  assert.equal(identify(undefined,'姜岚'),'姜岚（同名待辨）')
  assert.equal(identify(north,'自定称谓'),'自定称谓')
 }
})

test('beliefs sharing a target spelling use local labels only when names still collide',async()=>{
 const {path,api,read,timeline}=setup()
 const entries=read(ferry).items.find(i=>i.module==='core@2.state').entries
 const rows=entries.map(entry=>({entry}))
 const identify=characterLabeler([{kind:'character',id:north,name:'姜岚'},
  {kind:'character',id:south,name:'南枝',aliases:['姜岚','未公开别名']}])
 const unknown={...entries[0],target_id:undefined}
 const ambiguous={...unknown,target_ambiguous:true}
 assert.equal(beliefLabels([{entry:ambiguous}],identify).get(ambiguous),'姜岚（同名待辨）')
 assert.equal(beliefLabels([{entry:ambiguous}],()=> '姜岚（同名待辨）').get(ambiguous),'姜岚（同名待辨）')
 const repeated={...entries[1],key:'repeat'}
 for(const order of [rows,[...rows].reverse()]){
  const labels=beliefLabels([...order,{entry:repeated},{entry:unknown}],identify)
  assert.deepEqual([...entries,repeated,unknown].map(item=>labels.get(item)),
   ['姜岚（对象 1）','姜岚（对象 2）','姜岚（对象 2）','姜岚（同名待辨）'])
 }
 assert.equal(beliefLabels([rows[0]],identify).get(entries[0]),'姜岚')
 const known=characterLabeler(timeline.records.filter(r=>r.type==='entity').map(r=>({id:r.id,kind:'character',...r.payload})))
 assert.deepEqual([...beliefLabels(rows,known).values()],['姜岚（同名 1）','姜岚（墨砚）'])
 const page=api.main(path,{id:ferry,section:'people'})
 const calls=[]
 const linked=await linkedCharacterPage(page,path,ferry,null,(action,p,options)=>{
  calls.push(action)
  if(action==='registeredCharacter')assert.deepEqual(options,{id:ferry,sourceDetails:true})
  return api[action](p,options)
 })
 assert.deepEqual(calls,['registration','registeredCharacter'],'the linked view reads one set of proofs for both names')
 const state=linked.items.find(i=>i.module==='core@2.state')
 const linkedRows=state.detail.fields.find(f=>f.kind==='belief').rows
 assert.equal(linkedRows.length,2)
 assert.deepEqual(linkedRows.map(({item,entry})=>entryView(item,entry).proof.freshness),['current','current'])
 assert.match(state.text,/姜岚（对象 1）.*仍在灯塔。.*姜岚（对象 2）.*已经离开。/)
 assert.doesNotMatch(state.text,/person:|墨砚|未公开别名/)
})

test('a shared alias is not an identity hint and reversing the directory does not renumber names',()=>{
 const rows=[{id:north,name:'姜岚',kind:'character',aliases:['师父']},{id:south,name:'姜岚',kind:'character',aliases:['师父','阿岚']},
  {id:'other',name:'阿岚',kind:'character'},{id:'place',name:'阿岚',kind:'place'}]
 for(const entries of [rows,[...rows].reverse()]){
  const identify=characterLabeler(entries)
  assert.equal(identify(north,'姜岚'),'姜岚（同名 1）')
  assert.equal(identify(south,'姜岚'),'姜岚（同名 2）')
  assert.equal(identify('other','阿岚'),'阿岚')
 }
})

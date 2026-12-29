import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from './fixture.mjs'
import {importStoryData,readStoryData,decideStoryRecord,storyRecordHistory} from '../src/story-data/store.js'
import {digest,contractHash,createSourceReader,validateRecord} from '../src/story-data/validate.js'
import {createStoryFixture} from './story-data-fixture.mjs'
import {perspectiveMenu,readPerspective,readStoryTime} from '../src/story-data/queries.js'

function fixture(){
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-')),{db}=createBook(root)
 const content=db.prepare('SELECT content FROM document_versions WHERE id=1').get().content
 const evidence=[{document_id:1,version_id:1,sha256:digest(content),paragraph:1,quote:'林澈关上灯。'}]
 const base=(id,type,payload)=>({schema_version:'1.0.0',id,type,title:'测试记录',summary:'来自测试正文的候选记录。',basis:'text',scope:{kind:'book',description:'测试书范围',targets:[]},story_time:{kind:'unknown',label:'未确定',after_event:null,before_event:null},evidence,author_note:'',links:[],payload})
 const person=base('char:lin','entity',{entity_kind:'character',name:'林澈',aliases:[],description:'守灯人。'})
 const belief=base('belief:father','knowledge',{holder:person.id,proposition:'父亲已经死亡。',stance:'believes',acquired_by:'told',trigger_event:null})
 const revelation=base('reveal:letter','revelation',{proposition:'信中声称父亲已经死亡。',presentation:'statement',speaker:person.id,about_record:belief.id})
 const batch=(records,op='import:one')=>({schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',operation:op,run:{id:op,producer:'model',method:'fixture-v1'},coverage:[{document_id:1,version_id:1,sha256:digest(content),status:'complete',note:'完整测试段落'}],records:records.map(record=>({expected_revision:null,record}))})
 const confirm=id=>{const r=readStoryData(root).records.find(r=>r.id===id);return decideStoryRecord(root,{operation:'approve:'+id+':'+r.revision,book_id:'test-book',id,expected_revision:r.revision,approval:'confirmed',author:'测试作者',reason:'确认这是人物的相信，并非世界事实。'})}
 return {root,db,base,person,belief,revelation,batch,confirm,evidence}
}
test('chapter searches and linked titles describe what the character believed, independent of editorial hindsight',()=>{
 const f=fixture();f.db.close()
 f.belief.title='守灯人误以为父亲已死'
 f.belief.summary='后来终于重逢。'
 f.belief.schema_version='1.1.0'
 f.belief.payload.topic='father:alive'
 importStoryData(f.root,f.batch([f.person,f.belief,f.revelation]))
 const read=(query,through_chapter=1)=>readStoryData(f.root,{type:'knowledge',query,through_chapter})
 const selected=read('已经死亡')
 assert.equal(selected.total,1)
 const title='林澈 · 相信「父亲已经死亡」'
 assert.equal(selected.records[0].display.title,title)
 assert.equal(selected.directory[f.belief.id].title,title)
 assert.equal(readStoryTime(f.root,{through_chapter:1,include_candidates:true}).directory[f.belief.id].title,title)
 for(const query of ['father:alive','误以为','重逢']){
  assert.equal(read(query).total,0)
  const original=readStoryData(f.root,{query,type:'knowledge'})
  assert.equal(original.total,1)
  assert.equal(original.directory[f.belief.id].title,f.belief.title)
  assert.equal(original.records[0].summary,f.belief.summary)
 }
 assert.deepEqual(selected.records[0].payload,f.belief.payload)
 assert.deepEqual(selected.records[0].evidence,f.belief.evidence)
})

test('separates beliefs/revelations/world facts, candidate views and confirmed versions',()=>{
 const f=fixture();f.db.close()
 const input=f.batch([f.person,f.belief,f.revelation]),first=importStoryData(f.root,input)
 assert.deepEqual(importStoryData(f.root,input),first)
 assert.equal(readStoryData(f.root).total,3)
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).total,0)
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).chapters.length,1)
 f.confirm(f.person.id);f.confirm(f.belief.id);f.confirm(f.revelation.id)
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).records[0].payload.stance,'believes')
 assert.equal(readStoryData(f.root,{audience:'reader',through_chapter:1}).records[0].type,'revelation')
 assert.equal(readStoryData(f.root,{type:'world_rule'}).total,0)
 const current=readStoryData(f.root).records.find(r=>r.id===f.belief.id),edited=structuredClone(f.belief);edited.payload.proposition='另一份尚未确认的猜测。'
 const update=f.batch([edited],'import:two');update.records[0].expected_revision=current.revision;importStoryData(f.root,update)
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).records[0].payload.proposition,'父亲已经死亡。')
 assert.equal(storyRecordHistory(f.root,f.belief.id).length,3)
 assert.throws(()=>importStoryData(f.root,{...update,operation:'import:three'}),/版本/)
})
test('rejects unsupported contracts, wrong books, stale writes, fabricated evidence and dangling references atomically',()=>{
 const f=fixture();f.db.close()
 for(const mutation of [b=>b.book_id='other',b=>b.contract_hash='x',b=>b.branch='other',b=>b.records[0].record.evidence[0].quote='原文不存在的引文',b=>b.records.push({expected_revision:null,record:f.belief})]){
  const b=structuredClone(f.batch([f.person]));mutation(b)
  if(b.records.length>1){b.records[1]=structuredClone(b.records[1]);b.records[1].record.payload.holder='missing'}
  assert.throws(()=>importStoryData(f.root,b))
  assert.equal(readStoryData(f.root).total,0)
 }
 const input=f.batch([f.person]);importStoryData(f.root,input)
 const conflict=structuredClone(input);conflict.records[0].record.summary='不同的内容';assert.throws(()=>importStoryData(f.root,conflict),/不同内容/)
 const stale=f.batch([f.person],'new-operation');assert.throws(()=>importStoryData(f.root,stale),/版本/)
})
test('tracks source revisions and preserves historical records after manuscript edits',()=>{
 const f=fixture();importStoryData(f.root,f.batch([f.person,f.belief]));f.confirm(f.person.id);f.confirm(f.belief.id)
 f.db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES (1,3,'accepted','林澈打开灯。','修订','2026-11-11')").run()
 f.db.prepare('UPDATE documents SET active_version_id=(SELECT max(id) FROM document_versions) WHERE id=1').run();f.db.close()
 assert.equal(readStoryData(f.root).records[0].freshness,'stale')
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).total,0)
 assert.equal(storyRecordHistory(f.root,f.belief.id).length,2)
 assert.throws(()=>f.confirm(f.belief.id),/过期/)
})
test('validates typed payloads, chronology, author authority and actual payoff',()=>{
 const f=fixture();f.db.close()
 const plan=f.base('plan:one','plan',{level:'chapter',parent:null,objective:'救出父亲。',steps:['抵达城门。'],expected_changes:[],constraints:[],reveal:[],withhold:[],selection:'selected',realized_events:[]})
 assert.throws(()=>validateRecord(plan),/作者规划/)
 plan.basis='author';plan.author_note='作者计划';assert.throws(()=>importStoryData(f.root,f.batch([plan])),/冒充作者/)
 const author=f.batch([plan]);author.run.producer='author';importStoryData(f.root,author)
 assert.equal(readStoryData(f.root,{type:'event'}).total,0)
 const a=f.base('event:a','event',{actors:[],location:null,action:'关灯。',outcome:'灯灭了。',motivation:'',scene:null}),b=structuredClone(a);b.id='event:b'
 a.links=[{relation:'before',target:b.id,explanation:'先发生'}];b.links=[{relation:'before',target:a.id,explanation:'错误顺序'}]
 assert.throws(()=>importStoryData(f.root,f.batch([a,b],'cycle')),/循环/)
 const bad=structuredClone(f.person);bad.story_time.kind='relative';assert.throws(()=>validateRecord(bad),/边界/)
})
test('complete typed fixture, chapter cutoff, reference browsing and history',()=>{
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-catalog-'))
 createStoryFixture(root)
 const all=readStoryData(root,{limit:100})
 assert.equal(Object.keys(all.counts).length,13)
 assert.equal(readStoryData(root,{through_chapter:1,type:'revelation'}).total,0)
 assert.equal(readStoryData(root,{through_chapter:3,type:'revelation'}).total,1)
 assert.equal(readStoryData(root,{id:'state:injured'}).records[0].story_time.before_event,'event:healing')
 assert.ok(readStoryData(root,{subject:'person:lin'}).total>=5)
 assert.equal(readStoryData(root,{query:'认知不存在'}).total,0)
 assert.equal(storyRecordHistory(root,'person:lin')[0].record.payload.name,'林澈')
})
test('dependency changes require review, while a pending candidate preserves confirmed support',()=>{
 const f=fixture();f.db.close();importStoryData(f.root,f.batch([f.person,f.belief]));f.confirm(f.person.id);f.confirm(f.belief.id)
 const current=readStoryData(f.root).records.find(r=>r.id===f.person.id),changed=structuredClone(f.person);changed.payload.description='作者尚未确认的新档案描述。'
 const update=f.batch([changed],'entity-update');update.records[0].expected_revision=current.revision;importStoryData(f.root,update)
 assert.deepEqual(readStoryData(f.root,{id:f.belief.id}).records[0].related_changed,[])
 f.confirm(f.person.id)
 assert.deepEqual(readStoryData(f.root,{id:f.belief.id}).records[0].related_changed,[f.person.id])
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1}).total,0)
 assert.throws(()=>f.confirm(f.belief.id),/关联依据/)
 const belief=readStoryData(f.root,{id:f.belief.id}).records[0]
 const decision=decideStoryRecord(f.root,{operation:'reject-candidate',book_id:'test-book',id:belief.id,expected_revision:belief.revision,approval:'rejected',author:'作者',reason:'先拒绝待复核版本'})
 assert.ok(readStoryData(f.root,{id:belief.id}).records[0].confirmed_revision)
 decideStoryRecord(f.root,{operation:'withdraw-confirmation',book_id:'test-book',id:belief.id,expected_revision:decision.revision,approval:'withdrawn',author:'作者',reason:'撤回确认'})
 assert.equal(readStoryData(f.root,{id:belief.id}).records[0].confirmed_revision,null)
})

test('restricted metadata hides later chapter titles even before extraction',()=>{
 const f=fixture();f.db.close()
 const view=readStoryData(f.root,{audience:'reader',through_chapter:1})
 assert.equal(view.chapters.length,1);assert.equal(view.records.length,0)
 assert.throws(()=>readStoryData(f.root,{audience:'character',through_chapter:1}),/持有人/)
})

test('history follows append order even when timestamps move backwards',()=>{
 const f=fixture();importStoryData(f.root,f.batch([f.person]));f.confirm(f.person.id)
 const expected=storyRecordHistory(f.root,f.person.id)
 f.db.prepare('UPDATE lg_story_data_revisions SET created_at=? WHERE id=?').run('2099-01-01',expected[0].revision)
 f.db.prepare('UPDATE lg_story_data_revisions SET created_at=? WHERE id=?').run('2000-01-01',expected[1].revision);f.db.close()
 const actual=storyRecordHistory(f.root,f.person.id)
 assert.equal(actual[0].revision,expected[0].revision);assert.equal(actual[1].previous,actual[0].revision)
})

test('author name checks retain only identity fields and changed evidence positions',async()=>{
 const {readCharacterIndex,readNarrativeRecords}=await import('../src/story-data/queries.js')
 const f=fixture()
 importStoryData(f.root,f.batch([f.person,f.belief]))
 assert.throws(()=>readCharacterIndex(f.root),/范围/)
 assert.equal(readCharacterIndex(f.root,1)[0].freshness,'current')
 f.db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES (1,3,'accepted','修订后的正文。','修订','2026-11-11')").run()
 f.db.prepare('UPDATE documents SET active_version_id=(SELECT max(id) FROM document_versions) WHERE id=1').run()
 f.db.close()
 assert.equal(readNarrativeRecords(f.root,1).length,0)
 const rows=readCharacterIndex(f.root,1)
 assert.equal(rows.length,1)
 assert.equal(rows[0].freshness,'stale')
 assert.equal(rows[0].id,f.person.id)
 assert.deepEqual(rows[0].payload,{entity_kind:'character',name:'林澈',aliases:[]})
 assert.deepEqual(rows[0].evidence,[{document_id:1,version_id:1}])
 const review=readCharacterIndex(f.root,1,{reviewPositions:true})
 assert.deepEqual(review[0].evidence,[{document_id:1,version_id:1,paragraph:1}])
 assert.doesNotMatch(JSON.stringify(review),/守灯人|关上灯|死亡|quote|sha256|author_note|summary|coverage|run_id/)
 assert.ok(!/守灯人|关上灯|死亡|author_note|summary|coverage|run_id/.test(JSON.stringify(rows)))
})

test('candidate chapters do not shift reading cutoffs and removed sources leave only history',t=>{
 const f=fixture()
 t.after(()=>f.db.close())
 importStoryData(f.root,f.batch([f.person,f.belief]))
 f.confirm(f.person.id)
 f.db.prepare("INSERT INTO documents(id,kind,slug,title,state,sequence,created_at,updated_at) VALUES(99,'chapter','other','候选章','candidate',0,'now','now')").run()
 const active=()=>readStoryData(f.root,{through_chapter:1,active_only:true})
 assert.deepEqual(active().chapters.map(c=>c.id),[1,3,5])
 assert.equal(active().total,2)
 assert.equal(perspectiveMenu(f.root,1).people.length,1)
 for(const [table,flag] of [['documents','archived'],['documents','candidate'],['document_versions','rejected'],['document_versions','candidate']]){
  const set=f.db.prepare('UPDATE '+table+' SET state=? WHERE id=1')
  set.run(flag)
  assert.equal(perspectiveMenu(f.root).people.length,0)
  assert.equal(active().total,0)
  assert.equal(readStoryData(f.root,{id:f.person.id}).records[0].freshness,'unavailable')
  assert.throws(()=>f.confirm(f.belief.id),/过期|无效/)
  assert.equal(storyRecordHistory(f.root,f.person.id).length,2)
  set.run('accepted')
  assert.equal(perspectiveMenu(f.root,1).people.length,1)
 }
})

test('scene references depend on a readable parent even when the scene itself did not change',t=>{
 const f=fixture()
 t.after(()=>f.db.close())
 const text=f.db.prepare('SELECT content FROM document_versions WHERE id=2').get().content
 const source={document_id:2,version_id:2,paragraph:1,quote:text,sha256:digest(text)}
 f.person.evidence=[source]
 const input=f.batch([f.person])
 input.coverage=[{...source,status:'complete',note:'场景'}]
 importStoryData(f.root,input)
 f.confirm(f.person.id)
 const active=()=>perspectiveMenu(f.root).people.length
 assert.equal(active(),1)
 for(const [table,id] of [['documents',2],['document_versions',2],['documents',1],['document_versions',1]]){
  const set=f.db.prepare('UPDATE '+table+' SET state=? WHERE id=?')
  set.run('candidate',id)
  assert.equal(active(),0,table+id)
  set.run('accepted',id)
  assert.equal(active(),1,table+id)
 }
 f.db.prepare('UPDATE documents SET active_version_id=NULL WHERE id=1').run()
 assert.equal(active(),1,'a chapter without its own edition may still use scene text')
})

function nextChapter(f){
 const text='阿远看见船入港。'
 f.db.prepare('UPDATE document_versions SET content=? WHERE id=3').run(text)
 return {document_id:3,version_id:3,sha256:digest(text),paragraph:1,quote:text}
}
test('character views require cited participants and scenes without hiding independent author records',t=>{
 const f=fixture()
 t.after(()=>f.db.close())
 const e2=nextChapter(f)
 const atPier=(id,type,payload)=>({...f.base(id,type,payload),evidence:[e2]})
 const friend=atPier('entity:yuan','entity',{entity_kind:'character',name:'阿远',aliases:[],description:'船夫。'})
 const scene=atPier('scene:pier','scene',{pov:friend.id,narrator:'第三人称',location:null,participants:[friend.id,f.person.id],
   purpose:'接人。',opening:'阿远等候。',ending:'船进港。'})
 const event=(id,actors,scene=null)=>atPier(id,'event',{actors,location:null,action:'走到码头。',outcome:'船入港。',motivation:'',scene})
 const solo=event('event:solo',[friend.id]),shared=event('event:both',[friend.id,f.person.id])
 const visit=event('event:scene',[friend.id],scene.id)
 const belief=atPier('knowledge:arrival','knowledge',{holder:friend.id,proposition:'船已进港。',stance:'believes',acquired_by:'told',trigger_event:visit.id})
 belief.story_time={kind:'all',label:'当前范围',after_event:null,before_event:null}
 const input=f.batch([friend,solo,shared,scene,visit,belief,f.person])
 input.coverage.push({...e2,status:'complete',note:'第二章'})
 importStoryData(f.root,input)
 const available=()=>perspectiveMenu(f.root,2).events.map(e=>e.id).sort()
 const ask={audience:'character',subject:friend.id,event:visit.id,through_chapter:2,phase:'after'}
 for(const record of [friend,solo,shared,visit,belief])f.confirm(record.id)
 assert.deepEqual(available(),[solo.id])
 f.confirm(scene.id)
 assert.deepEqual(available(),[solo.id])
 f.confirm(f.person.id)
 assert.deepEqual(available(),[shared.id,visit.id,solo.id])
 assert.equal(readPerspective(f.root,ask).payload.items.length,1)
 f.db.prepare("UPDATE documents SET state='archived' WHERE id=1").run()
 assert.deepEqual(available(),[solo.id])
 const here={...ask,through_chapter:1}
 assert.throws(()=>readPerspective(f.root,here),/事件/)
 assert.throws(()=>readStoryTime(f.root,{subject:friend.id,event:visit.id,phase:'after',through_chapter:1}),/事件/)
 assert.deepEqual(readPerspective(f.root,{...here,event:solo.id}).payload.items,[])
 assert.equal(readStoryData(f.root,{audience:'character',holder:friend.id,through_chapter:1}).total,0)
 assert.equal(readStoryData(f.root,{type:'event',active_only:true}).total,3)
 assert.equal(storyRecordHistory(f.root,shared.id).length,2)
 f.db.prepare("UPDATE documents SET state='accepted' WHERE id=1").run()
 assert.equal(readPerspective(f.root,ask).payload.items.length,1)
})

test('later confirmed identity edits do not invalidate an earlier chapter at its own boundary',t=>{
 const f=fixture()
 t.after(()=>f.db.close())
 const e2=nextChapter(f)
 importStoryData(f.root,f.batch([f.person,f.belief]))
 f.confirm(f.person.id);f.confirm(f.belief.id)
 const before=()=>readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:1})
 const original=before()
 assert.equal(original.total,1)
 const newer=structuredClone(f.person)
 newer.payload.name='新称谓'
 newer.evidence=[e2]
 const input=f.batch([newer],'person:changed')
 input.coverage=[{...e2,status:'complete',note:'新身份'}]
 input.records[0].expected_revision=readStoryData(f.root,{id:f.person.id}).records[0].revision
 importStoryData(f.root,input)
 f.confirm(newer.id)
 assert.deepEqual(before().records,original.records)
 assert.equal(readStoryData(f.root,{audience:'character',holder:f.person.id,through_chapter:2}).total,0)
 assert.equal(perspectiveMenu(f.root,1).people[0].name,'林澈')
})

test('the default character menu cannot bind an approved event to a pending identity',t=>{
 const f=fixture()
 t.after(()=>f.db.close())
 const e2=nextChapter(f)
 importStoryData(f.root,f.batch([f.person]))
 f.confirm(f.person.id)
 const newer=structuredClone(f.person)
 newer.payload.name='暂用姓名'
 const event=f.base('event:new','event',{actors:[f.person.id],location:null,action:'走上桥。',outcome:'停住。',motivation:'',scene:null})
 event.evidence=[e2]
 const update=f.batch([newer,event],'new-name:event')
 update.coverage.push({...e2,status:'complete',note:'第二章'})
 update.records[0].expected_revision=readStoryData(f.root,{id:f.person.id}).records[0].revision
 importStoryData(f.root,update)
 f.confirm(event.id)
 const menu=()=>perspectiveMenu(f.root)
 assert.equal(menu().people[0].name,'林澈')
 assert.deepEqual(menu().events,[])
 assert.deepEqual(menu(),perspectiveMenu(f.root,menu().chapters))
 assert.equal(readStoryData(f.root,{type:'event'}).total,1)
 f.confirm(f.person.id)
 assert.equal(menu().people[0].name,'暂用姓名')
 assert.deepEqual(menu().events.map(r=>r.id),[event.id])
})

function linkedEditions(t,change=()=>{}){
 const f=fixture()
 t.after(()=>f.db.close())
 const later=nextChapter(f)
 importStoryData(f.root,f.batch([f.person]))
 const both=structuredClone(f.person)
 both.evidence.push(later)
 both.payload.description='后文专属的来历。'
 change(both)
 const at=(n,options={})=>readStoryData(f.root,{through_chapter:n,...options}).records
 const extend=(record,op,add=[])=>{
  const input=f.batch([record,...add],op)
  input.records[0].expected_revision=at(2).find(r=>r.id===f.person.id).revision
  input.coverage.push({...later,status:'complete',note:'第二章'})
  return importStoryData(f.root,input)
 }
 const note=f.base('analysis:one','analysis',{about:[f.person.id],dimension:'rhythm',assessment:'转折过快。',limitations:['只看一段。']})
 extend(both,'enrich',[f.belief,note])
 const belief=(n)=>at(n).find(r=>r.id===f.belief.id)
 return {...f,both,at,extend,beliefAt:belief}
}

test('later candidate evidence cannot retroactively change a bounded identity reference',t=>{
 const f=linkedEditions(t)
 const read=()=>f.at(1,{active_only:true})
 const initial=read()
 assert.deepEqual(f.beliefAt(1).related_changed,[])
 assert.deepEqual(f.at(1).find(r=>r.type==='analysis').related_changed,[f.person.id])
 assert.doesNotMatch(JSON.stringify(initial),/后文专属|阿远看见/)
 assert.equal(initial.find(r=>r.type==='entity').payload.description,f.person.payload.description)
 const amended=structuredClone(f.both)
 amended.payload.description='第二版的后文专属内容。'
 f.extend(amended,'revise-later')
 assert.deepEqual(read(),initial)
 assert.deepEqual(f.beliefAt(1).related_changed,[])
 assert.deepEqual(f.beliefAt(2).related_changed,[f.person.id])
 assert.throws(()=>f.confirm(f.belief.id),/关联依据/)
 assert.equal(f.at(1,{confirmed_only:true}).length,0)
 assert.equal(f.at(1,{audience:'character',holder:f.person.id}).length,0)
 assert.deepEqual(f.at(1,{audience:'reader'}),[])
})

for(const [label,patch] of [
 ['changed name',r=>{r.payload.name='林大夫'}],
 ['changed alias',r=>{r.payload.aliases=['林大夫']}],
 ['changed scope',r=>{r.scope.description='别的片段'}],
 ['only a later source',r=>{r.evidence.shift()}],
 ['changed old quote',r=>{r.evidence[0].quote='林澈关上灯'}]
]){
 test('do not bind an earlier candidate through '+label,t=>{
  const f=linkedEditions(t,patch)
  assert.deepEqual(f.beliefAt(1).related_changed,[f.person.id])
  assert.deepEqual(f.beliefAt(2).related_changed,[])
 })
}

test('a later approval keeps earlier participants provisional with no future confirmation handle',t=>{
 const f=linkedEditions(t)
 const initial=f.at(1,{active_only:true})
 const later=f.confirm(f.person.id)
 assert.deepEqual(f.beliefAt(1).related_changed,[])
 assert.deepEqual(f.at(1,{active_only:true}),initial)
 assert.equal(f.at(2).find(r=>r.id===f.person.id).confirmed_revision,later.revision)
 assert.deepEqual(f.at(1,{confirmed_only:true}),[])
 assert.equal(f.at(1).find(r=>r.type==='entity').approval,'candidate')
})

for(const approval of ['withdrawn','rejected']){
 test('a '+approval+' person edition cannot be rebound by repeating the candidate',t=>{
  const f=linkedEditions(t)
  if(approval==='withdrawn')f.confirm(f.person.id)
  const current=f.at(2).find(r=>r.id===f.person.id)
  decideStoryRecord(f.root,{operation:'deny:'+approval,book_id:'test-book',id:f.person.id,
   expected_revision:current.revision,approval,author:'测试作者',reason:'该版依据不充分'})
  assert.deepEqual(f.beliefAt(1).related_changed,[f.person.id])
  f.extend(f.both,'repeat')
  assert.deepEqual(f.beliefAt(1).related_changed,[f.person.id])
  assert.deepEqual(f.at(1,{audience:'character',holder:f.person.id}),[])
 })
}

test('one selection can reuse edition text without trusting a different quotation, hash, location or later selection',()=>{
 const {db,evidence:[ref]}=fixture()
 try{
  let reads=0
  const lookup=createSourceReader({prepare(sql){
   const stmt=db.prepare(sql)
   return {get(id){reads++;return stmt.get(id)}}
  }})
  assert.equal(lookup({...ref,document_id:2}),'unavailable')
  assert.equal(lookup(ref),'current')
  assert.equal(lookup({...ref,quote:'海风停了。'}),'current')
  assert.equal(lookup({...ref,quote:'天亮了。'}),'invalid')
  assert.equal(lookup({...ref,sha256:digest('别的版本')}),'invalid')
  assert.equal(lookup({...ref,paragraph:2}),'invalid')
  assert.equal(reads,1)
  db.prepare("UPDATE document_versions SET content='海风停了。' WHERE id=1").run()
  assert.equal(createSourceReader(db)(ref),'invalid')
  db.prepare("UPDATE documents SET state='archived' WHERE id=1").run()
  assert.equal(createSourceReader(db)(ref),'unavailable')
 }finally{db.close()}
})

test('a retained version number cannot share its paragraph cache with another book',()=>{
 const a=fixture(),b=fixture()
 try{
  const ref=a.evidence[0]
  b.db.prepare("UPDATE document_versions SET content='旧船尚未靠岸。' WHERE id=1").run()
  const left=createSourceReader(a.db),right=createSourceReader(b.db)
  assert.equal(left(ref),'current')
  assert.equal(right(ref),'invalid')
  assert.equal(left(ref),'current')
 }finally{a.db.close();b.db.close()}
})

test('a visible observation does not reveal its later endpoint or silently become permanent',async()=>{
 const {readChapterRecords}=await import('../src/story-data/queries.js')
 const {readStoryPage}=await import('../src/story-data/read-model.js')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-time-bounds-'))
 createStoryFixture(root)
 const state=records=>records.find(r=>r.id==='state:injured')
 const full=readStoryData(root,{limit:100}).records
 const before=state(full)
 const options={through_chapter:2,include_candidates:true,subject:'person:lin',event:'event:injury'}
 const early=readStoryTime(root,options)
 const selected=readChapterRecords(root,3,[3])
 for(const records of [early.records,readStoryPage(root,{through_chapter:2}).records,selected]){
  assert.doesNotMatch(JSON.stringify(records),/event:healing|愈合/)
  const part=state(records)
  assert.equal(part.revision,before.revision)
  assert.deepEqual(part.evidence,before.evidence)
  assert.equal(part.story_time.after_event,'event:injury')
  assert.equal(part.story_time.before_event,null)
  assert.equal(part.time_incomplete,true)
  assert.equal(part.story_time.kind,'relative')
  assert.equal(records.find(r=>r.id==='event:injury').links.length,0)
 }
 assert.equal(state(early.character.certain),undefined)
 assert.ok(state(early.character.uncertain))
 const beforeInjury=readStoryTime(root,{...options,phase:'before'}).character
 assert.equal(state(beforeInjury.uncertain),undefined)
 const complete=readStoryTime(root,{...options,through_chapter:3})
 assert.ok(state(complete.character.certain))
 assert.equal(state(complete.records).story_time.before_event,'event:healing')
 assert.equal(state(readChapterRecords(root,3,[3,5])).story_time.label,before.story_time.label)
 assert.deepEqual(readStoryData(root,{limit:100}).records,full)
})

test('a confirmed belief with an unseen endpoint stays uncertain in the character projection',()=>{
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-belief-time-'))
 const batch=createStoryFixture(root)
 const belief=structuredClone(batch.records.find(r=>r.record.type==='knowledge').record)
 const state=batch.records.find(r=>r.record.id==='state:injured').record
 belief.story_time={...state.story_time}
 const prior=readStoryData(root,{id:belief.id}).records[0]
 importStoryData(root,{...batch,operation:'belief:interval',run:{...batch.run,id:'belief:interval'},
   records:[{record:belief,expected_revision:prior.revision}]})
 for(const id of ['person:lin','event:healing','event:injury',belief.id]){
  const row=readStoryData(root,{id}).records[0]
  decideStoryRecord(root,{id:row.id,book_id:batch.book_id,operation:'approve:'+row.revision,
   expected_revision:row.revision,approval:'confirmed',author:'测试作者',reason:'合成时序例'})
 }
 const ask={audience:'character',subject:'person:lin',event:'event:injury',phase:'after'}
 const early=readPerspective(root,{...ask,through_chapter:2})
 assert.deepEqual(early.payload.items,[])
 assert.equal(early.receipt.uncertain,1)
 assert.doesNotMatch(JSON.stringify(early),/healing|愈合/)
 const full=readPerspective(root,{...ask,through_chapter:3})
 assert.equal(full.payload.items.length,1)
 assert.equal(full.payload.items[0].proposition,belief.payload.proposition)
 assert.deepEqual(readPerspective(root,{...ask,event:'event:healing',through_chapter:3}).payload.items,[])
})

test('forward links require an explicit previous observation of the same subject and facet',async()=>{
 const {storyDirectory}=await import('../src/story-data/presentation.js')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-links-'))
 const batch=createStoryFixture(root)
 const r=id=>batch.records.find(x=>x.record.id===id).record
 const prior=r('state:injured')
 const after={...prior,id:'state:recovered',title:'右臂已愈合',story_time:r('event:healing').story_time,
  payload:{...prior.payload,previous_record:prior.id,trigger_event:'event:healing',value:'伤口已经愈合。'},
  evidence:r('event:healing').evidence}
 importStoryData(root,{...batch,operation:'state:later',run:{...batch.run,id:'state:later'},
  records:[{record:after,expected_revision:null}]})
 const dir=n=>readStoryData(root,{through_chapter:n,id:prior.id,limit:1}).directory
 const next=[{id:after.id,approval:'candidate'}]
 assert.equal(dir(2)[prior.id].successors,undefined)
 assert.deepEqual(dir(3)[prior.id].successors,next)
 assert.deepEqual(readStoryTime(root,{include_candidates:true,through_chapter:3}).directory[prior.id].successors,next)
 const active={approval:'confirmed',freshness:'current',related_changed:[]}
 const first={...prior,...active},second={...after,...active}
 const edited=(id,delta)=>({...second,id,payload:{...second.payload,...delta}})
 const many=storyDirectory([first,second,
  edited('another-person',{subject:'person:yuan'}),edited('another-facet',{facet:'衣着'}),
  edited('no-edge',{previous_record:null}),{...second,id:'old',freshness:'stale'},
  {...second,id:'declined',approval:'rejected'},{...second,id:'hold',related_changed:['anything']},
  {...second,id:'alternative',approval:'candidate'}])
 assert.deepEqual(many[first.id].successors,[{id:second.id,approval:'confirmed'},{id:'alternative',approval:'candidate'}])
 assert.equal(storyDirectory([{...first,approval:'withdrawn'},second])[first.id].successors,undefined)
 assert.equal(storyDirectory([second])[second.id].successors,undefined)
 const belief={...r('knowledge:death'),...active}
 assert.equal(storyDirectory([belief,{...belief,id:'x',payload:{...belief.payload,previous_record:belief.id}}])[belief.id].successors,undefined)
})

test('a missing time anchor does not supply an offset, its label or a link explanation',async()=>{
 const {projectTimeBounds}=await import('../src/story-data/temporal.js')
 const row={id:'event:now',type:'event',links:[
   {target:'event:later',relation:'simultaneous',explanation:'后文'},
   {target:'event:here',relation:'overlaps',explanation:'同地'}],
   story_time:{kind:'relative',label:'后文之前',after_event:null,before_event:null,
    offset:{anchor_event:'event:later',anchor_point:'start',unit:'day',min:-1,max:-1}}}
 const here={id:'event:here',type:'event',links:[],story_time:{kind:'unknown'}}
 const [projected]=projectTimeBounds([row,here])
 assert.doesNotMatch(JSON.stringify(projected),/later|后文|offset/)
 assert.deepEqual(projected.links,[row.links[1]])
 assert.equal(projected.story_time.kind,'unknown')
 assert.equal(projected.time_incomplete,true)
 assert.equal(row.story_time.offset.anchor_event,'event:later')
 assert.equal(row.links.length,2)
})

test('chapter-only display metadata does not inherit the other chapters in the cutoff',async()=>{
 const {readChapterRecords}=await import('../src/story-data/queries.js')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-scope-'))
 createStoryFixture(root)
 const lin=rows=>rows.find(r=>r.id==='person:lin')
 const one=lin(readChapterRecords(root,1,[1]))
 const later=lin(readChapterRecords(root,3,[1]))
 assert.deepEqual(later.display,one.display)
 assert.ok(lin(readChapterRecords(root,3,[1,3,5])).display.related_count>one.display.related_count)
 assert.ok(readChapterRecords(root,3,[1]).every(r=>r.evidence.length&&r.display.source_chapters.every(n=>n===1)))
})

test('title lookup remains complete past the time graph limit without exposing claims',async()=>{
 const {readSummaryIndex,readNarrativeRecords}=await import('../src/story-data/queries.js')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-story-title-'))
 const data=createStoryFixture(root)
 assert.throws(()=>readSummaryIndex(root),/范围/)
 const before=readSummaryIndex(root,1)
 assert.equal(before.some(r=>r.id==='event:healing'),false)
 const template=data.records.find(x=>x.record.id==='rule:tide').record
 for(let i=0;i<4;i++){
  const operation='title:'+i
  const records=Array.from({length:1250},(_,n)=>({expected_revision:null,record:{
   ...template,id:operation+':'+n,title:'灯塔规则'+(i*1250+n),summary:'不能作为标题或证据返回。'
  }}))
  importStoryData(root,{...data,operation,run:{...data.run,id:operation},records})
 }
 assert.throws(()=>readNarrativeRecords(root,1),/5000/)
 const {readChapterRecords}=await import('../src/story-data/queries.js')
 assert.throws(()=>readChapterRecords(root,3,[]),/来源/)
 assert.throws(()=>readChapterRecords(root,undefined,[5]),/范围/)
 const selected=readChapterRecords(root,3,[5])
 assert.ok(selected.some(r=>r.id==='event:healing'))
 assert.ok(selected.length<20&&selected.every(r=>r.evidence.length&&r.evidence.every(e=>e.document_id===5)))
 assert.deepEqual(readChapterRecords(root,1,[5]),[])
 assert.equal(readChapterRecords(root,3,[1]).filter(r=>r.type==='world_rule').length,5001)
 const {readPlanningIndex}=await import('../src/story-data/queries.js')
 assert.throws(()=>readPlanningIndex(root),/范围/)
 const planning=readPlanningIndex(root,1)
 assert.equal(planning.filter(r=>r.type==='world_rule').length,5001)
 assert.equal(planning.some(r=>r.id==='event:healing'),false)
 const last=planning.find(r=>r.id==='title:3:1249')
 assert.equal(last.payload.statement,template.payload.statement)
 assert.deepEqual(last.evidence,[{document_id:1,version_id:1,paragraph:3}])
 assert.ok(!planning.some(r=>r.display||r.run_id||r.evidence.some(e=>e.quote||e.sha256)))
 const {readStoryOverview,collectStoryView}=await import('../src/story-data/read-model.js')
 const overview=readStoryOverview(root,{through_chapter:1,active_only:true})
 assert.equal(overview.capabilities.timeline_limit,'records')
 assert.equal(overview.counts.world_rule,5001)
 assert.throws(()=>collectStoryView(root,{through_chapter:1}),/5000/)
 const rows=readSummaryIndex(root,1)
 assert.equal(rows.length,before.length+5000)
 assert.equal(rows.some(r=>r.type==='entity'&&r.payload.entity_kind==='character'),false)
 assert.deepEqual(rows.find(r=>r.id==='title:3:1249'),{id:'title:3:1249',type:'world_rule',title:'灯塔规则4999',
  approval:'candidate',freshness:'current',evidence:[{document_id:1,version_id:1}]})
})

test('event pages filter actual actors rather than a character mentioned in a link',()=>{
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-event-pages-'))
 const data=createStoryFixture(root)
 const seed=data.records.find(x=>x.record.id==='event:healing').record
 const record={...seed,id:'event:link',payload:{...seed.payload,actors:['person:yuan']},
  links:[{relation:'reveals',target:'person:lin',explanation:'船夫从线索中发现守灯人的身份。'}]}
 importStoryData(root,{...data,operation:'linked-event',records:[{record,expected_revision:null}]})
 const query={type:'event',active_only:true}
 assert.equal(readStoryData(root,{...query,subject:'person:lin'}).total,3)
 const own=readStoryData(root,{...query,participant:'person:lin',limit:1,offset:1})
 assert.equal(own.total,2)
 assert.equal(own.records[0].id,'event:healing')
 assert.deepEqual(own.event_chapters,[2,3])
 const byChapter=n=>readStoryData(root,{...query,participant:'person:lin',source_chapter:n})
 assert.deepEqual(byChapter(2).records.map(r=>r.id),['event:injury'])
 assert.deepEqual(byChapter(3).event_chapters,[2,3])
 assert.equal(byChapter(1).total,0)
 for(const n of [4,'2',0,null])assert.throws(()=>byChapter(n),/来源章/)
 assert.throws(()=>readStoryData(root,{...query,source_chapter:3,through_chapter:2}),/来源章/)
 assert.throws(()=>readStoryData(root,{type:'entity',source_chapter:2}),/来源章/)
 assert.equal(readStoryData(root,{...query,participant:'person:yuan'}).total,1)
 assert.throws(()=>readStoryData(root,{type:'thread',participant:'person:yuan'}),/人物栏目/)
})

test('an observed event stays available for author planning before a linked consequence is in range',async()=>{
 const {readPlanningIndex,readNarrativeRecords}=await import('../src/story-data/queries.js')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-event-cut-'))
 const batch=createStoryFixture(root)
 const injury=batch.records.find(r=>r.record.id==='event:injury').record
 const target='event:healing'
 const link=relation=>({...injury.links[0],relation})
 const extra=(part,patch)=>({expected_revision:null,record:{...injury,id:'event:'+part,...patch}})
 const more=[
  extra('effect',{links:['before','causes','motivates','enables'].map(link)}),
  extra('statement',{basis:'character_statement',links:[link('motivates')]}),
  extra('second-role',{links:[link('causes'),link('reveals')]}),
  extra('scope',{links:[link('motivates')],scope:{...injury.scope,targets:[target]}}),
  extra('time',{links:[link('enables')],story_time:{...injury.story_time,kind:'relative',before_event:target}}),
  extra('guess',{basis:'inference',links:[link('causes')]})
 ]
 importStoryData(root,{...batch,operation:'add-edges',run:{...batch.run,id:'add-edges'},records:more})
 const plan=n=>new Map(readPlanningIndex(root,n).map(x=>[x.id,x]))
 const early=plan(2)
 assert.equal(early.has(target),false)
 for(const id of ['injury','effect','statement']){
  const record=early.get('event:'+id)
  assert.deepEqual(record.dependencies,['person:lin'])
  assert.doesNotMatch(JSON.stringify(record),/event:healing|愈合/)
 }
 assert.equal(early.get('event:statement').basis,'character_statement')
 for(const id of ['second-role','scope','time','guess'])
  assert.ok(early.get('event:'+id).dependencies.includes(target),id)
 assert.ok(early.get('state:injured').dependencies.includes('event:injury'))
 const late=plan(3)
 assert.ok(late.get('event:injury').dependencies.includes(target))
 assert.equal(late.has(target),true)
 // No changed links or permissions on the archive, other reading views or the stored record.
 const full=readNarrativeRecords(root,2).find(r=>r.id==='event:effect')
 assert.deepEqual(full.links,['causes','motivates','enables'].map(link))
 assert.ok(full.dependencies.includes(target))
 assert.equal(storyRecordHistory(root,'event:injury').length,1)
 const head=late.get(target)
 decideStoryRecord(root,{book_id:batch.book_id,id:target,operation:'withdraw-event',
  expected_revision:head.revision,approval:'rejected',author:'测试',reason:'无据'})
 assert.ok(!plan(2).has('event:injury'))
})

test('a later edition of the consequence can add proof but cannot rewrite the event at an earlier cutoff',async()=>{
 const {readPlanningIndex}=await import('../src/story-data/queries.js')
 for(const variant of ['additional-proof','changed-action','lost-source','changed-link','same-role']){
  const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-event-edition-'))
  const batch=createStoryFixture(root)
  const from=id=>batch.records.find(x=>x.record.id===id).record
  const injury=from('event:injury'),healing=from('event:healing'),person=from('person:lin')
  const inspect=n=>new Map(readPlanningIndex(root,n).map(r=>[r.id,r]))
  const current=inspect(3)
  const submit=(operation,records)=>importStoryData(root,{...batch,operation,run:{...batch.run,id:operation},records})
  // At chapter 2, the old downstream candidate loses its binding to a
  // revised participant. The new edition also cites chapter 3.
  const affected={...injury,id:'event:affected',links:[]}
  const {revisions}=submit('initial',[{record:affected,expected_revision:null}])
  const input={...affected,evidence:[...affected.evidence,...healing.evidence],links:injury.links}
  if(variant==='changed-action')input.payload={...input.payload,action:'她走出了医馆。'}
  if(variant==='lost-source')input.evidence=healing.evidence
  if(variant==='changed-link')input.links=[{...injury.links[0],relation:'causes'}]
  const trigger={...injury,id:'event:trigger',links:[{relation:'motivates',target:affected.id,explanation:'后续处置。'}]}
  if(variant==='same-role')trigger.scope={...trigger.scope,targets:[affected.id]}
  submit('second',[
   {record:{...person,payload:{...person.payload,description:'修订过的人物简介。'}},expected_revision:current.get(person.id).revision},
   {record:input,expected_revision:revisions[affected.id]},{record:trigger,expected_revision:null}
  ])
  const early=inspect(2),late=inspect(3)
  assert.equal(early.has(affected.id),false,variant)
  assert.equal(early.get(trigger.id).dependencies.includes(affected.id),variant!=='additional-proof',variant)
  assert.ok(late.has(affected.id)&&late.get(trigger.id).dependencies.includes(affected.id),variant)
  assert.doesNotMatch(JSON.stringify(early.get(trigger.id)),/医馆|后续处置/)
 }
})

test('a stale or missing target is not a future event',async()=>{
 const {readPlanningIndex}=await import('../src/story-data/queries.js')
 const {DatabaseSync}=await import('node:sqlite')
 const root=mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-event-changed-'))
 const batch=createStoryFixture(root)
 const seed=batch.records.find(x=>x.record.id==='event:injury').record
 const record={...seed,id:'event:first',links:[{...seed.links[0],relation:'causes'}]}
 importStoryData(root,{...batch,operation:'edge',run:{...batch.run,id:'edge'},records:[{record,expected_revision:null}]})
 const changed=n=>readPlanningIndex(root,n).find(r=>r.id===record.id).dependencies
 const db=new DatabaseSync(join(root,'.literarygiant','story.sqlite3'))
 try{
  db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES(321,5,2,'draft','改过的第三章。','改稿','2026-12-28')").run()
  db.prepare('UPDATE documents SET active_version_id=321 WHERE id=5').run()
  assert.ok(changed(2).includes('event:healing'))
  assert.ok(changed(3).includes('event:healing'))
  db.prepare("UPDATE documents SET state='archived',active_version_id=5 WHERE id=5").run()
  assert.ok(changed(2).includes('event:healing'))
 }finally{db.close()}
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,existsSync,symlinkSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import Ajv from 'ajv/dist/2020.js'
import schema from '../src/story-data/read-api-v1.json' with {type:'json'}
import {createStoryFixture} from './story-data-fixture.mjs'
import {readStoryPage,readStoryTimeline,readStoryOverview,collectStoryView} from '../src/story-data/read-model.js'
import {watchStory} from '../src/story-data/watch.js'
import {openBook} from '../src/read.js'
import {exportStorySnapshot,readStorySnapshot} from '../src/story-data/snapshot.js'
import {decideStoryRecord,importStoryData,readStoryData} from '../src/story-data/store.js'
import {contractHash} from '../src/story-data/validate.js'
const validate=new Ajv({strict:false}).compile(schema)
function fixture(){const book=realpathSync(mkdtempSync(join(process.env.LG_STORY_TEST_ROOT??tmpdir(),'lg-read-view-')));return {book,batch:createStoryFixture(book)}}
function amend(book,batch){const r=readStoryData(book,{limit:200}).records[0],record=structuredClone(batch.records.find(x=>x.record.id===r.id).record);record.summary+=' 更新后的候选。';return importStoryData(book,{...batch,contract_hash:contractHash,operation:'read-model-update',run:{id:'read-model-update',producer:'model',method:'合成测试'},records:[{record,expected_revision:r.revision}]})}
test('versioned pages, timeline and overview satisfy frozen read contract and share a data revision',()=>{
 const {book}=fixture(),page=readStoryPage(book,{limit:8}),second=readStoryPage(book,{limit:8,offset:8}),timeline=readStoryTimeline(book,{include_candidates:true}),overview=readStoryOverview(book)
 for(const value of [page,second,timeline,overview])assert.ok(validate(value),JSON.stringify(validate.errors))
 assert.equal(new Set([page,second,timeline,overview].map(v=>v.data_revision)).size,1)
 assert.equal(new Set([...page.records,...second.records].map(r=>r.id)).size,page.total)
 assert.equal(overview.quality.candidate,page.total);assert.equal(overview.quality.confirmed,0)
 assert.ok(overview.coverage.registered_chapters>0)
 assert.equal(validate({...page,api_version:'lg.story-data.read.v2'}),false)
})
test('only committed story changes advance the book watch, including WAL and Main updates',{timeout:5000},async t=>{
 const {book,batch}=fixture(),db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 t.after(()=>db.close())
 db.exec('PRAGMA journal_mode=WAL')
 const stop=new AbortController()
 t.after(()=>stop.abort())
 const reader=watchStory(book,stop.signal).body.pipeThrough(new TextDecoderStream()).getReader()
 const next=async()=>JSON.parse((await reader.read()).value)
 const initial=await next()
 assert.equal(initial.data_revision,readStoryOverview(book).data_revision)
 assert.deepEqual(Object.keys(initial).sort(),['book_id','data_revision','outline_revision'])
 db.exec('CREATE TABLE unrelated(id INTEGER)')
 // A notification about an unrelated write must not be queued before the real edit.
 await new Promise(resolve=>setTimeout(resolve,200))
 amend(book,batch)
 const updated=await next()
 assert.notEqual(updated.data_revision,initial.data_revision)
 assert.equal(updated.data_revision,readStoryPage(book).data_revision)
 assert.equal(updated.outline_revision,initial.outline_revision)
 db.exec("CREATE TABLE lg_outline_heads(id TEXT,module TEXT,revision INTEGER); INSERT INTO lg_outline_heads VALUES ('world','example',1)")
 const main=await next()
 assert.equal(main.data_revision,updated.data_revision)
 assert.notEqual(main.outline_revision,updated.outline_revision)
 stop.abort()
 assert.ok((await reader.read()).done)
 await watchStory(book,new AbortController().signal).body.cancel()
})
test('fresh watch follows immediate Main edits across WAL creation and reuse',{timeout:5000},async t=>{
 const {book}=fixture(),db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 t.after(()=>db.close())
 db.exec('PRAGMA journal_mode=WAL')
 const stop=new AbortController()
 t.after(()=>stop.abort())
 const reader=watchStory(book,stop.signal).body.pipeThrough(new TextDecoderStream()).getReader()
 const next=async()=>JSON.parse((await reader.read()).value)
 let previous=await next()
 // A client may write again directly after receiving a version. No unrelated
 // SQL or pauses to give a newly attached file watcher time to start.
 for(const sql of [
  "CREATE TABLE lg_outline_heads(id TEXT,module TEXT,revision INTEGER); INSERT INTO lg_outline_heads VALUES ('p','state',1)",
  'UPDATE lg_outline_heads SET revision=2',
  'PRAGMA wal_checkpoint(RESTART); UPDATE lg_outline_heads SET revision=3',
  'UPDATE lg_outline_heads SET revision=4',
  'UPDATE lg_outline_heads SET revision=5'
 ]){
  db.exec(sql)
  const stamp=await next()
  assert.equal(stamp.data_revision,previous.data_revision)
  assert.notEqual(stamp.outline_revision,previous.outline_revision)
  previous=stamp
 }
 stop.abort()
 assert.ok((await reader.read()).done)
})
test('fresh watch can be aborted or cancelled before the first version',async()=>{
 const {book}=fixture(),stop=new AbortController()
 const reader=watchStory(book,stop.signal).body.getReader()
 stop.abort()
 assert.ok((await reader.read()).done)
 await watchStory(book,new AbortController().signal).body.cancel()
})
test('confirmed-only and reading cutoff stay distinct from complete author snapshot',()=>{
 const {book}=fixture(),full=readStoryOverview(book),confirmed=readStoryOverview(book,{confirmed_only:true,through_chapter:1})
 assert.equal(confirmed.total,0);assert.equal(confirmed.coverage.total_chapters,1);assert.ok(full.total>0)
 assert.throws(()=>readStoryOverview(book,{audience:'character'}),/仅接受/)
})
test('aggregate views read one set of heads across page boundaries and retain time warnings',()=>{
 const {book,batch}=fixture()
 const seed=batch.records[0].record
 const records=Array.from({length:210},(_,i)=>({record:{...seed,id:'person:test'+i,payload:{...seed.payload,name:'角色'+i}}}))
 importStoryData(book,{...batch,operation:'multi-page',records})
 const {revision}=readStoryPage(book,{id:'rule:tide'}).records[0]
 decideStoryRecord(book,{id:'rule:tide',expected_revision:revision,book_id:'test-book',operation:'reject:tide',approval:'rejected',author:'作者',reason:'测试'})
 const snapshot=openBook(book)
 try{
  let scans=0
  const prepare=snapshot.db.prepare.bind(snapshot.db)
  snapshot.db.prepare=sql=>{
   if(sql.includes('JOIN lg_story_data_revisions'))scans++
   return prepare(sql)
  }
  const view=collectStoryView(book,{},snapshot)
  assert.equal(scans,1)
  const first=readStoryPage(book,{limit:200}),second=readStoryPage(book,{limit:200,offset:200})
  assert.deepEqual(view.records,[...first.records,...second.records])
  assert.equal(view.overview.total,first.total)
  const active=collectStoryView(book,{active_only:true})
  assert.equal(active.overview.total,first.total-1)
  assert.deepEqual(active.timeline,readStoryTimeline(book,{include_candidates:true}))
  assert.ok(active.timeline.timeline.warnings.some(w=>w.includes('排除')))
  assert.throws(()=>readStoryPage(book,{limit:201}),/分页/)
 }finally{snapshot.close()}
})
test('scene evidence contributes to its parent chapter coverage without changing reading order',()=>{
 const {book}=fixture(),db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 db.prepare("UPDATE documents SET kind='scene',parent_id=1 WHERE id=3").run();db.close()
 const overview=readStoryOverview(book),records=readStoryPage(book,{limit:200}).records
 assert.deepEqual(overview.coverage.chapters.map(c=>c.id),[1,5])
 const chapterRecords=records.filter(r=>r.evidence.some(e=>e.document_id===1||e.document_id===3))
 assert.equal(overview.coverage.chapters[0].record_count,chapterRecords.length)
 assert.ok(overview.coverage.chapters[0].record_count>records.filter(r=>r.evidence.some(e=>e.document_id===1)).length)
})
test('portable snapshots round trip independently and old snapshots survive a new candidate',()=>{
 const {book,batch}=fixture(),first=exportStorySnapshot(book),loaded=readStorySnapshot(first.directory),manifest=join(first.directory,'snapshots',first.snapshot_id,'manifest.json'),before=readFileSync(manifest,'utf8')
 assert.equal(loaded.records.length,readStoryPage(book).total);assert.deepEqual(loaded.overview,JSON.parse(JSON.stringify(readStoryOverview(book))))
 assert.equal(exportStorySnapshot(book).snapshot_id,first.snapshot_id)
 const indexed=new Set(Object.values(loaded.sections).flat());assert.equal(indexed.size,loaded.records.length)
 amend(book,batch)
 assert.throws(()=>exportStorySnapshot(book,{expected_revision:first.data_revision,output:join(book,'stale-output')}),/已变化/);assert.equal(existsSync(join(book,'stale-output')),false)
 const second=exportStorySnapshot(book);assert.notEqual(second.snapshot_id,first.snapshot_id);assert.notEqual(second.data_revision,first.data_revision)
 assert.equal(readFileSync(manifest,'utf8'),before);assert.equal(readStorySnapshot(second.directory).manifest.snapshot_id,second.snapshot_id)
})
test('offline reader rejects tampering, unknown versions and symlink redirects',()=>{
 const {book}=fixture(),result=exportStorySnapshot(book),file=join(result.directory,'snapshots',result.snapshot_id,'records.json')
 writeFileSync(file,'[]\n');assert.throws(()=>readStorySnapshot(result.directory),/摘要不匹配/)
 const pointer=join(result.directory,'CURRENT.json');writeFileSync(pointer,JSON.stringify({schema:'future',snapshot:result.snapshot_id}));assert.throws(()=>readStorySnapshot(result.directory),/不支持/)
 const alias=join(book,'alias');symlinkSync(result.directory,alias,'dir');assert.throws(()=>exportStorySnapshot(book,{output:alias}),/符号链接/)
})

test('active book cards count and paginate only valid heads while retaining approval',()=>{
 const {book}=fixture()
 function decide(id,approval){
  const {revision}=readStoryPage(book,{id}).records[0]
  decideStoryRecord(book,{id,book_id:'test-book',expected_revision:revision,operation:approval+':'+id,approval,author:'测试作者',reason:'测试资料范围'})
 }
 decide('rule:tide','rejected')
 decide('plan:crossing','confirmed')
 const full=readStoryPage(book,{active_only:true,limit:200})
 assert.ok(validate(full),JSON.stringify(validate.errors))
 assert.ok(full.records.some(r=>r.approval==='candidate'))
 assert.equal(full.records.find(r=>r.id==='plan:crossing').approval,'confirmed')
 assert.ok(!full.records.some(r=>r.id==='rule:tide'));assert.equal(full.counts.world_rule??0,0)
 assert.equal(readStoryPage(book,{id:'rule:tide'}).records[0].approval,'rejected')
 const last=readStoryPage(book,{active_only:true,offset:full.total-1,limit:1})
 assert.equal(last.records[0].id,full.records.at(-1).id)
 assert.equal(readStoryOverview(book,{active_only:true}).total,full.total)
})

test('active author overview warns only on visible names overlapping revised character evidence',()=>{
 const {book,batch}=fixture(),active={active_only:true}
 const original=readStoryPage(book,{id:'person:yuan'}).records[0]
 const record=structuredClone(batch.records.find(r=>r.record.id===original.id).record)
 record.payload.aliases=['守灯人','旧称不能公开']
 const run={...batch.run,id:'supplement:alias'}
 importStoryData(book,{...batch,run,operation:run.id,records:[{record,expected_revision:original.revision}]})
 const read=options=>readStoryOverview(book,{...active,...options})
 assert.equal(read().quality.character_name_review,undefined)
 const db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES (3,9,'accepted','旧船离港。','正文修订','2026-12-27')").run()
 db.prepare('UPDATE documents SET active_version_id=(SELECT max(id) FROM document_versions) WHERE id=3').run()
 db.close()
 const overview=read()
 assert.ok(validate(overview),JSON.stringify(validate.errors))
 assert.deepEqual(overview.quality.character_name_review,{visible_matches:['person:lin']})
 assert.deepEqual(overview.quality.possible_duplicates,[])
 assert.doesNotMatch(JSON.stringify(overview),/旧称不能公开|person:yuan/)
 assert.equal(read({through_chapter:1}).quality.character_name_review,undefined)
 assert.equal(read({confirmed_only:true}).quality.character_name_review,undefined)
 assert.equal(readStoryOverview(book).quality.character_name_review,undefined)
 const current=readStoryPage(book,{id:record.id}).records[0]
 decideStoryRecord(book,{id:record.id,book_id:'test-book',expected_revision:current.revision,operation:'reject:alias',
  approval:'rejected',author:'测试作者',reason:'称呼缺少依据'})
 assert.equal(read().quality.character_name_review,undefined)
})

test('a withheld chapter version keeps its number but invalidates the current overview',t=>{
 const {book}=fixture(),db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 t.after(()=>db.close())
 const overview=()=>readStoryOverview(book,{active_only:true})
 const before=overview()
 db.prepare("UPDATE document_versions SET state='rejected' WHERE id=1").run()
 const after=overview()
 assert.notEqual(after.data_revision,before.data_revision)
 assert.equal(validate(after),true)
 assert.deepEqual(after.coverage.chapters.map(c=>c.id),[1,3,5])
 assert.equal(after.coverage.chapters[0].record_count,0)
 assert.ok(after.total<before.total)
 assert.equal(readStoryPage(book,{id:'person:lin'}).records[0].freshness,'unavailable')
 db.prepare("UPDATE document_versions SET state='accepted' WHERE id=1").run()
 assert.deepEqual(overview(),before)
})

test('author overview remains complete beyond 500 events but a full chronology stays bounded',()=>{
 const {book,batch}=fixture()
 const seed=batch.records.find(x=>x.record.id==='event:healing').record
 const records=Array.from({length:500},(_,i)=>({record:{...seed,id:'isolated:'+i,links:[]}}))
 importStoryData(book,{...batch,operation:'many-events',records})
 const early=readStoryOverview(book,{through_chapter:2,active_only:true})
 assert.equal(early.capabilities.timeline_limit,undefined)
 const current=readStoryOverview(book,{active_only:true})
 assert.ok(validate(current),JSON.stringify(validate.errors))
 assert.equal(current.capabilities.timeline_limit,'events')
 assert.equal(current.counts.event,502)
 assert.equal(current.coverage.total_chapters,3)
 assert.equal(current.quality.unplaced_events.length,500)
 assert.ok(current.quality.unplaced_events.includes('isolated:499'))
 assert.equal(current.quality.unplaced_events.includes('event:injury'),false)
 assert.equal(current.entities.some(e=>e.name==='林澈'),true)
 assert.equal(readStoryPage(book,{active_only:true,type:'event',offset:500}).data_revision,current.data_revision)
 assert.throws(()=>collectStoryView(book),/500 个事件/)
 assert.throws(()=>readStoryTimeline(book,{include_candidates:true}),/500 个事件/)
})

test('over-limit placement flags agree with the timeline for hidden, anchored and explicit edges',async()=>{
 const {eventOverview,timelineView}=await import('../src/story-data/temporal.js')
 const event=(id,story_time={},links=[])=>({id,type:'event',story_time,links})
 const anchor=(id,point='start')=>({offset:{anchor_event:id,anchor_point:point,min:1,max:1,unit:'day'}})
 const rows=[event('fixed',{coordinate:{axis:'A',unit:'day',start_min:1,start_max:1,end_min:2,end_max:2}}),
  event('anchored',anchor('fixed')),event('unknown'),event('inconclusive',anchor('unknown')),
  event('later',anchor('missing','end')),event('before'),event('after'),
  {id:'clue',type:'thread',story_time:{after_event:'before',before_event:'after'}},
  event('same',{},[{relation:'simultaneous',target:'together'}]),event('together'),
  event('overlap',{},[{relation:'overlaps',target:'during'}]),event('during'),
  event('floating'),event('future',anchor('floating','end'))]
 const full=timelineView(rows)
 assert.deepEqual(full.unplaced,['inconclusive','later','unknown'])
 assert.deepEqual(eventOverview(rows,5001),{unplaced:full.unplaced,limit:'records'})
})

test('one snapshot check bridges the publication gap without polling an idle book',{timeout:5000},async t=>{
 const {book}=fixture(),db=new DatabaseSync(join(book,'.literarygiant/story.sqlite3'))
 t.after(()=>db.close())
 db.exec('PRAGMA journal_mode=WAL')
 const stop=new AbortController()
 t.after(()=>stop.abort())
 // Stay in the current turn so a real file notification cannot arrive.
 t.mock.timers.enable({apis:['setTimeout']})
 const reader=watchStory(book,stop.signal).body.getReader()
 const stamp=chunk=>JSON.parse(new TextDecoder().decode(chunk.value))
 t.mock.timers.tick(2)
 const first=stamp(await reader.read())
 db.exec("CREATE TABLE lg_outline_heads(id TEXT,module TEXT,revision INTEGER); INSERT INTO lg_outline_heads VALUES ('p','state',1)")
 let received
 const update=reader.read().then(next=>{if(!next.done)received=stamp(next)})
 t.mock.timers.tick(500)
 await Promise.resolve()
 assert.ok(received,'the client can write before the WAL watcher delivers its first event')
 await update
 assert.notEqual(first.outline_revision,received.outline_revision)
 assert.equal(first.data_revision,received.data_revision)
 t.mock.timers.tick(500)
 // Once the snapshot is unchanged there must be no periodic reads.
 const pending=reader.read()
 db.exec('UPDATE lg_outline_heads SET revision=2')
 t.mock.timers.tick(10000)
 stop.abort()
 assert.ok((await pending).done)
})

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

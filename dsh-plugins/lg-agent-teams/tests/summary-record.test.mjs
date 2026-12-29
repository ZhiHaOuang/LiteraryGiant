import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {digest} from '../../lg-storydata/src/contracts.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {prepareSource} from '../src/context.js'
import {memberDiff,memberPrior,priorSummary,proposeSummary,summaryModule} from '../src/outline.js'
import {normalizeSummary,summarySchema,verifySummaryWrite} from '../src/summary-record.js'

const world={id:'harbor',title:'港口夜航条件',section:'world'}
const plot={id:'delay',title:'渡船推迟',section:'plot'}
const first='黄昏。\r\n\r\n  大雾时渡船停航。  '
const proof={at:'c1p2',quote:'大雾时渡船停航'}
const later={chapter:3,paragraph:1,quote:'雾散后才启航'}
const entry={beat:'雾起停航',decision:'create',comparison:'旧档尚未登记停航条件。',text:'大雾时渡船停航。',basis:'text',evidence:[proof]}
const update={...entry,decision:'update',comparison:'原有条件仍成立，补充复航条件。',text:'大雾时渡船停航，雾散后复航。',evidence:[proof,later]}
const unchanged={beat:'核对停航规则',decision:'unchanged',comparison:'现有摘要已涵盖停航及复航条件。'}
const approve={decision:'approved',reason:'与相应段落的停航条件一致。'}

function fixture(t,target=world){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE project_meta(key TEXT PRIMARY KEY,value TEXT)')
  db.exec("INSERT INTO project_meta VALUES ('project_id','harbor-book')")
  db.exec('CREATE TABLE documents(id INTEGER PRIMARY KEY,title TEXT,kind TEXT,state TEXT,active_version_id INTEGER,sequence INTEGER,parent_id INTEGER)')
  db.exec('CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT)')
  for(const [i,body] of [first,'其他情节。','渡船雾散后才启航。'].entries()){
    db.prepare("INSERT INTO documents VALUES(?,?,'chapter','draft',?,?,NULL)").run(10+i,'章节'+i,50+i,i)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(50+i,10+i,body)
  }
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db),storyData:()=>({total:0,records:[]})}
  const outline=createOutline(books)
  const source={...prepareSource(books,'memory',{brief:'整理渡船记录',chapters:[1,3],through_chapter:3}),summary_target:target}
  const read=()=>priorSummary(outline,source,target.id,summaryModule)
  const submit=(input,prior=read())=>proposeSummary(outline,books,source,
    {child:'writer',outline_priors:{[target.id]:prior.revision}},normalizeSummary(input,source,prior))
  return {db,outline,books,source,read,submit}
}

test('a bound plot uses actual selected chapter numbers, independent review and exact Main readback',t=>{
  const {outline,read,submit}=fixture(t,plot)
  assert.deepEqual(summarySchema.required,['beat','decision','comparison'])
  const {token}=submit({...entry,text:'大雾延误渡船，雾散后启航。',evidence:[proof,later]})
  assert.equal(read().revision,0)
  assert.throws(()=>outline.review('memory',token,approve,'writer'),/独立/)
  outline.review('memory',token,approve,'reviewer')
  const diff=outline.inspect('memory',token)
  assert.throws(()=>verifySummaryWrite(read(),diff),/不符/)
  outline.commit('memory',token)
  const result=verifySummaryWrite(read(),diff)
  assert.equal(result.revision,1)
  assert.equal(result.id,plot.id)
  assert.equal(result.section,'plot')
  assert.equal(result.module,summaryModule)
  assert.deepEqual(result.evidence.map(e=>[e.document_id,e.version_id,e.paragraph]),[[10,50,2],[12,52,1]])
  assert.equal(result.evidence[0].sha256,digest(first))
  assert.deepEqual(verifySummaryWrite(read(),outline.inspect('memory',token)),result)
  assert.equal(outline.main('memory',{section:'plot'}).items[0].text,result.text)
  for(const name of ['id','text','section','basis','links','evidence','title','module']){
    const altered=read()
    altered.item[name]=null
    assert.throws(()=>verifySummaryWrite(altered,diff),/不符/)
  }
  assert.throws(()=>verifySummaryWrite({...read(),worldOrigin:{voice:'传闻',claim:1}},diff),/不符/)
  const plotReview={focus:'渡船启航',stage:'已发生',claim:2}
  assert.throws(()=>verifySummaryWrite({...read(),plotReview},diff),/不符/)
  assert.throws(()=>verifySummaryWrite(read(),{...diff,plotReview}),/不符/)
  for(const bad of [{status:'rejected'},{status:'no_change'},{reviewer:'writer'},{changes:[]},{changes:[...diff.changes,...diff.changes]}])
    assert.throws(()=>verifySummaryWrite(read(),{...diff,...bad}),/批准/)
})

test('new automatic summaries have a topic-specific budget and are never silently clipped',t=>{
  for(const [target,limit] of [[world,120],[plot,180]]){
    const {source,read}=fixture(t,target)
    const text='潮'.repeat(limit-1)+'。'
    assert.equal(normalizeSummary({...entry,text},source,read()).changes[0].text,text)
    assert.throws(()=>normalizeSummary({...entry,text:text+'续'},source,read()),/单项新档/)
    assert.equal(read().revision,0)
  }
})

test('a world update carries forward a real link and the old source, preserving the previous version',t=>{
  const {outline,source,submit,read}=fixture(t)
  const basic={module:summaryModule,expected_revision:0,text:entry.text,basis:'text',
    evidence:[{document_id:10,version_id:50,paragraph:2,quote:proof.quote,sha256:digest(first)}]}
  const seed=outline.propose('memory',{book_id:'harbor-book',schema:'lg.outline.change.v1',beat:entry.beat,
    changes:[{...basic,...plot,links:[]},{...basic,...world,links:[plot.id]}]},'writer')
  outline.review('memory',seed.token,approve,'reviewer')
  outline.commit('memory',seed.token)
  const original=read()
  const long='规则'.repeat(130)
  assert.equal(normalizeSummary({...update,text:long},source,original).changes[0].text,long)
  assert.throws(()=>submit(entry),/update/)
  assert.throws(()=>submit({...update,comparison:''}),/新旧比较/)
  assert.throws(()=>submit({...update,links:[]}),/固定/)
  const stale=structuredClone(original)
  stale.item.evidence[0].version_id++
  assert.throws(()=>normalizeSummary(update,source,stale),/版本/)
  const {token}=submit(update)
  outline.review('memory',token,approve,'reviewer')
  outline.commit('memory',token)
  const result=verifySummaryWrite(read(),outline.inspect('memory',token))
  assert.equal(result.revision,2)
  assert.deepEqual(result.links,[plot.id])
  assert.deepEqual(result.evidence[0],original.item.evidence[0])
  assert.deepEqual(outline.history('memory',{id:world.id,module:summaryModule})[1].item,original.item)
  assert.equal(submit(unchanged).status,'no_change')
  assert.equal(read().revision,2)
  assert.throws(()=>submit({...update,text:'再改条件。'},original),/版本已变化/)
})

test('single-source proposals cannot introduce external links and do not reveal or erase inherited links',t=>{
  const {outline,source,books,read}=fixture(t)
  const basic={module:summaryModule,expected_revision:0,text:entry.text,basis:'text',
    evidence:[{document_id:10,version_id:50,paragraph:2,quote:proof.quote,sha256:digest(first)}]}
  const future={...plot,id:'future',title:'雾散后才启航',links:[],evidence:[
    {document_id:12,version_id:52,paragraph:1,quote:later.quote,sha256:digest('渡船雾散后才启航。')}]}
  const seed=outline.propose('memory',{schema:'lg.outline.change.v1',book_id:'harbor-book',beat:'航线',
    changes:[{...basic,...future},{...basic,...plot,links:[]},{...basic,...world,links:[future.id]}]},'writer')
  outline.review('memory',seed.token,approve,'reviewer')
  outline.commit('memory',seed.token)
  const prior=read()
  assert.deepEqual(memberPrior(prior).item.links,[])
  const {summary_target,...scope}=source
  const one={...scope,through_chapter:1,chapters:scope.chapters.slice(0,1)}
  const propose=(target,links)=>proposeSummary(outline,books,one,{child:'proposer',outline_priors:{[target.id]:1}},
    {beat:'天气条件',changes:[{...target,links,text:'大雾时渡船不能开航。',basis:'text',
      evidence:[{chapter:1,paragraph:2,quote:proof.quote}]}]})
  assert.throws(()=>propose(plot,[future.id]),/未授权/)
  const {token}=propose(world,[])
  const raw=outline.inspect('memory',token),visible=memberDiff(raw)
  assert.doesNotMatch(JSON.stringify(visible),/future|雾散后才启航/)
  assert.deepEqual(raw.changes[0].after.links,['future'])
  outline.review('memory',token,approve,'second-reviewer')
  outline.commit('memory',token)
  assert.deepEqual(read().item.links,['future'])
})

test('invalid anchors, duplicate citations, non-target fields and implicit changes are refused',t=>{
  const {source,read,submit}=fixture(t)
  assert.throws(()=>submit(update),/create/)
  assert.throws(()=>submit({...unchanged,evidence:[proof]}),/固定/)
  for(const field of ['links','id','title','module','section','target','expected_revision','operations'])
    assert.throws(()=>submit({...entry,[field]:'other'}),/固定/)
  for(const evidence of [[],Array(9).fill(proof),[{...proof,quote:' '}],[{...proof,quote:'停航后出发'}],
    [{...proof,at:'c2p1',quote:'其他'}],[{...proof,at:'c1p1'}],[{...proof,at:'c1p0'}],
    [{...proof,paragraph:2}],[proof,{chapter:1,paragraph:2,quote:proof.quote}],
    [{...later,chapter:3.1}],[{...later,paragraph:0}],[{...later,version_id:52}]])
    assert.throws(()=>submit({...entry,evidence}))
  for(const changed of [{summary_target:undefined},{summary_target:{...world,section:'people'}},{outline_target:{id:'person'}}])
    assert.throws(()=>normalizeSummary(entry,{...source,...changed},read()),/情节或环境/)
  assert.equal(read().revision,0)
})

test('a new manuscript version after approval blocks submission of the stale summary',t=>{
  const {db,outline,read,submit}=fixture(t)
  const {token}=submit(entry)
  outline.review('memory',token,approve,'reviewer')
  db.exec("INSERT INTO document_versions VALUES(53,10,'draft','渡船继续航行。'); UPDATE documents SET active_version_id=53 WHERE id=10")
  assert.throws(()=>outline.commit('memory',token),/已过期/)
  assert.equal(read().revision,0)
})

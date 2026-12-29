import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from './story-data-fixture.mjs'
import {readStoryData,importStoryData} from '../src/story-data/store.js'
import {presentStoryRecords} from '../src/story-data/presentation.js'

function fixture(){const root=mkdtempSync(join(tmpdir(),'lg-section-view-'));return {root,batch:createStoryFixture(root)}}
function add(root,batch,records){importStoryData(root,{...batch,operation:'section-filters',run:{...batch.run,id:'section-filters'},records:records.map(record=>({record,expected_revision:null}))})}

test('analysis and thread filters run before pagination and reject mismatched categories',()=>{
 const {root,batch}=fixture(),analysis=structuredClone(batch.records.find(r=>r.record.type==='analysis').record),thread=structuredClone(batch.records.find(r=>r.record.type==='thread').record)
 analysis.id='analysis:summary';analysis.payload.dimension='summary';thread.id='thread:foreshadow';thread.payload.thread_kind='foreshadowing'
 add(root,batch,[analysis,thread])
 const page=readStoryData(root,{type:'analysis',dimension:'summary',limit:1,offset:40})
 assert.equal(page.total,1);assert.equal(page.offset,0);assert.equal(page.records[0].id,analysis.id)
 assert.equal(readStoryData(root,{type:'thread',thread_kind:'foreshadowing'}).records[0].id,thread.id)
 assert.throws(()=>readStoryData(root,{type:'event',dimension:'summary'}),/维度/)
 assert.throws(()=>readStoryData(root,{type:'thread',thread_kind:'invented'}),/线索/)
 assert.throws(()=>readStoryData(root,{type:'entity',reader_visibility:'revealed'}),/揭露/)
})

test('scoped search omits out-of-range links, never matching ordinary prose by its shape',()=>{
 const {root,batch}=fixture(),scene=structuredClone(batch.records.find(r=>r.record.type==='scene').record)
 scene.id='scene:mixed'
 scene.payload.pov='person:yuan'
 scene.payload.participants=['person:lin','person:yuan']
 scene.payload.opening='普通文本 person:other'
 add(root,batch,[scene])
 const ids=(query,through_chapter)=>readStoryData(root,{type:'scene',query,through_chapter}).records.map(r=>r.id)
 assert.deepEqual(ids('person:yuan',1),[])
 assert.ok(ids('person:lin',1).includes(scene.id))
 assert.deepEqual(ids('person:other',1),[scene.id])
 assert.deepEqual(ids('person:yuan',2),[scene.id])
 assert.deepEqual(ids('person:yuan'),[scene.id])
 assert.deepEqual(ids('person:yuan',1),[])
})

test('world visibility uses explicit revelation evidence and respects chapter cutoff',()=>{
 const {root,batch}=fixture(),reveal=structuredClone(batch.records.find(r=>r.record.type==='revelation').record)
 assert.equal(readStoryData(root,{type:'world_rule',reader_visibility:'unmarked'}).total,1)
 assert.equal(readStoryData(root,{type:'world_rule',reader_visibility:'unrevealed'}).total,0)
 reveal.id='revelation:tide';reveal.payload.about_record='rule:tide'
 add(root,batch,[reveal])
 const world=readStoryData(root,{type:'world_rule',reader_visibility:'revealed'}).records[0]
 assert.deepEqual(world.display.reader_visibility.revelations,[{id:reveal.id,approval:'candidate',presentation:'reveal'}])
 assert.equal(readStoryData(root,{type:'world_rule',reader_visibility:'revealed',through_chapter:2}).total,0)
 assert.equal(readStoryData(root,{type:'world_rule',reader_visibility:'unmarked',through_chapter:2}).total,1)
})

test('a rule can have statements, hints and corrections without implying verified knowledge',()=>{
 const {root,batch}=fixture(),base=batch.records.find(r=>r.record.type==='revelation').record
 const kinds=['statement','hint','correction','narration','reveal']
 const links=[{relation:'reveals',target:'rule:tide',explanation:'合成关联。'}]
 const rows=kinds.map(presentation=>({...structuredClone(base),id:'revelation:'+presentation,links,
  payload:{...base.payload,presentation,about_record:presentation==='hint'?null:'rule:tide'}}))
 const rule=structuredClone(batch.records.find(r=>r.record.type==='world_rule').record)
 rule.id='rule:other'
 add(root,batch,[rule,...rows])
 const page=(reader_visibility,through_chapter)=>readStoryData(root,{type:'world_rule',reader_visibility,through_chapter,limit:1,offset:42})
 for(const k of kinds){
  const p=page(k)
  assert.equal(p.total,1);assert.equal(p.records[0].id,'rule:tide')
  assert.deepEqual(p.records[0].display.reader_visibility.revelations.map(r=>r.presentation).sort(),[...kinds].sort())
  assert.equal(page(k,2).total,0)
 }
 assert.equal(page('unlinked').records[0].id,'rule:other')
 assert.equal(page('unlinked',2).total,2)
 assert.throws(()=>page('reader_knows'),/揭露/)
})

test('hints, rejected or stale revelations never become certain exposure',()=>{
 const {root}=fixture(),rows=readStoryData(root,{limit:200}).records,original=rows.find(r=>r.type==='revelation')
 const state=patch=>presentStoryRecords([...rows.filter(r=>r.id!==original.id),{...original,...patch}],new Map()).find(r=>r.id==='rule:tide').display.reader_visibility
 const payload={...original.payload,about_record:null},links=[{relation:'reveals',target:'rule:tide',explanation:'合成关联'}]
 assert.equal(state({payload,links}).state,'revealed')
 assert.equal(state({payload:{...payload,presentation:'hint'},links}).state,'unmarked')
 for(const patch of [{approval:'rejected'},{freshness:'stale'},{related_changed:['rule:tide']}])assert.deepEqual(state({payload,links,...patch}),{state:'unmarked',revelations:[]})
})

test('a character column uses actual participants, not incidental references, before paging',()=>{
 const {root,batch}=fixture()
 const row=structuredClone(batch.records.find(r=>r.record.type==='portrait').record)
 row.id='portrait:other';row.payload.subject='person:yuan'
 row.links=[{relation:'supports',target:'person:lin',explanation:'合成的旁及引用。'}]
 add(root,batch,[row])
 const owned=(type,participant)=>readStoryData(root,{type,participant,limit:1})
 assert.ok(readStoryData(root,{type:'portrait',subject:'person:lin'}).total>owned('portrait','person:lin').total)
 assert.equal(owned('portrait','person:lin').records[0].payload.subject,'person:lin')
 assert.equal(owned('relation','person:yuan').records[0].payload.subject,'person:lin')
 assert.equal(owned('knowledge','person:yuan').total,0)
})

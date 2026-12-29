import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readStoryPage} from '../../lg-books/src/story-data/read-model.js'
import {decideStoryRecord,importStoryData,storyRecordHistory} from '../../lg-books/src/story-data/store.js'
import {validateStoryResponse} from '../src/story-read.js'
import {sourceOptions,checkSourcePage,sourceStatus} from '../src/story-sections-data.js'

function fixture(){
 const path=mkdtempSync(join(tmpdir(),'lg-source-versions-'))
 const batch=createStoryFixture(path)
 const latest=id=>storyRecordHistory(path,id).at(-1)
 const decide=(id,approval)=>decideStoryRecord(path,{id,approval,expected_revision:latest(id).revision,
  book_id:batch.book_id,author:'fixture',reason:'核对提取版本',operation:approval+'-'+id})
 function propose(id){
  const current=latest(id),operation='new-'+id
  const record={...current.record,title:'候选标题 '+id,summary:'候选内容 '+id}
  importStoryData(path,{...batch,operation,run:{...batch.run,id:operation},records:[{expected_revision:current.revision,record}]})
 }
 function page(mode,filter,offset=0){
  const options={...sourceOptions(mode,filter),limit:8,offset,sort:'recommended'}
  const data=validateStoryResponse('story-data',readStoryPage(path,options))
  checkSourcePage(data,options,batch.book_id)
  return data
 }
 return {path,decide,propose,page}
}

test('confirmed source stays addressable after a pending or rejected revision across all three story sections',()=>{
 const {path,decide,propose,page}=fixture()
 for(const id of ['person:lin','knowledge:death','event:injury','rule:tide']){
  const confirmed=decide(id,'confirmed').revision
  const before=page('confirmed',{id}).records[0]
  propose(id)
  for(const approval of ['candidate','rejected']){
   if(approval==='rejected')decide(id,approval)
   const current=page('latest',{id}).records[0]
   assert.equal(current.approval,approval)
   assert.match(sourceStatus(current),/此前确认版/)
   assert.equal(current.title,'候选标题 '+id)
   const selected=page('confirmed',{id,query:current.title,type:'analysis'}).records[0]
   assert.equal(selected.revision,confirmed)
   assert.equal(selected.title,before.title)
   assert.deepEqual(selected.evidence,before.evidence)
   if(approval==='rejected')assert.equal(readStoryPage(path,{id,active_only:true}).total,0)
  }
 }
 assert.equal(page('confirmed',{type:'knowledge'}).total,1)
 assert.equal(page('confirmed',{query:'候选标题'}).total,0)
 assert.equal(page('latest',{query:'候选标题'}).total,4)
 const first=page('latest',{}),second=page('latest',{},8)
 assert.equal(new Set([...first.records,...second.records].map(r=>r.id)).size,first.total)
})

test('old evidence is marked invalid after manuscript change and withdrawal never resurrects a confirmation',()=>{
 const {path,decide,page}=fixture()
 const id='rule:tide'
 decide(id,'confirmed')
 accessState(path,true,db=>db.prepare('UPDATE documents SET active_version_id=NULL WHERE id=1').run())
 const stale=page('confirmed',{id}).records[0]
 assert.equal(stale.freshness,'stale')
 assert.match(sourceStatus(stale),/来源已变化.*失效/)
 decide(id,'withdrawn')
 assert.equal(page('confirmed',{id}).total,0)
 assert.match(sourceStatus(page('latest',{id}).records[0]),/已撤回.*失效/)
})

test('mixed book, wrong id or unverified revisions never render as author-confirmed sources',()=>{
 const options=sourceOptions('confirmed',{id:'lin'})
 const page={book_id:'one',total:1,records:[{id:'lin',approval:'confirmed',revision:'a',confirmed_revision:'a'}]}
 assert.throws(()=>checkSourcePage(page,options,'other'),/不匹配/)
 for(const patch of [{id:'other'},{approval:'candidate'},{approval:'rejected'},{confirmed_revision:null},{revision:'b'}]){
  assert.throws(()=>checkSourcePage({...page,records:[{...page.records[0],...patch}]},options,'one'),/不匹配/)
 }
 for(const patch of [{confirmed_revision:'older'},{approval:'withdrawn'}]){
  assert.throws(()=>checkSourcePage({...page,records:[{...page.records[0],...patch}]},sourceOptions('latest'),'one'),/不匹配/)
 }
 assert.match(sourceStatus({approval:'confirmed',freshness:'current',related_changed:['rule']}),/关联.*待复核/)
})

import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {readStoryData,importStoryData,decideStoryRecord} from '../../lg-books/src/story-data/store.js'

export function createCharacterFixture(path){
 const batch=createStoryFixture(path)
 const current=id=>readStoryData(path,{id}).records[0]
 function approve(id){
   const expected_revision=current(id).revision
   decideStoryRecord(path,{book_id:'test-book',operation:'confirm:'+expected_revision,id,expected_revision,
     approval:'confirmed',author:'合成测试作者',reason:'仅用于隔离视角测试'})
 }
 function change(record,operation){
   const prior=current(record.id)
   importStoryData(path,{...batch,operation,run:{...batch.run,id:operation},records:[{record,expected_revision:prior?.revision??null}]})
   approve(record.id)
 }
 for(const {record} of batch.records)approve(record.id)
 const template=structuredClone(batch.records.find(r=>r.record.id==='knowledge:death').record)
 template.story_time={kind:'relative',label:'受伤后',after_event:'event:injury',before_event:null}
 template.author_note='严守秘密'
 change(template,'fixture:lin')
 const other=structuredClone(template)
 other.id='knowledge:key'
 other.title=other.summary='阿远拿到钥匙'
 other.payload.holder='person:yuan'
 other.payload.proposition='我拿到了铜钥匙。'
 other.payload.acquired_by='experience'
 other.evidence=structuredClone(batch.records.find(x=>x.record.id==='relation:key').record.evidence)
 change(other,'fixture:yuan')
 return {invalidate(){template.payload.stance='doubts';change(template,'fixture:changed')}}
}
export const scenario={through_chapter:3,event:'event:injury',phase:'after',scene:'渡船即将开航，桌上有一封信。',
 options:['现在拆信','原封交还'],people:[
   {subject:'person:lin',profile:'守灯人，行事谨慎',motive:'避开旧事'},
   {subject:'person:yuan',profile:'船夫，急于出航',motive:'查清去向'}
 ]}

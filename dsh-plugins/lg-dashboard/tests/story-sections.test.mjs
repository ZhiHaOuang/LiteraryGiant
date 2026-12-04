import {test} from 'node:test'
import assert from 'node:assert/strict'
import {peopleLayout,sectionStats,timelineItems} from '../src/story-sections-data.js'

test('section counts distinguish characters from locations and other entities',()=>{
 const result=sectionStats({entities:[{kind:'character'},{kind:'place'},{kind:'group'}],counts:{entity:3,event:4,portrait:2,scene:1}})
 assert.deepEqual(result.people,[['人物',1],['侧写',2],['关系',0]])
 assert.deepEqual(result.world,[['设定',0],['地点',1],['场景',1]])
 assert.equal(result.plot[0][1],4)
 assert.equal(sectionStats(null).people[0][1],0)
})

test('the measured gallery width controls both tracks and page capacity',()=>{
 assert.deepEqual(peopleLayout(810,'card'),{columns:4,pageSize:8})
 assert.deepEqual(peopleLayout(810,'list'),{columns:5,pageSize:25})
 assert.deepEqual(peopleLayout(310,'list'),{columns:2,pageSize:10})
 assert.deepEqual(peopleLayout(310,'pack'),{columns:1,pageSize:6})
})

test('event display preserves partial order and unplaced events, filtering only registered actors',()=>{
 const records=['late','early','unknown'].map(id=>({id,type:'event',payload:{actors:id==='early'?['other']:['person']}}))
 const value={records,timeline:{groups:[{events:['early','late']}],unplaced:['unknown','late','missing']}}
 assert.deepEqual(timelineItems(value).map(r=>r.record.id),['early','late','unknown'])
 assert.deepEqual(timelineItems(value,'person').map(r=>[r.record.id,r.group]),[['late','时间关系组 1'],['unknown','时间待定位']])
 assert.deepEqual(timelineItems(value,'unregistered'),[])
})

test('the dossier follows the active character protocol and keeps reviewed module clearing authoritative',async()=>{
 const {characterAreas,characterSection,previousKnowledge}=await import('../src/character-sections.js')
 const areas=characterAreas()
 assert.deepEqual(areas.map(c=>c.label),['简介','能力','性格','状态','经历','关系'])
 const added={id:'languages',label:'语言',band:'inner',fields:[{id:'native',label:'母语',shape:'label'}]}
 assert.equal(characterAreas({categories:[...areas,added]})[3].id,'languages')
 const group=(name,entry)=>({module:'core@1.'+name,facets:[{id:entry.facet,label:'旧字段'}],item:{module:'core@1.'+name,entries:[entry]}})
 const identity={key:'a',facet:'identity-layer',value:'四王子',scope:'第一章末'}
 const belief={key:'b',facet:'proposition',value:'猜测',nature:'belief',stance:'uncertain'}
 const previous={groups:[group('identity',identity),group('knowledge',belief)]},category=areas[0]
 const old=characterSection(category,{items:[]},previous)
 assert.equal(old.fields[0].id,'identity')
 assert.equal(old.fields[0].rows[0].entry.scope,'第一章末')
 assert.equal(previousKnowledge(previous)[0].entry,belief)
 const current={module:'core@2.profile',entries:[{key:'age',facet:'age',structured:0}]}
 assert.deepEqual(characterSection(category,{items:[current]},previous).fields.map(f=>[f.id,f.rows[0].entry.structured]),[['age',0]])
 assert.deepEqual(characterSection(category,{items:[{...current,entries:[]}]},previous).fields,[])
 assert.equal(characterSection(category,{items:[]},{groups:[]}).reviewed,false)
})

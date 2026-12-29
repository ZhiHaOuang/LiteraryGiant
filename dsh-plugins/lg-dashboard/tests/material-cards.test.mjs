import test from 'node:test'
import assert from 'node:assert/strict'
import {sectionProtocol} from '../../lg-storydata/src/section-protocol.js'
import {shapes} from '../src/story-pixel-shapes.js'
import {shapePaths,markPath} from '../src/story-pixels.js'
import {materialCard,protocolTag} from '../src/material-cards.js'
import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import {materialSections} from '../src/material-sections.js'

test('every StoryData facet, term and field has a distinct reachable pixel drawing within its facet',()=>{
 const drawings=new Set()
 for(const [section,groups] of Object.entries(sectionProtocol)){
  for(const group of groups)for(const facet of group.facets){
   for(const label of [undefined,...facet.terms]){
    const tag=protocolTag(section,facet.id,label)
    assert.equal(tag.group,group.id);assert.equal(tag.label,label??facet.label)
    assert.equal(tag.shape,facet.id)
    if(label)assert.ok(tag.mark,label)
    const paths=[...shapePaths(tag.shape),tag.mark&&markPath(tag.mark)].join('/')
    assert.ok(!drawings.has(paths),tag.key);drawings.add(paths)
   }
  }
 }
 for(const grid of Object.values(shapes)){
  const rows=grid.trim().split(/\s+/u)
  assert.equal(rows.length,12);assert.ok(rows.every(row=>/^[.xo+*]{12}$/u.test(row)))
 }
})

const record=(type,payload,overrides={})=>({id:'test:stable',type,payload,title:'旧门',summary:'旧门仍未打开。',links:[],
 approval:'candidate',freshness:'current',display:{source:{chapter:3}},...overrides})

test('a chapter-limited link to a belief keeps its stance and source, without the editorial topic code',()=>{
 const item=record('knowledge',{holder:'lin',topic:'father:alive',proposition:'他已去世',stance:'believes',acquired_by:'told'})
 const keys=limited=>materialSections(item,false,limited).flatMap(s=>s.fields??[])
 assert.deepEqual(keys(true),['holder','proposition','stance','acquired_by'])
 assert.deepEqual(keys(false),Object.keys(item.payload))
})

test('all populated material fields have exactly one reading location, with no empty detail tabs',()=>{
 for(const type of ['world_rule','scene','entity','event','thread','analysis','plan','requirement','revelation']){
  const payload=Object.fromEntries(catalog[type].fields.map(key=>[key,'实例']))
  payload.extension='作者字段'
  const areas=materialSections(record(type,payload),true)
  assert.deepEqual(areas.flatMap(a=>a.fields??[]).sort(),Object.keys(payload).sort(),type)
  assert.equal(areas[0].band,'main')
  assert.equal(areas.find(item=>item.id==='time').band,'context')
 }
 const lean=materialSections(record('event',{action:'出发',actors:[],scene:null}),false)
 assert.deepEqual(lean.map(a=>a.id),['overview','time','history'])
})

test('cards use typed fields and the shared vocabulary; a plan or a prose mention never verifies a payoff',()=>{
 const input=record('thread',{question:'钥匙在哪？',thread_kind:'mystery',progress:'open',planned_payoff:'正文回收',setup_records:[],actual_payoff:[]})
 const view=materialCard(input,'plot'),labels=view.tags.map(t=>t.label)
 assert.equal(view.status,'候选');assert.equal(view.chapter,'第 3 章');assert.equal(view.note,'未解决')
 assert.ok(labels.includes('计划回收'));assert.ok(!labels.includes('正文回收'))
 const paid=materialCard({...input,payload:{...input.payload,actual_payoff:['event:x']}},'plot')
 assert.ok(paid.tags.some(t=>t.label==='正文回收'))
 assert.deepEqual(materialCard({...input,title:'改名',revision:'new'},'plot').icon,view.icon)
 assert.equal(materialCard(input,'world'),null)
})

test('world cards describe evidence rather than inferring whether the reader knows',()=>{
 const label=(...kinds)=>materialCard(record('world_rule',{statement:'合成规则。'},{
  display:{reader_visibility:{state:'revealed',revelations:kinds.map(presentation=>({presentation}))}}
 }),'world').visibility
 assert.equal(label(),'未关联揭示记录')
 assert.equal(label('hint'),'暗示')
 assert.equal(label('statement','statement','correction'),'人物陈述、纠正')
 assert.equal(label('reveal','narration'),'揭晓、旁白')
})

test('situational labels follow evidence and missing disclosure stays unresolved',()=>{
 const rule=record('world_rule',{statement:'水文与例外条件仍待核实。',domain:'海岛灯塔',conditions:['涨潮'],exceptions:[]},
  {display:{reader_visibility:{state:'unmarked'}}})
 const face=materialCard(rule,'world'),labels=face.tags.map(t=>t.label)
 assert.equal(face.visibility,'揭露待核对');assert.equal(face.note,'海岛灯塔')
 assert.ok(labels.includes('成立条件'));assert.ok(!labels.includes('例外条件')&&!labels.includes('水文'))
 assert.equal(labels.filter(t=>t==='成立条件').length,1)
 const water=materialCard({...rule,payload:{...rule.payload,domain:'水文'}},'world')
 assert.equal(water.tags[0].key,protocolTag('world','cycles','水文').key)
 const event=materialCard(record('event',{action:'抵达旧门。',location:'place:gate'}),'plot','时间待定位',{'place:gate':{title:'北渡口'}})
 assert.equal(event.group,'时间待定位');assert.equal(event.note,'北渡口')
 assert.ok(!event.tags.some(t=>t.label==='同时'))
 assert.equal(materialCard(record('entity',{entity_kind:'character',name:'安娜'}),'world'),null)
})

test('record illustrations vary using populated fields and survive reopening and reordering',()=>{
 const icons=new Set()
 for(let i=0;i<12;i++){
  const event=record('event',{actors:['character:a'],location:'place:gate',action:'抵达城门。',outcome:'取回钥匙。'},{id:'event:'+i})
  const {icon}=materialCard(event,'plot')
  assert.ok(shapes[icon.shape])
  icons.add(icon.shape)
  assert.deepEqual(materialCard({...event,title:'新标题'},'plot').icon,icon)
 }
 assert.deepEqual(icons,new Set(['group','entity','event','consequence']))
})

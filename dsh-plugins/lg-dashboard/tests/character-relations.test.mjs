import test from 'node:test'
import assert from 'node:assert/strict'
import {characterNeighbors,readCharacterRelations,relationFields,relationNetwork} from '../src/character-relations.js'
import {relationAt,relationLayout,relationPaths} from '../src/relation-layout.js'

const person={id:'lead',payload:{name:'林澈',aliases:['小林']}}
const entities=[{id:'lead',kind:'character',name:'林澈'},{id:'sailor',kind:'character',name:'阿远',aliases:['船夫']},
 {id:'port',kind:'place',name:'码头'},{id:'other',kind:'character',name:'许舟'}]
const relation=(id,subject,object,kind,approval='candidate')=>({id,approval,freshness:'current',related_changed:[],
 payload:{subject,object,relation:kind,description:kind+'的记录'}})
test('one node per person, both directions, current reviews and distinct observations',()=>{
 const records=[relation('a','lead','sailor','交接'),relation('b','other','lead','协作','confirmed'),relation('c','port','lead','途经'),
  relation('d','lead','lead','自身'),relation('e','sailor','lead','撤回','withdrawn'),{...relation('f','other','lead','失效'),freshness:'stale'}]
 const item={id:'lead',module:'core@2.relation',freshness:'current',entries:[{key:'bond1',facet:'bond',structured:{target:'船夫',kind:'师徒',attitude:'信任'}}]}
 const incoming={id:'sailor',title:'阿远',module:'core@1.relationships',freshness:'current',entries:[{key:'x',facet:'social',target_id:'lead',direction:'incoming',value:'委托'}]}
 const legacy={groups:[{module:'core@1.relationships',facets:[{id:'social',label:'职责关系'}],item:{...item,module:'core@1.relationships'}}]}
 const graph=characterNeighbors(person,{records,entities},{items:[item],incomingRelations:[incoming]},legacy)
 assert.deepEqual(graph.map(p=>p.id),['sailor','other'])
 assert.deepEqual(graph[0].notes.map(n=>[n.kind,n.status,n.direction]),[['师徒','已审查',''],['职责关系','已审查','out'],['交接','候选','out']])
 assert.equal(graph[1].notes[0].direction,'in');assert.equal(graph[1].notes[0].status,'已确认')
 assert.deepEqual(Object.fromEntries(relationFields('林澈',graph[0])),{对象:'阿远',关系:'师徒',本人的态度:'信任',来源:'已审查'})
 assert.deepEqual(Object.fromEntries(relationFields('林澈',graph[1])),{对象:'许舟',关系:'协作',方向:'许舟 → 林澈',关系说明:'协作的记录',来源:'已确认'})
})
test('direct and indirect portraits reuse the character descriptions by ID',()=>{
 const people=entities.filter(e=>e.kind==='character').map(e=>({
  id:e.id,type:'entity',payload:{entity_kind:'character',name:e.name,description:e.id==='sailor'?'银色卷发':'黑色短发'}
 }))
 const records=[...people,relation('a','lead','sailor','交接'),relation('b','sailor','other','委托')]
 const graph=relationNetwork(person,{entities,records})
 const {nodes}=relationLayout(graph)
 assert.equal(graph.characters.get('other'),people.find(p=>p.id==='other'))
 assert.equal(graph.characters.has('port'),false)
 assert.deepEqual(nodes.map(n=>[n.peer.id,n.peer.description]),[['sailor','银色卷发'],['other','黑色短发']])
})

test('explicit IDs survive homonyms and unresolved names do not create links to the wrong person',()=>{
 const duplicate={id:'second',kind:'character',name:'阿远'}
 const entries=['阿远','初夏','小林'].map((target,i)=>({key:String(i),facet:'bond',structured:{target,kind:'同伴'}}))
 entries.push({...entries[0],key:'explicit',target_id:'second'})
 const item={id:'lead',freshness:'current',module:'core@2.relation',entries}
 const {peers,characters}=relationNetwork(person,{records:[],entities:[...entities,duplicate]},{items:[item]})
 assert.deepEqual(new Set(peers.map(p=>p.id)),new Set(['name/初夏','second']))
 assert.equal(characters.has('name/初夏'),false)
 assert.equal(characters.get('second'),null,'a known ID without a timeline row can be read by ID')
})
test('relation reads are book and participant scoped, follow every page, and reject mixed revisions',async()=>{
 const calls=[],signal=new AbortController().signal
 const read=async({path,options})=>{calls.push([path,options]);return {book_id:'book',data_revision:'a',offset:options.offset,total:2,entities,
  records:[relation('r'+options.offset,'lead','sailor','交接')]}}
 const result=await readCharacterRelations('/one','lead',signal,read)
 assert.equal(result.records.length,2);assert.deepEqual(calls.map(([p,o])=>[p,o.participant,o.active_only,o.offset]),[['/one','lead',true,0],['/one','lead',true,1]])
 await assert.rejects(readCharacterRelations('/one','lead',signal,async input=>({...await read(input),data_revision:String(input.options.offset)})),/变动/)
})

test('peer links and a single two-hop neighbour come only from valid evidence and carry the true endpoints',()=>{
 const novice={id:'new',kind:'character',name:'新人'},mentor={id:'teacher',kind:'character',name:'季青'}
 const records=[relation('a','lead','sailor','交接'),relation('b','lead','other','主顾'),
  relation('c','other','sailor','同学'),relation('d','sailor','new','共事'),
  {...relation('e','other','new','已失效','confirmed'),related_changed:['old']},
  {...relation('f','other','new','已过期','confirmed'),freshness:'stale'}]
 const index=[{id:'teacher',module:'core@2.relation',freshness:'current',entries:[{
  key:'x',facet:'bond',structured:{target:'船夫',kind:'师徒',attitude:'关心'}}]}]
 const graph=relationNetwork(person,{entities:[...entities,novice,mentor],records},null,null,index)
 assert.equal(graph.direct.size,2)
 assert.equal(graph.edges.get('other').has('new'),false)
 const {nodes,lines}=relationLayout(graph)
 assert.deepEqual(nodes.map(n=>n.peer.id),['sailor','other','teacher'])
 const secondary=lines.find(l=>l.kind==='peer').edge
 assert.equal(Object.fromEntries(relationFields('林澈',secondary)).方向,'许舟 → 阿远')
 const branch=lines.find(l=>l.kind==='outer').edge
 assert.deepEqual(Object.fromEntries(relationFields('林澈',branch)),{人物:'阿远',对象:'季青',关系:'师徒',季青的态度:'关心',来源:'已审查'})
 assert.equal(lines.some(l=>l.edge.origin.id==='lead'&&l.edge.id==='teacher'),false)
})

test('dense groups use bounded, deterministic lanes and never promote a direct contact on another page to a two-hop contact',()=>{
 const cast=Array.from({length:23},(_,i)=>({id:'n'+i,name:'人'+i,kind:'character'}))
 const records=cast.map(({id})=>relation(id,'lead',id,'朋友'))
 for(const [i,{id}] of cast.entries())for(const peer of cast.slice(i+1))records.push(relation(id+'-'+peer.id,id,peer.id,'同学'))
 const graph=relationNetwork(person,{records,entities:cast})
 const shown=new Set()
 for(let page=0;page<4;page++){
  const view=relationLayout(graph,page)
  assert.ok(view.nodes.length<=6)
  assert.equal(view.lines.filter(l=>l.kind==='outer').length,0)
  assert.ok(view.lines.filter(l=>l.kind==='peer').length<=3)
  assert.deepEqual(view,relationLayout(graph,page))
  for(const {peer} of view.nodes)shown.add(peer.id)
  for(const line of view.lines){
   assert.ok(line.edge.notes.length)
   assert.ok([line.from.x,line.from.y,line.to.x,line.to.y].every(v=>Number.isFinite(v)&&v>0&&v<100))
  }
 }
 assert.equal(shown.size,cast.length)
 assert.equal(relationLayout(relationNetwork(person,{})).nodes.length,0)
})

test('ambiguous aliases and unresolved text cannot join separate reviewed dossiers',()=>{
 const archive=[{id:'sailor',module:'core@2.relation',freshness:'current',entries:['许舟','初夏'].map((target,i)=>({
  key:String(i),facet:'bond',structured:{target,kind:'同窗'}}))}]
 const records=[relation('a','lead','sailor','朋友')]
 const graph=relationNetwork(person,{entities:[...entities,{id:'twin',kind:'character',name:'许舟'}],records},null,null,archive)
 assert.deepEqual(relationLayout(graph).nodes.map(n=>n.peer.name),['阿远'])
})

test('every visible edge resolves to its actual endpoints on wide, tall and compact canvases',()=>{
 for(const count of [1,2,3,4,5,6])for(const branch of [false,true])for(const adjacent of [false,true]){
  const cast=Array.from({length:count},(_,i)=>({id:'c'+i,name:'角色'+i,kind:'character'}))
  const records=cast.map(({id})=>relation(id,'lead',id,'同行'))
  if(adjacent)for(const [i,{id}] of cast.entries())for(const other of cast.slice(i+1))records.push(relation(id+'-'+other.id,id,other.id,'同窗'))
  if(branch)records.push(relation('branch','c0','sailor','师徒'))
  const layout=relationLayout(relationNetwork(person,{records,entities:[...entities,...cast]}))
  assert.deepEqual(layout.center,{x:50,y:50})
  const coordinates=new Map([['lead',layout.center],...layout.nodes.map(n=>[n.peer.id,n.point])])
  for(const {from,to,edge,kind} of layout.lines){
   assert.deepEqual(from,coordinates.get(edge.origin.id))
   assert.deepEqual(to,coordinates.get(edge.id))
   if(kind==='peer')assert.ok(from.x===to.x||from.y===to.y)
   for(const [w,h] of [[275,190],[490,250],[300,380],[750,190]])for(const t of [.33,.5,.67]){
    const x=(from.x+(to.x-from.x)*t)*w/100,y=(from.y+(to.y-from.y)*t)*h/100
    assert.equal(relationAt(layout,x,y,w,h),edge.key,JSON.stringify({count,branch,adjacent,w,h,t,edge:edge.key}))
   }
  }
 }
})

test('curved links clear names and separate peer links, while level links stay straight',()=>{
 const cast=Array.from({length:6},(_,i)=>({id:'c'+i,name:'人物'+i,kind:'character'}))
 const records=cast.map(({id})=>relation(id,'lead',id,'同行'))
 records.push(relation('side','c0','c2','旧识'))
 const layout=relationLayout(relationNetwork(person,{entities:cast,records}))
 for(const [w,h] of [[275,190],[490,250],[300,380],[750,190]]){
  const paths=relationPaths(layout,w,h)
  assert.equal(paths.lines.filter(l=>l.d.includes(' C ')).length,5)
  for(const {peer,point} of paths.nodes){
   assert.equal(relationAt(paths,point.x*w/100,point.y*h/100,w,h),peer.key,'person takes priority at a junction')
  }
  for(const {edge,from,to,d} of paths.lines){
   const curved=from.y!==to.y
   assert.equal(d.includes(' C '),curved)
   const segments=paths.segments.filter(s=>s.edge===edge)
   assert.deepEqual(segments.at(-1).to,to)
   for(const {to:p} of segments){
    const x=p.x*w/100,y=p.y*h/100
    if(Math.abs(x-w/2)<=w*.14)assert.ok(y<h/2+(h>300?32:28)||y>h/2+54,'no line through the center name')
    const distance=q=>Math.hypot(x-q.x*w/100,y-q.y*h/100)
    if(distance(from)<=23)continue
    const target=paths.nodes.find(n=>n.peer.id===edge.id)
    assert.equal(relationAt(paths,x,y,w,h),distance(to)<=15?target.peer.key:edge.key)
   }
  }
 }
})

test('pixel hit bands cover the gaps between dashes and choose the closest edge regardless of paint order',()=>{
 const layout={center:{x:50,y:50},nodes:[],lines:[
  {from:{x:50,y:50},to:{x:76,y:50},edge:{key:'middle'}},
  {from:{x:50,y:50},to:{x:76,y:18},edge:{key:'top'}},
 ]}
 for(const lines of [layout.lines,[...layout.lines].reverse()]){
  const at=(x,y,touch=false)=>relationAt({...layout,lines},x,y,600,200,touch)
  assert.equal(at(325,99),'middle')
  assert.equal(at(325,90),'top')
  assert.equal(at(400,112),'middle')
  assert.equal(at(400,113),'')
  assert.equal(at(400,118,true),'middle')
  assert.equal(at(400,120,true),'')
  assert.equal(at(300,100),'')
  assert.equal(at(40,5),'')
 }
 assert.equal(relationAt(layout,40,5,0,0),'')
})

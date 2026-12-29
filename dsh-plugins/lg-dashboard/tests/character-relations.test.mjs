import test from 'node:test'
import assert from 'node:assert/strict'
import {characterNeighbors,readCharacterRelations,relationFields,relationNetwork,relationView} from '../src/character-relations.js'
import {relationAt,relationLayout,relationPaths} from '../src/relation-layout.js'

const person={id:'lead',payload:{name:'林澈',aliases:['小林']}}
const entities=[{id:'lead',kind:'character',name:'林澈'},{id:'sailor',kind:'character',name:'阿远',aliases:['船夫']},
 {id:'port',kind:'place',name:'码头'},{id:'other',kind:'character',name:'许舟'}]
const relation=(id,subject,object,kind,approval='candidate')=>({id,approval,freshness:'current',related_changed:[],
 payload:{subject,object,relation:kind,description:kind+'的记录'}})
test('a chapter graph uses only the bounded extraction, with the same anchor on every page',async()=>{
 const {relationsAtChapter}=await import('../src/character-relations.js')
 const signal=new AbortController().signal,calls=[]
 const rows=[relation('a','lead','sailor','交接'),relation('b','lead','other','协作')]
 const read=async({options})=>{
  calls.push([options.offset,options.through_chapter])
  return {book_id:'b',data_revision:'1',offset:options.offset,total:2,
   entities:[{id:'lead',name:'守灯人',kind:'character'},entities[1]],records:[rows[options.offset]]}
 }
 const result=await readCharacterRelations('/one',undefined,signal,read,7)
 assert.deepEqual(calls,[[0,7],[1,7]])
 const {network,name}=relationsAtChapter('lead',result)
 assert.equal(name,'守灯人')
 assert.deepEqual(network.peers.map(p=>p.id),['sailor'])
 assert.equal(relationsAtChapter('other',result),null)
 for(const bad of [0,-1,1.2,'7',null])await assert.rejects(readCharacterRelations('/one',undefined,signal,read,bad),/截止章/)
 assert.equal(calls.length,2)
})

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
test('reviewed bonds arriving through two reads count once; two owners and every cited observation stay separate',()=>{
 const bond=(id,target,attitude)=>({id,module:'core@2.relation',freshness:'current',entries:[
  {key:'bond',facet:'bond',target_id:target,structured:{target,kind:'同门',attitude}}]})
 const own=bond('lead','sailor','信任'),other=bond('sailor','lead','疑虑')
 const stamp={book_id:'same',data_revision:'v4'}
 const seen=(id,chapter,reverse=false)=>({...relation(id,reverse?'sailor':'lead',reverse?'lead':'sailor',chapter===9?'师生':'旧识'),
  type:'relation',revision:chapter,evidence:[{}],display:{source:{chapter,chapter_title:'位置'+chapter,paragraph:2},source_chapters:[chapter]}})
 const records=[seen('c',13,true),seen('a',9),seen('b',10)]
 const page={entities,records,...stamp}
 const directory={...stamp,rows:new Map()}
 const view=relationNetwork(person,page,{items:[own],incomingRelations:[other]},null,[own,structuredClone(other)],directory)
 const peer=view.direct.get('sailor')
 assert.deepEqual(peer.notes.map(n=>n.status),['已审查','已审查','候选','候选','候选'])
 assert.equal(view.edges.get('sailor').get('lead').notes.length,5)
 const values=i=>Object.fromEntries(relationFields('林澈',peer,peer.notes[i]))
 assert.equal(values(0).本人的态度,'信任')
 assert.equal(values(1).对方的态度,'疑虑')
 assert.deepEqual(peer.notes.slice(2).map(n=>n.proof.id),['a','b','c'])
 assert.equal(values(2).关系,'师生')
 assert.equal(values(4).方向,'阿远 → 林澈')
 assert.equal(values(4).来源,'位置13 · 候选')
 assert.deepEqual(peer.notes[4].proof,{id:'c',revision:13,citationCount:1,chapters:[13]})
 assert.ok(!JSON.stringify(peer.notes).includes('evidence'))
})

test('a relation citation opens only for the matching live directory and edition',()=>{
 const stamp={book_id:'one',data_revision:'now'}
 const r={...relation('rel','lead','sailor','旧识'),type:'relation',revision:7,evidence:[{}],display:{source_chapters:[9]}}
 const pick=(patch,anchor)=>relationNetwork(person,{entities,records:[{...r,...patch}],...stamp},null,null,[],
  anchor&&{...stamp,...anchor,rows:new Map()}).direct.get('sailor')?.notes[0]
 assert.equal(pick({},{}).proof.revision,7)
 for(const change of [{book_id:'other'},{data_revision:'was'},null])assert.equal(pick({},change).proof,undefined)
 for(const patch of [{confirmed_revision:6},{display:{source_chapters:[]}},{evidence:[]}])
  assert.equal(pick(patch,{}).proof,undefined)
 for(const patch of [{freshness:'stale'},{approval:'withdrawn'},{related_changed:['lead']}])
  assert.equal(pick(patch,{}),undefined)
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
 const {peers,characters,notice}=relationNetwork(person,{records:[],entities:[...entities,duplicate]},{items:[item]})
 assert.match(notice,/1 条已审关系涉及同名人物/)
 assert.deepEqual(new Set(peers.map(p=>p.id)),new Set(['name/初夏','second']))
 assert.equal(characters.has('name/初夏'),false)
 assert.equal(characters.get('second'),null,'a known ID without a timeline row can be read by ID')
})
test('a paused bond is never current, and one expired source cannot erase a separately cited bond',()=>{
 const entries=['sailor','other'].map((target_id,i)=>({key:'link'+i,facet:'bond',target_id,
  structured:{kind:i?'船主':'同伴',target:i?'许舟':'阿远'}}))
 const item={id:'lead',title:'林澈',module:'core@2.relation',entries,freshness:'current'}
 const own=patch=>relationNetwork(person,{entities},{items:[{...item,...patch}]})
 const paused={...item,entries:[{...entries[0],suspended:'待当事人确认'},entries[1]]}
 const view=own(paused)
 assert.deepEqual(view.peers.map(p=>p.id),['other'])
 assert.match(view.notice,/暂停/)
 assert.doesNotMatch(view.notice,/阿远|当事人/)
 const other={id:'sailor',payload:{name:'阿远'}}
 const incoming=record=>relationNetwork(other,{entities},
  {items:[],incomingRelations:[{...record,entries:[record.entries[0]]}]},null,[record])
 assert.equal(incoming(paused).direct.size,0)
 assert.equal(incoming(paused).notice,'')
 assert.equal(incoming(paused).edges.get('lead').get('other').notes.length,1)
 const mixed={...item,freshness:'stale',entryProof:{link0:{freshness:'stale'},link1:{freshness:'current'}}}
 assert.deepEqual(own(mixed).peers.map(p=>p.id),['other'])
 assert.match(own(mixed).notice,/来源已变更/)
 assert.equal(incoming(mixed).direct.size,0)
 const slim={...item,freshness:'stale',entries:[{...entries[0],freshness:'current'},{...entries[1],freshness:'stale'}]}
 assert.deepEqual([...incoming(slim).direct.keys()],['lead'])
 assert.equal(incoming(slim).edges.get('lead').has('other'),false)
 assert.equal(own({freshness:'stale'}).direct.size,0)
})
test('both views open one reviewed bond by its author, version and key, never the viewer or a nearby candidate',()=>{
 const outgoing={id:'lead',section:'people',module:'core@2.relation',title:'林澈',revision:3,freshness:'current',entries:[
  {key:'master',facet:'bond',target_id:'sailor',structured:{target:'阿远',kind:'同伴',attitude:'信任'}}]}
 const page={entities,records:[relation('r','lead','sailor','委托')]}
 const own=relationNetwork(person,page,{items:[outgoing]}).direct.get('sailor')
 const reverse=relationNetwork({id:'sailor',payload:{name:'阿远'}},page,{items:[],incomingRelations:[outgoing]}).direct.get('lead')
 for(const peer of [own,reverse]){
  assert.equal(peer.notes[0].main.id,'lead')
  assert.equal(peer.notes[0].main.revision,3)
  assert.equal(peer.notes[0].main.key,'master')
  assert.equal(peer.notes[0].proof,undefined)
  assert.equal(peer.notes[1].main,undefined)
  assert.equal('evidence' in peer.notes[0].main,false)
 }
 assert.deepEqual(own.notes[0].main,reverse.notes[0].main)
 assert.equal(Object.fromEntries(relationFields('阿远',reverse)).对方的态度,'信任')
})

test('a withheld reviewed bond is not an empty dossier or a hint on a possible recipient',()=>{
 const entry={key:'same',facet:'bond',target_ambiguous:true,structured:{target:'阿远',kind:'师徒'}}
 const item={id:'lead',module:'core@2.relation',freshness:'current',entries:[entry]}
 const own=patch=>relationNetwork(person,{entities},{items:[{...item,...patch}]})
 assert.equal(own().peers.length,0)
 assert.match(own().notice,/1 条已审关系涉及同名人物/)
 assert.doesNotMatch(own().notice,/阿远|师徒/)
 assert.match(own({freshness:'stale'}).notice,/来源已变更/)
 assert.equal(own({entries:[]}).notice,'')
 assert.equal(own({entries:[{...entry,target_id:'sailor'}]}).notice,'')
 const other={id:'sailor',payload:{name:'阿远'}}
 const recipient=relationNetwork(other,{entities},{items:[],incomingRelations:[item]},null,[item])
 assert.equal(recipient.notice,'')
 assert.equal(recipient.peers.length,0)
})
test('late dossiers, timelines and indirect bonds cannot restore links from a different Main revision',()=>{
 const stamp={book_id:'book',data_revision:'same'}
 const before={stamp:{...stamp,outline_revision:1}},pages={stamp:{...stamp,outline_revision:2}}
 const item={id:'lead',module:'core@2.relation',freshness:'current',
  entries:[{key:'first',facet:'bond',structured:{target:'阿远',kind:'同窗'}}]}
 const dossier={person,pages,registered:{items:[item]}}
 const timeline={pages,value:{...stamp,entities,records:[]}}
 const item2={...item,id:'sailor',entries:[{key:'second',facet:'bond',structured:{target:'许舟',kind:'师徒'}}]}
 const archive={pages,value:{book_id:'book',items:[item2]}}
 const waiting=relationView(pages,{...dossier,pages:before},timeline,archive)
 assert.equal(waiting.loading,true)
 assert.equal(waiting.peers.length,0)
 const stale=relationView(pages,dossier,timeline,{...archive,pages:before})
 assert.deepEqual(stale.peers.map(p=>p.id),['sailor'])
 assert.equal(stale.edges.get('sailor').has('other'),false)
 const late=relationView(pages,{person,pages},{pages:before,value:{...timeline.value,records:[relation('a','lead','other','同窗')]}})
 assert.equal(late.peers.length,0)
 const current=relationView(pages,dossier,timeline,archive)
 assert.equal(current.loading,false)
 assert.equal(current.edges.get('sailor').has('other'),true)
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

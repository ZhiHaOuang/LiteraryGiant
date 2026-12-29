import {test} from 'node:test'
import assert from 'node:assert/strict'
import {peopleLayout,sectionStats,summaryBasis,summaryCitations,summaryFrame,timelineItems} from '../src/story-sections-data.js'

test('the extraction cutoff follows its chapter and never widens to all chapters when missing',async()=>{
 const {extractionThrough}=await import('../src/character-sections.js')
 assert.equal(extractionThrough(undefined,''),'')
 assert.equal(extractionThrough([1,3,5],'3'),'2')
 assert.equal(extractionThrough([1,8,3,5],'3'),'3')
 assert.equal(extractionThrough([1,5],'3'),null)
 assert.equal(extractionThrough(undefined,'3'),null)
 assert.equal(extractionThrough([1,5],''),'')
})

test('the registered state tab distinguishes reviews, pending siblings and suspensions',async()=>{
 const {stateCaption}=await import('../src/character-sections.js')
 const entryProof={x:{freshness:'current'},y:{freshness:'current'},z:{freshness:'current'}}
 const state={module:'core@2.state',entries:Object.keys(entryProof).map(key=>({key})),entryProof}
 const page={items:[{module:'core@2.ability',entries:[{key:'x'}],freshness:'stale'},state]}
 assert.equal(stateCaption(),'Main')
 assert.equal(stateCaption(page),'Main · 已审')
 entryProof.x.reviewPending=true
 entryProof.y.freshness='stale'
 entryProof.y.reviewPending=true
 assert.equal(stateCaption(page),'Main · 2 项待核')
 state.entries[0].suspended='需复查'
 assert.equal(stateCaption(page),'Main · 1 项待核')
 entryProof.y={freshness:'current'}
 assert.equal(stateCaption(page),'Main · 有暂停')
})

test('summary navigation may reuse a pane during paging but never after edits or a failed read',()=>{
 for(const section of ['plot','world']){
  const query={section,offset:0},next={section,offset:12}
  const previews={stamp:{data_revision:'a',outline_revision:'v1'}}
  const page={total:13,items:[{freshness:'current',sourcePositions:[{chapter:1,paragraph:3}]}]}
  const shown={previews,query,page}
  assert.deepEqual(summaryFrame(shown,next,previews,''),{page,visible:query,pending:true})
  for(const change of [{data_revision:'b'},{outline_revision:'v2'}]){
   const refreshed={stamp:{...previews.stamp,...change}}
   assert.deepEqual(summaryFrame(shown,query,refreshed,''),{page:null,visible:query,pending:true})
   assert.deepEqual(summaryFrame(shown,query,refreshed,'failed'),{page:null,visible:query,pending:false})
   const replacement={total:1,items:[{freshness:'current',sourcePositions:[{chapter:1,paragraph:4}]}]}
   const frame=summaryFrame({previews:refreshed,query,page:replacement},query,refreshed,'')
   assert.deepEqual(summaryCitations(frame.page.items[0]),['第 1 章 · 第 4 段'])
   assert.equal(frame.pending,false)
  }
 }
})

test('summary chapter references group paragraphs and disappear if stale, invalid or absent',()=>{
 const value={freshness:'current',sourcePositions:[{chapter:3,paragraph:2},{chapter:3,paragraph:2},{chapter:3,paragraph:5},{chapter:4,paragraph:1}]}
 assert.deepEqual(summaryCitations(value),['第 3 章 · 第 2、5 段','第 4 章 · 第 1 段'])
 assert.deepEqual(summaryCitations({...value,freshness:'stale'}),[])
 assert.deepEqual(summaryCitations({...value,sourcePositions:[{chapter:1,paragraph:0}]}),[])
 assert.deepEqual(summaryCitations({}),[])
})

test('summary citations distinguish the speaker from the claim and keep unlabelled references separate',()=>{
 const fields=[{chapter:7,paragraph:36,roles:['speaker']},{chapter:7,paragraph:38,roles:['claim']},
   {chapter:7,paragraph:39},{chapter:7,scene:1,sceneParagraph:2,roles:['speaker','claim']}]
 const citations=sourcePositions=>summaryCitations({freshness:'current',sourcePositions})
 assert.deepEqual(citations(fields),['说话人 · 第 7 章 · 第 36 段','说法 · 第 7 章 · 第 38 段',
   '第 7 章 · 第 39 段','说话人、说法 · 第 7 章 · 场景 1 · 第 2 段'])
 for(const roles of [['draft'],null,'claim',[]])
   assert.deepEqual(citations([{chapter:7,paragraph:38,roles}]),['第 7 章 · 第 38 段'])
})

test('a plot milestone stays distinct from earlier steps even within a scene',()=>{
 const sourcePositions=[{chapter:13,scene:1,sceneParagraph:9},{chapter:13,scene:1,sceneParagraph:12,roles:['milestone']}]
 assert.deepEqual(summaryCitations({freshness:'current',sourcePositions}),[
   '第 13 章 · 场景 1 · 第 9 段','进度依据 · 第 13 章 · 场景 1 · 第 12 段'])
 assert.deepEqual(summaryCitations({freshness:'stale',sourcePositions}),[])
})

test('a scene-local paragraph never merges with another scene or a chapter paragraph',()=>{
 const citations=sourcePositions=>summaryCitations({freshness:'current',sourcePositions})
 const scene={chapter:4,scene:1,sceneParagraph:2}
 assert.deepEqual(citations([scene,scene,{...scene,sceneParagraph:3},{...scene,scene:2},{chapter:5,paragraph:2}]),[
  '第 4 章 · 场景 1 · 第 2、3 段','第 4 章 · 场景 2 · 第 2 段','第 5 章 · 第 2 段'])
 for(const bad of [null,{...scene,scene:0},{...scene,sceneParagraph:0},{...scene,paragraph:1},
  {chapter:4,sceneParagraph:2},{chapter:4,scene:2,paragraph:1}])assert.deepEqual(citations([bad]),[])
})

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
 assert.deepEqual(peopleLayout(310,'card'),{columns:2,pageSize:4})
})

test('a reviewed summary can be inferred, outdated or missing source metadata',()=>{
 assert.equal(summaryBasis({basis:'text',revision:2,freshness:'current'}),'据原文 · v2')
 assert.equal(summaryBasis({basis:'inference',revision:3,freshness:'stale'}),'推断 · v3 · 来源已变化，待复核')
 assert.equal(summaryBasis({basis:'inference',revision:1}),'推断 · v1 · 来源待核对')
 assert.equal(summaryBasis({}),'依据未标明 · 来源待核对')
 const current={basis:'text',revision:1,freshness:'current',sourceVoice:'人物说法'}
 assert.equal(summaryBasis(current),'人物说法 · 据原文 · v1')
 assert.equal(summaryBasis({...current,sourceVoice:'传闻',basis:'inference'}),'传闻 · 推断 · v1')
 assert.equal(summaryBasis({...current,sourceVoice:'unreviewed'}),'据原文 · v1')
 assert.equal(summaryBasis({...current,freshness:'stale'}),'据原文 · v1 · 来源已变化，待复核')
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

test('a missing modern read never revives a superseded skill and keeps unrelated legacy categories',async()=>{
 const {dossierSources}=await import('../src/character-sections.js')
 const owner={id:'lin',book_id:'book'}
 const groups=['abilities','identity','knowledge','relationships'].map(s=>({module:'core@1.'+s,item:{id:'lin'}}))
 const directory={book_id:'book',modules:new Map([['lin',[...groups.map(g=>g.module),'core@2.ability','core@2.relation']]])}
 const legacy={value:{...owner,groups}}
 const check=(modern,dir=directory)=>dossierSources('lin',dir,modern,legacy)
 const failed={error:'读取失败'}
 const kept=result=>result.previous.value.groups.map(g=>g.module)
 assert.deepEqual(kept(check(failed)),['core@1.identity','core@1.knowledge'])
 assert.deepEqual(kept(check(failed,null)),['core@1.knowledge'])
 const incomplete=check({value:{...owner,items:[]}})
 assert.match(incomplete.registered.error,/已变化/)
 assert.deepEqual(kept(incomplete),kept(check(failed)))
 const value={...owner,items:[{module:'core@2.ability'},{module:'core@2.relation'}]}
 for(const patch of [{id:'other'},{book_id:'other'}])assert.match(check({value:{...value,...patch}}).registered.error,/已变化/)
 assert.equal(check({value}).registered.value,value)
 assert.equal(check({value}).previous,legacy)
})

test('an added ability field keeps skill citations at member level, with or without a custom value',async()=>{
 const {characterSection}=await import('../src/character-sections.js')
 const {baseRegistration,applyOperation}=await import('../../lg-storydata/src/registration.js')
 const field={id:'realm',label:'境界',many:false,shape:'label',example:'入门'}
 const extended=applyOperation(baseRegistration,{type:'add_field',category:'ability',field})
 const category=extended.categories.find(c=>c.id==='ability')
 const skill={key:'spark',facet:'skill',structured:{name:'引火',level:'熟练',performance:'无需灯芯。'}}
 const extra={key:'realm',facet:'realm',structured:'入门'}
 const entryProof={spark:{fields:{name:[38],level:[40],performance:[41]}}}
 const view=entries=>characterSection(category,{items:[{module:'core@2.ability',entries,entryProof}]})
 for(const entries of [[skill],[skill,extra]]){
  const {direct,fields}=view(entries)
  assert.equal(direct.id,'skill')
  assert.deepEqual(direct.rows[0].item.entryProof,entryProof)
  assert.deepEqual(fields.filter(f=>f!==direct).map(f=>f.id),entries.length===2?['realm']:[])
 }
 assert.equal(view([extra]).direct,null)
 const old={groups:[{module:'core@1.abilities',facets:[],item:{entries:[{facet:'fire',value:'旧引火'}]}}]}
 assert.equal(characterSection(category,{items:[]},old).direct,null)
})

test('linked character summaries distinguish legacy beliefs from independently reviewed state',async()=>{
 const {linkedCharacterPage}=await import('../src/character-sections.js')
 const {baseRegistration}=await import('../../lg-storydata/src/registration.js')
 const person={id:'lin',section:'people',title:'林澈',basis:'text',freshness:'current',text:'父亲已死。'}
 const old={...person,module:'core@1.knowledge',revision:7}
 const state={...person,module:'core@2.state',revision:2,freshness:'stale',entries:[
  {key:'father',facet:'knowledge',structured:{target:'父亲',topic:'生死',method:'亲见',stance:'相信',conclusion:'父亲还活着。'}},
  {facet:'location',structured:'码头'}
 ]}
 const plain={...person,module:'core@1.summary',text:'林澈是守灯人。'}
 const page={book_id:'book',total:3,offset:0,items:[old,state,plain]}
 const record={...state,entryProof:{father:{freshness:'current'}}}
 const read=item=>action=>action==='registration'?baseRegistration:{book_id:'book',id:'lin',items:[item]}
 const {items}=await linkedCharacterPage(page,'book','lin',null,read(record))
 for(const patch of [{id:'other'},{revision:1},{section:'world'},{freshness:'current'}])
  await assert.rejects(linkedCharacterPage(page,'book','lin',null,read({...record,...patch})),/已变化/)
 assert.equal(items[0].title,'林澈 · 旧版人物认知 · 历史参考')
 assert.equal(items[0].text,'父亲已死。')
 assert.equal(items[1].title,'林澈 · 状态')
 assert.match(items[1].text,/当前认知.*亲见.*相信.*父亲还活着.*所在地.*码头/)
 assert.doesNotMatch(items[1].text,/已死/)
 assert.equal(summaryBasis(items[1]),'据原文 · v2 · 来源已变化，待复核')
 assert.equal(items[2],plain)
 assert.equal(state.text,'父亲已死。')
 await assert.rejects(linkedCharacterPage(page,'book','other'),/不匹配/)
})

test('linked legacy modules respect clears on another page of the same character only',async()=>{
 const {linkedCharacterPage}=await import('../src/character-sections.js')
 const person={id:'lin',section:'people',title:'林澈',text:'被困在岸边。'}
 const old={...person,module:'core@1.situation',revision:4}
 const state={...person,module:'core@2.state',revision:1,entries:[]}
 const page={book_id:'book',total:13,offset:12,items:[old]}
 const read=(action,path,options)=>{
  assert.deepEqual([action,path,options],['registeredCharacter','book',{id:'lin'}])
  return {book_id:'book',id:'lin',items:[state]}
 }
 const linked=await linkedCharacterPage(page,'book','lin',null,read)
 assert.equal(linked.items[0].title,'林澈 · 旧版当前处境与资源 · 已替代')
 assert.equal(linked.offset,12)
 await assert.rejects(linkedCharacterPage(page,'book','lin',null,()=>({book_id:'other',id:'lin',items:[state]})),/已变化/)
 const single=await linkedCharacterPage({...page,total:1,offset:0},'book','lin',null,()=>assert.fail())
 assert.equal(single.items[0].title,'林澈 · 旧版当前处境与资源')
})

test('linked character state respects local fields named knowledge and never revives a cleared summary',async()=>{
 const {linkedCharacterPage}=await import('../src/character-sections.js')
 const catalog={categories:[{id:'state',label:'状态',band:'outer',fields:[{id:'knowledge',shape:'integer',label:'学识'}]}]}
 const state={id:'lin',section:'people',title:'林澈',text:'旧判断',module:'core@2.state'}
 const page=entries=>{
  const item={...state,entries}
  return linkedCharacterPage({book_id:'A',total:1,items:[item]},'book','lin',null,
   a=>a==='registration'?catalog:{book_id:'A',id:'lin',items:[item]})
 }
 assert.equal((await page([{facet:'knowledge',structured:0}])).items[0].text,'学识 · 0')
 assert.equal((await page([])).items[0].text,'尚无状态登记。')
})

test('a linked person reads skill evidence and challenged beliefs once, without reviving the summary',async()=>{
 const {linkedCharacterPage,entryView}=await import('../src/character-sections.js')
 const {baseRegistration}=await import('../../lg-storydata/src/registration.js')
 const person={id:'lin',section:'people',title:'林澈',freshness:'current',text:'林澈 · 分项登记',revision:3}
 const ability={...person,module:'core@2.ability',entries:[{key:'a',facet:'skill',structured:{name:'辨认水痕',performance:'能判断前夜水位。'}}]}
 const state={...person,module:'core@2.state',entries:[{key:'b',facet:'knowledge',structured:{
  target:'父亲',topic:'行踪',method:'推断',stance:'相信',conclusion:'已经出海。'}}]}
 const page={book_id:'A',total:2,items:[ability,state]}
 const record={book_id:'A',id:'lin',items:[
  {...ability,entryProof:{a:{fields:{performance:[2]},freshness:'current'}}},
  {...state,entryProof:{b:{chapters:[5],freshness:'current',reviewPending:true}}}
 ]}
 let reads=0
 const read=(action,path,options)=>{
  if(action==='registration')return baseRegistration
  assert.equal(action,'registeredCharacter')
  assert.deepEqual(options,{id:'lin',sourceDetails:true})
  reads++
  return record
 }
 const [skill,belief]=(await linkedCharacterPage(page,'book','lin',null,read)).items
 assert.equal(reads,1)
 const visible=skill.detail.direct.rows[0]
 assert.equal(visible.entry.structured.name,'辨认水痕')
 assert.deepEqual(entryView(visible.item,visible.entry).proof.fields.performance,[2])
 assert.equal(belief.detail.status,'Main · 1 项待核')
 const {item,entry}=belief.detail.fields[0].rows[0]
 assert.equal(entryView(item,entry).current,undefined)
 assert.match(belief.text,/独审待核/)
 assert.doesNotMatch(belief.text,/已经出海/)
 record.items.pop()
 await assert.rejects(linkedCharacterPage(page,'book','lin',null,read),/已变化/)
})

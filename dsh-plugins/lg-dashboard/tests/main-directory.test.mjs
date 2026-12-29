import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readStoryOverview,readStoryTimeline} from '../../lg-books/src/story-data/read-model.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {digest} from '../../lg-storydata/src/contracts.js'
import {directoryPage,readPeopleDirectory,findPeople,readPersonMatch} from '../src/story-preload.js'
import {relationNetwork} from '../src/character-relations.js'
import {characterLanding} from '../src/character-sections.js'
import {characterLabeler} from '../src/story-fields.js'
import {sectionStats} from '../src/story-sections-data.js'

const books={readState:(path,fn)=>accessState(path,false,fn),changeState:(path,fn)=>accessState(path,true,fn)}
const api=createOutline(books)
const signal=new AbortController().signal
const read=({path,options})=>api.main(path,options)

function commit(path,changes){
 const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'合成码头',changes},'analyst')
 const verdict={decision:'approved',reason:'依据合成章节'}
 const items=api.inspect(path,token).review_items.map(({ref})=>({ref,...verdict}))
 api.review(path,token,items.length?{items}:verdict,'reviewer')
 api.commit(path,token)
}

for(const mixed of [false,true])test((mixed?'extracted alias':'Main title')+' cannot steal a relation from an identically named Main alias',async()=>{
 const path=mkdtempSync(join(tmpdir(),'main-alias-'))
 const fixture=mixed?createStoryFixture(path):null
 if(!mixed)createBook(path).db.close()
 const evidence=mixed?fixture.records.find(i=>i.record.id==='person:lin').record.evidence:
  [{document_id:1,version_id:1,paragraph:1,quote:'关上灯',sha256:digest('林澈关上灯。海风停了。')}]
 const target=mixed?'守灯人':'少安'
 const owner={section:'people',module:'core@1.summary',id:'person:lin',title:mixed?'林澈':'少安',text:'负责灯塔。',basis:'text',expected_revision:0,links:[],evidence}
 const second={...owner,id:'person:xing',title:'少行'}
 commit(path,[owner,second])
 const sender={...owner,id:'person:xi',title:'临溪',module:'core@2.relation',text:'两人的关系。',links:[second.id]}
 const relation={op:'create',facet:'bond',key:'master',sources:[1],structured:{target,kind:'师徒'}}
 commit(path,[{...sender,operations:[relation,{...relation,key:'peer',target_id:second.id,structured:{target,kind:'同伴'}}]}])
 const issued=()=>api.registeredCharacter(path,{id:sender.id})
 assert.equal(issued().items[0].entries[0].target_ambiguous,undefined)
 const names={op:'create',facet:'names',key:'names',sources:[1],structured:{primary:second.title,aliases:[target,'未公开别名']}}
 // Give the alias its own active passage. The extracted fixture's chapter
 // already contains prose, so a child scene cannot act as a second text.
 const quote='少行也被人称作'+target+'。'
 books.changeState(path,db=>{
  db.prepare("UPDATE documents SET kind='chapter',parent_id=NULL WHERE id=4").run()
  db.prepare('UPDATE document_versions SET content=? WHERE id=4').run(quote)
 })
 const profileSource={document_id:4,version_id:4,paragraph:1,quote,sha256:digest(quote)}
 commit(path,[{...second,module:'core@2.profile',evidence:[profileSource],operations:[names]}])
 const directory=await readPeopleDirectory(path,readStoryOverview(path,{active_only:true}),read,signal)
 const archive=api.main(path,{section:'people',relations_only:true}).items
 assert.equal(archive[0].entries[0].target_ambiguous,true)
 assert.equal(issued().items[0].entries[0].target_ambiguous,true)
 assert.equal(issued().items[0].entries[1].target_ambiguous,undefined)
 assert.deepEqual(api.registeredCharacter(path,{id:owner.id}).incomingRelations,[])
 assert.deepEqual(api.registeredCharacter(path,{id:second.id}).incomingRelations[0].entries.map(e=>e.key),['peer'])
 const timeline=readStoryTimeline(path,{include_candidates:true})
 const graph=relationNetwork(directory.rows.get(sender.id),timeline,issued(),null,archive,directory)
 assert.deepEqual(graph.peers.map(p=>[p.id,p.notes.map(n=>n.kind)]),[[second.id,['同伴']]])
 assert.match(graph.notice,/1 条已审关系涉及同名人物/)
 assert.doesNotMatch(graph.notice,/守灯人|少安|师徒|未公开别名/)
 assert.equal(relationNetwork(directory.rows.get(second.id),timeline,api.registeredCharacter(path,{id:second.id}),null,archive,directory).notice,'')
 assert.doesNotMatch(JSON.stringify([archive,directory.entities,issued()]),/未公开别名/)
 books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=4").run())
 assert.equal(api.registeredCharacter(path,{id:second.id}).items[0].freshness,'stale')
 // A stale alias cannot authorize a new link to a different character.
 assert.equal(issued().items[0].entries[0].target_ambiguous,true)
 assert.deepEqual(api.registeredCharacter(path,{id:owner.id}).incomingRelations,[])
})

test('a current reviewed call name can explain a link in both directions, never rewriting a name-only bond',async()=>{
 const path=mkdtempSync(join(tmpdir(),'addressed-'))
 const {db,document}=createBook(path)
 const [names,lesson,indirect]=['船工林澈，人称林老师。','林老师教临溪辨认航标。','临溪带老师靠岸。'].map((quote,i)=>{
  document(20+i,'chapter','第'+(4+i)+'章',quote)
  return {document_id:20+i,version_id:20+i,paragraph:1,quote,sha256:digest(quote)}
 })
 db.close()
 const subject={id:'lin',title:'林澈',section:'people',module:'core@2.profile',basis:'text',text:'别称。',links:[],evidence:[names],expected_revision:0}
 const profile={op:'create',facet:'names',key:'call',sources:[1],structured:{primary:'林澈',aliases:['林老师','未公开别名']}}
 commit(path,[{...subject,operations:[profile]}])
 const bond={op:'create',facet:'bond',key:'guide',sources:[1],structured:{target:'林老师',kind:'师生'}}
 commit(path,[{...subject,id:'xi',title:'临溪',module:'core@2.relation',evidence:[lesson,indirect],operations:[
  bond,{...bond,key:'trip',sources:[2],structured:{target:'林老师',kind:'同行'}},
  {...bond,key:'note',structured:{target:'未公开别名',kind:'旧识'}}]}])
 const timeline=readStoryTimeline(path,{include_candidates:true})
 const directory=await readPeopleDirectory(path,readStoryOverview(path,{active_only:true}),read,signal)
 const card=id=>api.registeredCharacter(path,{id})
 const network=id=>relationNetwork(directory.rows.get(id),timeline,card(id),null,api.main(path,{section:'people',relations_only:true}).items,directory)
 const from=network('xi').direct.get('lin'),back=network('lin').direct.get('xi')
 for(const peer of [from,back]){
  assert.deepEqual(peer?.notes.map(n=>n.kind),['师生'])
  assert.equal(peer.notes[0].matchedName,'林老师')
 }
 assert.deepEqual(card('lin').incomingRelations[0].entries.map(e=>e.key),['guide'])
 assert.equal(card('xi').items[0].entries[0].target_id,undefined)
 const original=books.readState(path,d=>JSON.parse(d.prepare("SELECT item FROM lg_outline_revisions WHERE id='xi'").get().item))
 assert.equal(original.entries[0].resolved_target_id,undefined)
 assert.equal(original.entries[0].target_id,undefined)
 books.changeState(path,d=>d.prepare("UPDATE document_versions SET content='更改了称呼' WHERE id=20").run())
 assert.deepEqual(card('lin').incomingRelations,[])
 assert.equal(network('xi').direct.has('lin'),false)
 assert.equal(network('xi').direct.has('name/林老师'),true)
})

test('a retired teaching name taken by another person cannot redirect an earlier bond or authorize its update',()=>{
 const path=mkdtempSync(join(tmpdir(),'used-'))
 const {db,document}=createBook(path)
 const sources=['林澈在学堂被称作林老师。','林老师教临溪辨认航标。','林澈不再任教。','林莺成了新的林老师。'].map((quote,i)=>{
  document(20+i,'chapter','第'+(i+1)+'章',quote)
  return {document_id:20+i,version_id:20+i,paragraph:1,quote,sha256:digest(quote)}
 })
 db.close()
 const subject={id:'lin',title:'林澈',section:'people',module:'core@2.profile',basis:'text',text:'别称。',links:[],evidence:[sources[0]],expected_revision:0}
 const call=primary=>({op:'create',facet:'names',key:'call',sources:[1],structured:{primary,aliases:['林老师']}})
 commit(path,[{...subject,operations:[call('林澈')]}])
 const bond={op:'create',facet:'bond',key:'guide',sources:[1],structured:{target:'林老师',kind:'师生'}}
 commit(path,[{...subject,id:'xi',title:'临溪',module:'core@2.relation',evidence:[sources[1]],operations:[bond]}])
 const card=id=>api.registeredCharacter(path,{id})
 const link=()=>card('xi').items[0].entries[0]
 assert.equal(link().resolved_target_id,'lin')
 commit(path,[{...subject,expected_revision:1,evidence:[sources[2]],operations:[{op:'retire',key:'call',reason:'退休。',sources:[1]}]}])
 assert.equal(link().resolved_target_id,undefined)
 commit(path,[{...subject,id:'ying',title:'林莺',evidence:[sources[3]],operations:[call('林莺')]}])
 assert.equal(link().target_ambiguous,true)
 assert.equal(link().resolved_target_id,undefined)
 assert.deepEqual(card('ying').incomingRelations,[])
 const next={...subject,id:'xi',title:'临溪',module:'core@2.relation',expected_revision:1,evidence:[sources[1]],
  operations:[{op:'update',key:'guide',sources:[1],structured:{attitude:'敬重'}}]}
 const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'回看',changes:[next]},'agent')
 const items=api.inspect(path,token).review_items.map(({ref})=>({ref,decision:'approved',reason:'独审通过。'}))
 api.review(path,token,{items},'independent')
 assert.throws(()=>api.commit(path,token,{requireUniqueRelations:true}),/同名/)
 assert.equal(card('xi').items[0].revision,1)
})

test('independent skills, relations and summary dossiers have one card per ID without extracted people',async()=>{
 const path=mkdtempSync(join(tmpdir(),'main-only-'))
 const {db,document}=createBook(path)
 const [first,second,third]=['少安教临溪引火，临溪初学。','少安停船靠岸。','临溪熟练引火。'].map((quote,i)=>{
  document(20+i,'chapter','第'+(4+i)+'章',quote)
  return {document_id:20+i,version_id:20+i,sha256:digest(quote),paragraph:1,quote}
 })
 db.close()
 const skill={id:'person:xi',title:'临溪',section:'people',module:'core@2.ability',basis:'text',text:'初学引火。',links:[],evidence:[first],expected_revision:0}
 const summary={...skill,id:'person:shao',title:'少安',module:'core@1.summary',text:'少安停船。',evidence:[second]}
 commit(path,[summary])
 commit(path,[{...skill,operations:[{key:'fire',facet:'skill',op:'create',sources:[1],structured:{name:'引火',level:'初学'}}]}])
 commit(path,[{...skill,expected_revision:1,text:'熟练引火。',evidence:[third],operations:[
  {key:'fire',op:'update',sources:[1],structured:{level:'熟练'}}]}])
 commit(path,[{...skill,module:'core@2.relation',links:[summary.id],text:'少安教临溪。',operations:[
  {op:'create',key:'master',facet:'bond',target_id:summary.id,sources:[1],structured:{target:summary.title,kind:'师徒'}}]}])
 const overview=readStoryOverview(path,{active_only:true})
 assert.equal(overview.total,0)
 const directory=await readPeopleDirectory(path,overview,read,signal)
 assert.deepEqual(sectionStats(overview,directory).people,[['人物',2],['提取侧写',0],['提取关系',0]])
 assert.equal(directory.mixed,false)
 assert.equal(characterLanding(directory.modules.get(skill.id)),'ability')
 assert.equal(characterLanding(directory.modules.get(summary.id)),'profile')
 assert.equal(characterLanding(['core@1.abilities']),'ability')
 const options={section:'people',directory_only:true,limit:1}
 const firstPage=api.main(path,options)
 assert.equal(firstPage.total,2)
 assert.deepEqual(Object.keys(firstPage.items[0]),['id','title','modules'])
 assert.equal(api.main(path,{...options,offset:1}).items[0].id,skill.id)
 for(const extra of [{section:'plot'},{id:skill.id},{relations_only:true},{directory_only:'yes'}])
  assert.throws(()=>api.main(path,{...options,...extra}))
 const main=api.registeredCharacter(path,{id:skill.id})
 const ability=main.items.find(i=>i.module===skill.module)
 assert.deepEqual(ability.entryProof.fire.fields,{name:[4],level:[6]})
 assert.equal(ability.entries[0].structured.level,'熟练')
 const timeline=readStoryTimeline(path)
 const graph=relationNetwork(directory.rows.get(skill.id),timeline,main,null,[],directory)
 assert.equal(graph.peers[0].id,summary.id)
 assert.equal(graph.characters.get(summary.id),directory.rows.get(summary.id))
 assert.equal(relationNetwork(directory.rows.get(skill.id),timeline,main,null,[],{...directory,data_revision:'old'}).characters.has(summary.id),false)
 const detail=()=>api.main(path,{section:'people',id:summary.id,other_modules:'extensions'}).items[0]
 assert.equal(api.main(path,{section:'people',id:summary.id}).items[0].sourcePositions,undefined)
 assert.deepEqual(detail().sourcePositions,[{chapter:5,paragraph:1}])
 books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=21").run())
 assert.equal(detail().freshness,'stale')
 assert.equal(detail().sourcePositions,undefined)
})

test('same IDs reuse active cards; same names with different IDs stay separate on each page',async()=>{
 const path=mkdtempSync(join(tmpdir(),'mixed-people-'))
 const base=createStoryFixture(path)
 const evidence=base.records.find(row=>row.record.id==='person:lin').record.evidence
 const item={section:'people',module:'core@1.summary',title:'林澈',text:'守灯人。',basis:'text',links:[],evidence,expected_revision:0}
 commit(path,['person:lin','person:other','person:third'].map(id=>({...item,id})))
 const overview=readStoryOverview(path,{active_only:true})
 const directory=await readPeopleDirectory(path,overview,read,signal)
 assert.equal(directory.mixed,true)
 assert.equal(directory.rows.has('person:lin'),false)
 assert.equal(directory.modules.has('person:lin'),true)
 assert.equal(sectionStats(overview,directory).people[0][1],4)
 const label=characterLabeler(directory.entities)
 for(const sort of ['importance','name']){
  const pages=[0,1].map(offset=>directoryPage(directory,{sort,offset,limit:1}))
  assert.deepEqual(pages.map(p=>p.records[0].id),['person:other','person:third'])
  assert.equal(new Set(pages.map(p=>label(p.records[0].id,'林澈'))).size,2)
  assert.ok(pages.every(p=>p.total===2&&p.records[0].mainOnly&&!p.records[0].approval))
 }
 const old=()=>{throw Error('Main 仅支持作者当前视图，请使用有效的查询条件')}
 assert.equal(await readPeopleDirectory(path,overview,old,signal),null)
 await assert.rejects(readPeopleDirectory(path,overview,input=>({...read(input),book_id:'wrong'}),signal),/目录已变化/)
})

test('a 100-person page boundary cannot mix equal-sized rosters across committed changes',async()=>{
 const path=mkdtempSync(join(tmpdir(),'main-roster-'))
 createBook(path).db.close()
 const evidence=[{document_id:1,version_id:1,paragraph:1,quote:'关上灯',sha256:digest('林澈关上灯。海风停了。')}]
 const person={section:'people',id:'person:0',title:'林澈',module:'core@2.ability',basis:'text',text:'关灯。',links:[],expected_revision:0,evidence}
 commit(path,[{...person,operations:[{key:'light',op:'create',facet:'skill',sources:[1],structured:{name:'关灯',level:'熟练'}}]}])
 const summary={...person,module:'core@1.summary'}
 for(let n=0;n<100;n+=20)commit(path,Array.from({length:20},(_,i)=>({...summary,id:'person:t'+String(n+i).padStart(2,'0'),title:'乘客'+(n+i)})))
 const overview=readStoryOverview(path,{active_only:true})
 const offsets=[]
 const directory=await readPeopleDirectory(path,overview,input=>{
  const page=read(input)
  offsets.push(page.offset)
  if(offsets.length===1){
   commit(path,[{...person,expected_revision:1,text:'撤下关灯。',operations:[{key:'light',op:'retire',sources:[1],reason:'撤下事项。'}]}])
   commit(path,[{...summary,id:'person:z',title:'新档案'}])
  }
  return page
 },signal)
 assert.deepEqual(offsets,[0,100,0,100])
 assert.equal(directory.rows.size,101)
 assert.equal(directory.rows.has(person.id),false)
 assert.equal(directory.rows.has('person:t99'),true)
 assert.equal(directory.rows.has('person:z'),true)
 const ordered=directoryPage(directory,{sort:'name',limit:101,offset:0}).records.map(r=>r.payload.name)
 assert.ok(ordered.indexOf('乘客2')<ordered.indexOf('乘客10'))
 let attempts=0
 await assert.rejects(readPeopleDirectory(path,overview,input=>({...read(input),directory_revision:++attempts}),signal),/目录已变化/)
 assert.equal(attempts,4)
 await assert.rejects(readPeopleDirectory(path,overview,input=>({...read(input),directory_revision:undefined}),signal),/需要更新/)
 const controller=new AbortController()
 await assert.rejects(readPeopleDirectory(path,overview,input=>{
  const page=read(input)
  if(page.offset)controller.abort()
  return page
 },controller.signal),{name:'AbortError'})
})

test('one author search across both sources keeps namesakes separate and ignores hidden and unrelated fields',async()=>{
 const overview={book_id:'sample',data_revision:'v3',entities:[
  {kind:'character',id:'doctor',name:'阮月',aliases:['阮大夫','大夫','Ｍｏｏｎ']},
  {kind:'character',id:'other',name:'李大夫',aliases:['大夫']},
  {kind:'place',id:'site',name:'阮月'}]}
 const items=[{id:'doctor',title:'阮医师',modules:['core@2.profile']},
  {id:'archived',title:'阮月',modules:['core@2.state'],hidden:'未公开别名'}]
 const directory=await readPeopleDirectory('book',overview,()=>({book_id:'sample',offset:0,total:items.length,items}),signal)
 const find=q=>findPeople(overview,directory,q)
 const names=find('阮月')
 assert.equal(names.length,2)
 assert.equal(new Set(names.map(r=>r.label)).size,2)
 assert.deepEqual(names.map(r=>r.source).sort(),['both','main'])
 assert.deepEqual(find('大夫').map(r=>r.id).sort(),['doctor','other'])
 assert.equal(find('阮医师')[0].id,'doctor')
 assert.equal(find(' moon ')[0].alternate,'Ｍｏｏｎ')
 assert.equal(find('未公开别名').length+find('site').length+find('  ').length,0)
 assert.deepEqual(findPeople(overview,null,'大夫').map(r=>r.source),['active','active'])
 const person={id:'doctor',payload:{entity_kind:'character',name:'阮月'}}
 let reads=0
 const pages={directory,read:({options})=>{
  assert.deepEqual(options,{id:'doctor',type:'entity',entity_kind:'character',active_only:true,limit:1})
  reads++;return {book_id:'sample',data_revision:'v3',records:[person]}
 }}
 const open=()=>readPersonMatch('book','doctor',overview,pages,signal)
 const main=await readPersonMatch('book','archived',overview,pages,signal)
 assert.equal(main.mainOnly,true)
 await assert.rejects(readPersonMatch('book','archived',{...overview,data_revision:'v5'},pages,signal),/已变化/)
 assert.equal(reads,0)
 assert.equal(await open(),person)
 assert.equal(reads,1)
 for(const wrong of [{book_id:'wrong'},{data_revision:'v4'},{records:[]},{records:[{...person,id:'archived'}]}]){
  pages.read=()=>({book_id:'sample',data_revision:'v3',records:[person],...wrong})
  await assert.rejects(open(),/已变化/)
 }
 const stopped=new AbortController()
 pages.read=()=>{stopped.abort();return {book_id:'sample',data_revision:'v3',records:[person]}}
 await assert.rejects(readPersonMatch('book','doctor',overview,pages,stopped.signal),{name:'AbortError'})
})

test('name checks annotate visible hits without creating a result for an unavailable person',()=>{
 const overview={entities:[{id:'a',kind:'character',name:'林澈',aliases:['守灯人']},
  {id:'b',kind:'character',name:'林舟'}],quality:{character_name_review:{visible_matches:['a']}}}
 const matches=findPeople(overview,null,'林')
 assert.deepEqual(matches.map(x=>[x.id,!!x.nameReview]).sort(),[['a',true],['b',false]])
 assert.equal(findPeople(overview,null,'守灯人')[0].nameReview,true)
 assert.deepEqual(findPeople(overview,null,'旧称'),[])
 for(const quality of [undefined,{}, {character_name_review:{visible_matches:{}}}]){
  assert.equal(findPeople({...overview,quality},null,'林澈')[0].nameReview,undefined)
 }
})

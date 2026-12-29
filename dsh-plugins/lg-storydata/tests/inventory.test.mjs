import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readBook} from '../../lg-books/src/read.js'
import {digest,fingerprint} from '../src/contracts.js'
import {skillsByPassage} from '../src/passage-skills.js'
import {reviewPassages} from '../src/review-passages.js'
import {createOutline} from '../src/service.js'
import {bookInventory,chapterInventory,earlierInventory,overview,studyInventory} from '../src/inventory.js'
import {perspectiveMenu} from '../../lg-books/src/story-data/queries.js'
import {bookPassageRows,groupPassageRows} from '../src/passage-view.js'
import {sameNameGroup} from '../src/name-sources-view.js'
import {nameQuotes,nameSources} from '../src/name-sources.js'
import {extractionComparisons,extractionPassages,extractionQuotes,passageRecords,summaryReferences} from '../src/summary-references.js'
import {extractedInventory} from '../src/extraction-index.js'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {collectStoryView,readStoryOverview} from '../../lg-books/src/story-data/read-model.js'
import {importStoryData,decideStoryRecord,storyRecordHistory} from '../../lg-books/src/story-data/store.js'
import {contractHash} from '../../lg-books/src/story-data/validate.js'

const api={snapshot:readBook,readState:(path,fn)=>accessState(path,false,fn)}

function mainReview(path){
  const books={...api,changeState:(p,fn)=>accessState(p,true,fn)}
  const outline=createOutline(books)
  function commit(changes){
    const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'靠岸',changes},'analyst')
    const verdict={decision:'approved',reason:'原文有据'}
    const items=outline.inspect(path,token).review_items.map(({ref})=>({ref,...verdict}))
    outline.review(path,token,items.length?{items}:verdict,'reviewer')
    outline.commit(path,token)
  }
  return {books,outline,commit}
}

test('a visible knowledge row warns about two unbound names without exposing other profiles',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-book-belief-'))
  const {db}=createBook(path)
  db.close()
  const {books,outline,commit}=mainReview(path)
  const reference={section:'people',module:'core@1.summary',basis:'text',text:'关灯。',links:[],expected_revision:0,
    evidence:[{document_id:1,version_id:1,sha256:digest('林澈关上灯。海风停了。'),quote:'林澈关上灯。',paragraph:1}]}
  const actor={...reference,id:'person:keeper',title:'沈枝',module:'core@2.state'}
  commit([{...actor,operations:[{op:'create',key:'light',facet:'knowledge',sources:[1],
    structured:{target:'林澈',topic:'灯的操作',conclusion:'林澈关上灯。',method:'亲见',stance:'相信'}}]}])
  const inventory=()=>bookInventory(books,path,{section:'people',facet:'knowledge',pageOnly:true,sourceDetails:true}).items[0]
  const dossier=()=>outline.registeredCharacter(path,{id:actor.id,sourceDetails:true}).items[0]
  assert.throws(()=>outline.registeredCharacter(path,{id:actor.id,sourceDetails:'yes'}),/人物档案 ID/)
  assert.equal(outline.registeredCharacter(path,{id:actor.id}).items[0].entryProof.light.sourcePositions,undefined)
  const sample=()=>bookInventory(books,path,{section:'people',facet:'knowledge',pageOnly:true}).items[0]
  assert.equal(sample().sourcePositions,undefined)
  assert.equal(sample().beliefProof,undefined)
  assert.deepEqual(inventory().sourcePositions,[{chapter:1,paragraph:1}])
  assert.deepEqual(inventory().sourcePositions,dossier().entryProof.light.sourcePositions)
  assert.equal(inventory().targetAmbiguous,undefined)
  commit([{...reference,id:'person:other-a',title:'林澈'}])
  assert.equal(inventory().targetAmbiguous,undefined)
  commit([{...reference,id:'person:other-b',title:'林澈'}])
  const alerts=scope=>{
    assert.deepEqual(scope,{path,book_id:'test-book',id:actor.id,revision:1,subject:'林澈',entries:[{key:'light',changed:1}]})
    return ['light','other-hidden-key']
  }
  const aware=createOutline(books,undefined,alerts)
  const detailed=aware.registeredCharacter(path,{id:actor.id,sourceDetails:true}).items[0]
  assert.equal(detailed.entryProof.light.reviewPending,true)
  assert.equal(aware.registeredCharacter(path,{id:actor.id}).items[0].entryProof.light.reviewPending,undefined)
  const row=bookInventory(books,path,{section:'people',facet:'knowledge',pageOnly:true,sourceDetails:true},alerts).items[0]
  assert.equal(row.beliefProof.reviewPending,true)
  const lastCheck={through:12,matched:6,prior:1,checked:1,pending:2,review:2,missing:1,openNew:1,contested:1,openPrior:0}
  const progress=scope=>({keys:alerts(scope),lastCheck})
  const withProgress=createOutline(books,undefined,progress)
  assert.equal(withProgress.registeredCharacter(path,{id:actor.id}).items[0].entryProof.light.lastCheck,undefined)
  const details=withProgress.registeredCharacter(path,{id:actor.id,sourceDetails:true}).items[0]
  assert.deepEqual(details.entryProof.light.lastCheck,lastCheck)
  const current=bookInventory(books,path,{section:'people',facet:'knowledge',pageOnly:true,sourceDetails:true},progress).items[0]
  assert.deepEqual(current.beliefProof.lastCheck,lastCheck)
  assert.equal(current.beliefProof.reviewPending,true)
  assert.doesNotMatch(JSON.stringify([details,current]),/other-hidden-key/)
  assert.equal(row.freshness,'current')
  assert.equal(row.structured.conclusion,'林澈关上灯。')
  assert.doesNotMatch(JSON.stringify([detailed,row]),/other-hidden-key/)
  assert.equal(dossier().entryProof.light.reviewPending,undefined)
  assert.equal(inventory().targetAmbiguous,true)
  assert.equal(dossier().entries[0].target_ambiguous,true)
  assert.doesNotMatch(JSON.stringify(inventory()),/person:other|document_id|version_id|quote|sha256|token|海风/)
  assert.equal(sample().targetAmbiguous,undefined)
})

test('Main ranks exact dossier names ahead of incidental mentions before slicing a page',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-name-rank-'))
  const {db}=createBook(path)
  db.close()
  const {books,commit}=mainReview(path)
  const reference={section:'world',module:'core@1.summary',basis:'text',text:'海风停了。',links:[],expected_revision:0,
    evidence:[{document_id:1,version_id:1,sha256:digest('林澈关上灯。海风停了。'),quote:'海风停了。',paragraph:1}]}
  const titles=[...Array.from({length:10},(_,i)=>'码头 '+i),'海风湾','海风','海风']
  commit(titles.map((title,index)=>({...reference,id:'place-'+String(index).padStart(2,'0'),title})))
  const search=(query,offset=0,limit=8)=>bookInventory(books,path,{section:'world',pageOnly:true,query,offset,limit})
  const first=search('  海风 '),next=search('海风',8)
  assert.equal(first.total,titles.length)
  assert.deepEqual(first.items.slice(0,4).map(i=>i.id),['place-11','place-12','place-10','place-00'])
  assert.deepEqual([...first.items,...next.items].map(i=>i.id),search('海风',0,30).items.map(i=>i.id))
  assert.deepEqual(search('  ').items,search('').items)
  assert.equal(search('').items[0].id,'place-00')
  assert.equal(search("风'").total,0)
  const statuses=(freshness,offset=0)=>bookInventory(books,path,{pageOnly:true,freshness,offset,limit:8,query:' 海风 '})
  assert.equal(statuses('stale').total,0)
  assert.deepEqual(statuses('current',8).items,next.items)
  for(const bad of ['pending',null,true,0,''])assert.throws(()=>statuses(bad),/筛选/)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='风又大了。' WHERE id=1").run())
  assert.equal(statuses('current').total,0)
  assert.equal(statuses('stale',8).total,titles.length)
  assert.deepEqual([...statuses('stale').items,...statuses('stale',8).items],search('海风',0,30).items)
  assert.equal(statuses('stale',16).items.length,0)
})

test('Main links count independent current items, keep field sources and never imply extracted records',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-main-citations-'))
  const {db,document}=createBook(path)
  document(20,'chapter','第四章','临溪初学引火，少安停船。')
  document(21,'scene','港口','少安停船。','draft',5)
  document(22,'chapter','第五章','潮音阁位于港口，临溪会听潮。')
  document(23,'chapter','第六章','临溪已熟练引火。')
  const proof=id=>{
    const {content}=db.prepare('SELECT content FROM document_versions WHERE id=?').get(id)
    return {document_id:id,version_id:id,paragraph:1,quote:content,sha256:digest(content)}
  }
  const [early,scene,place,late]=[20,21,22,23].map(proof)
  db.close()
  const {books,commit}=mainReview(path)
  const plot={id:'plot:dock',section:'plot',module:'core@1.summary',title:'停船',text:'少安停船。',
    basis:'text',links:[],expected_revision:0,evidence:[early,scene]}
  const world={...plot,id:'world:port',section:'world',title:'潮音阁',text:'临港而建。',evidence:[place]}
  const person={...plot,id:'person:xi',section:'people',module:'core@2.ability',title:'临溪',text:'初学引火，会听潮。',evidence:[early,place]}
  commit([plot,world])
  // The scene was active at approval. Moving it under a parent with its
  // own text makes it a historical link without changing its version.
  books.changeState(path,db=>db.prepare('UPDATE documents SET parent_id=20 WHERE id=21').run())
  commit([{...person,operations:[
    {op:'create',key:'fire',facet:'skill',sources:[1],structured:{name:'引火',level:'初学'}},
    {op:'create',key:'tide',facet:'skill',sources:[2],structured:{name:'听潮',level:'掌握'}}
  ]}])
  commit([{...person,expected_revision:1,text:'熟练引火。',evidence:[late],operations:[
    {op:'update',key:'fire',sources:[1],structured:{level:'熟练'}}
  ]}])
  const chapterLinks=()=>chapterInventory(books,path,{details:true}).chapters.slice(-3).map(c=>[c.id,c.mainEntries,c.records])
  assert.deepEqual(chapterLinks(),[[20,2,0],[22,2,0],[23,1,0]])
  const view=bookInventory(books,path)
  assert.equal(view.main,4)
  assert.equal(view.records,0)
  const item=key=>view.items.find(row=>(row.key??row.id)===key)
  assert.deepEqual(item('plot:dock').chapters,[20])
  assert.deepEqual(item('world:port').chapters,[22])
  assert.deepEqual(item('fire').chapters,[20,23]) // The name and updated level have different sources.
  assert.deepEqual(item('tide').chapters,[22])
  const byChapter=(chapter,other={})=>bookInventory(books,path,{chapter,pageOnly:true,...other})
  assert.equal(byChapter(20,{limit:1}).total,2)
  assert.equal(byChapter(20,{limit:1,offset:1}).items.length,1)
  assert.deepEqual(byChapter(20,{section:'plot'}).items.map(i=>i.id),['plot:dock'])
  assert.deepEqual(byChapter(22,{section:'people'}).items.map(i=>i.key),['tide'])
  assert.deepEqual(byChapter(23,{query:'引火'}).items.map(i=>i.key),['fire'])
  assert.equal(byChapter(22,{query:'引火'}).total,0)
  assert.equal(byChapter(21).total,0) // Use the parent chapter, not its scene ID.
  assert.equal(byChapter(1).total,0)
  for(const bad of [-1,0,NaN,20.5,'20',null])assert.throws(()=>byChapter(bad),/筛选/)
  // The parent already has its own prose. Its extra scene remains a historical
  // link, but must not pass for another adopted passage.
  assert.equal(item('plot:dock').freshness,'stale')
  assert.ok(view.items.filter(i=>i.id!=='plot:dock').every(row=>row.freshness==='current'))
  assert.doesNotMatch(JSON.stringify(view),/sha256|quote|document_id|version_id|临溪已熟练引火/)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=23").run())
  const changed=bookInventory(books,path,{section:'people',pageOnly:true})
  assert.deepEqual(changed.items.map(i=>[i.key,i.freshness]),[['fire','stale'],['tide','current']])
  assert.deepEqual(chapterLinks(),[[20,2,0],[22,2,0],[23,1,0]]) // A stale citation is still a link.
})

test('scene-backed chapters agree across Main, Book Records, skill revisions and prior judgments',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-main-scenes-'))
  const {db,document}=createBook(path)
  const add=(id,content,parent)=>{
    document(id,parent?'scene':'chapter','片段 '+id,content,'draft',parent)
    return {document_id:id,version_id:id,paragraph:1,quote:content,sha256:digest(content)}
  }
  add(20,' \n　')
  document(19,'scene','未采用','不参与排序。','candidate',20)
  const early=add(21,'临溪初学引火，需要灯芯。灯灭了。',20)
  const place=add(22,'潮音阁在港口。',20)
  add(30,'')
  const late=add(31,'临溪熟练引火，不再需要灯芯。周涛看见火又亮了。',30)
  const misc=add(40,'临溪另会听潮。')
  db.prepare('UPDATE documents SET sequence=0 WHERE id=22').run()
  db.close()
  const {books,outline,commit}=mainReview(path)
  const actor={id:'person:xi',section:'people',module:'core@2.ability',title:'临溪',text:'引火。',basis:'text',links:[],expected_revision:0,evidence:[early,misc]}
  const held={...actor,id:'person:tao',title:'周涛',module:'core@2.state',text:'周涛以为灯灭。',evidence:[early]}
  const plot={...actor,id:'plot:fire',section:'plot',module:'core@1.summary',title:'灯火',text:'灯灭后又亮了。',evidence:[early,place,late]}
  const world={...plot,id:'world:port',section:'world',title:'潮音阁',text:'临港而建。',evidence:[place]}
  commit([plot,world])
  commit([{...actor,operations:[
    {op:'create',key:'fire',facet:'skill',sources:[1],structured:{name:'引火',level:'初学',limit:'需要灯芯。'}},
    {op:'create',key:'tide',facet:'skill',sources:[2],structured:{name:'听潮',level:'熟悉'}}]}])
  commit([{...held,operations:[{op:'create',key:'fire',facet:'knowledge',sources:[1],
    structured:{target:'灯',topic:'亮灭',method:'亲见',stance:'相信',conclusion:'灯灭了。'}}]}])
  commit([{...actor,expected_revision:1,evidence:[late],operations:[{op:'update',key:'fire',sources:[1],structured:{level:'熟练',limit:null}}]}])
  commit([{...held,expected_revision:1,evidence:[late],operations:[{op:'update',key:'fire',sources:[1],structured:{conclusion:'灯又亮了。'}}]}])
  const record={schema_version:'1.0.0',id:'person:draft',type:'entity',title:'临溪',summary:'候选人物。',basis:'text',
    scope:{kind:'book',description:'测试作品',targets:[]},story_time:{kind:'unknown',label:'未知',after_event:null,before_event:null},
    evidence:[early],author_note:'',links:[],payload:{entity_kind:'character',name:'临溪',aliases:[],description:'待核实。'}}
  importStoryData(path,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',operation:'draft',
    run:{id:'draft',producer:'author',method:'合成回归'},coverage:[{document_id:21,version_id:21,sha256:early.sha256,status:'complete',note:'测试'}],
    records:[{expected_revision:null,record}]})
  const chapters=chapterInventory(books,path,{details:true}).chapters.slice(-3)
  assert.deepEqual(chapters.map(c=>[c.id,c.mainEntries,c.records]),[[20,3,1],[30,3,0],[40,1,0]])
  for(const c of chapters){
    const filter={chapter:c.id,limit:1,pageOnly:true}
    const ids=new Set()
    for(let offset=0;offset<c.mainEntries;offset++){
      const page=bookInventory(books,path,{...filter,offset})
      assert.equal(page.total,c.mainEntries)
      ids.add(page.items[0].id)
    }
    assert.equal(ids.size,c.mainEntries)
    assert.equal(ids.has(record.id),false)
  }
  const main=section=>outline.main(path,{section}).items[0]
  const proof=id=>outline.registeredCharacter(path,{id}).items[0].entryProof
  const book=(options={})=>bookInventory(books,path,{pageOnly:true,skillProofs:true,...options})
  const fire=()=>book({chapter:30,section:'people'}).items.find(i=>i.id===actor.id).skillProof
  const detail=section=>book({sourceDetails:true,section}).items
  const belief=()=>detail('people').find(row=>row.facet==='knowledge')
  assert.deepEqual(belief().sourcePositions,[{chapter:5,scene:1,sceneParagraph:1}])
  const first=[{chapter:4,scene:2,sceneParagraph:1}],second=[{chapter:5,scene:1,sceneParagraph:1}]
  const reordered=[{chapter:5,scene:2,sceneParagraph:1}]
  const withProof=id=>outline.registeredCharacter(path,{id,sourceDetails:true}).items[0].entryProof.fire
  assert.deepEqual(belief().beliefProof.previousBelief,{...proof(held.id).fire.previousBelief,sourcePositions:first})
  assert.deepEqual(belief().beliefProof,withProof(held.id))
  const ability=()=>detail('people').find(row=>row.id===actor.id&&row.key==='fire').skillProof
  assert.deepEqual(ability().fieldPositions,{name:first,level:second,limit:second})
  assert.deepEqual(ability(),withProof(actor.id))
  assert.deepEqual(ability().previousSkill.limit,{...proof(actor.id).fire.previousSkill.limit,
    sourcePositions:first,updatedSourcePositions:second})
  assert.doesNotMatch(JSON.stringify(ability()),/document_id|version_id|quote|sha256|token|临溪初学引火/)
  assert.equal(fire().fieldPositions,undefined)
  assert.equal(proof(held.id).fire.previousBelief.sourcePositions,undefined)
  assert.deepEqual(detail('world')[0].sourcePositions,main('world').sourcePositions)
  assert.deepEqual(detail('plot')[0].sourcePositions,main('plot').sourcePositions)
  assert.equal(book({section:'world'}).items[0].sourcePositions,undefined)
  assert.doesNotMatch(JSON.stringify(belief()),/document_id|version_id|quote|sha256|token|临溪初学引火/)
  const skill=proof(actor.id).fire
  assert.deepEqual(skill.fields,{name:[4],level:[5],limit:[5]})
  assert.deepEqual(skill.previousSkill.limit,{value:'需要灯芯。',revision:1,chapters:[4],updatedChapters:[5]})
  assert.equal(skill.previousSkill.level.value,'初学')
  assert.deepEqual(fire(),skill)
  assert.deepEqual(book({chapter:20,section:'people'}).items[0].skillProof,skill)
  assert.deepEqual(book({chapter:40}).items[0].skillProof,proof(actor.id).tide)
  assert.equal(book({facet:'knowledge'}).items[0].skillProof,undefined)
  assert.doesNotMatch(JSON.stringify(book()),/document_id|version_id|quote|sha256|token|actor|临溪初学引火/)
  assert.doesNotMatch(JSON.stringify(bookInventory(books,path)),/skillProof|需要灯芯|初学/)
  assert.deepEqual(proof(actor.id).tide.chapters,[6])
  assert.deepEqual(proof(held.id).fire.chapters,[5])
  assert.deepEqual(proof(held.id).fire.previousBelief.chapters,[4])
  assert.deepEqual(main('plot').sourcePositions,[{chapter:4,scene:1,sceneParagraph:1},
    {chapter:4,scene:2,sceneParagraph:1},{chapter:5,scene:1,sceneParagraph:1}])
  assert.deepEqual(main('world').sourcePositions,[{chapter:4,scene:1,sceneParagraph:1}])
  // Chapter 4 supports an old belief, a level before the upgrade and a
  // cleared limit. Neither the extraction nor the unchanged sibling is a match.
  const earlier=(number=4,options={},lookup)=>earlierInventory(books,path,{chapter:20,number,...options},lookup)
  assert.equal(chapterInventory(books,path,{details:true}).earlier,true)
  const archive=earlier()
  assert.equal(archive.version,'lg.storydata.earlier.v1')
  assert.equal(archive.items.length,3)
  assert.equal(archive.next,null)
  const limit=archive.items.find(i=>i.member==='limit')
  assert.equal(limit.previous.value,'需要灯芯。')
  assert.equal(limit.current.value,null)
  assert.deepEqual(limit.previous.sourcePositions,first)
  assert.deepEqual(limit.current.sourcePositions,second)
  assert.deepEqual(archive.items.map(i=>i.member??i.facet).sort(),['knowledge','level','limit'])
  const oldBelief=archive.items.find(i=>i.facet==='knowledge')
  assert.equal(oldBelief.previous.conclusion,'灯灭了。')
  assert.equal(oldBelief.current.conclusion,'灯又亮了。')
  assert.equal(oldBelief.previous.stance,'相信')
  assert.equal(oldBelief.title,'周涛')
  assert.doesNotMatch(JSON.stringify(archive),/听潮|候选|document_id|version_id|quote|sha256|token|临溪初学引火/)
  const pending=earlier(4,{},()=>({keys:['fire']})).items.find(i=>i.facet==='knowledge')
  assert.deepEqual(pending.current,{pending:true})
  assert.doesNotMatch(JSON.stringify(pending),/灯又亮了/)
  assert.equal(earlier(4,{limit:1}).next,1)
  assert.deepEqual([0,1].flatMap(offset=>earlier(4,{limit:1,offset}).items),archive.items)
  assert.deepEqual(earlier(6,{chapter:40}).items,[])
  for(const invalid of [{chapter:21},{chapter:0},{number:0},{limit:0},{limit:9},{offset:-1}])
    assert.throws(()=>earlier(4,invalid))
  assert.deepEqual(chapterInventory(books,path,{details:true}).chapters.slice(-3),chapters)
  const source=()=>outline.entrySources(path,{id:actor.id,module:actor.module,key:'fire',revision:2,member:'name'})[0]
  assert.equal(source().current,true)
  const update=sql=>books.changeState(path,db=>db.prepare(sql).run())
  update('UPDATE documents SET sequence=0 WHERE id=30')
  assert.throws(()=>earlier(),/order/)
  assert.deepEqual(earlier(5).items.map(i=>i.previous.sourcePositions),[reordered,reordered,reordered])
  assert.deepEqual(proof(actor.id).fire.previousSkill.limit,{value:'需要灯芯。',revision:1,chapters:[5],updatedChapters:[1]})
  assert.deepEqual(fire(),proof(actor.id).fire)
  assert.deepEqual(proof(held.id).fire.chapters,[1])
  assert.deepEqual(belief().sourcePositions,[{chapter:1,scene:1,sceneParagraph:1}])
  assert.deepEqual(belief().beliefProof.previousBelief.chapters,[5])
  assert.deepEqual(belief().beliefProof.previousBelief.sourcePositions,reordered)
  assert.deepEqual(ability().fieldPositions.level,[{chapter:1,scene:1,sceneParagraph:1}])
  assert.deepEqual(ability().previousSkill.limit.sourcePositions,reordered)
  assert.deepEqual(proof(held.id).fire.previousBelief.chapters,[5])
  assert.deepEqual(chapterInventory(books,path,{details:true}).chapters.map(c=>c.id).slice(0,1),[30])
  // Scene ordinals follow the live chapter order. Historical paragraph
  // numbers are explicitly separate from current sources and review history.
  update("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (131,31,2,'draft','临溪未曾点火。','修订','2026-11-08')")
  update('UPDATE documents SET active_version_id=131 WHERE id=31')
  assert.deepEqual(earlier(5).items,[])
  const shifted=[{chapter:1,scene:1,sceneParagraph:1,sameText:false}]
  for(const row of [belief(),ability(),withProof(held.id),withProof(actor.id),main('plot'),detail('plot')[0]]){
    assert.equal(row.freshness,'stale')
    assert.deepEqual(row.reviewLocations,shifted)
    assert.equal(row.sourcePositions,undefined)
    assert.doesNotMatch(JSON.stringify(row.reviewLocations),/临溪|周涛|quote|token|version|_id|sha/)
  }
  assert.equal(belief().beliefProof,undefined)
  const changed={chapter:30,sourceDetails:true,section:'people',freshness:'stale',limit:1}
  const changedRows=[book(changed),book({...changed,offset:1})]
  assert.ok(changedRows.every(p=>p.total===2&&p.items.length===1))
  assert.deepEqual(changedRows.flatMap(p=>p.items),book({chapter:30,sourceDetails:true,section:'people'}).items)
  assert.equal(book({...changed,query:'引火'}).total,1)
  assert.equal(book({...changed,freshness:'current'}).total,0)
  assert.equal(book({...changed,chapter:40,freshness:'current'}).total,1)
  assert.equal(book({...changed,chapter:40}).total,0)
  assert.equal(book({section:'plot',freshness:'stale'}).total,1)
  assert.equal(book({section:'world',freshness:'stale'}).total,0)
  assert.deepEqual(ability().fieldPositions,{name:reordered})
  assert.equal(main('world').reviewLocations,undefined)
  // A scene match is local to that scene, even after reordering its chapter.
  update("UPDATE document_versions SET content='新增。'||char(10)||(SELECT content FROM document_versions WHERE id=31) WHERE id=131")
  for(const row of [belief(),ability(),main('plot')]){
    assert.deepEqual(row.reviewLocations,[{...shifted[0],matchingParagraph:2}])
    assert.equal(row.sourcePositions,undefined)
    assert.equal(row.freshness,'stale')
  }
  update("UPDATE document_versions SET state='candidate' WHERE id=131")
  assert.equal(main('plot').reviewLocations,undefined)
  update("UPDATE documents SET active_version_id=31 WHERE id=31")
  assert.equal(belief().reviewLocations,undefined)
  update('UPDATE documents SET sequence=30 WHERE id=30')
  update('UPDATE documents SET active_version_id=NULL WHERE id=20')
  assert.equal(source().current,true)
  assert.equal(chapterInventory(books,path,{details:true}).chapters.find(c=>c.id===20).source,'scenes')
  update('UPDATE documents SET active_version_id=20 WHERE id=20')
  update("UPDATE document_versions SET content='父章已另写正文。' WHERE id=30")
  assert.equal(source().current,true)
  assert.deepEqual(proof(actor.id).fire.fields,{name:[4],level:[],limit:[]})
  assert.deepEqual(ability().fieldPositions,{name:first})
  assert.equal(ability().previousSkill,undefined)
  assert.deepEqual(fire(),proof(actor.id).fire)
  assert.equal(fire().removals,undefined)
  assert.equal(proof(actor.id).fire.previousSkill,undefined)
  assert.equal(proof(held.id).fire.freshness,'stale')
  assert.equal(belief().reviewLocations,undefined)
  assert.equal(main('plot').reviewLocations,undefined)
  assert.equal(belief().beliefProof,undefined)
  assert.equal(belief().sourcePositions,undefined)
  assert.equal(detail('plot')[0].sourcePositions,undefined)
  assert.equal(proof(held.id).fire.previousBelief,undefined)
  assert.equal(main('world').freshness,'current')
  assert.equal(main('plot').sourcePositions,undefined)
  update("UPDATE document_versions SET content='' WHERE id=30")
  for(const [change,reset] of [
    ["UPDATE document_versions SET content='整章新稿。' WHERE id=20","UPDATE document_versions SET content='' WHERE id=20"],
    ["UPDATE documents SET state='archived' WHERE id=20","UPDATE documents SET state='draft' WHERE id=20"],
    ["UPDATE document_versions SET state='candidate' WHERE id=20","UPDATE document_versions SET state='draft' WHERE id=20"],
    ["UPDATE documents SET state='archived' WHERE id=21","UPDATE documents SET state='draft' WHERE id=21"],
    ['UPDATE documents SET parent_id=NULL WHERE id=21','UPDATE documents SET parent_id=20 WHERE id=21'],
    ['UPDATE documents SET parent_id=22 WHERE id=21','UPDATE documents SET parent_id=20 WHERE id=21'],
    ["UPDATE document_versions SET state='candidate' WHERE id=21","UPDATE document_versions SET state='draft' WHERE id=21"]
  ]){
    update(change)
    assert.equal(source().current,false,change)
    assert.equal(main('plot').sourcePositions,undefined,change)
    assert.equal(proof(actor.id).fire.previousSkill,undefined,change)
    assert.deepEqual(fire(),proof(actor.id).fire,change)
    assert.deepEqual(fire().removals.limit,{revision:1,updatedChapters:proof(held.id).fire.chapters},change)
    assert.doesNotMatch(JSON.stringify(fire()),/需要灯芯|初学/,change)
    assert.equal(proof(actor.id).fire.freshness,'stale',change)
    assert.equal(proof(actor.id).tide.freshness,'current',change)
    assert.equal(proof(held.id).fire.previousBelief,undefined,change)
    assert.equal(belief().beliefProof?.previousBelief,undefined,change)
    if(change.includes("state='archived' WHERE id=20"))assert.throws(()=>earlier(),/order/)
    else assert.deepEqual(earlier().items,[],change)
    assert.equal(proof(held.id).fire.freshness,'current',change)
    assert.equal(bookInventory(books,path,{section:'plot'}).items[0].freshness,'stale',change)
    update(reset)
  }
})

test('book details return metadata only, with empty links before any extraction',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-empty-'))
  createBook(path).db.close()
  const view=chapterInventory(api,path,{details:true})
  assert.equal(view.earlier,undefined)
  assert.equal(view.acceptedWords,9)
  assert.equal(view.written,2)
  assert.equal(view.counts.candidates,1)
  assert.deepEqual(view.chapters.map(c=>[c.source,c.pendingVersions,c.records]),[['chapter',1,0],['scenes',0,0],['scenes',0,0]])
  assert.equal(extractedInventory(api,path).total,0)
  assert.equal(bookInventory(api,path,{query:'missing'}).total,0)
  assert.doesNotMatch(JSON.stringify(view),/候选文本|海风停了|潮水上涨/)
})

test('chapter links agree with Books, deduplicate evidence, filter and page only current revisions',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-index-'))
  const batch=createStoryFixture(path)
  const record=structuredClone(batch.records.find(({record})=>record.type==='analysis').record)
  const scene={document_id:2,version_id:2,paragraph:1,quote:'另一份正文',sha256:digest('这段不是另一份正文。')}
  record.id='analysis:echo'
  record.title='同一章的回声'
  record.evidence.push(scene,batch.records[0].record.evidence[0])
  const imported=importStoryData(path,{...batch,operation:'echo',run:{...batch.run,id:'echo'},
    coverage:[...batch.coverage,{...scene,status:'complete',note:'测试场景'}],records:[{expected_revision:null,record}]})
  const snapshot=readStoryOverview(path)
  const view=chapterInventory(api,path,{details:true})
  assert.deepEqual(view.chapters.map(c=>c.records),snapshot.coverage.chapters.map(c=>c.record_count))
  for(const c of view.chapters)assert.equal(extractedInventory(api,path,{chapter:c.id}).total,c.records)
  const first=extractedInventory(api,path),second=extractedInventory(api,path,{offset:first.limit})
  assert.equal(first.total,batch.records.length+1)
  assert.equal(first.items.length,8)
  assert.ok(second.items.length&&!second.items.some(b=>first.items.some(a=>a.id===b.id)))
  const filter={chapter:1,type:'analysis',approval:'candidate',query:'回声'}
  const hit=extractedInventory(api,path,filter)
  assert.equal(hit.total,1)
  assert.deepEqual(hit.items[0].chapters.sort(),[1,5])
  assert.equal(hit.items[0].versionChanged,false)
  const related=hit.items[0].attributes.find(f=>f.id==='about')
  assert.equal(related.linked,true)
  assert.deepEqual(related.values,[batch.records.find(r=>r.record.id==='revelation:alive').record.title])
  assert.equal(hit.items[0].attributes.find(f=>f.id==='dimension').choice,true)
  assert.doesNotMatch(JSON.stringify(hit),/quote|payload|author_note|sha256|另一份正文/)
  assert.equal(extractedInventory(api,path,{...filter,query:"%' OR 1=1"}).total,0)
  assert.equal(extractedInventory(api,path,{...filter,approval:'confirmed'}).total,0)
  decideStoryRecord(path,{book_id:batch.book_id,author:'test',id:record.id,expected_revision:imported.revisions[record.id],approval:'confirmed',reason:'核对通过',operation:'confirm-echo'})
  assert.equal(extractedInventory(api,path,filter).total,0)
  assert.equal(extractedInventory(api,path,{...filter,approval:'confirmed'}).total,1)
  accessState(path,true,db=>db.exec('UPDATE documents SET active_version_id=NULL WHERE id=2'))
  assert.equal(extractedInventory(api,path,{query:'回声'}).items[0].versionChanged,true)
  for(const bad of [{type:'constructor'},{offset:-1},{chapter:'1'},{approval:'ok'},{query:5},{query:'x'.repeat(101)}])
    assert.throws(()=>extractedInventory(api,path,bad))
})

test('linked titles follow the approved dependency without leaking a pending, rejected or withdrawn rename',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-links-')),batch=createStoryFixture(path)
  const target='revelation:alive',source='analysis:rhythm'
  const latest=id=>storyRecordHistory(path,id).at(-1)
  const decide=(id,approval,operation)=>decideStoryRecord(path,{book_id:batch.book_id,id,expected_revision:latest(id).revision,
    approval,operation,author:'test',reason:'核对关联标题'})
  const rename=(title,operation)=>importStoryData(path,{...batch,operation,run:{...batch.run,id:operation},
    records:[{expected_revision:latest(target).revision,record:{...latest(target).record,title}}]})
  const read=type=>extractedInventory(api,path,{type}).items[0]
  const link=()=>read('analysis').attributes.find(f=>f.id==='about')
  const byLink=query=>extractedInventory(api,path,{type:'analysis',query,searchFields:true,sourceDetails:true})
  const title=latest(target).record.title
  decide(target,'confirmed','confirm-target')
  decide(source,'confirmed','confirm-source')
  rename('未采纳的标题','suggest-rename')
  for(const approval of ['candidate','rejected']){
    if(approval==='rejected')decide(target,approval,'reject-rename')
    assert.deepEqual(link().values,[title])
    assert.deepEqual(link().linkStates,['confirmed'])
    assert.deepEqual(byLink(title).items[0].matchedFields,['about'])
    assert.equal(byLink('未采纳的标题').total,0)
    assert.equal(read('revelation').approval,approval)
    assert.equal(read('revelation').retainsConfirmation,true)
    assert.equal(extractedInventory(api,path,{type:'revelation',approval:'confirmed'}).total,0)
    const [book]=overview({...api,list:()=>[{path,name:'合成书'}]}).books
    assert.equal(book.records,batch.records.length)
    assert.deepEqual(book.extracted.filter(r=>r.type==='revelation').map(r=>[r.approval,r.count]),[[approval,1]])
    assert.doesNotMatch(JSON.stringify(read('analysis')),/未采纳的标题|dependencies|digest|quote|sha256|author_note/)
  }
  decide(target,'withdrawn','withdraw-target')
  assert.deepEqual(link().values,[target])
  assert.deepEqual(link().linkStates,['withdrawn'])
  assert.equal(byLink(title).total,0)
  assert.equal(byLink(target).total,0)
  assert.equal(read('revelation').retainsConfirmation,false)
  rename('重新确认的不同标题','replace-target')
  decide(target,'confirmed','reconfirm-target')
  assert.deepEqual(link().values,[target])
  assert.deepEqual(link().linkStates,['changed'])
  assert.equal(byLink('重新确认的不同标题').total,0)
  assert.equal(byLink(title).total,0)
  assert.equal(byLink(target).total,0)
})

test('a candidate title is labelled and limited to candidates, even in mixed reference lists',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-mixed-')),batch=createStoryFixture(path)
  const target='revelation:alive',source='analysis:rhythm'
  const latest=id=>storyRecordHistory(path,id).at(-1)
  const decide=(id,approval)=>decideStoryRecord(path,{book_id:batch.book_id,id,expected_revision:latest(id).revision,
    approval,operation:approval+'-'+id,author:'test',reason:'核对引用'})
  const field=(type,id)=>extractedInventory(api,path,{type}).items[0].attributes.find(f=>f.id===id)
  const title=latest(target).record.title
  assert.deepEqual(field('analysis','about').values,[title])
  assert.deepEqual(field('analysis','about').linkStates,['candidate'])
  decide(source,'confirmed')
  assert.deepEqual(field('analysis','about').values,[target])
  assert.deepEqual(field('analysis','about').linkStates,['candidate'])
  decide('knowledge:death','confirmed')
  decide(target,'rejected')
  const mixed=field('thread','setup_records')
  assert.deepEqual(mixed.values,[latest('knowledge:death').record.title,target])
  assert.deepEqual(mixed.linkStates,['confirmed','rejected'])
})

test('chapter chart follows current manuscript order and counts scene-backed, mixed-language and empty chapters',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-chapter-inventory-'))
  const {db,document}=createBook(path)
  document(10,'scene','后来','又见 two words.','draft',3)
  document(11,'chapter','旧章','已归档','archived')
  document(12,'chapter','待定','不计入','candidate')
  db.exec('UPDATE documents SET sequence=0 WHERE id=5')
  db.close()
  assert.deepEqual(chapterInventory({snapshot:readBook},path),{
    version:'lg.storydata.chapters.v1',words:22,chapters:[
      {id:5,title:'第三章 未寄出的信',words:0},{id:1,title:'第一章 旧码头',words:9},{id:3,title:'第二章 潮汐来信',words:13}
    ]
  })
})

test('cross-book totals count only readable books; custom summary modules and second-page details are counted once',()=>{
  const root=mkdtempSync(join(tmpdir(),'lg-inventory-')),paths=['a','b'].map(n=>join(root,n))
  paths.forEach(path=>createBook(path).db.close())
  const books={list:(options={})=>[...paths.map((path,i)=>({path,name:String(i),archived:i===1})),{name:'缺失目录',error:'不可读'}].filter(book=>options.includeArchived||!book.archived),
    changeState:(path,f)=>accessState(path,true,f),readState:(path,f)=>accessState(path,false,f)}
  const outline=createOutline(books)
  const item={section:'world',module:'custom@1.note',expected_revision:0,basis:'text',text:'海风停了。',links:[],
    evidence:[{document_id:1,version_id:1,sha256:digest('林澈关上灯。海风停了。'),quote:'海风停了。',paragraph:1}]}
  for(const path of paths){
    outline.enablePack(path,{id:'custom',version:1,modules:{note:['world']}})
    const size=path===paths[0]?31:1
    for(let start=0;start<size;start+=20){
      const changes=Array.from({length:Math.min(20,size-start)},(_,i)=>({...item,id:'wind-'+(start+i),title:'海风 '+(start+i)}))
      const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'关灯',changes},'analysis')
      outline.review(path,token,{decision:'approved',reason:'有据'},'review');outline.commit(path,token)
    }
  }
  const all=overview(books)
  const english=overview(books,{locale:'en'}).protocol
  assert.doesNotMatch(JSON.stringify(english),/\p{Script=Han}/u)
  assert.match(all.protocol.groups[0].label,/\p{Script=Han}/u)
  const ids=protocol=>protocol.groups.map(group=>[group.module,group.facets.map(f=>f.id)])
  assert.deepEqual(ids(english),ids(all.protocol))
  assert.equal(english.rules.length,all.protocol.rules.length)
  assert.equal(all.totals.main,31)
  assert.ok(all.books.every(book=>!book.archived))
  assert.equal(all.books[1].error,'不可读')
  const first=bookInventory(books,paths[0],{}),next=bookInventory(books,paths[0],{offset:30,module:item.module})
  assert.equal(first.total,31);assert.equal(first.items.length,30);assert.equal(next.items.length,1)
  assert.equal(first.subjects[0].count,31)
  assert.equal(bookInventory(books,paths[0],{limit:8,section:'world',query:'海风停了'}).items.length,8)
  assert.equal(bookInventory(books,paths[0],{section:'people',query:'海风'}).total,0)
  assert.equal(bookInventory(books,paths[0],{query:'风 17'}).total,1)
  const page=bookInventory(books,paths[0],{limit:8,pageOnly:true,query:'海风'})
  assert.equal(page.items.length,8)
  assert.deepEqual(Object.keys(page).sort(),['items','limit','offset','total','version'])
  assert.throws(()=>bookInventory(books,paths[0],{limit:31}))
  assert.ok(!first.items.some(i=>i.id===next.items[0].id))
  assert.equal(next.packs[1].id,'custom')
  assert.equal(bookInventory(books,paths[1],{}).total,1)
})

test('book chapter links skip excluded documents while preserving the extraction for review',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-hidden-'))
  createStoryFixture(path)
  const lookup=()=>extractedInventory(api,path,{type:'entity'}).items.find(r=>r.id==='person:lin')
  const chapters=()=>chapterInventory(api,path,{details:true}).chapters
  for(const [table,state] of [['documents','candidate'],['documents','archived'],['document_versions','rejected']]){
    const apply=value=>accessState(path,true,db=>db.prepare('UPDATE '+table+' SET state=? WHERE id=1').run(value))
    apply(state)
    assert.deepEqual(chapters().map(c=>c.id),readStoryOverview(path).coverage.chapters.map(c=>c.id))
    assert.equal(extractedInventory(api,path,{chapter:1}).total,0)
    assert.deepEqual(lookup().chapters,[])
    assert.equal(lookup().sourceUnavailable,true)
    assert.equal(lookup().versionChanged,false)
    apply('accepted')
    assert.deepEqual(lookup().chapters,[1])
    assert.ok(!lookup().sourceUnavailable)
  }
})

test('study counts use confirmed anchors, independently of Main and the most recent candidate',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-study-counts-'))
  const batch=createStoryFixture(path)
  let reads=0
  const host={...api,perspectiveMenu(p){reads++;return perspectiveMenu(p)}}
  const chapters=()=>chapterInventory(host,path,{details:true})
  const latest=id=>storyRecordHistory(path,id).at(-1)
  const confirm=id=>decideStoryRecord(path,{id,book_id:batch.book_id,expected_revision:latest(id).revision,operation:'yes:'+id,
    approval:'confirmed',author:'测试作者',reason:'验证限定推演的选项'})
  const check=(characters,events)=>assert.deepEqual(studyInventory(host,path),{version:'lg.storydata.study.v1',characters,events})
  assert.equal(chapters().study,'empty')
  assert.equal(chapterInventory(host,path).study,undefined)
  confirm('person:lin')
  confirm('event:injury')
  assert.equal(chapters().study,'unchecked')
  assert.equal(reads,0,'opening the chart does not load the perspective graph')
  check(1,1)
  for(const id of ['person:lin','event:injury']){
    const edit=latest(id)
    importStoryData(path,{...batch,operation:'next:'+id,run:{...batch.run,id:'next:'+id},
      records:[{expected_revision:edit.revision,record:{...edit.record,title:'尚未确认'}}]})
  }
  assert.equal(extractedInventory(api,path,{approval:'confirmed'}).total,0)
  assert.equal(chapters().study,'unchecked','prior confirmations count even under a candidate')
  check(1,1)
  accessState(path,true,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  check(0,0)
  assert.equal(reads,3)
})

function comparisonBook(){
  const path=mkdtempSync(join(tmpdir(),'lg-author-references-'))
  const batch=createStoryFixture(path),{books,outline,commit}=mainReview(path)
  function summary(id,section){
    const {record}=batch.records.find(row=>row.record.id===id)
    return {id,section,module:'core@1.summary',title:record.title,text:record.summary,expected_revision:0,
      evidence:record.evidence,basis:'text',links:[]}
  }
  const person=summary('person:lin','people'),event=summary('event:injury','plot'),later=summary('event:healing','plot')
  const duplicate={...person,id:'unrelated:lin'}
  const read=options=>summaryReferences(books,path,{id:event.id,section:'plot',revision:1,...options})
  return {path,batch,outline,books,commit,person,event,later,duplicate,read}
}

test('a shared name notice cannot combine different people, editions or unsupported values',()=>{
  const item={id:'zhou',module:'core@2.state',revision:3,freshness:'current'}
  const entry={key:'b',facet:'knowledge',target_ambiguous:true,structured:{target:'姜岚'}}
  const flat={...item,...entry,target_ambiguous:undefined,targetAmbiguous:true}
  const result={id:item.id,revision:3,key:'b',target:'姜岚'}
  assert.deepEqual(sameNameGroup([{item,entry},{item,entry:{...entry,key:'c'}}]),result)
  assert.deepEqual(sameNameGroup([flat,{...flat,key:'c'}]),result)
  assert.equal(sameNameGroup([]),null)
  for(const patch of [{id:'other'},{revision:4},{target_id:'north'},{targetAmbiguous:false},{suspended:'改稿'},
    {freshness:'stale'},{structured:{target:'姜云'}},{facet:'location'}])
    assert.equal(sameNameGroup([flat,{...flat,...patch}]),null)
  const old={...item,entryProof:{b:{freshness:'stale'}}}
  assert.equal(sameNameGroup([{item:old,entry}]),null)
})

test('Main finds the same display label across pages without changing the registered name',()=>{
  const {path,batch,books,outline,commit,person,duplicate,event}=comparisonBook()
  const first='林澈（守灯人）',second='林澈（同名 2）'
  const page=options=>bookInventory(books,path,{limit:1,pageOnly:true,sourceDetails:true,...options})
  commit([person])
  assert.equal(page().items[0].displayTitle,undefined)
  commit([duplicate])
  assert.equal(page().items[0].displayTitle,first)
  assert.equal(page({offset:1}).items[0].displayTitle,second)
  assert.equal(page({id:duplicate.id}).items[0].displayTitle,second)
  assert.equal(page({query:'守灯人',freshness:'current'}).items[0].displayTitle,first)
  assert.equal(page({chapter:1,query:first}).items[0].id,person.id)
  assert.equal(page({query:second}).items[0].id,duplicate.id)
  assert.equal(page({sourceDetails:false,query:first}).total,0)
  assert.equal(page({sourceDetails:false}).items[0].displayTitle,undefined)
  assert.equal(page().items[0].title,'林澈')
  assert.equal(outline.main(path,{id:person.id}).items[0].title,'林澈')
  // An unrelated name that owns the same alias must block that shortcut.
  const original=batch.records.find(row=>row.record.id===person.id).record
  const record={...original,id:'third',title:'何东',evidence:event.evidence,payload:{...original.payload,name:'何东'}}
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},records:[{expected_revision:null,record}]})
  assert.equal(page({query:first}).total,0)
  assert.equal(page({id:person.id}).items[0].displayTitle,'林澈（同名 1）')
})

test('the same display label never borrows a stale name or exposes a hidden alias',()=>{
  const {path,batch,books,commit,person,event}=comparisonBook()
  const page=query=>bookInventory(books,path,{pageOnly:true,sourceDetails:true,query})
  commit([person])
  const original=batch.records.find(x=>x.record.id===person.id).record
  const record={...original,id:'person:other',evidence:event.evidence,payload:{...original.payload,aliases:['隐名']}}
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},records:[{expected_revision:null,record}]})
  assert.equal(page().items[0].displayTitle,'林澈（守灯人）')
  assert.doesNotMatch(JSON.stringify(page()),/隐名|person:other/)
  assert.equal(page('隐名').total,0)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=3").run())
  assert.equal(page().items[0].displayTitle,undefined)
  assert.equal(page('林澈（守灯人）').total,0)
})

test('the same display names identify extracted people before Main, in searches and when opening Main',()=>{
  const {path,batch,books,commit,person,event}=comparisonBook()
  const original=batch.records.find(x=>x.record.id===person.id).record
  const record={...original,id:'person:other',evidence:event.evidence,payload:{...original.payload,aliases:[]}}
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},records:[{expected_revision:null,record}]})
  const list=options=>extractedInventory(books,path,{sourceDetails:true,type:'entity',...options})
  const first='林澈（守灯人）',second='林澈（同名 2）'
  const found=list({query:'林澈'})
  assert.equal(found.total,2)
  assert.deepEqual(found.items.map(r=>[r.title,r.displayTitle]),[['林澈',first],['林澈',second]])
  assert.equal(list({query:'林澈(守灯人)'}).items[0].id,person.id)
  assert.equal(list({query:second}).items[0].id,record.id)
  assert.equal(list({query:second,chapter:1}).total,0)
  assert.equal(list({query:first,sourceDetails:false}).total,0)
  assert.equal(list({sourceDetails:false}).items[0].displayTitle,undefined)
  commit([person])
  assert.equal(list({query:first,mainMatch:'people.same'}).total,1)
  assert.equal(list({query:first,mainMatch:'people.separate'}).total,0)
  assert.equal(list({query:second,mainMatch:'people.separate'}).total,1)
  assert.equal(bookInventory(books,path,{sourceDetails:true,query:'林澈(守灯人)'}).items[0].displayTitle,first)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=3").run())
  assert.equal(list({query:second}).total,0)
  assert.equal(list({query:first}).total,0)
  assert.ok(list({query:'林澈'}).items.every(r=>r.displayTitle===undefined))
})

test('a person’s exact name and displayed alias precede summary mentions across extracted pages',()=>{
  const {path,batch,books,commit,person,duplicate}=comparisonBook()
  const original=batch.records.find(x=>x.record.id===person.id).record
  const records=Array.from({length:9},(_,i)=>{
    const title='旁观者'+i
    return {expected_revision:null,record:{...original,id:'a'+i,title,summary:'林澈是守灯人。',
      payload:{...original.payload,name:title,aliases:[]}}}
  })
  importStoryData(path,{...batch,operation:'mentions',run:{...batch.run,id:'mentions'},records})
  commit([person,duplicate])
  for(const query of ['林澈','守灯人']){
    const list=offset=>extractedInventory(books,path,{sourceDetails:true,mainDetails:true,type:'entity',query,offset})
    const a=list(0),b=list(8)
    assert.equal(a.total,10)
    assert.equal(a.items[0].id,person.id)
    assert.equal(a.items[0].summaryMatch,undefined)
    const others=[...a.items.slice(1),...b.items]
    assert.ok(others.every(x=>x.summaryMatch))
    assert.deepEqual(others.map(r=>r.id),records.map(({record})=>record.id))
    assert.deepEqual(a.mainIndex,b.mainIndex)
  }
  const old=extractedInventory(books,path,{query:'林澈',type:'entity'})
  assert.equal(old.items[0].id,'a0')
  assert.equal(old.items[0].summaryMatch,undefined)
})

test('Main search terms stay within a single registration, including the source and field filters',()=>{
  const {path,books,commit,person,duplicate}=comparisonBook()
  const actor={...person,title:'林澈',module:'core@2.ability',operations:[
    {op:'create',key:'know',facet:'skill',sources:[1],structured:{name:'识潮',performance:'从堤岸水线判断潮位'}},
    {op:'create',key:'light',facet:'skill',sources:[1],structured:{name:'点灯',performance:'照亮 渡口'}},
  ]}
  commit([actor,duplicate])
  const list=(query,patch)=>bookInventory(books,path,{query,pageOnly:true,sourceDetails:true,allTerms:true,limit:1,...patch})
  assert.equal(list('林澈 识潮',{allTerms:false}).total,0)
  assert.equal(list('林澈 识潮',{chapter:1,freshness:'current'}).items[0].key,'know')
  assert.equal(list(' 林澈　识潮   堤岸 ').total,1)
  assert.equal(list('守灯人 点灯').items[0].key,'light')
  assert.equal(list('点灯 堤岸').total,0)
  assert.equal(list('识潮 点灯').total,0)
  assert.equal(list('识潮 林澈',{freshness:'stale'}).total,0)
  assert.equal(list('林澈 识潮',{section:'world'}).total,0)
  assert.equal(list('林澈 识潮',{id:duplicate.id}).total,0)
  assert.equal(list('"照亮 渡口"').total,1)
  assert.equal(list('"渡口 照亮"').total,0)
  assert.equal(list('渡口 照亮').total,1)
  assert.equal(list(' 林澈 '.repeat(24)).total,3)
  assert.equal(list('林澈 灯',{offset:1}).items.length,1)
  assert.throws(()=>list('林澈',{allTerms:'true'}))
})

test('optional field search matches displayed values without using raw ids, quotes or fields from other rows',()=>{
  const {path,batch,books,person}=comparisonBook()
  const original=batch.records.find(x=>x.record.id===person.id).record
  const records=Array.from({length:13},(_,i)=>{
    const title=i===10?'拾光客':'访客'+i
    const summary=i===11?'江上有位拾光客。':'在城里开店。'
    return {expected_revision:null,record:{...original,id:'shopkeeper'+i,title,summary,
      payload:{...original.payload,name:title,aliases:i<10?['拾光客']:[],description:i===12?'唱船歌。':'常坐末班船。'}}}
  })
  importStoryData(path,{...batch,operation:'shops',run:{...batch.run,id:'all-shops'},records})
  const list=(query,patch)=>extractedInventory(books,path,{query,allTerms:true,searchFields:true,
    mainDetails:true,sourceDetails:true,linkDetails:true,type:'entity',...patch})
  assert.equal(list('拾光客',{searchFields:false}).total,2)
  const first=list('拾光客')
  assert.equal(first.total,12)
  assert.equal(first.items[0].title,'拾光客')
  assert.equal(first.items[1].summaryMatch,true)
  assert.equal(first.items[1].matchedFields,undefined)
  assert.deepEqual(first.items[2].matchedFields,['aliases'])
  assert.equal(first.items[2].summaryMatch,undefined)
  const last=list('拾光客',{offset:8})
  assert.deepEqual(first.mainIndex,last.mainIndex)
  assert.equal(new Set([...first.items,...last.items].map(x=>x.id)).size,12)
  assert.equal(list('拾光客 末班船',{mainMatch:'people.separate'}).total,12)
  assert.deepEqual(list('访客9 人物 拾光客 末班船').items[0].matchedFields,['entity_kind','aliases','description'])
  // Ten aliases and a title all share this summary.
  const city=[...list('拾光客 城里').items,...list('拾光客 城里',{offset:8}).items]
  assert.equal(city.filter(r=>r.matchedFields?.includes('aliases')).length,10)
  assert.deepEqual(city.filter(r=>!r.matchedFields).map(r=>r.title),['拾光客'])
  assert.equal(list('拾光客 唱船歌').total,0)
  assert.equal(list('拾光客',{chapter:3}).total,0)
  assert.equal(list('拾光客',{section:'world'}).total,0)
  assert.equal(list('shopkeeper9').total,0)
  assert.equal(list('character 拾光客').total,0)
  assert.equal(list('拾光客 '+original.evidence[0].quote.slice(0,5)).total,0)
  assert.throws(()=>list('访客',{searchFields:1}))
  assert.throws(()=>list('访客',{sourceDetails:false}))
})

test('extracted search terms keep summary mentions, match counts and links on the same page boundaries',()=>{
  const {path,batch,books,commit,person,event,duplicate}=comparisonBook()
  commit([person,event,duplicate])
  const original=batch.records.find(x=>x.record.id===person.id).record
  const records=Array.from({length:10},(_,i)=>{
    const title=i===9?'林澈 关灯':'访客'+i
    return {expected_revision:null,record:{...original,id:'visitor'+i,title,summary:'关灯的人是林澈。',
      payload:{...original.payload,name:title,aliases:[]}}}
  })
  importStoryData(path,{...batch,operation:'people',run:{...batch.run,id:'all-names'},records})
  const list=(query,patch)=>extractedInventory(books,path,{query,allTerms:true,mainDetails:true,sourceDetails:true,linkDetails:true,...patch})
  const first=list('关灯 林澈'),last=list('关灯 林澈',{offset:8})
  assert.equal(first.total,10)
  assert.deepEqual(first.mainIndex,last.mainIndex)
  assert.equal(first.items[0].id,'visitor9')
  assert.equal(first.items[0].summaryMatch,undefined)
  assert.ok(first.items.slice(1).every(r=>r.summaryMatch))
  assert.equal(new Set([...first.items,...last.items].map(x=>x.id)).size,10)
  assert.equal(list('关灯 林澈',{chapter:3}).total,0)
  assert.equal(list('关灯 林澈',{mainMatch:'people.separate'}).total,10)
  assert.equal(list('关灯 林澈',{mainMatch:'people.same'}).total,0)
  assert.equal(list('守灯人 林澈',{type:'entity',mainMatch:'people.same'}).items[0].id,person.id)
  assert.equal(list('关灯 林澈',{allTerms:false}).total,0)
  assert.equal(list('"林澈 关灯"').total,1)
  assert.equal(list('"关灯 林澈"').total,0)
  assert.equal(list('关灯 %').total,0)
  assert.throws(()=>list('林澈',{allTerms:1}))
})

test('the author can inspect name collisions by current belief, not by free text or private aliases',()=>{
  const {path,batch,books,outline,commit,person,event}=comparisonBook()
  const holder={...person,id:'person:keeper',title:'沈枝',module:'core@2.state',operations:[
    {op:'create',key:'job',facet:'knowledge',sources:[1],
      structured:{target:'林澈',topic:'职业',conclusion:'林澈是守灯人。',method:'亲见',stance:'相信'}}]}
  commit([holder])
  const options={id:holder.id,revision:1,key:'job'},read=patch=>nameSources(books,path,{...options,...patch})
  assert.throws(()=>read(),/同名资料已变化/)
  const original=batch.records.find(x=>x.record.id==='person:lin').record
  const record={...original,id:'person:other',evidence:event.evidence,payload:{...original.payload,aliases:['隐名']}}
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},records:[{expected_revision:null,record}]})
  const bound={...holder,id:'person:bound',title:'岳彤',operations:[{...holder.operations[0],target_id:person.id}]}
  commit([person,bound])
  assert.throws(()=>read({id:bound.id}),/认知事项已变化/)
  const before=outline.registeredCharacter(path,{id:holder.id,sourceDetails:true})
  assert.equal(before.items[0].entries[0].target_ambiguous,true)
  const result=read()
  assert.deepEqual(result,{version:'lg.storydata.name-sources.v1',items:[[{chapter:1,paragraph:1}],[{chapter:2,paragraph:1}]]})
  assert.doesNotMatch(JSON.stringify(result),/person:|林澈|隐名|守灯人|document_id|version_id|quote|sha256/)
  assert.deepEqual(outline.registeredCharacter(path,{id:holder.id,sourceDetails:true}),before)
  for(const patch of [{key:'other'},{revision:2},{id:person.id},{revision:0},{key:null},{name:'林澈'}])assert.throws(()=>read(patch))
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=3").run())
  assert.deepEqual(read().items,[],'a stale namesake never leaves a single apparent match')
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=1").run())
  assert.throws(()=>read(),/认知事项已变化/)
})

test('name comparisons keep separate quotes on one line and require every edition on every page',()=>{
  const {path,batch,books,commit,person,event}=comparisonBook()
  const holder={...person,id:'person:keeper',title:'沈枝',module:'core@2.state',operations:[
    {op:'create',key:'job',facet:'knowledge',sources:[1],
      structured:{target:'林澈',topic:'职业',conclusion:'林澈是守灯人。',method:'亲见',stance:'相信'}}]}
  commit([holder])
  const options={id:holder.id,revision:1,key:'job'},page=patch=>nameQuotes(books,path,{...options,...patch})
  assert.throws(()=>page())
  const original=batch.records.find(x=>x.record.id==='person:lin').record
  const [line]=event.evidence
  const record={...original,id:'person:other',payload:{...original.payload,aliases:['隐名']},
    evidence:[{...line,quote:'摔伤右臂。'},line,{...line,paragraph:2,quote:'她把铜钥匙'},{...line,paragraph:2,quote:'交给船夫阿远'}]}
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},records:[{expected_revision:null,record}]})
  const first=page(),{edition}=first
  assert.deepEqual(first.groups,nameSources(books,path,options).items)
  assert.equal(first.total,5)
  assert.equal(first.mentions,2)
  assert.equal(first.limit,4)
  assert.equal(first.offset,0)
  assert.deepEqual(first.items.map(r=>[r.group,r.mentioned,r.quote]),[
    [1,true,'林澈是守灯人。'],[2,true,'林澈摔伤右臂。'],[2,false,'摔伤右臂。'],[2,false,'她把铜钥匙']])
  const end=page({offset:4,edition})
  assert.deepEqual(end.items,[{chapter:2,paragraph:2,group:2,mentioned:false,quote:'交给船夫阿远'}])
  assert.doesNotMatch(JSON.stringify([first,end]),/person:|隐名|document_id|version_id|payload|sha256|father/)
  for(const bad of [{edition:'x'},{offset:1},{offset:4},{offset:-4},{offset:8,edition},
    {key:'missing'},{revision:2},{name:'林澈'},{target_id:person.id},{chapter:1},{limit:24}])
    assert.throws(()=>page(bad),JSON.stringify(bad))
  assert.deepEqual(page({offset:0,edition}),first)
  const current=storyRecordHistory(path,record.id).at(-1)
  importStoryData(path,{...batch,operation:'new-name-edition',run:{...batch.run,id:'new-name-edition'},
    records:[{expected_revision:current.revision,record:{...current.record,summary:'同一组位置，另一版提取。'}}]})
  const revised=page()
  assert.deepEqual(revised.groups,first.groups)
  assert.notEqual(revised.edition,edition)
  assert.throws(()=>page({edition,offset:4}),/已变更/)
  // The other profile changed. Its absence must not turn a homonym into an identification.
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿' WHERE id=3").run())
  assert.throws(()=>page({offset:4,edition:revised.edition}))
  assert.throws(()=>page())
  assert.deepEqual(nameSources(books,path,options).items,[])
})

test('sharing an alias alone cannot expose the evidence of another name',()=>{
  const {path,batch,books,commit,person,event}=comparisonBook()
  const holder={...person,id:'person:keeper',title:'沈枝',module:'core@2.state',operations:[
    {op:'create',key:'job',facet:'knowledge',sources:[1],
      structured:{target:'林澈',topic:'职业',conclusion:'林澈是守灯人。',method:'亲见',stance:'相信'}}]}
  commit([holder])
  const original=batch.records.find(x=>x.record.id==='person:lin').record
  const record={...original,id:'person:other',evidence:event.evidence,payload:{...original.payload,name:'另一人',aliases:['林澈']}}
  importStoryData(path,{...batch,operation:'aliases',run:{...batch.run,id:'aliases'},records:[{expected_revision:null,record}]})
  assert.deepEqual(nameSources(books,path,{id:holder.id,revision:1,key:'job'}).items,[])
  assert.throws(()=>nameQuotes(books,path,{id:holder.id,revision:1,key:'job'}))
})

test('opening an author comparison follows specific current IDs without promoting inferred links',()=>{
  const {path,batch,outline,books,person,event,later,duplicate,commit,read}=comparisonBook()
  commit([event,person,duplicate,later])
  const before=outline.main(path)
  const history=()=>outline.history(path,{id:event.id,module:event.module})
  const trail=history()
  const result=read()
  assert.deepEqual(result.items,[
    {id:person.id,section:'people',title:'林澈',via:'actor'},
    {id:later.id,section:'plot',title:later.title,via:'reference'}
  ])
  assert.doesNotMatch(JSON.stringify(result),/author_note|quote|sha256|payload|revision_id|digest|三日后/)
  assert.deepEqual(outline.main(path),before)
  assert.deepEqual(history(),trail)
  const page=bookInventory(books,path,{pageOnly:true,id:person.id})
  assert.equal(page.total,1)
  assert.deepEqual(page.items.map(r=>r.id),[person.id])
  assert.equal(bookInventory(books,path,{id:duplicate.id,section:'plot'}).total,0)
  for(const id of [null,{},'',123,'../abc','a / b'])assert.throws(()=>bookInventory(books,path,{id}),/无效/)
  for(const options of [{id:'../abc'},{id:null},{revision:0},{revision:'1'},{section:'people'},{other:true}])
    assert.throws(()=>read(options),/无效/)
  assert.throws(()=>read({revision:2}),/变化/)
  assert.throws(()=>read({section:'world'}),/变化/)
  commit([{...event,links:[person.id],expected_revision:1,text:'伤到了右臂。'}])
  assert.throws(()=>read(),/变化/)
  assert.deepEqual(read({revision:2}).items,result.items.slice(1))
  assert.equal(storyRecordHistory(path,event.id).length,1)
  assert.equal(batch.book_id,'test-book')
})

test('current dossier links flag later paragraphs without disclosing the contents or counting quotes as items',()=>{
  const {batch,books,path,person,event,later,commit,read}=comparisonBook()
  const next=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const evidence=[...event.evidence,next,...later.evidence]
  const belief=(key,no)=>({op:'create',key,facet:'knowledge',sources:[no],
    structured:{target:'船夫',topic:key,conclusion:'仅向查看者展示。',method:'亲见',stance:'相信'}})
  const ability={...person,module:'core@2.ability',evidence,operations:[
    {op:'create',key:'key',facet:'skill',sources:[1,2,3],field_sources:{name:[1],performance:[2,3]},
      structured:{name:'辨潮',performance:'源于后文。'}}]}
  const knowledge={...person,module:'core@2.state',evidence,operations:[
    belief('same',1),belief('next',2),belief('later',3)]}
  commit([event,knowledge,ability])
  const end={chapter:2,paragraph:1},first={chapter:2,paragraph:2}
  const result=read()
  assert.equal(result.items.length,1)
  assert.deepEqual(result.items[0].laterCitations,{end,knowledge:{count:2,both:0,first},skill:{count:1,both:1,first}})
  assert.doesNotMatch(JSON.stringify(result),/查看者|船夫|辨潮|后文|quote|target|sha256/)
  commit([{...event,text:'伤及右臂后交出了钥匙。',evidence:[next,...event.evidence],expected_revision:1}])
  assert.deepEqual(read({revision:2}).items[0].laterCitations,{end:first,
    knowledge:{count:1,both:0,first:{chapter:3,paragraph:1}},skill:{count:1,both:1,first:{chapter:3,paragraph:1}}})
  commit([{...event,text:'三天后伤愈。',evidence,expected_revision:2}])
  assert.equal(read({revision:3}).items[0].laterCitations,undefined)
  commit([{...event,expected_revision:3}])
  commit([person])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  // The archived chapter removes one judgment and a two-passage
  // performance. Its other source alone cannot support that performance.
  const [partial]=read({revision:4}).items
  const {laterCitations,passage,sourceReview,...link}=partial
  assert.deepEqual(link,{id:person.id,section:'people',title:person.title,via:'actor'})
  assert.deepEqual(sourceReview,{knowledge:1,skill:1})
  assert.deepEqual(laterCitations,{end,knowledge:{count:1,both:0,first}})
  const surviving=passageRecords(books,path,{id:event.id,section:'plot',revision:4,person:person.id,edition:passage.edition})
  assert.deepEqual(surviving.beliefs.map(b=>b.topic),['same'])
  assert.deepEqual(surviving.skills,[])
  assert.doesNotMatch(JSON.stringify(partial),/查看者|船夫|辨潮|后文|quote|target|sha256/)
})

test('later citations follow manuscript order and retain scene-local locations only while in use',()=>{
  const {books,path,person,event,commit,read}=comparisonBook()
  const scene='林澈能凭潮声分辨涨落。'
  const update=sql=>books.changeState(path,db=>db.exec(sql))
  update('UPDATE documents SET parent_id=5 WHERE id=4')
  update("UPDATE document_versions SET content='' WHERE id=5")
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=4').run(scene))
  commit([event,{...person,module:'core@2.ability',
    evidence:[{document_id:4,version_id:4,paragraph:1,quote:scene,sha256:digest(scene)}],
    operations:[{op:'create',key:'tide',facet:'skill',sources:[1],structured:{name:'辨潮',performance:'能凭潮声分辨涨落。'}}]}])
  const target=()=>read().items[0]
  assert.deepEqual(target().laterCitations,{end:{chapter:2,paragraph:1},
    skill:{count:1,both:0,first:{chapter:3,scene:1,sceneParagraph:1}}})
  update('UPDATE documents SET sequence=0 WHERE id=5')
  assert.equal(target().laterCitations,undefined)
  update('UPDATE documents SET sequence=5 WHERE id=5')
  assert.equal(target().laterCitations.skill.count,1)
  update("UPDATE document_versions SET content='本章已有正文。' WHERE id=5")
  assert.equal(target(),undefined)
})

test('the comparison requires an overlapping passage, an active source and the original dependency',()=>{
  const {path,batch,books,person,event,later,duplicate,commit,read}=comparisonBook()
  commit([event,duplicate,later])
  assert.deepEqual(read().items.map(r=>r.id),[later.id])
  commit([person])
  assert.equal(read().items.length,2)
  const latest=id=>storyRecordHistory(path,id).at(-1)
  const current=latest(person.id)
  importStoryData(path,{...batch,operation:'new-title',run:{...batch.run,id:'new-title'},
    records:[{expected_revision:current.revision,record:{...current.record,title:'另一人'}}]})
  assert.deepEqual(read().items.map(r=>r.id),[later.id])
  assert.doesNotMatch(JSON.stringify(read()),/另一人|林澈/)
  const other=batch.records.find(r=>r.record.id==='relation:key').record.evidence
  commit([{...event,text:'交付钥匙。',expected_revision:1,evidence:other}])
  assert.deepEqual(read({revision:2}).items,[])
  commit([{...event,expected_revision:2}])
  assert.equal(read({revision:3}).items.length,1)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.deepEqual(read({revision:3}).items,[])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=3").run())
  assert.throws(()=>read({revision:3}),/变化/)
})

test('a withdrawn target and an uncommitted replacement cannot suggest new associations',()=>{
  const {path,batch,outline,person,event,later,commit,read}=comparisonBook()
  commit([event,person])
  const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:batch.book_id,beat:'伤愈',changes:[later]},'reader')
  outline.review(path,token,{decision:'approved',reason:'逐项核对。'},'checker')
  assert.deepEqual(read().items.map(t=>t.id),[person.id])
  const decide=(id,approval)=>decideStoryRecord(path,{book_id:batch.book_id,id,
    expected_revision:storyRecordHistory(path,id).at(-1).revision,approval,operation:approval+'-'+id,
    author:'test',reason:'核对状态'})
  decide(person.id,'confirmed')
  assert.equal(read().items.length,1)
  decide(person.id,'withdrawn')
  assert.deepEqual(read().items,[])
  outline.commit(path,token)
  assert.deepEqual(read().items.map(t=>t.id),[later.id])
  decide(event.id,'rejected')
  assert.deepEqual(read().items,[])
})

test('filter revised extraction sources by page and show only former or matching positions',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-extraction-review-'))
  createStoryFixture(path)
  const page=(options={})=>extractedInventory(api,path,{sourceStatus:'changed',sourceDetails:true,...options})
  assert.equal(page().total,0)
  accessState(path,true,db=>{
    const text=db.prepare('SELECT content FROM document_versions WHERE id=1').get().content
    const revised='船停在渡口。\n'+text.replace('海岛的灯塔每逢涨潮便熄灭。','塔上的灯整夜长明。')
    db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (101,1,11,'draft',?,'改稿','2026-11-11')").run(revised)
    db.prepare('UPDATE documents SET active_version_id=101 WHERE id=1').run()
  })
  const people=page({type:'entity'})
  assert.equal(people.total,1)
  const [item]=people.items
  assert.equal(item.id,'person:lin')
  assert.deepEqual(item.reviewLocations,[{chapter:1,paragraph:1,sameText:false,matchingParagraph:2}])
  assert.doesNotMatch(JSON.stringify(people),/quote|sha256|evidence|payload|船停在渡口|她收到父亲的来信|长明/u)
  const rule=page({type:'world_rule'}).items[0]
  assert.deepEqual(rule.reviewLocations,[{chapter:1,paragraph:3,sameText:false}])
  assert.equal(page({chapter:3}).items.every(r=>r.chapters.includes(3)&&r.versionChanged),true)
  assert.equal(page({query:'涨潮',type:'world_rule'}).total,1)
  assert.equal(page({type:'entity',sourceDetails:false}).items[0].reviewLocations,undefined)
  assert.equal(page({sourceStatus:'unavailable'}).total,0)
  const limited=page()
  assert.ok(limited.items.every(r=>r.versionChanged&&!r.sourceUnavailable))
  assert.equal(page({offset:limited.total}).items.length,0)
  accessState(path,true,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  const blocked=page({type:'entity',sourceStatus:'unavailable'})
  assert.equal(blocked.total,1)
  assert.equal(blocked.items[0].sourceUnavailable,true)
  assert.equal(blocked.items[0].reviewLocations,undefined)
  for(const options of [{sourceDetails:'yes'},{sourceStatus:'current'},{sourceStatus:[]}])
    assert.throws(()=>page(options),/参数/)
})

test('count direct extraction references once and separate changes to links and cited text',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-extraction-dependents-')),batch=createStoryFixture(path)
  const page=(options={})=>extractedInventory(api,path,{linkDetails:true,...options})
  const target='revelation:alive'
  const latest=id=>storyRecordHistory(path,id).at(-1)
  const ref=()=>({id:target,revision:latest(target).revision})
  const first=ref()
  assert.equal(extractedInventory(api,path,{type:'revelation'}).items[0].referenceCount,undefined)
  assert.equal(page({type:'revelation'}).items[0].referenceCount,2)
  const before=page({refersTo:first})
  assert.deepEqual(before.items.map(r=>r.id),['analysis:rhythm','thread:father'])
  assert.deepEqual(before.items.map(r=>r.referenceFields),[['about'],['setup_records']])
  assert.deepEqual(before.references,{total:2,sourceChanges:0,linkChanges:0,both:0})
  assert.equal(page({sourceStatus:'linked'}).total,0)
  const extra=structuredClone(latest('requirement:voice').record)
  extra.scope.targets=[target]
  const op='revise-extract'
  importStoryData(path,{...batch,operation:op,run:{...batch.run,id:op},records:[
    {expected_revision:first.revision,record:{...latest(target).record,title:'后续候选标题'}},
    {expected_revision:latest(extra.id).revision,record:extra}]})
  assert.throws(()=>page({refersTo:first}),/changed/)
  const opts={refersTo:ref()}
  assert.equal(page({type:'revelation'}).items[0].referenceCount,3)
  assert.deepEqual(page(opts).references,{total:3,sourceChanges:0,linkChanges:2,both:0})
  assert.deepEqual(page({...opts,sourceStatus:'linked'}).items.map(r=>r.id),before.items.map(r=>r.id))
  assert.equal(page({...opts,sourceStatus:'linked',type:'requirement'}).total,0)
  assert.equal(page({...opts,sourceStatus:'linked',chapter:5,type:'thread'}).total,1)
  const thread=latest('thread:father').record
  const words=thread.title.slice(0,2)+' '+thread.summary.slice(0,2)
  const filtered=page({...opts,sourceStatus:'linked',sourceDetails:true,mainDetails:true,chapter:5,
    type:'thread',query:words,allTerms:true})
  assert.equal(filtered.total,1)
  assert.equal(filtered.items[0].id,'thread:father')
  assert.deepEqual(filtered.items[0].referenceFields,['setup_records'])
  assert.equal(filtered.references.linkChanges,2)
  assert.equal(page({...opts,query:'克制'}).items[0].linkChanged,false)
  assert.deepEqual(page({...opts,query:'克制'}).items[0].referenceFields,[])
  assert.equal(page({...opts,type:'thread'}).items[0].linkChanged,true)
  assert.doesNotMatch(JSON.stringify(page(opts)),/后续候选标题|payload|sha256|evidence|quote|digest|dependencies|author_note/u)
  accessState(path,true,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  const updated=page({...opts,type:'analysis'})
  assert.equal(updated.total,1)
  assert.deepEqual(updated.references,{total:3,sourceChanges:2,linkChanges:2,both:2})
  for(const wrong of [{linkDetails:'true'},{refersTo:[]},{refersTo:null},{refersTo:{id:target}},{refersTo:{...ref(),sql:'no'}},
    {refersTo:{...ref(),id:"' OR 1=1"}},{refersTo:{...ref(),revision:'x'.repeat(250)}}])
    assert.throws(()=>page(wrong),/参数/)
})

test('a newer unapproved version keeps references to an earlier confirmation intact',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-linked-confirmation-')),batch=createStoryFixture(path)
  const id='revelation:alive'
  const latest=()=>storyRecordHistory(path,id).at(-1)
  const decide=approval=>decideStoryRecord(path,{id,expected_revision:latest().revision,
    operation:approval,book_id:batch.book_id,approval,author:'test',reason:'版本对照'})
  const changes=()=>extractedInventory(api,path,{linkDetails:true,sourceStatus:'linked',
    refersTo:{id,revision:latest().revision}})
  decide('confirmed')
  importStoryData(path,{...batch,operation:'new',run:{...batch.run,id:'new'},
    records:[{expected_revision:latest().revision,record:{...latest().record,title:'未定标题'}}]})
  assert.equal(changes().total,0)
  assert.equal(changes().references.total,2)
  decide('rejected')
  assert.equal(changes().total,0)
  decide('withdrawn')
  assert.equal(changes().total,2)
  assert.ok(changes().items.every(r=>r.linkChanged))
  assert.doesNotMatch(JSON.stringify(changes()),/未定标题/)
})

test('a page shows the change revision of each current belief, even without its siblings or task history',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-book-editions-'))
  const {db}=createBook(path)
  db.close()
  const {books,outline,commit}=mainReview(path)
  const actor={id:'person:keeper',title:'沈枝',section:'people',module:'core@2.state',basis:'text',text:'关灯。',links:[],
    expected_revision:0,evidence:[{document_id:1,version_id:1,sha256:digest('林澈关上灯。海风停了。'),quote:'林澈关上灯。',paragraph:1}]}
  commit([{...actor,operations:['light','here'].map((key,i)=>({
    key,op:'create',facet:'knowledge',sources:[1],structured:{target:'林澈',topic:i?'在场':'关灯',
      conclusion:i?'林澈在场。':'林澈关了灯。',method:'推断',stance:'相信'}
  }))}])
  commit([{...actor,expected_revision:1,operations:[
    {op:'update',key:'light',sources:[1],structured:{method:'亲见'}}
  ]}])
  const page=(offset,sourceDetails)=>bookInventory(books,path,{section:'people',facet:'knowledge',
    limit:1,offset,pageOnly:true,sourceDetails}).items[0]
  const person=outline.registeredCharacter(path,{id:actor.id,sourceDetails:true}).items[0]
  const rows=[page(0,true),page(1,true)]
  assert.deepEqual(Object.fromEntries(rows.map(row=>[row.key,row.changedAtRevision])),{here:1,light:2})
  for(const row of rows){
    assert.equal(row.revision,2)
    assert.equal(row.changedAtRevision,person.entries.find(e=>e.key===row.key).changedAtRevision)
    assert.equal(row.beliefProof.lastCheck,undefined)
  }
  assert.equal(Object.hasOwn(page(0,false),'changedAtRevision'),false)
})

test('the summary cutoff recovers the earlier judgment and hides all later-only content, including after support',()=>{
  const {path,books,person,batch,commit,event,later,read}=comparisonBook()
  const before=batch.records.find(x=>x.record.id==='knowledge:death').record.evidence[0]
  const laterInChapter=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const state={...person,module:'core@2.state'}
  const create=(key,sources,structured)=>({op:'create',facet:'knowledge',key,sources,
    structured:{target:'父亲',topic:key,stance:'相信',method:'推断',...structured}})
  commit([event,{...state,evidence:[before,...event.evidence],operations:[
    create('alive',[1],{conclusion:'父亲已死。'}),
    create('injury',[2],{conclusion:'父亲得知她受伤。',stance:'不确定',method:'未知'})]}])
  commit([{...state,expected_revision:1,evidence:[laterInChapter,...later.evidence],operations:[
    {op:'update',key:'alive',sources:[1],structured:{conclusion:'父亲还活着。',method:'亲见'}},
    create('coins',[2],{conclusion:'后文才有的秘密。'}),
    create('letter',[1,2],{conclusion:'后文才有的来信。'})]}])
  const source=()=>({section:'plot',id:event.id,revision:1,person:person.id,edition:read().items[0].passage.edition})
  const old=source()
  const result=passageRecords(books,path,old)
  assert.deepEqual(result.end,{chapter:2,paragraph:1})
  assert.deepEqual(result.beliefs.map(x=>[x.topic,x.stance,x.conclusion,x.method]),[
    ['alive','相信','父亲已死。','推断'],['injury','不确定','父亲得知她受伤。','未知']])
  assert.deepEqual(result.beliefs[0].sourcePositions,[{chapter:1,paragraph:2}])
  assert.doesNotMatch(JSON.stringify(result),/还活着|后文|coins|letter|source_id|document_id|target_id|quote|revision|hash|review/)
  const challenged=passageRecords(books,path,old,scope=>{
    assert.equal(scope.path,path)
    assert.equal(scope.subject,'父亲')
    return {keys:['alive']}
  })
  assert.deepEqual(challenged.beliefs,[result.beliefs[1]])
  for(const patch of [{person:'person:yuan'},{edition:'old'},{end:{chapter:3,paragraph:1}},{person:null},{revision:2}])
    assert.throws(()=>passageRecords(books,path,{...old,...patch}))
  commit([{...state,expected_revision:2,evidence:later.evidence,operations:[{op:'support',key:'injury',sources:[1]}]}])
  assert.throws(()=>passageRecords(books,path,old),/变化/)
  assert.deepEqual(passageRecords(books,path,source()),result)
  const active=source()
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  assert.throws(()=>passageRecords(books,path,active),/变化/)
})

test('reading earlier proof does not restore a retired question or splice a mixed claim across the cutoff',()=>{
  const {path,books,person,commit,batch,event,later,read}=comparisonBook()
  // Put a separate chapter before the event. Its removal cannot change
  // the actor's extraction, the plot summary, or the current evidence.
  books.changeState(path,db=>db.prepare('UPDATE documents SET sequence=0 WHERE id=5').run())
  const state={...person,module:'core@2.state'}
  const after=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const create=(key,conclusion)=>({op:'create',facet:'knowledge',key,sources:[1],
    structured:{target:'船夫',topic:key,conclusion,method:'推断',stance:'相信'}})
  commit([event,{...state,evidence:later.evidence,operations:[
    create('arrival','船夫尚未动身。'),create('later','船夫回到家。'),create('money','已经付过钱。')]}])
  commit([{...state,expected_revision:1,evidence:[after,...event.evidence],operations:[
    {op:'update',key:'arrival',sources:[1],structured:{conclusion:'船夫已到渡口。'}},
    {op:'retire',key:'later',sources:[1],reason:'误认。'},
    {op:'update',key:'money',sources:[1,2],structured:{conclusion:'补交了余款。'}}]}])
  const select=()=>({section:'plot',id:event.id,revision:1,person:person.id,edition:read().items[0].passage.edition})
  const active=select()
  const items=()=>passageRecords(books,path,select()).beliefs
  assert.deepEqual(items().map(x=>x.conclusion),['船夫尚未动身。'])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.throws(()=>passageRecords(books,path,active),/变化/)
  assert.deepEqual(items(),[])
})

test('a passage shows the earlier skill, its then-supported limit, and only attributable uses',()=>{
  const {books,path,person,batch,commit,event,later,read}=comparisonBook()
  const after=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const skill={...person,module:'core@2.ability'}
  commit([event,{...skill,operations:[{key:'light',op:'create',facet:'skill',sources:[1],
    structured:{name:'引火',performance:'点亮一盏灯。',limit:'需要灯芯。',uses:['照明']}}]}])
  commit([{...skill,expected_revision:1,evidence:[after],operations:[
    {key:'light',op:'update',sources:[1],structured:{limit:null,level:'熟练',performance:'同时点亮多盏灯。'}}]}])
  commit([{...skill,expected_revision:2,evidence:later.evidence,operations:[
    {key:'light',op:'extend',sources:[1],structured:{uses:['烘干衣物']},use_sources:[{label:'烘干衣物',sources:[1]}]}]}])
  const get=revision=>{
    const o={id:event.id,revision,section:'plot',person:person.id,edition:read({revision}).items[0].passage.edition}
    const result=passageRecords(books,path,o)
    assert.deepEqual(result.beliefs,[])
    assert.equal(result.skills.length,1)
    const [s]=result.skills
    assert.equal(s.name,'引火')
    return s.fields
  }
  const fields=rows=>Object.fromEntries(rows.map(f=>[f.member,f.value]))
  const early=get(1)
  assert.deepEqual(fields(early),{performance:'点亮一盏灯。',limit:'需要灯芯。',uses:['照明']})
  assert.ok(early.every(f=>f.sourcePositions.every(p=>p.chapter===1)))
  commit([{...event,text:'右臂受伤后交出钥匙。',evidence:[...event.evidence,after],expected_revision:1}])
  assert.deepEqual(fields(get(2)),{performance:'同时点亮多盏灯。',level:'熟练',uses:['照明']})
})

test('a late name cannot be paired with an earlier feat, and shared citations are never divided by array order',()=>{
  const {books,path,person,commit,event,later,read}=comparisonBook()
  commit([event,{...person,module:'core@2.ability',evidence:[...person.evidence,...later.evidence],operations:[
    {key:'light',op:'create',facet:'skill',sources:[1,2],structured:{name:'引火',uses:['点灯','引路']},
      field_sources:{name:[1],uses:[1,2]}},
    {key:'ice',op:'create',facet:'skill',sources:[1,2],structured:{name:'冰封',performance:'让池水结冰。'},
      field_sources:{name:[2],performance:[1]}}]}])
  const o={id:event.id,revision:1,section:'plot',person:person.id,edition:read().items[0].passage.edition}
  const {skills}=passageRecords(books,path,o)
  assert.deepEqual(skills,[{name:'引火',sourcePositions:[{chapter:1,paragraph:1}],fields:[]}])
})

test('chapter sections, filtered lists and Dashboard agree, including support records and multi-chapter items',()=>{
  const {path,batch,books,person,event,later,commit}=comparisonBook()
  const entity=batch.records.find(x=>x.record.id===person.id).record
  const place={...entity,id:'place:port',title:'港口',payload:{...entity.payload,entity_kind:'place',name:'港口',aliases:[]}}
  const multi=structuredClone(batch.records.find(x=>x.record.id===event.id).record)
  multi.id='event:span'
  multi.evidence=[...person.evidence,...event.evidence,...later.evidence]
  multi.links=[]
  importStoryData(path,{...batch,operation:'place',run:{...batch.run,id:'place'},
    records:[place,multi].map(record=>({expected_revision:null,record}))})
  commit([person,{...event,evidence:multi.evidence},{...person,id:place.id,section:'world',title:place.title}])
  const opts={details:true,includeSections:true}
  const view=chapterInventory(books,path,opts)
  const old=chapterInventory(books,path,{details:true})
  assert.equal(old.sectionTotals,undefined)
  assert.equal(view.usage,undefined)
  assert.equal(chapterInventory(books,path,{includeSections:true}).sectionTotals,undefined)
  assert.deepEqual(view.chapters.map(({bySection,...row})=>row),old.chapters)
  const {sections}=collectStoryView(path)
  assert.ok(sections.world.includes(place.id))
  assert.ok(sections.people.includes('knowledge:death'))
  assert.equal(view.sectionTotals.plot.mainEntries,1)
  assert.equal(view.chapters.filter(c=>c.bySection?.plot?.mainEntries).length,3)
  for(const section of Object.keys(sections)){
    const totals=view.sectionTotals[section]
    const ids=[]
    for(let i=0;i<totals.records;i+=8){
      const page=extractedInventory(books,path,{section,offset:i,mainDetails:true})
      assert.equal(page.total,totals.records)
      ids.push(...page.items.map(r=>r.id))
    }
    assert.deepEqual(ids.sort(),sections[section].sort())
    assert.equal(totals.mainEntries,bookInventory(books,path,{section}).total)
    for(const {id:chapter,bySection} of view.chapters){
      const counts=bySection?.[section]
      assert.equal(counts?.mainEntries??0,bookInventory(books,path,{chapter,section}).total)
      assert.equal(counts?.records??0,extractedInventory(books,path,{chapter,section}).total)
    }
  }
  assert.ok(view.chapters.some(c=>c.bySection?.people?.records&&c.bySection.people.mainEntries===undefined))
  const support=extractedInventory(books,path,{section:'people',mainMatch:'other',type:'knowledge'})
  assert.ok(support.total>0)
  assert.equal(extractedInventory(books,path,{section:'world',type:'knowledge'}).total,0)
  assert.equal(extractedInventory(books,path,{section:'plot',mainMatch:'people.same'}).total,0)
  for(const section of ['other','',[],null,'people.same'])assert.throws(()=>extractedInventory(books,path,{section}),/筛选/)
})

test('live chapter counts describe only the selected book, without opening the bookshelf',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-book-live-counts-'))
  createStoryFixture(path)
  const requested=[]
  const books={...api,readState(p,fn){requested.push(p);return api.readState(p,fn)}}
  const live=chapterInventory(books,path,{details:true,includeUsage:true})
  assert.deepEqual(requested,[path])
  const [{path:registered,name,archived,...summary}]=overview({...api,list:()=>[{path,name:'合成书'}]}).books
  assert.equal(registered,path)
  assert(summary.records>0)
  assert.deepEqual(live.usage,summary)
  assert.equal(chapterInventory(api,path,{details:true}).usage,undefined)
  assert.equal(chapterInventory(api,path,{includeUsage:true}).usage,undefined)
})

test('a changed sibling does not hide independent judgments or fields from a passage comparison',()=>{
  const {path,batch,books,person,event,later,commit,read}=comparisonBook()
  const next=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const evidence=[...person.evidence.slice(0,1),next,...later.evidence]
  const belief=(key,sources)=>({op:'create',key,facet:'knowledge',sources,
    structured:{target:'船夫',topic:key,conclusion:'判断'+key,method:'亲见',stance:'相信'}})
  commit([event,
    {...person,module:'core@2.state',evidence,operations:[
      belief('here',[1]),belief('next',[2]),belief('mixed',[1,3]),belief('expired',[3])]},
    {...person,module:'core@2.ability',evidence,operations:[
      {op:'create',key:'fire',facet:'skill',sources:[1,2,3],field_sources:{name:[1],performance:[1],level:[2],cost:[1,3]},
        structured:{name:'引火',performance:'点亮灯芯。',level:'熟练',cost:'无法查证的代价。'}}]}])
  const open=link=>({section:'plot',id:event.id,revision:1,person:person.id,edition:link.passage.edition})
  const before=read().items[0]
  assert.equal(before.laterCitations.knowledge.count,3)
  books.changeState(path,db=>{
    db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (105,5,11,'draft','另一次改稿。','测试','2026-11-11')").run()
    db.prepare('UPDATE documents SET active_version_id=105 WHERE id=5').run()
  })
  const [link]=read().items
  assert.equal(link.id,person.id)
  assert.equal(link.laterCitations.knowledge.count,1)
  assert.equal(link.laterCitations.skill.count,1)
  assert.equal(link.sourceReview.knowledge,2)
  assert.equal(link.sourceReview.skill,1)
  assert.deepEqual(link.sourceReview.reviewLocations,[{chapter:3,paragraph:1,sameText:false}])
  assert.notEqual(link.passage.edition,before.passage.edition)
  assert.throws(()=>passageRecords(books,path,open(before)),/变化/)
  const result=passageRecords(books,path,open(link))
  assert.deepEqual(result.beliefs.map(b=>b.topic),['here'])
  assert.deepEqual(result.skills[0].fields.map(f=>f.member),['performance'])
  assert.doesNotMatch(JSON.stringify([link,result]),/mixed|expired|判断next|无法查证|另一次改稿|熟练|quote|document_id|version_id/)
  books.changeState(path,db=>db.prepare('UPDATE documents SET active_version_id=5 WHERE id=5').run())
  assert.deepEqual(read().items[0],before)
})

test('a changed skill name cannot attach its surviving performance to a person',()=>{
  const {path,batch,books,person,event,later,commit,read}=comparisonBook()
  const next=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  commit([event,{...person,module:'core@2.ability',evidence:[...later.evidence,next],
    operations:[{op:'create',key:'fire',facet:'skill',sources:[1,2],field_sources:{name:[1],performance:[2]},
      structured:{name:'失效名称',performance:'点亮灯芯。'}}]}])
  assert.equal(read().items.length,1)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.deepEqual(read().items,[])
})

test('partial comparisons count verified use groups, never the surviving half of a shared source',()=>{
  const {path,batch,books,person,event,later,commit,read}=comparisonBook()
  const next=batch.records.find(x=>x.record.id==='person:yuan').record.evidence[0]
  const evidence=[person.evidence[0],next,...later.evidence]
  const skill={op:'create',facet:'skill',sources:[1,2,3],field_sources:{name:[1],uses:[1,2,3]}}
  commit([event,{...person,module:'core@2.ability',evidence,operations:[
    {...skill,key:'linked',structured:{name:'引火',uses:['点灯','指引','烘干']},
      use_sources:[{label:'点灯',sources:[1]},{label:'指引',sources:[2]},{label:'烘干',sources:[2,3]}]},
    {...skill,key:'legacy',structured:{name:'冰封',uses:['冷却','保存']}}]}])
  assert.equal(read().items[0].laterCitations.skill.count,2)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  const [link]=read().items
  assert.deepEqual(link.sourceReview,{skill:2})
  assert.deepEqual(link.laterCitations.skill,{count:1,both:1,first:{chapter:2,paragraph:2}})
  const result=passageRecords(books,path,{section:'plot',id:event.id,revision:1,person:person.id,edition:link.passage.edition})
  const fields=result.skills.flatMap(s=>s.fields)
  assert.deepEqual(fields,[{member:'uses',value:['点灯'],sourcePositions:[{chapter:1,paragraph:1}]}])
  assert.doesNotMatch(JSON.stringify(result),/指引|烘干|冷却|保存/)
})

test('an optional Main index groups extraction IDs by section, not labels, item counts or membership in links',()=>{
  const {path,batch,books,commit,person,duplicate,event,later}=comparisonBook()
  const active=(same,separate)=>({same,separate})
  const read=(mainMatch,extra)=>extractedInventory(books,path,{mainDetails:true,mainMatch,...extra})
  assert.equal(extractedInventory(books,path).mainIndex,undefined)
  assert.equal('mainSection'in extractedInventory(books,path).items[0],false)
  assert.deepEqual(read().mainIndex,{other:8,people:active(0,2),plot:active(0,3),world:active(0,2)})
  const rule=batch.records.find(x=>x.record.id==='rule:tide').record
  commit([event,duplicate,{...person,id:rule.id,title:rule.title,section:'world',evidence:rule.evidence}])
  assert.equal(read('people.same').total,0,'same name and evidence are never an ID match')
  const state={...person,module:'core@2.state',operations:[{key:'letter',op:'create',facet:'knowledge',sources:[1],
    structured:{target:'船夫',topic:'去向',conclusion:'船夫去了对岸。',method:'推断',stance:'相信'}}]}
  commit([person,state])
  const index={other:8,people:active(1,1),plot:active(1,2),world:active(1,1)}
  for(const [filter,n] of [[undefined,15],['other',8],['same',3],['separate',4],['people.same',1],['people.separate',1],['plot.same',1],['plot.separate',2],['world.same',1],['world.separate',1]]){
    const page=read(filter)
    assert.equal(page.total,n)
    assert.deepEqual(page.mainIndex,index)
    assert.equal(page.items.length,Math.min(n,8))
  }
  assert.equal(read('same',{query:'林澈',type:'entity'}).total,1)
  assert.equal(read('world.same',{type:'event'}).total,0)
  assert.equal(read('other',{type:'knowledge'}).total,1)
  assert.deepEqual(read('plot.same',{chapter:1}).mainIndex.plot,active(0,0))
  assert.deepEqual(read('plot.same',{chapter:3}).mainIndex.plot,active(1,0))
  assert.deepEqual(read('plot.same',{chapter:5}).mainIndex.plot,active(0,2))
  const page=read('same',{offset:1})
  assert.equal(page.items.length,2)
  assert.deepEqual(page.mainIndex,index)
  const scene=read('world.separate').items[0]
  assert.equal(scene.type,'scene')
  assert.equal(scene.mainSection,null)
  const link=read('people.same').items[0]
  assert.equal(link.approval,'candidate')
  assert.equal(link.mainSection,'people')
  const open={id:link.id,section:link.mainSection,matchRevision:link.revision,pageOnly:true}
  assert.equal(bookInventory(books,path,open).total,2)
  assert.throws(()=>bookInventory(books,path,{...open,section:'world'}))
  assert.throws(()=>bookInventory(books,path,{...open,id:duplicate.id}))
  assert.equal(read('plot.separate').items.some(i=>i.id===later.id),true)
  for(const mainMatch of ['',null,[],'.same','people','id.same','same.separate'])assert.throws(()=>read(mainMatch))
  assert.throws(()=>read(undefined,{mainDetails:'yes'}))
})

test('Main shortcuts require a committed same-section ID and the exact extraction revision',()=>{
  const {path,batch,books,commit,outline,person,event,later}=comparisonBook()
  const read=mainMatch=>extractedInventory(books,path,{mainMatch})
  commit([person,{...event,section:'world'}])
  assert.equal(read('plot.same').total,0)
  const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:batch.book_id,beat:'伤愈',changes:[later]},'reader')
  outline.review(path,token,{decision:'approved',reason:'逐项核对。'},'checker')
  assert.equal(read('plot.same').total,0)
  outline.commit(path,token)
  assert.equal(read('plot.same').total,1)
  const id=person.id,select=()=>read('people.same').items[0]
  const open={id,section:'people',matchRevision:select().revision,pageOnly:true}
  const decide=approval=>decideStoryRecord(path,{id,book_id:batch.book_id,
    expected_revision:storyRecordHistory(path,id).at(-1).revision,approval,operation:approval+'-'+id,
    author:'test',reason:'核对状态'})
  decide('confirmed')
  assert.throws(()=>bookInventory(books,path,open),/changed/)
  open.matchRevision=select().revision
  assert.equal(bookInventory(books,path,open).total,1)
  decide('withdrawn')
  assert.throws(()=>bookInventory(books,path,open),/changed/)
  assert.equal(select(),undefined)
  assert.equal(read('other').total,9)
  assert.equal(bookInventory(books,path,{id}).total,1)
})

test('retiring the last Main entry removes the shortcut but preserves the source and its ID',()=>{
  const {path,books,commit,person,later}=comparisonBook()
  const state={...person,module:'core@2.state'}
  const read=mainMatch=>extractedInventory(books,path,{mainMatch})
  commit([{...state,operations:[{op:'create',key:'job',facet:'knowledge',sources:[1],
    structured:{target:'船夫',topic:'职业',conclusion:'他是守灯人。',method:'推断',stance:'相信'}}]}])
  const selected=read('people.same').items[0]
  const open={id:selected.id,section:selected.mainSection,matchRevision:selected.revision,pageOnly:true}
  assert.equal(bookInventory(books,path,open).total,1)
  commit([{...state,expected_revision:1,evidence:later.evidence,operations:[
    {op:'retire',key:'job',sources:[1],reason:'误认。'}]}])
  assert.throws(()=>bookInventory(books,path,open),/changed/)
  assert.equal(read('people.same').total,0)
  const source=read('people.separate').items.find(row=>row.id===selected.id)
  assert.equal(source.revision,selected.revision)
  assert.equal(source.mainSection,null)
  commit([person])
  assert.equal(read('people.same').total,1)
  assert.equal(bookInventory(books,path,open).total,1)
})

test('review comparisons bind the window, named subject and reviewed edition without publishing team text',()=>{
  const {path,books,person,commit,event,later}=comparisonBook()
  const make=(key,conclusion,target='船夫')=>({key,op:'create',facet:'knowledge',sources:[1],
    structured:{target,topic:key,conclusion,method:'推断',stance:'相信'}})
  const state={...person,module:'core@2.state'}
  const operations=[make('place','船夫在岸边。'),make('trip','船夫是第一次来。'),make('pay','船夫已收钱。'),
    make('elsewhere','船夫是本地人。'),make('other','他曾来过。','摆渡人')]
  commit([{...state,evidence:event.evidence,operations}])
  commit([{...state,expected_revision:1,evidence:later.evidence,operations:[
    {op:'update',key:'place',sources:[1],structured:{conclusion:'船夫已下船。'}},
    {op:'retire',key:'trip',sources:[1],reason:'误认。'}]}])
  const {paragraph,quote}=event.evidence[0]
  // Document 3 is the second chapter, following chapter 1 and its child scene.
  const chapter=2,point={chapter,paragraph,count:2,methodDifferences:1}
  const options={id:state.id,revision:2,key:'place',positions:[[chapter,paragraph,2,1]]}
  const stamps=operations.filter(o=>o.key!=='elsewhere').map(({key,structured:v})=>
    fingerprint([1,chapter,paragraph,key,v.target,v.topic,v.conclusion,v.stance,v.method]))
  const receipt={keys:[],lastCheck:{findingPositions:[point]},reviewIndex:[{chapter,paragraph,revision:1,stamps}],note:'private'}
  const read=(delta,patch)=>reviewPassages(books,path,{...options,...delta},scope=>{
    assert.equal(scope.path,path)
    assert.equal(scope.book_id,'test-book')
    assert.equal(scope.subject,'船夫')
    assert.equal(scope.includeReviewIndex,true)
    return {...receipt,...patch}
  })
  const result=read()
  assert.equal(result.groups.length,1)
  const {items}=result.groups[0]
  assert.deepEqual(items.map(i=>[i.topic,i.status]),[['place','updated'],['trip','retired'],['pay','current']])
  assert.equal(items[0].conclusion,'船夫在岸边。')
  const [changed,retired,same]=items.map(i=>i.follow)
  assert.equal(changed.revision,2)
  assert.equal(retired.revision,2)
  assert.equal(same,undefined)
  assert.notEqual(changed.ref,retired.ref)
  const follow=ref=>read({follow:ref}).change
  const update=follow(changed.ref),exit=follow(retired.ref)
  assert.equal(update.status,'updated')
  assert.deepEqual(update.statement,{conclusion:'船夫已下船。',stance:'相信',method:'推断'})
  assert.equal(exit.status,'retired')
  assert.equal(exit.statement,undefined)
  for(const response of [update,exit]){
    assert.equal(response.revision,2)
    assert.deepEqual(response.sources,[{chapter:3,paragraph:later.evidence[0].paragraph,quote:later.evidence[0].quote}])
    assert.doesNotMatch(JSON.stringify(response),/private|本地人|摆渡人|stamps|sha256|document_id|误认|原文有据|token|analyst|reviewer/)
  }
  assert.equal(read({follow:retired.ref}).groups,undefined)
  assert.throws(()=>follow('0'.repeat(64)))
  assert.throws(()=>follow('place'))
  assert.throws(()=>read({follow:changed.ref},{keys:['place']}))
  assert.throws(()=>read({follow:changed.ref},{reviewIndex:[]}))
  assert.throws(()=>read({follow:changed.ref,key:'pay'}))
  const vote=decision=>books.changeState(path,db=>db.prepare(
    "UPDATE lg_outline_item_reviews SET decision=? WHERE item_key='place' AND token IN (SELECT token FROM lg_outline_revisions WHERE revision=2)").run(decision))
  vote('rejected')
  assert.throws(()=>follow(changed.ref))
  assert.deepEqual(follow(retired.ref),exit)
  vote('approved')
  const marked=methodCitations=>read({},{reviewIndex:[{...receipt.reviewIndex[0],methodCitations}]})
    .groups[0].items.filter(i=>i.sameQuoteMethod).map(i=>i.topic)
  const match=fingerprint([stamps[0],quote])
  assert.deepEqual(marked([match]),['place'])
  assert.deepEqual(marked([fingerprint([stamps[2],quote])]),['pay'])
  for(const invalid of [undefined,match,[match,match],[fingerprint([stamps[0],quote+'。'])],
    [fingerprint(['wrong',quote])],[fingerprint([stamps[3],quote])]])assert.deepEqual(marked(invalid),[])
  assert.ok(items.every(i=>i.quote===quote))
  assert.doesNotMatch(JSON.stringify(result),/private|已下船|本地人|摆渡人|elsewhere|stamps|sha256|document_id|误认/)
  assert.deepEqual(read({},{keys:['place']}).groups[0].items.map(i=>i.topic),['trip','pay'])
  assert.deepEqual(read({},{reviewIndex:undefined}).groups,[])
  assert.deepEqual(read({},{reviewIndex:[{chapter,paragraph,revision:2,stamps}]}).groups,[])
  for(const patch of [{id:'missing'},{key:'trip'},{revision:1},{positions:[]},{positions:[[chapter,paragraph+1,2,1]]},
    {positions:[[chapter,paragraph,2,0]]},{positions:[[chapter,paragraph,2,1,'hidden']]},{chapter:3}])
    assert.throws(()=>read(patch))
  assert.throws(()=>read({},{lastCheck:null}))
  books.changeState(path,db=>db.prepare('UPDATE documents SET sequence=0 WHERE id=5').run())
  assert.deepEqual(read().groups,[],'moving the old chapter must not retarget the receipt')
  assert.throws(()=>follow(changed.ref))
  books.changeState(path,db=>db.prepare('UPDATE documents SET sequence=5 WHERE id=5').run())
  assert.equal(read().groups[0].items.length,3)
  const text=books.readState(path,db=>db.prepare('SELECT content FROM document_versions WHERE id=3').get().content)
  const restore=content=>books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=3').run(content))
  restore(text+'\n补记。')
  assert.deepEqual(read().groups,[],'same quote but changed source digest')
  assert.throws(()=>follow(retired.ref))
  restore(text)
  assert.equal(read().groups[0].items.length,3)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=3").run())
  assert.deepEqual(read().groups,[],'withhold archival or stale excerpts')
})

test('a different state edit can preserve a dated review, never a new verdict or a changed proof',()=>{
  const {path,books,commit,person,event,later}=comparisonBook()
  const id=person.id,key='arrived',state={...person,module:'core@2.state'}
  const claim={target:'船夫',topic:'抵达',conclusion:'船夫已经上岸。',stance:'相信',method:'亲见'}
  commit([{...state,evidence:event.evidence,operations:[{op:'create',key,facet:'knowledge',sources:[1],structured:claim}]}])
  commit([{...state,expected_revision:1,evidence:later.evidence,operations:[
    {op:'create',key:'location',facet:'location',sources:[1],structured:'码头'}]}])
  const chapter=2,paragraph=event.evidence[0].paragraph
  const stamp=fingerprint([key,...Object.values(claim)])
  const earlierCheck={atRevision:1,openNew:1,findingPositions:[{chapter,paragraph,count:1}]}
  const lookup=scope=>{
    assert.deepEqual(scope.priorClaims,[stamp])
    return {keys:[],earlierCheck,reviewIndex:[{chapter,paragraph,revision:1,
      stamps:[fingerprint([1,chapter,paragraph,key,...Object.values(claim)])]}]}
  }
  const dossier=()=>createOutline(books,undefined,lookup).registeredCharacter(path,{id,sourceDetails:true}).items[0].entryProof[key]
  const row=()=>bookInventory(books,path,{pageOnly:true,sourceDetails:true,section:'people',facet:'knowledge'},lookup).items[0].beliefProof
  const options={id,key,revision:2,atRevision:1,positions:[[chapter,paragraph,1,0]]}
  for(const proof of [dossier(),row()]){
    assert.deepEqual(proof.earlierCheck,earlierCheck)
    assert.equal(proof.lastCheck,undefined)
    assert.equal(proof.reviewPending,undefined)
    assert.doesNotMatch(JSON.stringify(proof),/stamps|priorClaims|document_id|quote/)
  }
  assert.equal(reviewPassages(books,path,options,lookup).groups[0].items[0].status,'current')
  for(const atRevision of [undefined,2,-1])assert.throws(()=>reviewPassages(books,path,{...options,atRevision},lookup))
  for(let n=2;n<27;n++)commit([{...state,expected_revision:n,evidence:later.evidence,
    operations:[{op:'update',key:'location',structured:n%2?'码头':'岸边',sources:[1]}]}])
  assert.equal(reviewPassages(books,path,{...options,revision:27},lookup).groups[0].items.length,1)
  const middle=books.readState(path,db=>db.prepare('SELECT token FROM lg_outline_revisions WHERE id=? AND module=? AND revision=9').get(id,state.module))
  const reviewer=value=>books.changeState(path,db=>db.prepare('UPDATE lg_outline_changes SET reviewer=? WHERE token=?').run(value,middle.token))
  reviewer('analyst')
  assert.equal(row().earlierCheck,undefined)
  assert.throws(()=>reviewPassages(books,path,{...options,revision:27},lookup))
  reviewer('reviewer')
  assert.deepEqual(row().earlierCheck,earlierCheck)
  commit([{...state,expected_revision:27,evidence:later.evidence,operations:[{op:'support',key,sources:[1]}]}])
  assert.equal(dossier().earlierCheck,undefined,'extra evidence must not inherit an earlier comparison')
  assert.equal(row().earlierCheck,undefined)
  assert.throws(()=>reviewPassages(books,path,{...options,revision:28},lookup))
})

function stagedAbility(){
  const {books,path,person,batch,commit,event}=comparisonBook()
  const proofs=[]
  books.changeState(path,db=>{
    const document=db.prepare(`INSERT INTO documents(id,kind,slug,title,state,parent_id,sequence,active_version_id,created_at,updated_at)
      VALUES (?,'chapter',?,?,'draft',NULL,?,?,?,?)`)
    const version=db.prepare(`INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at)
      VALUES (?,?,1,'draft',?,'Author fixture','2026-11-07')`)
    for(let i=1;i<=31;i++){
      const id=100+i
      const quote=i===1?'林澈初学引火照明，还需要灯芯，火焰停在指尖。':
        '林澈'+(i===10?'已能熟练引火，无需灯芯，':'')+'点亮第'+i+'盏灯。'
      document.run(id,'doc-'+id,'第'+(i+3)+'章 练习引火',id,id,'2026-11-07','2026-11-07')
      version.run(id,id,quote)
      proofs[i]={document_id:id,version_id:id,paragraph:1,quote,sha256:digest(quote)}
    }
  })
  for(let i=1;i<=31;i++){
    const operation=i===1?{op:'create',facet:'skill',structured:{
      name:'引火',performance:'火焰停在指尖。',limit:'需要灯芯。',level:'初学',uses:['照明']}}:
      {op:'update',structured:{performance:'点亮第'+i+'盏灯。',...i===10?{level:'熟练',limit:null}:{}}}
    commit([{...person,module:'core@2.ability',expected_revision:i-1,evidence:[proofs[i]],
      operations:[{...operation,key:'light',sources:[1]}]}])
  }
  const record=structuredClone(batch.records.find(x=>x.record.id===event.id).record)
  record.id='event:stages'
  record.title='引火进阶对照'
  record.summary='林澈学会不依靠灯芯引火。'
  record.payload.action='林澈反复练习引火。'
  record.payload.outcome=record.summary
  record.links=[]
  record.evidence=[31,9,1,10,18].map(i=>proofs[i])
  importStoryData(path,{...batch,operation:'stages',run:{...batch.run,id:'stages'},
    coverage:record.evidence.map(e=>({...e,status:'complete',note:'练习引火'})),records:[{expected_revision:null,record}]})
  return {books,path,person,record}
}

test('skill lookback crosses the preview horizon while keeping the removal and each proof in its own chapter',()=>{
  const {books,path,person,record}=stagedAbility()
  const ends=[4,12,13,21,34].map(chapter=>({chapter,paragraph:1}))
  function values(){
    return books.readState(path,db=>[...skillsByPassage(db,person.id,31,ends).values()]
      .map(([skill])=>Object.fromEntries(skill.fields.map(f=>[f.member,f.value]))))
  }
  const before={level:'初学',limit:'需要灯芯。',uses:['照明']}
  const after={level:'熟练',uses:['照明']}
  assert.deepEqual(values(),[
    {...before,performance:'火焰停在指尖。'},{...before,performance:'点亮第9盏灯。'},
    {...after,performance:'点亮第10盏灯。'},{...after,performance:'点亮第18盏灯。'},
    {...after,performance:'点亮第31盏灯。'}
  ])
  const {id,revision}=extractedInventory(books,path,{type:'event'}).items.find(x=>x.id===record.id)
  const rows=extractionComparisons(books,path,{id,revision}).matches
  assert.deepEqual(rows.map(m=>[m.position.chapter,m.groups[0].skills[0].fields.map(f=>f.member)]),[
    [4,['level','performance','limit','uses']],[12,['performance']],[13,['level','performance']],
    [21,['performance']],[34,['performance']]
  ])
  // The chapter index filters by cited chapter before capping a preview.
  const old=number=>earlierInventory(books,path,{chapter:97+number,number}).items
  assert.deepEqual(old(4).map(x=>[x.member,x.previous.value,x.current.value]),[
    ['limit','需要灯芯。',null],['level','初学','熟练'],['performance','火焰停在指尖。','点亮第31盏灯。']
  ])
  for(const number of [12,13,21]){
    const [row]=old(number)
    assert.equal(row.member,'performance')
    assert.equal(row.previous.revision,number-3)
    assert.deepEqual(row.previous.sourcePositions,[{chapter:number,paragraph:1}])
  }
  assert.deepEqual(old(34),[])
  // A stale intermediate quote breaks only that field's history.
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿。' WHERE id=117").run())
  assert.deepEqual(values(),[before,before,after,{...after,performance:'点亮第18盏灯。'},{...after,performance:'点亮第31盏灯。'}])
  assert.deepEqual(old(4).map(i=>i.member),['limit','level'])
  assert.deepEqual(old(12),[])
  assert.equal(old(21).length,1)
  // Never skip across a revision without an independent reviewer.
  books.changeState(path,db=>db.prepare(`UPDATE lg_outline_changes SET reviewer=actor WHERE token=(
    SELECT token FROM lg_outline_revisions WHERE module='core@2.ability' AND revision=22)`).run())
  assert.deepEqual(old(21),[])
  assert.deepEqual(old(4),[])
  assert.deepEqual(values()[3],after)
  assert.deepEqual(values()[4],{...after,performance:'点亮第31盏灯。'})
})

test('a resumed skill does not silently bridge a suspended edition',()=>{
  const {books,path,person,commit,event,later}=comparisonBook()
  const ability={...person,module:'core@2.ability'}
  commit([{...ability,operations:[{key:'light',op:'create',facet:'skill',sources:[1],
    structured:{name:'引火',performance:'火焰停在指尖。'}}]}])
  commit([{...ability,expected_revision:1,evidence:event.evidence,
    operations:[{op:'suspend',key:'light',sources:[1],reason:'暂时中断。'}]}])
  commit([{...ability,expected_revision:2,evidence:later.evidence,
    operations:[{op:'update',resume:true,key:'light',sources:[1],structured:{performance:'引燃整排灯。'}}]}])
  const ends=[1,2,3].map(chapter=>({chapter,paragraph:1}))
  const get=()=>books.readState(path,db=>[...skillsByPassage(db,person.id,3,ends).values()])
  assert.deepEqual(get().map(([s])=>s.fields.map(f=>f.value)),[[],[],['引燃整排灯。']])
  assert.deepEqual(earlierInventory(books,path,{chapter:1,number:1}).items,[])
  assert.equal(extractedInventory(books,path,{sourceStatus:'shared',chapter:3}).total,0)
})

test('an event can revisit old skill and belief versions paragraph by paragraph without trusting citation order',()=>{
  const {path,batch,books,commit,person,event,later}=comparisonBook()
  const record=structuredClone(batch.records.find(x=>x.record.id===event.id).record)
  record.id='event:practice'
  record.links=[]
  record.evidence=[...later.evidence,...person.evidence,...event.evidence,{...person.evidence[0],quote:'她收到父亲的来信。'}]
  importStoryData(path,{...batch,operation:'practice',run:{...batch.run,id:'practice'},records:[{expected_revision:null,record}]})
  const state={...person,module:'core@2.state'}
  const ability={...person,module:'core@2.ability'}
  commit([{...ability,operations:[{op:'create',key:'spark',facet:'skill',sources:[1],
      structured:{name:'引火',performance:'一点火星。'}}]},
    {...state,operations:[{op:'create',key:'status',facet:'knowledge',sources:[1],
      structured:{target:'父亲',topic:'生死',stance:'相信',conclusion:'父亲去世了。',method:'转述'}}]}])
  commit([{...ability,expected_revision:1,evidence:later.evidence,
    operations:[{op:'update',key:'spark',sources:[1],structured:{performance:'点亮整座灯塔。'}}]},
   {...state,expected_revision:1,evidence:event.evidence,
    operations:[{op:'update',key:'status',sources:[1],structured:{conclusion:'父亲还活着。',method:'亲见'}}]}])
  const entry=extractedInventory(books,path,{type:'event',sourceDetails:true,linkDetails:true}).items.find(x=>x.id===record.id)
  const {id,revision}=entry
  const read=(options={},lookup)=>extractionComparisons(books,path,{id,revision,...options},lookup)
  const result=read()
  assert.equal(result.version,'lg.storydata.extraction-comparisons.v1')
  const rows=bookPassageRows(entry,[1,2,3],result)
  assert.deepEqual(rows.map(r=>r.position.chapter),[1,2,3])
  assert.equal(rows[0].actors[0].skills[0].fields[0].value,'一点火星。')
  assert.equal(rows[2].actors[0].skills[0].fields[0].value,'点亮整座灯塔。')
  assert.equal(result.count,4)
  assert.equal(result.paragraphs,3)
  assert.deepEqual(result.matches.map(m=>[m.position.chapter,m.offsets]),[[1,[1,3]],[2,[2]],[3,[0]]])
  const [first,second,third]=result.matches.map(m=>m.groups[0])
  assert.equal(first.slot,0)
  assert.equal(first.beliefs[0].conclusion,'父亲去世了。')
  assert.equal(first.skills[0].fields[0].value,'一点火星。')
  assert.equal(second.beliefs[0].conclusion,'父亲还活着。')
  assert.equal(third.skills[0].fields[0].value,'点亮整座灯塔。')
  assert.doesNotMatch(JSON.stringify(first),/还活着|灯塔|亲见/)
  assert.doesNotMatch(JSON.stringify(result),/person:lin|林澈|sha256|document_id|quote|version_id/)
  let checked=0
  const held=read({},()=>{checked++;return ['status']})
  assert.equal(checked,1)
  assert.deepEqual(held.matches.map(x=>x.position.chapter),[1,3])
  assert.doesNotMatch(JSON.stringify(held),/父亲/)
  for(const patch of [{offset:1},{actor:'person:lin'},{end:{chapter:3,paragraph:2}},{revision:'stale'}])
    assert.throws(()=>read(patch))
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.throws(()=>read(),/Refresh/)
})

test('the book index distinguishes duplicate references from namesakes when displaying participant slots',()=>{
  const {path,books,batch,person,commit,event}=comparisonBook()
  const original=batch.records.find(x=>x.record.id===person.id).record
  const double={...original,id:'person:other',payload:{...original.payload,aliases:['隐名']}}
  const record=structuredClone(batch.records.find(x=>x.record.id===event.id).record)
  record.id='event:names'
  record.links=[]
  record.payload.actors=[double.id,double.id,person.id]
  record.evidence=person.evidence
  importStoryData(path,{...batch,operation:'names',run:{...batch.run,id:'names'},
    records:[double,record].map(record=>({expected_revision:null,record}))})
  commit([{...person,module:'core@2.state',operations:[{op:'create',key:'status',facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:'生死',stance:'相信',conclusion:'父亲去世了。',method:'推断'}}]}])
  const item=extractedInventory(books,path,{type:'event',sourceDetails:true,linkDetails:true}).items.find(x=>x.id===record.id)
  assert.deepEqual(item.participantSlots,[0,2])
  const value=extractionComparisons(books,path,{id:item.id,revision:item.revision})
  const view=bookPassageRows(item,[1],value)
  assert.equal(view.length,1)
  assert.deepEqual(view[0].actors.map(x=>x.title),['林澈 · Participant 3'])
  assert.equal(view[0].actors[0].beliefs[0].method,'推断')
  const match=value.matches[0]
  for(const patch of [{offsets:[0,0]},{offsets:[1]},{position:{chapter:2,paragraph:1}},
    {groups:[{...match.groups[0],slot:2}]},{groups:null}]){
    assert.equal(bookPassageRows(item,[1],{...value,matches:[{...match,...patch}]}),undefined)
  }
  assert.equal(bookPassageRows({...item,citationCount:2},[1],value),undefined)
  const actors=item.attributes.find(x=>x.id==='actors')
  actors.linkStates[2]='changed'
  assert.equal(bookPassageRows(item,[1],value),undefined)
})

test('passage history follows each question across long unrelated edits and stops at a break in review',()=>{
  const {books,path,person,batch,event,later,commit}=comparisonBook()
  const state={...person,module:'core@2.state'}
  const add=(key,conclusion)=>({op:'create',key,facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:key,stance:'相信',method:'推断',conclusion}})
  const modify=(key,conclusion)=>({op:'update',key,sources:[1],structured:{conclusion}})
  const record=structuredClone(batch.records.find(x=>x.record.id===event.id).record)
  record.id='event:chronicle'
  record.links=[]
  record.evidence=[...later.evidence,...person.evidence,...event.evidence]
  importStoryData(path,{...batch,operation:'chronicle',run:{...batch.run,id:'chronicle'},
    records:[{expected_revision:null,record}]})
  commit([{...state,operations:[add('alive','父亲已死。'),add('trade','父亲是船夫。'),
    add('time','第一天。'),add('home','旧住处。')]}])
  commit([{...state,evidence:later.evidence,expected_revision:1,operations:[
    modify('alive','父亲还活着。'),{op:'support',key:'trade',sources:[1]},
    modify('time','第二天。'),{op:'retire',key:'home',sources:[1],reason:'旧事项撤下。'}]}])
  for(let i=3;i<=31;i++)commit([{...state,evidence:later.evidence,expected_revision:i-1,
    operations:[modify('time','第'+i+'天。'),...i===3?[add('home','新住处。')]:[]]}])
  const {id,revision}=extractedInventory(books,path,{type:'event'}).items.find(x=>x.id===record.id)
  const get=held=>extractionComparisons(books,path,{id,revision},held)
  const rows=get().matches
  assert.deepEqual(rows.map(m=>m.position.chapter),[1,3])
  const early=rows[0].groups[0].beliefs,late=rows[1].groups[0].beliefs
  assert.deepEqual(early.map(x=>x.topic).sort(),['alive','time','trade'])
  assert.doesNotMatch(JSON.stringify(early),/还活着|住处|31天|第二天/)
  assert.equal(early.find(x=>x.topic==='trade').sourcePositions.length,1)
  assert.equal(late.find(x=>x.topic==='trade').sourcePositions.length,2)
  assert.equal(late.find(x=>x.topic==='home').conclusion,'新住处。')
  const held=get(()=>['alive'])
  assert.doesNotMatch(JSON.stringify(held),/已死|还活着/)
  assert.equal(held.matches[0].groups[0].beliefs.length,2)
  const old=()=>earlierInventory(books,path,{chapter:1,number:1})
  assert.deepEqual(old().items.map(i=>i.topic).sort(),['alive','time'])
  assert.equal(old().items.find(i=>i.topic==='time').previous.conclusion,'第一天。')
  assert.equal(old().limited,undefined)
  const frequent=earlierInventory(books,path,{chapter:5,number:3})
  assert.equal(frequent.limited,true)
  assert.deepEqual(frequent.items.map(x=>x.previous.revision),[30,29,28,27,26,25])
  assert.doesNotMatch(JSON.stringify(frequent),/document_id|version_id|quote|sha256|token/)
  const shared=chapter=>extractedInventory(books,path,{sourceStatus:'shared',chapter,type:'event'}).items.map(i=>i.id)
  assert.deepEqual(shared(1),[id])
  assert.deepEqual(shared(3),[])
  // An older snapshot is still present but an intermediate reviewer no
  // longer qualifies. Earlier claims must not jump over that revision.
  books.changeState(path,db=>db.prepare(`UPDATE lg_outline_changes SET reviewer=actor WHERE token=(
    SELECT token FROM lg_outline_revisions WHERE module='core@2.state' AND revision=7)`).run())
  assert.deepEqual(get().matches.map(m=>m.position.chapter),[3])
  // The latest trade entry still cites both chapters. The filter finds
  // that coordinate, while the earlier reading above cannot use it alone.
  assert.deepEqual(shared(1),[id])
  assert.ok(shared(5).includes(id))
  assert.deepEqual(old().items,[])
})

test('a scene can compare its own participants, never the target named in a belief',()=>{
  const {path,books,person,commit}=comparisonBook()
  const state={...person,module:'core@2.state'}
  commit([{...state,operations:[{op:'create',key:'status',facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:'生死',stance:'相信',conclusion:'父亲去世了。',method:'推断'}}]}])
  function read(id,type){
    const {revision}=extractedInventory(books,path,{type}).items.find(x=>x.id===id)
    return extractionComparisons(books,path,{id,revision})
  }
  const result=read('scene:letter','scene')
  assert.equal(result.matches.length,1)
  assert.equal(result.matches[0].groups[0].slot,0)
  assert.equal(result.matches[0].groups[0].beliefs[0].method,'推断')
  assert.throws(()=>read('knowledge:death','knowledge'))
  assert.deepEqual(read('event:healing','event').matches,[])
})

test('a character record can revisit its own earlier belief without importing a later correction',()=>{
  const {path,books,batch,person,event,later,commit}=comparisonBook()
  const record={...batch.records.find(x=>x.record.id===person.id).record,
    evidence:[...later.evidence,...event.evidence,...person.evidence]}
  const previous=storyRecordHistory(path,record.id).at(-1)
  importStoryData(path,{...batch,operation:'multi-holder',run:{...batch.run,id:'multi-holder'},
    records:[{record,expected_revision:previous.revision}]})
  const state={...person,module:'core@2.state'}
  commit([{...state,operations:[{op:'create',key:'status',facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:'生死',conclusion:'父亲去世了。',method:'转述',stance:'相信'}}]}])
  commit([{...state,expected_revision:1,evidence:later.evidence,operations:[
    {op:'update',key:'status',sources:[1],structured:{conclusion:'父亲还活着。',method:'亲见'}}]}])
  const row=extractedInventory(books,path,{type:'entity',sourceStatus:'shared',chapter:1,sourceDetails:true,linkDetails:true}).items[0]
  const {id,revision}=row
  assert.equal(id,person.id)
  const read=(patch={},lookup)=>extractionComparisons(books,path,{id,revision,scope:'holder',...patch},lookup)
  const data=read()
  assert.equal(data.scope,'holder')
  assert.deepEqual(data.matches.map(m=>m.offsets),[[2],[0]])
  assert.doesNotMatch(JSON.stringify(data),/林澈|person:|document_id|version_id|sha256|quote/)
  assert.deepEqual(extractionPassages(books,path,{id,revision}).groups[0].beliefs.map(b=>b.method),['亲见'])
  const view=bookPassageRows(row,[1,2,3],data)
  assert.equal(view[0].actors[0].title,row.title)
  const {selected,other}=groupPassageRows(view,1)
  assert.deepEqual(selected[0].actors[0].beliefs.map(b=>b.conclusion),['父亲去世了。'])
  assert.doesNotMatch(JSON.stringify(selected),/亲见|还活着/)
  assert.equal(other[0].actors[0].beliefs[0].method,'亲见')
  for(const bad of [{scope:undefined},{scope:'target'},{id:'x'},{revision:previous.revision},
    {person:'person:yuan'},{chapter:1},{offset:0},{slot:0}])assert.throws(()=>read(bad))
  assert.deepEqual(read({},()=>['status']).matches,[])
  assert.equal(bookPassageRows(row,[1,2,3],{...data,scope:undefined}),undefined)
  assert.equal(bookPassageRows({...row,approval:'withdrawn'},[1,2,3],data),undefined)
  const change=groups=>({...data,matches:[{...data.matches[0],groups}]})
  const [group]=data.matches[0].groups
  assert.equal(bookPassageRows(row,[1,2,3],change([{...group,slot:1}])),undefined)
  assert.equal(bookPassageRows(row,[1,2,3],change([group,group])),undefined)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.throws(()=>read(),/Refresh/)
})

test('one holder means the explicit subject, never a relation object or a reader revelation',()=>{
  const {path,books,person,batch,commit}=comparisonBook()
  const relation=batch.records.find(x=>x.record.id==='relation:key').record
  const state={...person,module:'core@2.state',evidence:relation.evidence}
  const add=conclusion=>({op:'create',key:'letter',facet:'knowledge',sources:[1],
    structured:{target:'来信',topic:'送达',conclusion,method:'推断',stance:'相信'}})
  commit([{...state,operations:[add('信件尚未送出。')]},
    {...state,id:relation.payload.object,title:'阿远',operations:[add('信件已送出。')]}])
  const row=(type,id)=>extractedInventory(books,path,{type,sourceDetails:true,linkDetails:true}).items.find(x=>x.id===id)
  const source=row('relation',relation.id)
  const read=({id,revision})=>extractionComparisons(books,path,{id,revision,scope:'holder'})
  const value=read(source)
  const subjects=bookPassageRows(source,[2],value)[0].actors
  assert.equal(subjects.length,1)
  assert.equal(subjects[0].title,'林澈')
  assert.deepEqual(subjects[0].beliefs.map(b=>b.conclusion),['信件尚未送出。'])
  assert.equal(bookPassageRows({...source,attributes:source.attributes.filter(f=>f.id!=='subject')},[2],value),undefined)
  assert.throws(()=>read(row('revelation','revelation:alive')))
  assert.throws(()=>read(row('event','event:injury')))
  assert.throws(()=>read(row('scene','scene:letter')))
})

test('only the extraction can select a holder, cited passages and cutoff for earlier Main values',()=>{
  const {path,books,person,batch,commit,event,later}=comparisonBook()
  const death=batch.records.find(x=>x.record.id==='knowledge:death').record.evidence[0]
  const state={...person,module:'core@2.state'}
  const make=(key,sources,conclusion)=>({op:'create',facet:'knowledge',key,sources,
    structured:{target:'父亲',topic:key,stance:'相信',method:'推断',conclusion}})
  const wanted=(id,type)=>extractedInventory(books,path,{type,linkDetails:true,sourceDetails:true}).items.find(i=>i.id===id)
  const current=()=>wanted('knowledge:death','knowledge')
  assert.equal(current().canComparePassages,undefined)
  commit([{...state,evidence:[death,...person.evidence],operations:[
    make('alive',[1],'父亲已死。'),make('letter',[2],'父亲寄信。')]}])
  commit([{...state,evidence:event.evidence,expected_revision:1,operations:[
    {op:'update',key:'alive',sources:[1],structured:{conclusion:'父亲还活着。',method:'亲见'}}]}])
  const {id,revision,canComparePassages}=current()
  assert.equal(canComparePassages,true)
  const read=(args={},lookup)=>extractionPassages(books,path,{id,revision,...args},lookup)
  const result=read()
  assert.deepEqual(result.end,{chapter:1,paragraph:2})
  assert.equal(result.paragraphs,1)
  assert.deepEqual(result.shared,[result.end])
  const holder=extractionComparisons(books,path,{id,revision,scope:'holder'})
  assert.equal(bookPassageRows(current(),[1],holder)[0].actors[0].title,'林澈')
  assert.deepEqual(result.groups.map(g=>[g.title,g.beliefs.map(b=>b.conclusion)]),[['林澈',['父亲已死。']]])
  assert.doesNotMatch(JSON.stringify(result),/还活着|寄信|person:|sha256|document_id|version_id|author_note|quote/)
  assert.deepEqual(read({},scope=>{assert.equal(scope.path,path);return {keys:['alive']}}).groups,[])
  const ref=(id,type)=>({id,revision:wanted(id,type).revision})
  assert.deepEqual(read(ref('state:injured','state')).groups[0].beliefs.map(b=>b.conclusion),['父亲还活着。'])
  assert.deepEqual(read(ref('scene:letter','scene')).groups[0].beliefs.map(b=>b.conclusion),['父亲寄信。','父亲已死。'])
  assert.deepEqual(read(ref(later.id,'event')).groups,[])
  for(const bad of [{person:person.id},{chapter:5},{end:result.end},{revision:'stale'},{id:event.id},
    ref('revelation:alive','revelation')])assert.throws(()=>read(bad))
  assert.equal(wanted('revelation:alive','revelation').canComparePassages,undefined)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  assert.throws(()=>read(),/Refresh/)
  assert.equal(current().canComparePassages,undefined)
})

test('chapter comparisons keep all actors at a position and leave the other chapters in reading order',()=>{
  const rows=[1,2,2,3].map((chapter,i)=>({position:{chapter,paragraph:i+1},actors:['林澈','船夫']}))
  assert.deepEqual(groupPassageRows(rows),{selected:rows,other:[]})
  assert.deepEqual(groupPassageRows(rows,2),{selected:rows.slice(1,3),other:[rows[0],rows[3]]})
  assert.deepEqual(groupPassageRows(rows,5),{selected:[],other:rows})
})

test('shared paragraphs require the same holder and live paragraph before filtering and paging',()=>{
  const {path,batch,books,person,commit,event,later}=comparisonBook()
  const read=(options={})=>extractedInventory(books,path,{sourceStatus:'shared',mainDetails:true,sourceDetails:true,linkDetails:true,...options})
  assert.equal(read().total,0)
  const src=batch.records.find(r=>r.record.id===event.id).record
  const records=Array.from({length:10},(_,i)=>({expected_revision:null,record:{
    ...src,id:'event:visit'+i,links:[],title:'渡口'+i,evidence:[...later.evidence,...event.evidence]}}))
  importStoryData(path,{...batch,operation:'visits',run:{...batch.run,id:'visits'},records})
  const skill={...person,module:'core@2.ability',evidence:event.evidence,operations:[
    {op:'create',key:'light',facet:'skill',sources:[1],structured:{name:'聚光',performance:'映出一片亮斑。'}}]}
  commit([{...skill,id:'other:lin'}])
  assert.equal(read().total,0)
  commit([skill,event])
  const page=read({section:'plot',chapter:3,offset:8})
  assert.equal(page.total,11)
  assert.deepEqual(page.items.map(x=>x.id),['event:visit7','event:visit8','event:visit9'])
  assert.ok(page.items.every(x=>x.canComparePassages))
  assert.deepEqual(page.mainIndex.plot,{same:1,separate:10})
  assert.doesNotMatch(JSON.stringify(page),/聚光|亮斑|document_id|version_id|quote|sha256/)
  assert.equal(read({chapter:5}).total,0)
  assert.equal(read({type:'relation'}).total,0)
  assert.equal(read({mainMatch:'same'}).total,1)
  assert.equal(read({query:'渡口',type:'event'}).total,10)
  assert.equal(read({approval:'confirmed'}).total,0)
  assert.deepEqual(read({section:'people'}).items.map(i=>i.id),['state:injured'])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.equal(read({chapter:3,type:'event'}).total,1)
  books.changeState(path,db=>db.prepare('UPDATE documents SET active_version_id=NULL WHERE id=3').run())
  assert.equal(read().total,0)
})

test('a shared paragraph that survives only in an older edition requires an unbroken review chain',()=>{
  const {path,books,person,event,commit,later}=comparisonBook()
  const state={...person,module:'core@2.state'}
  const initial={op:'create',key:'boat',facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:'职业',stance:'相信',conclusion:'他是船夫。',method:'转述'}}
  const next=conclusion=>({op:'update',key:'boat',sources:[1],structured:{conclusion}})
  commit([{...state,operations:[initial]}])
  commit([{...state,expected_revision:1,evidence:event.evidence,operations:[next('他是灯塔看守。')]}])
  commit([{...state,expected_revision:2,evidence:later.evidence,operations:[next('他是医生。')]}])
  const hits=chapter=>extractedInventory(books,path,{sourceStatus:'shared',chapter}).total
  assert.deepEqual([1,3,5].map(hits),[2,2,1])
  books.changeState(path,db=>db.prepare(`UPDATE lg_outline_changes SET reviewer=actor WHERE token=(
    SELECT token FROM lg_outline_revisions WHERE module='core@2.state' AND revision=2)`).run())
  assert.deepEqual([1,3,5].map(hits),[0,0,1])
})

test('shared evidence cannot cross retirement even when a new belief reuses a key and topic',()=>{
  const {path,books,person,event,commit,later}=comparisonBook()
  const state={...person,module:'core@2.state',evidence:event.evidence}
  const create={op:'create',key:'boat',facet:'knowledge',sources:[1],
    structured:{target:'父亲',topic:'职业',stance:'相信',conclusion:'他是船夫。',method:'转述'}}
  const hits=chapter=>extractedInventory(books,path,{sourceStatus:'shared',chapter}).total
  commit([{...state,operations:[create]}])
  assert.equal(hits(3),2)
  commit([{...state,expected_revision:1,operations:[{op:'retire',key:'boat',sources:[1],reason:'旧判断已撤下。'}]}])
  assert.equal(hits(3),0)
  commit([{...state,expected_revision:2,evidence:later.evidence,operations:[create]}])
  assert.equal(hits(5),1)
  assert.equal(hits(3),0)
})

test('shared scene coordinates require a chapter that still uses the scene for its text',()=>{
  const {path,batch,books,person,commit}=comparisonBook()
  const scene={document_id:2,version_id:2,paragraph:1,quote:'另一份正文',sha256:digest('这段不是另一份正文。')}
  const record={...batch.records.find(x=>x.record.id===person.id).record,id:'person:extra',evidence:[scene]}
  importStoryData(path,{...batch,operation:'scene-proof',run:{...batch.run,id:'scene-proof'},
    coverage:[...batch.coverage,{...scene,status:'complete',note:'测试场景'}],records:[{record,expected_revision:null}]})
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='' WHERE id=1").run())
  commit([{...person,id:record.id,module:'core@2.ability',evidence:[scene],operations:[
    {op:'create',key:'lamp',facet:'skill',sources:[1],structured:{name:'点灯',performance:'点亮一盏灯。'}}]}])
  const hits=()=>extractedInventory(books,path,{sourceStatus:'shared',chapter:1}).items.map(i=>i.id)
  assert.deepEqual(hits(),[record.id])
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='另一份正文' WHERE id=1").run())
  assert.deepEqual(hits(),[])
})

test('a shared skill cites the selected actor and field, hiding later fields, same-name people and changed dependencies',()=>{
  const {path,books,person,commit,event,later}=comparisonBook()
  const skill={...person,module:'core@2.ability'}
  const create=name=>({op:'create',key:'fire',facet:'skill',sources:[1],structured:{name,performance:'擦出火花。'}})
  commit([{...skill,operations:[create('取火')]},{...skill,id:'other:lin',evidence:event.evidence,operations:[create('隐身')]}])
  commit([{...skill,expected_revision:1,evidence:event.evidence,operations:[
    {op:'update',key:'fire',sources:[1],structured:{performance:'点亮一盏灯。'}}]}])
  commit([{...skill,expected_revision:2,evidence:later.evidence,operations:[
    {op:'update',key:'fire',sources:[1],structured:{performance:'同时点亮多盏灯。',level:'熟练'}}]}])
  const entry=()=>extractedInventory(books,path,{type:'event',sourceDetails:true,linkDetails:true}).items.find(i=>i.id===event.id)
  const {id,revision}=entry()
  const read=()=>extractionPassages(books,path,{id,revision})
  const result=read()
  assert.equal(entry().canComparePassages,true)
  assert.deepEqual(result.groups[0].skills[0].fields,[{member:'performance',value:'点亮一盏灯。',sourcePositions:[{chapter:2,paragraph:1}]}])
  assert.doesNotMatch(JSON.stringify(result),/多盏|熟练|隐身|火花|quote|sha256/)
  const shared=()=>extractedInventory(books,path,{sourceStatus:'shared',type:'event',chapter:3}).total
  assert.equal(shared(),1)
  books.changeState(path,db=>db.prepare("UPDATE lg_story_data_revisions SET dependencies_json='{}' WHERE id=?").run(revision))
  assert.deepEqual(read().groups,[])
  assert.equal(shared(),0)
})

test('a shared paragraph can establish one use without bringing in unrelated earlier uses or ambiguous groups',()=>{
  const {path,books,person,commit,event}=comparisonBook()
  const common={op:'create',facet:'skill',sources:[1,2],field_sources:{name:[1],uses:[1,2]}}
  commit([{...person,module:'core@2.ability',evidence:[...person.evidence,...event.evidence],operations:[
    {...common,key:'linked',structured:{name:'引火',uses:['照明','烘干']},
      use_sources:[{label:'照明',sources:[1]},{label:'烘干',sources:[2]}]},
    {...common,key:'legacy',structured:{name:'控水',uses:['清洁','灭火']}}]}])
  const {id,revision}=extractedInventory(books,path,{type:'event'}).items.find(i=>i.id===event.id)
  const result=extractionPassages(books,path,{id,revision})
  assert.deepEqual(result.groups[0].skills.map(s=>[s.name,s.fields.map(f=>f.value)]),[['引火',[['烘干']]]])
  assert.doesNotMatch(JSON.stringify(result),/照明|控水|清洁|灭火/)
})

test('a knowledge topic stays a grouping key even when it matches a real holder ID',()=>{
  const {path,books,person}=comparisonBook()
  books.changeState(path,db=>db.prepare("UPDATE lg_story_data_revisions SET payload_json=json_set(payload_json,'$.payload.topic',?) WHERE record_id='knowledge:death'").run(person.id))
  const {id,revision}=extractedInventory(books,path,{type:'entity'}).items.find(i=>i.id===person.id)
  const item=extractedInventory(books,path,{type:'knowledge',refersTo:{id,revision}}).items.find(i=>i.id==='knowledge:death')
  assert.deepEqual(item.referenceFields,['holder'])
  const topic=item.attributes.find(f=>f.id==='topic')
  assert.equal(topic.linked,false)
  assert.equal(topic.linkStates,undefined)
  assert.deepEqual(topic.values,[person.id])
})

test('opening a passage comparison rechecks dependencies beyond the character being followed',()=>{
  const {path,books,person,event,commit}=comparisonBook()
  commit([{...person,module:'core@2.ability',evidence:event.evidence,operations:[
    {op:'create',key:'fire',facet:'skill',sources:[1],structured:{name:'取火',performance:'点亮一盏灯。'}}]}])
  const holder=extractedInventory(books,path,{type:'entity'}).items.find(i=>i.id===person.id)
  const selected=(filter={})=>extractedInventory(books,path,{type:'state',linkDetails:true,sourceDetails:true,...filter})
    .items.find(i=>i.id==='state:injured')
  const {id,revision,canComparePassages}=selected()
  const read=()=>extractionPassages(books,path,{id,revision})
  assert.equal(canComparePassages,true)
  assert.equal(read().groups.length,1)
  books.changeState(path,db=>db.prepare('UPDATE lg_story_data_revisions SET dependencies_json=json_set(dependencies_json,?,?) WHERE id=?')
    .run('$."event:injury"','stale',revision))
  assert.throws(read,/Refresh/)
  assert.equal(selected().canComparePassages,undefined)
  const byPerson=selected({refersTo:{id:holder.id,revision:holder.revision}})
  assert.equal(byPerson.linkChanged,false)
  assert.equal(byPerson.canComparePassages,undefined)
  assert.equal(selected({sourceStatus:'shared',refersTo:{id:holder.id,revision:holder.revision}}),undefined)
})

test('author extraction text is opt-in, bounded to the displayed revision and preserves two excerpts on one line',()=>{
  const {path,books,batch,person,event,later}=comparisonBook()
  const letter={...person.evidence[0],quote:'她收到父亲的来信。'}
  const first=id=>batch.records.find(x=>x.record.id===id).record.evidence[0]
  const original=batch.records.find(x=>x.record.type==='analysis').record
  const record={...original,id:'analysis:citations',evidence:[
    ...later.evidence,first('knowledge:death'),person.evidence[0],letter,event.evidence[0],first('rule:tide')]}
  importStoryData(path,{...batch,operation:'citations',run:{...batch.run,id:'citations'},records:[{record,expected_revision:null}]})
  const entry=(details=false)=>extractedInventory(books,path,{type:'analysis',sourceDetails:details}).items.find(i=>i.id===record.id)
  const {id,revision,citationCount}=entry(true)
  assert.equal(citationCount,6)
  assert.equal(entry().citationCount,undefined)
  assert.doesNotMatch(JSON.stringify(entry(true)),/她收到父亲的来信|document_id|sha256|quote/)
  const read=opts=>extractionQuotes(books,path,{id,revision,...opts})
  const page=read()
  assert.equal(page.total,6)
  assert.equal(page.limit,4)
  assert.deepEqual(page.items.map(x=>[x.chapter,x.paragraph,x.quote]),[
    [1,1,'林澈是守灯人。'],[1,1,letter.quote],[1,2,first('knowledge:death').quote],[1,3,first('rule:tide').quote]])
  assert.doesNotMatch(JSON.stringify(page),/摔伤|愈合|author_note|person:|document_id|version_id|sha256/)
  assert.deepEqual(read({offset:4}).items.map(x=>x.chapter),[2,3])
  const chapter={id:1,number:1}
  const only=read({chapter})
  assert.deepEqual(only,{...page,chapter:1,total:4,sourceTotal:6})
  assert.deepEqual(read({chapter:{id:3,number:2}}).items.map(x=>x.quote),[event.evidence[0].quote])
  for(const invalid of [1,null,{},[1,1],{id:1,number:2},{id:2,number:1},{id:1,number:'1'},
    {id:1,number:1,paragraph:2},{id:5,number:2}])assert.throws(()=>read({chapter:invalid}))
  assert.throws(()=>read({chapter,offset:4}))
  for(const opts of [{id:person.id},{revision:'stale'},{offset:1},{offset:-4},{offset:8},{offset:'0'},{paragraph:1},
    {quote:letter.quote},{document_id:1},{version_id:1},{key:'read'}])assert.throws(()=>read(opts))
  // A source on a different page also invalidates this read.
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=5").run())
  assert.throws(()=>read(),/Refresh/)
  assert.throws(()=>read({chapter}),/Refresh/)
  assert.equal(entry(true).citationCount,undefined)
})

test('a changed relationship cannot relabel a source, but the extraction still has its own text until rejected',()=>{
  const {path,books,batch}=comparisonBook()
  const current=()=>extractedInventory(books,path,{type:'knowledge',sourceDetails:true,linkDetails:true}).items.find(x=>x.id==='knowledge:death')
  const {id,revision}=current()
  const read=()=>extractionQuotes(books,path,{id,revision})
  books.changeState(path,db=>db.prepare('UPDATE lg_story_data_revisions SET dependencies_json=json_set(dependencies_json,?,?) WHERE id=?')
    .run('$."person:lin"','stale',revision))
  assert.equal(current().linkChanged,true)
  assert.equal(current().citationCount,1)
  assert.deepEqual(read().items,[{chapter:1,paragraph:2,quote:'林澈相信父亲已死'}])
  decideStoryRecord(path,{book_id:batch.book_id,id,author:'test',approval:'rejected',operation:'reject:death',
    expected_revision:revision,reason:'独立核对'})
  assert.throws(read,/Refresh/)
  assert.equal(current().citationCount,undefined)
  assert.throws(()=>extractionQuotes(books,path,{id,revision:current().revision}),/Refresh/)
})

test('a scene citation cannot become a quotation from the chapter that replaced it',()=>{
  const {path,books,batch}=comparisonBook()
  const scene={document_id:2,version_id:2,paragraph:1,quote:'另一份正文',sha256:digest('这段不是另一份正文。')}
  const record={...batch.records.find(x=>x.record.type==='analysis').record,id:'analysis:scene',evidence:[scene]}
  const result=importStoryData(path,{...batch,operation:'scene',run:{...batch.run,id:'scene'},
    coverage:[...batch.coverage,{...scene,status:'complete',note:'测试场景'}],records:[{record,expected_revision:null}]})
  const read=()=>extractionQuotes(books,path,{id:record.id,revision:result.revisions[record.id]})
  const count=()=>extractedInventory(books,path,{type:'analysis',sourceDetails:true}).items.find(i=>i.id===record.id).citationCount
  assert.equal(count(),undefined)
  assert.throws(read,/Refresh/)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='' WHERE id=1").run())
  assert.equal(count(),1)
  assert.deepEqual(read().items,[{chapter:1,scene:1,sceneParagraph:1,quote:scene.quote}])
  const selected=id=>extractionQuotes(books,path,{id:record.id,revision:result.revisions[record.id],chapter:{id,number:1}})
  assert.deepEqual(selected(1).items,read().items)
  assert.throws(()=>selected(2),/chapter/)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='另一份正文' WHERE id=1").run())
  assert.throws(read,/Refresh/)
})

test('deep unfiltered pages decode only the visible payloads, including when the final page has one record',()=>{
  const {path,books}=comparisonBook()
  const {total}=extractedInventory(books,path)
  assert.ok(total>8)
  const reads=new Set()
  // Observe actual SQLite reads, without coupling the test to wall time
  // or the spelling of the page query. The final world rule has no links.
  const trace={readState:(p,fn)=>books.changeState(p,db=>{
    db.function('observe_payload',(id,body)=>{reads.add(id);return body})
    const columns=db.prepare('PRAGMA table_info(lg_story_data_revisions)').all().map(({name})=>
      name==='payload_json'?'observe_payload(id,payload_json) AS payload_json':name)
    db.exec('CREATE TEMP VIEW lg_story_data_revisions AS SELECT '+columns.join(',')+' FROM main.lg_story_data_revisions')
    return fn(db)
  })}
  const last=extractedInventory(trace,path,{offset:total-1,sourceDetails:true,linkDetails:true})
  assert.equal(last.items[0].type,'world_rule')
  assert.equal(last.total,total)
  assert.deepEqual([...reads],[last.items[0].revision])
  reads.clear()
  assert.deepEqual(extractedInventory(trace,path,{offset:total+5}).items,[])
  assert.equal(reads.size,0)
})

test('a paged comparison applies chapter, query and target filters before resolving the chosen link',()=>{
  const {books,path,person}=comparisonBook()
  const ref=extractedInventory(books,path,{type:'entity'}).items.find(i=>i.id===person.id)
  const options={refersTo:{id:ref.id,revision:ref.revision},mainDetails:true,linkDetails:true,sourceDetails:true,
    mainMatch:'plot.separate',type:'event',query:'林澈',chapter:3}
  const page=extractedInventory(books,path,options)
  assert.deepEqual(page.items.map(r=>r.id),['event:injury'])
  assert.equal(page.items[0].linkChanged,false)
  assert.deepEqual(page.items[0].referenceFields,['actors'])
  const end=extractedInventory(books,path,{...options,offset:1})
  assert.deepEqual(end,{...page,items:[],offset:1})
})

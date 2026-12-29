import test from 'node:test'
import {skillSnapshot} from '../src/skill-proof.js'
import {locateSummaries,summaryDirectory} from '../src/summary-locator.js'
import {summaryRequest,extraChapters} from '../src/summary-member.js'
import {normalizeSummary} from '../src/summary-record.js'
import assert from 'node:assert/strict'
import {readBook} from '../../lg-books/src/read.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {prepareSource,verifySource} from '../src/context.js'
import {locateOutline} from '../src/outline-locator.js'
import {locateBelief,checkSelection,priorChapters} from '../src/outline-lookup.js'
import {passages} from '../src/outline-passages.js'
import {proposeSummary,priorSummary} from '../src/outline.js'
import {beliefCitations} from '../src/outline-sync.js'
import {auditPlan} from '../src/outline-audit.js'
import {analysisBinding,chapterIndex} from '../src/manuscript.js'
import {sceneBook} from './scene-source-fixture.mjs'

function lookup({books,path},name='林澈',through_chapter=2){
  const brief='截至第'+through_chapter+'章，梳理'+name+'对父亲的认知变化，更新到人物档案。'
  const agent={id:'main',session:{snapshotEvents:()=>[{type:'user/message',
    data:{id:'turn',source:{kind:'user'},content:[{type:'text',text:brief}]}}]}}
  return {agent,...locateBelief(books,path,agent,{name,through_chapter,subject:'父亲'})}
}
const freeze=({books,path},selection,chapters=[2],prior=[])=>prepareSource(books,path,
  {...selection,chapters},{...selection.author_request,selection_id:'selected'},undefined,prior)

test('the active chapter wins, and an equally named person in a later scene stays beyond the cutoff',()=>{
  const book=sceneBook({twin:true})
  const {selection}=lookup(book,'林澈',1)
  assert.equal(selection.outline_target.id,'person:lin')
  assert.deepEqual(freeze(book,selection,[1]).chapters[0].paragraphs,['林澈关上灯。海风停了。'])
  assert.equal(lookup(book,'船工',1).status,'unmatched')
  assert.throws(()=>freeze(book,selection,[2]))
})

test('Story Data distinguishes identical first lines in two different scenes',()=>{
  const {books,path,waves}=sceneBook(),outline=createOutline(books)
  const item={section:'plot',id:'plot:tide',module:'core@1.summary',title:'涨潮',expected_revision:0,
    text:'两处都在涨潮。',links:[],basis:'text',evidence:waves}
  const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'涨潮',changes:[item]},'writer')
  outline.review(path,token,{decision:'approved',reason:'两处均有原句'},'reviewer')
  outline.commit(path,token)
  assert.deepEqual(outline.main(path,{section:'plot'}).items[0].sourcePositions,[
    {chapter:2,scene:1,sceneParagraph:1},{chapter:2,scene:2,sceneParagraph:1}])
})

test('a scene-backed namesake blocks automatic registration, but its unique alias still binds the right dossier',()=>{
  const book=sceneBook({twin:true})
  const shared=lookup(book)
  assert.equal(shared.status,'ambiguous')
  assert.equal(shared.can_commit,false)
  const {selection}=lookup(book,'船工')
  assert.equal(selection.outline_target.id,'person:boat')
  assert.deepEqual(selection.positions,[2])
  assert.deepEqual(selection.unavailable,[])
})

test('scene parts preserve chapter ordinals, skip candidate and archived prose and count non-empty lines once',()=>{
  const book=sceneBook()
  const {books,path}=book
  assert.equal(readBook(path).chapters[1].source,'scenes')
  const hits=locateOutline(books,path,{name:'林澈',subject:'父亲'})
  assert.deepEqual(hits.chapters,[1,2])
  assert.deepEqual(hits.unavailable_chapters,[3])
  assert.deepEqual(hits.hits.map(h=>h.count),[1,1])
  const source=freeze(book,lookup(book).selection)
  assert.deepEqual([...passages(source)].map(([k,v])=>[k,v.quote]),[
    ['c2p1','潮水上涨。'],['c2p2','西港封锁，货船禁航。'],['c2p3','潮水上涨。'],['c2p4',book.boat.quote]])
  assert.ok(verifySource(books,source))
})

test('changing even a non-matching scene invalidates both the selection and the frozen source',()=>{
  for(const sql of ['UPDATE documents SET sequence=6 WHERE id=9',"UPDATE documents SET state='archived' WHERE id=9",
    'UPDATE documents SET parent_id=5 WHERE id=9','UPDATE documents SET active_version_id=90 WHERE id=9']){
    const book=sceneBook()
    const {agent,selection}=lookup(book)
    const source=freeze(book,selection)
    checkSelection(book.books,book.path,agent,selection,true)
    assert.ok(verifySource(book.books,source))
    book.edit(sql)
    assert.throws(()=>checkSelection(book.books,book.path,agent,selection,true),sql)
    assert.throws(()=>verifySource(book.books,source),sql)
  }
})

test('chapter cite c2p4 commits local scene paragraph 2 and returns to the same chapter paragraph on a later review',()=>{
  const book=sceneBook(),{path,books,boat}=book
  const {selection}=lookup(book)
  const {id,module}=selection.outline_target
  const outline=createOutline(books),source=freeze(book,selection)
  const task={child:'writer',outline_priors:{[id+'/'+module]:0}}
  const structured={target:'父亲',topic:'父亲是否健在',conclusion:'父亲还活着',stance:'相信',method:'亲见'}
  const change={operations:[{op:'create',key:'alive',facet:'knowledge',structured,sources:[1]}],
    evidence:[{chapter:2,paragraph:4,quote:boat.quote}]}
  const {token}=proposeSummary(outline,books,source,task,{beat:'重逢',changes:[change]})
  outline.review(path,token,{decision:'approved',reason:'核对了原文'},'reviewer')
  outline.commit(path,token)
  const {item}=priorSummary(outline,source,id,module)
  assert.deepEqual(item.evidence,[boat])
  assert.deepEqual(priorChapters(books,selection,item),[2])
  assert.throws(()=>freeze(book,selection,[1],[{...boat,paragraph:4}]))
  const recheck=freeze(book,selection,[1],item.evidence)
  assert.deepEqual([...passages(recheck).keys()],['c1p1'])
  assert.deepEqual(beliefCitations(recheck,item,item.entries[0]),[{chapter:2,paragraph:4}])
  assert.deepEqual(auditPlan({item,revision:1},recheck).checks[0].proof,[{chapter:2,paragraph:4,quote:boat.quote}])
  assert.deepEqual(recheck.chapters.find(c=>c.evidence_only).paragraphs.filter(Boolean),[boat.quote])
  assert.ok(verifySource(books,recheck))
})

test('the reader and Main follow the agent cutoff when document and version states differ',()=>{
  const {books,path,waves,edit}=sceneBook()
  const outline=createOutline(books)
  const {token}=outline.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'潮水',
    changes:[{section:'plot',id:'plot:tide',module:'core@1.summary',title:'涨潮',expected_revision:0,
      text:'两处涨潮。',links:[],basis:'text',evidence:waves}]},'analysis')
  outline.review(path,token,{decision:'approved',reason:'核对两处引文'},'review')
  outline.commit(path,token)
  const check=(chapter)=>{
    const visible=readBook(path).chapters
    assert.equal(visible[chapter-1].id,3)
    const index=books.readState(path,db=>chapterIndex(db,chapter))
    assert.equal(index.cutoff,chapter)
    assert.deepEqual([...index.chapters.keys()],visible.slice(0,chapter).map(c=>c.id))
    const found=locateOutline(books,path,{name:'船工林澈'})
    assert.deepEqual(found.chapters,[chapter])
    assert.deepEqual(outline.main(path).items[0].sourcePositions,[
      {chapter,scene:1,sceneParagraph:1},{chapter,scene:2,sceneParagraph:1}])
  }
  edit("UPDATE documents SET sequence=1 WHERE id=10")
  edit("UPDATE document_versions SET state='draft' WHERE id=10")
  check(2)
  edit("UPDATE documents SET state='candidate' WHERE id=1")
  check(1)
  edit("UPDATE documents SET state='draft' WHERE id=1")
  edit("UPDATE document_versions SET state='candidate' WHERE id=1")
  check(2)
})

test('a null sequence at the end cannot move a later identity or passage before the cutoff',()=>{
  const book=sceneBook({twin:true})
  book.edit('UPDATE documents SET sequence=NULL WHERE id=1')
  assert.deepEqual(readBook(book.path).chapters.map(c=>c.id),[3,5,1])
  const {selection}=lookup(book,'船工',1)
  assert.equal(selection?.outline_target.id,'person:boat')
  assert.deepEqual(selection.positions,[1])
  const source=freeze(book,selection,[1])
  assert.equal(source.chapters[0].document_id,3)
  assert.doesNotMatch(JSON.stringify(source),/关上灯/)
  assert.equal(lookup(book,'守灯人',1).status,'unmatched')
})

test('separate scene anchors survive plot and environment review, lookup and omitted-source checks',()=>{
  for(const section of ['plot','world']){
    const {books,path,waves}=sceneBook()
    const outline=createOutline(books),title='港口涨潮',query={name:title,section,through_chapter:2}
    const id=summaryDirectory(books,path,query,true).opening_id
    assert.ok(id)
    const src=prepareSource(books,path,{brief:'核对港口涨潮。',chapters:[2],through_chapter:2},{lookup:query},{id,title,section})
    const evidence=['c2p1','c2p3'].map(at=>({at,quote:'潮水上涨。'}))
    const entry={beat:'涨潮',comparison:'两处均有明文。',decision:'create',text:'港口潮水上涨。',basis:'text',evidence}
    const read=()=>priorSummary(outline,src,id,'core@1.summary')
    const {token}=proposeSummary(outline,books,src,{child:'writer',outline_priors:{[id]:0}},normalizeSummary(entry,src,read()))
    outline.review(path,token,{decision:'approved',reason:'原文可核。'},'reader')
    outline.commit(path,token)
    const prior=read()
    assert.deepEqual(prior.item.evidence,waves)
    assert.deepEqual(locateSummaries(books,path,query).matches.map(m=>[m.id,m.chapters]),[[id,[2]]])
    const step=summaryRequest({request:{tools:[{name:'lg_outline_propose'}]},source:src,prior,task:{outline_action:'propose'}})
    const body=JSON.parse(step.messages[0].content[0].text)
    assert.deepEqual(body.current.evidence,evidence)
    assert.throws(()=>normalizeSummary({...entry,decision:'update',evidence:[evidence[0]]},src,prior),/遗漏旧引文 2/)
    assert.deepEqual(extraChapters(src,prior,{changes:[{after:prior.item}]}),[])
  }
})

test('skill fields in a later scene use local proof on disk and continuous paragraph numbers for review',()=>{
  const {books,path,edit}=sceneBook()
  edit("UPDATE document_versions SET content='潮水上涨。'||char(10)||'林澈熟练地辨认潮高。' WHERE id=40")
  const outline=createOutline(books),id='person:lin',module='core@2.ability'
  const target={id,module,title:'林澈',skill:'辨认潮高'}
  const source=prepareSource(books,path,{brief:'核实辨认潮高。',chapters:[2],through_chapter:2,outline_target:target},
    {selection_id:'selected'})
  const task={child:'writer',outline_priors:{[id+'/'+module]:0}}
  const structured={name:'辨认潮高',level:'熟练'}
  const change={operations:[{op:'create',key:'tide',facet:'skill',structured,sources:[1]}],
    evidence:[{chapter:2,paragraph:4,quote:'林澈熟练地辨认潮高。'}]}
  const {token}=proposeSummary(outline,books,source,task,{beat:'涨潮',changes:[change]})
  outline.review(path,token,{items:[{ref:'r1',decision:'approved',reason:'已核对。'}]},'reviewer')
  outline.commit(path,token)
  const {item}=priorSummary(outline,source,id,module)
  assert.deepEqual(item.evidence.map(e=>[e.document_id,e.version_id,e.paragraph]),[[4,40,2]])
  const [value]=skillSnapshot(source,item)
  assert.deepEqual(value.fieldEvidence.level,[{chapter:2,paragraph:4}])
  assert.equal(auditPlan({item,revision:1},source).checks[0].proof[0].paragraph,4)
})

test('an analysis retains its chapter coordinate and binds the physical scene and local line',()=>{
  const book=sceneBook()
  const [,scene]=freeze(book,lookup(book).selection,[1,2]).chapters
  const citation={chapter:2,paragraph:4,quote:book.boat.quote}
  const binding=analysisBinding(scene,citation)
  assert.deepEqual(binding,{...citation,chapter_paragraph:4,paragraph:2,document_id:4,version_id:40,sha256:scene.scenes[1].sha256})
  assert.equal(citation.paragraph,4)
  assert.throws(()=>analysisBinding(scene,{...citation,paragraph:5}))
  const [own]=freeze(book,lookup(book).selection,[1]).chapters
  const direct={chapter:1,paragraph:1,quote:'林澈关上灯'}
  assert.deepEqual(analysisBinding(own,direct),{...direct,document_id:1,version_id:1,sha256:own.sha256})
})

test('a scene-only mention is counted across from a subject in another scene, and blank scenes stay missing',()=>{
  const {path,books,edit}=sceneBook()
  const locate=()=>locateOutline(books,path,{name:'林澈',subject:'西港'})
  assert.deepEqual(locate().hits[1],{chapter:2,count:1,subject_count:1,same_paragraphs:0,paragraph_gap:2})
  edit("UPDATE document_versions SET content='　'||char(10) WHERE id=40")
  assert.deepEqual(locate().unavailable_chapters,[3])
  assert.deepEqual(locate().chapters,[1])
  edit("UPDATE document_versions SET content=char(65279) WHERE id=9")
  assert.deepEqual(locate().unavailable_chapters,[2,3])
})

test('an author can compare a disputed global paragraph with the exact reviewed scene, until that layout changes',async t=>{
  const {runOutlineCase}=await import('./outline-host.mjs')
  const {TeamStore}=await import('../src/store.js')
  const {reviewPassages}=await import('../../lg-storydata/src/review-passages.js')
  const {realpathSync,mkdtempSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const book=sceneBook(),path=realpathSync(book.path),state=mkdtempSync(join(tmpdir(),'lg-scene-check-'))
  const first={claim:'父亲还活着',method:'亲见',stance:'相信',cite:'c2p4'}
  const other={claim:'父亲从未离开这里',method:'推断',stance:'相信',cite:'c2p4'}
  const run=await runOutlineCase({path,state,lookup:{name:'林澈',subject:'父亲',through_chapter:2},
    brief:'截至第2章，梳理林澈对父亲的认知变化，更新到人物档案。',replay:true,sync(step,data,task){
      if(step==='lg-team-belief-discover')return {previous:[],premise:first}
      if(step==='lg-team-belief-propose')return {changes:{f1:task.outline_round?
        {op:'defer',reason:'无法判断离开的经过'}:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
      if(step==='lg-team-belief-review')return task.outline_round?
        {previous:[{ref:'p1',action:'keep',reason:'健在'}]}:{previous:[],premise:first,inference:other}
      const missing={match:'missing',reason:'需要另行复核'}
      if(task.outline_round)return {items:{},coverage:{f1:missing}}
      return {items:{r1:{decision:'approved',reason:'当面看见'}},coverage:{f1:{match:'r1',reason:'同一判断'},f2:missing}}
    }})
  const [receipt,again]=run.receipts
  assert.equal(receipt?.status,'partial',JSON.stringify(run.errors))
  assert.deepEqual(receipt,again)
  assert.equal(receipt.current_count,1)
  const {key}=receipt.current[0]
  const store=new TeamStore(state)
  t.after(()=>store.close())
  const options={id:'person:lin',key,revision:1,positions:[[2,4,1,0]]}
  const read=()=>reviewPassages(book.books,path,options,scope=>store.beliefReview(scope))
  const checkpoint=store.tasks().find(t=>t.series_receipt)
  const [[window,chapter,stamp]]=checkpoint.series_scene_checks
  assert.match(stamp,/^[a-f0-9]{64}$/u)
  assert.doesNotMatch(JSON.stringify(receipt),new RegExp(stamp+'|series_scene_checks'))
  for(const checks of [undefined,'bad',[[window+1,chapter,stamp]],[[window,chapter,'a'.repeat(64)]],
    [checkpoint.series_scene_checks[0],checkpoint.series_scene_checks[0]]]){
    store.update(checkpoint.id,{series_scene_checks:checks})
    assert.deepEqual(read().groups,[])
  }
  store.update(checkpoint.id,{series_scene_checks:checkpoint.series_scene_checks})
  const [group]=read().groups
  assert.ok(group,'the committed belief should share the contested passage')
  assert.deepEqual([group.chapter,group.paragraph,group.scene,group.sceneParagraph],[2,4,2,2])
  assert.deepEqual(group.items.map(i=>[i.conclusion,i.quote]),[[first.claim,book.boat.quote]])
  assert.doesNotMatch(JSON.stringify(group),/从未离开|西港|sha256|stamps|document_id|version_id/)
  for(const [change,restore] of [
    ['UPDATE documents SET sequence=8 WHERE id=9','UPDATE documents SET sequence=2 WHERE id=9'],
    ['UPDATE documents SET active_version_id=90 WHERE id=9','UPDATE documents SET active_version_id=9 WHERE id=9'],
    ["UPDATE documents SET state='archived' WHERE id=9","UPDATE documents SET state='draft' WHERE id=9"],
    ["UPDATE document_versions SET content=content||'补' WHERE id=9","UPDATE document_versions SET content=substr(content,1,length(content)-1) WHERE id=9"]
  ]){
    book.edit(change)
    assert.deepEqual(read().groups,[])
    book.edit(restore)
    assert.deepEqual(read().groups,[group])
  }
})

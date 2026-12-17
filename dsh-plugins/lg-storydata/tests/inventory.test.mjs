import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readBook} from '../../lg-books/src/read.js'
import {digest} from '../src/contracts.js'
import {createOutline} from '../src/service.js'
import {bookInventory,chapterInventory,overview} from '../src/inventory.js'
import {extractedInventory} from '../src/extraction-index.js'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {readStoryOverview} from '../../lg-books/src/story-data/read-model.js'
import {importStoryData,decideStoryRecord} from '../../lg-books/src/story-data/store.js'

const api={snapshot:readBook,readState:(path,fn)=>accessState(path,false,fn)}

test('book details return metadata only, with empty links before any extraction',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-storydata-empty-'))
  createBook(path).db.close()
  const view=chapterInventory(api,path,{details:true})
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

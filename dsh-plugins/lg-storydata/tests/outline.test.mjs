import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {Context} from '@deepseek-ai/cordis'
import * as books from '../../lg-books/index.js'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {digest} from '../src/contracts.js'
import {mainQuotes} from '../src/main-quotes.js'
import {summaryChange} from '../src/summary-revision.js'
import {bookInventory} from '../src/inventory.js'
import * as outline from '../index.js'

const evidence = {document_id:1,version_id:1,sha256:digest('林澈关上灯。海风停了。'),paragraph:1,quote:'林澈关上灯。'}
const person = {id:'lin',section:'people',title:'林澈',module:'core@1.summary',expected_revision:0,text:'已关灯。',basis:'text',links:['light'],evidence:[evidence]}
const plot = {...person,id:'light',title:'熄灯',section:'plot',text:'灯已熄灭。',links:[]}
const world = {...plot,id:'wind',section:'world',title:'海风',text:'风已停。',evidence:[{...evidence,quote:'海风停了。'}]}
const change = (...changes)=>({schema:'lg.outline.change.v1',book_id:'test-book',beat:'关灯之后',changes})
async function host(t,services={}) {
  const path = realpathSync(mkdtempSync(join(tmpdir(),'lg-outline-')))
  createBook(path).db.close()
  const ctx = new Context(), routes = new Map()
  t.after(()=>ctx.fiber.dispose())
  await ctx.plugin(c=>{
    for(const [id,service] of Object.entries(services))c.provide(id,service)
    c.provide('configEditor',{edit(){throw Error('unexpected config write')}})
    c.provide('connection',{fetch:{register(route){routes.set(route.path,route);return ()=>routes.delete(route.path)}}})
  })
  await ctx.plugin(books,{projects:[path]})
  const mount = ()=>ctx.plugin(outline)
  const fiber = mount(); await fiber
  const call = async body=>(await routes.get('/api/lg/outline').fetch(new Request('http://localhost/api/lg/outline',
    {method:'POST',body:JSON.stringify({action:'main',path,...body})}))).json()
  return {path,api:ctx.literaryOutline,books:ctx.literaryBooks,ctx,call,routes,fiber,mount}
}
function approved(api,path,batch) {
  const {token} = api.propose(path,batch,'analyst')
  api.review(path,token,{decision:'approved',reason:'逐项核对了依据和旧档。'},'reviewer')
  return token
}

test('registered host: independent review, atomic cross-section Main, restart, source history and no Canon writes',async t=>{
  const {api,path,books,ctx,call,routes,fiber,mount} = await host(t)
  const initial = books.snapshot(path)
  const storageRoute=routes.get('/api/lg/storydata')
  const measured=await (await storageRoute.fetch(new Request('http://localhost/api/lg/storydata',{
    method:'POST',body:JSON.stringify({action:'storage'})
  }))).json()
  assert.equal(measured.value.version,'lg.storydata.space.v1')
  assert.equal(measured.value.bookCount,1)
  assert.equal(measured.value.history.chapter[0].position,3)
  assert.equal((await call({})).value.total,0)
  assert.equal(books.readState(path,db=>db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'lg_outline_%'").get().n),0)
  const batch = change(person,plot,world)
  const {token} = api.propose(path,batch,'analyst')
  assert.equal(api.inspect(path,token).changes[0].before,null)
  assert.equal(api.main(path).total,0)
  assert.throws(()=>api.commit(path,token),/尚未通过/)
  assert.throws(()=>api.review(path,token,{decision:'approved',reason:'ok'},'analyst'),/独立/)
  assert.equal(approved(api,path,batch),token)
  assert.equal(api.main(path).total,0)
  assert.deepEqual(api.commit(path,token),api.commit(path,token))
  assert.equal(api.propose(path,batch,'analyst').status,'committed')
  const {items} = (await call({options:{section:'people'}})).value
  assert.deepEqual(items[0].links,['light'])
  assert.deepEqual(items[0].related,[{id:'light',title:'熄灯'}])
  assert.equal((await call({options:{audience:'character'}})).ok,false)
  assert.equal(items[0].freshness,'current')
  assert.equal(items[0].evidence,undefined)
  assert.equal(items[0].sourcePositions,undefined)
  const directory=await call({options:{section:'people',directory_only:true}})
  assert.deepEqual(directory.value.items,[{id:'lin',title:'林澈',modules:['core@1.summary']}])
  const detail=await call({options:{section:'people',id:'lin',other_modules:'extensions'}})
  assert.deepEqual(detail.value.items[0].sourcePositions,[{chapter:1,paragraph:1}])
  assert.equal(detail.value.items[0].evidence,undefined)
  for(const section of ['plot','world']){
    const [summary]=(await call({options:{section}})).value.items
    assert.deepEqual(summary.sourcePositions,[{chapter:1,paragraph:1}])
    assert.equal(summary.evidence,undefined)
    assert.equal(JSON.stringify(summary).includes('version_id'),false)
  }
  assert.equal(items[0].standing,'reviewed_summary')
  const next = {...person,expected_revision:1,text:'关灯后留在码头。',basis:'inference'}
  const update = approved(api,path,change(next))
  assert.equal(api.inspect(path,update).changes[0].before.text,person.text)
  api.commit(path,update)
  await fiber.dispose()
  assert.equal(routes.has('/api/lg/outline'),false)
  await mount()
  assert.equal((await call({})).value.total,3)
  const history = ctx.literaryOutline.history(path,{id:'lin',module:person.module})
  assert.deepEqual(history.map(r=>r.revision),[2,1])
  assert.deepEqual(history[1].item.evidence,[evidence])
  assert.equal(history[0].reviewer,'reviewer')
  assert.equal(books.snapshot(path).revision,initial.revision)
  assert.deepEqual(books.snapshot(path).counts,initial.counts)
  assert.equal((await call({action:'commit',token})).ok,false)
  assert.equal((await call({path:tmpdir()})).ok,false)
})

test('a linked target going stale never marks its still-current referring record stale',async t=>{
  const {api,path,books}=await host(t)
  const scene={...world,evidence:[{document_id:4,version_id:4,sha256:digest('潮水上涨，她没有回头。'),paragraph:1,quote:'潮水上涨'}]}
  const token=approved(api,path,change(scene,{...plot,links:[scene.id]}))
  api.commit(path,token)
  const ref=()=>api.main(path,{section:'plot'}).items[0]
  assert.deepEqual(ref().related,[{id:scene.id,title:scene.title}])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=4").run())
  assert.equal(ref().freshness,'current')
  assert.deepEqual(ref().related,[{id:scene.id,title:scene.title,freshness:'stale'}])
})

test('stale candidates cannot partially advance a joint change; a stale source can be rebound',async t=>{
  const {api,path,books} = await host(t)
  const token = approved(api,path,change(person,plot))
  api.commit(path,approved(api,path,change({...plot,text:'暂时熄灯。'})))
  assert.throws(()=>api.commit(path,token),/版本已变化/)
  assert.equal(api.main(path,{section:'people'}).total,0)
  const update = approved(api,path,change({...plot,expected_revision:1}))
  const revisedText = '林澈关上灯。雾升起来。'
  const version = books.changeState(path,db=>{
    const id = Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES(1,3,'draft',?,'fixture','now')").run(revisedText).lastInsertRowid)
    db.prepare('UPDATE documents SET active_version_id=? WHERE id=1').run(id)
    return id
  })
  assert.throws(()=>api.commit(path,update),/原文依据/)
  assert.equal(api.main(path).items[0].freshness,'stale')
  const refreshed = {...plot,text:'暂时熄灯。',expected_revision:1,evidence:[{...evidence,version_id:version,sha256:digest(revisedText)}]}
  api.commit(path,approved(api,path,change(refreshed)))
  assert.equal(api.main(path).items[0].freshness,'current')
  assert.deepEqual(api.history(path,{id:'light',module:plot.module}).map(r=>r.item.evidence[0].version_id),[version,1])
})

test('empty or identical proposals leave new and older book storage alone',async t=>{
  const {api,books,path}=await host(t)
  const tables=()=>books.readState(path,db=>db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'lg_outline_%'").get().n)
  const propose=(...items)=>api.propose(path,change(...items),'analyst')
  assert.throws(()=>api.propose(path,{...change(),book_id:'different'},'analyst'),/作品标识/)
  assert.throws(()=>api.propose(path,change(),''))
  assert.deepEqual(propose(),{status:'no_change',token:null})
  assert.equal(tables(),0)

  // Reproduce the four original tables, with an existing approved summary.
  const schema=readFileSync(new URL('../src/schema.sql',import.meta.url),'utf8')
  books.changeState(path,db=>{
    for(const statement of schema.split(';')){
      if(/CREATE TABLE IF NOT EXISTS lg_outline_(?:packs|changes|revisions|heads)\s/u.test(statement))db.exec(statement)
    }
    db.prepare("INSERT INTO lg_outline_changes(token,actor,payload,status,reviewer) VALUES('first','a','{}','committed','b')").run()
    db.prepare("INSERT INTO lg_outline_revisions(id,module,revision,section,token,item) VALUES(?,?,1,'plot','first',?)")
      .run(plot.id,plot.module,JSON.stringify(plot))
    db.prepare("INSERT INTO lg_outline_heads(id,module,revision) VALUES(?,?,1)").run(plot.id,plot.module)
  })
  assert.equal(tables(),4)
  const dbPath=join(path,'.literarygiant','story.sqlite3')
  const before=readFileSync(dbPath)
  assert.equal(propose().status,'no_change')
  assert.equal(propose({...plot,expected_revision:1}).status,'no_change')
  assert.throws(()=>propose(plot),/版本/)
  assert.deepEqual(readFileSync(dbPath),before)
  const next=change({...plot,expected_revision:1,text:'林澈已关灯。'})
  api.commit(path,approved(api,path,next))
  assert.ok(tables()>4)
  assert.equal(api.history(path,{id:plot.id,module:plot.module}).length,2)
})

test('selection rejects bad references, fake evidence and invalid schema; rejection and no-change do not grow Main',async t=>{
  const {api,path} = await host(t)
  const propose = (...items)=>api.propose(path,change(...items),'analyst')
  assert.throws(()=>propose(person),/关联目标/)
  assert.throws(()=>propose(plot,plot),/重复/)
  assert.throws(()=>propose({...world,basis:'author'}),/协议/)
  assert.throws(()=>propose({...world,evidence:[{...evidence,quote:'暴雨'}]}),/依据/)
  assert.throws(()=>propose({...world,evidence:[{...evidence,version_id:8}]}),/依据/)
  assert.throws(()=>api.propose(path,{...change(plot),book_id:'other'},'analyst'),/作品标识/)
  assert.equal(propose().status,'no_change')
  const {token} = propose(world)
  api.review(path,token,{decision:'rejected',reason:'本次海风没有长期影响。'},'reviewer')
  assert.throws(()=>api.commit(path,token),/未通过/)
  assert.equal(api.inspect(path,token).status,'rejected')
  api.commit(path,approved(api,path,change(plot)))
  assert.equal(propose({...plot,expected_revision:1}).status,'no_change')
  assert.equal(api.history(path,{id:'light',module:plot.module}).length,1)
})

test('book-specific modules are pinned and restricted to declared sections',async t=>{
  const {api,path} = await host(t)
  const other = await host(t), spec = {id:'example',version:1,modules:{note:['people']}}
  const entry = {...person,module:'example@1.note',links:[]}
  assert.throws(()=>api.propose(path,change(entry),'a'),/未.*启用/)
  api.enablePack(path,spec)
  assert.deepEqual(api.packs(path)[1],spec)
  assert.deepEqual(other.api.packs(other.path).map(p=>p.id),['core'])
  assert.throws(()=>api.enablePack(path,{...spec,version:2}),/固定/)
  assert.throws(()=>api.propose(path,change({...entry,section:'world'}),'a'),/启用/)
  api.commit(path,approved(api,path,change(entry)))
  assert.equal(api.main(path,{id:'lin'}).items[0].module,'example@1.note')
})

test('final manuscript versions remain valid evidence, archived documents mark their summaries stale',async t=>{
  const {api,path,books} = await host(t)
  books.changeState(path,db=>{
    db.prepare("UPDATE documents SET state='final' WHERE id=1").run()
    db.prepare("UPDATE document_versions SET state='final' WHERE id=1").run()
  })
  api.commit(path,approved(api,path,change(world)))
  assert.equal(api.main(path).items[0].freshness,'current')
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  assert.equal(api.main(path).items[0].freshness,'stale')
  assert.equal(api.main(path).items[0].sourcePositions,undefined)
})

test('local importer and plugin route share a persisted review across processes',async t=>{
  const {path,call} = await host(t)
  const script = fileURLToPath(new URL('../../scripts/outline.mjs',import.meta.url))
  const run = (action,args=[],data)=>JSON.parse(execFileSync(process.execPath,[script,action,path,...args],{encoding:'utf8',input:data && JSON.stringify(data)}))
  const {token} = run('propose',['analysis-run'],change(person,plot))
  assert.equal(run('inspect',[token]).changes.length,2)
  run('review',[token,'review-run'],{decision:'approved',reason:'两处依据与关联均已核对。'})
  run('commit',[token])
  assert.equal((await call({options:{section:'plot'}})).value.items[0].title,'熄灯')
  assert.equal(run('history',['lin',person.module])[0].token,token)
})


test('character view keeps ordered facets and reviewed entry changes independently of legacy summaries',async t=>{
  const {api,path,call}=await host(t)
  const groups=(await call({action:'character',options:{id:'lin'}})).value.groups
  assert.equal(groups.length,8)
  assert.equal(groups.flatMap(g=>g.facets).length,40)
  assert.ok(groups.every(g=>g.item===null))
  const item={...person,module:'core@1.milestones',entries:[{
    key:'first-light',facet:'role',value:'关灯的人。',tags:['行动者'],nature:'observation',scope:'关灯当场',sources:[1],event_id:'light'
  }]}
  for (const changes of [
    [{...item,entries:undefined},plot],
    [{...item,entries:[{...item.entries[0],sources:[2]}]},plot],
    [{...item,entries:[{...item.entries[0],facet:'mastery'}]},plot],
    [{...item,entries:[{...item.entries[0],event_id:'wind'}]},plot],
    [item,{...plot,section:'world'}]
  ]) assert.throws(()=>api.propose(path,change(...changes),'a'))
  api.commit(path,approved(api,path,change(person,item,plot)))
  const read=()=>api.character(path,{id:'lin'}).groups.at(-1).item
  assert.equal(read().related[0].id,'light')
  assert.equal(read().entries[0].sources,undefined)
  assert.equal(read().freshness,'current')
  const next={...item,expected_revision:1,entries:[{...item.entries[0],tags:['决策者']}]}
  api.commit(path,approved(api,path,change(next)))
  assert.equal(read().revision,2)
  assert.deepEqual(read().entries[0].tags,['决策者'])
  assert.equal(api.propose(path,change({...next,expected_revision:2}),'a').status,'no_change')
  assert.deepEqual(api.main(path,{section:'people',id:'lin',other_modules:true}).items.map(x=>x.module),[person.module])
  assert.deepEqual(api.history(path,{id:'lin',module:item.module})[1].item.entries[0].sources,[1])
  assert.equal((await call({action:'character',options:{id:'lin',audience:'character'}})).ok,false)
})

test('the author relation filter excludes unrelated records and never revives legacy bonds after a v2 registration',async t=>{
 const {api,path,call}=await host(t)
 const legacy={...person,links:[],module:'core@1.relationships',entries:[{
  key:'old',facet:'duty',target:'阿远',value:'同行',direction:'mutual',visibility:'unknown',tags:[],nature:'observation',scope:'当前',sources:[1]}]}
 const current={...person,links:[],module:'core@2.relation',entries:[{
  key:'bond',facet:'bond',structured:{target:'阿远',kind:'朋友',attitude:'信任',scope:'摆渡时'},scope:'第一章',sources:[1]}]}
 const options={section:'people',relations_only:true}
 api.commit(path,approved(api,path,change(legacy,plot)))
 assert.deepEqual((await call({options})).value.items.map(i=>i.module),[legacy.module])
 const read=()=>api.searchReviewed(path,{book_id:'test-book',through:3},{query:'林澈 阿远'}).rows.map(r=>r.item)
 assert.equal(read()[0].legacy,true)
 assert.equal(read()[0].direction,'mutual')
 assert.equal(read()[0].scope,'当前')
 assert.equal(read()[0].target,'阿远')
 api.commit(path,approved(api,path,change(current)))
 assert.equal(read().length,1)
 assert.equal(read()[0].kind,'bond')
 const result=api.main(path,options)
 assert.equal(result.total,1)
 assert.equal(result.items[0].module,current.module)
 assert.equal(api.main(path,{section:'people'}).total,2)
 for(const extra of [{section:'world'},{id:'lin'},{other_modules:true},{relations_only:'yes'}])
  assert.equal((await call({options:{...options,...extra}})).ok,false)
})

test('current character modules reject incomplete epistemic, goal, relation and event semantics',async t=>{
  const {api,path}=await host(t)
  const base={key:'p',value:'在码头。',tags:[],nature:'observation',scope:'当前场景',sources:[1]}
  const check=(module,facet,extra={})=>api.propose(path,change({...person,links:[],module:'core@1.'+module,entries:[{...base,facet,...extra}]}),'a')
  assert.throws(()=>check('knowledge','proposition'),/态度/)
  assert.throws(()=>check('goals','objective'),/跨度/)
  assert.throws(()=>check('relationships','duty',{direction:'incoming'}),/对象/)
  assert.throws(()=>check('relationships','duty',{direction:'incoming',target:'未登记',target_id:'absent',visibility:'unknown'}),/人物引用/)
  assert.throws(()=>check('milestones','sequence',{event_relation:'after'}),/经历关联/)
  assert.throws(()=>check('summary','role'),/不接受/)
})

test('inventory measures current entries, distinguishes unused facets and legacy summaries, and does not initialize empty books',async t=>{
  const {api,path,routes,books}=await host(t)
  const route=routes.get('/api/lg/storydata')
  async function read(input){
    const res=await route.fetch(new Request('http://localhost/api/lg/storydata',{method:'POST',body:JSON.stringify(input)}))
    return res.json()
  }
  assert.equal((await read({action:'overview'})).value.totals.main,0)
  assert.equal(books.readState(path,db=>db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'lg_outline_%'").get().n),0)
  const group={...person,module:'core@1.identity',entries:[{key:'given',facet:'name',value:'林澈',tags:['本名'],nature:'observation',scope:'第一章',sources:[1]}]}
  const token=approved(api,path,change(group,plot))
  assert.equal(api.overview().books[0].main,0)
  api.commit(path,token)
  api.commit(path,approved(api,path,change({...group,expected_revision:1,text:'人物名称',entries:[...group.entries,{...group.entries[0],key:'alias',value:'阿澈'}]})))
  const data=(await read({action:'overview'})).value
  assert.equal(data.protocol.groups.flatMap(g=>g.facets).length,40)
  assert.deepEqual(data.totals,{main:3,records:0})
  const selected=(await read({action:'book',path,options:{module:group.module,facet:'name'}})).value
  assert.equal(selected.total,2)
  assert.deepEqual(selected.items.map(i=>[i.value,i.revision]),[['林澈',2],['阿澈',2]])
  assert.equal(api.book(path,{module:group.module,facet:'background'}).total,0)
  assert.equal(api.book(path,{offset:31}).items.length,0)
  assert.equal((await read({action:'book',path:tmpdir()})).ok,false)
  assert.equal((await read({action:'commit',path,token})).ok,false)
})
test('App protocol proposals and typed Main share the effective catalog while approvals stay separate',async t=>{
  const profile=realpathSync(mkdtempSync(join(tmpdir(),'lg-registration-profile-')))
  const op={type:'add_field',category:'profile',field:{id:'lang2',label:'语言',many:true,shape:'label',example:'官话'}}
  let reply=op
  const {api,path,routes,fiber,mount,ctx,books}=await host(t,{
    profileContext:{dir:profile},agentDefaultModel:{currentSelection:()=>({provider:'test',model:'fixture'})},
    llm:{async *stream(options){
      assert.deepEqual(options.tools,[])
      const payload=JSON.parse(options.messages[0].content[0].text)
      if(payload.reference){
        assert.deepEqual(payload.selection,{section:'people',group:'profile'})
        assert.equal(payload.reference.fields[0].label,'称谓')
        assert.match(options.system,/只返回.*explanation/)
      }else if(payload.selection){
        assert.deepEqual(Object.keys(payload).sort(),['catalog','context','message','selection'])
        assert.match(options.system,/clarification/)
      }else assert.deepEqual(Object.keys(payload).sort(),['catalog','context','message'])
      yield {type:'text-delta',text:JSON.stringify(reply)}
      yield {type:'finish',reason:{kind:'stop'}}
    }}
  })
  const post=async(action,options,extra={})=>(await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify({action,options,...extra})}))).json()
  const request={revision:0,message:'给简介增加语言'}
  assert.equal((await post('protocolPropose',request,{path})).ok,false)
  const question={...request,message:'主称谓和其他称呼怎么填？',selection:{section:'people',group:'profile'}}
  reply={type:'explanation',text:'主称谓填一个，其他称呼可填多个。'}
  assert.equal((await post('protocolExplain',question)).value.text,reply.text)
  assert.deepEqual((await post('protocolChat',question)).value,reply)
  assert.equal((await post('protocolChat',question,{path})).ok,false)
  assert.equal((await post('protocolExplain',question,{path})).ok,false)
  reply=op
  assert.equal((await post('protocolExplain',question)).ok,false)
  assert.equal((await post('overview')).value.registration.revision,0)
  for(const invalid of [{type:'reject'},{type:'change_manuscript'}, {...op,execute:'anything'}]){
    reply=invalid
    assert.equal((await post('protocolPropose',request)).ok,false)
  }
  reply=op
  const {value:preview}=await post('protocolPropose',request)
  assert.deepEqual(preview.operation,op)
  assert.equal((await post('overview')).value.registration.revision,0)
  assert.equal((await post('protocolApply',{token:preview.token})).value.revision,1)
  assert.equal(api.main(path).total,0)
  const content='林澈二十六岁，别称阿澈。过去是船工，现在任渡口医师，会说官话。'
  const version=books.changeState(path,db=>{
    const id=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES(1,3,'draft',?,'fixture','now')").run(content).lastInsertRowid)
    db.prepare('UPDATE documents SET active_version_id=? WHERE id=1').run(id)
    return id
  })
  const entry=(key,facet,structured)=>({key,facet,structured,sources:[1]})
  const rows=[entry('age','age',26),entry('name','names',{primary:'林澈',aliases:['阿澈']}),
    entry('old','identity',{name:'船工',period:'过去'}),entry('new','identity',{name:'渡口医师',period:'当前'}),entry('lang','lang2','官话')]
  const typed={...person,module:'core@2.profile',text:'林澈，曾是船工，现为渡口医师。',links:[],entries:rows,
    evidence:[{...evidence,version_id:version,sha256:digest(content),quote:content}]}
  const propose=entries=>api.propose(path,change({...typed,entries}),'analyst')
  for(const invalid of [[rows[0],entry('another','age',27)],[entry('a','age','26')],[entry('n','names',{primary:['林澈'],aliases:[]})],
    [entry('i','identity',{name:'船工'})],[{...rows[0],sources:[2]}]])assert.throws(()=>propose(invalid))
  const {token}=propose(rows.slice(0,2))
  assert.throws(()=>api.commit(path,token),/审查/)
  assert.throws(()=>api.review(path,token,{decision:'approved',reason:'ok'},'analyst'),/独立/)
  api.review(path,token,{decision:'approved',reason:'已核对当场引文。'},'reviewer')
  api.commit(path,token)
  api.commit(path,approved(api,path,change({...typed,expected_revision:1})))
  assert.equal(api.propose(path,change({...typed,expected_revision:2}),'analyst').status,'no_change')
  await fiber.dispose();await mount()
  assert.equal(ctx.literaryStoryData.registration().revision,1)
  const registered=await post('registeredCharacter',{id:'lin'},{path})
  assert.deepEqual(registered.value.items[0].entries.map(e=>e.structured),rows.map(e=>e.structured))
  assert.equal((await post('registeredCharacter',{id:'lin',audience:'character'},{path})).ok,false)
  const reference={id:'lin',module:typed.module,revision:2,key:'old'}
  const citation=await post('entrySources',reference,{path})
  assert.equal(citation.value[0].quote,content)
  assert.equal(citation.value[0].current,true)
  for(const mismatch of [{revision:1},{id:'someone-else'},{key:'missing'},{audience:'character'}]){
    assert.equal((await post('entrySources',{...reference,...mismatch},{path})).ok,false)
  }
  assert.equal(ctx.literaryStoryData.main(path,{section:'people',id:'lin',other_modules:'extensions'}).total,0)
  assert.deepEqual(ctx.literaryStoryData.history(path,{id:'lin',module:typed.module}).map(r=>r.item.entries.length),[5,2])
  assert.deepEqual((await post('book',{module:typed.module,facet:'names'},{path})).value.items[0].structured,rows[1].structured)
  for(const [query,total] of [['阿澈',1],['林澈',5],['primary',0],['26',1]]){
    const page=await post('book',{module:typed.module,query,pageOnly:true},{path})
    assert.equal(page.value.total,total)
    assert.equal(page.value.packs,undefined)
  }
  assert.equal((await post('book',{module:typed.module,facet:'age'},{path})).value.items[0].structured,26)
})

test('the independent source assessment belongs to one approved world revision, never the submitted prose',async t=>{
  const {api,path,books,fiber,mount,ctx}=await host(t)
  const claim='“潮后才能开桥。”',speaker='巡桥人说。',content=claim+'\n\n'+speaker
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(content))
  const evidence=[claim,speaker].map((quote,i)=>({document_id:1,version_id:1,paragraph:i+1,quote,sha256:digest(content)}))
  const item={...world,title:'开桥时间',text:'巡桥人说，潮后才能开桥。',evidence}
  const worldOrigin={voice:'人物说法',claim:1,speaker:2}
  const input={decision:'approved',reason:'说法和说话人分属两段。',worldOrigin}
  const current=()=>ctx.literaryOutline.main(path,{section:'world'}).items[0]
  const trail=()=>ctx.literaryOutline.history(path,{id:item.id,module:item.module})
  assert.throws(()=>api.propose(path,change({...item,worldOrigin}),'reader'))
  const {token}=api.propose(path,change(item),'reader')
  const verify=payload=>api.review(path,token,payload,'other')
  assert.throws(()=>api.review(path,token,input,'reader'),/独立/)
  for(const bad of [null,{}, {...worldOrigin,claim:0},{...worldOrigin,speaker:3},{...worldOrigin,speaker:1.5},
    {...worldOrigin,claim:'1'},{voice:'人物说法',claim:1},{...worldOrigin,voice:'传闻'},
    {voice:'尚不确定',claim:1},{...worldOrigin,quote:claim}]){
    assert.throws(()=>verify({...input,worldOrigin:bad}),/环境/)
  }
  assert.throws(()=>verify({...input,decision:'rejected'}),/环境/)
  assert.equal(api.inspect(path,token).status,'pending')
  assert.equal(verify(input).status,'approved')
  assert.equal(verify(input).status,'approved')
  assert.equal(current(),undefined)
  assert.deepEqual(api.inspect(path,token).worldOrigin,worldOrigin)
  assert.deepEqual(api.inspect(path,token).changes[0].after,item)
  assert.throws(()=>verify({...input,worldOrigin:{voice:'传闻',claim:1}}),/已.*审查/)
  api.commit(path,token)
  assert.equal(verify(input).status,'committed')
  assert.equal(current().sourceVoice,'人物说法')
  const visible=()=>bookInventory(books,path,{section:'world',sourceDetails:true,pageOnly:true}).items[0]
  assert.equal(visible().sourceVoice,current().sourceVoice)
  const positions=[{chapter:1,paragraph:1,roles:['claim']},{chapter:1,paragraph:2,roles:['speaker']}]
  assert.deepEqual(current().sourcePositions,positions)
  assert.deepEqual(visible().sourcePositions,positions)
  assert.doesNotMatch(JSON.stringify([current().sourcePositions,visible().sourcePositions]),/document_id|version_id|quote|token/)
  assert.equal(visible().worldOrigin,undefined)
  assert.equal(current().worldOrigin,undefined)
  assert.equal(current().evidence,undefined)
  await fiber.dispose()
  await mount()
  assert.deepEqual(trail()[0].worldOrigin,worldOrigin)
  assert.deepEqual(trail()[0].item,item)
  assert.equal(current().sourceVoice,'人物说法')
  const reopened=ctx.literaryOutline
  reopened.commit(path,approved(reopened,path,change({...item,expected_revision:1,text:'按巡桥人的说法，必须等潮过了再开桥。'})))
  assert.equal(current().sourceVoice,undefined)
  assert.deepEqual(current().sourcePositions,[{chapter:1,paragraph:1},{chapter:1,paragraph:2}])
  assert.deepEqual(visible().sourcePositions,current().sourcePositions)
  assert.equal(visible().sourceVoice,undefined)
  assert.deepEqual(trail().map(r=>r.worldOrigin),[undefined,worldOrigin])
})

test('a single source paragraph can name the speaker and state the claim',async t=>{
  const {api,path,books}=await host(t)
  const content='巡桥人说：“潮后才能开桥。”'
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(content))
  const evidence=['潮后才能开桥','巡桥人说'].map(quote=>({document_id:1,version_id:1,paragraph:1,quote,sha256:digest(content)}))
  const {token}=api.propose(path,change({...world,evidence}),'reader')
  api.review(path,token,{decision:'approved',reason:'同段署名与原话。',worldOrigin:{voice:'人物说法',claim:1,speaker:2}},'other')
  api.commit(path,token)
  const [item]=api.main(path).items
  assert.deepEqual(item.sourcePositions,[{chapter:1,paragraph:1,roles:['speaker','claim']}])
  assert.deepEqual(mainQuotes(books,path,{id:world.id,module:world.module,revision:1,section:'world'}).items,[
    {chapter:1,paragraph:1,quote:'潮后才能开桥',roles:['claim']},
    {chapter:1,paragraph:1,quote:'巡桥人说',roles:['speaker']}
  ])
  const brief=bookInventory(books,path,{section:'world',pageOnly:true}).items[0]
  assert.equal(brief.sourcePositions,undefined)
  assert.equal(brief.sourceVoice,undefined)
})

test('a source assessment never labels another domain, a whole batch, or stale evidence',async t=>{
  const {api,path,books}=await host(t)
  const update={decision:'approved',reason:'已核实叙述。',worldOrigin:{voice:'叙述明示',claim:1}}
  for(const batch of [change(plot),change(world,plot)]){
    const {token}=api.propose(path,batch,'reader')
    assert.throws(()=>api.review(path,token,update,'other'),/环境/)
  }
  const {token}=api.propose(path,change(world),'reader')
  api.review(path,token,update,'other')
  api.commit(path,token)
  assert.equal(api.main(path).items[0].sourceVoice,'叙述明示')
  assert.deepEqual(api.main(path).items[0].sourcePositions[0].roles,['narration'])
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  const [old]=api.main(path).items
  assert.equal(old.freshness,'stale')
  assert.equal(old.sourceVoice,undefined)
  assert.equal(old.sourcePositions,undefined)
  assert.equal(bookInventory(books,path,{section:'world',pageOnly:true,sourceDetails:true}).items[0].sourceVoice,undefined)
  assert.deepEqual(api.history(path,{id:world.id,module:world.module})[0].worldOrigin,update.worldOrigin)
})

test('continuation references preserve the speaker and plot evidence, outside the public query API',async t=>{
  const {path,api,call,routes}=await host(t)
  const request={after:3,chapters:[{number:1,document_id:1,version_id:1,paragraphs:['林澈关上灯。海风停了。']}]}
  const read=()=>api.continuationReferences(path,request)
  const ticket=approved(api,path,change(plot))
  assert.equal(read(),undefined)
  api.commit(path,ticket)
  const packet=change({...world,text:'守灯人说风停了。',evidence:[evidence,...world.evidence]})
  const {token}=api.propose(path,packet,'reader')
  api.review(path,token,{decision:'approved',reason:'只保留口述，不确认天候。',worldOrigin:{voice:'人物说法',speaker:1,claim:2}},'reviewer')
  api.commit(path,token)
  const {items,receipt}=read()
  assert.deepEqual(items.map(i=>i.kind).sort(),['plot','world'])
  assert.equal(receipt.length,items.length)
  const reported=items.find(i=>i.kind==='world')
  assert.equal(reported.voice,'人物说法')
  assert.deepEqual(reported.speaker,{chapter:1,paragraph:1})
  assert.deepEqual(reported.claim,{chapter:1,paragraph:1})
  assert.doesNotMatch(JSON.stringify(items),/只保留口述|active_version|quote|actor|reviewer|token|reason/)
  for(const action of ['continuationReferences','continuationHints']){
    assert.equal((await call({action,options:request})).ok,false)
    const res=await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
      {method:'POST',body:JSON.stringify({action,path,options:request})}))
    assert.equal((await res.json()).ok,false)
  }
})

test('long lists select exact titles across code points and keep whole references within 4 KiB',async t=>{
  const {path,api,books}=await host(t)
  const prose='𠮷安送来一盏灯。'
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=5').run(prose))
  const chapters=[{number:3,document_id:5,version_id:5,paragraphs:[prose]}]
  const read=(brief='')=>api.continuationReferences(path,{after:3,chapters,brief})
  const phrase='灯灭后仍未找到钥匙。'.repeat(8)
  const titles=['𠮷安','𠮷安离开','归船',...Array.from({length:49},(_,i)=>'往事'+String(i).padStart(2,'0'))]
  for(const [n,title] of titles.entries()){
    const record={...plot,id:'plot-'+n,title,text:'第'+n+'段。'+phrase}
    api.commit(path,approved(api,path,change(record)))
  }
  assert.deepEqual(read().items.map(r=>r.title),['𠮷安'])
  const request='请核对'+titles.slice(2).join('、')
  const a=read(request),b=read(request)
  assert.deepEqual(a,b)
  assert.ok(Buffer.byteLength(JSON.stringify(a.items))<=4096)
  assert.equal(a.items.length,a.receipt.length)
  assert.ok(a.items.length>1&&a.items.length<titles.length)
  assert.ok(a.items.every(i=>i.text.endsWith(phrase)&&i.sources.length===1&&i.sources[0].chapter===1))
})

test('study counts are read-only, per registered book, and absent from the outline route',async t=>{
  const {routes,api,path}=await host(t)
  const apply=approved(api,path,change(person,plot))
  api.commit(path,apply)
  const read=async(route,directory)=>(await routes.get('/api/lg/'+route).fetch(new Request('http://localhost/api/lg/'+route,{
    method:'POST',body:JSON.stringify({action:'study',path:directory})}))).json()
  assert.deepEqual(await read('storydata',path),{ok:true,value:{version:'lg.storydata.study.v1',characters:0,events:0}})
  assert.equal((await read('outline',path)).ok,false)
  assert.equal((await read('storydata',join(path,'not-a-book'))).ok,false)
  assert.equal(api.main(path).items.length,2)
})

test('summary comparisons are limited to the reviewed adjacent pair and expose no private review data',async t=>{
  const {api,path,books,routes}=await host(t)
  const lookup=async(options={})=>{
    const response=await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
      {method:'POST',body:JSON.stringify({action:'summaryChange',path,options:{id:plot.id,section:'plot',revision:2,...options}})}))
    return response.json()
  }
  api.commit(path,approved(api,path,change(plot)))
  assert.equal((await lookup()).ok,false)
  const after={...plot,text:'林澈关了灯。',expected_revision:1}
  const token=approved(api,path,change(after))
  assert.equal((await lookup()).ok,false)
  api.commit(path,token)
  const result=(await lookup()).value
  assert.equal(result.version,'lg.storydata.summary-change.v1')
  assert.equal(result.revision,2)
  assert.equal(result.current.text,after.text)
  assert.equal(result.previous.text,plot.text)
  assert.deepEqual(result.evidence,{kept:1,added:0,removed:0})
  assert.deepEqual(result.previous.sourcePositions,[{chapter:1,paragraph:1}])
  assert.doesNotMatch(JSON.stringify(result),/reviewer|analyst|token|actor|quote|document_id|sha256|原文依据|逐项核对/)
  for(const bad of [{section:'people'},{section:'world'},{revision:1},{revision:3},{id:'other'},{offset:1},{module:plot.module}])
    assert.equal((await lookup(bad)).ok,false)
  const third={...after,expected_revision:2,text:'灯被林澈关上。',evidence:[{...evidence,quote:'林澈关上灯'}]}
  api.commit(path,approved(api,path,change(third)))
  assert.equal((await lookup()).ok,false)
  const later=(await lookup({revision:3})).value
  assert.equal(later.previous.text,after.text)
  assert.deepEqual(later.evidence,{kept:0,added:1,removed:1})
  books.changeState(path,db=>db.prepare("UPDATE lg_outline_changes SET actor=reviewer WHERE token=?").run(token))
  assert.equal((await lookup({revision:3})).ok,false)
})

test('an obsolete summary citation withholds its text, even when its replacement is still current',async t=>{
  const {api,path,books}=await host(t)
  const compare=()=>summaryChange(books,path,{id:world.id,section:'world',revision:2})
  const save=(item,voice)=>{
    const {token}=api.propose(path,change(item),'writer')
    api.review(path,token,{decision:'approved',reason:'核实语气及来源。',worldOrigin:{voice,claim:1}},'checker')
    api.commit(path,token)
  }
  save(world,'传闻')
  const value='海风已经停了。'
  const current=books.changeState(path,db=>{
    db.prepare('UPDATE document_versions SET content=? WHERE id=3').run(value)
    return {...world,text:'海风已经停了。',expected_revision:1,evidence:[
      {document_id:3,version_id:3,sha256:digest(value),paragraph:1,quote:value}]}
  })
  save(current,'叙述明示')
  const pair=compare()
  assert.equal(pair.previous.sourceVoice,'传闻')
  assert.equal(pair.current.sourceVoice,'叙述明示')
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='旧文已修订。' WHERE id=1").run())
  assert.deepEqual(compare(),{version:'lg.storydata.summary-change.v1',revision:2,previousUnavailable:true})
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='当前原文已修订。' WHERE id=3").run())
  assert.throws(compare,/已变化/)
})

test('one approved plot action stays bound to its supporting passage and revision',async t=>{
  const {api,path,books,ctx,fiber,mount}=await host(t)
  const order='林澈让他关灯。',done='他关了灯。',prose=order+'\n\n'+done
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(prose))
  const item={...plot,evidence:[order,done].map((quote,i)=>({...evidence,sha256:digest(prose),paragraph:i+1,quote}))}
  const plotReview={focus:'关灯',stage:'已发生',claim:2}
  const input={decision:'approved',reason:'第二段写到了实际完成。',plotReview}
  const main=()=>ctx.literaryOutline.main(path,{section:'plot'}).items[0]
  const book=()=>bookInventory(books,path,{section:'plot',pageOnly:true,sourceDetails:true}).items[0]
  const revisions=()=>ctx.literaryOutline.history(path,{id:item.id,module:item.module})
  assert.throws(()=>api.propose(path,change({...item,plotReview}),'writer'))
  const {token}=api.propose(path,change(item),'writer')
  const review=payload=>api.review(path,token,payload,'checker')
  assert.throws(()=>api.review(path,token,input,'writer'),/独立/)
  for(const bad of [null,{},...['',' ','一\n二','灯'.repeat(81),true].map(focus=>({...plotReview,focus})),
    ...[0,'1',1.5,3].map(claim=>({...plotReview,claim})),{...plotReview,stage:'已核实'},{...plotReview,quote:done}]){
    assert.throws(()=>review({...input,plotReview:bad}),/情节/)
  }
  assert.throws(()=>review({...input,decision:'rejected'}),/情节/)
  assert.throws(()=>review({...input,worldOrigin:{voice:'传闻',claim:2}}))
  for(const changes of [[{...item,id:'power',section:'world'}],[item,{...item,id:'other'}]]){
    const other=api.propose(path,change(...changes),'writer')
    assert.throws(()=>api.review(path,other.token,input,'checker'),/情节/)
  }
  assert.equal(api.inspect(path,token).status,'pending')
  assert.equal(review(input).status,'approved')
  assert.equal(main(),undefined)
  assert.deepEqual(api.inspect(path,token).plotReview,plotReview)
  assert.deepEqual(api.inspect(path,token).changes[0].after,item)
  assert.throws(()=>review({...input,plotReview:{...plotReview,claim:1}}),/已经审查/)
  api.commit(path,token)
  assert.equal(review(input).status,'committed')
  await fiber.dispose()
  await mount()
  assert.deepEqual(revisions()[0].plotReview,plotReview)
  assert.deepEqual(mainQuotes(books,path,{id:item.id,module:item.module,revision:1,section:'plot'}).items,[
    {chapter:1,paragraph:1,quote:order},{chapter:1,paragraph:2,quote:done,roles:['milestone']}
  ])
  const plan=()=>ctx.literaryOutline.continuationReferences(path,{after:3,
    chapters:[{number:1,document_id:1,version_id:1,paragraphs:[order,done]}]})
  assert.deepEqual(plan().items[0].milestone,{focus:'关灯',stage:'已发生',at:{chapter:1,paragraph:2}})
  assert.doesNotMatch(JSON.stringify(plan().items),/reviewer|checker|第二段写到了|claim|quote|token|claimIndex/)
  for(const view of [main(),book()]){
    assert.deepEqual(view.plotCheck,{focus:'关灯',stage:'已发生'})
    assert.deepEqual(view.sourcePositions,[{chapter:1,paragraph:1},{chapter:1,paragraph:2,roles:['milestone']}])
    assert.equal(view.plotReview,undefined)
    assert.equal(view.evidence,undefined)
  }
  const next=ctx.literaryOutline
  next.commit(path,approved(next,path,change({...item,expected_revision:1,text:'灯已关闭。'})))
  assert.equal(main().plotCheck,undefined)
  assert.equal(book().plotCheck,undefined)
  assert.equal(plan().items[0].milestone,undefined)
  assert.deepEqual(main().sourcePositions,[{chapter:1,paragraph:1},{chapter:1,paragraph:2}])
  assert.deepEqual(revisions().map(r=>r.plotReview),[undefined,plotReview])
})

test('uncertain progress is not completion, and a superseded citation hides the check',async t=>{
  const {api,path,books}=await host(t)
  const plotReview={focus:'是否停电',stage:'尚无定论',claim:1}
  const item={...plot,title:'供电状况',text:'已关灯，尚不知是否停电。'}
  const {token}=api.propose(path,change(item),'writer')
  api.review(path,token,{decision:'approved',reason:'只知关灯。',plotReview},'checker')
  api.commit(path,token)
  assert.deepEqual(api.main(path).items[0].plotCheck,{focus:'是否停电',stage:'尚无定论'})
  const plan=()=>api.continuationReferences(path,{after:3,
    chapters:[{number:1,document_id:1,version_id:1,paragraphs:['林澈关上灯。海风停了。']}],brief:item.title})
  assert.equal(plan().items[0].milestone.stage,'尚无定论')
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=1").run())
  for(const old of [api.main(path).items[0],bookInventory(books,path,{section:'plot',pageOnly:true,sourceDetails:true}).items[0]]){
    assert.equal(old.freshness,'stale')
    assert.equal(old.plotCheck,undefined)
    assert.equal(old.sourcePositions,undefined)
  }
  assert.deepEqual(api.history(path,{id:item.id,module:item.module})[0].plotReview,plotReview)
})

test('an order is a scoped reference for authors, not a completed action',async t=>{
  const {api,path,books}=await host(t)
  const order='林澈下令熄灯。'
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(order))
  const item={...plot,text:'林澈要求熄灯。',evidence:[{...evidence,sha256:digest(order),quote:order}]}
  const {token}=api.propose(path,change(item),'writer')
  api.review(path,token,{decision:'approved',reason:'没有关灯的结果。',
    plotReview:{focus:'熄灯',stage:'意图或指令',claim:1}},'checker')
  const read=()=>api.continuationReferences(path,{after:3,
    chapters:[{number:1,document_id:1,version_id:1,paragraphs:[order]}]})
  assert.equal(read(),undefined)
  api.commit(path,token)
  const point={chapter:1,paragraph:1}
  assert.deepEqual(read().items,[{title:item.title,kind:'plot',basis:'text',text:item.text,
    milestone:{focus:'熄灯',stage:'意图或指令',at:point},sources:[point]}])
  books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('林澈催促了两次。'))
  assert.equal(read(),undefined)
})

test('source comparisons stay separate from Main and work with books without extraction',async t=>{
  const {api,path,call,routes}=await host(t)
  api.commit(path,approved(api,path,change(plot)))
  const action='references',options={id:plot.id,revision:1,section:'plot'}
  assert.equal((await call({action,options})).ok,false)
  const response=await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify({action,path,options})}))
  assert.deepEqual(await response.json(),{ok:true,value:{version:'lg.storydata.references.v1',items:[]}})
  assert.equal(api.main(path).items[0].references,undefined)
  assert.equal(api.nameSources,undefined)
  assert.equal(api.nameQuotes,undefined)
  const nameQuery={action:'nameSources',path,options:{id:'lin',revision:1,key:'light'}}
  assert.equal((await call(nameQuery)).ok,false)
  const invalid=await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify(nameQuery)}))
  assert.match((await invalid.json()).error,/认知事项/)
  const quoteQuery={...nameQuery,action:'nameQuotes'}
  assert.equal((await call(quoteQuery)).ok,false)
  const unavailable=await routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify(quoteQuery)}))
  assert.equal(unavailable.headers.get('cache-control'),'no-store')
  assert.match((await unavailable.json()).error,/认知事项/)
})

test('a chapter replacing its scenes invalidates incoming summaries at all three write boundaries',async t=>{
  const {api,path,books}=await host(t)
  const source={document_id:4,version_id:4,sha256:digest('潮水上涨，她没有回头。'),paragraph:1,quote:'潮水上涨'}
  const environment=change({...world,evidence:[source],text:'涨潮。'})
  const pending=api.propose(path,environment,'voice')
  const token=approved(api,path,change({...plot,evidence:[source],text:'她没有回头。'}))
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='新版正文。' WHERE id=3").run())
  assert.throws(()=>api.commit(path,token),/原文/)
  assert.throws(()=>api.review(path,pending.token,{decision:'approved',reason:'误用了旧场景'},'reader'),/原文/)
  for(const item of [person,plot,world])
    assert.throws(()=>api.propose(path,change({...item,links:[],evidence:[source]}),'fresh'),/原文/)
  assert.equal(api.inspect(path,token).status,'approved')
  assert.equal(api.inspect(path,pending.token).status,'pending')
  assert.equal(api.main(path).total,0)
})

test('an on-demand author excerpt is tied to the current independent revision and valid scenes',async t=>{
  const {api,path,books,routes,call}=await host(t)
  const source={document_id:4,version_id:4,sha256:digest('潮水上涨，她没有回头。'),paragraph:1,quote:'潮水上涨'}
  const item={...world,evidence:[source],text:'涨潮。'}
  const options={id:item.id,section:'world',module:item.module,revision:1}
  const request=(patch={},other=path)=>routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify({action:'mainQuotes',path:other,options:{...options,...patch}})}))
  const token=approved(api,path,change(item))
  assert.equal((await request()).status,400)
  api.commit(path,token)
  assert.equal(api.mainQuotes,undefined)
  assert.equal((await call({action:'mainQuotes',options})).ok,false)
  assert.doesNotMatch(JSON.stringify(api.main(path)),/潮水上涨|没有回头/)
  const response=await request()
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{ok:true,value:{version:'lg.storydata.main-quotes.v1',offset:0,limit:4,total:1,
    items:[{chapter:2,scene:1,sceneParagraph:1,quote:source.quote}]}})
  for(const bad of [{offset:-1},{offset:1},{offset:0.5},{section:'plot'},{section:'people'},{key:'anything'},
    {id:plot.id},{id:''},{revision:0},{revision:2},{document_id:4},{module:'core@2.state'},{chapter:3},{scope:'verified-members'}]){
    assert.equal((await request(bad)).status,400)
  }
  api.commit(path,approved(api,path,change({...item,text:'潮水已涨。',expected_revision:1})))
  assert.equal((await request()).status,400)
  assert.equal((await request({revision:2})).status,200)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='本章另有正文。' WHERE id=3").run())
  assert.equal((await request({revision:2})).status,400)
})

test('retirement review is an on-demand author action, never a general outline read',async t=>{
  const {api,path,routes,call}=await host(t)
  const read=(options,book=path)=>routes.get('/api/lg/storydata').fetch(new Request('http://localhost/api/lg/storydata',
    {method:'POST',body:JSON.stringify({action:'retiredBeliefs',path:book,options})}))
  const response=await read({})
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{ok:true,value:{version:'lg.storydata.retired-beliefs.v1',offset:0,limit:3,more:false,items:[]}})
  assert.equal(api.retiredBeliefs,undefined)
  assert.equal((await call({action:'retiredBeliefs'})).ok,false)
  assert.equal((await read({id:'bad'})).status,400)
  assert.equal((await read({},join(path,'unknown'))).status,400)
})

test('search keeps stage and attributed voice and never exposes a general HTTP action',async t=>{
  const {path,api,call}=await host(t)
  for(const item of [plot,world]){
    const {token}=api.propose(path,change(item),'reader')
    api.review(path,token,{decision:'approved',reason:'逐句核对。',...item===plot?
      {plotReview:{stage:'尚无定论',focus:'熄灯',claim:1}}:{worldOrigin:{voice:'传闻',claim:1}}},'reviewer')
    api.commit(path,token)
  }
  const scope={book_id:'test-book',through:3}
  const read=(query,section)=>api.searchReviewed(path,scope,{query,section}).rows.map(r=>r.item)
  assert.equal(read('海风','world')[0].voice,'传闻')
  assert.equal(read('熄灯','plot')[0].milestone.stage,'尚无定论')
  assert.deepEqual(read('海风','people'),[])
  assert.equal((await call({action:'searchReviewed',scope,query:'熄灯'})).ok,false)
})

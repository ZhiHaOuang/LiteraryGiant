import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../src/service.js'
import {digest} from '../src/contracts.js'
import {baseRegistration,applyOperation,checkShape,checkValue,effectiveRegistration} from '../src/registration.js'
import {itemExample} from '../src/item-examples.js'
import {createProtocolEditor} from '../src/protocol-editor.js'

const texts=['沈枝二十六岁，人称阿枝，船工。','沈枝现在是医师。','她在掌心生火。','她用火烧制了陶罐。',
  '现在她能熟练控火。','伤势未愈，不能生火。','伤愈，又能控火了。','他相信学生已死。','他认出了还活着的学生。','他推断死者另有其人。']
function setup(catalog=baseRegistration){
  const path=mkdtempSync(join(tmpdir(),'lg-items-'))
  const {db,document}=createBook(path)
  texts.forEach((text,i)=>document(i+20,'chapter',String(i+1),text))
  db.close()
  const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)}
  const api=createOutline(books,()=>catalog)
  function batch(group,revision,chapter,...actions){
    const quote=texts[chapter-1]
    return {schema:'lg.outline.change.v1',book_id:'test-book',beat:'情节 '+chapter,
      changes:[{id:'person',title:'沈枝',section:'people',module:'core@2.'+group,text:quote,basis:'text',links:[],
        expected_revision:revision,evidence:[{document_id:chapter+19,version_id:chapter+19,paragraph:1,quote,sha256:digest(quote)}],
        operations:actions.map(a=>({sources:[1],...a}))}]}
  }
  const propose=(...args)=>api.propose(path,batch(...args),'analyst')
  const approve=token=>{
    const units=api.inspect(path,token).review_items
    const verdict={decision:'approved',reason:'已独立复核。'}
    return api.review(path,token,units.length?{items:units.map(({ref})=>({ref,...verdict}))}:verdict,'reviewer')
  }
  const commit=(...args)=>{
    const {token}=propose(...args)
    approve(token)
    api.commit(path,token)
    return token
  }
  const read=()=>api.registeredCharacter(path,{id:'person'}).items[0]
  const sources=(key,revision)=>api.entrySources(path,{id:'person',module:read().module,revision,key}).map(s=>s.quote)
  return {api,books,path,read,propose,approve,commit,sources,batch}
}
const create=(key,facet,structured)=>({op:'create',key,facet,structured})
const skill=create('fire','skill',{name:'控火',performance:'能在掌心生火。'})
const names=create('name','names',{primary:'沈枝',aliases:['阿枝']})
const knowledge={topic:'生死',target:'学生',conclusion:'学生已死。',stance:'相信',method:'亲见'}

test('reviews show retained fields even if a summary promises removal, and a missing decision cannot authorize any write',()=>{
  const {api,path,books,batch,approve,commit,read}=setup()
  commit('ability',0,3,{...skill,structured:{...skill.structured,limit:'不稳定',cost:'消耗体力'}})
  const packet=batch('ability',1,5,{op:'update',key:'fire',structured:{level:'熟练',cost:null}})
  packet.beat='撤销不稳定限制。'
  const {token}=api.propose(path,packet,'a')
  const [unit]=api.inspect(path,token).review_items
  assert.deepEqual(unit.members,{changed:['level'],kept:['name','performance','limit'],cleared:['cost']})
  approve(token)
  books.changeState(path,db=>db.prepare("UPDATE lg_outline_item_reviews SET ref='r9' WHERE token=?").run(token))
  assert.throws(()=>api.commit(path,token),/审查记录不完整/)
  assert.equal(read().revision,1)
})

test('the dossier sees member proof chapters in reading order, not quotes, source IDs or story dates',()=>{
  const {api,books,path,commit,read}=setup()
  commit('ability',0,3,skill)
  commit('ability',1,4,{op:'extend',key:'fire',structured:{uses:['烧陶']}})
  commit('ability',2,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  const proof=read().entryProof.fire
  const {name,uses,level,performance}=proof.fields
  assert.deepEqual(name,performance)
  assert.equal(proof.freshness,'current')
  assert.deepEqual(proof.chapters,[name[0],uses[0],level[0]])
  assert.equal(name[0]+1,uses[0])
  assert.equal(uses[0]+1,level[0])
  assert.notEqual(name[0],22)
  assert.doesNotMatch(JSON.stringify(read()),/version_id|document_id|paragraph|quote|sha256/)
  assert.equal(api.main(path,{id:'person'}).items[0].entryProof,undefined)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=22").run())
  const stale=read().entryProof.fire
  assert.equal(stale.freshness,'stale')
  assert.deepEqual(stale.fields.name,[])
})

test('an operation explanation is an audit note, never an attribute or a new judgment on its own',()=>{
  const {api,path,commit,read,propose}=setup()
  commit('ability',0,3,skill)
  const note={op:'update',key:'fire',reason:'练习中已能稳定控制。'}
  assert.throws(()=>propose('ability',1,5,note),/变更的属性/)
  commit('ability',1,5,{...note,structured:{level:'熟练'}})
  assert.ok(!Object.hasOwn(read().entries[0],'reason'))
  assert.equal(api.history(path,{id:'person',module:'core@2.ability'})[0].item.operations[0].reason,note.reason)
})

test('a per-operation evidence budget retains unbounded history, explicit member citations and paged retrieval',()=>{
  const {api,path,batch,approve,commit,sources}=setup()
  const proof=n=>batch('ability',0,n).changes[0].evidence[0]
  const packet=batch('ability',0,3,{...skill,sources:[1,2],field_sources:{name:[1],performance:[2]}})
  packet.changes[0].evidence.push(proof(5))
  const propose=()=>api.propose(path,packet,'analyst')
  const action=packet.changes[0].operations[0]
  for(const field_sources of [{other:[1]},{name:[3]},{name:[]},{name:[1,1]}]){
    assert.throws(()=>api.propose(path,{...packet,changes:[{...packet.changes[0],operations:[{...action,field_sources}]}]},'analyst'))
  }
  const {token}=propose()
  approve(token)
  api.commit(path,token)
  const ref={id:'person',module:'core@2.ability',key:'fire'}
  const query=(revision,options)=>api.entrySources(path,{...ref,revision,...options})
  assert.deepEqual(query(1,{member:'name'}).map(s=>s.quote),[texts[2]])
  assert.deepEqual(query(1,{member:'performance'}).map(s=>s.quote),[texts[4]])
  const many=batch('ability',1,1,{op:'extend',key:'fire',structured:{uses:['烧陶']},sources:[1,2,3,4,5,6,7,8]})
  many.changes[0].evidence=[1,2,4,6,7,8,9,10].map(proof)
  const submission=api.propose(path,many,'analyst')
  approve(submission.token)
  api.commit(path,submission.token)
  assert.equal(sources('fire',2).length,10)
  const page=query(2,{member:'uses',limit:3,offset:6})
  assert.equal(page.total,8)
  assert.deepEqual(page.items.map(s=>s.quote),texts.slice(-2))
  assert.throws(()=>query(2,{limit:101}),/分页/)
  commit('ability',2,4,{op:'update',key:'fire',structured:{uses:['煅烧']}})
  assert.deepEqual(sources('fire',3),[texts[2],texts[4],texts[3]])
  assert.equal(sources('fire',2).length,10)
  many.changes[0].expected_revision=3
  many.changes[0].evidence.push(proof(5))
  many.changes[0].operations[0].sources.push(9)
  assert.throws(()=>api.propose(path,many,'analyst'),/协议无效/)
})

test('nine incoming sources can be shared across distinct items without extending legacy limits',()=>{
  const {api,path,batch,approve}=setup()
  const packet=batch('state',0,1,
    {...create('one','condition','甲'),sources:[1,2,3,4,5,6,7,8]},
    {...create('two','condition','乙'),sources:[9]})
  const item=packet.changes[0]
  item.evidence=texts.slice(0,9).map((_,i)=>batch('state',0,i+1).changes[0].evidence[0])
  const {token}=api.propose(path,packet,'analyst')
  approve(token)
  api.commit(path,token)
  const [head]=api.history(path,{id:'person',module:'core@2.state'})
  assert.deepEqual(head.item.entries[1].sources,[9])
  delete item.operations
  item.entries=[{key:'one',facet:'condition',sources:[1],structured:'甲'}]
  assert.throws(()=>api.propose(path,packet,'analyst'),/协议无效/)
})

const verdict=(ref,decision='approved')=>({ref,decision,reason:decision==='approved'?'逐项核验通过':'本项缺乏依据'})
test('a split verdict keeps rejected revisions, prose, citations and reasons out of Main',()=>{
  const {api,path,read,batch,commit,sources}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  const input=batch('state',1,10,
    create('sub','knowledge',{...knowledge,topic:'行刑对象',method:'推断',conclusion:'死者另有其人。'}),
    {key:'alive',op:'update',sources:[2],field_sources:{conclusion:[2]},structured:{conclusion:'学生还活着。'}})
  input.changes[0].evidence.push(batch('state',1,9).changes[0].evidence[0])
  input.beat=input.changes[0].text='死者另有其人。'
  const {token}=api.propose(path,input,'proposer')
  const inspect=()=>api.inspect(path,token)
  assert.deepEqual(inspect().review_items.map(r=>[r.key,r.ref]),[['sub','r1'],['alive','r2']])
  const review=payload=>api.review(path,token,payload,'other')
  const decision={items:[verdict('r2'),verdict('r1','rejected')]}
  assert.throws(()=>api.review(path,token,decision,'proposer'),/独立/)
  for(const invalid of [{decision:'approved',reason:'直接全批通过'},{items:[]},{items:[verdict('r1')]},
    {items:[verdict('r2'),verdict('r2')]},{items:[verdict('r2'),verdict('r3')]},
    {items:[verdict('r2'),{...verdict('r1'),reason:'超'.repeat(1001)}]},
    {items:[verdict('r2'),{...verdict('r1'),key:'evil'}]},{...decision,decision:'approved'}]){
    assert.throws(()=>review(invalid))
    assert.equal(inspect().status,'pending')
    assert.deepEqual(inspect().reviews,[])
  }
  const accepted=review(decision)
  assert.deepEqual(accepted,{token,status:'approved',approved:['r2'],rejected:['r1'],partial:true})
  assert.deepEqual(review({items:[...decision.items].reverse()}),accepted)
  assert.throws(()=>review({items:[verdict('r1'),verdict('r2')]}),/已经审查/)
  assert.equal(read().revision,1)
  const receipt=api.commit(path,token)
  assert.deepEqual(api.commit(path,token),receipt)
  assert.equal(inspect().changes[0].after.entries.length,2)
  assert.deepEqual(inspect().reviews.map(r=>[r.key,r.decision]),[['sub','rejected'],['alive','approved']])
  const [head]=api.history(path,{id:'person',module:'core@2.state'})
  assert.doesNotMatch(JSON.stringify(head),/死者另有其人|缺乏依据|行刑对象/)
  assert.equal(head.item.entries.length,1)
  assert.equal(head.item.operations.length,1)
  assert.deepEqual(head.item.operations[0].field_sources.conclusion,[1])
  assert.equal(head.item.evidence.length,1)
  assert.deepEqual(sources('alive',2),[texts[8]])
  assert.deepEqual(sources('alive',1),[texts[7]])
})

test('explicitly dependent operations cannot split, and a fully rejected review never writes',()=>{
  const {api,path,propose,read}=setup()
  const {token}=propose('profile',0,1,...[names,create('age','age',26)].map(a=>({...a,review_group:'pair'})))
  const review=items=>api.review(path,token,{items},'other')
  assert.throws(()=>review([verdict('r1'),verdict('r2','rejected')]),/共同/)
  assert.equal(review([verdict('r1','rejected'),verdict('r2','rejected')]).status,'rejected')
  assert.throws(()=>api.commit(path,token),/审查/)
  assert.equal(read(),undefined)
})

test('same item conflicts survive a change back to its original value and an unrelated split is safe',()=>{
  const {api,path,propose,approve,commit,read}=setup()
  const age=n=>({op:'update',key:'age',structured:n})
  commit('profile',0,1,names,create('age','age',26))
  const first=propose('profile',1,2,age(27))
  approve(first.token)
  const second=propose('profile',1,1,age(31),{op:'extend',key:'name',structured:{aliases:['大夫']}})
  commit('profile',1,1,age(28))
  commit('profile',2,1,age(26))
  assert.throws(()=>api.commit(path,first.token),/版本/)
  api.review(path,second.token,{items:[verdict('r1','rejected'),verdict('r2')]},'other')
  api.commit(path,second.token)
  assert.deepEqual(read().entries.map(e=>[e.key,e.changedAtRevision]),[['name',4],['age',3]])
  assert.equal(read().entries[1].structured,26)
})

test('six groups explain selection and history; unknown optional members never weaken required shapes',()=>{
  for(const group of baseRegistration.categories){
    assert.ok(group.main&&group.history)
    for(const f of group.fields)checkShape(f.shape)
    const {field,points}=itemExample(group)
    assert.ok(points.length>=2)
    for(const point of points)for(const value of point.values??[field.example])checkValue(field.shape,value)
  }
  const shape=baseRegistration.categories[1].fields[0].shape
  checkValue(shape,{name:'控火',level:'熟练',cost:null})
  for(const v of [{level:'熟练'},{name:null},{name:'控火',cost:0},{name:'控火',uses:['重复','重复']},{name:'控火',skip:true}]){
    assert.throws(()=>checkValue(shape,v))
  }
  const {propose}=setup()
  assert.throws(()=>propose('ability',0,3,create('fire','skill',{name:'控火'})),/表现/)
  assert.throws(()=>propose('profile',0,1,create('name','names',{primary:'沈枝',aliases:['沈枝']})),/主称谓/)
  assert.throws(()=>propose('state',0,8,{...create('dead','knowledge',knowledge),nature:'observation'}),/人物判断/)
})

test('pre-upgrade catalogs keep custom fields and choices across restarts without a write on read',()=>{
  const saved=structuredClone(baseRegistration)
  delete saved.itemProtocol
  for(const group of saved.categories){delete group.main;delete group.history}
  saved.categories[3].fields.shift()
  saved.categories[1].fields[0].shape.members=saved.categories[1].fields[0].shape.members.filter(m=>['name','level','condition','cost'].includes(m.id))
  saved.categories[0].fields[4].shape.members[1].shape.choices.push('计划')
  const lang={id:'languages',label:'语言',shape:'labels',many:false,example:['官话']}
  saved.categories[0].fields.push(lang)
  saved.revision=3
  const profile=mkdtempSync(join(tmpdir(),'lg-pre-items-'))
  mkdirSync(join(profile,'lg-storydata'))
  const db=new DatabaseSync(join(profile,'lg-storydata/registration.sqlite3'))
  db.exec('CREATE TABLE revisions(revision INTEGER PRIMARY KEY,token TEXT UNIQUE,catalog TEXT NOT NULL)')
  db.prepare("INSERT INTO revisions VALUES(3,'saved',?)").run(JSON.stringify(saved))
  const current=createProtocolEditor(profile).read()
  assert.equal(current.revision,3)
  assert.equal(current.categories[3].fields[0].id,'knowledge')
  assert.deepEqual(current.categories[0].fields.at(-1),lang)
  assert.ok(current.categories[0].fields[4].shape.members[1].shape.choices.includes('计划'))
  assert.deepEqual(JSON.parse(db.prepare('SELECT catalog FROM revisions').get().catalog),saved)
  db.close()
  const custom={...lang,id:'knowledge',label:'地方传说'}
  saved.categories[3].fields.push(custom)
  const upgraded=effectiveRegistration(saved).categories[3]
  assert.deepEqual(upgraded.fields.filter(f=>f.id==='knowledge'),[custom])
  assert.equal(itemExample(upgraded),null)
})

test('a profile change preserves unmentioned items, their citations and stable revision, even after review',()=>{
  const {api,path,read,commit,propose,sources,approve}=setup()
  commit('profile',0,1,names,create('age','age',26),create('job','identity',{name:'船工',period:'当前'}))
  const {token}=propose('profile',1,2,{op:'update',key:'job',structured:{period:'过去'}},create('new','identity',{name:'医师',period:'当前'}))
  assert.equal(read().entries.length,3)
  assert.throws(()=>api.commit(path,token),/审查/)
  assert.throws(()=>api.review(path,token,{decision:'approved',reason:'原作者'},'analyst'),/独立/)
  approve(token)
  assert.equal(read().revision,1)
  api.commit(path,token)
  assert.deepEqual(read().entries.map(e=>[e.key,e.changedAtRevision]),[['name',1],['age',1],['job',2],['new',2]])
  assert.deepEqual(read().entries[2].structured,{name:'船工',period:'过去'})
  assert.deepEqual(sources('name',2),[texts[0]])
  assert.deepEqual(sources('job',2),texts.slice(0,2))
  assert.deepEqual(sources('new',2),[texts[1]])
  assert.equal(propose('profile',2,2,{op:'update',key:'age',structured:26}).status,'no_change')
  assert.equal(read().revision,2)
})

test('skill progress, application, suspension, recovery and supporting citations have separate effects',()=>{
  const {api,path,read,propose,commit,sources}=setup()
  commit('ability',0,3,skill)
  assert.throws(()=>propose('ability',1,3,{...skill,key:'another-fire'}),/沿用/)
  commit('ability',1,4,{op:'extend',key:'fire',structured:{uses:['烧制陶罐']}})
  assert.throws(()=>propose('ability',2,4,{op:'extend',key:'fire',structured:{performance:'重复'}}),/补充/)
  commit('ability',2,5,{op:'update',key:'fire',structured:{level:'熟练',performance:'能熟练控火。'}})
  assert.deepEqual(read().entries[0].structured,{name:'控火',level:'熟练',performance:'能熟练控火。',uses:['烧制陶罐']})
  assert.deepEqual(new Set(sources('fire',3)),new Set(texts.slice(2,5)))
  const attr=member=>api.entrySources(path,{id:'person',module:'core@2.ability',revision:3,key:'fire',member}).map(e=>e.quote)
  assert.deepEqual(attr('performance'),[texts[4]])
  assert.deepEqual(attr('uses'),[texts[3]])
  assert.throws(()=>attr('cost'),/属性/)
  commit('ability',3,6,{op:'suspend',key:'fire',reason:'伤势未愈'})
  assert.equal(read().entries[0].suspended,'伤势未愈')
  assert.equal(read().entries[0].structured.level,'熟练')
  commit('ability',4,7,{op:'update',key:'fire',resume:true})
  assert.equal(read().entries[0].suspended,undefined)
  assert.ok(!sources('fire',5).includes(texts[5]))
  assert.ok(sources('fire',5).includes(texts[6]))
  const prior=read()
  assert.equal(propose('ability',5,7,{op:'support',key:'fire'}).status,'no_change')
  commit('ability',5,6,{op:'support',key:'fire'})
  assert.deepEqual(read().entries,prior.entries)
  assert.equal(read().text,prior.text)
  assert.ok(sources('fire',6).includes(texts[5]))
  assert.equal(propose('ability',6,6,{op:'support',key:'fire'}).status,'no_change')
})

test('one belief changes while an inferred explanation requires a distinct topic and explicit retirement',()=>{
  const {api,path,read,commit,propose,sources}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  const update={op:'update',key:'alive',structured:{conclusion:'学生还活着。'}}
  commit('state',1,9,update)
  assert.deepEqual(sources('alive',1),[texts[7]])
  assert.deepEqual(sources('alive',2),[texts[8]])
  assert.equal(read().entries[0].structured.method,'亲见')
  assert.throws(()=>propose('state',2,9,create('duplicate','knowledge',knowledge)),/沿用/)
  assert.throws(()=>propose('state',2,10,{...update,structured:{topic:'替身'}}),/另建/)
  commit('state',2,10,create('substitute','knowledge',{...knowledge,topic:'行刑对象',conclusion:'死者是替身。',method:'推断'}))
  assert.deepEqual(read().entries.map(e=>e.structured.method),['亲见','推断'])
  commit('state',3,10,{op:'retire',key:'substitute',reason:'不再纳入当前档案'})
  assert.deepEqual(read().entries.map(e=>e.key),['alive'])
  assert.deepEqual(sources('substitute',3),[texts[9]])
  assert.equal(api.history(path,{id:'person',module:'core@2.state'})[0].item.operations[0].reason,'不再纳入当前档案')
  assert.equal(api.history(path,{id:'person',module:'core@2.state'}).at(-1).item.entries[0].structured.conclusion,'学生已死。')
})

test('mixed formats and malformed operations fail, independent keys can advance, expired changes never land',()=>{
  const {api,path,books,read,batch,commit,propose,approve}=setup()
  commit('profile',0,1,names,create('age','age',26))
  const age={op:'update',key:'age',structured:27}
  const raw=batch('profile',1,2,age)
  const replace=(change)=>api.propose(path,{...raw,changes:[change]},'analyst')
  const row={key:'age',facet:'age',sources:[1],structured:27}
  assert.throws(()=>replace({...raw.changes[0],entries:[row]}),/混用/)
  const {operations,...full}=raw.changes[0]
  assert.throws(()=>replace({...full,entries:[row]}),/遗漏/)
  assert.throws(()=>replace({...raw.changes[0],module:'core@1.identity'}),/新版/)
  for(const op of [names,{...age,extra:'bad'},{...age,sources:[2]},{...age,key:'missing'},
    {...age,structured:-3},{...age,op:'support'},{...age,op:'retire'},{...age,op:'overwrite'},
    {op:'suspend',key:'age',reason:'无依据'},{op:'create',key:'age2',facet:'age',structured:26}]){
    assert.throws(()=>propose('profile',1,2,op))
  }
  assert.throws(()=>propose('profile',1,2,age,age),/一次/)
  const {token}=propose('profile',1,2,age)
  approve(token)
  commit('profile',1,1,{op:'extend',key:'name',structured:{aliases:['大夫']}})
  assert.deepEqual(read().entries[0].structured.aliases,['阿枝','大夫'])
  api.commit(path,token)
  assert.deepEqual(read().entries.map(e=>e.changedAtRevision),[2,3])
  assert.deepEqual(read().entries[0].structured.aliases,['阿枝','大夫'])
  const pending=propose('profile',3,2,{...age,structured:28})
  approve(pending.token)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=21").run())
  assert.throws(()=>api.commit(path,pending.token),/原文/)
  assert.equal(read().entries[1].structured,27)
})

test('omitted and explicitly unknown members are distinct, nested custom fields merge safely',()=>{
  const field={id:'speech',label:'口音',many:false,shape:{members:[
    {id:'dialect',label:'方言',shape:{members:[
      {id:'name',label:'名称',shape:'label'},{id:'region',label:'区域',shape:'label',optional:true}
    ]}},{id:'context',label:'情境',shape:'label',optional:true}
  ]},example:{dialect:{name:'乡音'}}}
  const catalog=applyOperation(baseRegistration,{type:'add_field',category:'profile',field})
  const {commit,read,sources}=setup(catalog)
  commit('profile',0,1,create('dialect','speech',field.example))
  commit('profile',1,2,{op:'update',key:'dialect',structured:{context:null}})
  assert.equal(read().entries[0].structured.context,null)
  commit('profile',2,3,{op:'extend',key:'dialect',structured:{dialect:{region:'北岸'}}})
  commit('profile',3,4,{op:'update',key:'dialect',structured:{dialect:{name:'北岸话'}}})
  assert.deepEqual(read().entries[0].structured,{dialect:{name:'北岸话',region:'北岸'},context:null})
  assert.ok(sources('dialect',4).includes(texts[2]))
})

test('a compatible full submission retains unchanged item versions and stale unused evidence fails closed',()=>{
  const {api,path,batch,approve,commit,read}=setup()
  commit('profile',0,1,names,create('age','age',26))
  const packet=batch('profile',1,2,{op:'update',key:'age',structured:27})
  const item=packet.changes[0]
  item.evidence.push({...item.evidence[0],quote:'错误依据'})
  assert.throws(()=>api.propose(path,packet,'analyst'),/原文依据/)
  item.evidence[1]=batch('profile',0,1,names).changes[0].evidence[0]
  delete item.operations
  item.entries=[{key:'name',facet:'names',structured:names.structured,sources:[2]},{key:'age',facet:'age',structured:27,sources:[1]}]
  const {token}=api.propose(path,packet,'analyst')
  approve(token)
  api.commit(path,token)
  assert.deepEqual(read().entries.map(e=>e.changedAtRevision),[1,2])
})

test('legacy full revisions without field maps fall back to the cited item for a member query',()=>{
  const {api,path,batch,approve,commit}=setup()
  commit('ability',0,3,skill)
  const packet=batch('ability',1,5,skill)
  const item=packet.changes[0]
  delete item.operations
  item.entries=[{key:'fire',facet:'skill',structured:{name:'控火',level:'熟练'},sources:[1]}]
  const {token}=api.propose(path,packet,'analyst')
  approve(token)
  api.commit(path,token)
  const query={id:'person',module:'core@2.ability',revision:2,key:'fire'}
  assert.deepEqual(api.entrySources(path,{...query,member:'level'}).map(s=>s.quote),[texts[4]])
  assert.throws(()=>api.entrySources(path,{...query,member:'cost'}),/属性/)
  commit('ability',2,4,{op:'extend',key:'fire',structured:{uses:['烧制陶罐']}})
  assert.deepEqual(api.entrySources(path,{...query,revision:3,member:'level'}).map(s=>s.quote),[texts[4]])
})

test('resetting an optional nested value keeps its previous citations only in the old revision',()=>{
  const field={id:'origin',label:'原籍',many:false,shape:{members:[
    {id:'place',label:'地名',shape:'label'},
    {id:'details',label:'细节',shape:{members:[{id:'port',label:'港口',shape:'label'}]},optional:true}
  ]},example:{place:'北岸',details:{port:'北港'}}}
  const catalog=applyOperation(baseRegistration,{type:'add_field',category:'profile',field})
  const {api,path,commit}=setup(catalog)
  commit('profile',0,1,create('origin','origin',field.example))
  commit('profile',1,2,{op:'update',key:'origin',structured:{details:null}})
  const proof=(revision,member)=>api.entrySources(path,{id:'person',module:'core@2.profile',revision,key:'origin',member}).map(s=>s.quote)
  assert.deepEqual(proof(1,'details'),[texts[0]])
  assert.deepEqual(proof(2,'place'),[texts[0]])
  assert.deepEqual(proof(2,'details'),[texts[1]])
})

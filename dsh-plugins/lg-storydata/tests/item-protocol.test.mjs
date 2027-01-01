import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../src/service.js'
import {mainQuotes} from '../src/main-quotes.js'
import {retiredBeliefs} from '../src/retired-beliefs.js'
import {bookInventory,earlierInventory} from '../src/inventory.js'
import {digest} from '../src/contracts.js'
import {sourceCheck} from '../src/storage.js'
import {baseRegistration,beliefTopicIssue,applyOperation,checkShape,checkValue,effectiveRegistration} from '../src/registration.js'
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

function bondFixture(){
  const scene=setup()
  const {path,api,batch,approve}=scene
  function introduce(id,title,aliases=[]){
    const packet=batch('profile',0,1,create('names','names',{primary:title,...aliases.length&&{aliases}}))
    Object.assign(packet.changes[0],{id,title})
    const {token}=api.propose(path,packet,'author')
    approve(token)
    api.commit(path,token)
  }
  function link(target,target_id,key='one'){
    return {...create(key,'bond',{target,kind:'同伴',attitude:'信任'}),...target_id&&{target_id}}
  }
  function pending(...args){
    const {token}=scene.propose('relation',...args)
    approve(token)
    return token
  }
  function automated(...args){return api.commit(path,pending(...args),{requireUniqueRelations:true})}
  return {...scene,introduce,link,pending,automated}
}

test('check the reviewed target against the live character names at commit, including same-name aliases and manual IDs',()=>{
  const {path,api,pending,introduce,link,read}=bondFixture()
  introduce('mentor','林澈',['老师'])
  introduce('other','许舟')
  const mismatch=pending(0,1,link('老师','other'))
  assert.throws(()=>api.commit(path,mismatch,{requireUniqueRelations:true}),/对象/)
  const first=pending(0,1,link('林澈'))
  const chosen=pending(0,1,link('林澈','mentor'))
  introduce('new','陆南',['林澈'])
  assert.throws(()=>api.commit(path,first,{requireUniqueRelations:true}),/对象/)
  assert.throws(()=>api.commit(path,chosen,{requireUniqueRelations:true}),/对象/)
  assert.equal(api.inspect(path,chosen).status,'approved')
  api.commit(path,chosen)
  assert.equal(read().entries[0].target_id,'mentor')
  assert.equal(api.commit(path,chosen).status,'committed')
})

test('unrelated names, separately rejected changes, valid aliases and retiring a legacy name',()=>{
  const {path,api,propose,approve,automated,introduce,link,read,books}=bondFixture()
  introduce('mentor','林澈',['小林'])
  introduce('other','许舟')
  const {token}=propose('relation',0,1,link('林澈'),link('许舟','mentor','bad'))
  const {review_items}=api.inspect(path,token)
  api.review(path,token,{items:review_items.map(({ref,key})=>({
    ref,decision:key==='bad'?'rejected':'approved',reason:'逐项核对。'}))},'reviewer')
  api.commit(path,token,{requireUniqueRelations:true})
  assert.deepEqual(read().entries.map(e=>e.key),['one'])
  assert.throws(()=>automated(1,2,{op:'update',key:'one',structured:{target:'许舟'}}),/对象/)
  assert.throws(()=>automated(1,2,link('沈枝',undefined,'self')),/对象/)
  automated(1,2,{op:'update',key:'one',structured:{target:'小林'}})
  introduce('namesake','小林')
  automated(2,3,link('许舟','other','two'))
  const bonds=bookInventory(books,path,{sourceDetails:true,pageOnly:true}).items.filter(i=>i.facet==='bond')
  assert.deepEqual(bonds.map(row=>[row.key,!!row.targetAmbiguous]),[['one',true],['two',false]])
  assert.equal(bonds[0].beliefProof,undefined)
  const close=propose('relation',3,4,{op:'retire',key:'one',reason:'结束过时称呼。'})
  approve(close.token)
  assert.throws(()=>api.commit(path,close.token,{requireUniqueRelations:true}),/关系对象/)
  api.commit(path,close.token)
  assert.deepEqual(read().entries.map(e=>e.key),['two'])
})

test('a name created in the same batch counts only as approved and an alias removed after review no longer qualifies',()=>{
  const {path,api,approve,batch,link,read,pending}=bondFixture()
  function profile(revision,aliases){
    const op=revision?{op:'update',key:'id',structured:{aliases}}:create('id','names',{primary:'林澈',aliases})
    return {...batch('profile',revision,1,op).changes[0],id:'boatman',title:'林澈'}
  }
  const first=batch('relation',0,1,link('阿澈','boatman'))
  first.changes.push(profile(0,['阿澈']))
  const issued=api.propose(path,first,'a')
  approve(issued.token)
  api.commit(path,issued.token,{requireUniqueRelations:true})
  assert.equal(read().entries[0].target_id,'boatman')
  const update=pending(1,2,{op:'update',key:'one',structured:{attitude:'警惕'}})
  const rename=api.propose(path,{...first,changes:[profile(1,['船长'])]},'a')
  approve(rename.token)
  api.commit(path,rename.token)
  assert.throws(()=>api.commit(path,update,{requireUniqueRelations:true}),/关系对象/)
  assert.equal(read().entries[0].structured.attitude,'信任')
})

test('relation list and reverse reads carry only their own evidence status when a sibling source expires',()=>{
  const {path,api,introduce,link,read,commit,books}=bondFixture()
  introduce('mentor','林澈')
  introduce('other','许舟')
  commit('relation',0,1,link('林澈','mentor'))
  commit('relation',1,2,link('许舟','other','two'))
  const list=()=>api.main(path,{section:'people',relations_only:true}).items[0]
  const back=id=>api.registeredCharacter(path,{id}).incomingRelations[0]
  assert.equal(list().freshness,'current')
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=20").run())
  assert.equal(list().freshness,'stale')
  assert.deepEqual(list().entries.map(e=>[e.key,e.freshness]),[['one','stale'],['two','current']])
  assert.equal(read().entryProof.two.freshness,'current')
  assert.deepEqual(back('other').entries.map(e=>[e.key,e.freshness]),[['two','current']])
  assert.equal(back('other').entryProof,undefined)
  assert.deepEqual(back('mentor').entries.map(e=>[e.key,e.freshness]),[['one','stale']])
})

test('a bond exposes just its reviewed quotations, following an edited attitude without borrowing another relationship',()=>{
  const {books,path,commit,link,introduce}=bondFixture()
  introduce('one','林澈')
  introduce('two','许舟')
  commit('relation',0,1,link('林澈','one','mentor'))
  commit('relation',1,2,link('许舟','two','friend'))
  commit('relation',2,3,{op:'update',key:'mentor',structured:{attitude:'警惕'}})
  const query={id:'person',module:'core@2.relation',key:'mentor',revision:3,section:'people'}
  const source=patch=>mainQuotes(books,path,{...query,...patch})
  const result=source()
  assert.equal(result.total,2)
  assert.deepEqual(result.items.map(r=>r.quote),[texts[0],texts[2]])
  assert.deepEqual(result.items.map(r=>r.members),[['target','kind'],['attitude']])
  for(const patch of [{id:'one'},{key:'missing'},{revision:2},{scope:'verified-members'},{paragraph:1}])
    assert.throws(()=>source(patch))
  commit('relation',3,4,{op:'retire',key:'friend',reason:'关系终止。'})
  assert.throws(()=>source({key:'friend',revision:4}))
  assert.throws(()=>source())
  assert.equal(source({revision:4}).total,2)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=22").run())
  assert.throws(()=>source({revision:4}))
})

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

test('a cleared skill limit keeps its exact prior and replacement sources across unrelated updates',()=>{
  const {api,books,path,commit,read}=setup()
  const other=create('pottery','skill',{name:'制陶',level:'入门'})
  commit('ability',0,3,{...skill,structured:{...skill.structured,level:'初学'}},other)
  commit('ability',1,6,{op:'update',key:'fire',structured:{limit:'伤势未愈，不能生火。'}})
  commit('ability',2,7,{op:'update',key:'fire',structured:{limit:null}})
  commit('ability',3,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  const prior=()=>read().entryProof.fire.previousSkill
  const limit={value:'伤势未愈，不能生火。',revision:2,chapters:[9],updatedChapters:[10]}
  assert.deepEqual(prior().limit,limit)
  assert.deepEqual(prior().level,{value:'初学',revision:3,chapters:[6],updatedChapters:[8]})
  commit('ability',4,4,{op:'update',key:'pottery',structured:{level:'熟练'}})
  commit('ability',5,4,{op:'extend',key:'fire',structured:{uses:['烧陶']}})
  assert.deepEqual(prior().limit,limit)
  assert.equal(read().entryProof.pottery.previousSkill.level.value,'入门')
  assert.equal(read().entryProof.pottery.previousSkill.limit,undefined)
  assert.doesNotMatch(JSON.stringify(prior()),/制陶|入门|token|actor|document_id|quote|version_id|sha256/)
  assert.doesNotMatch(JSON.stringify(api.main(path,{id:'person'})),/previousSkill|伤势未愈|初学/)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=25").run())
  assert.equal(prior().limit,undefined)
  assert.equal(prior().level.value,'初学')
  // After archiving chapter 9, the replacement passage moves from 10 to 9.
  assert.deepEqual(read().entryProof.fire.removals,{limit:{revision:2,updatedChapters:[9]}})
  assert.doesNotMatch(JSON.stringify(read().entryProof.fire),/伤势未愈/)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=26").run())
  assert.equal(prior(),undefined)
  assert.equal(read().entryProof.fire.removals,undefined)
})

test('a changed use leaves verified limit history available, never an invalid limit or a stale identity',()=>{
  const {api,books,path,commit,read}=setup()
  commit('ability',0,3,{...skill,structured:{...skill.structured,level:'初学'}})
  commit('ability',1,6,{op:'update',key:'fire',structured:{limit:'伤势未愈，不能生火。'}})
  commit('ability',2,7,{op:'update',key:'fire',structured:{limit:null}})
  commit('ability',3,4,{op:'extend',key:'fire',structured:{uses:['烧陶']}})
  commit('ability',4,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  const proof=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire
  const row=()=>bookInventory(books,path,{sourceDetails:true,skillProofs:true,pageOnly:true}).items[0].skillProof
  const change=(n,text='改稿。')=>books.changeState(path,db=>db.prepare('UPDATE document_versions SET content=? WHERE id=?').run(text,n+19))
  const history=proof().previousSkill
  assert.equal(history.limit.value,'伤势未愈，不能生火。')
  change(4)
  assert.equal(proof().freshness,'stale')
  assert.deepEqual(proof().fields.uses,[])
  assert.equal(proof().removals,undefined)
  assert.deepEqual(proof().previousSkill,history)
  assert.deepEqual(row().previousSkill,history)
  assert.equal(read().entryProof.fire.previousSkill,undefined)
  change(6)
  assert.deepEqual(proof().previousSkill,{level:history.level})
  assert.deepEqual(proof().removals.limit,{revision:2,updatedChapters:[10],updatedSourcePositions:[{chapter:10,paragraph:1}]})
  assert.doesNotMatch(JSON.stringify(row()),/伤势未愈/)
  change(6,texts[5])
  change(7)
  assert.deepEqual(proof().previousSkill,{level:history.level})
  assert.equal(proof().removals,undefined)
  assert.deepEqual(proof().fields.limit,[])
  assert.deepEqual(row(),proof())
  change(7,texts[6])
  change(3)
  assert.equal(proof().previousSkill,undefined)
  assert.equal(row().previousSkill,undefined)
})

test('skill history never crosses a retirement, changed identity or rejected proposal',()=>{
  const {api,path,commit,propose,read}=setup()
  const limited={...skill,structured:{...skill.structured,limit:'仅限掌心。'}}
  commit('ability',0,3,limited)
  const clear={op:'update',key:'fire',structured:{limit:null}}
  const {token}=propose('ability',1,7,clear)
  api.review(path,token,{decision:'rejected',reason:'证据不足。'},'reviewer')
  assert.equal(read().entryProof.fire.previousSkill,undefined)
  commit('ability',1,6,{op:'retire',key:'fire',reason:'撤下事项。'})
  commit('ability',2,3,skill)
  assert.equal(read().entryProof.fire.previousSkill,undefined)
  commit('ability',3,4,{op:'update',key:'fire',structured:{name:'制陶',performance:'烧制陶罐。'}})
  assert.equal(read().entryProof.fire.previousSkill,undefined)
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

test('the dossier shows previous reviewed beliefs, skipping unrelated, support and scope edits',()=>{
  const {api,path,commit,read,propose}=setup()
  commit('state',0,8,create('alive','knowledge',{...knowledge,method:'听闻'}))
  assert.equal(read().entryProof.alive.previousBelief,undefined)
  commit('state',1,7,{op:'support',key:'alive'})
  commit('state',2,10,create('who','knowledge',{...knowledge,topic:'行刑对象',method:'推断',conclusion:'替身。'}))
  const previous=read()
  assert.equal(previous.entryProof.alive.previousBelief,undefined)
  commit('state',3,9,{op:'update',key:'alive',structured:{conclusion:'学生还活着。',method:'亲见'}})
  commit('state',4,9,{op:'update',key:'alive',scope:'重逢后'})
  commit('state',5,10,create('wound','condition','手腕受伤。'))
  const {token}=propose('state',6,7,{op:'update',key:'alive',structured:{conclusion:'退回的内容。'}})
  api.review(path,token,{decision:'rejected',reason:'证据不足。'},'reviewer')
  const current=read()
  assert.equal(current.revision,6)
  assert.deepEqual(current.entryProof.alive.previousBelief,{
    revision:3,conclusion:'学生已死。',method:'听闻',stance:'相信',chapters:previous.entryProof.alive.chapters
  })
  assert.equal(current.entryProof.who.previousBelief,undefined)
  assert.equal(current.entryProof.wound.previousBelief,undefined)
  assert.equal(current.entries.find(e=>e.key==='alive').structured.conclusion,'学生还活着。')
  assert.doesNotMatch(JSON.stringify(current),/退回的内容|actor|reviewer|token|version_id|quote|sha256|document_id|paragraph/)
  assert.doesNotMatch(JSON.stringify(api.main(path,{id:'person'})),/previousBelief|学生已死/)
  assert.throws(()=>api.registeredCharacter(path,{id:'person',revision:3}),/人物档案/)
  assert.deepEqual(api.registeredCharacter(path,{id:'other'}).items,[])
  commit('state',6,10,{op:'update',key:'alive',structured:{stance:'怀疑'}})
  assert.deepEqual(read().entryProof.alive.previousBelief,{
    revision:6,conclusion:'学生还活着。',method:'亲见',stance:'相信',chapters:current.entryProof.alive.chapters
  })
  assert.deepEqual(read().entryProof.alive.earlierBeliefs,[current.entryProof.alive.previousBelief])
  assert.doesNotMatch(JSON.stringify(api.main(path,{id:'person'})),/earlierBeliefs|previousBelief|学生已死/)
})

test('a method correction does not hide the original judgment or revive a stale citation',()=>{
  const {books,path,commit,read}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  commit('state',1,9,{op:'update',key:'alive',structured:{conclusion:'学生还活着。',method:'推断'}})
  commit('state',2,10,{op:'update',key:'alive',structured:{method:'亲见'}})
  const proof=read().entryProof.alive
  assert.equal(proof.previousBelief.method,'推断')
  assert.equal(proof.earlierBeliefs.length,1)
  assert.equal(proof.earlierBeliefs[0].conclusion,knowledge.conclusion)
  assert.equal(proof.earlierBeliefs[0].revision,1)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=27").run())
  assert.equal(read().entryProof.alive.earlierBeliefs,undefined)
  assert.equal(read().entryProof.alive.previousBelief.revision,2)
})

test('current projections bound long trails without changing the stored revision count',()=>{
  const {commit,read}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  for(let revision=1;revision<=9;revision++)
    commit('state',revision,revision%2?9:8,{op:'update',key:'alive',structured:{stance:revision%2?'不确定':'相信'}})
  const current=read()
  assert.equal(current.revision,10)
  assert.deepEqual(current.entryProof.alive.earlierBeliefs.map(x=>x.revision),[8,7,6,5,4])
})

test('retiring a key, changing its bound identity or using a custom field breaks the belief trail',()=>{
  const catalog=structuredClone(baseRegistration)
  const {commit,read}=setup(catalog)
  commit('state',0,8,create('alive','knowledge',knowledge))
  commit('state',1,9,{op:'retire',key:'alive',reason:'旧记录退役。'})
  commit('state',2,9,create('alive','knowledge',{...knowledge,conclusion:'学生还活着。'}))
  assert.equal(read().entryProof.alive.previousBelief,undefined)
  commit('state',3,9,{op:'update',key:'alive',target_id:'person',structured:{stance:'怀疑'}})
  assert.equal(read().entryProof.alive.previousBelief,undefined)
  commit('state',4,10,{op:'update',key:'alive',structured:{stance:'相信'}})
  assert.equal(read().entryProof.alive.previousBelief.stance,'怀疑')
  delete catalog.categories.find(c=>c.id==='state').fields.find(f=>f.id==='knowledge').kind
  assert.equal(read().entryProof.alive.previousBelief,undefined)
})

test('earlier sources never bridge a retired item, rebound identity or suspended skill',()=>{
  const {books,path,commit,read}=setup()
  const findSource=n=>earlierInventory(books,path,{chapter:n+19,number:n+3}).items
  commit('state',0,8,create('alive','knowledge',knowledge))
  commit('state',1,9,{op:'retire',key:'alive',reason:'不再采用。'})
  commit('state',2,9,create('alive','knowledge',{...knowledge,conclusion:'学生还活着。'}))
  assert.equal(read().entryProof.alive.previousBelief,undefined)
  assert.deepEqual(findSource(8),[])
  commit('state',3,10,{op:'update',key:'alive',target_id:'person',structured:{stance:'怀疑'}})
  assert.deepEqual(findSource(9),[])
  commit('state',4,10,{op:'update',key:'alive',structured:{stance:'否认'}})
  const [row]=findSource(10)
  assert.equal(row.previous.stance,'怀疑')
  assert.equal(row.current.stance,'否认')
  assert.equal(row.current.conclusion,row.previous.conclusion)
  commit('ability',0,3,create('fire','skill',{name:'引火',level:'初学'}))
  commit('ability',1,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  assert.equal(findSource(3)[0].current.value,'熟练')
  commit('ability',2,6,{op:'suspend',key:'fire',reason:'伤势未愈'})
  assert.deepEqual(findSource(3),[])
  commit('ability',3,7,{op:'update',key:'fire',resume:true})
  assert.deepEqual(findSource(3),[])
})

test('a stale current or previous citation hides the comparison without reviving an older version',()=>{
  for(const source of [28,29]){
    const {books,path,commit,read}=setup()
    commit('state',0,8,create('alive','knowledge',knowledge))
    commit('state',1,9,{op:'update',key:'alive',structured:{conclusion:'学生还活着。'}})
    commit('state',2,10,{op:'update',key:'alive',structured:{stance:'不确定'}})
    assert.equal(read().entryProof.alive.previousBelief.revision,2)
    books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=?").run(source))
    const proof=read().entryProof.alive
    assert.equal(proof.previousBelief,undefined)
    assert.equal(proof.earlierBeliefs,undefined)
    assert.equal(proof.freshness,source===28?'current':'stale')
  }
})

test('a unique surviving copy cannot disambiguate a paragraph repeated in the old version',()=>{
  const {books,path}=setup()
  const old=texts[7]+'\n'+texts[7]
  const source={version_id:27,document_id:27,paragraph:1,sha256:digest(old),quote:texts[7]}
  books.changeState(path,db=>{
    db.prepare("UPDATE document_versions SET content=? WHERE id=27").run(old)
    const id=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES (27,2,'draft',?,'修订','2026-11-08')")
      .run('新插入的段落。\n'+texts[7]).lastInsertRowid)
    db.prepare('UPDATE documents SET active_version_id=? WHERE id=27').run(id)
  })
  books.readState(path,db=>{
    const check=sourceCheck(db,{manuscript:true})
    assert.equal(check(source),false)
    assert.deepEqual(check.reviewPosition(source),{sameText:false,repeatedText:true})
    assert.equal(check.reviewPosition({...source,quote:'无此引文。'}),undefined)
    assert.equal(check.reviewPosition({...source,document_id:28}),undefined)
    assert.equal(sourceCheck(db).reviewPosition,undefined)
  })
})

test('review locations compare the full old paragraph and never mark a new edition as proof',()=>{
  for(const [content,result] of [
    [texts[7]+'\n改写其他段。',{sameText:true}],
    ['他没有说'+texts[7],{sameText:false}],
    ['插入一句。\n\n　'+texts[7]+'　',{sameText:false,matchingParagraph:2}],
    ['插入一句。\n'+texts[7]+'\n'+texts[7],{sameText:false,repeatedText:true}],
    ['插入一句。\n他说'+texts[7],{sameText:false}]
  ]){
    const {books,path,read,api,commit}=setup()
    commit('state',0,8,create('alive','knowledge',knowledge))
    const detail=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.alive
    const item=()=>bookInventory(books,path,{sourceDetails:true,pageOnly:true}).items[0]
    const edition=books.changeState(path,db=>{
      const id=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES (27,2,'draft',?,'修订','2026-11-08')").run(content).lastInsertRowid)
      db.prepare('UPDATE documents SET active_version_id=? WHERE id=27').run(id)
      return id
    })
    assert.ok(edition>29)
    assert.equal(detail().freshness,'stale')
    assert.equal(detail().sourcePositions,undefined)
    assert.equal(item().beliefProof,undefined)
    assert.deepEqual(item().reviewLocations,[{chapter:11,paragraph:1,...result}])
    assert.deepEqual(detail().reviewLocations,item().reviewLocations)
    assert.equal(read().entryProof.alive.reviewLocations,undefined)
    assert.equal(bookInventory(books,path,{}).items[0].reviewLocations,undefined)
    books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='历史文档不符' WHERE id=27").run())
    assert.equal(detail().reviewLocations,undefined)
    assert.equal(item().reviewLocations,undefined)
  }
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

test('both detailed readers show the continuous states of one skill member. A simple read stays bounded',()=>{
  const {api,books,path,commit,read,batch,approve}=setup()
  const fire=(revision,chapter,structured)=>commit('ability',revision,chapter,{op:'update',key:'fire',structured})
  const packet=batch('ability',0,5,{...skill,sources:[1,2],field_sources:{name:[1],performance:[2]}})
  packet.changes[0].evidence.push(batch('ability',0,3).changes[0].evidence[0])
  const {token}=api.propose(path,packet,'analyst')
  approve(token)
  api.commit(path,token)
  fire(1,4,{performance:'能把陶土烧成陶罐。'})
  commit('ability',2,4,create('pottery','skill',{name:'制陶',performance:'塑形。'}))
  fire(3,5,{level:'熟练'})
  fire(4,7,{performance:'伤后重新掌控火焰。'})
  const trail=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire.previousSkill.performance
  const record=()=>bookInventory(books,path,{sourceDetails:true,skillProofs:true,pageOnly:true}).items.find(e=>e.key==='fire').skillProof.previousSkill.performance
  const current=trail()
  assert.deepEqual(record(),current)
  assert.equal(current.revision,4)
  assert.equal(current.value,'能把陶土烧成陶罐。')
  assert.deepEqual(current.earlier,[{revision:1,value:skill.structured.performance,chapters:[6],updatedChapters:[7],
    sourcePositions:[{chapter:6,paragraph:1}],updatedSourcePositions:[{chapter:7,paragraph:1}]}])
  assert.equal(read().entryProof.fire.previousSkill.performance.earlier,undefined)
  assert.doesNotMatch(JSON.stringify(current),/塑形|制陶|document_id|version_id|quote|sha256|token/)
  assert.doesNotMatch(JSON.stringify(api.main(path,{id:'person'})),/previousSkill|能把陶土烧成陶罐|能在掌心生火/)
  // Changing only the oldest proof hides only its value.
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=22").run())
  assert.equal(trail().earlier,undefined)
  assert.equal(trail().value,current.value)
  assert.deepEqual(record(),trail())
})

test('earlier skill values stop at a withdrawal or a suspension, and retain at most six changes',()=>{
  const {api,path,commit}=setup()
  const update=(revision,limit)=>commit('ability',revision,revision%2?4:5,{op:'update',key:'fire',structured:{limit}})
  const history=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire.previousSkill
  commit('ability',0,3,{...skill,structured:{...skill.structured,limit:'只限掌心。'}})
  update(1,null)
  update(2,'新的限制。')
  update(3,'修订新限制。')
  assert.equal(history().limit.value,'新的限制。')
  assert.equal(history().limit.earlier,undefined)
  commit('ability',4,6,{op:'suspend',key:'fire',reason:'受伤'})
  assert.equal(history(),undefined)
  commit('ability',5,7,{op:'update',key:'fire',resume:true})
  update(6,'恢复时的限制。')
  assert.equal(history().limit.earlier,undefined)
  for(let n=7;n<16;n++)update(n,'第'+n+'次限制。')
  const head=history().limit
  assert.deepEqual([head,...head.earlier].map(e=>e.revision),[15,14,13,12,11,10])
})

test('continuation and the dossier apply the same book-scoped review hold',()=>{
  const {path,books,commit}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  const calls=[]
  const reviewed=createOutline(books,undefined,scope=>{
    calls.push(scope)
    return {keys:scope.path===path?['alive']:[]}
  })
  const request={after:13,chapters:[{number:13,document_id:29,version_id:29,paragraphs:[texts[9]]}],brief:'接下来沈枝怎么办'}
  const panel=reviewed.registeredCharacter(path,{id:'person',sourceDetails:true})
  assert.equal(panel.items[0].entryProof.alive.reviewPending,true)
  const plan=reviewed.continuationReferences(path,request)
  assert.deepEqual(reviewed.continuationHints(path,request).pending,[{holder:'person',sources:[{chapter:11,paragraph:1}]}])
  assert.equal(calls[0].path,path)
  assert.deepEqual(calls[1],calls[0])
  assert.equal(plan,undefined)
  // A different copy can have the same book ID, item and revision.
  const copy=path+'-copy'
  const other=createOutline({readState:(_p,f)=>books.readState(path,f)},undefined,
    scope=>({keys:scope.path===path?['alive']:[]}))
  assert.equal(other.continuationReferences(copy,request).items[0].value.conclusion,knowledge.conclusion)
})

test('author continuation uses current supported items only, without inferring a historical Main',()=>{
  const {api,path,books,commit,propose,approve}=setup()
  const chapters=[{number:13,document_id:29,version_id:29,paragraphs:[texts[9]]}]
  const request={after:13,chapters,brief:'接下来沈枝怎么办'}
  const read=(service=api,options=request)=>service.continuationReferences(path,options)
  assert.equal(read(),undefined)
  commit('state',0,8,create('alive','knowledge',knowledge))
  const change={op:'update',key:'alive',structured:{conclusion:'学生还活着。'}}
  const {token}=propose('state',1,9,change)
  approve(token)
  assert.equal(read().items[0].value.conclusion,knowledge.conclusion)
  api.commit(path,token)
  const updated=read()
  assert.equal(updated.items.length,1)
  assert.equal(updated.items[0].value.conclusion,'学生还活着。')
  assert.ok(updated.items[0].sources.some(p=>p.chapter===12))
  assert.doesNotMatch(JSON.stringify(updated.items),/学生已死|actor|reviewer|reason|quote|document_id|entryMeta|token/)
  assert.equal(read(api,{...request,after:12}),undefined)
  assert.equal(read(api,{...request,after:14}),undefined)
  assert.equal(read(api,{...request,chapters:[]}),undefined)
  assert.equal(read(api,{after:13,chapters,brief:'别处的事'}),undefined)
  assert.throws(()=>read(api,{...request,chapters:[{...chapters[0],version_id:8}]}),/续接章节已变化/)
  assert.equal(read(createOutline(books,undefined,()=>({keys:['alive']}))),undefined)
  commit('ability',0,3,skill)
  commit('ability',1,4,{op:'extend',key:'fire',structured:{uses:['烧陶']}})
  const ability=read().items.find(r=>r.kind==='skill')
  assert.deepEqual(ability.fieldSources.uses,[{chapter:7,paragraph:1}])
  assert.deepEqual(ability.fieldSources.name,[{chapter:6,paragraph:1}])
  commit('ability',2,6,{op:'suspend',key:'fire',reason:'手受伤了。'})
  assert.deepEqual(read().items,updated.items)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改写后的重逢。' WHERE id=28").run())
  assert.equal(read(),undefined)
})

test('an unrelated change to the same module does not invalidate an otherwise identical reference',()=>{
  const {api,path,commit}=setup()
  const chapters=[{number:13,document_id:29,version_id:29,paragraphs:[texts[9]]}]
  const read=()=>api.continuationReferences(path,{after:13,chapters,brief:'沈枝的抉择'})
  commit('state',0,8,{...create('alive','knowledge',knowledge),nature:'belief',scope:'重逢之前'})
  const prior=read()
  assert.equal(prior.items[0].scope,'重逢之前')
  assert.equal(prior.items[0].nature,'belief')
  commit('state',1,10,create('wound','condition','手腕受伤。'))
  assert.deepEqual(read(),prior)
  commit('ability',0,3,{...skill,nature:'public-claim'})
  assert.deepEqual(read(),prior)
  commit('ability',1,4,{op:'update',key:'fire',nature:'observation',scope:'需要在岸上'})
  assert.equal(read().items.find(r=>r.kind==='skill').scope,'需要在岸上')
})

test('an active name must match a whole known mention, not another character containing the same name',()=>{
  const {api,path,commit,approve,batch}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  const other=batch('profile',0,1,create('name','names',{primary:'沈枝玉',aliases:['小沈枝','沈枝甲']}))
  Object.assign(other.changes[0],{id:'other',title:'沈枝玉'})
  const {token}=api.propose(path,other,'analyst')
  approve(token)
  api.commit(path,token)
  const read=(brief,recent='码头传来汽笛声。',people=[])=>api.continuationReferences(path,{
    after:13,chapters:[{number:13,document_id:29,version_id:29,paragraphs:[recent]}],brief,people})
  assert.equal(read('沈枝玉的选择'),undefined)
  assert.equal(read('小沈枝的选择'),undefined)
  assert.equal(read('沈枝甲来了。'),undefined)
  assert.equal(read('续接结尾','沈枝玉刚刚上岸。'),undefined)
  assert.equal(read('沈枝玉去找沈枝。').items.length,1)
  assert.equal(read('沈枝与沈枝玉离开。').items.length,1)
  assert.equal(read('续接结尾','随后沈枝又回到码头。').items.length,1)
  const people=[{id:'person',name:'沈枝',aliases:['阿枝','Lin']}]
  for(const phrase of ['阿枝的选择','让阿枝决定','阿枝听了再回答','家人见到阿枝沉默了'])
    assert.equal(read(phrase,undefined,people).items.length,1,phrase)
  assert.equal(read('请写林阿枝。',undefined,people),undefined)
  assert.equal(read('请写阿枝娅。',undefined,people),undefined)
  assert.equal(read('Linda arrives.',undefined,people),undefined)
  assert.equal(read('Lin arrives.',undefined,people).items.length,1)
  assert.equal(read('阿枝的选择',undefined,[...people,{id:'other',name:'沈枝玉',aliases:['阿枝']}]),undefined)
  assert.equal(read('沈枝，阿枝的选择',undefined,[...people,{id:'other',name:'沈枝玉',aliases:['阿枝']}]).items.length,1)
})

test('planning identifies a unique admitted alias only, without merging namesakes',()=>{
  const {api,path}=setup()
  const identify=(brief,people)=>api.continuationHints(path,{after:13,chapters:[],brief,people}).named
  const people=[{id:'one',name:'沈枝',aliases:['阿枝','Lin']},{id:'two',name:'沈枝玉',aliases:['阿玉','阿枝']}]
  assert.deepEqual(identify('阿玉跟沈枝谈话',people),['two','one'])
  assert.deepEqual(identify('沈枝玉问路。',people),['two'])
  assert.deepEqual(identify('阿枝和 Linda 商议。',people),[])
  assert.deepEqual(identify('Lin leaves.',people),['one'])
  assert.deepEqual(identify('沈枝去渡口。',[...people,{id:'third',name:'沈枝'}]),[])
})

test('editing an old passage blocks reuse, not an unrelated key in the same Main module',()=>{
  const {path,api,books,commit,read,propose,sources}=setup()
  commit('state',0,8,create('alive','knowledge',knowledge))
  const first=read()
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='叙述已经改写。' WHERE id=27").run())
  assert.throws(()=>propose('state',1,9,{op:'support',key:'alive'}),/原文/)
  const another=create('other','knowledge',{...knowledge,topic:'遇难者身份',target:'遇难者',conclusion:'遇难者另有其人。',method:'推断'})
  commit('state',1,10,another)
  const current=read()
  assert.equal(current.freshness,'stale')
  assert.deepEqual(current.entries[0],first.entries[0])
  assert.equal(current.entryProof.alive.freshness,'stale')
  assert.equal(current.entryProof.other.freshness,'current')
  assert.deepEqual(sources('alive',2),[texts[7]])
  assert.deepEqual(sources('other',2),[texts[9]])
  assert.equal(api.entrySources(path,{id:'person',module:current.module,revision:2,key:'alive'})[0].current,false)
  commit('state',2,9,{op:'update',key:'alive',structured:{conclusion:'学生还活着。'}})
  assert.equal(read().freshness,'current')
  assert.equal(read().entryProof.alive.previousBelief,undefined)
})

test('a concurrent withdrawal neither rewrites nor refreshes an untouched key with the same old citation',()=>{
  const {path,api,books,commit,read,propose,approve}=setup()
  commit('profile',0,1,names,create('age','age',26))
  const {token}=propose('profile',1,2,{op:'update',key:'age',structured:27})
  approve(token)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=20").run())
  api.commit(path,token)
  assert.equal(read().entryProof.name.freshness,'stale')
  assert.equal(read().entryProof.age.freshness,'current')
  assert.equal(read().entries[1].structured,27)
  assert.throws(()=>propose('profile',2,2,{op:'extend',key:'name',structured:{aliases:['药师']}}),/原文/)
})

test('a silent scene cannot be used for an incoming key, even as a redundant citation',()=>{
  const {api,path,batch}=setup()
  const packet=batch('profile',0,1,names)
  const quote='这段不是另一份正文。'
  packet.changes[0].evidence.push({document_id:2,version_id:2,sha256:digest(quote),paragraph:1,quote})
  assert.throws(()=>api.propose(path,packet,'analyst'),/原文/)
})

test('conditional headings never reverse a legacy report when carrying it into a plan',()=>{
  const {propose,api,approve,read,path}=setup()
  const value={target:'学生',stance:'相信',method:'转述',topic:'班长认定学生违纪的条件',
    conclusion:'学生只要没有违反校规就不会被班长认定违纪。'}
  const {token}=propose('state',0,8,create('conduct','knowledge',value),create('alive','knowledge',knowledge))
  const {review_items:units}=api.inspect(path,token)
  assert.match(units[0].topic_issue??'',/条件.*题名/)
  assert.equal(units[1].topic_issue,undefined)
  // Existing records may have exactly this title. The reader cannot edit it.
  approve(token)
  api.commit(path,token)
  const chapters=[{number:13,document_id:29,version_id:29,paragraphs:[texts[9]]}]
  assert.ok(api.inspect(path,token).review_items.every(r=>!r.topic_issue))
  const plan=api.continuationReferences(path,{after:13,chapters,brief:'接下来沈枝怎么办'})
  assert.equal(plan.items.length,2)
  const projected=plan.items.find(v=>v.value.conclusion===value.conclusion)
  assert.deepEqual(projected.value,{...value,topic:'附条件的判断'})
  assert.deepEqual(projected.sources,[{chapter:11,paragraph:1}])
  assert.equal(plan.items.find(v=>v.value.topic===knowledge.topic).value.stance,'相信')
  assert.deepEqual(read().entries.find(e=>e.key==='conduct').structured,value)
})

test('conditional heading checks leave matching, uncertain and unrelated topics alone',()=>{
  const claim='学生只要出示证明就不会受罚'
  const judge=(topic,conclusion=claim,method='转述')=>beliefTopicIssue({topic,conclusion,method})
  assert.match(judge('受罚条件'),/中性题名/)
  assert.match(judge('学生受罚的前提','学生如果出示证明，便无需受罚。'),/中性题名/)
  for(const topic of ['不受罚的条件','免于受罚的条件','是否受罚的条件','判罚标准','受罚的必要条件',
    '受罚的条件与例外','拘留的条件','处罚结果','受罚与否'])
    assert.equal(judge(topic),undefined,topic)
  for(const phrase of ['学生只要违约就会受罚','学生只要能证明就不会不受罚','学生只有失约才会受罚',
    '学生本应受罚','学生可能不会受罚','学生只要道歉就不会被停课','学生若违约就不会获得免于受罚的资格'])
    assert.equal(judge('受罚的条件',phrase),undefined,phrase)
  assert.equal(judge('受罚的条件',claim,'推断'),undefined)
  assert.equal(beliefTopicIssue(),undefined)
})

function useBook(){
  const {api,books,path,approve,batch}=setup()
  const quotes=['她操纵微风。','她用火烧制了陶罐。','她在掌心生火。','她引火烘衣。','她用火煮药。']
  books.changeState(path,db=>{
    const update=db.prepare('UPDATE document_versions SET content=? WHERE id=?')
    quotes.forEach((text,i)=>update.run(text,i+20))
  })
  const profile={id:'person',module:'core@2.ability'}
  const prepare=(version,ids,...actions)=>{
    const packet=batch('ability',version,1,...actions)
    packet.changes[0].evidence=ids.map(n=>({document_id:n+19,version_id:n+19,paragraph:1,
      quote:quotes[n-1],sha256:digest(quotes[n-1])}))
    return packet
  }
  const save=packet=>{
    const {token}=api.propose(path,packet,'analyst')
    approve(token)
    api.commit(path,token)
  }
  const get=(revision,use,extra)=>api.entrySources(path,{...profile,revision,key:'fire',member:'uses',use,...extra})
  const cite=(revision,use)=>get(revision,use).map(e=>e.quote)
  const head=()=>api.history(path,profile)[0].item
  const multi={...skill,structured:{...skill.structured,uses:['烘衣','烧陶']},
    sources:[1,2,3],field_sources:{name:[1],performance:[1],uses:[2,3]},
    use_sources:[{label:'烧陶',sources:[2]},{label:'烘衣',sources:[3]}]}
  return {path,books,api,prepare,save,get,cite,head,quotes,multi}
}

test('use citations follow labels through selective approval, append, another edit and removal',()=>{
  const {path,api,prepare,save,get,cite,head,quotes,multi}=useBook()
  const wind=create('wind','skill',{name:'御风',performance:'操纵微风。'})
  const pending={...multi,sources:[2,3,4],field_sources:{name:[2],performance:[2],uses:[3,4]},
    use_sources:[{label:'烧陶',sources:[3]},{label:'烘衣',sources:[4]}]}
  const {token}=api.propose(path,prepare(0,[1,3,2,4],wind,pending),'analyst')
  api.review(path,token,{items:[verdict('r1','rejected'),verdict('r2')]},'reviewer')
  api.commit(path,token)
  assert.equal(head().entries.length,1)
  assert.deepEqual(cite(1,'烧陶'),[quotes[1]])
  assert.deepEqual(cite(1,'烘衣'),[quotes[3]])
  assert.deepEqual(head().operations[0].use_sources,multi.use_sources)
  save(prepare(1,[5],{op:'extend',key:'fire',structured:{uses:['煮药']},use_sources:[{label:'煮药',sources:[1]}]}))
  save(prepare(2,[3],{op:'update',key:'fire',structured:{performance:'掌中生火。'}}))
  assert.deepEqual(cite(3,'煮药'),[quotes[4]])
  assert.deepEqual(cite(3,'烘衣'),[quotes[3]])
  assert.equal(get(3,'烧陶',{offset:0,limit:1}).total,1)
  save(prepare(3,[5,2],{op:'update',key:'fire',sources:[1,2],structured:{uses:['煮药','烧陶']}}))
  assert.deepEqual(cite(4,'烧陶'),[quotes[1]])
  assert.deepEqual(cite(4,'煮药'),[quotes[4]])
  assert.throws(()=>cite(4,'烘衣'),/独立引文/)
  assert.deepEqual(cite(1,'烘衣'),[quotes[3]])
  save(prepare(4,[2],{op:'update',key:'fire',structured:{uses:null}}))
  assert.ok(!head().entryMeta[0].useSources)
  assert.throws(()=>cite(5,'烧陶'),/独立引文/)
})

test('grouped legacy uses stay grouped when a verified use is added',()=>{
  const {path,api,prepare,save,get,cite,quotes,multi}=useBook()
  const {use_sources,...legacy}=multi
  save(prepare(0,[3,2,4],legacy))
  save(prepare(1,[5],{op:'extend',key:'fire',structured:{uses:['煮药']},use_sources:[{label:'煮药',sources:[1]}]}))
  assert.deepEqual(cite(2,'煮药'),[quotes[4]])
  for(const label of ['烘衣','烧陶','未知'])assert.throws(()=>cite(2,label),/独立引文/)
  for(const patch of [{member:'performance'},{use:null},{use:''},{module:'core@2.state'}])
    assert.throws(()=>get(2,'煮药',patch),/无效/)
  const rows=api.entrySources(path,{id:'person',module:'core@2.ability',revision:2,key:'fire',member:'uses'})
  assert.deepEqual(rows.map(s=>s.quote),[quotes[1],quotes[3],quotes[4]])
})

test('an individual use cannot borrow another attribute or change untouched sources',()=>{
  const {api,path,prepare,save,cite,multi,quotes}=useBook()
  const [a,b]=multi.use_sources
  for(const use_sources of [[],[a,a],[b],[a,{...b,label:'煮药'}],[a,{...b,sources:[1]}],[a,{...b,sources:[]}]]){
    assert.throws(()=>api.propose(path,prepare(0,[3,2,4],{...multi,use_sources}),'analyst'),/用途|协议无效/)
  }
  save(prepare(0,[2],create('fire','skill',{name:'控火',uses:['烧陶']})))
  assert.deepEqual(cite(1,'烧陶'),[quotes[1]])
  assert.throws(()=>save(prepare(1,[4],{op:'extend',key:'fire',structured:{uses:['烧陶','烘衣']},
    use_sources:[{label:'烧陶',sources:[1]},{label:'烘衣',sources:[1]}]})),/保留的用途/)
  save(prepare(1,[4],{op:'extend',key:'fire',structured:{uses:['烘衣']},use_sources:[{label:'烘衣',sources:[1]}]}))
  assert.deepEqual(cite(2,'烧陶'),[quotes[1]])
  assert.deepEqual(cite(2,'烘衣'),[quotes[3]])
})

test('sibling rebase and full snapshots remap use references by the original citation',()=>{
  const {api,path,prepare,save,cite,multi,quotes,head}=useBook()
  const {token}=api.propose(path,prepare(0,[3,2,4],multi),'writer')
  api.review(path,token,{items:[verdict('r1')]},'checker')
  save(prepare(0,[1],create('wind','skill',{name:'御风',performance:'操纵微风。'})))
  api.commit(path,token)
  assert.deepEqual(cite(2,'烘衣'),[quotes[3]])
  assert.deepEqual(cite(2,'烧陶'),[quotes[1]])
  assert.deepEqual(head().entries.map(e=>e.key),['wind','fire'])
  const packet=prepare(2,[4,3,2,1])
  const change=packet.changes[0]
  delete change.operations
  change.text='可御风、生火。'
  change.entries=head().entries.map(e=>({...e,sources:e.key==='wind'?[4]:[1,2,3]}))
  save(packet)
  assert.deepEqual(cite(3,'烧陶'),[quotes[1]])
  assert.deepEqual(cite(3,'烘衣'),[quotes[3]])
  const updated=prepare(3,[4,3,5,1])
  Object.assign(change,{evidence:updated.changes[0].evidence,expected_revision:3,text:'另附煮药依据。'})
  save(packet)
  assert.throws(()=>cite(4,'烧陶'),/独立引文/)
  assert.deepEqual(cite(3,'烧陶'),[quotes[1]])
})

test('each displayed skill use has its own verified location in the dossier and Book Records',()=>{
  const {path,books,api,prepare,save,multi}=useBook()
  save(prepare(0,[3,2,4],multi))
  const proof=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire
  const record=()=>bookInventory(books,path,{sourceDetails:true,skillProofs:true,pageOnly:true}).items[0].skillProof
  const kiln={label:'烧陶',positions:[{chapter:5,paragraph:1}]}
  assert.deepEqual(proof().usePositions,[{label:'烘衣',positions:[{chapter:7,paragraph:1}]},kiln])
  assert.deepEqual(record().usePositions,proof().usePositions)
  assert.equal(api.registeredCharacter(path,{id:'person'}).items[0].entryProof.fire.usePositions,undefined)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=23").run())
  assert.equal(proof().freshness,'stale')
  assert.deepEqual(proof().fields.uses,[])
  assert.deepEqual(proof().usePositions,[kiln])
  assert.deepEqual(record().usePositions,[kiln])
  assert.doesNotMatch(JSON.stringify(record().usePositions),/烘衣|version_id|quote|sha256/)
})

test('a legacy append is one group, disjoint from the earlier use even after a later edit',()=>{
  const {path,books,api,prepare,save,cite,multi}=useBook()
  const {use_sources,...legacy}=multi
  save(prepare(0,[3,2],{...legacy,structured:{...multi.structured,uses:['烧陶']},sources:[1,2],
    field_sources:{name:[1],performance:[1],uses:[2]}}))
  save(prepare(1,[4,5],{op:'extend',key:'fire',structured:{uses:['烘衣','煮药']},sources:[1,2]}))
  save(prepare(2,[1],{op:'update',key:'fire',structured:{level:'熟练'}}))
  const read=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire
  const record=()=>bookInventory(books,path,{sourceDetails:true,skillProofs:true,pageOnly:true}).items[0].skillProof
  const group=[{indexes:[1,2],positions:[{chapter:7,paragraph:1},{chapter:8,paragraph:1}]}]
  assert.deepEqual(read().useGroups,group)
  assert.deepEqual(record().useGroups,group)
  assert.equal(api.registeredCharacter(path,{id:'person'}).items[0].entryProof.fire.useGroups,undefined)
  assert.throws(()=>cite(3,'煮药'),/独立引文/)
  const edit=n=>books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='改稿。' WHERE id=?").run(n))
  edit(21)
  assert.equal(read().freshness,'stale')
  assert.deepEqual(read().fields.uses,[])
  assert.equal(read().usePositions,undefined)
  assert.deepEqual(read().useGroups,group)
  assert.deepEqual(record().useGroups,group)
  edit(24)
  assert.deepEqual(read().useGroups,[{indexes:[1,2],positions:[]}])
  assert.deepEqual(record().useGroups,read().useGroups)
})

test('legacy grouped uses never receive guessed individual locations, even after a traced append',()=>{
  const {path,api,prepare,save,multi}=useBook()
  const {use_sources,...legacy}=multi
  save(prepare(0,[3,2,4],legacy))
  const read=()=>api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire
  assert.deepEqual(read().fields.uses,[5,7])
  assert.equal(read().usePositions,undefined)
  save(prepare(1,[5],{op:'extend',key:'fire',structured:{uses:['煮药']},use_sources:[{label:'煮药',sources:[1]}]}))
  assert.deepEqual(read().usePositions,[{label:'煮药',positions:[{chapter:8,paragraph:1}]}])
  assert.deepEqual(read().fields.uses,[5,7,8])
  assert.deepEqual(read().useGroups,[{indexes:[0,1],positions:[{chapter:5,paragraph:1},{chapter:7,paragraph:1}]}])
})

test('requesting an excerpt follows one belief key, never an unrelated or retired item',()=>{
  const {path,books,commit}=setup()
  const query={id:'person',module:'core@2.state',section:'people',key:'alive',revision:2}
  const read=patch=>mainQuotes(books,path,{...query,...patch})
  commit('state',0,8,create('alive','knowledge',knowledge))
  commit('state',1,10,create('other','knowledge',{...knowledge,topic:'行刑对象',method:'推断',conclusion:'另有其人。'}))
  assert.deepEqual(read().items,[{chapter:11,paragraph:1,quote:texts[7]}])
  for(const patch of [{key:'missing'},{key:null},{key:undefined},{revision:1},{module:'core@2.ability'},{scope:'verified-members'}])
    assert.throws(()=>read(patch))
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=29").run())
  assert.throws(()=>read({key:'other'}),/依据/)
  assert.equal(read().items.length,1)
  commit('state',2,9,{op:'retire',key:'alive',reason:'见到学生，早先判断需核实'})
  assert.throws(()=>read({revision:3}),/依据/)
})

test('skill excerpts map individual uses to their own quotes and do not copy private identifiers',()=>{
  const {books,path,prepare,save,multi,quotes}=useBook()
  save(prepare(0,[3,2,4],multi))
  const read=()=>mainQuotes(books,path,{id:'person',module:'core@2.ability',section:'people',revision:1,key:'fire'})
  assert.deepEqual(read().items,[
    {chapter:5,paragraph:1,quote:quotes[1],members:['uses'],uses:['烧陶']},
    {chapter:6,paragraph:1,quote:quotes[2],members:['name','performance']},
    {chapter:7,paragraph:1,quote:quotes[3],members:['uses'],uses:['烘衣']}
  ])
  assert.doesNotMatch(JSON.stringify(read()),/token|version_id|document_id|sha256|key/)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=23").run())
  assert.throws(read,/依据/)
})

test('only author-requested intact skill members can show excerpts after a sibling source changes',()=>{
  const {books,path,prepare,save,multi,quotes}=useBook()
  const query={id:'person',section:'people',module:'core@2.ability',revision:1,key:'fire'}
  const read=patch=>mainQuotes(books,path,{...query,...patch})
  const partial={scope:'verified-members'}
  save(prepare(0,[3,2,4],multi))
  // A changed selection or scope requires a refresh, even if the packet is current.
  assert.throws(()=>read(partial))
  const replace=n=>books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='测试。' WHERE id=?").run(n))
  replace(23)
  assert.throws(()=>read({}),/依据/)
  const result=read(partial)
  assert.deepEqual(result.items,[
    {chapter:5,paragraph:1,quote:quotes[1],members:['uses'],uses:['烧陶']},
    {chapter:6,paragraph:1,quote:quotes[2],members:['name','performance']}
  ])
  assert.equal(result.scope,partial.scope)
  assert.equal(result.total,2)
  assert.doesNotMatch(JSON.stringify(result),/烘衣|token|version_id|document_id|sha256|key/)
  for(const extra of [{scope:'all'},{member:'uses'},{chapter:5},{quote:quotes[3]},{offset:2},{revision:2},{key:'other'}])
    assert.throws(()=>read({...partial,...extra}))
  replace(22)
  assert.throws(()=>read(partial),/依据/)
})

test('a shared quote must not claim an incomplete field, a partial group or a support-only citation',()=>{
  const {path,books,prepare,save,multi,quotes}=useBook()
  const {use_sources,...legacy}=multi
  save(prepare(0,[3,2],{...legacy,structured:{...multi.structured,uses:['烧陶']},sources:[1,2],
    field_sources:{name:[1],performance:[1,2],uses:[2]}}))
  save(prepare(1,[4,5],{op:'extend',key:'fire',structured:{uses:['烘衣','煮药']},sources:[1,2]}))
  save(prepare(2,[1],{op:'support',key:'fire'}))
  const query={id:'person',section:'people',module:'core@2.ability',revision:3,key:'fire',scope:'verified-members'}
  const read=()=>mainQuotes(books,path,query)
  const replace=n=>books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='测试。' WHERE id=?").run(n))
  replace(21)
  const name={chapter:6,paragraph:1,quote:quotes[2],members:['name']}
  assert.deepEqual(read().items,[name,
    {chapter:7,paragraph:1,quote:quotes[3],members:['uses']},
    {chapter:8,paragraph:1,quote:quotes[4],members:['uses']}
  ])
  replace(24)
  assert.deepEqual(read().items,[name])
})

test('the excerpt reader pages by the current order and omits suspended abilities',()=>{
  const {path,books,commit}=setup()
  commit('ability',0,3,skill)
  for(const [i,chapter] of [8,4,7,5].entries())commit('ability',1+i,chapter,{op:'support',key:'fire'})
  const read=(revision,offset=0)=>mainQuotes(books,path,{id:'person',section:'people',module:'core@2.ability',key:'fire',revision,offset})
  assert.equal(read(5).total,5)
  assert.deepEqual(read(5).items.map(r=>r.chapter),[6,7,8,10])
  assert.deepEqual(read(5,4).items.map(r=>r.chapter),[11])
  commit('ability',5,6,{op:'suspend',key:'fire',reason:'伤势未愈'})
  assert.throws(()=>read(6),/依据/)
})

test('retired beliefs are separate from live entries and use the closing edition for the withdrawal',()=>{
  const {api,books,path,propose,approve,commit}=setup()
  const read=options=>retiredBeliefs(books,path,options)
  assert.deepEqual(read().items,[])
  commit('state',0,8,create('alive','knowledge',knowledge))
  const proposal=propose('state',1,9,{op:'retire',key:'alive',reason:'写作者的私人说明'})
  assert.deepEqual(read().items,[])
  approve(proposal.token)
  assert.deepEqual(read().items,[])
  api.commit(path,proposal.token)
  const query={id:'person',revision:2}
  const old={title:'沈枝',revision:2,status:'verified',value:knowledge,
    original:[{chapter:11,paragraph:1,quote:texts[7]}],withdrawal:[{chapter:12,paragraph:1,quote:texts[8]}]}
  const closed=read(query)
  assert.deepEqual(closed.items,[old])
  assert.deepEqual(read().items,[old])
  assert.doesNotMatch(JSON.stringify(closed),/私人|独立复核|actor|token|item_key|sha256|version_id|document_id|analyst|alive/)
  assert.doesNotMatch(JSON.stringify(api.main(path)),/学生已死|已独立复核/)
  assert.equal(bookInventory(books,path,{sourceDetails:true}).items.length,0)
  for(const q of [{...query,revision:1},{id:'other',revision:2},{revision:2},{id:'person'},
    {key:'alive'},{offset:1},{offset:-3},{offset:3},{edition:'other'},{offset:3,edition:closed.edition},null])
    assert.throws(()=>read(q),/刷新/)
  commit('state',2,10,create('alive','knowledge',{...knowledge,target:'新学生',conclusion:'新判断。'}))
  assert.throws(()=>read(query),/刷新/)
  assert.deepEqual(read({id:'person',revision:3}).items,[old])
  assert.doesNotMatch(JSON.stringify(api.registeredCharacter(path,{id:'person',sourceDetails:true})),/学生已死/)
})

test('only independently accepted belief exits appear in a partial retirement with a suspended goal',()=>{
  const {api,books,path,propose,commit}=setup()
  const read=()=>retiredBeliefs(books,path).items
  commit('state',0,8,create('one','knowledge',knowledge),create('two','goal',{aim:'查明学生下落。'}),
    create('three','knowledge',{...knowledge,topic:'归来'}))
  commit('state',1,9,{op:'suspend',key:'two',reason:'暂缓使用。'})
  assert.deepEqual(read(),[])
  const {token}=propose('state',2,10,...['one','two','three'].map(key=>({op:'retire',key,reason:'旧判断不再适用。'})))
  const items=api.inspect(path,token).review_items.map(({ref,key})=>({ref,
    decision:key==='three'?'rejected':'approved',reason:'独审仅用于决定采纳'}))
  api.review(path,token,{items},'judge')
  api.commit(path,token)
  assert.deepEqual(read().map(x=>x.value.topic),['生死'])
  assert.equal(bookInventory(books,path).items[0].key,'three')
  books.changeState(path,db=>db.prepare("UPDATE lg_outline_changes SET reviewer=actor WHERE token=?").run(token))
  assert.deepEqual(read(),[])
})

test('a changed source on either side withholds the statement and both excerpts',()=>{
  for(const doc of [27,28]){
    const {books,path,commit}=setup()
    commit('state',0,8,create('alive','knowledge',knowledge))
    commit('state',1,9,{op:'retire',key:'alive',reason:'更新旧判断。'})
    books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=?").run(doc))
    assert.deepEqual(retiredBeliefs(books,path).items,[{title:'沈枝',revision:2,status:'stale'}])
  }
})

test('retired belief pages stop at a changed head and keep independent judgments distinct',()=>{
  const {books,path,commit}=setup()
  const names=['甲','乙','丙','丁']
  commit('state',0,8,...names.map((who,i)=>create('entry'+i,'knowledge',{...knowledge,target:who})))
  commit('state',1,9,...names.map((_,i)=>({op:'retire',key:'entry'+i,reason:'结束。'})))
  const page=options=>retiredBeliefs(books,path,options)
  const {items,more,edition}=page()
  assert.equal(more,true)
  const next=page({offset:3,edition})
  assert.equal(next.more,false)
  assert.deepEqual([...items,...next.items].map(r=>r.value.target),names)
  commit('state',2,8,create('new','knowledge',knowledge))
  assert.throws(()=>page({offset:3,edition}),/刷新/)
})

test('a disputed skill is held in both the dossier and continuation context',()=>{
  const {path,books,commit}=setup()
  commit('ability',0,3,{...skill,structured:{...skill.structured,limit:'只限掌心。'}})
  const calls=[]
  const api=createOutline(books,undefined,scope=>{
    calls.push(scope)
    return {keys:scope.skill==='控火'&&scope.entries[0].stamps.limit?['fire']:[]}
  })
  assert.equal(api.registeredCharacter(path,{id:'person',sourceDetails:true}).items[0].entryProof.fire.reviewPending,true)
  const request={after:13,chapters:[{number:13,document_id:29,version_id:29,paragraphs:[texts[9]]}],brief:'接下来沈枝如何控火'}
  assert.equal(api.continuationHints(path,request).pending.length,1)
  assert.deepEqual(calls[0],calls[1])
  assert.equal(api.continuationReferences(path,request),undefined)
  assert.ok(createOutline(books).continuationReferences(path,request))
})

test('on-demand Main is field selective, alias aware, bounded by book, proof, review and current position',()=>{
  const {api,path,books,propose,approve,commit}=setup()
  const scope={book_id:'test-book',through:13}
  const read=(query,facet,extra={},service=api)=>service.searchReviewed(path,{...scope,...extra},{query,facet}).rows.map(r=>r.item)
  commit('profile',0,1,names,create('age','age',26))
  commit('ability',0,3,skill)
  commit('state',0,8,create('alive','knowledge',knowledge))
  const {token}=propose('ability',1,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  approve(token)
  assert.equal(read('熟练').length,0,'approval alone does not create a Main revision')
  const [one]=read('阿枝','技能')
  assert.equal(one.kind,'skill')
  assert.equal(one.source,'reviewed_main')
  assert.equal(one.title,'沈枝')
  assert.equal(one.revision,1)
  assert.equal(read('沈枝 控火').length,1)
  assert.equal(read('沈枝','age')[0].value,26)
  assert.deepEqual(read('沈枝 学生','knowledge')[0].value.stance,'相信')
  const missing=api.searchReviewed(path,scope,{query:'阿枝 烈焰'})
  assert.equal(missing.rows.length,0)
  const suggested=missing.suggestions.find(s=>s.facet==='技能')
  assert.deepEqual(suggested,{query:'阿枝',section:'people',facet:'技能'})
  assert.equal(api.searchReviewed(path,scope,suggested).rows[0].item.kind,'skill')
  assert.equal(api.searchReviewed(path,{...scope,through:5},{query:'沈枝 烈焰'}).suggestions,undefined)
  assert.equal(api.searchReviewed(path,{...scope,documents:[20]},{query:'沈枝 烈焰'}).suggestions.some(s=>s.facet==='技能'),false)
  assert.equal(read('阿枝','skill',{documents:[22]}).length,0)
  assert.equal(read('沈枝','skill',{documents:[22]}).length,1)
  assert.equal(read('沈枝','skill',{documents:[20]}).length,0)
  assert.equal(read('沈枝','skill',{through:12}).length,0)
  assert.throws(()=>read('沈枝','skill',{book_id:'other'}),/作品/)
  assert.deepEqual(read('沈枝','skill',{},createOutline(books,undefined,()=>({keys:['fire']}))),[])
  assert.equal(read('掌心生火。 学生').length,0,'never join words across items')
  assert.equal(read('他相信学生已死').length,0,'private quotation is not indexed')
  assert.doesNotMatch(JSON.stringify(one),/document_id|quote|reviewer|key|sha256|reason|林大夫/)
  api.commit(path,token)
  assert.equal(read('沈枝','skill',{documents:[22]}).length,0,'all fields need their own live sources')
  assert.equal(read('熟练')[0].revision,2)
  books.changeState(path,db=>db.prepare("UPDATE documents SET state='archived' WHERE id=22").run())
  assert.equal(read('熟练',undefined,{through:12}).length,0)
})

test('a known name keeps older cross-references in the pool even after 64 unrelated profiles',()=>{
  const {api,books,path,batch,approve,commit}=setup()
  const scope={book_id:'test-book',through:13}
  commit('profile',0,1,names)
  commit('ability',0,3,skill)
  const publish=packet=>{
    const {token}=api.propose(path,packet,'organizer')
    approve(token)
    api.commit(path,token)
  }
  const cross=batch('relation',0,1,{...create('friend','bond',{target:'阿枝',kind:'同伴'}),target_id:'person'})
  Object.assign(cross.changes[0],{id:'other',title:'林澈'})
  publish(cross)
  for(let n=0;n<9;n++){
    const group=batch('profile',0,9,create('age','age',30))
    group.changes=Array.from({length:8},(_,i)=>({...group.changes[0],id:'other-'+n+'-'+i,title:'无关人物'+n+'号'+i}))
    publish(group)
  }
  const versions=[]
  const measured=createOutline({readState:(p,fn)=>books.readState(p,db=>fn({prepare(sql){
    const stmt=db.prepare(sql)
    if(!sql.includes('v.content')||!sql.includes('v.id=?'))return stmt
    return {get(id){versions.push(id);return stmt.get(id)}}
  }}))})
  for(const query of ['沈枝','阿枝']){
    versions.length=0
    const {rows,limited}=measured.searchReviewed(path,scope,{query})
    assert.equal(limited,false,'an exact name must not select the whole library')
    assert.ok(rows.some(r=>r.item.kind==='skill'&&r.item.title==='沈枝'))
    assert.ok(!versions.includes(28),'unrelated source documents were fetched')
    if(query==='阿枝')assert.ok(rows.some(r=>r.item.kind==='bond'&&r.item.title==='林澈'))
  }
  assert.ok(api.searchReviewed(path,scope,{query:'无关人物'}).limited,'broad queries remain bounded')
})

test('a requested history follows one active belief, even after unrelated edits, never an overdue source or a review gap',()=>{
  const {api,books,path,commit}=setup()
  const scope={book_id:'test-book',through:13}
  const search=(query='沈枝 学生',history=true,extra={})=>api.searchReviewed(path,{...scope,...extra},
    {section:'people',query,facet:'当前认知',history}).rows.map(x=>x.item)
  commit('state',0,8,create('alive','knowledge',knowledge))
  const middle=commit('state',1,9,{op:'update',key:'alive',structured:{conclusion:'学生还活着。',method:'推断'}})
  commit('state',2,10,create('another','knowledge',{...knowledge,topic:'死者',target:'门卫',conclusion:'门卫没有现身。'}))
  assert.equal(search('沈枝').length,2)
  assert.ok(search('沈枝').every(r=>!r.previous_reviewed))
  assert.equal(search('沈枝 学生',false)[0].previous_reviewed,undefined)
  assert.equal(search('沈枝 已死').length,0)
  assert.equal(search('沈枝 学生',true,{documents:[27,28,29]})[0].previous_reviewed,undefined)
  const [hit]=search()
  assert.equal(hit.value.conclusion,'学生还活着。')
  assert.equal(hit.previous_reviewed.revision,1)
  assert.equal(hit.previous_reviewed.value.conclusion,'学生已死。')
  assert.equal(hit.previous_reviewed.value.method,'亲见')
  assert.deepEqual(hit.previous_reviewed.sources,[{chapter:11,paragraph:1}])
  assert.equal(JSON.stringify(hit).includes('门卫'),false)
  books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='旧版重写。' WHERE id=27").run())
  assert.equal(search()[0].previous_reviewed,undefined)
  books.changeState(path,db=>{
    db.prepare('UPDATE document_versions SET content=? WHERE id=27').run(texts[7])
    db.prepare("UPDATE lg_outline_changes SET status='rejected' WHERE token=?").run(middle)
  })
  assert.equal(search()[0].previous_reviewed,undefined,'the current head alone cannot mend a missing independent decision')
})

test('a later skill update cannot conceal a separately cleared limit or transfer an old value to a namesake',()=>{
  const {api,path,commit,introduce}=bondFixture()
  const scope={book_id:'test-book',through:13}
  const read=()=>api.searchReviewed(path,scope,{section:'people',query:'沈枝 控火',facet:'技能',history:true}).rows[0].item
  commit('ability',0,3,{...skill,structured:{...skill.structured,level:'初学'}})
  commit('ability',1,6,{op:'update',key:'fire',structured:{limit:'伤势未愈，不能生火。'}})
  commit('ability',2,7,{op:'update',key:'fire',structured:{limit:null}})
  commit('ability',3,5,{op:'update',key:'fire',structured:{level:'熟练'}})
  const hit=read()
  assert.equal(hit.value.limit,undefined)
  assert.equal(hit.value.level,'熟练')
  const changes=hit.previous_reviewed.changes
  const limit=changes.find(c=>c.field==='limit')
  assert.equal(limit.change,'cleared')
  assert.equal(limit.value,'伤势未愈，不能生火。')
  assert.deepEqual(limit.sources,[{chapter:9,paragraph:1}])
  assert.deepEqual(limit.updatedSources,[{chapter:10,paragraph:1}])
  assert.equal(limit.revision,2)
  assert.equal(changes.find(c=>c.field==='level').revision,3)
  assert.equal(changes.find(c=>c.field==='level').value,'初学')
  introduce('other','沈枝')
  assert.equal(read().nameAmbiguous,true)
  assert.equal(read().previous_reviewed,undefined)
})

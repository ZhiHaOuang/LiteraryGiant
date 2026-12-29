import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {locateBelief,locateSkill,lookupReceipt,checkSelection,checkManualBelief} from '../src/outline-lookup.js'

function fixture(t,brief,duplicate=false){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id);"+
    "CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);"+
    "CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES ('project_id','pier');"+
    "INSERT INTO documents VALUES(1,'chapter','accepted',1,101);"+
    "INSERT INTO document_versions VALUES(101,1,'accepted','沈枝认为林澈仍在港内，柳舟相信林澈已经离港。渡口医师挥手织雾。"+
    (duplicate?'\n沈枝（船工）认为林澈已死。':'')+"');"+
    "PRAGMA query_only=ON")
  const names=[['shen','沈枝',['渡口医师']],['liu','柳舟',[]],['lin','林澈',[]]]
  if(duplicate)names.push(['another','沈枝',['船工']])
  const books={readState:(_,read)=>read(db),narrativeRecordsAt:()=>names.map(([id,name,aliases])=>({
    id,type:'entity',payload:{entity_kind:'character',name,aliases},approval:'confirmed',
    freshness:'current',related_changed:[],evidence:[{document_id:1,version_id:101}]}))}
  const agent={id:'agent',session:{snapshotEvents:()=>[{type:'user/message',data:{
    id:'turn',source:{kind:'user'},content:[{type:'text',text:brief}]}}]}}
  const find=(name,subject='林澈')=>locateBelief(books,'book',agent,{name,subject})
  const check=(selection,commit)=>checkSelection(books,'book',agent,selection,commit)
  const manual=selection=>checkManualBelief(books,agent,{path:'book',brief,through_chapter:1,
    chapters:[{number:1}],outline_target:selection.outline_target})
  return {books,agent,find,check,manual,names}
}

test('no punctuation is required after a cutoff at lookup or revalidation',t=>{
  const {agent,books,check,manual}=fixture(t,'请帮我梳理截至第1章沈枝对林澈的认知变化，并把核实的变化更新到沈枝的人物档案里。')
  const find=through_chapter=>locateBelief(books,'book',agent,{name:'沈枝',subject:'林澈',through_chapter})
  const result=find(1)
  assert.equal(lookupReceipt({source:()=> 'selected'},agent,result).can_commit,true)
  assert.doesNotThrow(()=>check(result.selection,true))
  assert.doesNotThrow(()=>manual(result.selection))
  assert.throws(()=>find(2),/截止章/)
})

for(const note of ['（柳舟对林澈的认知仅作对照）','(柳舟对林澈的认知仅作对照)'])
  test('a parenthetical comparison cannot inherit the main holder’s write grant '+note,t=>{
    const {agent,find,check,manual}=fixture(t,'请把沈枝对林澈的认知'+note+'更新到档案。')
    const store={source:()=> 'selected'}
    const main=find('沈枝'),comparison=find('柳舟')
    assert.equal(lookupReceipt(store,agent,main).can_commit,true)
    assert.doesNotThrow(()=>check(main.selection,true))
    assert.doesNotThrow(()=>manual(main.selection))
    assert.doesNotThrow(()=>check(comparison.selection,false))
    assert.equal(lookupReceipt(store,agent,comparison).can_commit,false)
    assert.throws(()=>check(comparison.selection,true),/未明确要求/)
    assert.throws(()=>manual(comparison.selection),/作者指定的档案/)
  })

test('an alias in a restatement must have a unique unqualified outer holder',t=>{
  const brief='梳理沈枝对林澈的认知（渡口医师对林澈的看法），并登记到人物档案。'
  const simple=fixture(t,brief)
  const duplicate=fixture(t,brief,true)
  const wrong=fixture(t,brief.replace('沈枝对','沈枝（柳舟）对'))
  assert.equal(simple.find('渡口医师').selection.author_request.allowed,true)
  assert.equal(duplicate.find('渡口医师').selection.author_request.allowed,false)
  assert.equal(wrong.find('渡口医师').selection.author_request.allowed,false)
})

test('qualifiers retain their role in disambiguation and a parenthetical denial cannot disappear',t=>{
  const brief='请梳理沈枝（渡口医师）的织雾能力，把核实的变化更新到沈枝的人物档案里。'
  const {books,agent,check}=fixture(t,brief,true)
  const result=locateSkill(books,'book',agent,{name:'沈枝',skill:'织雾'})
  assert.equal(result.selection.outline_target.id,'shen')
  assert.doesNotThrow(()=>check(result.selection,true))
  const qualified=fixture(t,'请更新沈枝（渡口医师）对林澈的认知。')
  assert.doesNotThrow(()=>qualified.check(qualified.find('沈枝').selection,true))
  const no=fixture(t,'请更新沈枝对林澈的认知（先不要更新）。')
  const {selection}=no.find('沈枝')
  assert.equal(selection.author_request.allowed,false)
  assert.throws(()=>no.check(selection,true),/未明确要求/)
  assert.throws(()=>no.manual(selection),/作者指定的档案/)
})

test('a manual lookup recovers the same excluded passages as an automatic selection',t=>{
  const f=fixture(t,'请更新沈枝（渡口医师）对林澈的认知。',true)
  const {selection}=f.find('沈枝')
  const manual=f.manual(selection)
  assert.equal(manual.holder_alias,'渡口医师')
  assert.deepEqual(manual.holder_conflicts,[{chapter:1,paragraph:2,allow:[]}])
  assert.deepEqual(manual.holder_conflicts,selection.holder_scope.conflicts)
  const source={path:'book',brief:'请更新沈枝（渡口医师）对林澈的认知。',through_chapter:1,
    outline_target:selection.outline_target,chapters:[{number:1}],author_request:manual}
  assert.doesNotThrow(()=>checkManualBelief(f.books,f.agent,source))
  f.names.at(-1)[2].length=0
  assert.throws(()=>checkManualBelief(f.books,f.agent,source),/同名/)
})

test('a holder qualifier must select the same visible person at lookup and commit',t=>{
  const f=fixture(t,'请更新沈枝（渡口医师）对林澈的认知。',true)
  const {selection:s}=f.find('沈枝')
  assert.equal(s?.outline_target.id,'shen')
  assert.doesNotThrow(()=>f.check(s,true))
  assert.doesNotThrow(()=>f.manual(s))
  const other={outline_target:{...s.outline_target,id:'another'}}
  assert.throws(()=>f.manual(other))
  f.names[0][2]=[]
  f.names.at(-1)[2].push('渡口医师')
  assert.throws(()=>f.check(s,true))
  assert.throws(()=>f.manual(s))
})

test('a contradictory holder qualifier or a second meaning cannot borrow a unique main name',t=>{
  for(const label of ['船工','别名未登记']){
    const f=fixture(t,'请更新沈枝（'+label+'）对林澈的认知。')
    f.names[1][2].push('船工')
    assert.equal(f.find('沈枝').status,'unmatched')
    assert.throws(()=>f.manual({outline_target:{id:'shen',title:'沈枝',subject:'林澈',module:'core@2.state'}}))
  }
  const shared=fixture(t,'请更新沈枝（渡口医师）对林澈的认知。',true)
  shared.names.at(-1)[2].push('渡口医师')
  assert.equal(shared.find('沈枝').status,'unmatched')
})

test('a trailing possessive is never persisted as an alternative object and aliases cannot make self-pairs',t=>{
  const f=fixture(t,'请更新沈枝对林澈的认知。')
  const {selection:s}=f.find('沈枝')
  assert.doesNotThrow(()=>f.check(s,true))
  assert.throws(()=>f.find('沈枝','林澈的'))
  assert.throws(()=>f.manual({outline_target:{...s.outline_target,subject:'林澈的'}}))
  const self=fixture(t,'请更新沈枝对渡口医师的认知。')
  assert.throws(()=>self.find('沈枝','渡口医师'))
})

test('a verified object qualifier preserves the original subject and pins its identity without exposing an ID',t=>{
  const f=fixture(t,'请更新沈枝（渡口医师）对林澈(掌柜)的认知。')
  f.names[2][2].push('掌柜')
  const found=f.find('沈枝'),s=found.selection
  assert.equal(s.outline_target.subject,'林澈')
  assert.doesNotThrow(()=>f.check(s,true))
  assert.doesNotThrow(()=>f.manual(s))
  assert.throws(()=>f.find('沈枝','林澈(掌柜)'))
  assert.ok(!JSON.stringify(lookupReceipt({source:()=>'ticket'},f.agent,found)).includes('"lin"'))
  f.names[2][0]='renumbered'
  assert.throws(()=>f.check(s,true))
  assert.notEqual(f.find('沈枝').selection.edition,s.edition)
  f.names[2][2]=[]
  f.names[1][2].push('掌柜')
  assert.throws(()=>f.find('沈枝'))
  assert.throws(()=>f.manual(s))
})

test('same-name objects cannot collapse a qualified subject into a shared text key',t=>{
  const f=fixture(t,'请更新沈枝对林澈（掌柜）的认知。')
  f.names[2][2].push('掌柜')
  f.names.push(['other','林澈',['伙计']])
  assert.throws(()=>f.find('沈枝'))
  const text=fixture(t,'请梳理沈枝对林澈的认知。')
  text.names.push(['other','林澈',['伙计']])
  assert.doesNotThrow(()=>text.check(text.find('沈枝').selection,false))
  const alias=fixture(t,'请更新沈枝对掌柜的认知。')
  alias.names[2][2].push('掌柜')
  alias.names.push(['other','林澈',['伙计']])
  const {selection:s}=alias.find('沈枝','掌柜')
  assert.equal(s.outline_target.subject,'掌柜')
  assert.doesNotThrow(()=>alias.check(s,true))
})

test('ambiguous object names warn without leaking IDs, recheck identity and guard hand-picked chapters',t=>{
  const brief='请更新沈枝对林澈的认知。'
  const f=fixture(t,brief)
  const manual=s=>checkManualBelief(f.books,f.agent,{path:'book',brief,through_chapter:1,
    chapters:[{number:1}],outline_target:s.outline_target},{history:()=>[{item:{entries:[
      {target_id:'lin',structured:{target:'林澈'}}
    ]}}]})
  assert.doesNotThrow(()=>manual(f.find('沈枝').selection))
  f.names.push(['second-person','林澈',['另一个称呼']])
  const result=f.find('沈枝')
  const receipt=lookupReceipt({source:()=>'ticket'},f.agent,result)
  assert.equal(receipt.subject_ambiguous,true)
  assert.match(receipt.notice,/同名/)
  assert.doesNotMatch(JSON.stringify(receipt),/second-person|另一个称呼|"lin"/)
  assert.throws(()=>manual(result.selection),/认知对象与已绑定人物/)
  f.names.reverse()
  assert.doesNotThrow(()=>f.check(result.selection,true))
  f.names[0][0]='other-identity'
  assert.throws(()=>f.check(result.selection,true),/人物索引已变化/)
})

test('a compatibility spelling can invalidate a selection but never grant a new binding',t=>{
  const f=fixture(t,'请更新沈枝对林澈的认知。')
  const original=f.find('沈枝')
  assert.equal(original.selection.subject_ambiguous,undefined)
  f.names.push(['other','林澈',['另一个称呼']])
  assert.throws(()=>f.check(original.selection,true),/人物索引已变化/)
  const ambiguous=f.find('沈枝')
  const receipt=lookupReceipt({source:()=>'ticket'},f.agent,ambiguous)
  assert.equal(receipt.subject_ambiguous,true)
  assert.doesNotMatch(JSON.stringify(receipt),/另一个称呼|林澈|other/)
  assert.doesNotThrow(()=>f.check(ambiguous.selection,true))
  const holder=fixture(t,'请更新林澈对沈枝的认知。')
  holder.names.push(['evening','林澈',['掌柜']])
  const choice=holder.find('林澈','沈枝')
  assert.equal(choice.status,'ambiguous')
  assert.equal(choice.can_commit,false)
  assert.equal(choice.selection,undefined)
})

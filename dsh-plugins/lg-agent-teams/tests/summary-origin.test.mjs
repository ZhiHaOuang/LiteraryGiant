import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {createOutline} from '../../lg-storydata/src/service.js'
import {verifySource} from '../src/context.js'
import {checkManualGrant} from '../src/outline-grant.js'
import {clarificationDelivery,matchesDelivery} from '../src/outline-receipt.js'
import {priorSummary,reviewTarget} from '../src/outline.js'
import {findSummary,checkManualSummary,checkSummarySource} from '../src/summary-lookup.js'
import {recordPermission} from '../src/outline-request.js'
import {verifySummaryWrite} from '../src/summary-record.js'
import {summaryStep,submitSummary,assessSummary} from '../src/summary-sync.js'

const world={name:'盐桥夜行凭证',section:'world',chapter:1,quote:'夜过盐桥须出示铜牌。',brief:'请按第1章登记环境《盐桥夜行凭证》。'}
const plot={name:'渡船换帆',section:'plot',chapter:2,quote:'渡船换了青色船帆。',brief:'请登记第二章的情节“渡船换帆”。'}

function fixture(t,indexed=true){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES('project_id','book')")
  db.exec('CREATE TABLE documents(id INTEGER PRIMARY KEY,title,kind,state,active_version_id,sequence,parent_id INTEGER)')
  db.exec('CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content)')
  if(indexed){
    db.exec('CREATE TABLE lg_story_data_records(id TEXT PRIMARY KEY,type,head)')
    db.exec('CREATE TABLE lg_story_data_revisions(id INTEGER PRIMARY KEY,record_id,payload_json,approval)')
  }
  for(const {chapter:n,quote} of [world,plot]){
    db.prepare("INSERT INTO documents VALUES(?,?,'chapter','draft',?,?,NULL)").run(n,'章'+n,n+10,n)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(n+10,n,quote)
  }
  const records=[]
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db),narrativeRecordsAt:()=>records}
  const outline=createOutline(books)
  const main=()=>outline.main('book').items
  let turn=0
  function open(data=world,extra={},onClarify){
    const {brief,section,name,quote,chapter}=data
    const id='turn-'+(++turn)
    const agent={id:'lead',session:{snapshotEvents:()=>[{type:'user/message',data:{id,source:{kind:'user'},content:[{type:'text',text:brief}]}}]}}
    let source,writer
    const store={source:(_,s)=>{source=s;return id},task:()=>writer}
    const result=findSummary(books,'book',agent,{section,name,...extra},store,onClarify)
    const check=(commit=true)=>checkSummarySource(books,'book',agent,source,commit)
    function run({plot_scope,unchanged=false,approval='approved',beforeCommit=()=>{},patch={},world_scope}={}){
      check()
      const key=source.summary_target.id
      const read=()=>priorSummary(outline,source,key)
      const member=(outline_action,inputs=[])=>({owner:agent.id,source_id:id,child:id+outline_action,inputs,outline_action,
        context_read:true,summary_sync:true,outline_priors:{[key]:read().revision}})
      writer=member('propose')
      const request={tools:[{name:'lg_outline_propose'},{name:'lg_outline_review'}]}
      const inspect=task=>seen.push(JSON.parse(summaryStep(request,outline,store,task,source).step.messages[0].content[0].text))
      inspect(writer)
      const decision=unchanged?'unchanged':'create'
      writer.artifact=submitSummary(outline,books,source,writer,{beat:name,comparison:'核对本章正文。',decision,
        ...!unchanged&&{text:quote,basis:'text',evidence:[{at:'c'+chapter+'p1',quote}]},...patch})
      writer.status='completed'
      const reviewer=member('review',['writer'])
      inspect(reviewer)
      const review=assessSummary(outline,store,source,reviewer,{decision:approval,reason:'独立核对指定章的第一段。',
        ...world_scope&&{world_scope},
        ...section==='plot'&&!unchanged&&{plot_scope:plot_scope??{focus:name,stage:'已发生',scope:'切题',at:'c'+chapter+'p1',quote:patch.evidence?.[0]?.quote??quote}}})
      if(review.status!=='approved')return review.status
      beforeCommit()
      check()
      const diff=reviewTarget(outline,store,source,reviewer)
      checkManualGrant(books,outline,agent,source,diff)
      verifySource(books,source)
      outline.commit('book',review.token)
      return verifySummaryWrite(read(),diff)
    }
    const seen=[]
    return {agent,result,source,run,check,seen}
  }
  return {db,books,outline,open,main,records}
}

for(const topic of [world,plot])test(topic.section+' starts with only the named chapter, then resolves by Main without an extracted row',t=>{
  const {open,main}=fixture(t)
  const {name,section,chapter}=topic
  const ordinary=()=>open({...topic,brief:'请核对'+name+'的'+(section==='world'?'环境':'情节')+'档案。'})
  assert.equal(ordinary().result.status,'unmatched')
  const first=open(topic)
  assert.deepEqual(first.result.chapters,[chapter])
  assert.equal(first.result.can_commit,true)
  assert.deepEqual(first.source.records,[])
  assert.equal(first.run({approval:'rejected'}),'rejected')
  assert.equal(main().length,0)
  const written=open(topic).run()
  first.check()
  assert.equal(written.title,name)
  assert.equal(written.section,section)
  assert.equal(written.revision,1)
  assert.equal(written.evidence[0].document_id,chapter)
  assert.equal(open(topic).run({unchanged:true}),'no_change')
  const back=ordinary()
  assert.equal(back.result.can_commit,false)
  assert.equal(back.source.summary_target.id,written.id)
  assert.throws(()=>back.check(),/登记/)
  assert.equal(main().length,1)
  assert.equal(main()[0].revision,1)
})

function replaceChapter(db,chapter,version,body){
  db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(version,chapter,body)
  db.prepare('UPDATE documents SET active_version_id=? WHERE id=?').run(version,chapter)
}

for(const topic of [world,plot])test(topic.section+' compares only the old head and re-cites the active chapter after an edit',t=>{
  const {db,open,main}=fixture(t)
  const first=open(topic), prior=first.run()
  const next=topic===world?'夜过盐桥改验暗号。':'渡船换了白色船帆。'
  replaceChapter(db,topic.chapter,222,next)
  assert.throws(()=>first.check(),/重新定位/)
  assert.equal(open(topic).run({unchanged:true}),'needs_review')
  const patch={text:next,decision:'update',evidence:[{at:'c'+topic.chapter+'p1',quote:next}]}
  assert.throws(()=>open(topic).run({patch}),/遗漏旧引文/)
  patch.omitted=[{prior:1,replacement:1,reason:'旧版已替换。'}]
  assert.equal(open(topic).run({patch,approval:'rejected'}),'rejected')
  assert.equal(main()[0].freshness,'stale')
  const current=open(topic)
  const written=current.run({patch})
  assert.equal(current.seen.length,2)
  for(const data of current.seen){
    assert.equal(data.current.stale,true)
    assert.deepEqual(data.current.evidence,[{old_quote:topic.quote}])
    assert.deepEqual(Object.values(data.passages),[next])
  }
  assert.deepEqual(current.seen[1].proposal.evidence,patch.evidence)
  assert.equal(written.evidence[0].version_id,222)
  assert.deepEqual(main().map(item=>[item.id,item.revision,item.freshness]),[[prior.id,2,'current']])
  assert.equal(open(topic).run({unchanged:true}),'no_change')
})

test('a removed topic stays stale. A second edit during approval or a damaged old version cannot renew it',t=>{
  const {db,open,main}=fixture(t)
  open().run()
  replaceChapter(db,1,222,'桥头的柳树发芽了。')
  assert.equal(open().run({unchanged:true}),'needs_review')
  assert.throws(()=>open().run({patch:{decision:'update'}}),/引文/)
  replaceChapter(db,1,223,world.quote)
  assert.throws(()=>open().run({patch:{decision:'update'},beforeCommit:()=>replaceChapter(db,1,224,'封桥。')}),/重新定位/)
  db.exec("UPDATE document_versions SET content='旧稿变动' WHERE id=11")
  assert.equal(open().source,undefined)
  assert.deepEqual(main().map(m=>[m.revision,m.freshness]),[[1,'stale']])
})

test('each old citation in a revised chapter is retained or explicitly compared',t=>{
  const {db,open}=fixture(t)
  const clause='白昼免费通行。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(world.quote+'\n'+clause)
  const second={at:'c1p2',quote:clause}
  open().run({patch:{text:world.quote+clause,evidence:[{at:'c1p1',quote:world.quote},second]}})
  const next='夜间验暗号。'
  replaceChapter(db,1,222,next+'\n'+clause)
  const patch={decision:'update',text:next+clause,evidence:[{at:'c1p1',quote:next}],
    omitted:[{prior:1,replacement:1,reason:'夜间规则更正。'}]}
  assert.throws(()=>open().run({patch}),/遗漏旧引文 2/)
  patch.evidence.push(second)
  assert.deepEqual(open().run({patch}).evidence.map(e=>e.version_id),[222,222])
})

test('plain author slots are creation only, with no generic permission, guessed title or second write',t=>{
  const {open,main,db}=fixture(t,false)
  const place={...world,name:'盐桥',brief:'请整理第 1 章盐桥的环境并记进环境档案。'}
  assert.equal(recordPermission(place.brief),false)
  const first=open(place)
  assert.equal(first.result.can_commit,true)
  assert.throws(()=>checkManualSummary(first.agent),/单章题名/)
  for(const input of [{name:'盐桥夜行'},{name:'盐'},{section:'plot'},{through_chapter:2},{title:'盐桥'}])
    assert.throws(()=>open(place,input),/作者明确/)
  const written=first.run()
  assert.equal(open(place).result.status,'existing')
  assert.equal(open(place).source,undefined)
  assert.throws(()=>first.check(),/重新定位/)
  assert.equal(open({...place,brief:'请整理第2章盐桥的环境并记进环境档案。'}).source,undefined)
  replaceChapter(db,1,222,'盐桥不再查验铜牌。')
  assert.equal(open(place).result.status,'needs_review')
  assert.deepEqual(main().map(m=>[m.id,m.revision]),[[written.id,1]])
})

test('a paraphrase requires an explicit author title, with a usable example and no automatic creation',t=>{
  const {open,main}=fixture(t)
  const missing=open({...plot,brief:'梳理第二章发生的渡船换帆事件，登记到情节档案。'})
  assert.equal(missing.source,undefined)
  assert.equal(missing.result.status,'unmatched')
  assert.match(missing.result.message,/未逐字.*请按第2章登记情节《渡船换帆》。/)
  const brief=missing.result.message.match(/“([^”]+)”/u)[1]
  assert.equal(open({...plot,brief}).result.can_commit,true)
  assert.deepEqual(main(),[])
})

test('ordinary single-chapter registration refuses references, compound actions, lookalikes and missing grants',t=>{
  const {db,open,records,main}=fixture(t)
  const brief='梳理第2章发生的渡船换帆事件，登记到情节档案。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=12').run('渡船换帆。第一件事。某一事件。')
  for(const text of ['不要'+brief,'能否'+brief,'示例：'+brief,'“'+brief+'”',brief.replace('。','？'),brief+'再改正文。',
    brief.replace('2','1、2'),brief.replace('登记到','先不要登记到'),brief.replace('登记到情节档案','给我看看')]){
    assert.throws(()=>open({...plot,brief:text}),/作者|登记|截止|范围|情节/)
  }
  for(const name of ['某一','第一件事','渡船换帆和开航','渡船换帆后开航']){
    assert.throws(()=>open({...plot,name,brief:brief.replace(plot.name,name)}),/截止|范围|情节/)
  }
  assert.equal(open({...plot,brief}).result.can_commit,true)
  records.push({id:'existing',title:'渡船换帆前夕',type:'event',payload:{},approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:2,version_id:12}]})
  const blocked=open({...plot,brief})
  assert.equal(blocked.result.status,'ambiguous')
  assert.equal(blocked.source,undefined)
  assert.doesNotMatch(JSON.stringify(blocked.result),/前夕|existing/)
  assert.deepEqual(main(),[])
})

test('the quoted title is data, never a grant. No invented ID, title, section or wider range',t=>{
  const {open,main}=fixture(t)
  const {brief}=world
  for(const text of [brief+'再把正文重写。','不要'+brief,brief.replace('。','？'),'能否'+brief,'请按第1章核对环境《盐桥夜行凭证》。',
    '请登记环境《盐桥夜行凭证》。','请按前1章登记环境《盐桥夜行凭证》。','请按第1、2章登记环境《盐桥夜行凭证》。',
    '请按第1章登记情节和环境《盐桥夜行凭证》。','请按第1章登记环境《盐桥夜行凭证与渡船换帆》。',
    '请按第1章登记环境《盐桥夜行凭证》《渡船换帆》。','示例：'+brief,'“'+brief+'”']){
    let request
    try{request=open({...world,brief:text})}catch{continue}
    assert.equal(request.source,undefined,text)
  }
  for(const patch of [{id:'invented'},{title:'其他题'},{name:'盐桥'},{section:'plot'},{through_chapter:2},{subject:'其他'}])
    assert.throws(()=>open(world,patch),/作者明确/)
  for(const name of ['全部资料','所有资料','一条规则','新事项','盐桥夜行凭证与渡船换帆'])
    assert.throws(()=>open({...world,name,brief:'请按第1章登记环境《'+name+'》。'}))
  assert.throws(()=>open().run({patch:{id:'invented'}}))
  assert.throws(()=>open().run({patch:{evidence:[{at:'c2p1',quote:plot.quote}]}}))
  assert.deepEqual(main(),[])
})

test('conflicts never become a fresh ID, including stale, retracted and historical names',t=>{
  const {open,records,db,main}=fixture(t)
  const near={id:'r',title:'盐桥旧凭证',type:'world_rule',payload:{},approval:'candidate',freshness:'current',related_changed:[],
    evidence:[{document_id:1,version_id:11}]}
  const block=()=>{
    const {result,source}=open()
    assert.equal(result.status,'ambiguous')
    assert.deepEqual(result.matches,[])
    assert.equal(source,undefined)
  }
  records.push(near)
  block()
  records.push({...near,id:'r2',title:world.name})
  block()
  records.splice(0,2,{...near,approval:'withdrawn'})
  block()
  records.splice(0,1)
  db.prepare("INSERT INTO lg_story_data_records VALUES('old','world_rule',2)").run()
  const insert=db.prepare("INSERT INTO lg_story_data_revisions VALUES(?,'old',?,?)")
  insert.run(1,JSON.stringify({title:world.name}),'withdrawn')
  insert.run(2,JSON.stringify({title:'另一条规章'}),'candidate')
  block()
  assert.deepEqual(main(),[])
})

test('an extraction arriving between review and commit or after registration cannot hijack the host key',t=>{
  const {open,main,records,db}=fixture(t)
  const item={id:'r',title:world.name,type:'world_rule',payload:{},approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:11}]}
  assert.throws(()=>open().run({beforeCommit:()=>records.push(item)}),/重新定位/)
  assert.deepEqual(main(),[])
  records.pop()
  const first=open({...world,brief:'请根据第1章原文，核实并登记环境规则『盐桥夜行凭证』。'}).run()
  records.push(item)
  assert.equal(open().source,undefined)
  assert.equal(open({...world,brief:'请登记盐桥夜行凭证的环境档案。'}).source,undefined)
  records.pop()
  db.prepare("INSERT INTO lg_story_data_records VALUES(?,'world_rule',1)").run(first.id)
  assert.equal(open().source,undefined)
  assert.equal(main()[0].id,first.id)
  assert.equal(main().length,1)
})

test('a historical alias outside the selected chapter can veto the title without revealing the conflicting record',t=>{
  const {open,db}=fixture(t)
  db.prepare("INSERT INTO lg_story_data_records VALUES('private','entity',1)").run()
  const item={title:'不可泄露的后文标题',payload:{entity_kind:'place',name:'客栈',aliases:[world.name]}}
  db.prepare("INSERT INTO lg_story_data_revisions VALUES(1,'private',?,'withdrawn')").run(JSON.stringify(item))
  const {source,result}=open()
  assert.equal(source,undefined)
  assert.doesNotMatch(JSON.stringify(result),/private|不可泄露|客栈/)
})

test('request and current evidence stay bound even after approval. Missing or changed prose cannot create another head',t=>{
  const {open,db,main}=fixture(t)
  const replace=text=>db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(text)
  assert.throws(()=>open().run({beforeCommit:()=>replace('改版后再也不查铜牌。')}),/重新定位/)
  assert.deepEqual(main(),[])
  replace('')
  assert.throws(()=>open(),/缺少正文/)
  replace(world.quote)
  open().run()
  assert.equal(open({...world,brief:'请把第二章的《盐桥夜行凭证》登记到环境档案。'}).source,undefined)
  replace('改版后再也不查铜牌。')
  assert.equal(open().source,undefined)
  assert.equal(open({...world,brief:'请核对盐桥夜行凭证的环境档案。'}).source,undefined)
  assert.equal(main().length,1)
})

test('manual actors cannot claim the private namespace or duplicate its heading on an old book',t=>{
  const {open,books,outline,main}=fixture(t,false)
  const {id}=open({...world,brief:'请把第1章的《盐桥夜行凭证》登记到环境档案。'}).run()
  const {source,agent}=open({...world,brief:'请登记盐桥夜行凭证的环境档案。'})
  for(const key of [id,'other']){
    const changes=[{after:{id:key,title:world.name,section:'world',module:'core@1.summary'}}]
    assert.throws(()=>checkManualGrant(books,outline,agent,{...source,summary_target:undefined},{changes}),/作者/)
  }
  assert.equal(main().length,1)
})

test('alternate label spellings can veto a write, never grant an ID or expose a hidden alias',t=>{
  const {open,db,records,main}=fixture(t)
  const topic={...world,name:'盐桥',brief:'请按第1章登记环境《盐桥》。'}
  const place=alias=>({id:'private',type:'entity',title:'河口商埠',payload:{entity_kind:'place',name:'河口商埠',aliases:[alias]},
    approval:'candidate',freshness:'current',evidence:[{document_id:1,version_id:11}]})
  for(const alias of ['盐·桥','盐　桥','盐的桥']){
    records.splice(0,1,place(alias))
    const {source,result}=open(topic)
    assert.equal(source,undefined)
    assert.equal(result.can_commit,false)
    assert.doesNotMatch(JSON.stringify(result),/河口商埠|private/)
  }
  records.pop()
  db.prepare("INSERT INTO lg_story_data_records VALUES('private','entity',1)").run()
  db.prepare("INSERT INTO lg_story_data_revisions VALUES(1,'private',?,'withdrawn')").run(JSON.stringify(place('盐·桥')))
  assert.equal(open(topic).source,undefined)
  assert.deepEqual(main(),[])
})

test('an alias added after registration blocks updates, without breaking plain inspection',t=>{
  const {open,records,main}=fixture(t)
  const topic={...world,name:'盐桥',brief:'请按第1章登记环境《盐桥》。'}
  open(topic).run()
  records.push({id:'x',type:'entity',title:'河港',payload:{entity_kind:'place',name:'河港',aliases:['盐·桥']},
    approval:'candidate',freshness:'current',evidence:[{document_id:1,version_id:11}]})
  assert.equal(open({...topic,brief:'请登记盐桥的环境档案。'}).source,undefined)
  assert.equal(open({...topic,brief:'请核对盐桥的环境档案。'}).result.can_commit,false)
  assert.equal(main()[0].revision,1)
})

test('a suspension in an explicitly named plot is not a suspension of the write',t=>{
  for(const [name,noun] of [['暂缓审判','的过程'],['取消婚约','的经过'],['取消婚约','这一情节']]){
    const {open,records}=fixture(t)
    const brief='请把'+name+noun+'登记到情节档案。'
    const row={id:'old',title:name,type:'event',payload:{},approval:'candidate',freshness:'current',related_changed:[],
      evidence:[{document_id:1,version_id:11}]}
    records.push(row)
    const {source,result}=open({...plot,name,brief})
    assert.equal(result.can_commit,true,brief)
    assert.equal(source.summary_target.id,'old')
    assert.equal(source.summary_target.title,name)
    records.push({...row,id:'second'})
    assert.equal(open({...plot,name,brief}).source,undefined)
  }
  for(const s of ['请暂缓登记审判的情节。','请把暂缓登记的情节登记到情节档案。','请把取消更新的过程登记到情节档案。',
    '请把暂缓审判的过程登记到情节档案，先让我确认。','请把暂缓审判的过程登记到情节档案，暂缓执行。',
    '请把暂缓写入的过程登记到情节档案。','请把暂缓审判与取消婚约的过程登记到情节档案。',
    '请把取消本次操作的经过登记到情节档案。','翻译“请把暂缓审判的过程登记到情节档案”。'])
    assert.equal(recordPermission(s),false,s)
})

test('a plain chapter collision explains the requested scope without identifying another chapter or its records',t=>{
  const {open,records,main}=fixture(t)
  records.push({id:'hidden-id',title:'盐桥私港',type:'entity',payload:{entity_kind:'place',name:'盐桥私港'},
    approval:'candidate',freshness:'current',evidence:[{document_id:1,version_id:11}]})
  const topic={...world,chapter:2,name:'盐桥',brief:'请整理第2章盐桥的环境并记进环境档案。'}
  let ticket
  const {source,result}=open(topic,{},(binding,scene)=>{ticket=clarificationDelivery('book',binding,scene,'only')})
  assert.equal(source,undefined)
  assert.equal(result.status,'ambiguous')
  assert.deepEqual(result.matches,[])
  for(const text of [result.message,ticket.text]){
    assert.match(text,/第2章.*环境/)
    assert.match(text,/已有资料.*题名/)
    assert.doesNotMatch(text,/第1章|私港|hidden-id/)
  }
  assert.deepEqual(main(),[])
})

test('only an exact single-chapter registration can request a fixed, private clarification',t=>{
  const {open,records,main}=fixture(t)
  const never=()=>assert.fail('unexpected clarification')
  assert.equal(open(world,{},never).result.status,'located')
  records.push({id:'private',title:'盐桥停工',type:'scene',payload:{},approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:11}]})
  assert.equal(open({...world,brief:'请核对盐桥夜行凭证的环境档案。'},{},never).result.status,'ambiguous')
  let ticket
  const capture=(binding,scene)=>{ticket=clarificationDelivery('book',binding,scene,'only')}
  const {result}=open(world,{},capture)
  assert.equal(result.status,'ambiguous')
  assert.match(ticket.text,/已有场景.*规则/)
  assert.doesNotMatch(ticket.text,/盐桥|停工|private|ID|第1章/)
  records[0].type='world_rule'
  open(world,{},capture)
  assert.match(ticket.text,/已有资料.*题名/)
  assert.deepEqual(main(),[])
})

test('a clarification closes only one successful first-step lookup with no skipped siblings or later user input',()=>{
  const ticket=clarificationDelivery('book',{allowed:true,message_id:'u'},false,'only')
  const user={role:'user',id:'u',source:{kind:'user'}}
  const block={type:'tool-call',id:'only',name:'lg_team_outline_find'}
  const tool={role:'tool',toolCallId:block.id}
  const messages=[user,{role:'assistant',content:[block]},tool]
  const start={type:'turn/start'},input={type:'user/message',data:user}
  const call={type:'tool/call',data:{name:block.name,callId:block.id,step:1}}
  const result={type:'tool/result',data:{message:tool}}
  const events=[start,input,call,result]
  const matches=(ms=messages,es=events)=>matchesDelivery(ticket,ms,es)
  assert.equal(matches([...messages,{role:'user',source:{kind:'runtime-context'}}]),true)
  assert.equal(matches([user,{role:'assistant',content:[block,{...block,id:'other'}]},tool]),false)
  assert.equal(matches([...messages,user]),false)
  assert.equal(matches([user,messages[1],{...tool,isError:true}]),false)
  assert.equal(matches(messages,[input,call,result]),false)
  assert.equal(matches(messages,[start,input,call,result,call,result]),false)
  assert.equal(matches(messages,[start,input,{...call,data:{...call.data,step:2}},result]),false)
  assert.equal(matches(messages,[...events,{type:'turn/end'}]),false)
})

test('a scene sharing one phrase needs clarification before a proposer starts. Ordinary reading stays available',async t=>{
  const {apply}=await import('../index.js')
  const {records,books,outline,db}=fixture(t)
  const brief='请按第1章登记环境《南港盐炉烧制》。'
  records.push({id:'scene',title:'北坊砖瓦烧制',type:'scene',payload:{},approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:11}]})
  db.prepare("UPDATE document_versions SET content='北坊烧制砖瓦。南港烧制盐炉。' WHERE id=11").run()
  const path=realpathSync(mkdtempSync(join(tmpdir(),'lg-summary-test-')))
  books.list=()=>[{path,id:'book',name:'合成短篇'}]
  books.storyData=()=>({records,total:records.length})
  const tools=new Map(),guards=[],calls=[]
  const services={literaryStoryData:outline,agentPresets:{composedPreset:()=> 'lg'}}
  apply({tools:{register:tool=>tools.set(tool.name,tool),guard:g=>guards.push(g)},literaryBooks:books,
    agents:{list:()=>[]},subagents:{startActivation(args){calls.push(args);throw Error('mock activation')}},
    get:key=>services[key],effect(fn){const dispose=fn();if(typeof dispose==='function')t.after(dispose)},
    provide(key,value){services[key]=value},on(){},inject(){}
  },{stateDirectory:join(path,'state'),budgetMode:'limited',budgetId:'test',requestLimit:1,activation:'preset'})
  const agent={id:'lead',session:{header:{cwd:path},snapshotEvents:()=>[{type:'user/message',
    data:{id:'u',source:{kind:'user'},content:[{type:'text',text:brief}]}}]}}
  async function use(name,args){
    const exec={agent,name,arguments:args,signal:new AbortController().signal,concludeTurn(){}}
    for(const guard of guards)assert.equal(guard(exec),undefined)
    return tools.get(name).execute(args,exec)
  }
  const result=await use('lg_team_outline_find',{section:'world',name:'南港盐炉烧制'})
  assert.equal(result.status,'ambiguous')
  assert.match(result.message,/场景.*规则/)
  assert.doesNotMatch(JSON.stringify(result),/北坊|砖瓦/)
  const {source_id}=await use('lg_team_prepare',{brief:'换成手工提议',chapters:[1],through_chapter:1})
  const args={role:'analysis',source_id,objective:'核对本章',inputs:[],operation:'manual'}
  await assert.rejects(use('lg_team_delegate',{...args,outline_action:'propose'}),/单章题名/)
  assert.equal(calls.length,0)
  assert.equal((await use('lg_team_source',{source_id})).chapters.length,1)
  await assert.rejects(use('lg_team_delegate',{...args,operation:'plain'}),/mock activation/)
  assert.equal(calls.length,1)
})

test('a search term may be short, but registration keeps the exclusive subject and the speaker',t=>{
  const {open,main,records,db}=fixture(t)
  const title='只有持印者能见到城门'
  const topic={...world,name:'城门',brief:'请核实只有持印者能见到城门的设定，登记到环境档案。',
    quote:'守卫说，只有持印者能见到城门。'}
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(topic.quote)
  records.push({id:'gate',title,type:'world_rule',basis:'character_statement',payload:{},approval:'candidate',
    freshness:'current',related_changed:[],evidence:[{document_id:1,version_id:11}]})
  for(const brief of ['请核实只有持印者能见到城门的设定。','请核实只有持印者能见到城门的设定，先不要登记到环境档案。']){
    const q=open({...topic,brief})
    assert.equal(q.result.can_commit,false)
    assert.throws(()=>q.check())
  }
  assert.equal(open(topic).result.can_commit,true)
  assert.equal(open(topic).run({approval:'rejected'}),'rejected')
  assert.equal(main().length,0)
  assert.equal(open({...topic,name:title}).run(),'rejected')
  const item=open({...topic,name:title}).run({world_scope:{voice:'人物说法',speaker:'守卫',marker:'守卫说',
    at:'c1p1',quote:'只有持印者能见到城门。'}})
  assert.equal(item.title,title)
  assert.equal(item.text,topic.quote)
  assert.equal(item.id,'gate')
  assert.equal(main().length,1)
})

test('speech alone does not prove a world rule and an approval must preserve its attribution',t=>{
  const {open,records,db,main}=fixture(t)
  const name='夜间封桥'
  const quote='天黑以后盐桥就会封闭。'
  const text='据巡桥人所说，天黑以后盐桥就会封闭。'
  const question={...world,name,quote,brief:'请核实夜间封桥的设定，登记到环境档案。'}
  records.push({id:'lock',title:name,type:'world_rule',payload:{},approval:'candidate',
    freshness:'current',related_changed:[],evidence:[{document_id:1,version_id:11}]})
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('“'+quote+'”巡桥人说。')
  const at='c1p1'
  const grant={voice:'人物说法',at,quote,marker:'据巡桥人所说',speaker:'巡桥人'}
  for(const world_scope of [undefined,{...grant,speaker:undefined,voice:'未明'},{...grant,speaker:undefined,voice:'叙述明示'},{...grant,marker:'据说'},{...grant,marker:'天黑以后'},
    {...grant,at:'c1p2'},{...grant,quote:'盐桥常年封闭。'},{...grant,speaker:undefined,voice:'传闻',marker:undefined}]){
    assert.equal(open(question).run({patch:{text},world_scope}),'rejected')
    assert.equal(main().length,0)
  }
  assert.equal(open(question).run({world_scope:grant}),'rejected')
  assert.equal(open(question).run({approval:'rejected'}),'rejected')
  assert.equal(open(question).run({patch:{text},world_scope:grant}).text,text)
  assert.equal(main().length,1)
})

test('an independent narrative source can establish a rule even when another citation quotes a speaker',t=>{
  const {open,records,db}=fixture(t)
  const name='夜间封桥',quote='夜间不得过桥。'
  const question={...world,name,quote,brief:'请核实夜间封桥的设定，登记到环境档案。'}
  records.push({id:'lock',title:name,type:'world_rule',payload:{},approval:'candidate',
    freshness:'current',related_changed:[],evidence:[{document_id:1,version_id:11}]})
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('巡桥人说：“'+quote+'”\n\n盐桥入夜后禁止通行。')
  const world_scope={voice:'叙述明示',at:'c1p2',quote:'盐桥入夜后禁止通行。'}
  const evidence=[{at:'c1p1',quote},{at:world_scope.at,quote:world_scope.quote}]
  assert.equal(open(question).run({world_scope}),'rejected')
  assert.equal(open(question).run({patch:{evidence},world_scope}).text,quote)
})

test('do not rewrite the reason for a world rule as an additional entrance requirement',t=>{
  const quote='只有巡桥人才能夜过盐桥，因为他们持有银制徽章。'
  const narrowed='只有持有银制徽章的巡桥人才能夜过盐桥。'
  const question={...world,quote}
  for(const quoted of [true,false]){
    const {db,open,main}=fixture(t)
    const speech=quoted?'“'+quote+'”守门人说。':quote
    db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(speech)
    const mark=quoted?'守门人说，':''
    const args=quoted?{world_scope:{voice:'人物说法',at:'c1p1',quote,marker:'守门人说',speaker:'守门人'}}:{}
    assert.equal(open(question).run({...args,patch:{text:mark+narrowed}}),'rejected')
    assert.equal(main().length,0)
    const text=mark+'只有巡桥人能夜过盐桥。原因是他们持有银制徽章。'
    assert.equal(open(question).run({...args,patch:{text}}).text,text)
  }
  const {db,open}=fixture(t)
  const other='新规明定只有持有银制徽章的巡桥人才能夜过盐桥。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(quote+'\n\n'+other)
  const evidence=[{at:'c1p1',quote},{at:'c1p2',quote:other}]
  assert.equal(open(question).run({patch:{text:narrowed,evidence}}).text,narrowed)
})

test('a named claim can cite its speaker separately but must not borrow a name inside the speech',t=>{
  const {db,open,main,outline}=fixture(t)
  const lead='山猫拉住她说'
  const quote='夜过盐桥要让巡桥人看清铜牌。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11')
    .run(lead+'：“先别过桥。”\n\n“为什么？”\n\n“'+quote+'”')
  const ask={...world,quote}
  const text='山猫说，'+quote
  const scope={voice:'人物说法',at:'c1p3',quote,marker:'山猫说',speaker:'山猫',speaker_at:'c1p1'}
  const heard={at:'c1p3',quote}
  const evidence=[{at:'c1p1',quote:lead},heard]
  const approve=(world_scope,refs,body=text)=>open(ask).run({patch:{text:body,evidence:refs},world_scope})
  assert.equal(approve(scope,[heard]),'rejected')
  assert.equal(approve(scope,[{at:'c1p1',quote:'先别过桥。'},heard]),'rejected')
  for(const changes of [{speaker_at:'c1p2'},{speaker:'石工'},{speaker:undefined},{speaker_at:undefined}])
    assert.equal(approve({...scope,...changes},evidence),'rejected')
  assert.equal(approve({...scope,speaker:'巡桥人',speaker_at:'c1p3',marker:'巡桥人说'},evidence,'巡桥人说，'+quote),'rejected')
  assert.equal(main().length,0)
  const row=approve(scope,evidence)
  assert.equal(row.text,text)
  const [version]=outline.history('book',{id:row.id,module:row.module})
  assert.deepEqual(version.worldOrigin,{voice:'人物说法',claim:2,speaker:1})
})

test('an attribution uses the precise signature and claim when there are several snippets in one paragraph',t=>{
  const {db,open,outline}=fixture(t)
  const claim='夜行要出示蓝色凭证。',signature='巡桥人说'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11')
    .run('一阵冷雨落下来。'+signature+'：“'+claim+'”')
  const at='c1p1'
  const row=open({...world,quote:claim}).run({
    patch:{text:'巡桥人说，'+claim,evidence:['一阵冷雨落下来。',claim,signature].map(quote=>({at,quote}))},
    world_scope:{voice:'人物说法',marker:signature,speaker:'巡桥人',quote:claim,at}
  })
  const [version]=outline.history('book',{id:row.id,module:row.module})
  assert.deepEqual(version.worldOrigin,{voice:'人物说法',claim:2,speaker:3})
})

test('a second named quotation needs an explicit attribution if the claim snippet omits the speaker',t=>{
  const {db,open,outline}=fixture(t)
  const lead='山猫往后退了一步。',claim='夜过盐桥要出示铜牌。',text='据山猫说，'+claim
  db.prepare('UPDATE document_versions SET content=? WHERE id=11')
    .run(lead+'\n\n“'+claim+'”说到这儿，山猫抬手指了指岸边。')
  const scope={voice:'人物说法',at:'c1p2',quote:claim,marker:'据山猫说',speaker:'山猫'}
  const patch={text,evidence:[{at:'c1p1',quote:lead},{at:'c1p2',quote:claim}]}
  const attempt=world_scope=>open({...world,quote:claim}).run({patch,world_scope})
  for(const verdict of [scope,{...scope,speaker_at:'c1p2'}])
    assert.throws(()=>attempt(verdict),/speaker_at.*c1p1/)
  const item=attempt({...scope,speaker_at:'c1p1'})
  assert.deepEqual(outline.history('book',{id:item.id,module:item.module})[0].worldOrigin,
    {voice:'人物说法',claim:2,speaker:1})
})

for(const [intro,openMark,closeMark] of [['解说道','“','”'],['说：','「','」'],['问道','『','』'],['说','"','"']]){
  test('a citation can span the introduction and stop halfway through a speech: '+intro+openMark,t=>{
    const {db,open}=fixture(t)
    const claim='夜过盐桥要出示铜牌。',quote='守桥人'+intro+openMark+claim
    db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(quote+'别把凭证落在家里。'+closeMark)
    const request={...world,quote},at='c1p1'
    const patch={text:claim,evidence:[{at,quote}]}
    assert.equal(open(request).run({patch}),'rejected')
    assert.equal(open(request).run({patch,world_scope:{voice:'叙述明示',at,quote}}),'rejected')
    const text='据守桥人说，'+claim
    assert.equal(open(request).run({patch:{...patch,text},world_scope:{
      voice:'人物说法',at,quote:claim,marker:'据守桥人说',speaker:'守桥人'}}).text,text)
  })
}

test('a quoted place name or another sentence in the same paragraph is not speaker testimony',t=>{
  const {db,open}=fixture(t)
  const quote='“盐桥”是一座石桥。'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11')
    .run('镇上称它为'+quote+'守桥人说：“别走夜路。”')
  assert.equal(open({...world,quote}).run().text,quote)
})

for(const [intro,body,after,voice] of [
 ['守桥人开口：“沿岸有雾。','', '”','人物说法'],
 ['守桥人开口：“沿岸有雾。','', '\n\n拿好东西。”','人物说法'],
 ['','守桥人说：“','\n\n别弄丢了。”','人物说法'],
 ['','守桥人说，','','人物说法'],
 ['','据说，','','传闻'],
 ['','相传','','传闻']
]){
 test('preserve the source of a continued or reported line: '+JSON.stringify([intro,body,after]),t=>{
  const {db,open,main,outline}=fixture(t)
  const {quote}=world,at=intro?'c1p2':'c1p1'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11')
   .run((intro?intro+'\n\n':'')+body+quote+after)
  const marker=voice==='传闻'?'据说':'守桥人说'
  const text=marker+'，'+quote
  const evidence=[{at,quote}]
  if(voice==='人物说法')evidence.push({at:'c1p1',quote:intro?'守桥人开口':'守桥人说'})
  const attempt=(value,world_scope)=>open().run({patch:{text:value,evidence},world_scope})
  assert.equal(attempt(quote),'rejected')
  assert.equal(attempt(quote,{voice:'叙述明示',at,quote}),'rejected')
  assert.equal(main().length,0)
  const row=attempt(text,{voice,at,quote,marker,...voice==='人物说法'&&{speaker:'守桥人',speaker_at:'c1p1'}})
  assert.equal(row.text,text)
  assert.deepEqual(outline.history('book',{id:row.id,module:row.module})[0].worldOrigin,
    {voice,claim:1,...voice==='人物说法'&&{speaker:2}})
 })
}

test('a rule narrated after the end of speech does not inherit the previous attribution',t=>{
 for(const intro of ['巡桥人说：“姑娘别动。”','巡桥人说，天要下雨。','据说，巡桥人是个好人。','守桥人说：“先别过桥。\n\n天要下雨。”','老人爱听评书和小说，']){
  const {db,open}=fixture(t)
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(intro+world.quote)
  const at=intro.includes('\n')?'c1p2':'c1p1'
  assert.equal(open().run({patch:{evidence:[{at,quote:world.quote}]}}).text,world.quote)
 }
})

for(const [prefix,suffix,signature] of [
 ['守桥人对女巫说：“','”','守桥人对女巫说'],
 ['守桥人朝女巫喊道：“','”','守桥人朝女巫喊道'],
 ['守桥人向女巫解释道，','','守桥人向女巫解释道'],
 ['“','”守桥人对女巫说。','守桥人对女巫说']
]){
 test('a listener named in a speech tag cannot sign the claim: '+prefix+suffix,t=>{
  const {db,open,main,outline}=fixture(t)
  const {quote}=world,at='c1p1'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(prefix+quote+suffix)
  const evidence=[{at,quote:signature},{at,quote}]
  const attempt=speaker=>open().run({patch:{text:speaker+'说，'+quote,evidence},
    world_scope:{voice:'人物说法',at,quote,marker:speaker+'说',speaker}})
  assert.equal(attempt('女巫'),'rejected')
  assert.equal(main().length,0)
  const row=attempt('守桥人')
  assert.deepEqual(outline.history('book',{id:row.id,module:row.module})[0].worldOrigin,
    {voice:'人物说法',speaker:1,claim:2})
 })
}

test('naming the listener elsewhere does not make the listener the speaker',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world,at='c1p2'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('女巫走了过来。\n守桥人对女巫说：“'+quote+'”')
  const evidence=[{at:'c1p1',quote:'女巫走了过来。'},{at,quote}]
  assert.equal(open().run({patch:{text:'女巫说，'+quote,evidence},world_scope:{
    voice:'人物说法',at,quote,marker:'女巫说',speaker:'女巫',speaker_at:'c1p1'}}),'rejected')
  assert.equal(main().length,0)
})

test('a speech introduction cannot prove a rule and the subject alone is not a hearsay marker',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world,at='c1p1'
  const tag='守桥人说'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(tag+'：“'+quote+'”')
  const evidence=[{at,quote:tag},{at,quote}]
  assert.equal(open().run({patch:{evidence},world_scope:{voice:'叙述明示',at,quote:tag}}),'rejected')
  assert.equal(open().run({patch:{text:tag+'，'+quote,evidence},
    world_scope:{voice:'人物说法',at,quote:tag,speaker:'守桥人',marker:tag}}),'rejected')
  assert.equal(open().run({patch:{evidence},world_scope:{voice:'传闻',at,quote,marker:'夜过盐桥'}}),'rejected')
  assert.equal(main().length,0)
})

test('a gesture in a different paragraph can locate a speaker but cannot double as the claim',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world
  const gesture='守桥人连连摆头'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(gesture+'。\n\n“'+quote+'”')
  const evidence=[{at:'c1p1',quote:gesture},{at:'c1p2',quote}]
  const text='守桥人称，'+quote
  const ask=claim=>open().run({patch:{text,evidence},world_scope:{voice:'人物说法',...claim,
    marker:'守桥人称',speaker:'守桥人',speaker_at:'c1p1'}})
  assert.equal(ask(evidence[0]),'rejected')
  assert.equal(main().length,0)
  assert.equal(ask(evidence[1]).text,text)
})

test('a name alone cannot attribute a rule, while a direct quotation can identify its speaker',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world,at='c1p2',speaker='守桥人',speaker_at='c1p1'
  const lead=speaker+'摇了摇头'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(lead+'。\n\n“'+quote+'”')
  const evidence=[{at:speaker_at,quote:lead},{at,quote}]
  const inspect=(marker,text)=>open().run({patch:{text,evidence},
    world_scope:{voice:'人物说法',at,quote,marker,speaker,speaker_at}})
  for(const marker of [speaker,speaker+'。',speaker+'，',speaker+' '])
    assert.equal(inspect(marker,'当时在场的还有'+marker+(marker===speaker?'。':'')+quote),'rejected')
  assert.equal(main().length,0)
  const text=speaker+'：“'+quote+'”'
  assert.equal(inspect(speaker+'：',text).text,text)
})

test('an unrelated sentence does not attribute a verbatim claim, even if the source kind changes',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world,speaker='守桥人',gesture=speaker+'摇了摇头'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(gesture+'。\n\n“'+quote+'”')
  const evidence=[{at:'c1p1',quote:gesture},{at:'c1p2',quote}]
  const inspect=(voice,marker,text)=>open().run({patch:{text,evidence},
    world_scope:{voice,marker,at:'c1p2',quote,...voice==='人物说法'&&{speaker,speaker_at:'c1p1'}}})
  for(const voice of ['人物说法','传闻']){
    for(const marker of [gesture,'守桥人也在场']){
      assert.equal(inspect(voice,marker,marker+'。'+quote),'rejected')
      assert.equal(inspect(voice,marker,quote+marker+'。'),'rejected')
    }
  }
  assert.equal(inspect('传闻',speaker,'守桥人也在场。'+quote),'rejected')
  assert.equal(main().length,0)
  const text='这是守桥人的说法。'+quote
  assert.equal(inspect('人物说法','守桥人的说法',text).text,text)
})

test('a separately introduced rumour retains its qualification',t=>{
  const {db,open}=fixture(t)
  const {quote}=world,at='c1p1',marker='坊间传闻'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('据说，'+quote)
  const text='以下只是坊间传闻。'+quote
  assert.equal(open().run({patch:{text},world_scope:{voice:'传闻',at,quote,marker}}).text,text)
})

test('a cited earlier step is not the action witnessed after it, even in a retrospective scene',t=>{
  const {db,open,main,outline}=fixture(t)
  const lines=['水手响应招募，来到渡口。','水手已到船边，等候登船。','“带他上来，”船长点了点头，说道。','他被大副领进了船舱。']
  db.prepare('UPDATE document_versions SET content=? WHERE id=12').run([...lines].reverse().join('\n'))
  const evidence=lines.map((quote,i)=>({at:'c2p'+(4-i),quote}))
  const focus='水手响应招募后被大副领进船舱'
  const inspect=ref=>open({...plot,name:'水手登船',brief:'请登记第2章的情节《水手登船》。'}).run({
    patch:{text:'水手响应招募后到船边等候，船长让人带他上来，他被大副领进船舱。',evidence},
    plot_scope:{focus,stage:'已发生',scope:'切题',...ref}})
  for(const ref of [...evidence.slice(0,3),{at:'c2p2',quote:'点了点头'}]){
    assert.equal(inspect(ref),'rejected')
    assert.equal(main().length,0)
  }
  const row=inspect(evidence[3])
  assert.deepEqual(outline.history('book',{id:row.id,module:row.module})[0].plotReview,
    {focus,stage:'已发生',claim:4})
})

test('a command can be the milestone, but the command alone cannot prove its execution',t=>{
  const quote='守卫下令关闭东城门。'
  for(const [focus,stage,source,valid,cite=source] of [
    ['关闭东城门','已发生',quote,false],
    ['守卫下令关闭东城门','已发生',quote,true],
    ['关闭东城门','意图或指令',quote,true],
    ['东城门是否已经关闭','尚无定论',quote,true],
    ['关闭东城门','已发生',quote+'守城人随即关上了大门。',true],
    ['关闭东城门','已发生','“我早把东城门关上了。”他说。',true],
    ['关闭东城门','已发生','“立刻把东城门关上！”守卫喊道。',false],
    ['关闭东城门','已发生','守卫命令关门，城门已经关闭。',true],
    ['关闭东城门','已发生','守卫下令后东城门终于关闭。',true],
    ['关闭东城门','已发生',quote,false,'关闭东城门'],
    ['把客人带进来','已发生','侍从带他进来。',true,'带他进来'],
    ['把客人带进来','已发生','“带他进来！”她说。',false,'带他进来'],
    ['船只返港','已发生','“快把船开回港口！”',false],
    ['客人进了庭院','已发生','“带他过来！”他喊道。',false],
    ['船只返港','已发生','“快把船开回港口！”水手照办了。',true],
    ['猎手回到营地','已发生','猎手回营复命。',true]
  ]){
    const {db,open,main}=fixture(t)
    db.prepare('UPDATE document_versions SET content=? WHERE id=12').run(source)
    open({...plot,quote:source}).run({plot_scope:{focus,stage,scope:'切题',at:'c2p1',quote:cite}})
    assert.equal(main().length,Number(valid),focus+' '+source+' '+stage)
  }
})

for(const [gap,line,signature] of [
  ['','守桥人说：“*”','守桥人说'],
  ['\n','守桥人说：“*”','守桥人说'],
  ['\n','守桥人说，*','守桥人说'],
  ['\n','据守桥人所言，*','据守桥人所言'],
  ['\n','“*”守桥人答道。','守桥人答道'],
  ['\n','守桥人又说：“路上有雾。\n*”','守桥人又说']
])test('a second voice cannot inherit the first signature '+JSON.stringify([gap,line]),t=>{
  const {db,open,outline,main}=fixture(t)
  const {quote}=world,at='c1p'+(1+Number(!!gap)+Number(line.includes('\n')))
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('船夫说：“不清楚。”'+gap+line.replace('*',quote))
  const attempt=(speaker,tag,speaker_at)=>open().run({
    patch:{text:speaker+'说，'+quote,evidence:[{at:speaker_at,quote:tag},{at,quote}]},
    world_scope:{voice:'人物说法',speaker,marker:speaker+'说',speaker_at,at,quote}
  })
  assert.equal(attempt('船夫','船夫说','c1p1'),'rejected')
  assert.equal(main().length,0)
  const row=attempt('守桥人',signature,gap?'c1p2':'c1p1')
  assert.deepEqual(outline.history('book',{id:row.id,module:row.module})[0].worldOrigin,
    {voice:'人物说法',speaker:1,claim:2})
})

test('a pronoun or a following introduction does not contradict a separate attribution',t=>{
  for(const body of ['船夫走来。\n他又说：“*”','船夫说：“听好了。”\n“*”守桥人答道：“我知道了。”',
    '船夫指着桥面。\n接着低声说：“*”','船夫走上前来。\n这时船夫老何说：“*”']){
    const {db,open}=fixture(t)
    const {quote}=world,at='c1p2'
    db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(body.replace('*',quote))
    const row=open().run({patch:{text:'船夫说，'+quote,evidence:[{at:'c1p1',quote:'船夫'},{at,quote}]},
      world_scope:{voice:'人物说法',speaker:'船夫',marker:'船夫说',at,quote,speaker_at:'c1p1'}})
    assert.equal(row.text,'船夫说，'+quote)
  }
})

test('repeated words by different speakers require an unambiguous quotation',t=>{
  const {db,open,main}=fixture(t)
  const {quote}=world,at='c1p1',text='船夫说，'+quote
  const first='船夫说：“'+quote+'”',other='守桥人说：“'+quote+'”'
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(first+other)
  const attempt=quotes=>open().run({patch:{text,evidence:quotes.map(quote=>({at,quote}))},
    world_scope:{voice:'人物说法',speaker:'船夫',marker:'船夫说',at,quote}})
  assert.equal(attempt(['船夫说',quote]),'rejected')
  assert.equal(main().length,0)
  assert.equal(attempt([first,other]).text,text)
})

test('short speech cues without a named subject do not supply a competing name',t=>{
  for(const cue of ['又继续说','随口答道','忽然压低声音说','犹豫片刻才说','指着桥头说','对众人说',
    '向守桥人解释道','想了想说','看了他一眼说','望着雾里的桥说','点头道','他低声说']){
    const {db,open}=fixture(t)
    const {quote}=world,at='c1p2'
    db.prepare('UPDATE document_versions SET content=? WHERE id=11').run('船夫走过来。\n'+cue+'：“'+quote+'”')
    const row=open().run({patch:{text:'船夫说，'+quote,evidence:[{at:'c1p1',quote:'船夫'},{at,quote}]},
      world_scope:{voice:'人物说法',speaker:'船夫',marker:'船夫说',at,quote,speaker_at:'c1p1'}})
    assert.equal(row.text,'船夫说，'+quote,cue)
  }
})

test('a shortened quote cannot change a failed or intended milestone into its completion',t=>{
  const action='关闭东城门'
  const attempt=(prefix,{focus='守卫'+action,stage='已发生',suffix='。',quote=action}={})=>{
    const {db,open,main}=fixture(t)
    const line='守卫'+prefix+action+suffix
    db.prepare('UPDATE document_versions SET content=? WHERE id=12').run(line)
    const at='c2p1'
    open({...plot,name:action,brief:'请登记第2章的情节《'+action+'》。'}).run({
      patch:{text:focus+'。',evidence:[{at,quote}]},plot_scope:{focus,stage,scope:'切题',at,quote}})
    return main().length
  }
  for(const prefix of ['未能','没能','没有','并未','还未','尚未','未曾','从未','不曾','拒绝','计划','准备',
    '打算','想要','试图','企图','决定','答应','声称要','差点','险些']){
    assert.equal(attempt(prefix),0,prefix)
    assert.equal(attempt(prefix,{quote:'守卫'+prefix+action+'。'}),0,prefix+' (full)')
  }
  for(const prefix of ['终于','成功','并非没有','并不是没有','不得不','未能阻止他','并未犹豫，立即','没有迟疑，立即','原计划换路，最终'])
    assert.equal(attempt(prefix),1,prefix)
  assert.equal(attempt('计划',{stage:'意图或指令'}),1)
  assert.equal(attempt('尚未',{stage:'尚无定论'}),1)
  assert.equal(attempt('拒绝',{focus:'守卫拒绝关闭东城门',quote:'拒绝关闭东城门'}),1)
  assert.equal(attempt('未能',{focus:'守卫未能关闭东城门',quote:'未能关闭东城门'}),1)
  assert.equal(attempt('决定',{focus:'守卫决定关闭东城门',quote:'决定关闭东城门'}),1)
  const suffix='。黄昏时终于关闭东城门。'
  assert.equal(attempt('未能',{suffix,quote:'守卫未能关闭东城门'+suffix}),1)
  assert.equal(attempt('未能',{suffix,quote:'终于关闭东城门'}),1)
  assert.equal(attempt('未能',{suffix,quote:'未能关闭东城门'}),0)
  assert.equal(attempt('未能',{suffix}),0)
  const other='，另一名士兵随后关闭东城门。'
  const both='守卫未能关闭东城门'+other
  assert.equal(attempt('未能',{suffix:other,quote:both}),0)
  assert.equal(attempt('未能',{focus:'另一名士兵关闭东城门',suffix:other,quote:both}),1)
  assert.equal(attempt('未能',{focus:'关闭东城门',suffix:other,quote:both}),1)
  assert.equal(attempt('未能',{focus:'另一名士兵关闭东城门',suffix:other,quote:'另一名士兵随后关闭东城门'}),1)
  for(const extra of ['。夜里仍未能关闭东城门。','，仍准备关闭东城门。'])
    assert.equal(attempt('未能',{suffix:extra,quote:'守卫未能关闭东城门'+extra}),0)
})

test('a limit inside an exact event or rule name is local to that directory item',t=>{
  for(const [base,name,quote,kind] of [
    [plot,'海边取消婚约','两家在海边取消婚约。','event'],
    [world,'仅限守卫过桥','这座桥仅限守卫过桥。','world_rule'],
    [world,'北港禁止点灯','北港禁止点灯。','world_rule']
  ]){
    const {open,records,main,db}=fixture(t)
    const {chapter}=base
    const at=chapter+10
    const target=base===plot?'情节':'环境设定'
    db.prepare('UPDATE document_versions SET content=? WHERE id=?').run(quote,at)
    const row={id:'source',title:name,type:kind,approval:'candidate',freshness:'current',related_changed:[],
      evidence:[{document_id:chapter,version_id:at}]}
    records.push(row)
    const order='请把截至第2章的'+name+'的'+target+'更新到档案。'
    const ask=(brief,term=name)=>open({...base,name:term,brief,quote})
    assert.equal(recordPermission(order),false)
    const first=ask(order)
    assert.equal(first.result.can_commit,true,order)
    assert.equal(first.source.summary_target.title,name)
    first.check()
    assert.equal(first.run({approval:'rejected'}),'rejected')
    assert.equal(main().length,0)
    assert.notEqual(ask(order,name.slice(-2)).result.can_commit,true)
    assert.throws(()=>ask('先不要'+order.slice(1)),/可读范围/)
    for(const brief of [order+'暂缓执行。',order+'等批准后才做。',
      order.replace('到档案','到人物档案'),order.replace('到档案',base===plot?'到环境档案':'到情节档案'),
      order.replace('。','吗？'),order.replace('。','，只做预览。')]){
      const item=ask(brief)
      assert.notEqual(item.result.can_commit,true,brief)
      if(item.source)assert.throws(()=>item.check(),brief)
    }
    records[0]={...row,type:base===plot?'plot_thread':'scene'}
    assert.notEqual(ask(order).result.can_commit,true)
    records[0]=row
    records.push({...row,id:'second'})
    assert.notEqual(ask(order).result.can_commit,true)
    records.pop()
    const changed=ask(order)
    records[0]={...row,title:name+'另案'}
    assert.throws(()=>changed.check())
    records[0]=row
    assert.equal(ask(order).run().text,quote)
    assert.equal(main().length,1)
  }
})

test('an exact label cannot hide a deferral, second subject or editing directive',t=>{
  for(const [base,names] of [[plot,['取消本次操作','取消更新申请','城里暂缓审批','暂缓修订人物档案','渡口取消婚约与誓言']],
    [world,['作者仅限修改正文','仅限本轮执行','仅限我批准后','系统只允许审核','仅限登记能力','仅限后续运行']]]){
    const {open,records}=fixture(t)
    for(const name of names){
      const isPlot=base===plot
      records[0]={id:'source',title:name,type:isPlot?'event':'world_rule',approval:'candidate',freshness:'current',
        related_changed:[],evidence:[{document_id:base.chapter,version_id:base.chapter+10}]}
      const brief='请把'+name+'的'+(isPlot?'情节':'环境设定')+'更新到档案。'
      if(name==='仅限我批准后')assert.throws(()=>open({...base,name,brief}),/可读范围/)
      else assert.notEqual(open({...base,name,brief}).result.can_commit,true,brief)
    }
  }
})

test('a prohibition in the name of one verified world rule is distinct from refusing a write',t=>{
  const {db,open,records,main}=fixture(t)
  const name='北港禁止点灯',quote='黎明时北港禁止点灯。'
  const first='请核实北港禁止点灯的环境，并更新到环境档案里。'
  const second='请把北港禁止点灯的规则登记到环境档案。'
  const row={id:'rule:light',title:name,type:'world_rule',approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:11}]}
  db.prepare('UPDATE document_versions SET content=? WHERE id=11').run(quote)
  records.push(row)
  const ask=(brief,term=name)=>open({...world,brief,name:term,quote})
  for(const brief of [first,second]){
    // This exception must not mint a general write permission.
    assert.equal(recordPermission(brief),false,brief)
    const item=ask(brief)
    assert.equal(item.result.can_commit,true,brief)
    assert.equal(item.source.summary_target.id,row.id)
    item.check()
    assert.equal(item.run({approval:'rejected'}),'rejected')
  }
  for(const brief of ['请核实北港禁止点灯的环境。','请核实北港禁止点灯的环境，禁止更新到环境档案里。',
    '请不要把北港禁止点灯的规则登记到环境档案。',first+'先别更新。',second+'等我确认。',
    '请把北港禁止点灯的规则登记到人物档案。','请把北港禁止点灯的规则登记到环境档案，其他先别动。',
    '请把北港禁止点灯的规则登记到环境档案吗？']){
    const response=ask(brief)
    assert.notEqual(response.result.can_commit,true,brief)
    if(response.source)assert.throws(()=>response.check(),/仅可梳理/)
  }
  assert.notEqual(ask(first,'北港').result.can_commit,true)
  for(const type of ['scene','entity']){
    records[0]={...row,type,payload:{name,entity_kind:'concept'}}
    assert.notEqual(ask(first).result.can_commit,true)
  }
  for(const title of ['作者禁止添加','本次不准操作','禁止提交更新','北港不得修改','北港不许撤回','我禁止执行']){
    records[0]={...row,title}
    const brief='请把'+title+'的规则登记到环境档案。'
    assert.notEqual(ask(brief,title).result.can_commit,true,brief)
  }
  for(const title of ['山神不许砍树','外人不得登岸','北港不准停船']){
    records[0]={...row,title}
    const brief='请把'+title+'的规则登记到环境档案。'
    assert.equal(ask(brief,title).result.can_commit,true,brief)
  }
  records[0]=row
  records.push({...row,id:'rule:other'})
  assert.equal(ask(first).source,undefined)
  records.pop()
  assert.equal(main().length,0)
  assert.equal(ask(first).run().text,quote)
  assert.equal(main().length,1)
})

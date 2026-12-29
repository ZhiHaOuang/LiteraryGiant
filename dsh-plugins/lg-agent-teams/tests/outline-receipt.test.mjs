import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {runOutlineCase} from './outline-host.mjs'
import {TeamStore} from '../src/store.js'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {bookInventory} from '../../lg-storydata/src/inventory.js'
import {matchesDelivery,registrationDelivery} from '../src/outline-receipt.js'

const brief='请帮我梳理林澈对父亲的认知变化，并把核实的变化更新到林澈的人物档案里。'
const lookup={name:'林澈',subject:'父亲'}
const source={brief,input:lookup,outline_target:{title:'林澈'},author_request:{message_id:'current',allowed:true}}
const old={target:'父亲',topic:'父亲是否健在',conclusion:'父亲已经离世',method:'转述',stance:'相信',evidence:[{chapter:1,paragraph:2}]}
const now={...old,key:'alive',conclusion:'父亲还活着',method:'亲见',evidence:[{chapter:2,paragraph:1}]}
const receipt={status:'written',commit_approved:true,revision:4,
  windows:[{status:'written',written:[{key:'alive',op:'update',previous:old,value:now,evidence:now.evidence}]}],
  coverage:{pending_count:0,checked:[1,2,5],missing_count:1,missing_text:[4],holder:'林澈',subject:'父亲'},current:[now]}
const deliver=(r=receipt,s=source)=>registrationDelivery(s,r,'call')

test('a single checked result becomes a short correction with exact historical and current citations',()=>{
  const {text}=deliver()
  assert.match(text,/相信「父亲已经离世」.*第1章第2段.*现为.*相信「父亲还活着」.*第2章第1段/)
  assert.match(text,/实际核对第 1、2、5 章/)
  assert.match(text,/缺正文的章位为 4/)
  assert.doesNotMatch(text,/alive|全部|已通读/)
  assert.match(deliver({...receipt,current:[{...now,topic:'![链接](file)'}]}).text,/\\!\\\[/)
})
test('an earlier lead qualifies only the latest approved report, never a different source or sibling',()=>{
  const report={...now,method:'转述',evidence:[{chapter:2,paragraph:5}]}
  const row={...receipt.windows[0].written[0],value:report,evidence:report.evidence}
  const lead={chapter:2,reported:5,key:'alive',reader:'review',earlier:2}
  const take=(flags,override={})=>deliver({...receipt,current:[report],windows:[
    {status:'written',written:[row],basis_leads:flags}
  ],...override}).text
  const shown=take([lead,{...lead,earlier:1},lead])
  assert.match(shown,/转述，第2章第5段.*第2章第1、2段另有较早线索待核，首次获知的时间和途径尚不确定/)
  assert.doesNotMatch(shown,/basis_leads|review|alive|先推断/)
  for(const patch of [{key:'other'},{reported:4},{chapter:1},{earlier:5},{earlier:-1}])
    assert.doesNotMatch(take([{...lead,...patch}]),/较早线索/)
  for(const patch of [{method:'亲见'},{topic:'另一判断'},{target:'父亲',stance:'不确定'},{evidence:now.evidence}])
    assert.doesNotMatch(take([lead],{current:[{...report,...patch}]}),/较早线索/)
  assert.doesNotMatch(take([],{windows:[{status:'written',written:[row],basis_leads:[lead]},
    {status:'written',written:[row]}]}),/较早线索/)
})

test('a read, gap, another task or absence of changed conclusions stays with Main',()=>{
  for(const r of [{status:'partial'},{commit_approved:false},{windows:[]},{current:[]},
    {coverage:{...receipt.coverage,pending_count:2}}])assert.equal(deliver({...receipt,...r}),undefined)
  assert.ok(deliver(receipt,{...source,brief:'截至第5章，'+brief}))
  for(const more of ['再试写一段。','顺便对比两个人物。','请给我原文。','用表格。',
    '核对父亲的档案。','梳理父亲的资料。','核对林澈父亲的档案。'])
    assert.equal(deliver(receipt,{...source,brief:brief+more}),undefined)
  for(const prefix of ['继续','接着'])
    assert.equal(deliver(receipt,{...source,brief:brief.replace('梳理',prefix+'梳理')}),undefined)
})
test('no-change history requires a real completed check at the unchanged revision',()=>{
  const empty={status:'no_change',written:[]}
  const done={...receipt,status:'no_change',count:0,initial_revision:4,windows:[empty],previous:[{...old,key:'alive'}]}
  assert.match(deliver(done).text,/本次没有新增或改写/)
  for(const override of [{initial_revision:3},{count:1},{windows:[]},{windows:[{status:'no_change'}]},
    {windows:[{...empty,gaps:1}]},{windows:receipt.windows},{previous:[{...old,key:'alive',evidence:[{chapter:3,paragraph:1}]}]}])
    assert.equal(deliver({...done,...override}),undefined)
})
test('repeat checks collapse adjacent method repairs without erasing repeated changes of stance',()=>{
  const point=(revision,method,stance='相信')=>({...now,revision,method,stance,evidence:[{chapter:1,paragraph:revision}]})
  const repeat=(...previous)=>deliver({...receipt,status:'no_change',count:0,initial_revision:4,
    windows:[{status:'no_change',written:[]}],previous})
  const early=point(1,'推断'),later=point(2,'转述')
  assert.equal(repeat(early,later),undefined)
  const correction=repeat({...early,conclusion:old.conclusion},later,point(3,'推断')).text
  assert.match(correction,/父亲已经离世.*现为.*父亲还活着/)
  assert.doesNotMatch(correction,/第1章第[23]段/)
  const repeated=repeat(point(1,'推断','否认'),later,point(3,'转述','否认')).text
  assert.deepEqual(repeated.match(/(?:相信|否认)(?=「父亲还活着」)/gu),['否认','相信','否认','相信'])
})
test('a single serial registration may close with or without a board read or plain progress report',()=>{
  const read=['lg_chat_read',{}],report=['lg_chat_progress',{summary:'核对人物认知'}]
  const find=['lg_team_outline_find',lookup],sync=['lg_team_outline_sync',{source_id:'source',commit_approved:true}]
  function closes(prefix,modify=()=>{}){
    const user={role:'user',id:'current',source:{kind:'user'}},messages=[user]
    const events=[{type:'turn/start'},{type:'user/message',data:user}]
    const calls=[...prefix,find,sync]
    calls.forEach(([name,args],i)=>{
      const id=i===calls.length-1?'call':'tool-'+i,raw=JSON.stringify(args)
      const tool={role:'tool',toolCallId:id,isError:false}
      messages.push({role:'assistant',content:[{type:'tool-call',id,name,arguments:raw}]},tool)
      events.push({type:'tool/call',data:{step:i+1,callId:id,name,arguments:raw}},
        {type:'tool/result',data:{message:{...tool}}})
    })
    modify(messages,events)
    return matchesDelivery(deliver(),messages,events)
  }
  for(const prefix of [[],[read],[report],[read,report]])assert.ok(closes(prefix))
  assert.ok(closes([],m=>m.push({role:'user',source:{kind:'runtime-context'}})))
  for(const extra of [{role:'tool',toolCallId:'call',isError:true},{role:'user'},{role:'tool',toolCallId:'later'},{role:'assistant'}])
    assert.equal(closes([],m=>m.push(extra)),false)
  for(const extra of [{type:'turn/end'},{type:'user/message',data:{id:'next',source:{kind:'user'}}},
    {type:'tool/call',data:{name:'other',callId:'new',step:2}}])
    assert.equal(closes([],(m,e)=>e.push(extra)),false)
  assert.equal(closes([['lg_team_outline_find',{name:lookup.subject,subject:lookup.name}]]),false)
  for(const entry of [['lg_chat_update',{}],['lg_team_cancel',{}],sync,find,
    ['lg_chat_read',{other:true}],...['delivery','steps','titles','contract','completedTitle']
      .map(k=>['lg_chat_progress',{summary:'另有流程',[k]:'other'}])])
    assert.equal(closes([read,entry]),false,entry[0])
  const replaceArgs=(i,args)=>(m,e)=>{
    m[2*i+1].content[0].arguments=e[2*i+2].data.arguments=JSON.stringify(args)
  }
  for(const alter of [
    replaceArgs(0,{name:lookup.subject,subject:lookup.name}),
    (m,e)=>{e[3].data.message.isError=m[2].isError=true},
    m=>{m[3].content.push({type:'tool-call',id:'extra',name:'lg_chat_update'})}
  ])assert.equal(closes([],alter),false)
  for(const alter of [
    replaceArgs(1,{name:lookup.subject,subject:lookup.name}),
    replaceArgs(2,{source_id:'source',commit_approved:false}),
    (m,e)=>{m[1].content[0].id=m[2].toolCallId=e[2].data.callId=e[3].data.message.toolCallId='tool-1'},
    (m,e)=>{e[3].data.message.isError=true},
    m=>{m[2].isError=true},
    m=>{m[1].content.push({type:'tool-call',id:'extra',name:'lg_chat_update'})},
    (m,e)=>{e[4].data.step=1},
    (m,e)=>{e.splice(3,1)},
    (m,e)=>{e.push({type:'turn/end'})},
    (m,e)=>{e[2].data.arguments='malformed'},
    (m,e)=>{e[2].data.arguments='{"summary":"别的输入","delivery":"continue"}'},
    (m,e)=>{e.push({type:'user/message',data:{id:'other',source:{kind:'user'}}})}
  ])assert.equal(closes([report],alter),false)
})

test('the series and its author reply identify a single unconfirmed earlier mention without making it Main',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-receipt-'))),path=join(root,'book')
  createStoryFixture(path)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  db.prepare('UPDATE document_versions SET content=? WHERE id=3').run(
    '林澈心中笃定父亲还活着。\n\n船主对林澈说：“你父亲还活着。”')
  db.close()
  const run=await runOutlineCase({path,brief,state:join(root,'session'),lookup,sync(step,data){
    const changed=data.current.length
    if(step==='lg-team-belief-propose')return {changes:{f1:changed?{op:'update',prior:'p1',stance:'相信'}:
      {op:'create',topic:now.topic,stance:'相信'}}}
    if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'本次判断有依据'}},
      coverage:{f1:{match:'r1',reason:'本人对同一问题的判断'}}}
    if(!changed)return {previous:[],premise:{claim:old.conclusion,method:'推断',cite:'c1p2'}}
    return {previous:[{ref:'p1',action:'change',reason:'此时已相信父亲健在'}],
      statement:{claim:now.conclusion,method:'转述',stance:'相信',cite:'c2p2',
        ...step.endsWith('-review')&&{earlier:'c2p1'}}}
  }})
  const [r]=run.receipts
  assert.equal(r.status,'written')
  assert.equal(r.current_count,1)
  assert.equal(r.count,2)
  assert.deepEqual(r.current[0].evidence,[{chapter:2,paragraph:2}])
  assert.deepEqual(r.windows.flatMap(w=>w.basis_leads??[]),
    [{key:r.current[0].key,reader:'review',chapter:2,earlier:1,reported:2}])
  assert.match(r.notice,/勿断言首次知情/)
  assert.match(run.reply,/档案回执/)
  assert.match(run.reply,/转述，第2章第2段.*第2章第1段另有较早线索待核/)
  assert.doesNotMatch(JSON.stringify([r,run.reply,run.main]),/心中笃定/)
  assert.doesNotMatch(JSON.stringify(run.main),/basisHistory|basis_leads/)
  const {id}=run.main.items.find(m=>m.module==='core@2.state'),key=r.current[0].key
  const books={readState:(p,fn)=>accessState(p,false,fn)}
  const store=new TeamStore(join(root,'session'))
  try{
    const calls=[]
    const lookup=scope=>{
      const result=store.beliefReview(scope)
      if(scope.earlierBasis)calls.push({scope,result})
      return result
    }
    const read=(sourceDetails=true,fn=lookup)=>createOutline(books,undefined,fn)
      .registeredCharacter(path,{id,sourceDetails}).items.find(m=>m.module==='core@2.state').entryProof[key]
    const current=()=>bookInventory(books,path,{section:'people',facet:'knowledge',pageOnly:true,sourceDetails:true},lookup).items[0].beliefProof
    const expected={earlier:[{chapter:2,paragraph:1}],reported:{chapter:2,paragraph:2}}
    assert.equal(read(false).basisLead,undefined)
    assert.equal(calls.length,0)
    assert.deepEqual(read().basisLead,expected)
    assert.deepEqual(current().basisLead,expected)
    assert.deepEqual(read().sourcePositions,[expected.reported])
    const [{scope,result}]=calls
    assert.doesNotMatch(JSON.stringify(result),/心中笃定|父亲|独审|token|source_id|reviewer|document_id/)
    for(const patch of [{path:path+'2'},{book_id:'unknown'},{id:'other'},{subject:'别人'},
      {revision:scope.revision+1},...['key','ref','token','reviewer'].map(k=>({earlierBasis:{...scope.earlierBasis,[k]:'other'}}))])
      assert.equal(store.beliefReview({...scope,...patch}).leads?.length??0,0)
    const empty=()=>({keys:[]})
    assert.equal(read(true,empty).basisLead,undefined)
    assert.equal(read(true,s=>s.earlierBasis?result:{keys:[key]}).basisLead,undefined)
    const altered=structuredClone(result)
    altered.leads[0].stamp='a'.repeat(64)
    assert.equal(read(true,s=>s.earlierBasis?altered:empty()).basisLead,undefined)
    const original=store.taskForChild(scope.earlierBasis.reviewer)
    const scan=structuredClone(original.audit_scan)
    scan.basis_history[0].earlier.quote='没有这一句'
    store.update(original.id,{audit_scan:scan})
    assert.equal(read().basisLead,undefined)
    store.update(original.id,{audit_scan:original.audit_scan})
    assert.deepEqual(current().basisLead,expected)
    const changed=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
    changed.prepare("UPDATE document_versions SET content=replace(content,'心中笃定','怀疑') WHERE id=3").run()
    changed.close()
    assert.equal(read().basisLead,undefined)
  }finally{store.close()}
})

test('native agent loop returns the approved correction once without an unverified recap',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-receipt-'))),path=join(root,'book')
  createStoryFixture(path)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  db.prepare('UPDATE document_versions SET content=? WHERE id=3').run('林澈在船上亲眼看见了父亲。')
  db.close()
  const run=await runOutlineCase({path,brief,state:join(root,'session'),lookup,sync(step,data){
    const changed=data.current.length
    if(step==='lg-team-belief-propose')return {changes:{f1:changed?{op:'update',prior:'p1',stance:'相信'}:
      {op:'create',topic:'父亲是否健在',stance:'相信'}}}
    if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'本次判断有依据'}},
      coverage:{f1:{match:'r1',reason:'完整承接同一问题'}}}
    return {previous:changed?[{ref:'p1',action:'change',reason:'见到父亲'}]:[],
      premise:changed?{claim:now.conclusion,method:'亲见',cite:'c2p1'}:{claim:old.conclusion,method:'推断',cite:'c1p2'}}
  }})
  assert.equal(run.receipts[0]?.status,'written',JSON.stringify(run.errors))
  assert.equal(run.receipts[0].revision,2)
  assert.equal(run.receipts[0].count,2)
  assert.deepEqual(run.receipts[0].operation_counts,{create:1,update:1})
  assert.equal(run.receipts[0].current_count,1)
  assert.match(run.reply,/档案回执/)
  assert.match(run.reply,/父亲已经离世.*第1章第2段.*现为.*父亲还活着.*第2章第1段/)
  assert.equal(run.requests.filter(r=>r.session==='outline-test-main').length,2)
  const repeat=await runOutlineCase({path,brief,state:join(root,'repeat'),lookup,sync(){
    return {previous:[{ref:'p1',action:'keep',reason:'同一版本，没有新判断'}]}
  }})
  const response=repeat.receipts[0]
  assert.equal(response.status,'no_change')
  assert.equal(response.revision,2)
  assert.equal(response.count,0)
  assert.deepEqual(response.previous,[{
    key:response.current[0].key,revision:1,conclusion:old.conclusion,stance:'相信',method:'推断',evidence:old.evidence
  }])
  assert.match(repeat.reply,/本次没有新增或改写/)
  assert.match(repeat.reply,/父亲已经离世.*第1章第2段.*现为.*父亲还活着.*第2章第1段/)
  assert.equal(repeat.requests.filter(r=>r.session==='outline-test-main').length,2)
  const changed=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  changed.prepare('UPDATE document_versions SET content=? WHERE id=1').run('林澈再去码头。')
  changed.close()
  const stale=await runOutlineCase({path,brief,state:join(root,'stale'),lookup,sync(){
    return {previous:[{ref:'p1',action:'keep',reason:'当前值仍有明确来源'}]}
  }})
  assert.equal(stale.lookup.status,'unmatched')
  assert.deepEqual(stale.lookup.matches,[])
  assert.equal(stale.lookup.can_commit,false)
  assert.equal(stale.receipts.length,0)
  assert.equal(stale.tasks.length,0)
  assert.equal(stale.errors.length,1)
  assert.match(stale.errors[0].content[0].text,/先定位/)
  assert.doesNotMatch(JSON.stringify(stale.lookup),/父亲已经离世/)
})

test('a complete change receipt preserves an ambiguous subject as a name, not a resolved identity',()=>{
  const resolved=deliver()
  assert.doesNotMatch(resolved.text,/同名待辨/)
  const named=deliver({...receipt,coverage:{...receipt.coverage,subject_ambiguous:true}})
  assert.match(named.text,/同名待辨.*未绑定/)
  const qualified=deliver({...receipt,coverage:{...receipt.coverage,holder_qualified:true}})
  assert.match(qualified.text,/同名.*别称/)
  assert.doesNotMatch(qualified.text,/对象同名待辨/)
})

test('a named judgment receipt cannot imply that every other belief was checked or gone',()=>{
  const item={key:now.key,topic:now.topic}
  const request={...source,brief:'请只更新林澈对父亲的认知「父亲是否健在」。',
    author_request:{...source.author_request,belief_item:item}}
  const one={...receipt,coverage:{...receipt.coverage,belief_topic:item.topic}}
  const text=deliver(one,request).text
  assert.match(text,/本次只更新指定判断，其他事项未复核/)
  assert.doesNotMatch(text,/当前保留 1 项/)
  assert.equal(deliver(one),undefined)
  assert.equal(deliver(receipt,request),undefined)
  assert.equal(deliver({...one,current:[now,now]},request),undefined)
  assert.equal(deliver({...one,current:[{...now,key:'other'}]},request),undefined)
  const cross={...one.windows[0].written[0],key:'sibling'}
  assert.equal(deliver({...one,windows:[{status:'written',written:[cross]}]},request),undefined)
})

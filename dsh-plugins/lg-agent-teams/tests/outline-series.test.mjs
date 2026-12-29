import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runOutlineCase} from './outline-host.mjs'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {locateBelief,previousJudgments} from '../src/outline-lookup.js'
import {syncSelection} from '../src/outline-series.js'
import {memberStep,passages,proof} from '../src/outline-passages.js'
import {recoveryChecks,repeatsCurrent,verifyWrite} from '../src/outline-sync.js'

const claim={target:'林澈',conclusion:'林澈留在渡口',method:'亲见'}
const citation={document_id:1,version_id:101,paragraph:1,quote:'林澈'}
const answer={entries:[{key:'pier',structured:claim,sources:[1]}],evidence:[citation]}
const args={source_id:'selected',commit_approved:false}

for(const failure of ['max-tokens','malformed-response'])test('only the failed reviewer gets one fresh attempt with the same proposal after '+failure,async()=>{
  for(const repeated of [false,true]){
    const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-recovery-'))),path=join(root,'book')
    createStoryFixture(path)
    const run=await runOutlineCase({path,state:join(root,'session'),lookup:{name:'林澈',subject:'父亲'},
      brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',replay:true,sync(step,data,task){
        if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
        const failStep=failure==='malformed-response'?'lg-team-belief-review':'lg-team-belief-verdict'
        if(step===failStep&&(repeated||!task.token_recovery))return failure
        if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'有依据'}},coverage:{f1:{match:'r1',reason:'相同命题'}}}
        return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
      }})
    assert.equal(run.lookup?.can_commit,true)
    assert.equal(run.lookup.intent,'reviewed_update')
    assert.match(run.lookup.notice,/commit_approved=true/)
    assert.equal(run.receipts[0].update_pending,undefined)
    assert.equal(run.tasks.filter(t=>t.outline_action==='propose').length,1)
    const reviews=run.tasks.filter(t=>t.outline_action==='review')
    assert.equal(reviews.length,2)
    assert.equal(reviews[0].source_id,reviews[1].source_id)
    assert.notEqual(reviews[0].child,reviews[1].child)
    assert.equal(reviews[0].stop_reason,failure==='max-tokens'?failure:'error')
    if(failure==='malformed-response')assert.equal(reviews[0].malformed_response,true)
    assert.deepEqual(reviews[1].inputs,reviews[0].inputs)
    assert.equal(reviews[1].token_recovery,true)
    assert.equal(run.main.total,repeated?0:1)
    assert.equal(run.receipts[0].status,repeated?'partial':'written')
    assert.deepEqual(run.receipts[0],run.receipts[1])
  }
})

test('a malformed verdict reuses only the sealed independent reading and never stacks a replacement reviewer',async()=>{
  for(const retry of ['ok','malformed-response','max-tokens','invalid',null]){
    const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-verdict-'))),path=join(root,'book')
    createStoryFixture(path)
    const verdicts=[]
    const run=await runOutlineCase({path,state:join(root,'session'),lookup:{name:'林澈',subject:'父亲'},
      brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',replay:true,sync(step,data,task){
        if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
        if(step==='lg-team-belief-verdict'){
          verdicts.push({id:task.id,candidates:data.candidates,findings:data.findings})
          if(!task.verdict_retry)return 'malformed-block'
          assert.match(data.correction,/完整表单/)
          if(retry==='invalid')return {items:{}}
          return retry==='ok'?{items:{r1:{decision:'approved',reason:'有依据'}},coverage:{f1:{match:'r1',reason:'相同命题'}}}:retry
        }
        return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
      }})
    const reviews=run.tasks.filter(t=>t.outline_action==='review')
    assert.equal(reviews.length,1,String(retry))
    assert.equal(verdicts.length,2,String(retry))
    assert.deepEqual(verdicts[0],verdicts[1])
    assert.equal(reviews[0].sync_requests,3)
    assert.equal(run.requests.filter(r=>r.session===reviews[0].child).length,3)
    const db=new DatabaseSync(join(root,'session','teams.sqlite3'),{readOnly:true})
    try{
      const records=db.prepare('SELECT json FROM requests WHERE session=?').all(reviews[0].child).map(r=>JSON.parse(r.json))
      assert.equal(records.length,3)
      const failed=records.find(r=>r.status==='failed'&&r.usage?.totalTokens===29)
      assert.equal(failed?.failure,'MALFORMED_RESPONSE')
      assert.equal(records.filter(r=>r.status==='pending').length,0)
    }finally{db.close()}
    assert.equal(run.main.total,retry==='ok'?1:0)
    assert.equal(run.receipts[0].status,retry==='ok'?'written':'partial')
    assert.deepEqual(run.receipts[0],run.receipts[1])
  }
})


test('no verdict recovery call after the last metered request',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-review-limit-'))),path=join(root,'book')
  createStoryFixture(path)
  const run=await runOutlineCase({path,state:join(root,'session'),requestLimit:6,lookup:{name:'林澈',subject:'父亲'},
    brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',sync(step){
      if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
      if(step==='lg-team-belief-verdict')return 'malformed-block'
      return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
    }})
  const reviews=run.tasks.filter(t=>t.outline_action==='review')
  assert.equal(run.requests.length,6)
  assert.equal(reviews.length,1)
  assert.equal(reviews[0].sync_requests,2)
  assert.equal(reviews[0].verdict_retry,undefined)
  assert.equal(run.main.total,0)
  assert.equal(run.receipts[0].status,'partial')
})

test('a completed broken Messages block is not a vote, only the new single-level verdict counts',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-single-'))),path=join(root,'book')
  createStoryFixture(path)
  let verdicts=0
  const run=await runOutlineCase({path,state:join(root,'session'),accountFixture:true,lookup:{name:'林澈',subject:'父亲'},
    brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',sync(step,data,task,number,form){
      if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
      if(step==='lg-team-belief-verdict'){
        assert.deepEqual(form.required,['r1_decision','r1_reason','f1_match','f1_reason'])
        assert.equal(form.additionalProperties,false)
        assert.deepEqual(task.verdict_fields.f1_match,['missing','unsupported','r1'])
        assert.ok(!task.verdict_fields.items)
        if(!verdicts++)return 'malformed-block'
        return {r1_decision:'approved',r1_reason:'有依据',f1_match:'r1',f1_reason:'同一判断'}
      }
      assert.equal(task.verdict_fields,undefined)
      return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
    }})
  assert.equal(verdicts,2)
  assert.equal(run.tasks.filter(t=>t.outline_action==='review').length,1)
  assert.equal(run.errors.length,0)
  assert.equal(run.main.total,1)
  assert.equal(run.receipts[0].status,'written')
})

test('repeated invalid references stop without exposing a failed tool payload in the task error',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-repeat-'))),path=join(root,'book')
  createStoryFixture(path)
  let attempts=0
  const run=await runOutlineCase({path,state:join(root,'session'),accountFixture:true,lookup:{name:'林澈',subject:'父亲'},
    brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',sync(step,data){
      if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
      if(step==='lg-team-belief-verdict'){
        if(attempts++)assert.match(data.correction,/仅供重交核对/)
        return {r1_decision:'approved',r1_reason:'有依据',f1_match:'p99',f1_reason:'仅供重交核对'+attempts}
      }
      return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
    }})
  assert.equal(attempts,2)
  const review=run.tasks.find(t=>t.outline_action==='review')
  assert.equal(review.status,'failed')
  assert.match(review.error,/校验/)
  assert.doesNotMatch(review.error,/仅供重交核对|r1_decision|上次未通过的数据/)
  assert.equal(run.receipts[0].status,'partial')
  assert.equal(run.main.total,0)
})
test('an altered value, locator or field proof cannot qualify as an identical reading',()=>{
  const outline_target={subject:claim.target}
  const chapter={number:5,document_id:1,version_id:101,paragraphs:['林澈在渡口。','林澈在渡口。']}
  const source={chapters:[chapter],outline_target}
  const entry={...answer.entries[0],facet:'knowledge',structured:{...claim,stance:'相信'}}
  const item={...answer,entries:[entry]}
  const found={claim:claim.conclusion,method:claim.method,stance:'相信',evidence:{chapter:5,paragraph:1,quote:'林澈'}}
  const match=(items,overrides={})=>repeatsCurrent(source,{item:{...item,...overrides}},items)
  assert.ok(match([found]))
  assert.ok(match([{...found,claim:found.claim+'。'}]))
  assert.ok(!match([{...found,claim:found.claim+'？'}]))
  for(const delta of [{method:'推断'},{claim:'林澈已离开渡口'},{stance:'怀疑'},{stance:undefined},
    {evidence:{...found.evidence,paragraph:2}},{evidence:{...found.evidence,chapter:6}},
    {evidence:{...found.evidence,quote:'林澈在渡口'}}])assert.equal(match([found,{...found,...delta}]),false)
  for(const delta of [{evidence:[{...citation,version_id:100}]},{entries:[{...entry,suspended:'存疑'}]},
    {entries:[entry,{...entry,key:'other'}]},{entries:[{...entry,structured:{...entry.structured,target:'他人'}}]},
    {evidence:[citation,{...citation,paragraph:2}],entryMeta:[{key:'pier',fields:{method:[2]}}]}])
    assert.equal(match([found],delta),false)
})

test('a literal re-reading keeps both independent checks but needs no proposal or extra review',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-identical-'))),path=join(root,'book')
  createStoryFixture(path)
  const scope={path,lookup:{name:'林澈',subject:'父亲'},brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。'}
  const premise={claim:'父亲已经离世',stance:'相信',method:'推断',cite:'c1p2'}
  const keep={ref:'p1',action:'keep',reason:'旧判断与依据仍一致'}
  const seed=await runOutlineCase({...scope,state:join(root,'first'),sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:premise.stance}}}
    if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'依据充分'}},coverage:{f1:{match:'r1',reason:'同一判断'}}}
    return {previous:[],premise}
  }})
  assert.equal(seed.receipts[0].status,'written')
  const replay=await runOutlineCase({...scope,state:join(root,'second'),sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'covered',by:'p1'}}}
    if(step==='lg-team-belief-verdict')return {coverage:{f1:{match:'p1',reason:'一句相同的判断'}}}
    return {previous:[keep],premise}
  }})
  assert.equal(replay.receipts[0].status,'no_change')
  assert.equal(replay.receipts[0].revision,seed.receipts[0].revision)
  assert.deepEqual(replay.tasks.map(t=>t.outline_action),['discover','discover'])
  assert.equal(new Set(replay.tasks.map(t=>t.child)).size,2)
  assert.equal(replay.receipts[0].windows[0].double_checked,true)
  assert.ok(replay.tasks.every(t=>t.audit_scan.findings[0].claim===premise.claim))

  let readings=0
  const changed=await runOutlineCase({...scope,state:join(root,'third'),sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'update',prior:'p1',stance:premise.stance}}}
    if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',correction:'途径误判',reason:'原文没有推断过程，修正获知方式'}},coverage:{f1:{match:'r1',reason:'已修正'}}}
    if(step==='lg-team-belief-discover'&&++readings===1)return {previous:[keep],premise}
    return {previous:[{...keep,action:'change',reason:'未见推断过程'}],premise:{...premise,method:'未知'}}
  }})
  assert.equal(readings,2)
  const receipt=changed.receipts[0]
  assert.equal(receipt.status,'written')
  assert.equal(receipt.revision,seed.receipts[0].revision+1)
  assert.equal(receipt.current[0].method,'未知')
  assert.equal(receipt.current[0].key,seed.receipts[0].current[0].key)
  assert.equal(new Set(changed.tasks.map(t=>t.child)).size,4)

  const read=await runOutlineCase({...scope,state:join(root,'past'),commit:false,
    brief:'请梳理截至第1章林澈对父亲的认知。',sync(step,data){
      assert.doesNotMatch(JSON.stringify(data),/父亲是否健在/)
      if(step==='lg-team-belief-discover')return {previous:[],premise}
      assert.equal(step,'lg-team-belief-reading-check')
      return {checks:{f1:{op:'correct',reason:'没有交代途径',replacement:{...premise,method:'未知'}}}}
    }})
  assert.deepEqual(read.errors,[])
  assert.equal(read.lookup.reading_basis,'chapter_text')
  assert.equal(read.receipts[0].status,'read_only')
  assert.equal(read.receipts[0].current,undefined)
  assert.deepEqual(read.tasks.map(t=>t.outline_action),['discover','discover'])
  assert.equal(read.receipts[0].windows[0].findings[0].method,'未知')
  assert.deepEqual(read.main,changed.main)
})

test('an independent read check can correct certainty and discard a distraction without proposing anything',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-read-only-'))),path=join(root,'book')
  createStoryFixture(path)
  const run=await runOutlineCase({path,state:join(root,'session'),lookup:{name:'林澈',subject:'父亲'},
    brief:'截至第1章，梳理林澈对父亲的认知。',commit:false,replay:true,sync(step,data){
      if(step==='lg-team-belief-discover')return {previous:[],
        premise:{claim:'父亲已死',method:'亲见',cite:'c1p2'},
        secondary:{claim:'父亲寄了信',method:'听闻',cite:'c1p1'}}
      assert.equal(step,'lg-team-belief-reading-check')
      assert.deepEqual(data.reading.map(f=>f.ref),['f1','f2'])
      assert.equal(data.candidates,undefined)
      return {checks:{
        f1:{op:'correct',reason:'原文仅说明她相信，没交代亲见。',replacement:{claim:'父亲已死',stance:'相信',method:'未知',cite:'c1p2'}},
        f2:{op:'exclude',reason:'背景资料。'}
      }}
    }})
  assert.equal(run.tasks.length,2)
  assert.ok(run.tasks.every(t=>t.outline_action==='discover'&&t.status==='completed'))
  assert.notEqual(run.tasks[0].child,run.tasks[1].child)
  assert.equal(run.tasks[1].reading_check,run.tasks[0].id)
  assert.equal(run.receipts[0].status,'read_only')
  assert.deepEqual(run.receipts[0].windows[0].findings,[{claim:'父亲已死',stance:'相信',method:'未知',chapter:1,paragraph:2}])
  assert.deepEqual(run.receipts[1],run.receipts[0])
  assert.equal(run.main.total,0)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'),{readOnly:true})
  try{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_outline_changes'").get())
      assert.equal(db.prepare('SELECT count(*) n FROM lg_outline_changes').get().n,0)
  }finally{db.close()}
})

function reading(t,{size=12,limit,head}={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id,title);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);
    CREATE TABLE project_meta(key,value);
    INSERT INTO project_meta VALUES ('project_id','harbor');`)
  for(let n=1;n<=size;n++){
    db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)').run(n,'chapter','accepted',n,n+100,'渡口')
    db.prepare('INSERT INTO document_versions VALUES (?,?,?,?)').run(n+100,n,'accepted',
      n===3?'':n===1?'沈枝看见林澈留在渡口。':'沈枝起身。')
  }
  const books={readState:(_,read)=>read(db),narrativeRecordsAt:()=>[{
    id:'shen',type:'entity',payload:{entity_kind:'character',name:'沈枝',aliases:['阿枝']},
    approval:'candidate',freshness:'current',related_changed:[],evidence:[citation]
  }]}
  const msg={id:'latest',source:{kind:'user'},content:[{type:'text',text:
    '梳理沈枝对林澈的认知（阿枝对林澈的看法）'+(limit?'，截至第'+limit+'章':'')}]}
  const agent={id:'book',session:{snapshotEvents:()=>[{type:'user/message',data:msg}]}}
  const lookup=name=>locateBelief(books,'book',agent,{name,subject:'林澈'}).selection
  const tasks=new Map(),sources=[],input=[]
  const store={
    source(_,s){sources.push(s);return 's'+sources.length},task:id=>tasks.get(id),
    tasks:()=>[...tasks.values()],update(id,patch){Object.assign(tasks.get(id),patch)}
  }
  const ctx={tools:{async execute({calls:[call]}){
    const data=JSON.parse(call.arguments)
    let task
    if(call.name==='lg_team_delegate'){
      input.push(data.outline_action)
      assert.equal(data.outline_action,'discover')
      task={id:'m'+(tasks.size+1),child:'reader-'+tasks.size,source_id:data.source_id,
        status:'completed',artifact:{},audit_scan:{findings:[]}}
      tasks.set(task.id,task)
    }else{
      assert.equal(call.name,'lg_team_result')
      task=tasks.get(data.task_id)
      runtime.afterRead?.()
    }
    return {results:[{result:{value:task}}]}
  }}}
  const runtime={source:lookup('沈枝'),books,agent,store,ctx,route:{kind:'belief'},active:new Map(),
    signal:new AbortController().signal,outline:{headRevision:()=>runtime.head?.revision??0,history:()=>runtime.head?[runtime.head]:[]},head}
  return {runtime,input,sources,lookup,msg,db}
}

test('only in-scope previous judgments with active citations may enter a repeat response',t=>{
  const {runtime:{source,books}}=reading(t)
  const {id,module,subject}=source.outline_target,key='pier',topic='是否在码头'
  const point={revision:2,method:'推断',stance:'相信',conclusion:'林澈不在码头',chapters:[1]}
  const registered={book_id:source.book_id,id,items:[{id,module,section:'people',revision:3,
    entries:[{key,facet:'knowledge',structured:{target:subject,topic}}],
    entryProof:{pier:{freshness:'current',previousBelief:point}}}]}
  const ref={current:true,version_id:101,paragraph:1,quote:'正文不可外传',title:'私人标题'}
  const api={registeredCharacter:()=>registered,entrySources:()=>({items:[ref],total:1})}
  const run=(checked,who=subject)=>previousJudgments(books,api,source,3,[{key,target:who,topic}],checked)
  const found=run([1,2])
  assert.equal(found.length,1)
  assert.deepEqual(found[0].evidence,[{chapter:1,paragraph:1}])
  assert.doesNotMatch(JSON.stringify(found),/不可外传|私人标题/)
  assert.deepEqual(run([2]),[])
  assert.deepEqual(run([1,2],'旁人'),[])
  ref.current=false
  assert.deepEqual(run([1,2]),[])
  ref.current=true
  ref.version_id=103
  assert.deepEqual(run([1,2]),[])
  registered.items[0].revision++
  assert.throws(()=>run([1,2]),/已变化/)
})

test('a subsequent request to register does its own proposal and independent review after a preview',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-preview-'))),path=join(root,'book')
  createStoryFixture(path)
  const run=await runOutlineCase({path,state:join(root,'session'),lookup:{name:'林澈',subject:'父亲'},previewFirst:true,
    brief:'请梳理截至第1章林澈对父亲的认知变化，并把核实的变化更新到林澈的人物档案里。',sync(step){
      if(step==='lg-team-belief-reading-check')return {checks:{f1:{op:'exclude',reason:'只记后续确认的判断。'}}}
      if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
      if(step==='lg-team-belief-verdict')return {items:{r1:{decision:'approved',reason:'有依据'}},coverage:{f1:{match:'r1',reason:'相同命题'}}}
      return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'}}
    }})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(run.receipts.map(r=>[r.status,r.revision,r.update_pending]),[['read_only',0,true],['written',1,undefined]])
  assert.deepEqual(run.tasks.map(t=>t.outline_action),['discover','discover','discover','propose','review'])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,run.tasks.length)
})

test('previewing an explicit update leaves registration outstanding without writing',async t=>{
  const {runtime,input,lookup,msg}=reading(t,{size:1})
  msg.content[0].text='梳理截至第1章沈枝对林澈的认知变化，并把核实的变化更新到沈枝的人物档案里。'
  runtime.source=lookup('沈枝')
  const receipt=await syncSelection(runtime,args)
  assert.equal(receipt.status,'read_only')
  assert.equal(receipt.update_pending,true)
  assert.match(receipt.notice,/仅核对.*尚未登记/)
  assert.equal(receipt.count,0)
  assert.equal(receipt.revision,0)
  assert.deepEqual(input,['discover'])
})

test('a namesake lookup carries the author qualifier into each reader and keeps the search separate from identity',async t=>{
  const {runtime,lookup,msg,sources}=reading(t,{size:5})
  let other='namesake'
  runtime.books.characterIndexAt=()=>[...runtime.books.narrativeRecordsAt(),{
    id:other,type:'entity',payload:{entity_kind:'character',name:'沈枝',aliases:['木匠']},
    approval:'candidate',freshness:'current',related_changed:[],evidence:[{...citation,version_id:102,document_id:2}]
  }]
  msg.content[0].text='请梳理阿枝对林澈的认知。'
  runtime.source=lookup('阿枝')
  const receipt=await syncSelection(runtime,args)
  assert.equal(receipt.status,'read_only')
  assert.deepEqual(receipt.coverage.checked,[1,2,4,5])
  assert.equal(receipt.coverage.holder_qualified,true)
  assert.match(receipt.notice,/同名.*别称/)
  assert.equal(sources.length,2)
  for(const source of sources){
    assert.equal(source.outline_target.id,'shen')
    const step=memberStep({}, {},source,{name:'lg_outline_scan'},{},'check',{},'lg-team-belief-discover')
    assert.equal(JSON.parse(step.messages[0].content[0].text).holder_alias,'阿枝')
    assert.match(step.system,/holder_alias.*同名/)
    assert.doesNotMatch(JSON.stringify(step),/木匠|namesake|shen|holder_scope/)
  }
  other='different-owner'
  runtime.source=lookup('阿枝')
  await syncSelection(runtime,args)
  assert.equal(sources.length,4,'a changed directory must not reuse the previous receipt')
})

test('an explicit rival attribution survives short, alternate and split citations without discarding a separate attributed sentence',async t=>{
  const {runtime,lookup,msg,sources,db}=reading(t,{size:2})
  runtime.books.characterIndexAt=()=>[...runtime.books.narrativeRecordsAt(),{
    id:'other',type:'entity',payload:{entity_kind:'character',name:'沈枝',aliases:['木匠','未见的别称']},
    approval:'confirmed',freshness:'current',related_changed:[],evidence:[{...citation,version_id:102,document_id:2}]
  }]
  const right='沈枝（阿枝）确信林澈还活着。',wrong='沈枝（木匠）以为林澈已死。'
  const text=['沈枝( 木匠 )以为林澈已死。',wrong+right,wrong+'风'.repeat(346)+'林澈已死。','沈枝（沉思片刻）放手。','木匠沈枝仍然不相信。','木匠沈枝没来。沈枝（阿枝）点了头。']
  db.prepare('UPDATE document_versions SET content=? WHERE id=102').run(text.join('\n'))
  msg.content[0].text='请梳理阿枝对林澈的认知。'
  runtime.source=lookup('阿枝')
  await syncSelection(runtime,args)
  const source=sources.at(-1),lines=passages(source)
  assert.ok(!sources[0].author_request.holder_conflicts?.length)
  const step=memberStep({}, {},source,{name:'lg_outline_scan'},{},'check',{},'lg-team-belief-discover')
  assert.deepEqual(JSON.parse(step.messages[0].content[0].text).namesake_paragraphs,['c2p1','c2p2','c2p3','c2p5','c2p6'])
  assert.doesNotMatch(JSON.stringify(step),/holder_conflicts|未见的别称|[a-f0-9]{64}/)
  for(const id of ['c2p1','第2章第1段','ch2p1','c2p1：林澈已死','c2p2','c2p2:'+wrong,'c2p2:确信林澈还活着','c2p3-1','c2p5','c2p6'])
    assert.throws(()=>proof(lines,id),/另一位同名人物/,id)
  assert.deepEqual(proof(lines,'c2p2:'+right),{chapter:2,paragraph:2,quote:right})
  assert.equal(proof(lines,'c2p4').quote,text[3])
  assert.equal(proof(lines,'c2p6:沈枝（阿枝）点了头。').paragraph,6)
})

test('reading is side effect free. Split at the first joint sighting, isolate missing text and deduplicate alias retries',async t=>{
  const {runtime,input,sources,lookup}=reading(t)
  await assert.rejects(syncSelection(runtime,{...args,commit_approved:true}),/未明确要求/)
  assert.equal(input.length,0)
  const receipt=await syncSelection(runtime,args)
  assert.equal(receipt.status,'read_only')
  assert.equal(receipt.update_pending,undefined)
  assert.deepEqual(input,['discover','discover','discover'])
  assert.deepEqual(receipt.windows.map(w=>w.read),[[1],[2,4,5,6,7,8,9,10],[11,12]])
  assert.deepEqual(receipt.coverage.missing_text,[3])
  assert.equal(receipt.coverage.checked_count,11)
  assert.ok(!receipt.coverage.checked.includes(3))
  assert.equal(receipt.coverage.named_chapters,11)
  assert.equal(receipt.coverage.co_mentions,1)
  assert.match(receipt.notice,/检索候选共 11 章.*1 章同时命中对象名.*本轮核完 11 章/)
  assert.equal(receipt.coverage.pending_count,0)
  assert.ok(sources.every(s=>!s.records.length))
  runtime.source=lookup('阿枝')
  assert.deepEqual(await syncSelection(runtime,{...args,source_id:'alias'}),receipt)
  assert.equal(input.length,3)
})

test('a current belief names its own paragraph, not the last chapter in the reading window',async t=>{
  const {runtime}=reading(t,{head:{revision:1,item:answer}})
  const result=await syncSelection(runtime,args)
  assert.equal(result.coverage.through_chapter,12)
  assert.deepEqual(result.current[0].evidence,[{chapter:1,paragraph:1}])
  assert.equal(result.current_count,1)
  assert.deepEqual(result.operation_counts,{})
  assert.ok(result.windows.every(w=>!('through_chapter' in w)))
})

test('a concurrent head never discloses later evidence, even on the last read',async t=>{
  const {runtime}=reading(t,{limit:1})
  runtime.afterRead=()=>{runtime.head={revision:1,item:{
    ...answer,entries:[{...answer.entries[0],structured:{...claim,conclusion:'后文剧透'}}],
    evidence:[{...citation,document_id:12,version_id:112}]
  }}}
  const receipt=await syncSelection(runtime,args)
  assert.equal(receipt.status,'partial')
  assert.match(receipt.issue,/其他任务/)
  assert.ok(!JSON.stringify(receipt).includes('后文剧透'))
  assert.equal(receipt.current,undefined)
  assert.equal(receipt.current_count,undefined)
  assert.ok(!runtime.store.tasks().some(t=>t.series_receipt))
})

test('an altered manuscript or a different author message invalidates even a cached reading',async t=>{
  const {runtime,db,msg}=reading(t)
  await syncSelection(runtime,args)
  msg.id='different'
  await assert.rejects(syncSelection(runtime,args),/请求已变化/)
  msg.id='latest'
  db.exec('UPDATE documents SET active_version_id=200 WHERE id=12')
  await assert.rejects(syncSelection(runtime,args),/重新定位/)
})

test('the bounded reader distinguishes uncovered hits from unreadable chapters',async t=>{
  const {runtime}=reading(t,{size:65})
  const result=await syncSelection(runtime,args)
  assert.equal(result.status,'partial')
  assert.equal(result.windows.length,6)
  assert.ok(result.windows.every(w=>w.double_checked))
  assert.deepEqual(result.coverage.missing_text,[3])
  assert.equal(result.coverage.checked.length+result.coverage.pending_count,64)
})

test('a correct value with a substituted citation is not a valid commit receipt',()=>{
  const diff={review_items:[{ref:'r1',key:'pier',op:'create'}],changes:[{after:answer}]}
  const review={approved:['r1'],audit:{revision:0}}
  const source={chapters:[{number:5,document_id:1,version_id:101,paragraphs:['林澈在渡口。','林澈在渡口。']}]}
  const read=item=>verifyWrite({revision:1,item},diff,review,source)
  assert.deepEqual(read(answer)[0].evidence,[{chapter:5,paragraph:1}])
  assert.throws(()=>read({...answer,evidence:[{...citation,paragraph:2}]}),/引文/)
  source.chapters[0].paragraphs[0]='旁人经过。'
  assert.throws(()=>read(answer),/本次原文版本/)
})

test('a verdict cutoff cannot drop a distinct cited finding or leak it to the next blind reader',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-recovery-'))),path=join(root,'book')
  createStoryFixture(path)
  const premise={claim:'父亲已经离世',method:'未知',stance:'相信',cite:'c1p2'}
  const letter={claim:'父亲曾给林澈写信',method:'推断',stance:'相信',cite:'c1p1'}
  const verdicts=[]
  const run=await runOutlineCase({path,state:join(root,'session'),lookup:{name:'林澈',subject:'父亲'},
    brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',replay:true,sync(step,data,task){
      const second=task.outline_round>0
      if(step==='lg-team-belief-propose'){
        assert.deepEqual(data.work.findings.map(f=>f.claim),[second?letter.claim:premise.claim])
        return {changes:{f1:{op:'create',topic:second?'父亲来信':'父亲是否健在',stance:'相信'}}}
      }
      if(step==='lg-team-belief-verdict'){
        verdicts.push(data.findings.map(f=>f.claim))
        if(!task.token_recovery&&!second)return 'max-tokens'
        const coverage=Object.fromEntries(data.findings.map(f=>[f.ref,{
          match:!second&&f.claim===letter.claim?'missing':'r1',reason:'按原文逐项检查'}]))
        return {items:{r1:{decision:'approved',reason:'本项原文明确'}},coverage}
      }
      if(task.outline_action==='discover')return {previous:[],premise}
      assert.doesNotMatch(JSON.stringify(data),/父亲曾给林澈写信|父亲来信|candidates|findings/)
      if(second)return {previous:[{ref:'p1',action:'keep',reason:'生死判断不变'}],secondary:letter}
      return {previous:[],premise,...!task.token_recovery&&{secondary:letter}}
    }})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(verdicts,[[premise.claim,letter.claim],[premise.claim,letter.claim],[letter.claim]])
  const reviews=run.tasks.filter(t=>t.outline_action==='review')
  assert.equal(reviews.length,3)
  assert.equal(new Set(reviews.map(t=>t.child)).size,3)
  assert.equal(reviews[0].status,'failed')
  assert.equal(reviews[0].artifact,null)
  assert.deepEqual(reviews[1].audit_scan.findings.map(f=>f.claim),[premise.claim])
  assert.deepEqual(reviews[1].artifact.gaps.findings.map(f=>f.claim),[letter.claim])
  assert.equal(run.main.total,1)
  assert.deepEqual(run.main.items[0].entries.map(e=>e.structured.conclusion).sort(),[premise.claim,letter.claim].sort())
  assert.equal(reviews[1].recovered_review,reviews[0].id)
  const closed=reviews[0],retry=reviews[1]
  const carry={previous:[],findings:[],bindings:[]}
  assert.equal(recoveryChecks(retry,closed,0,carry).findings.length,2)
  assert.equal(carry.findings.length,0)
  for(const invalid of [{owner:'elsewhere'},{source_id:'other'},{inputs:[]},{token_recovery:true},{artifact:{}},
    {status:'completed'},{stop_reason:'aborted'},{sync_step:'lg_outline_scan'},{child:retry.child},{outline_round:2}]){
    assert.throws(()=>recoveryChecks(retry,{...closed,...invalid},0,carry),/中断前/)
  }
  assert.throws(()=>recoveryChecks(retry,closed,1,carry),/版本/)
  assert.equal(run.receipts[0].status,'written')
  assert.deepEqual(run.receipts[0],run.receipts[1])
})

async function twoBeliefs(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-one-topic-'))),path=join(root,'book')
  createStoryFixture(path)
  const lookup={name:'林澈',subject:'父亲'}
  const run=(name,opts)=>runOutlineCase({path,lookup,state:join(root,name),...opts})
  const registered=await run('seed',{brief:'截至第1章，请更新林澈对父亲的认知。',sync(step){
    if(step==='lg-team-belief-propose')return {changes:{
      f1:{op:'create',topic:'父亲是否健在',stance:'相信'},f2:{op:'create',topic:'父亲的来信',stance:'相信'}}}
    if(step==='lg-team-belief-verdict')return {items:{
      r1:{decision:'approved',reason:'人物当时相信'},r2:{decision:'approved',reason:'有信'}},
      coverage:{f1:{match:'r1',reason:'生死'},f2:{match:'r2',reason:'来信'}}}
    return {previous:[],premise:{claim:'父亲已经离世',method:'推断',cite:'c1p2'},
      secondary:{claim:'父亲寄来一封信',method:'推断',cite:'c1p1'}}
  }})
  const snapshot=registered.receipts[0]
  assert.equal(snapshot.status,'written',snapshot.issue)
  assert.equal(snapshot.current_count,2)
  return {path,run,snapshot}
}

test('a titled read narrows old judgments and the receipt even with the same subject and chapter',async()=>{
  const {run,snapshot}=await twoBeliefs()
  const topic='父亲是否健在',brief='截至第1章，请核对林澈对父亲的认知档案中的「'+topic+'」。'
  const selected=snapshot.current.filter(v=>v.topic===topic)
  const refused=await run('write',{brief,commit:true,sync(){assert.fail('read-only request')}})
  assert.equal(refused.tasks.length,0)
  assert.ok(refused.errors.some(e=>e.name==='lg_team_outline_sync'))
  const read=await run('read',{brief,commit:false,replay:true,sync(step,d){
    assert.equal(d.only_topic,topic)
    assert.deepEqual(d.current.map(p=>p.current.topic),[topic])
    if(step==='lg-team-belief-reading-check')return {checks:{f1:{op:'keep',reason:'当时的判断'}}}
    return {previous:[{ref:'p1',action:'keep',reason:'原文一致'}],
      premise:{claim:'父亲已经离世',method:'推断',stance:'相信',cite:'c1p2'}}
  }})
  const [receipt,replay]=read.receipts
  assert.equal(read.lookup.can_commit,false)
  assert.equal(receipt.status,'read_only')
  assert.equal(receipt.coverage.belief_topic,topic)
  assert.equal(receipt.revision,snapshot.revision)
  assert.deepEqual(receipt.current,selected)
  assert.deepEqual(receipt,replay)
  assert.equal(new Set(read.tasks.map(t=>t.child)).size,2)
  assert.ok(read.tasks.every(t=>t.outline_action==='discover'))
})

test('updating one named judgment keeps its sibling and closes only the independent update',async()=>{
  const {run,snapshot}=await twoBeliefs()
  const topic='父亲是否健在'
  const selected=snapshot.current.find(v=>v.topic===topic)
  const other=snapshot.current.find(v=>v.topic!==topic)
  const update=await run('one',{brief:'截至第1章，请只更新林澈对父亲的认知档案中的「父亲是否健在」。',replay:true,
    sync(step,d,task,n,shape){
      assert.equal(d.only_topic,topic)
      assert.deepEqual(d.current.map(p=>p.current.topic),[topic])
      if(step==='lg-team-belief-propose'){
        const choices=shape.properties.changes.properties.f1.properties
        assert.equal(choices.op.enum.includes('create'),false)
        assert.deepEqual(choices.prior.enum,['p1'])
        assert.equal(choices.topic,undefined)
        assert.equal(shape.properties.retire,undefined)
        return {changes:{f1:{op:'update',prior:'p1',stance:'相信'}}}
      }
      if(step==='lg-team-belief-verdict')return {
        items:{r1:{decision:'approved',correction:'途径误判',reason:'原文没有推断过程'}},
        coverage:{f1:{match:'r1',reason:'独立核对了获知方式'}}}
      return {previous:[{ref:'p1',action:'change',reason:'信念成立但未见推断过程'}],
        premise:{claim:'父亲已经离世',stance:'相信',method:'未知',cite:'c1p2'}}
    }
  })
  assert.equal(update.lookup.can_commit,true)
  assert.equal(update.lookup.belief_topic,topic)
  const [r,replay]=update.receipts
  assert.equal(r?.status,'written',r?.issue??JSON.stringify(update.errors))
  assert.equal(r.count,1)
  assert.equal(r.revision,snapshot.revision+1)
  assert.equal(r.current.length,1)
  assert.equal(r.current[0].key,selected.key)
  assert.equal(r.current[0].method,'未知')
  assert.equal(JSON.stringify(r).includes(other.key),false)
  assert.equal(new Set(update.tasks.map(t=>t.child)).size,3)
  assert.deepEqual(replay,r)
  const all=await run('all',{brief:'请核对林澈对父亲的认知。',commit:false,sync(step,d){
    return {previous:d.current.map(({ref})=>({ref,action:'keep',reason:'仍成立'}))}
  }})
  assert.deepEqual(all.receipts[0].current.find(v=>v.topic!==topic),other)
})

test('stop an identical invalid observation but allow a changed response to the same validation message',async()=>{
  for(const correct of [false,true]){
    const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-observation-'))),path=join(root,'book')
    createStoryFixture(path)
    const messages=[]
    const run=await runOutlineCase({path,state:join(root,'session'),accountFixture:true,lookup:{name:'林澈',subject:'父亲'},
      brief:'截至第1章，梳理林澈对父亲的认知，更新到人物档案。',sync(step,data){
        const point={claim:'父亲已经离世',method:'推断',cite:'c1p2'}
        if(step==='lg-team-belief-discover'){
          messages.push(data.correction)
          if(messages.length<=2||!correct){
            if(messages.length===1)return {previous:[],statement:point}
            return {statement:{cite:'c1p2',method:'推断',claim:correct?'父亲已经去世':point.claim},previous:[]}
          }
        }
        if(step==='lg-team-belief-propose')return {changes:{f1:{op:'create',topic:'父亲是否健在',stance:'相信'}}}
        if(step==='lg-team-belief-verdict')return {r1_decision:'approved',r1_reason:'有根据',f1_match:'r1',f1_reason:'同一命题'}
        return {previous:[],premise:point}
      }})
    const scan=run.tasks.find(t=>t.outline_action==='discover')
    assert.equal(messages.length,correct?3:2)
    assert.match(messages[1],/亲见.*premise/)
    assert.equal(scan.sync_requests,messages.length)
    assert.equal(run.requests.filter(r=>r.session===scan.child).length,messages.length)
    assert.equal(run.main.total,correct?1:0)
    assert.equal(run.receipts[0].status,correct?'written':'partial')
    if(!correct){
      assert.match(scan.error,/连续两次/)
      assert.doesNotMatch(scan.error,/父亲已经离世|上次未通过的数据|c1p2/)
    }
  }
})

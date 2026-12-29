import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {locateBelief,locateSkill} from '../src/outline-lookup.js'
import {selectWindow,syncSelection} from '../src/outline-series.js'
import {passages,memberStep} from '../src/outline-passages.js'
import {prepareSource,verifySource} from '../src/context.js'
import {syncForms,syncRequest,syncScan} from '../src/belief-sync.js'
import {auditPlan} from '../src/outline-audit.js'
import {verifyWrite} from '../src/outline-sync.js'
import {skillProposal} from '../src/skill-sync.js'

const digest=body=>createHash('sha256').update(body).digest('hex')
const args={source_id:'selected',commit_approved:false}
const citation=(n,paragraph,quote)=>({document_id:n,version_id:n+100,paragraph,quote})
const prior=Array.from({length:9},(_,i)=>citation(i+1,1,'沈枝'))
const seq=(start,end)=>Array.from({length:end-start+1},(_,i)=>i+start)

function setup(t,{size=13,evidence=prior,skill=false,limit,contents={},mode='plain',onScan}={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id,title,parent_id INTEGER);"+
    "CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);"+
    "CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES ('project_id','pier')")
  const chapter=db.prepare("INSERT INTO documents VALUES (?,'chapter','accepted',?,?,'夜',NULL)")
  const version=db.prepare("INSERT INTO document_versions VALUES (?,?,'accepted',?)")
  for(let n=1;n<=size;n++){
    chapter.run(n,n,100+n)
    version.run(n+100,n,Object.hasOwn(contents,n)?contents[n]:'沈枝见林澈掌中火光。')
  }
  const proofs=[citation(1,1,'沈枝')]
  const books={readState:(_,read)=>read(db),narrativeRecordsAt:()=>[{
    id:'shen',type:'entity',payload:{entity_kind:'character',name:'沈枝'},
    approval:'candidate',freshness:'current',related_changed:[],evidence:proofs
  }]}
  const structured=skill?{name:'控火',level:'初学'}:{target:'林澈',conclusion:'林澈能聚火',method:'亲见'}
  const item={entries:[{key:'light',...skill&&{facet:'skill'},structured,sources:seq(1,evidence.length)}],evidence}
  const msg={id:'initial',source:{kind:'user'},content:[{type:'text',text:
    (skill?'梳理沈枝的控火能力':'梳理沈枝对林澈的认知')+(limit?'，截至第'+limit+'章':'')}]}
  const agent={id:'book',session:{snapshotEvents:()=>[{type:'user/message',data:msg}]}}
  const lookup=()=>skill?locateSkill(books,'book',agent,{name:'沈枝'}).selection:
    locateBelief(books,'book',agent,{name:'沈枝',subject:'林澈'}).selection
  const tasks=new Map(),sources=[],head={revision:evidence.length?1:0,item:evidence.length?item:null}
  let diff
  const store={source(_,s){sources.push(s);return 's'+sources.length},task:id=>tasks.get(id),
    tasks:()=>[...tasks.values()],update(id,patch){Object.assign(tasks.get(id),patch)}}
  const ctx={tools:{async execute({calls:[call]}){
    const data=JSON.parse(call.arguments)
    let task
    if(call.name==='lg_team_delegate'){
      const id='m'+(tasks.size+1)
      const source=sources[Number(data.source_id.slice(1))-1],n=source.chapters.find(c=>!c.evidence_only).number
      const finding={claim:'林澈能聚火',method:'亲见',evidence:{chapter:n,paragraph:1,quote:'沈枝'}}
      task={id,child:'child-'+id,status:'completed',...data,artifact:{},audit_scan:{findings:[]}}
      if(data.outline_action==='discover'){
        if(mode==='checked'){
          task.audit_scan.findings.push(finding)
          task.reading_check=runtime.route.readingOf
        }
        task.artifact={revision:head.revision,gaps:{previous:[],findings:['written','unwritten','interrupted','new-dispute','outdated','review-stop'].includes(mode)?[finding]:[]}}
        onScan?.(task,n)
      }else if(data.outline_action==='propose'){
        if(mode==='interrupted'&&head.revision)throw Error('follow-up unavailable')
        task.artifact={token:'candidate'}
        const after={id:'shen',module:'core@2.state',entries:[{key:'light',structured,sources:[1]}],evidence:[citation(n,1,'沈枝')]}
        diff={actor:task.child,book_id:'pier',review_items:[{ref:'r1',key:'light',op:head.item?'update':'create'}],
          changes:[{before:head.item,after}]}
      }else{
        assert.equal(data.outline_action,'review')
        task.artifact={token:'candidate',approved:['r1'],rejected:[],commit_first:mode!=='unwritten',audit:{revision:head.revision}}
        if(mode==='interrupted')Object.assign(task.artifact,{next:'repair',gaps:{previous:[],findings:[finding]}})
        if(n===1&&['new-dispute','outdated'].includes(mode)||n===10&&mode==='review-stop')task.artifact={
          status:'rejected',next:'author',approved:[],rejected:['r1'],audit:{revision:head.revision},
          gaps:{findings:[mode==='new-dispute'?{...finding,unsupported:true}:finding],previous:mode==='review-stop'?[{action:'change',key:'light'}]:mode==='outdated'?[{action:'retire',key:'old'}]:[]}}
      }
      tasks.set(task.id,task)
    }else if(call.name==='lg_team_outline_commit'){
      head.item=diff.changes[0].after
      head.revision++
      task={status:'committed',token:'candidate'}
    }else{
      assert.equal(call.name,'lg_team_result')
      task=tasks.get(data.task_id)
    }
    return {results:[{result:{value:task}}]}
  }}}
  const runtime={books,agent,store,ctx,route:{kind:skill?'skill':'belief'},active:new Map(),
    signal:new AbortController().signal,outline:{headRevision:()=>head.item?head.revision:0,history:()=>head.item?[head]:[],
      inspect:()=>diff,characterProtocol:()=>({groups:[{module:'core@2.state'}]})}}
  const run=(commit_approved=false)=>syncSelection({...runtime,source:lookup()},{...args,commit_approved})
  return {sources,books,db,run,proofs,msg,lookup,head,tasks,store,outline:runtime.outline}
}

test('separate the existing belief horizon without skipping hits, shrinking long runs or splitting short reads',async t=>{
  const selection={outline_target:{subject:'林澈'},co_chapters:[1,2]}
  assert.deepEqual(selectWindow(selection,[1,3],seq(1,8),true),seq(1,8))
  assert.deepEqual(selectWindow(selection,[1,3],seq(1,44),true),seq(1,8))
  assert.deepEqual(selectWindow(selection,[1,3],seq(4,18),true),seq(4,11))
  assert.deepEqual(selectWindow(selection,[1,3],seq(1,20),false),seq(1,8))
  assert.deepEqual(selectWindow({outline_target:{skill:'引火'}},[1,3],seq(1,20),true),seq(1,8))
  const f=setup(t,{evidence:[prior[0],prior[2]]})
  f.msg.content[0].text+='，更新到人物档案。'
  const r=await f.run(true)
  assert.equal(r.status,'no_change',r.issue)
  assert.deepEqual(r.windows.map(w=>w.read),[seq(1,3),seq(4,11),seq(12,13)])
  assert.deepEqual(r.coverage.checked,seq(1,13))
  assert.equal(r.revision,1)
  assert.ok(r.windows.every(w=>w.double_checked))
})

for(const skill of [false,true])for(const count of [8,9])
  test((skill?'skill':'belief')+' advances past '+count+' prior chapters without re-counting proof',async t=>{
    const {run,sources,books}=setup(t,{skill,evidence:prior.slice(0,count)})
    const result=await run()
    assert.equal(result.status,'read_only',result.issue)
    assert.deepEqual(result.windows.map(w=>w.read),[seq(1,8),seq(9,13)])
    assert.deepEqual(result.coverage.checked,seq(1,13))
    assert.equal(result.coverage.pending_count,0)
    const citations=skill?result.current[0].fieldEvidence.level:result.current[0].evidence
    assert.deepEqual(citations,seq(1,count).map(chapter=>({chapter,paragraph:1})))
    for(const [i,s] of sources.entries()){
      assert.ok(verifySource(books,JSON.parse(JSON.stringify(s))))
      assert.equal(new Set(s.chapters.map(c=>c.number)).size,s.chapters.length)
      assert.deepEqual([...passages(s).values()].map(e=>e.chapter),result.windows[i].read)
      assert.deepEqual(s.chapters.filter(c=>c.evidence_only).map(c=>c.number),s.author_request.revisited)
    }
    assert.deepEqual(await run(),result)
    assert.equal(sources.length,2)
  })

test('only cited nonempty lines remain in the appendix, preserving paragraph numbers and full-content fingerprint',async t=>{
  const body='无关行。\n沈枝收手。\r\n  \n别人的话。\n沈枝放开掌心。\n无关结尾。'
  const evidence=[citation(1,4,'放开'),citation(1,2,'收手'),citation(1,4,'掌心')]
  const {run,sources,books,db}=setup(t,{contents:{1:body},evidence:evidence.map(e=>({...e,sha256:digest(body)}))})
  const result=await run()
  assert.equal(result.status,'read_only',result.issue)
  assert.equal(sources[0].chapters[0].paragraphs.length,5)
  const second=sources[1]
  assert.deepEqual(second.chapters[0].paragraphs,['','沈枝收手。','','沈枝放开掌心。'])
  assert.ok(!JSON.stringify(second).includes('无关'))
  assert.deepEqual(result.current[0].evidence,evidence.map(e=>({chapter:1,paragraph:e.paragraph})))
  assert.equal(passages(second).has('c1p2'),false)
  db.prepare('UPDATE document_versions SET content=? WHERE document_id=1').run(body+'变动')
  assert.throws(()=>verifySource(books,second),/正文或故事资料已变化/)
})

test('a whole paragraph that is both old proof and new manuscript is sent only once',()=>{
  const quote='沈枝松手。',p={chapter:1,paragraph:2,quote}
  const source={author_request:{selection_id:'id'}}
  const data={passages:{c1p2:quote},current:[{proof:[p]}]}
  const step=memberStep({}, {}, source, {name:'lg_outline_scan'}, {}, '', data, 'lg-team-belief-discover')
  const text=step.messages[0].content[0].text
  assert.equal(text.split(quote).length,2)
  assert.deepEqual(JSON.parse(text).current[0].proof,[{chapter:1,paragraph:2,cite:'c1p2'}])
})

test('outdated, out-of-range or misquoted prior evidence stops before the first reader',async t=>{
  for(const invalid of [{version_id:77},{paragraph:2},{quote:'没有这句'},{sha256:digest('另一版')}]) {
    const {run,sources}=setup(t,{evidence:[{...prior[8],...invalid}]})
    const result=await run()
    assert.equal(result.status,'partial')
    assert.match(result.issue,/依据|档案引文/)
    assert.deepEqual(result.coverage.checked,[])
    assert.equal(sources.length,0)
  }
  const blocked=setup(t,{limit:8})
  blocked.msg.content[0].text='截至第8章，核对已有档案中沈枝对林澈的认知。'
  assert.match((await blocked.run()).issue,/超出阅读范围/)
  assert.equal(blocked.sources.length,0)
  blocked.msg.content[0].text='截至第8章，梳理沈枝对林澈的认知，请更新到沈枝的人物档案。'
  for(const commit of [false,true]){
    assert.match((await blocked.run(commit)).issue,/超出阅读范围/)
    assert.equal(blocked.sources.length,0)
  }
})

test('a bounded manuscript reading cannot import later beliefs, skills, versions or sources',async t=>{
  for(const skill of [false,true]){
    const f=setup(t,{limit:8,skill,contents:{9:'沈枝的结局不得出现。'}})
    f.outline.history=()=>assert.fail('应仅读取并发检测所需的版本号')
    f.head.item.entries[0].structured.conclusion='后续章节结论'
    const before=structuredClone(f.head)
    const result=await f.run()
    assert.equal(result.status,'read_only',result.issue)
    assert.equal(result.reading_basis,'chapter_text')
    assert.match(result.notice,/未读取当前档案/)
    assert.deepEqual(result.coverage.checked,seq(1,8))
    assert.equal(result.count,0)
    for(const key of ['previous','revision','initial_revision','current','current_count','partial_head'])
      assert.ok(!(key in result),key)
    assert.ok(f.sources.length)
    for(const s of f.sources){
      assert.equal(s.author_request.reading_basis,'chapter_text')
      assert.ok(s.chapters.every(c=>c.number<=8&&!c.evidence_only))
      assert.equal(s.records.length,0)
    }
    assert.doesNotMatch(JSON.stringify([f.sources,result]),/后续章节结论|结局不得出现/)
    assert.deepEqual(f.head,before)
    assert.deepEqual(await f.run(),result)
    await assert.rejects(f.run(true),/未明确要求/)
  }
})

test('null bodies, blank bodies and non-matches are distinct, even for directory evidence',async t=>{
  const {run,proofs,lookup}=setup(t,{size:6,evidence:[],contents:{2:null,3:'\u00a0\u2002\ufeff',4:'无关段落。',5:''}})
  proofs.push(citation(2,1,'沈枝'))
  const result=await run()
  assert.deepEqual(result.coverage.missing_text,[2,3,5])
  assert.match(result.notice,/2、3、5/)
  assert.deepEqual(result.coverage.checked,[1,6])
  assert.equal(result.coverage.pending_count,0)
  proofs.shift()
  assert.throws(lookup,/人物档案依据章缺少正文/)
})

test('a belief correction reads back distinct prior and current evidence after a later window',async t=>{
  const old=citation(1,3,'火光来自掌中')
  const {run,sources}=setup(t,{evidence:[old],contents:{1:'开门。\n沈枝抬手。\n火光来自掌中。',9:'沈枝确信林澈用的是火石。'}})
  await run()
  const source=sources[1]
  const before={entries:[{key:'light',structured:{target:'林澈',conclusion:'林澈能聚火'},sources:[1]}],evidence:[old]}
  const plan=auditPlan({revision:1,item:before},source)
  assert.deepEqual(plan.checks[0].proof,[{chapter:1,paragraph:3,quote:'火光来自掌中'}])
  const after={entries:[{key:'light',structured:{target:'林澈',conclusion:'林澈用了火石'},sources:[1]}],
    evidence:[citation(9,1,'用的是火石')]}
  const diff={changes:[{before,after}],review_items:[{ref:'r1',key:'light',op:'update'}]}
  const [written]=verifyWrite({revision:2,item:after},diff,{approved:['r1'],audit:{revision:1}},source)
  assert.deepEqual(written.previous.evidence,[{chapter:1,paragraph:3}])
  assert.deepEqual(written.evidence,[{chapter:9,paragraph:1}])
})

test('a reviewed skill update carries forward the old use citation at its actual paragraph',async t=>{
  const old=citation(1,2,'点灯')
  const {run,sources}=setup(t,{skill:true,evidence:[old],contents:{1:'黄昏。\n沈枝点灯。',9:'沈枝熟练地控火烧水。'}})
  await run()
  const source=sources[1]
  const item={module:'core@2.ability',entries:[{key:'light',facet:'skill',
    structured:{name:'控火',level:'初学',uses:['点灯']},sources:[1]}],evidence:[old]}
  const prior={revision:1,item},plan=auditPlan(prior,source)
  assert.deepEqual(plan.checks.find(p=>p.member==='uses').proof,[{chapter:1,paragraph:2,quote:'点灯'}])
  const gaps={previous:[],findings:[
    {member:'uses',claim:'烧水',evidence:{chapter:9,paragraph:1,quote:'烧水'}},
    {member:'level',claim:'熟练',evidence:{chapter:9,paragraph:1,quote:'熟练'}}]}
  const {proposal}=skillProposal(source,prior,plan,gaps,{changes:{f1:{op:'apply'},f2:{op:'apply'}}})
  const [{operations:[op],evidence}]=proposal.changes
  assert.deepEqual(op.structured.uses,['点灯','烧水'])
  assert.deepEqual(op.field_sources.uses.map(n=>evidence[n-1]),[
    {chapter:1,paragraph:2,quote:'点灯'},gaps.findings[0].evidence])
})

test('an oversized prior paragraph stops the read rather than silently cutting its source',async t=>{
  const {run,sources}=setup(t,{evidence:[prior[8]],contents:{9:'沈枝'+'风'.repeat(41000)}})
  const result=await run()
  assert.equal(result.status,'partial')
  assert.match(result.issue,/上下文超过/)
  assert.match(result.progress,/仅部分完成.*核完 0 章.*仅阅读/)
  assert.doesNotMatch(result.progress,/仍在档|写操作/)
  assert.equal(sources.length,0)
  assert.deepEqual(result.coverage.checked,[])
})

for(const mode of ['new-dispute','outdated'])test('review questions stay distinct from unread chapters: '+mode,async t=>{
  const f=setup(t,{size:12,evidence:[],mode})
  f.msg.content[0].text+='，更新到人物档案。'
  const result=await f.run(true)
  assert.equal(result.status,'partial')
  const c=result.coverage
  assert.deepEqual(c.review_chapters,[1])
  assert.deepEqual([...c.checked,...c.review_chapters,...c.pending].sort((a,b)=>a-b),seq(1,12))
  assert.equal(result.windows[0].gaps.findings.length,1)
  assert.equal(c.finding_count,1)
  assert.equal(c.contested_count,mode==='new-dispute'?1:0)
  assert.equal(c.prior_count,mode==='outdated'?1:0)
  assert.equal(c.finding_count+c.prior_count,c.unresolved_count)
  assert.ok(result.progress.includes('发现待核 1 条（其中独审存疑 '+c.contested_count+' 条），旧项待核 '+c.prior_count+' 条'))
  assert.match(result.notice,/不能按意见条数断言漏登事实数/)
  assert.equal(result.windows[0].written.length,0)
  assert.ok([...f.tasks.values()].every(t=>!t.series_cursor))
  if(mode==='outdated'){
    assert.match(result.issue,/停止/)
    assert.equal(result.count,0)
    assert.equal(c.unresolved_count,2)
    assert.deepEqual(c.pending,seq(2,12))
    assert.equal(result.current,undefined)
  }else{
    assert.equal(result.issue,undefined)
    assert.deepEqual(c.checked,seq(2,12))
    assert.equal(c.unresolved_count,1)
    assert.equal(c.pending_count,0)
    assert.equal(result.revision,2)
    assert.equal(result.count,2)
    assert.equal(result.current.length,1)
  }
})

function again(f,text='继续'+f.msg.content[0].text){
  f.msg.id+='-next'
  f.msg.content[0].text=text
}

for(const skill of [false,true])test((skill?'skill':'belief')+' a blank middle window can resume after an independent blind read',async t=>{
  const contents=Object.fromEntries(seq(10,17).map(n=>[n,'沈枝问候渡口的船工。']))
  const f=setup(t,{size:58,skill,evidence:[],mode:'checked',contents,onScan(task,n){
    if(n===10)task.audit_scan.findings=[]
  }})
  const first=await f.run()
  assert.equal(first.status,'partial',first.issue)
  assert.deepEqual(first.coverage.checked,seq(1,41))
  assert.equal(first.coverage.pending_count,17)
  const middle=[...f.tasks.values()].filter(x=>x.source_id==='s3')
  assert.equal(middle.length,2)
  assert.ok(middle.every(x=>x.outline_action==='discover'&&!x.reading_check&&!x.inputs.length))
  assert.notEqual(middle[0].child,middle[1].child)
  assert.equal(first.windows[2].double_checked,true)
  assert.equal(f.tasks.size,12)
  assert.deepEqual(await f.run(),first)
  assert.equal(f.tasks.size,12)
  again(f)
  const next=await f.run()
  assert.equal(next.status,'read_only',next.issue)
  assert.deepEqual(next.coverage.checked,seq(42,58))
  assert.equal(next.coverage.previously_checked_count,41)
  assert.equal(f.head.revision,0)
})

test('a new finding in the blind read still needs an independent check of the same window',async t=>{
  let seen=0
  const f=setup(t,{size:58,evidence:[],mode:'checked',onScan(task,n){
    if(n===10&&++seen===1)task.audit_scan.findings=[]
  }})
  const first=await f.run()
  const reads=[...f.tasks.values()].filter(x=>x.source_id==='s3')
  assert.equal(reads.length,3)
  assert.equal(reads[2].reading_check,reads[1].id)
  assert.equal(first.windows[2].findings[0].chapter,10)
  f.db.exec("UPDATE document_versions SET content='沈枝与林澈回到码头。' WHERE document_id=10")
  again(f)
  await assert.rejects(f.run(),/上次核对的正文已变化/)
})

test('short reads incur no extra calls and an incomplete blind check cannot advance the cursor',async t=>{
  const short=setup(t,{size:58,limit:12,evidence:[]})
  assert.equal((await short.run()).status,'read_only')
  assert.equal(short.tasks.size,3)
  const limited=setup(t,{size:58,evidence:[]})
  limited.store.requestSnapshot=()=>({budget:{remaining:5}})
  const stopped=await limited.run()
  assert.match(stopped.issue,/额度不足/)
  assert.equal(stopped.coverage.checked_count,0)
  assert.equal(limited.tasks.size,6)
  assert.ok(!limited.tasks.get('m1').series_cursor)
  for(const failure of ['budget','same-child','wrong-source','failed','wrong-check']){
    let seen=0,child
    const f=setup(t,{size:58,evidence:[],mode:'checked',onScan(task,n){
      if(n!==10)return
      if(++seen===1){child=task.child;task.audit_scan.findings=[];return}
      if(failure==='same-child')task.child=child
      if(failure==='wrong-source')task.source_id='s2'
      if(failure==='failed')task.status='failed'
      if(failure==='wrong-check'&&seen===3)task.reading_check='other'
    }})
    if(failure==='budget')f.store.budgetBlocked=()=>f.tasks.size>=11
    const first=await f.run()
    assert.ok(first.issue,failure)
    assert.equal(first.status,'partial')
    assert.deepEqual(first.coverage.review_chapters,seq(10,17))
    assert.ok(first.coverage.checked.every(n=>n<10||n>17))
    assert.ok(![...f.tasks.values()].some(x=>x.series_cursor))
    if(failure==='budget')assert.equal(f.tasks.size,11)
  }
})

for(const skill of [false,true])test((skill?'skill':'belief')+' explicit continuation skips only independently checked windows',async t=>{
  const f=setup(t,{size:103,evidence:[],skill,mode:'checked'})
  const first=await f.run()
  assert.deepEqual(first.coverage.checked,seq(1,41))
  assert.equal(first.coverage.pending_count,62)
  again(f)
  const next=await f.run()
  assert.deepEqual(next.coverage.checked,seq(42,89))
  assert.equal(next.coverage.previously_checked_count,41)
  assert.equal(next.coverage.resumed_after,41)
  assert.equal(next.coverage.pending_count,14)
  assert.deepEqual(await f.run(),next)
  again(f,f.msg.content[0].text)
  const tail=await f.run()
  assert.equal(tail.status,'read_only')
  assert.deepEqual(tail.coverage.checked,seq(90,103))
  assert.equal(tail.coverage.previously_checked_count,89)
  assert.equal(tail.coverage.pending_count,0)
})

test('a non-continuation, a changed request, a changed Main or a different edition starts from the first eligible chapter',async t=>{
  for(const change of ['normal','wording','main','edition','book','interrupted','pending','unverified','owner']){
    const f=setup(t,{size:60,mode:change==='unverified'?'plain':'checked'})
    const first=await f.run()
    assert.equal(first.coverage.pending_count,12,change)
    again(f,(change==='normal'?'':'继续')+f.msg.content[0].text+(change==='wording'?'，查清来源':''))
    if(change==='main')f.head.revision++
    if(change==='edition')f.db.exec("INSERT INTO document_versions VALUES (999,1,'accepted','沈枝见林澈掌中火光。'); UPDATE documents SET active_version_id=999 WHERE id=1")
    if(change==='edition')f.proofs[0].version_id=999
    if(change==='book')f.db.exec("UPDATE project_meta SET value='another'")
    if(change==='interrupted')f.tasks.set('failure',{id:'failure',status:'interrupted'})
    if(change==='pending')f.tasks.get('m5').status='running'
    // Legacy single-reader histories have no independently verified cursor.
    if(change==='unverified')f.tasks.get('m1').series_cursor=undefined
    if(change==='owner')f.tasks.clear()
    const next=await f.run()
    if(change==='edition')assert.equal(next.coverage.checked_count,0,change)
    else assert.equal(next.coverage.checked[0],1,change)
    assert.equal(next.coverage.previously_checked_count,undefined,change)
  }
})

for(const mode of ['empty','written','unwritten'])test('write continuation requires verified terminal outcomes: '+mode,async t=>{
  const f=setup(t,{size:58,evidence:[],mode})
  f.msg.content[0].text+='，更新到人物档案。'
  const first=await f.run(true)
  assert.equal(first.status,'partial',first.issue)
  assert.equal(first.coverage.pending_count,17,first.issue)
  if(mode==='written')assert.equal(first.count,6)
  if(mode==='empty')assert.ok(first.windows.every(w=>w.double_checked))
  again(f)
  const next=await f.run(true)
  if(mode==='unwritten'){
    assert.equal(next.coverage.checked[0],1)
    assert.equal(next.coverage.previously_checked_count,undefined)
    return
  }
  assert.equal(next.coverage.previously_checked_count,41,next.issue)
  assert.deepEqual(next.coverage.checked,seq(42,58))
  assert.equal(next.status,mode==='written'?'written':'no_change')
})

test('a continuation cannot borrow the previous write grant or its coverage',async t=>{
  const f=setup(t,{size:58,evidence:[],mode:'empty'})
  f.msg.content[0].text+='，更新到人物档案。'
  assert.equal((await f.run(true)).coverage.pending_count,17)
  again(f)
  assert.equal((await f.run(false)).coverage.checked[0],1)
  again(f,'继续梳理沈枝对林澈的认知。')
  await assert.rejects(f.run(true),/未明确要求/)
})

test('a same-version edit in an already checked passage blocks continuation even when both names still match',async t=>{
  const f=setup(t,{size:67,mode:'checked',evidence:[]})
  const first=await f.run()
  assert.equal(first.coverage.checked_count,41)
  f.db.exec("UPDATE document_versions SET content='沈枝发现林澈不会聚火。' WHERE document_id=7")
  again(f)
  await assert.rejects(f.run(),/上次核对的正文已变化/)
  assert.equal(f.sources.length,6)
})

for(const fault of ['none','concurrent','altered'])test('only a verified review stop can describe final stored writes: '+fault,async t=>{
  const f=setup(t,{size:23,evidence:[],mode:'review-stop'})
  f.msg.content[0].text+='，更新到人物档案。'
  const update=f.store.update
  f.store.update=(id,patch)=>{
    update(id,patch)
    if(patch.sync_receipt?.status!=='author')return
    if(fault==='concurrent')f.head.revision++
    if(fault==='altered')f.head.item.entries[0].structured={...f.head.item.entries[0].structured,conclusion:'以后才出现的判断'}
  }
  const result=await f.run(true)
  assert.equal(result.status,'partial')
  assert.equal(result.count,2)
  assert.equal(result.current,undefined)
  assert.equal(result.current_count,undefined)
  assert.equal(result.coverage.unresolved_count,2)
  assert.deepEqual(Object.keys(result).slice(0,2),['status','progress'])
  assert.match(result.progress,/仅部分完成.*核完 9 章.*待核 8 章.*未核对 6 章.*写操作 2 次/)
  assert.match(result.notice,/^请在开头说明本轮仅部分完成/)
  assert.deepEqual(result.coverage.review_chapters,seq(10,17))
  assert.deepEqual(result.coverage.pending,seq(18,23))
  assert.doesNotMatch(JSON.stringify(result),/以后才出现/)
  if(fault!=='none'){
    assert.equal(result.partial_head,undefined)
    assert.doesNotMatch(result.progress,/仍在档/)
    assert.match(result.issue,/其他任务|回读/)
    return
  }
  assert.deepEqual(result.partial_head,{stored_count:1,review_keys:['light']})
  assert.deepEqual(result.windows.flatMap(w=>w.written.map(r=>r.at_head)),['superseded','disputed'])
  assert.match(result.notice,/仍在档.*待核/)
  assert.match(result.progress,/仍在档 1 项，含待核旧项 1 项/)
  assert.ok([...f.tasks.values()].every(t=>!t.series_cursor))
  assert.deepEqual(await f.run(true),result)
  for(const task of f.tasks.values())for(const r of task.sync_receipt?.rounds??[])
    assert.ok(r.written.every(w=>!w.at_head),'per-window receipts are immutable')
})

test('prior pronouns keep only the same run’s short lead-in, never a new citation or a new grant',async t=>{
  const quote='“如她确有难处，让她来。我已接走林澈，她会随船。”'
  const body='不属于这段对话。\n沈枝替苏浅问话。\n船主看了看她。\n'+quote+'\n之后林澈才进来。'
  const example={contents:{1:body},evidence:[citation(1,4,quote)]}
  const f=setup(t,example)
  f.msg.content[0].text+='，更新到人物档案。'
  const receipt=await f.run(true)
  assert.equal(receipt.status,'no_change',receipt.issue)
  const src=f.sources[1]
  assert.ok(src.chapters[0].evidence_only)
  const preceding=['沈枝替苏浅问话。','船主看了看她。']
  assert.deepEqual(src.chapters[0].dialogue_before,{'4':preceding})
  assert.ok(!JSON.stringify(src).includes('不属于'))
  assert.ok(!JSON.stringify(src).includes('才进来'))
  assert.deepEqual(src.chapters[0].paragraphs,['','','',quote])
  assert.ok(verifySource(f.books,src))
  const plan=auditPlan(f.head,src)
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  for(const action of ['discover','review']){
    const req=syncRequest(options,{outline_action:action},src,plan)
    const data=JSON.parse(req.messages[0].content[0].text)
    assert.deepEqual(data.prior_dialogue,[{chapter:1,paragraph:4,before:preceding}])
    assert.ok(!Object.keys(data.passages).some(id=>id.startsWith('c1p')))
    assert.match(req.system,/prior_dialogue/)
    const other=syncRequest(options,{outline_action:action},src,{checks:[]})
    assert.ok(!other.messages[0].content[0].text.includes('苏浅'))
  }
  assert.throws(()=>syncScan({checks:[],revision:0},src,{previous:[],premise:{
    claim:'船主看到了她',method:'亲见',cite:'c1p3'}}),/passages/)
  f.db.prepare('UPDATE document_versions SET content=? WHERE document_id=1').run(body.replace('苏浅','他人'))
  assert.throws(()=>verifySource(f.books,src),/正文或故事资料已变化/)
  const readonly=setup(t,example)
  assert.equal((await readonly.run()).status,'read_only')
  assert.equal(readonly.sources[1].chapters[0].dialogue_before,undefined)
})

test('a prior remark never borrows lines across a scene or from a chapter outside this run',t=>{
  const f=setup(t)
  const quote='“他仍在船上吗？”'
  f.db.exec("UPDATE document_versions SET content='' WHERE document_id=1")
  const doc=f.db.prepare("INSERT INTO documents VALUES (?,'scene','accepted',?,?,'码头',1)")
  const version=f.db.prepare("INSERT INTO document_versions VALUES (?,?,'accepted',?)")
  doc.run(21,1,121);version.run(121,21,'绝不能跨场景。')
  doc.run(22,2,122);version.run(122,22,'船主问沈枝。'+'\n'+quote)
  const read=numbers=>prepareSource(f.books,'book',{brief:'梳理认知',chapters:[9],through_chapter:9,
    outline_target:{id:'shen',module:'core@2.state',subject:'林澈'}},
    {selection_id:'s1',window:1,revisited:[1],dialogue_chapters:numbers},undefined,[citation(22,2,quote)])
  const src=read([1])
  assert.ok(!JSON.stringify(src).includes('跨场景'))
  assert.deepEqual(src.chapters[0].dialogue_before,{'3':['船主问沈枝。']})
  assert.equal(read([]).chapters[0].dialogue_before,undefined)
  assert.ok(verifySource(f.books,src))
})

test('dialogue context yields to the document budget without truncating a quote or a chapter',t=>{
  const quote='“她能帮忙。”'
  const f=setup(t,{contents:{1:'沈枝问起林澈。\n'+'问'.repeat(440)+'\n'+quote}})
  const read=(numbers=[1])=>prepareSource(f.books,'book',{brief:'复核认知',chapters:[9],through_chapter:9,
    outline_target:{id:'shen',module:'core@2.state',subject:'林澈'}},
    {selection_id:'s1',window:1,revisited:[1],dialogue_chapters:numbers},undefined,[citation(1,3,quote)])
  assert.ok(read().chapters[0].dialogue_before)
  const update=f.db.prepare('UPDATE document_versions SET content=? WHERE document_id=?')
  const size=Buffer.byteLength(JSON.stringify(read([])))
  update.run('n'.repeat(119750-size),9)
  const full=read()
  assert.equal(full.chapters[0].dialogue_before,undefined)
  assert.equal(full.chapters[0].paragraphs[2],quote)
  assert.equal(full.chapters[1].paragraphs[0].length,119750-size)
  assert.ok(verifySource(f.books,full))
  update.run('短文。',9)
  update.run('沈枝问起林澈。\n'+'问'.repeat(481)+'\n'+quote,1)
  assert.equal(read().chapters[0].dialogue_before,undefined)
  update.run('n'.repeat(120000),9)
  assert.throws(()=>read(),/上下文超过/)
})

test('interrupting a repair preserves the independently verified writes and only their current version',async t=>{
  const f=setup(t,{size:6,evidence:[],mode:'interrupted'})
  f.msg.content[0].text+='，更新到人物档案。'
  const result=await f.run(true)
  assert.equal(result.status,'partial',result.issue)
  assert.equal(result.count,1)
  assert.equal(result.revision,1)
  assert.equal(result.windows[0].status,'interrupted')
  assert.equal(result.windows[0].written[0].at_head,'stored')
  assert.equal(result.coverage.finding_count,1)
  assert.deepEqual(result.partial_head,{stored_count:1,review_keys:[]})
  assert.equal(result.current,undefined)
  assert.deepEqual(result.coverage.checked,[])
  assert.deepEqual(result.coverage.review_chapters,[1])
  assert.deepEqual(result.coverage.pending,[2,3,4,5,6])
  assert.deepEqual(await f.run(true),result)
  assert.equal(f.head.revision,1)
})

test('zero-write review of a disputed old belief preserves a checkpoint without creating a new head',async t=>{
  const f=setup(t,{size:18,evidence:[citation(1,1,'沈枝')],mode:'outdated'})
  f.head.item.entries[0].key='old'
  const before=structuredClone(f.head)
  f.msg.content[0].text+='，更新到人物档案。'
  const receipt=await f.run(true)
  assert.equal(receipt.status,'partial')
  assert.equal(receipt.revision,before.revision)
  assert.deepEqual(f.head,before)
  assert.equal(receipt.count,0)
  assert.deepEqual(receipt.partial_head,{stored_count:1,review_keys:['old']})
  assert.equal(receipt.current,undefined)
  assert.match(receipt.notice,/未写入.*仍在档.*待核/)
  assert.match(receipt.progress,/写操作 0 次.*仍在档 1 项/)
  assert.deepEqual(receipt.coverage.review_chapters,[1])
  assert.deepEqual(receipt.coverage.pending,seq(2,18))
  const records=[...f.tasks.values()].filter(t=>t.series_receipt)
  assert.equal(records.length,1)
  assert.ok(!records[0].series_cursor)
  const n=f.tasks.size
  assert.deepEqual(await f.run(true),receipt)
  assert.equal(f.tasks.size,n)
})

test('an unrelated unresolved key on an empty dossier is not a stored belief or a review marker',async t=>{
  const f=setup(t,{size:18,evidence:[],mode:'outdated'})
  f.msg.content[0].text+='，更新到人物档案。'
  const receipt=await f.run(true)
  assert.equal(receipt.status,'partial')
  assert.equal(receipt.count,0)
  assert.equal(receipt.partial_head,undefined)
  assert.equal(receipt.current,undefined)
  assert.equal([...f.tasks.values()].filter(t=>t.series_receipt).length,0)
})

function addSubjects(f,ids){
  const [holder]=f.books.narrativeRecordsAt()
  f.books.narrativeRecordsAt=()=>[holder,...ids.map(id=>({...holder,id,
    payload:{name:'林澈',entity_kind:'character'}}))]
}
test('a shared name stays a textual belief, with no silent links or directory identifiers in the receipt',async t=>{
  const f=setup(t,{size:4,evidence:[prior[0]],mode:'empty'})
  const ids=['id-lin-one','id-lin-two']
  addSubjects(f,ids)
  f.msg.content[0].text+='，更新到人物档案。'
  const before=structuredClone(f.head)
  const receipt=await f.run(true)
  assert.equal(receipt.status,'no_change',receipt.issue)
  assert.deepEqual(f.head,before)
  assert.equal(receipt.coverage.subject_ambiguous,true)
  assert.match(receipt.notice,/同名.*不.*绑定/)
  for(const id of ids)assert.ok(!JSON.stringify(receipt).includes(id))
})

test('a text match cannot revise a belief explicitly linked to a different or ambiguous person',async t=>{
  for(const ids of [['linked-id'],['other-id'],['linked-id','same-name'],[]]){
    const f=setup(t,{size:4,evidence:[prior[0]],mode:'empty'})
    addSubjects(f,ids)
    f.head.item.entries[0].target_id='linked-id'
    const before=structuredClone(f.head)
    f.msg.content[0].text+='，更新到人物档案。'
    const receipt=await f.run(true)
    if(ids.length===1&&ids[0]==='linked-id'){
      assert.equal(receipt.status,'no_change',receipt.issue)
      assert.equal(receipt.coverage.subject_ambiguous,undefined)
      assert.equal(f.tasks.size,2)
    }else{
      assert.equal(receipt.status,'partial')
      assert.match(receipt.issue,/对象.*人物/)
      assert.equal(receipt.current,undefined)
      assert.equal(f.tasks.size,0)
    }
    assert.equal(receipt.count,0)
    assert.deepEqual(f.head,before)
    assert.doesNotMatch(JSON.stringify(receipt),/linked-id|other-id|same-name/)
  }
})

test('a skill trajectory can preserve an earlier stage without spending an extra window',async t=>{
  const content={1:'沈枝抬头。',2:'夜深了。',3:'沈枝转身。',11:'风起。'}
  const f=setup(t,{size:15,skill:true,evidence:[],contents:content})
  f.msg.content[0].text+='变化'
  const lookup=f.lookup()
  const result=await f.run()
  assert.equal(result.status,'read_only',result.issue)
  assert.deepEqual(result.windows.map(w=>w.read),[[1,3,4],seq(5,10),seq(12,15)])
  assert.deepEqual(result.coverage.checked,lookup.positions)
  assert.equal(result.coverage.named_chapters,13)
  assert.equal(result.coverage.co_mentions,11)
  assert.match(result.notice,/检索候选共 13 章.*11 章同时命中能力检索词/)
  assert.equal(result.coverage.pending_count,0)
  const ordinary=setup(t,{size:15,skill:true,evidence:[],contents:content})
  assert.deepEqual((await ordinary.run()).windows.map(w=>w.read),[[1,3,4],[...seq(5,10),12,13],[14,15]])
})

test('skill reading boundaries cannot create another window, move past a prior horizon, or starve a side of signals',()=>{
  const request={outline_target:{skill:'辨潮'},brief:'梳理辨潮能力的变化'}
  const full=[...seq(1,6),...seq(20,24)]
  const selection={...request,co_chapters:full}
  for(const [change,anchors,index] of [[{},[],0],[{},[],5],[{},[7],1],[{co_chapters:[21,22]},[],1],
    [{brief:'核对当前能力'},[],2],[{outline_target:{subject:'海图'}},[],1]]){
    assert.deepEqual(selectWindow({...selection,...change},anchors,full,false,index),full.slice(0,8))
  }
  for(let n=1;n<51;n++)for(let k=1;k<n;k++){
    const all=seq(1,n).map(i=>i<=k?i:i+20)
    const selected=selectWindow({...request,co_chapters:all},[],all,false,1)
    assert.deepEqual(selected,all.slice(0,selected.length))
    assert.ok(selected.length>0&&selected.length<=8)
    assert.equal(1+Math.ceil((n-selected.length)/8),Math.ceil(n/8))
    if(n<=8||n>=16)assert.equal(selected.length,Math.min(8,n))
  }
})

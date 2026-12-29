import test from 'node:test'
import assert from 'node:assert/strict'
import {projectNarrative,continuationImpact} from '../src/narrative-context.js'
import {prepareContinuation} from '../src/planning-context.js'
import {planningBasis,planningSource,verifySource} from '../src/context.js'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {readNarrativeRecords} from '../../lg-books/src/story-data/queries.js'
import {continuationFocus} from '../../lg-storydata/src/continuation-references.js'
import {continuationTarget} from '../src/chapter-selection.js'

const rows=Array.from({length:100},(_,i)=>({id:i+1,version_id:100+i+1,bytes:30}))
test('latest slot requires a positive continuation request and no narrower reading boundary',()=>{
  for(const request of ['接着本书最新一章，规划后续剧情','从最后一章之后规划剧情']){
    assert.equal(continuationTarget(request,null,()=>100),100)
  }
  for(const request of ['只按章卡，接着最新一章，规划剧情','不要读正文，接着最新一章，规划剧情','“从最后一章之后规划”','接着最新一章，参考第9章']){
    assert.equal(continuationTarget(request,null,()=>assert.fail('无授权定位')),null)
  }
})
test('only explicit confirmed author plans may lack evidence, and remain intentions',()=>{
  const plan={...idea,approval:'confirmed',basis:'author',evidence:[]}
  const v=projectNarrative([plan,{...plan,id:'proposal',approval:'candidate'},{...plan,id:'ghost',type:'event'}],rows,[])
  assert.deepEqual(v.records.map(r=>[r.id,r.layer,r.chapters]),[['idea','author',[]]])
})
const recent=[{number:98,paragraphs:['阿芙用半枚铜铃抵住门。']}]
function r(id,type,n,payload,extra={}){
  return {id,type,payload,approval:'confirmed',revision:id+'-v1',freshness:'current',related_changed:[],
    evidence:[{document_id:n,version_id:100+n,paragraph:2}],...extra}
}
const person=r('af','entity',1,{entity_kind:'character',name:'阿芙'})
const early=r('house','state',1,{subject:'af',facet:'住处',value:'桥北'})
const late=r('dock','state',51,{subject:'af',facet:'住处',value:'渔港',previous_record:'house'})
const event=r('father','event',4,{actors:['af'],action:'父亲渡河',outcome:'仍活着'})
const belief=r('belief','knowledge',5,{holder:'af',proposition:'父亲已死',stance:'believes'})
const seen=r('glimpse','revelation',7,{presentation:'hint',proposition:'水上有人影。'})
const idea=r('idea','plan',8,{level:'arc',objective:'推迟相认'},{approval:'candidate'})
const clue=r('bell','thread',2,{progress:'open',thread_kind:'foreshadowing',question:'谁收着另外半枚铜铃？',setup_records:['father']},{dependencies:['father']})

test('the four perspectives coexist without upgrading beliefs, reader hints, earlier states or proposed plans',()=>{
  const a=projectNarrative([person,early,late,event,belief,seen,idea],rows,recent)
  const get=id=>a.records.find(e=>e.id===id)
  assert.equal(get('house').validity,'superseded')
  assert.equal(get('dock').validity,'last_observed')
  assert.equal(get('father').layer,'world')
  assert.equal(get('belief').layer,'character')
  assert.equal(get('belief').stance,'believes')
  assert.equal(get('glimpse').layer,'reader')
  assert.equal(get('glimpse').presentation,'hint')
  assert.equal(get('idea').layer,'author')
  assert.equal(get('idea').approval,'candidate')
  const b=projectNarrative([person,{...early,story_time:{kind:'all'}},{...late,approval:'candidate'}],rows,recent)
  assert.equal(b.records.find(e=>e.id==='house').validity,'all')
  assert.equal(b.records.find(e=>e.id==='dock').validity,'last_observed')
})
test('a candidate chain prefers its latest report without confirming it or retiring an approved parent',()=>{
  const first={...early,approval:'candidate',payload:{...early.payload,value:'阿芙用半枚铜铃抵住门。'}}
  const next={...late,approval:'candidate',dependencies:['house']}
  const current=r('move','state',61,{...late.payload,value:'渡口',previous_record:'dock'},{approval:'candidate',dependencies:['dock']})
  const where=(...records)=>projectNarrative([person,...records],rows,recent).records
  assert.deepEqual(where(first,next,current).map(e=>[e.id,e.approval,e.validity]),[
    ['move','candidate','last_observed'],['dock','candidate','prior_candidate'],['house','candidate','prior_candidate']])
  const busy=Array.from({length:9},(_,i)=>r('busy'+i,'state',75+i,{subject:'af',facet:'任务'+i,value:'未办完'}))
  // Even when more than ten newer independent points compete, the new
  // report should benefit from its predecessor matching the recent prose.
  const crowded=where(current,next,first,...busy,r('extra','state',93,{subject:'af',facet:'天气',value:'风大'}))
  assert.equal(crowded[0].id,'move')
  assert.ok(!crowded.some(e=>['house','dock'].includes(e.id)))
  const chosen=where(first,current,next,...busy)
  assert.ok(chosen.some(e=>e.id==='move'&&e.previous==='dock'))
  assert.ok(!chosen.some(e=>['house','dock'].includes(e.id)))
  assert.equal(where(first,{...next,freshness:'stale'},current)[0].validity,'last_observed')
  assert.equal(where(first,{...next,payload:{...next.payload,facet:'衣着'}}).find(e=>e.id==='house').validity,'last_observed')
  assert.equal(where(early,next).find(e=>e.id==='house').validity,'last_observed')
})

test('long and cyclic candidate histories terminate without choosing one branch as confirmed',()=>{
  const chain=Array.from({length:2048},(_,i)=>r('q'+i,'state',1,{subject:'af',facet:'住处',
    value:i?'新住处':'阿芙用半枚铜铃抵住门。',...i&&{previous_record:'q'+(i-1)}},{approval:'candidate'}))
  const fork={...chain.at(-1),id:'other'}
  const view=projectNarrative([person,fork,...chain.toReversed()],rows,recent)
  assert.deepEqual(view.records.slice(0,2).map(r=>r.id),['other','q2047'])
  assert.ok(view.records.every(r=>r.approval==='candidate'&&r.validity!=='superseded'))
  chain[0].payload.previous_record='q2047'
  const cycle=projectNarrative([person,...chain.toReversed()],rows,recent)
  assert.equal(cycle.records.length,10)
  assert.ok(cycle.records.every(r=>r.validity==='prior_candidate'))
})

test('a candidate belief needs the same holder and topic plus an explicit active link',()=>{
  const first={...belief,approval:'candidate',payload:{...belief.payload,topic:'生死'}}
  const next={...first,id:'new',payload:{...first.payload,previous_record:'belief',proposition:'父亲还活着'}}
  const before=patch=>projectNarrative([person,first,{...next,payload:{...next.payload,...patch}}],rows,recent)
    .records.find(e=>e.id==='belief').validity
  assert.equal(before({}),'prior_candidate')
  for(const patch of [{topic:'去向'},{holder:'other'},{topic:null},{previous_record:undefined}]){
    assert.equal(before(patch),'last_observed')
  }
})

test('reviewed source points and named participants guide ranking, without granting new evidence or an unlinked inference',()=>{
  const bystander=r('po','entity',1,{entity_kind:'character',name:'阿婆'})
  const review={items:[{sources:[{chapter:4,scene:2,sceneParagraph:2}]}]}
  const sceneRows=rows.map(row=>row.id!==4?row:{...row,scenes:[{id:4001,bytes:30,version:104},{id:4002,bytes:30,version:105}]})
  const visit=(id,doc,version)=>({...event,id,evidence:[{document_id:doc,version_id:version,paragraph:2}]})
  const busy=Array.from({length:12},(_,i)=>r('e'+i,'event',90+i%10,{actors:['po'],action:'街上传来号声'}))
  const beliefs=Array.from({length:4},(_,i)=>r('k'+i,'knowledge',91+i,{holder:'po',proposition:'去处不明'}))
  const old={...belief,approval:'candidate'},newer=r('alive','knowledge',9,
    {holder:'af',topic:'生死',previous_record:'belief',proposition:'他仍在世'},{approval:'candidate'})
  const child={...newer,id:'elsewhere',payload:{...newer.payload,topic:'去向'}}
  const input=[person,bystander,...busy,...beliefs,visit('first',4001,104),visit('second',4002,105),
    {...old,payload:{...old.payload,topic:'生死'}},child,newer]
  const hints=people=>{
    assert.deepEqual(people.map(p=>p.id),['af','po'])
    return {named:['af'],reviewed:review}
  }
  const prose=[{number:98,paragraphs:['阿婆走来。']}]
  const selected=projectNarrative(input,sceneRows,prose,12288,hints)
  assert.equal(selected.records.find(r=>r.type==='event').id,'second')
  assert.ok(selected.records.some(r=>r.id==='alive'&&r.approval==='candidate'))
  assert.ok(!selected.records.some(r=>['belief','elsewhere'].includes(r.id)))
  const withHold=holder=>projectNarrative(input,sceneRows,prose,12288,people=>({
    ...hints(people),pending:[{holder,sources:[{chapter:9,paragraph:2}]}]
  })).records
  assert.ok(!withHold('af').some(r=>r.id==='alive'))
  assert.ok(withHold('po').some(r=>r.id==='alive'))
  const stale=projectNarrative(input.map(r=>r.id==='second'?{...r,freshness:'stale'}:r),sceneRows,prose,12288,hints)
  assert.ok(!stale.records.some(r=>r.id==='second'))
  assert.deepEqual(stale.receipt.find(r=>r.id==='first').origins,[[4,104,2,1]])
  assert.ok(selected.coverage.bytes<=12288)
})

test('an initial belief needs both a named holder and an explicit topic in a recent claim',()=>{
  const holder={...person,payload:{...person.payload,aliases:['阿福']}}
  const names=['沈枝','沈枝','沈枝玉','船夫'].map((name,i)=>r('actor'+i,'entity',1,
    {entity_kind:'character',name,aliases:i===0?['Lin']:[]}))
  const other=Array.from({length:4},(_,i)=>r('other'+i,'knowledge',10,{holder:'actor3',proposition:'出海了。'}))
  const item=r('first','knowledge',10,{holder:'af',topic:'去向',stance:'believes',proposition:'沈枝已经出海。',acquired_by:'experience'},
    {approval:'candidate',basis:'text'})
  const task='让阿福和沈枝谈话'
  const select=({brief=task,payload,patch,extra=[],pending=[],number=10}={})=>{
    const v=projectNarrative([holder,...names,...other,{...item,...patch,payload:{...item.payload,...payload}},...extra],
      rows,[{number,paragraphs:['船夫过来。']}],12288,(people,observations)=>{
        const hints=continuationFocus({brief,people,observations})
        if(brief===task)assert.deepEqual(hints.named,['af']) // namesakes remain unresolved
        return {...hints,pending}
      })
    assert.equal(v.records.length,4)
    assert.doesNotMatch(JSON.stringify(v.records),/observations|topical|aliases/)
    return v.records[0]
  }
  const first=select()
  assert.deepEqual([first.id,first.layer,first.stance,first.approval,first.validity],
    ['first','character','believes','candidate','last_observed'])
  for(const skip of [
    {brief:'阿福出海'},{brief:'沈枝出海'},{brief:'让阿福和沈枝玉谈话'},{brief:'让阿福和沈枝·小舟谈话'},
    {brief:'阿福和阿芙',payload:{proposition:'阿芙出海。'}},{payload:{proposition:'沈枝玉已经出海。'}},
    {brief:'阿福和 Lin',payload:{proposition:'Linda has left.'}},{payload:{proposition:'过路人已经出海。'}},
    {number:12},{patch:{basis:'inference'}},{patch:{freshness:'stale'}},{payload:{acquired_by:'told'}},
    {payload:{topic:null}},{payload:{previous_record:'missing'}},{patch:{evidence:[{document_id:10,paragraph:2}]}},
    {pending:[{holder:'af',sources:[{chapter:10,paragraph:2}]}]}
  ])assert.notEqual(select(skip).id,'first',JSON.stringify(skip))
  const next={...item,id:'second',payload:{...item.payload,previous_record:'first',proposition:'她仍在岸边。'}}
  assert.equal(select({extra:[next]}).id,'second')
  assert.equal(select({extra:[belief]}).id,'belief')
  assert.equal(select({pending:[{holder:'actor3',sources:[{chapter:10,paragraph:2}]}]}).id,'first')
})

test('a distant related setup wins a crowded slot without treating planned payoff as fact or leaking future evidence',()=>{
  const other=Array.from({length:23},(_,i)=>r('o'+i,'thread',70+i,{thread_kind:'foreshadowing',question:'下一班车去哪里？',progress:'open'}))
  const v=projectNarrative([...other,person,clue,event,
    r('future','event',101,{action:'未授权后文'}),{...idea,id:'back',dependencies:['future']},
    {...seen,id:'old',freshness:'stale'},{...idea,id:'indirect',dependencies:['back']},
    {...idea,id:'changed',dependencies:['old']},{...idea,id:'wrong',evidence:[{document_id:2,version_id:1}]}],rows,recent)
  assert.equal(v.records.find(r=>r.type==='thread').id,'bell')
  assert.equal(v.coverage.threads,10)
  assert.equal(v.coverage.omitted,14)
  for(const id of ['future','back','old','indirect','changed','wrong'])assert.ok(!v.records.some(r=>r.id===id))
  const tight=projectNarrative(other,rows,recent,512)
  assert.ok(tight.coverage.omitted>0&&tight.records.length>0)
  assert.equal(tight.coverage.bytes,Buffer.byteLength(JSON.stringify(tight.records)))
  assert.ok(tight.coverage.bytes<=512)
  assert.throws(()=>projectNarrative([],rows,recent,0))
})
test('non-displayed dependencies are versioned, stale chains close, valid cycles terminate',()=>{
  const root={...person,dependencies:['father']},linked={...event,dependencies:['af']}
  const build=person=>projectNarrative([clue,linked,person],rows,recent)
  const before=build(root),after=build({...root,revision:'changed'})
  assert.deepEqual(before.records,after.records)
  const snapshot=a=>({contextReceipt:a.receipt,chapters:[]})
  assert.deepEqual(continuationImpact(snapshot(before),snapshot(after)).records.sort(),['bell','father'])
  assert.deepEqual(build({...root,freshness:'stale'}).records,[])
})
test('continuation revalidates the admitted graph and holds private receipts out of the Main prompt',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT,state TEXT DEFAULT 'accepted')")
  for(const row of rows){
    db.prepare("INSERT INTO documents VALUES(?,'chapter','draft',?,?,?)").run(row.id,row.id,row.version_id,'章')
    db.prepare('INSERT INTO document_versions(id,document_id,content) VALUES(?,?,?)').run(row.version_id,row.id,row.id===100?'':'渡口')
  }
  let root=person
  const book={id:'b',path:'/test'},chat={read:()=>({revision:2})}
  const books={list:()=>[book],readState:(_,fn)=>fn(db),narrativeRecordsAt:(_p,n)=>{
    assert.equal(n,100)
    return [root,{...event,dependencies:['af']},clue]
  }}
  const continuation=prepareContinuation(books,book,100,chat)
  const source=planningSource(books,book,'m',{brief:'规划100章之后',revision:2,chapters:[],steps:[],board:{},contract:{checks:[]},continuation})
  assert.ok(source.contextReceipt.length)
  assert.ok(!Object.hasOwn(planningBasis(source,{evidence:[]}),'contextReceipt'))
  assert.equal(verifySource(books,source,chat),true)
  root={...root,revision:'next'}
  assert.throws(()=>verifySource(books,source,chat),/第 2、4 章.*第 1 章前置依据/)
  root=person
  db.exec("UPDATE documents SET active_version_id=999 WHERE id=1")
  assert.throws(()=>verifySource(books,source,chat),/已变化/)
})

test('a million Han characters: bounded prose window, remote provenance and no future manuscript',t=>{
  const path=mkdtempSync(join(tmpdir(),'lg-long-context-'))
  createStoryFixture(path)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  t.after(()=>db.close())
  const prose='林澈在潮声里重新系上灯罩。'.repeat(90)
  assert.ok(prose.match(/\p{Script=Han}/gu).length*999>1_000_000)
  const insert=db.prepare("INSERT INTO documents(id,kind,slug,title,state,sequence,active_version_id,created_at,updated_at) VALUES (?,'chapter',?,?,'accepted',?,?,'now','now')")
  const version=db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (?,?,?,'accepted',?,'synthetic','now')")
  db.exec('BEGIN')
  for(let n=4;n<=1004;n++){
    const id=n+100
    insert.run(id,'chapter-'+n,'第'+n+'章',id,id)
    version.run(id,id,1,n===1004?'FUTURE_SENTINEL':n===1003?'':prose+'第'+n+'处。')
  }
  db.exec('COMMIT')
  const book={id:'test-book',path},chat={read:()=>({revision:1})}
  const books={list:()=>[book],readState:(_path,fn)=>fn(db),narrativeRecordsAt:readNarrativeRecords}
  const continuation=prepareContinuation(books,book,1003)
  const source=planningSource(books,book,'m',{brief:'规划第1003章之后',revision:1,chapters:[],
    steps:[],board:{},contract:{checks:[]},continuation})
  const member=planningBasis(source,{evidence:[]})
  assert.deepEqual(member.chapters.map(c=>c.number),[1000,1001,1002])
  assert.deepEqual(member.narrative.missing,[1003])
  assert.equal(member.narrative.anchorAvailable,false)
  assert.ok(member.records.some(r=>r.chapters.includes(1)))
  assert.doesNotMatch(JSON.stringify(member),/FUTURE_SENTINEL|contextReceipt/)
  assert.equal(verifySource(books,source,chat),true)
  version.run(2000,1,3,'改变第一章正文。')
  db.exec('UPDATE documents SET active_version_id=2000 WHERE id=1')
  assert.throws(()=>verifySource(books,source,chat),/已变化/)
})

test('author continuation shares only a current reviewed reference and rechecks it before handoff',async()=>{
  const {createOutline}=await import('../../lg-storydata/src/service.js')
  const {accessState}=await import('../../lg-books/src/state.js')
  const path=mkdtempSync(join(tmpdir(),'lg-plan-main-'))
  const {records}=createStoryFixture(path)
  const book={id:'test-book',path},chat={read:()=>({revision:1})}
  const books={list:()=>[book],readState:(p,fn)=>accessState(p,false,fn),changeState:(p,fn)=>accessState(p,true,fn),narrativeRecordsAt:readNarrativeRecords}
  const storyData=createOutline(books)
  const brief='从第3章之后规划灯塔与渡口的下一场戏。'
  const select=(after=3,request=brief)=>prepareContinuation(books,book,after,chat,{storyData,brief:request})
  const evidence=records.find(r=>r.record.id==='knowledge:death').record.evidence
  function register(text,expected_revision){
    const {token}=storyData.propose(path,{schema:'lg.outline.change.v1',book_id:book.id,beat:'得知消息',
      changes:[{id:'person:lin',section:'people',module:'core@2.state',title:'林澈',basis:'inference',text:'一段内部记录',expected_revision,
        links:[],evidence,operations:[{key:'father',sources:[1],...expected_revision?
          {op:'update',structured:{conclusion:text}}:{op:'create',facet:'knowledge',
            structured:{target:'父亲',topic:'父亲生死',stance:'相信',method:'未知',conclusion:text}}}]}]},'proposer')
    const {review_items}=storyData.inspect(path,token)
    storyData.review(path,token,{items:review_items.map(({ref})=>({ref,decision:'approved',reason:'独审内部备注'}))},'independent')
    storyData.commit(path,token)
  }
  const before=select()
  assert.equal(before.reviewed,undefined)
  register('父亲已经死亡。',0)
  const continuation=select()
  const source=planningSource(books,book,'owner',{brief,revision:1,chapters:[],board:{},steps:[],contract:{checks:[]},continuation})
  const packet=planningBasis(source,{evidence:[]})
  assert.deepEqual(packet.chapters,planningBasis({...source,reviewed:undefined},{evidence:[]}).chapters)
  assert.deepEqual(packet.records,before.records)
  assert.deepEqual(packet.reviewed.map(r=>r.kind),['knowledge'])
  assert.equal(packet.reviewed[0].value.stance,'相信')
  assert.match(packet.notice,/独立审查/)
  assert.doesNotMatch(JSON.stringify(packet),/独审内部备注|一段内部记录|contextReceipt|main:[a-f0-9]{64}/)
  assert.equal(select(1,'规划第1章之后的故事').reviewed,undefined)
  assert.equal(select(3,'只读第三章，规划第3章之后的故事').reviewed,undefined)
  assert.equal(select(3,'接着最后一章，从林澈视角规划').reviewed,undefined)
  for(const excluded of ['别加入林澈的资料','排除人物主档','请勿附带 Main','档案这次不用',
    '不考虑现有的人物档案','把林澈的档案放一边','别从资料里找','主档无须带上']){
    assert.equal(select(3,'规划第3章之后的情节，'+excluded+'。').reviewed,undefined,excluded)
  }
  assert.equal(verifySource(books,source,chat,1,storyData),true)
  assert.throws(()=>verifySource(books,source,chat),/已变化/)
  register('林澈认定父亲已经死去。',1)
  assert.throws(()=>verifySource(books,source,chat,1,storyData),/第 1 章/)
  assert.equal(select().reviewed[0].value.conclusion,'林澈认定父亲已经死去。')
})

test('a nearly full planning packet preserves original chapters and scope before optional references',()=>{
  const args={brief:'规划第1章之后',chapters:[],steps:[],revision:1,board:{},contract:{checks:[]}}
  const continuation={through_chapter:1,chapters:[{number:1,paragraphs:['这句原文必须保留。']}],records:[],
    contextReceipt:[],narrative:{after:1}}
  const plan=data=>planningSource({}, {id:'b',path:'/book'},'owner',{...args,continuation:data})
  args.board.pad='a'.repeat(118900-Buffer.byteLength(JSON.stringify(plan(continuation))))
  const source=plan({...continuation,reviewed:[{kind:'plot',text:'一'.repeat(1024)}],
    contextReceipt:[{id:'main:internal',reviewed:true}]})
  assert.equal(source.reviewed,undefined)
  assert.deepEqual(source.contextReceipt,[])
  assert.deepEqual(source.chapters,continuation.chapters)
  assert.equal(source.plan.board.pad,args.board.pad)
})

test('reviewed scene summaries keep local positions beside chapter-level planning text',async t=>{
  const {createBook}=await import('../../lg-books/tests/fixture.mjs')
  const {createOutline}=await import('../../lg-storydata/src/service.js')
  const {digest}=await import('../../lg-books/src/story-data/validate.js')
  const path=mkdtempSync(join(tmpdir(),'lg-plan-scenes-'))
  const {db,document}=createBook(path)
  t.after(()=>db.close())
  const text='一阵风吹灭了桥头的灯。'
  document(10,'scene','桥头',text,'accepted',3)
  const book={path,id:'test-book'},books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db)}
  const storyData=createOutline(books)
  const {token}=storyData.propose(path,{schema:'lg.outline.change.v1',book_id:book.id,beat:'过桥',changes:[
    {id:'event:wind',section:'plot',module:'core@1.summary',title:'遇风',basis:'text',text:'桥灯熄灭。',expected_revision:0,
     links:[],evidence:[{document_id:10,version_id:10,paragraph:1,quote:text,sha256:digest(text)}]}]},'writer')
  storyData.review(path,token,{decision:'approved',reason:'已独立核对',
    plotReview:{focus:'桥灯熄灭',stage:'已发生',claim:1}},'reviewer')
  storyData.commit(path,token)
  const brief='规划第3章之后的内容。'
  const read=()=>prepareContinuation(books,book,3,null,{brief,storyData})
  const {reviewed,chapters}=read()
  assert.deepEqual(chapters.map(c=>c.number),[1,2])
  assert.equal(chapters[1].paragraphs[1],text)
  assert.deepEqual(reviewed?.[0]?.sources,[{chapter:2,scene:2,sceneParagraph:1}])
  const milestone={focus:'桥灯熄灭',stage:'已发生',at:{chapter:2,scene:2,sceneParagraph:1}}
  assert.deepEqual(reviewed[0].milestone,milestone)
  const packet=planningBasis(planningSource(books,book,'author',{brief,revision:1,chapters:[],
    board:{},steps:[],contract:{checks:[]},continuation:read()}),{evidence:[]})
  assert.deepEqual(packet.reviewed[0].milestone,milestone)
  assert.match(packet.notice,/milestone.*意图或指令/)
  assert.doesNotMatch(JSON.stringify(packet),/已独立核对|reviewer|plotReview|"claim":1/)
  db.exec('UPDATE documents SET sequence=1 WHERE id=10')
  assert.throws(()=>storyData.continuationReferences(path,{after:3,brief,chapters}),/变化/)
  assert.equal(read().reviewed[0].sources[0].scene,1)
  assert.equal(read().reviewed[0].milestone.at.scene,1)
  db.exec("UPDATE document_versions SET content='以本章为准。' WHERE id=3")
  assert.equal(read().reviewed,undefined)
})

test('private continuation names require current evidence, a version and admitted dependencies',()=>{
  const valid={...person,payload:{...person.payload,aliases:['小芙']}}
  const names=(...records)=>projectNarrative(records,rows,recent).identities
  assert.deepEqual(names(valid),[{id:'af',name:'阿芙',aliases:['小芙']}])
  for(const patch of [
    {dependencies:['gone']},{freshness:'stale'},{approval:'rejected'},{related_changed:['gone']},
    {evidence:[{document_id:1,version_id:103}]},{evidence:[{document_id:101,version_id:201}]},
    {evidence:[{document_id:1,paragraph:1}]}
  ])assert.deepEqual(names({...valid,...patch}),[])
})

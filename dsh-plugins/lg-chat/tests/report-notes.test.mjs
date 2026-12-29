import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {apply} from '../index.js'
import {createBoardStore} from '../src/store.js'
import {workFeed} from '../src/activity.js'
import {emptyBoard} from '../src/board.js'
import {stageBatch} from '../src/planning-batches.js'
import {projectPlots} from '../src/plot-synopsis.js'
import {completeAudit,auditReceipt,requestedAudit} from '../src/chapter-audit.js'
import {checkedConflicts} from '../src/story-continuity.js'
import {draftComparison} from '../src/plan-review.js'
import {restoreWork,savedWork,unfinishedChoice} from '../src/planning-handoff.js'

const prior='甲听到传言，带着信离开'
const passage='乙收到甲离开的回报，令人从传闻中拣出事实'
const risk={earlier:6,prior,chapter:8,passage,reason:'谁把这件事传给了收信人？'}
const note={earlier:6,prior,chapter:8,passage}
function draft(first=prior+'。',last=passage+'。'){
  const rows=[first,'夜色降临。',last].map((note,i)=>({number:i+6,title:'场'+i,note}))
  const board={beats:[{chapters:rows}]}
  const work={candidate:{task_id:'p',source:{fingerprint:'v1'},basis:{}},contract:{checks:[]},
    pending:{id:'v',revision:1,board}}
  const coverage=rows.map(({number,note})=>({chapter:number,passage:note,check:'对照这段行动的上下文。'}))
  const submit=(conflicts,items=coverage)=>completeAudit(work,{candidateId:'v',coverage:items,conflicts})
  return {work,rows,board,coverage,submit}
}

test('a cited receipt yields a private reading note, never a finding, answer or proof',()=>{
  const {work,rows,board,submit}=draft()
  assert.deepEqual(checkedConflicts([risk],rows),[])
  assert.equal(submit().audited.reportNotes,undefined)
  const {audited,complete}=submit([risk,{...risk,passage:'收到甲离开的回报'}])
  assert.deepEqual(audited.reportNotes,[note])
  assert.deepEqual(complete.conflicts,[])
  assert.deepEqual(audited.evidence,[])
  assert.equal(draftComparison(work,board,true),undefined)
  assert.doesNotMatch(JSON.stringify([complete,auditReceipt(work,audited,[])]),/reportNotes|谁把/)
})

test('a receipt must be actually narrated, not spoken, suggested, denied or clipped',()=>{
  for(const last of ['据说，'+passage,'若天气放晴，'+passage,'证人转述，'+passage,
    '她说：“有人来了。'+passage+'。”','乙没有收到甲离开的回报','乙也许收到甲离开的回报',
    '乙收到甲离开的回报吗？','乙收到甲离开的回报？','乙收到甲离开的回报，只是传闻','乙收到甲离开的回报。乙收到甲离开的回报。']){
    const {submit}=draft(undefined,last)
    assert.equal(submit([{...risk,passage:'收到甲离开的回报'}]).audited.reportNotes,undefined,last)
  }
  const {submit}=draft()
  for(const fields of [{passage:'从传闻中拣出事实'},{prior:'传言'},{reason:'这个时间发生的事情合理吗？'}])
    assert.equal(submit([{...risk,...fields}]).audited.reportNotes,undefined)
  for(const other of ['乙收到丙登船的回报','乙收到丙离开的回报','乙明天才会收到甲离开的回报','乙收到甲离开的回报，据说如此'])
    assert.equal(draft(undefined,other).submit([{...risk,passage:other}]).audited.reportNotes,undefined)
})

test('the action and its surrounding reports retain the two distinct card sources',()=>{
  const earlier='一位自称药师的访客乘船离港'
  const later='镇守接获访客离港的密报，尚未核实'
  const {submit}=draft(earlier+'。',later+'。')
  const {audited}=submit([{...risk,prior:'访客乘船离港',passage:'接获访客离港的密报'}])
  assert.deepEqual(audited.reportNotes,[{...note,prior:earlier,passage:later}])
})

test('misquotes and forged fields fail as before, a source paragraph never becomes a card',()=>{
  for(const fields of [{prior:'错引前章'},{passage:'错引后章'},{earlier:9},{approved:true},{reportNotes:[risk]}]){
    const {submit}=draft()
    assert.throws(()=>submit([risk,{...risk,...fields}]),/连续原句/)
    assert.equal(submit([]).audited.reportNotes,undefined)
  }
  const {work,submit}=draft()
  work.candidate.basis.chapters=[{number:1,paragraphs:[{paragraph:1,text:prior}]}]
  assert.equal(submit([{...risk,earlier:1,paragraph:1}]).audited.reportNotes,undefined)
})

test('same-draft repairs preserve the note once. A changed card or source invalidates it',()=>{
  const {work,coverage,submit}=draft()
  assert.deepEqual(submit([risk],coverage.with(1,{...coverage[1],passage:'误抄'})).retry.numbers,[7])
  const restore=()=>restoreWork(JSON.parse(JSON.stringify({work:savedWork(work)})),1,2,'resume')
  for(const conflicts of [undefined,[risk]]){
    const r=completeAudit(restore(),{candidateId:'v',coverage:[coverage[1]],conflicts})
    assert.deepEqual(r.audited.reportNotes,[note])
    assert.deepEqual(r.complete.conflicts,[])
  }
  for(const change of [w=>w.pending.board.beats[0].chapters[1].note+='信使报讯。',
    w=>w.pending.id='next',w=>w.pending.revision++,w=>w.pending.reportNotes.items[0].passage='伪造',
    w=>w.pending.board.beats[0].chapters[2].note+='后来撤销了消息。',w=>w.candidate.source.fingerprint='v2']){
    const w=restore()
    change(w)
    const scope=requestedAudit(w)
    const r=completeAudit(w,{candidateId:w.pending.id,coverage:coverage.filter(c=>scope.numbers.includes(c.chapter))})
    assert.equal(r.audited.reportNotes,undefined)
  }
})

test('a separate decision on the same draft retains the earlier report, without approving it',()=>{
  const {work,rows,board,coverage}=draft()
  for(let i=9;i<=13;i++){
    rows.push({number:i,title:'过桥',note:'行人过桥。'})
    coverage.push({chapter:i,passage:'行人过桥',check:'桥梁尚能通行。'})
  }
  Object.assign(board.beats[0],{id:'path',title:'夜行',note:''})
  work.pending.board=projectPlots(board)
  const first=completeAudit(work,{candidateId:'v',conflicts:[risk],coverage})
  const issue={version:'bridge',earlier:11,chapter:12}
  work.audit=auditReceipt(work,first.audited,[issue])
  work.decisions=[{answer:'按此调整继续',versions:['bridge'],changes:[issue]}]
  work.pending.id='v2'
  work.pending.revision++
  const scope=requestedAudit(work)
  assert.equal(scope.mode,'delta')
  const again=completeAudit(work,{candidateId:'v2',coverage:coverage.filter(c=>scope.numbers.includes(c.chapter))})
  assert.deepEqual(again.audited.reportNotes,[note])
  assert.deepEqual(again.complete.conflicts,[])
  assert.deepEqual(work.audit.issues.map(i=>i.version),['bridge'])
})

test('a reading note cannot resolve an independent appearance point or open an author question',()=>{
  const {work,submit}=draft()
  work.candidate.basis.characterHistory=[{name:'乙',status:'missing',evidence:[
    {kind:'missing',chapter:2,paragraph:1,document_id:1,version_id:8,quote:'乙失踪了。'}]}]
  const {retry,deferred}=submit([risk])
  assert.deepEqual(retry.numbers,[8])
  assert.equal(deferred,undefined)
  assert.deepEqual(work.pending.proof.conflicts,[])
  assert.deepEqual(work.pending.proof.coverage.map(c=>c.chapter),[6,7])
})

test('a direct unqualified assertion still takes the original conflict path',()=>{
  const first='甲带着信离开',last='乙收到了甲离开的回报'
  const conflict={...risk,prior:first,passage:last}
  const {complete,audited}=draft(first,last).submit([conflict])
  assert.deepEqual(complete.conflicts,[conflict])
  assert.equal(audited.reportNotes,undefined)
})

test('two ordinary issues and a report on the same chapter pair stay independent',()=>{
  const {submit}=draft(prior+'。石桥断裂。船已沉没。',passage+'。他们从石桥经过。乘船返航。')
  const hard=[{...risk,prior:'石桥断裂',passage:'从石桥经过',reason:'何时修好了桥？'},
    {...risk,prior:'船已沉没',passage:'乘船返航',reason:'是另一艘船吗？'}]
  const {complete,audited}=submit([...hard,risk])
  assert.deepEqual(complete.conflicts,hard)
  assert.deepEqual(audited.reportNotes,[note])
})

const transition={earlier:3,paragraph:1,chapter:8,
  prior:'今年情况变了，甲从乙那里听说，城主要把丙赶出城——这是新城主的意思：丙已不再是领主，须回城述职。',
  passage:'丙把甲带回的处死丙密令斥为来历不明的构陷',
  reason:'第3章只写甲听说撤领并须回城述职，未带密令；摘要称丁揭示，但5—7章卡无此段，8忽称其带回并据此交涉。'}
const transitionNote={earlier:3,paragraph:1,chapter:8,prior:transition.prior.slice(0,-1),passage:transition.passage}
function transitionDraft(c=transition,source=c.prior,later=c.passage+'。'){
  const d=draft('大雨将至。',later)
  d.work.candidate.basis.chapters=[{number:3,paragraphs:[{paragraph:1,text:source}]}]
  return d
}

test('a heard account is not a delivery, but a missing handoff remains visible as two citations',()=>{
  const {submit}=transitionDraft()
  const {audited,complete}=submit([transition,transition])
  assert.deepEqual(audited.reportNotes,[transitionNote])
  assert.deepEqual(complete.conflicts,[])
  assert.doesNotMatch(JSON.stringify(audited),/摘要称丁/)
  const second={...transition,prior:'许帆听说医馆改收现钱。',passage:'伙计核对许帆递交的赊账凭证',
    reason:'旧文仅提医馆改制，缺少交接过程。'}
  assert.equal(transitionDraft(second).submit([second]).audited.reportNotes[0].passage,second.passage)
  const direct={...transition,prior:'许帆拿着凭证出城。',passage:second.passage}
  assert.deepEqual(transitionDraft(direct).submit([direct]).complete.conflicts,[direct])
  const d=transitionDraft()
  assert.throws(()=>d.submit([{...transition,paragraph:2}]),/连续原句/)
  assert.throws(()=>d.submit([{...transition,passage:'错引'}]),/连续原句/)
})

test('a missing transition cannot borrow an actor, an action, or a conditional or retracted delivery',()=>{
  for(const fields of [
    {prior:'甲听说此事，已经带回相应文书。'},{passage:'丙审查乙带回的公文'},
    {passage:'甲没有带回文书'},{passage:'若甲带回文书，大家就能脱险'},{passage:'据说甲带回文书'},
    {passage:'丙准备请甲带回文书'},{passage:'甲带回文书吗？'},{reason:'旧文仅提甲听说这件事。'},
    {reason:'只写了交接场景，缺少对灯光的描写。'}]){
    const c={...transition,...fields}
    assert.equal(transitionDraft(c).submit([c]).audited.reportNotes,undefined,c.passage)
  }
  for(const later of ['她说：“'+transition.passage+'。”',transition.passage+'。原记录有误。','如果'+transition.passage+'，会怎样？']){
    assert.equal(transitionDraft(transition,transition.prior,later).submit([transition]).audited.reportNotes,undefined)
  }
  const laterHandoff=transition.prior+'后来甲亲自带回文书。'
  assert.equal(transitionDraft(transition,laterHandoff).submit([transition]).audited.reportNotes,undefined)
})

test('a manuscript handoff cannot survive a source revision during a partial review',()=>{
  const {work,coverage,submit}=transitionDraft()
  const attempt=submit([transition],coverage.with(1,{...coverage[1],passage:'误抄'}))
  assert.deepEqual(attempt.retry.numbers,[7])
  assert.deepEqual(work.pending.reportNotes.items,[transitionNote])
  work.candidate.source.fingerprint='v2'
  const scope=requestedAudit(work)
  const {audited}=submit([],coverage.filter(c=>scope.numbers.includes(c.chapter)))
  assert.equal(audited.reportNotes,undefined)
})

test('only the current author panel sees report notes, never lg_chat_read or the next edit',async t=>{
  await checkPanel(t,draft(),risk,note)
})

test('a manuscript handoff is visible only on the author panel for the cited revision',async t=>{
  await checkPanel(t,transitionDraft(),transition,transitionNote)
})

async function checkPanel(t,{work,rows,coverage},risk,note){
  const dir=mkdtempSync(join(tmpdir(),'lg-report-notes-'))
  const owner='main',tools={},services={},off=[],hooks={}
  const agent={id:owner,session:{header:{agentPreset:'lg'}}}
  services.literaryTeams={store:{tasks:()=>[]},checkPlan(){},beginPlanning:()=>true}
  let api
  const host={profileContext:{dir},tools:{register(s){tools[s.name]=s}},
    get:n=>services[n],provide(n,v){services[n]=v},connection:{fetch:{register(s){api=s.fetch}}},
    agents:{list:()=>[]},on(n,f){hooks[n]=f},
    inject(names,f){if(['agents','connection'].includes(names[0]))f(this)},
    effect(f){const close=f();if(typeof close==='function')off.push(close)}}
  apply(host)
  t.after(()=>off.reverse().forEach(f=>f()))
  const store=createBoardStore(join(dir,'lg-chat.sqlite3'))
  t.after(()=>store.close())
  Object.assign(work,{step:1,batchMode:true,delivery:'chapter_plan',planning:{brief:'核对消息来源'},
    plan:[{title:'拟卡',status:'running'}],contract:{optionCount:1,checks:[],cards:{from:6,to:8,total:3},deliverables:[{kind:'cards'}]}})
  Object.assign(work.candidate,{revision:0,metrics:{received:1},artifact:{alternatives:[]}})
  work.pending=undefined
  const board=projectPlots(stageBatch(work,emptyBoard(),{from:6,chapters:rows,plot:'夜行'}).draft)
  work.pending={id:'v',board,revision:0,changed:rows}
  store.record(owner,{key:'end:1',role:'coordinator',ended:true,status:'failed'})
  store.saveProgress(owner,0,{kind:'retry',id:'retry',end:'end:1',work:savedWork(work)})
  const read=async()=> (await (await api({json:async()=>({action:'read',sessionId:owner})})).json()).value
  const {command}=unfinishedChoice(await read())
  await hooks['agent/pre-step']({agent,turn:2,step:1},async()=>({kind:'enter',
    messages:[{source:{kind:'user'},id:'retry',content:[{type:'text',text:command}]}]}))
  const written=tools.lg_chat_update.execute({revision:0,verification:{candidateId:'v',coverage,conflicts:[risk]}},{agent})
  assert.equal(written.revision,1)
  assert.deepEqual(written.board.tasks,[])
  assert.doesNotMatch(JSON.stringify(written),/reportNotes|谁把/)
  const current=await read()
  assert.ok(!JSON.stringify(current).includes(risk.reason))
  const save=workFeed([],current.activity,current.activity).find(e=>e.key==='save:1')
  assert.deepEqual(save.review.reportNotes,[note])
  const result=await tools.lg_chat_read.execute({},{agent})
  assert.doesNotMatch(JSON.stringify(result),/reportNotes|谁把/)
  current.board.beats[0].chapters[1].note='信使一路传递消息。'
  store.update(owner,1,current.board,'author')
  assert.doesNotMatch(JSON.stringify(await read()),/reportNotes|谁把/)
}

test('two cited sentences can place a reported act in context, not a second event after receipt',()=>{
  const first='店主听说染坊换了掌柜。船夫带着蓝靛启程过河。'
  const last='宋玉收到染坊与船夫过河的密报，留下文书复核传闻'
  const {submit}=draft(first,last+'。')
  const c={...risk,prior:first,passage:'宋玉收到染坊与船夫过河的密报'}
  const {audited,complete}=submit([c])
  assert.deepEqual(audited.reportNotes,[{earlier:6,prior:first.slice(0,-1),chapter:8,passage:last}])
  assert.deepEqual(complete.conflicts,[])
  const extra=last+'。他提笔落款。'
  assert.equal(draft(first,extra).submit([{...c,passage:extra}]).audited.reportNotes,undefined)
})

test('an observed detail behind a later action can raise a question about its route, without asserting a report',()=>{
  const observation='她独自看见码头上挂了一排白旗。风一吹，旗杆都在晃。'
  const later='巡官叫人查明传闻，又让守卫按码头白旗的数目画出区域'
  const audit=(prior,passage,reason)=>{
    const {work,submit}=draft(undefined,passage+'。')
    work.candidate.basis.chapters=[{number:1,paragraphs:[{paragraph:1,text:prior}]}]
    return submit([{earlier:1,paragraph:1,prior,chapter:8,passage:passage.slice(passage.indexOf('又')),reason}])
  }
  const reason='目击人并未告知旁人，缺消息传递过程。'
  const {audited,complete}=audit(observation,later,reason)
  assert.deepEqual(audited.reportNotes,[{earlier:1,paragraph:1,prior:observation.slice(0,-1),chapter:8,passage:later}])
  assert.deepEqual(complete.conflicts,[])
  const partial='她在码头看见白旗。天太暗了，辨不清旗上的字。'
  assert.equal(audit(partial,later,reason).audited.reportNotes?.[0].prior,partial.slice(0,-1))
  for(const [prior,passage,why] of [
    [observation.replace('看见','没看见'),later,reason],
    ['据说'+observation,later,reason], [observation,later.replace('白旗','粮袋'),reason],
    [observation,later.replace('又让','又打算让'),reason], [observation,later,'她的动机不明。'],
    [observation,later.replace('又让','又没有让'),reason], [observation,later.replace('又让','又说要让'),reason]]){
    assert.equal(audit(prior,passage,why).audited.reportNotes,undefined)
  }
})

test('a reading note cannot borrow an action from outside either excerpt or override a correction',()=>{
  const later='有人提到传闻，掌柜叫来伙计，让伙计按石桥红绳的长短剪好缆绳。'
  const source='天刚亮，船工看到石桥上挂着红绳。'
  const ask=(first=source,last=later,prior=first,passage=last)=>{
    const {work,submit}=draft(undefined,last)
    work.candidate.basis.chapters=[{number:1,paragraphs:[{paragraph:1,text:first}]}]
    return submit([{earlier:1,paragraph:1,prior,chapter:8,passage,reason:'船工怎么把消息传给掌柜？'}]).audited.reportNotes
  }
  assert.equal(ask()?.[0].paragraph,1)
  assert.equal(ask(source,later,source,'掌柜'),undefined)
  assert.equal(ask(source,later,'天刚亮','让伙计按石桥红绳的长短剪好缆绳'),undefined)
  assert.equal(ask('船工看到河水。他不可能看到石桥上的红绳。',later,undefined,'让伙计按石桥红绳的长短剪好缆绳'),undefined)
  for(const tail of ['这条记录有误，他从未下过这个命令。','这不过是伙计的一面之词。']){
    assert.equal(ask(source,later+tail,source,'让伙计按石桥红绳的长短剪好缆绳'),undefined)
  }
  assert.equal(ask(source,later.replace('掌柜','如果天晴，掌柜'),source,'让伙计按石桥红绳的长短剪好缆绳'),undefined)
})

test('correcting a reported delivery differs from disputing its contents or another recipient',()=>{
  for(const [extra,expected] of [['她随即发现记错了，自己从未收到过回报。',false],['这纯属对手的一面之词。',false],
    ['但传言内容没有得到证实。',true],['同屋的邻居却没有收到。',true]]){
    const {submit}=draft(undefined,passage+'。'+extra)
    assert.equal(!!submit([risk]).audited.reportNotes,expected,extra)
  }
})

test('an extra leading sentence must not turn a receipt into a mandatory conflict',()=>{
  const background='雾散了。'
  for(const first of [true,false]){
    const a=first?background+prior+'。':'甲带着信离开。'
    const b=first?'乙收到甲离开的回报。':background+passage+'。'
    const {submit}=draft(a,b)
    const {complete,audited}=submit([{...risk,prior:a,passage:b}])
    assert.deepEqual(complete.conflicts,[])
    assert.equal(audited.reportNotes.length,1)
  }
  const observation='水手看到了青瓦和木牌。'
  const action='村口传闻四起，管事让人按青瓦木牌的样子做一块纪念品。'
  const {work,submit}=draft(undefined,background+action)
  work.candidate.basis.chapters=[{number:1,paragraphs:[{paragraph:1,text:observation}]}]
  const result=submit([{earlier:1,paragraph:1,prior:observation,chapter:8,passage:background+action,reason:'细节如何传到管事手上？'}])
  assert.deepEqual(result.complete.conflicts,[])
  assert.equal(result.audited.reportNotes[0].paragraph,1)
})

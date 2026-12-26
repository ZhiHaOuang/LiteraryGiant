import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {prepareContinuation,planningHistory} from '../src/planning-context.js'
import {planningSource,planningBasis,verifySource} from '../src/context.js'
import {continuityFindings} from '../../lg-chat/src/story-continuity.js'
import {draftComparison,reviewFocusedEdit} from '../../lg-chat/src/plan-review.js'
import {repairNumbers} from '../../lg-chat/src/planning-batches.js'

const book={id:'island',path:'/island'},chat={read:()=>({revision:2})}
function fixture(t,{start='林舟身负重伤，被人抬下船。',recent='瑶青记得曾被林舟救下。',index=true}={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE documents(id INTEGER PRIMARY KEY,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT)')
  if(index)db.exec('CREATE VIRTUAL TABLE document_fts USING fts5(content)')
  function add(n,text,state='draft'){
    const id=n+100
    db.prepare("INSERT INTO documents VALUES(?,'chapter',?,?,?,?)").run(id,state,n,id,'片段')
    db.prepare('INSERT INTO document_versions VALUES(?,?,?)').run(id,id,text)
    if(index)db.prepare('INSERT INTO document_fts(rowid,content) VALUES(?,?)').run(id,text)
  }
  add(1,'月光洒在渡口。')
  add(2,'开场。\n\n'+start)
  add(3,'“林舟和阿时呢？”\n“只有我一人活下来了。”\n几个人转过头。\n“如果林舟没有回来，谁来掌舵？”')
  add(4,'林舟早已康复。','archived')
  add(5,'林舟已经苏醒。','candidate')
  add(6,'林舟终于获救。','rejected')
  add(7,'次日。')
  add(8,'入夜。')
  add(9,recent)
  add(10,'')
  for(let n=11;n<=70;n++)add(n,'林舟已经康复。越界标记。')
  const books={list:()=>[book],readState:(_p,f)=>f(db)}
  const prepare=()=>prepareContinuation(books,book,7,chat)
  const source=()=>planningSource(books,book,'s',{brief:'规划第七章之后',chapters:[],revision:2,board:{},steps:[],
    contract:{checks:[],optionCount:1},continuation:prepare()})
  return {books,db,source,prepare}
}
test('FTS selects active ordinal versions, not sequence numbers, status records or future matches',t=>{
  const {source,books,db}=fixture(t)
  const s=source(),basis=planningBasis(s,{evidence:[]})
  assert.deepEqual(s.chapters.map(c=>c.number),[4,5,6])
  assert.deepEqual(s.narrative.missing,[7])
  assert.equal(verifySource(books,s,chat),true)
  assert.deepEqual(s.characterHistory,basis.characterHistory)
  const [risk]=s.characterHistory
  assert.equal(risk.name,'林舟')
  assert.equal(risk.status,'injury')
  assert.deepEqual(risk.evidence.map(e=>[e.chapter,e.paragraph,e.kind]),[
    [2,2,'injury'],[3,1,'question'],[3,2,'witness'],[3,4,'conditional']])
  assert.ok(Buffer.byteLength(JSON.stringify(s.characterHistory))<6500)
  assert.doesNotMatch(JSON.stringify(basis),/越界标记|早已康复|已经苏醒|终于获救/u)
  db.exec("INSERT INTO document_versions VALUES(201,102,'林舟获救。'); UPDATE documents SET active_version_id=201 WHERE id=102")
  assert.throws(()=>verifySource(books,s,chat),/第 2 章/u)
})
test('a draft-only character can trigger a targeted, version-pinned lookup, never on explicit chapter-only tasks',t=>{
  const {source,books,db}=fixture(t,{recent:'只留一条空船。'})
  const s=source()
  assert.equal(s.characterHistory,undefined)
  const extra=planningHistory(books,s,[],['林舟亲自走上石桥。'])
  assert.deepEqual(extra.map(h=>h.name),['林舟'])
  assert.deepEqual(planningHistory(books,{...s,continuationFingerprint:null},[],['林舟出场。']),[])
  assert.deepEqual(planningHistory(books,s,extra,[]),extra)
  db.exec("INSERT INTO document_versions VALUES(202,102,'林舟获救。'); UPDATE documents SET active_version_id=202 WHERE id=102")
  assert.throws(()=>planningHistory(books,s,extra,[]),/出场依据已变化/u)
})
test('recovery must be grounded, testimony is tentative and a missing index never opens all old chapters',t=>{
  const a=fixture(t,{start:'据说林舟战死了。'})
  const b=fixture(t,{start:'林舟当场身亡。'})
  const c=fixture(t,{recent:'林舟已经康复。瑶青回忆曾被林舟救下。'})
  const d=fixture(t,{index:false})
  assert.equal(a.prepare().characterHistory[0].status,'reported')
  assert.equal(b.prepare().characterHistory[0].status,'death')
  assert.equal(c.prepare().characterHistory,undefined)
  assert.equal(d.prepare().characterHistory,undefined)
  assert.deepEqual(d.prepare().chapters.map(c=>c.number),[4,5,6])
})
test('several appearances share one return; a memory, document, rumor or explained return needs no vote',t=>{
  const {source}=fixture(t)
  const s=source(),history=s.characterHistory
  const rows=['瑶青回忆林舟亲自掌舵。','林舟带着副手前来交涉。','瑶青护送客人。','林舟坚持明日出航。'].map((note,i)=>({number:8+i,note}))
  const check=note=>continuityFindings([{number:8,note}],[],[],history)
  for(const note of ['瑶青想起林舟又一次走上石桥。','林舟当年骂过学徒。','有人梦见林舟站在岸上。','听说林舟亲自来访。','若林舟站在这里，会怎样？','信中写着林舟走出海关。','【依据】林舟率众登船。','林舟的弟弟出席会议。','林舟伤愈归队，林舟宣布出发。','林舟没死，随后走上甲板。','林舟留下的衣物都在船上。'])assert.deepEqual(check(note),[],note)
  const w={candidate:{source:{fingerprint:s.fingerprint},basis:planningBasis(s,{evidence:[]})}}
  const first=draftComparison(w,{beats:[{chapters:rows.slice(0,2)}]})
  assert.equal(first.findings.length,1)
  const [hit]=first.findings
  assert.equal(hit.chapter,9)
  assert.match(hit.reason,/证词.*不能据此确认生死/u)
  const all=draftComparison(w,{beats:[{chapters:rows}]})
  assert.deepEqual(repairNumbers(all.findings,rows),[9,11])
  w.decisions=[{answer:'按此调整继续',versions:[hit.version]}]
  assert.deepEqual(draftComparison(w,{beats:[{chapters:rows}]}).findings,[])
  rows[1].note='林舟亲自把信交给渔夫。'
  assert.equal(draftComparison(w,{beats:[{chapters:rows}]}).findings.length,1)
  rows[0].note='林舟获救后，养伤三个月。'
  assert.deepEqual(continuityFindings(rows,[],[],history),[])
})
test('one-card review catches adding an unexplained appearance but never edits a neighbour',t=>{
  const {source}=fixture(t)
  const history=source().characterHistory
  const board={tasks:[],beats:[{chapters:[{number:8,note:'雨停了。'},{number:9,note:'旧船靠岸。'}]}]}
  const draft=structuredClone(board)
  draft.beats[0].chapters[0].note='林舟亲自带队。'
  let state
  const store={record(){},update(_id,_revision,_board,_author,value){state=value;return {revision:4}}}
  const result=reviewFocusedEdit(store,'s',{focus:{number:8}},{board,revision:3},draft,'e',[],null,history)
  assert.equal(result.waiting,true)
  assert.equal(state.focus.number,8)
  assert.deepEqual(state.rows.map(r=>r.number),[8])
  assert.equal(board.beats[0].chapters[0].note,'雨停了。')
})

test('presence checks separate the acting subject from a frame, namesake or embedded report',()=>{
  const history=[{name:'乔林',status:'missing',evidence:[{kind:'missing',chapter:3,paragraph:4,quote:'乔林失踪。'}]}]
  const absent=['乔林在老照片里向大家微笑。',
    '我记得乔林走时穿着大衣。',
    '管家说乔林站在码头。',
    '他看到乔林的弟弟走过来。',
    '乔林在梦里带队归来。',
    '乔林出现在梦中。',
    '作者提出，如果乔林亲自回来就改道。',
    '乔林尚未到场。',
    '听说乔林回来是假消息。',
    '林澈阅读旧档，乔林在场的记载并不可靠。',
    '乔林本人并未回来。',
    '先交代乔林获救的经过，再让乔林进屋。',
    '乔林和阿松的旧事再次被提起。',
    '回到十年前，乔林带领船队出海。',
    '乔林在三年前拒绝签字。',
    '误以为乔林出现，实际是替身。',
    '乔林死里逃生后抵达南岸。',
    '乔林在旧信里写过：不必等我。',
    '乔林的画像出现在案头。',
    '若乔林在场，他一定会反对。',
    '此前乔林曾出席会议。',
    '小乔林走进门，说自己不是父亲。',
    '出现与乔林同名的抄写员。',
    '她反复回忆乔林站在窗前的身影。']
  const active=['乔林带领学徒前来交接。',
    '乔林在院子里值班。',
    '众人惊呼，乔林竟出现在会场。',
    '乔林质问掌柜为何失约。',
    '有人发问，乔林率先站起来。',
    '会议开始时乔林已在场。',
    '乔林当众宣布重开议事厅。',
    '昨夜谈起旧事。乔林走回石桥。',
    '乔林再次到场投票。',
    '乔林翻开卷宗。',
    '乔林连夜率军渡河。',
    '乔林匆匆走入会议室。',
    '乔林坚持把文书烧掉。',
    '他只记得旧船的样子，乔林随后闯进屋来。']
  for(const [expected,samples] of [[0,absent],[1,active]])for(const note of samples)
    assert.equal(continuityFindings([{number:8,note}],[],[],history).length,expected,note)
})

test('documentary frames and named speakers do not become appearances in a later scene',()=>{
  const history=[{name:'祝明',status:'missing',evidence:[{kind:'missing',chapter:3,paragraph:4,quote:'祝明失踪。'}]}]
  const absent=['回到五年前的战场，祝明突然出现。',
    '李雪从一封来信里得知祝明在城里。',
    '祝明留下的信物掉到地上。',
    '夜巡者称祝明在驿站出现，但没有证据。',
    '钱家请人冒充祝明出席。',
    '巫师从梦中惊醒，想起祝明正低声说话的旧事。',
    '众人猜测祝明已经回城。',
    '墙上的照片中，祝明站在老人身边。',
    '祝明的助手出席。',
    '身在异地的祝明在旧信中说过这句话。',
    '同名的祝明踏上码头。',
    '祝明被救回后决定和解。',
    '祝明死而复生，亲自接过账册。',
    '祝明曾在那家店出现。']
  const active=['祝明赶到府衙。',
    '祝明亲口答应留下。',
    '祝明上前接过证词。',
    '祝明向儿子交代后事。',
    '祝明举起令牌，示意众人离开。',
    '参与者有祝明，开口质问船夫。',
    '祝明笑着走到台前。',
    '祝明在集会上发表演讲。',
    '祝明站在人群中央。',
    '许久不见的祝明突然走来。',
    '祝明走进大厅，反对众人的决定。',
    '祝明召集旧部，封锁四门。']
  for(const [expected,samples] of [[0,absent],[1,active]])for(const note of samples)
    assert.equal(continuityFindings([{number:8,note}],[],[],history).length,expected,note)
})

test('a question or denied report about recovery never erases the earlier unresolved event',t=>{
  const seen=recent=>fixture(t,{recent:recent+'。瑶青记得曾被林舟救下。'}).prepare().characterHistory
  for(const line of ['林舟已获救？','林舟终于康复了吗？','林舟平安归来?','林舟苏醒的消息尚未证实','听说林舟获救','林舟已获救的传闻被证伪','如果林舟苏醒，我们就动身']){
    assert.equal(seen(line)?.[0]?.status,'injury',line)
  }
  for(const line of ['林舟原来是假死','林舟其实只是假死','林舟此前已被人救下','林舟终于获救','林舟原来是获救了']){
    assert.deepEqual(seen(line),undefined,line)
  }
})

test('draft return statements need a real assertion, even when another sentence follows',()=>{
  const history=[{name:'林舟',status:'missing',evidence:[{kind:'missing',chapter:2,paragraph:1,quote:'林舟失联。'}]}]
  const check=note=>continuityFindings([{number:7,note},{number:8,note:'林舟主持开幕式。'}],[],[],history)
  for(const text of ['林舟原来是假死。','林舟其实只是假死。','林舟此前已被人救下。','林舟原来是获救了。','林舟早已脱困。','林舟其实并没有死。']){
    assert.equal(check(text).length,0,text)
  }
  for(const text of ['林舟获救了吗？','林舟已获救？','林舟原来假死吗？','林舟已经脱险?','林舟已获救的消息是假的。','听说林舟原来是假死。','如果林舟此前获救，谁送他回家？','林舟其实并没有获救。','有人说林舟获救了。','林舟的弟弟获救了。']){
    assert.deepEqual(check(text).map(f=>f.chapter),[8],text)
  }
})

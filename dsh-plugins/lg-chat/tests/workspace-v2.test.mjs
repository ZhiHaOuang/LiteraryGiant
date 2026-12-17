import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyBoard,validateBoard} from '../src/board.js'
import {createBoardStore} from '../src/store.js'
import {boardChanges,publicEvent,projectReminders,teamActivity,teamSnapshot,workFeed} from '../src/activity.js'
const board=()=>({...emptyBoard(),beats:[{id:'b',title:'雨夜交锋',note:'保留悬念',status:'current',chapters:[{id:'c1',number:101,title:'脚步',note:'发现泥痕',status:'completed'},{id:'c2',number:102,title:'来访者',note:'试探身份',status:'current'}]}],tasks:[{id:'r',title:'审阅上一章',kind:'author_review',status:'waiting',chapterId:'c1'}]})
test('one beat owns multiple numbered chapters; invalid current positions, links and duplicate numbers fail',()=>{
 assert.equal(validateBoard(board()).beats[0].chapters.length,2)
 for(const change of [b=>b.beats[0].chapters[1].number=101,b=>b.beats[0].status='planned',b=>b.tasks[0].chapterId='missing',b=>b.tasks[0].scope={from:120,to:101},b=>b.tasks[0].teamTaskId='other']){
  const b=board();change(b);assert.throws(()=>validateBoard(b))
 }
})
test('chapter numbers order scenes and cards without moving unnumbered scenes or changing current and linked IDs',()=>{
 const b=board(),current=b.beats[0]
 current.chapters.reverse()
 b.beats.push({id:'untimed',status:'planned',title:'十年后的约定'},
   {id:'bridge',status:'planned',title:'补桥（96–100）'},
   {id:'later',status:'planned',title:'战云（103–110）'})
 const old=structuredClone(b),v=validateBoard(b)
 assert.deepEqual(b,old)
 assert.deepEqual(v.beats.map(b=>b.id),['bridge','untimed','b','later'])
 assert.deepEqual(v.beats[2].chapters.map(c=>c.number),[101,102])
 assert.equal(v.beats[2].chapters[1].status,'current')
 assert.equal(v.tasks[0].chapterId,'c1')
 assert.deepEqual(validateBoard(v),v)
})
test('legacy flat plans retain content without invented chapters or silent persistence migration',()=>{
 const store=createBoardStore(':memory:');store.update('main',0,{goal:'旧内容',mode:'idle',beats:[{id:'old',title:'已有安排',note:'保留',status:'planned'}],tasks:[{id:'old-task',title:'旧任务',note:'原说明',kind:'review',status:'blocked'}]},'author')
 const snapshot=store.read('main');assert.equal(snapshot.board.version,1);assert.equal(snapshot.board.beats[0].title,'已有安排');assert.deepEqual(snapshot.board.beats[0].chapters,[]);assert.equal(snapshot.board.tasks[0].status,'waiting');assert.equal(store.read('main').revision,1);store.close()
})
test('author review cannot be completed by an Agent, including after a schema update',()=>{
 const store=createBoardStore(':memory:');store.update('main',0,board(),'author');const b=store.read('main').board;b.tasks[0].status='done'
 assert.throws(()=>store.update('main',1,b,'agent'),/作者/);assert.equal(store.read('main').revision,1)
 assert.throws(()=>store.update('main',1,{...b,tasks:[]},'agent'),/作者/)
 store.update('main',1,b,'author');store.update('main',2,b,'agent');assert.equal(store.read('main').board.tasks[0].status,'done');store.close()
})
test('execution status drives linked reminders, never unrelated or author-review reminders',()=>{
 const tasks=[{id:'a',kind:'writing',status:'queued',teamTaskId:'t'},{id:'b',kind:'author_review',status:'waiting',teamTaskId:''},{id:'c',kind:'review',status:'undone'}]
 for(const [status,expected] of [['starting','queued'],['running','running'],['completed','done'],['failed','failed'],['cancelled','cancelled'],['interrupted','paused']]){
  const rows=projectReminders(tasks,[{id:'t',status}],{})
  assert.equal(rows[0].status,expected);assert.equal(rows[1].status,'waiting');assert.equal(rows[2].status,'undone')
 }
 assert.equal(projectReminders(tasks,[{id:'t',status:'running'}],{stale:true})[0].status,'unknown')
})
test('work events omit reasoning, shell arguments and output; replay is idempotent and session-local',()=>{
 const store=createBoardStore(':memory:'),event={seq:2,time:1000,type:'tool/call',data:{name:'lg_team_context',arguments:'SECRET'}}
 assert.equal(publicEvent({...event,data:{name:'bash',arguments:'SECRET'}}),null)
 assert.equal(publicEvent({...event,type:'assistant/live-chunk'}),null)
 const e=publicEvent(event,{role:'analysis',taskId:'t'});assert.doesNotMatch(JSON.stringify(e),/SECRET|arguments/)
 store.record('main',e);store.record('main',e);assert.equal(store.activity('main').length,1);assert.equal(store.activity('other').length,0);store.close()
})
test('repeated roles and independent branches preserve actual dependencies',()=>{
 const members=teamSnapshot([{id:'a',role:'analysis',inputs:[],created_at:'1'},{id:'b',role:'analysis',inputs:[],created_at:'2'},{id:'c',role:'writing',inputs:['a','b'],created_at:'3'}])
 assert.equal(members.filter(m=>m.role==='analysis').length,2);assert.deepEqual(members[1].inputs,[]);assert.deepEqual(members[2].inputs,['a','b'])
})

test('one visible row per handoff and one per save, preserving the check and real dependency',()=>{
 const members=teamSnapshot([
  {id:'a',role:'analysis',status:'completed',artifact:{summary:'桥上无人'},created_at:'1',completed_at:'2'},
  {id:'p',role:'planning',status:'completed',artifact:{summary:'留下旧票'},created_at:'3',completed_at:'5',inputs:['a']},
  {id:'w',role:'writing',status:'running',created_at:'6',inputs:['p']},
 ])
 const events=[...teamActivity(members),
  {source:'agent',role:'planning',taskId:'p',at:'4',key:'report:p',summary:'先核对船期'},
  {source:'agent',role:'coordinator',at:'6',key:'report:main',summary:'留下旧票'},
  {source:'board',role:'coordinator',at:'7',key:'board:3:0',summary:'已更新第 3 章'},
  {source:'agent',role:'coordinator',at:'7',key:'verified:3',summary:'核对未公开'},
  {source:'board',role:'coordinator',at:'7',key:'written:3',summary:'章节卡已写入工作板 v3'},
 ]
 const log=workFeed(members,events,events)
 assert.deepEqual(log.map(e=>e.key),['member:w','save:3','member:p','member:a'])
 assert.deepEqual(log[1].lines,['已更新第 3 章','核对未公开'])
 assert.equal(log[2].reports[0].summary,'先核对船期')
 assert.equal(log[2].from,'分析 #1')
 const plan=board()
 plan.beats[0].chapters.push({id:'c4',number:105,title:'再会',note:'再次来到渡口'})
 assert.match(boardChanges(emptyBoard(),plan)[0].summary,/101–102、105 章/)
})

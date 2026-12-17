import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBoardStore} from '../src/store.js'
import {emptyBoard,validateBoard} from '../src/board.js'
import {goalRuns,plotStatus,loadPlotRecords} from '../src/plot-status.js'
import {boardChanges} from '../src/activity.js'
import {apply} from '../index.js'

const plan=()=>({...emptyBoard(),mode:'writing',beats:[{id:'visit',title:'夜访',note:'用旧钥匙试探来意',status:'current',chapters:[{id:'c12',number:12,title:'旧钥匙',note:'主角认出钥匙，却不说破',status:'current'}]}]})
test('Main proposes; only author confirms, edits or rejects, including the first goal',()=>{
 const store=createBoardStore(':memory:')
 let board=plan();board.beats[0].goal='擅自确认'
 assert.throws(()=>store.update('a',0,board,'agent'),/作者/)
 board=plan();board.beats[0].goalProposal={text:'识破试探但不暴露身份',reason:'大纲要求保留悬念'}
 let next=store.update('a',0,board,'agent')
 assert.equal(next.board.beats[0].goal,'');assert.equal(goalRuns(next.board.beats).length,1)
 next=store.update('a',1,{...next.board,beats:next.board.beats.map(b=>({...b,goal:b.goalProposal.text,goalProposal:null}))},'author')
 assert.equal(goalRuns(next.board.beats).length,0)
 const approved=next.board.beats[0].goal
 assert.throws(()=>store.update('a',2,{...next.board,beats:next.board.beats.map(b=>({...b,goal:'揭露身份'}))},'agent'),/作者/)
 assert.throws(()=>store.update('a',2,{...next.board,beats:[]},'agent'),/作者/)
 next=store.update('a',2,{...next.board,beats:next.board.beats.map(b=>({...b,goalProposal:{text:'提前揭露身份',reason:'希望提前引爆冲突'}}))},'agent')
 assert.equal(next.board.beats[0].goal,approved)
 assert.throws(()=>store.update('a',3,{...next.board,beats:next.board.beats.map(b=>({...b,goalProposal:null}))},'agent'),/作者/)
 next=store.update('a',3,{...next.board,beats:next.board.beats.map(b=>({...b,goalProposal:null}))},'author')
 assert.equal(next.board.beats[0].goal,approved)
 assert.equal(next.history[1].goalChanges[0].to,approved)
 store.close()
})
test('goal decisions persist and stale forms cannot approve a changed proposal or erase a newer author edit',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'lg-goal-')),'chat.sqlite3')
 let store=createBoardStore(file),board=plan();board.beats[0].goal='作者目标'
 let old=store.update('a',0,board,'author')
 store.update('a',1,{...old.board,beats:old.board.beats.map(b=>({...b,goalProposal:{text:'新建议',reason:'大纲调整'}}))},'agent')
 assert.throws(()=>store.update('a',old.revision,old.board,'author'),/已被更新/)
 assert.equal(store.read('b').revision,0);store.close();store=createBoardStore(file)
 assert.equal(store.read('a').board.beats[0].goal,'作者目标')
 assert.equal(store.read('a').board.beats[0].goalProposal.text,'新建议')
 // Older callers can keep updating unrelated fields without dropping protected goals.
 const omitted=plan();omitted.mode='review'
 store.update('a',2,omitted,'agent')
 assert.equal(store.read('a').board.beats[0].goal,'作者目标')
 assert.equal(store.read('a').board.beats[0].goalProposal.text,'新建议');store.close()
})
test('invalid goals and references fail without partial writes',()=>{
 for(const patch of [{goalProposal:{text:'方向',reason:''}},{goal:'长'.repeat(241)},{storyRefs:{characters:['same','same']}},{storyRefs:{conflict:Array.from({length:9},(_,i)=>'id'+i)}}]){
  const board=plan();Object.assign(board.beats[0],patch);assert.throws(()=>validateBoard(board))
 }
})
test('results stay with their plot and distinguish saved plans, reports, candidates and an earlier goal',()=>{
 const board=validateBoard(plan());board.beats[0].goal='当前目标'
 const changes=boardChanges(emptyBoard(),board)
 assert.equal(changes[0].result.summary,'第 12 章：主角认出钥匙，却不说破')
 const snapshot={board,activity:[{key:'b',at:'2026-12-06T01:00:00Z',...changes[0]},
  {key:'unrelated',at:'2026-12-06T03:00:00Z',result:{beatId:'other',summary:'不应串入'}},
  {key:'progress',at:'2026-12-06T04:00:00Z',summary:'准备开始',source:'agent'}],members:[]}
 let status=plotStatus(snapshot,board.beats[0],{running:true})
 assert.equal(status.results.length,1);assert.equal(status.results[0].label,'Saved Plan');assert.equal(status.live,true)
 board.beats[0].goal='作者新目标'
 status=plotStatus(snapshot,board.beats[0],{stale:true,running:true});assert.equal(status.results[0].earlierGoal,true);assert.equal(status.live,false)
 assert.equal(plotStatus(snapshot,{id:'other-plot',chapters:[]}).results.length,0)
 snapshot.members=[{id:'m',status:'completed',summary:'检验发现线索提前泄露',updated_at:'2026-12-06T02:00:00Z'}]
 assert.equal(plotStatus(snapshot,board.beats[0]).results.length,1)
 board.tasks=[{teamTaskId:'m',chapterId:'c12'}]
 assert.equal(plotStatus(snapshot,board.beats[0]).results[0].label,'Candidate')
})
test('literary details read explicit IDs only, retain candidate/stale state and reject mixed revisions',async()=>{
 const calls=[],record={id:'person',type:'entity',payload:{entity_kind:'character'},approval:'candidate',freshness:'stale'}
 const read=async input=>{calls.push(input);return {book_id:'book',data_revision:'v1',records:[record]}}
 assert.deepEqual(await loadPlotRecords(null,'characters',[],read),[]);assert.equal(calls.length,0)
 await assert.rejects(loadPlotRecords(null,'characters',['person'],read),/登记作品/)
 const rows=await loadPlotRecords('/book','characters',['person'],read)
 assert.equal(rows[0].approval,'candidate');assert.equal(rows[0].freshness,'stale');assert.equal(calls[0].options.id,'person')
 assert.equal((await loadPlotRecords('/book','conflict',['person'],read))[0].unavailable,true)
 await assert.rejects(loadPlotRecords('/book','characters',['a','b'],async input=>({book_id:'book',data_revision:input.options.id,records:[]})),/变化/)
 const controller=new AbortController();controller.abort()
 await assert.rejects(loadPlotRecords('/book','characters',['person'],read,controller.signal),/abort/i)
})
test('native progress records only completed Main work against the actual current plot',async()=>{
 const registrations=new Map(),services={},cleanups=[]
 const ctx={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-status-host-'))},get:n=>services[n],provide:(n,v)=>services[n]=v,
  effect(fn){const off=fn();if(typeof off==='function')cleanups.push(off)},inject(){},tools:{register(t){registrations.set(t.name,t);return()=>{}}}}
 apply(ctx)
 const exec={agent:{id:'main',session:{header:{}}}},progress=registrations.get('lg_chat_progress').execute
 services.literaryChat.update('main',0,plan(),'author')
 await progress({summary:'准备安排试探',steps:[{title:'试探',status:'running'},{title:'写卡',status:'queued'}]},exec)
 assert.equal(services.literaryChat.read('main').activity.some(e=>e.result),false)
 await progress({summary:'访客用假地名试探，主角借钥匙反问',steps:[{title:'试探',status:'done'},{title:'写卡',status:'running'}]},exec)
 const result=services.literaryChat.read('main').activity.findLast(e=>e.result).result
 assert.equal(result.beatId,'visit');assert.equal(result.label,'Main Report')
 assert.match(result.summary,/假地名/)
 cleanups.reverse().forEach(fn=>fn())
})

test('an in-flight Main report keeps its original plot and goal after an author changes direction',async()=>{
 const registrations=new Map(),services={},hooks={},cleanups=[]
 const agent={id:'main',session:{header:{agentPreset:'lg'}},ctx:{systemPrompt:{section:()=>()=>{},context:()=>()=>{}}}}
 const ctx={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-status-race-'))},get:n=>services[n],provide:(n,v)=>services[n]=v,
  effect(fn){const off=fn();if(typeof off==='function')cleanups.push(off)},tools:{register(t){registrations.set(t.name,t);return()=>{}}},
  on:(n,f)=>hooks[n]=f,agents:{list:()=>[agent],get:()=>agent},inject(names,fn){if(names[0]==='agents')fn(this)}}
 apply(ctx)
 const board=plan();board.beats[0].goal='原目标'
 services.literaryChat.update('main',0,board,'author')
 const pre=step=>hooks['agent/pre-step']({agent,turn:1,step},async()=>({kind:'enter',messages:[]}))
 const progress=registrations.get('lg_chat_progress').execute
 await pre(1)
 await progress({summary:'开始安排试探',steps:[{title:'试探',status:'running'}]},{agent})
 await pre(2)
 const previous=services.literaryChat.read('main')
 services.literaryChat.update('main',previous.revision,{...previous.board,beats:[{...previous.board.beats[0],status:'completed',chapters:[]},{id:'next',title:'清晨',note:'',status:'current',goal:'新的方向'}]},'author')
 await progress({summary:'已形成试探安排',steps:[{title:'试探',status:'done'}]},{agent})
 const result=services.literaryChat.read('main').activity.findLast(e=>e.result).result
 assert.equal(result.beatId,'visit');assert.equal(result.goal,'原目标')
 assert.equal(plotStatus(services.literaryChat.read('main'),{id:'next',chapters:[]}).results.length,0)
 cleanups.reverse().forEach(fn=>fn())
})


test('existing plot outlines and session briefs remain visible without becoming confirmed goals',()=>{
 const board=validateBoard(plan()),beat=board.beats[0]
 board.goal='延续克制的叙述'
 const before=JSON.stringify(board),snapshot={board,activity:[]}
 let value=plotStatus(snapshot,beat)
 assert.deepEqual(value.goal,{label:'Plot Outline',text:beat.note,confirmed:false})
 assert.equal(value.chapter.note,'主角认出钥匙，却不说破')
 assert.equal(JSON.stringify(board),before)
 value=plotStatus(snapshot,{...beat,note:''})
 assert.equal(value.goal.label,'Session Brief');assert.equal(value.goal.text,board.goal)
 assert.equal(plotStatus(snapshot,{...beat,goal:'作者决定'}).goal.confirmed,true)
 const derived={...beat,id:'outline:visit',note:'现有细纲中的试探安排'}
 assert.equal(plotStatus({...snapshot,board:{...board,beats:[]}},derived).goal.text,derived.note)
 assert.equal(beat.goal,'')
})

test('legacy work is labelled session steps, follows the same turn boundary and never invents plot results',()=>{
 const board=validateBoard(plan()),beat=board.beats[0]
 const snapshot={board,activity:[
  {key:'old',role:'coordinator',steps:[{title:'上一轮成果',status:'done'}]},
  {key:'start',role:'coordinator',summary:'开始处理作者任务'},
  {key:'now',role:'coordinator',steps:[{title:'核对旧钥匙的出场',status:'done'},{title:'整理试探对白',status:'running'}]}
 ],conversationView:{steps:[{title:'原生旧步骤',status:'done'}]}}
 let value=plotStatus(snapshot,beat)
 assert.equal(value.results.length,0)
 assert.equal(value.sessionWork.unscoped,true)
 assert.equal(value.sessionWork.summary,'核对旧钥匙的出场')
 assert.equal(value.step.title,'整理试探对白');assert.equal(value.live,false)
 value=plotStatus({...snapshot,activity:[],conversationView:{steps:[{title:'已完成原生任务',status:'done'}]}},beat)
 assert.equal(value.sessionWork.label,'Session Steps');assert.equal(value.sessionWork.summary,'已完成原生任务')
 assert.equal(plotStatus({board,activity:[],conversationView:{steps:[]}},beat).sessionWork,null)
})


test('unlinked public Main reports keep their useful content and explicit session scope',()=>{
 const board=validateBoard(plan()),beat=board.beats[0]
 const report={key:'old-report',role:'coordinator',source:'agent',summary:'访客以假地名试探，主角用旧钥匙反问',detail:'公开的候选安排',steps:[{title:'安排交锋',status:'done'}]}
 const status=plotStatus({board,activity:[report]},beat)
 assert.equal(status.sessionWork.label,'Session Report')
 assert.equal(status.sessionWork.summary,report.summary)
 assert.equal(status.sessionWork.unscoped,true);assert.equal(status.results.length,0)
 const change=boardChanges(emptyBoard(),board)[0]
 const saved=plotStatus({board,activity:[{key:'saved',...change}]},beat).results[0]
 assert.equal(saved.summary,change.summary)
 assert.match(saved.detail,/主角认出钥匙/)
})

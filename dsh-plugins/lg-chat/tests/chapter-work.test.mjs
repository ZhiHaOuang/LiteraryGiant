import assert from 'node:assert/strict'
import test from 'node:test'
import {reportChapterStep,requireWriteStep,renderChapterReply,chapterReplyStream} from '../src/chapter-work.js'
import {emptyBoard} from '../src/board.js'

const titles=['界定调查范围','核对人物知道什么','更新章卡']
const steps=statuses=>statuses.map((status,i)=>({title:titles[i],status}))

test('separate model steps must precede a chapter write, rejecting a late or bulk Done report',()=>{
 const work={turn:2,step:1}
 assert.throws(()=>requireWriteStep(work))
 assert.throws(()=>reportChapterStep(work,steps(['done','done','running']),'chapter_plan'))
 reportChapterStep(work,steps(['running','queued','queued']),'chapter_plan')
 assert.throws(()=>requireWriteStep(work))
 assert.throws(()=>reportChapterStep(work,steps(['done','running','queued'])))
 work.step++
 assert.throws(()=>reportChapterStep(work,steps(['done','done','running'])))
 reportChapterStep(work,steps(['done','running','queued']))
 work.step++
 reportChapterStep(work,steps(['done','done','running']))
 assert.throws(()=>requireWriteStep(work),'same response cannot report and write')
 work.step++;requireWriteStep(work)
 assert.throws(()=>requireWriteStep({turn:3,step:1}),'another turn cannot reuse the plan')
})

test('the delivered public chapter comes from the accepted revision and only changed chapters are repeated',()=>{
 const base=emptyBoard(),chapter=(number,note)=>({id:'c'+number,number,title:'调查',note,status:'planned'})
 const old={...base,beats:[{id:'a',title:'调查',note:'',chapters:[chapter(2,'前文不变'),chapter(3,'旧计划')]}]}
 const board={...old,beats:[{...old.beats[0],chapters:[chapter(2,'前文不变'),chapter(3,'问出两个名字，先不公开。')]}]}
 const text=renderChapterReply({revision:3,board},old,'暂不公开')
 assert.match(text,/v3/);assert.match(text,/两个名字/);assert.doesNotMatch(text,/三个名字|前文不变|旧计划/)
 assert.equal([...chapterReplyStream(text)][1].text,text)
 const ctrl=new AbortController();ctrl.abort();assert.throws(()=>[...chapterReplyStream(text,ctrl.signal)])
})

import {apply} from '../index.js'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {createBoardStore} from '../src/store.js'
import {unfinishedChoice} from '../src/planning-handoff.js'

function chapterHost(t){
 const hooks={},tools=new Map(),services={},offs=[]
 const agent={id:'a',session:{id:'a',header:{agentPreset:'lg'}},ctx:{systemPrompt:{section:()=>()=>{},context:()=>()=>{}}}}
 const host={profileContext:{dir:mkdtempSync(join(tmpdir(),'lg-workflow-'))},
  tools:{register(s){tools.set(s.name,s);return ()=>{}}},
  get:n=>services[n],provide(n,v){services[n]=v},agents:{get:()=>agent,list:()=>[agent]},
  on(n,f){hooks[n]=f},inject(names,f){if(['agents','llm'].includes(names[0]))f(this)},
  effect(f){const off=f();if(typeof off==='function')offs.push(off)}}
 apply(host);t.after(()=>offs.reverse().forEach(f=>f()))
 return {agent,services,tools,hooks,host}
}

test('continuing a saved plan retires a changed lookup but keeps a transient failure retryable',async t=>{
 for(const changed of [true,false]){
  const {agent,services,hooks,host}=chapterHost(t)
  const store=createBoardStore(join(host.profileContext.dir,'lg-chat.sqlite3'))
  t.after(()=>store.close())
  const work={delivery:'chapter_plan',planning:{brief:'查当前环境档案，再规划下一章。',prepared:{}},
   plan:[{title:'拟卡',status:'running'}],contract:{optionCount:1,checks:[],deliverables:[{kind:'cards',title:'拟卡'}]},
   candidate:{task_id:'p',revision:0,metrics:{received:1},artifact:{alternatives:[]},source:{fingerprint:'fp'}}}
  store.record('a',{key:'event::1',at:new Date(0).toISOString(),role:'coordinator',ended:true,status:'failed'})
  store.saveProgress('a',0,{kind:'retry',id:'retry',end:'event::1',work})
  let checked=0
  services.literaryTeams={store:{tasks:()=>[]},beginPlanning:()=>true,checkPlan(){
   checked++
   throw Object.assign(Error('查档失败'),{code:changed?'LG_STORY_READ_CHANGED':'TEMPORARY'})
  }}
  const read=()=>services.literaryChat.read('a')
  const {command}=unfinishedChoice(read())
  await hooks['agent/pre-step']({agent,turn:2,step:1},async()=>({kind:'enter',messages:[
   {id:'retry',source:{kind:'user'},content:[{type:'text',text:command}]}]}))
  const stream=hooks['llm/stream']({sessionId:'a',tools:[{name:'lg_chat_progress'}]},()=>assert.fail('invalid candidate reached the model'))
  const replies=await Array.fromAsync(stream)
  assert.equal(checked,1)
  hooks['session/event'](agent.session,{seq:2,time:2,type:'turn/end',data:{reason:{kind:'error'}}})
  const panel=read()
  assert.equal(panel.revision,0)
  assert.equal(!!unfinishedChoice(panel),!changed)
  assert.equal(store.progress('a',0).work.candidate.task_id,'p')
  if(changed){
   assert.equal(panel.recovery,undefined)
   assert.match(panel.activity.find(e=>e.key==='event::2').summary,/重新规划/)
   assert.ok(replies.some(r=>r.text?.includes('重新规划')))
  }
 }
})

test('main publishes the saved card in native chat, rereads a concurrent author edit, and yields to a new author input',async t=>{
 const {agent,services,tools,hooks}=chapterHost(t)
 const pre=(turn,step,newInput=false)=>hooks['agent/pre-step']({agent,turn,step},async()=>({kind:'enter',messages:newInput?[{source:{kind:'user'},content:[{type:'text',text:'修改规划'}]}]:[]}))
 const call=(name,args,callId='id')=>tools.get(name).execute(args,{agent,callId})
 const stream=async()=>{
  const chunks=hooks['llm/stream']({sessionId:'a',tools:[{name:'lg_chat_progress'}]},async function*(){yield {type:'text-delta',text:'真实模型路径'}})
  for await(const chunk of chunks)if(chunk.type==='text-delta')return chunk.text
 }
 const progress=(a,b)=>call('lg_chat_progress',{delivery:'chapter_plan',summary:'按本轮目标安排',steps:steps([a,b])})
 const read=()=>services.literaryChat.read('a')
 for(const turn of [1,2]){
  await pre(turn,1,true)
  const old=read(),board={...emptyBoard(),beats:[{id:'arc',title:'查证',note:'',status:'planned',chapters:[{id:'ch3',title:'问灯',note:'修订稿 '+turn,number:3,status:'planned'}]}]}
  const args={revision:old.revision,board}
  assert.throws(()=>call('lg_chat_update',args))
  await progress('running','queued');await pre(turn,2);await progress('done','running')
  assert.throws(()=>call('lg_chat_update',args))
  await pre(turn,3);const saved=call('lg_chat_update',args)
  if(turn===2)assert.equal(saved.board.beats[0].goal,'作者确认：暂不揭示')
  assert.ok(read().activity.find(e=>e.key==='written:'+saved.revision).steps.every(s=>s.status==='done'))
  hooks['session/event'](agent.session,{type:'tool/result',data:{message:{toolCallId:'id',isError:false}}})
  const edited=structuredClone(saved.board);edited.beats[0].goal='作者确认：暂不揭示';edited.beats[0].chapters[0].note='作者刚改为两个名字'
  services.literaryChat.update('a',saved.revision,edited,'author')
  await pre(turn,4,turn===2)
  const text=await stream()
  if(turn===1){assert.match(text,/作者刚改为两个名字/);assert.match(text,/v2/);assert.doesNotMatch(text,/修订稿/)}
  else assert.equal(text,'真实模型路径')
 }
 const turn=3
 services.sessionQuery={observeSession:async()=>({cursor:1,inheritedEventCount:0,events:[
   {seq:0,type:'turn/start',data:{turn}},
   {seq:1,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text:'【作者答复 q】\n是否公布\n决定：先保密'}]}}
 ],[Symbol.dispose](){}})}
 await pre(turn,1,true);await progress('running','queued')
 await pre(turn,2);await progress('done','running');await pre(turn,3)
 const previous=read(),board=structuredClone(previous.board);board.beats[0].chapters[0].note='他展示了信纸。'
 const draft=call('lg_chat_update',{revision:previous.revision,board})
 assert.equal(draft.saved,false);assert.equal(read().revision,previous.revision)
 await pre(turn,4);board.beats[0].chapters[0].note='信留在抽屉。他问渡船何时靠岸。'
 const corrected=call('lg_chat_update',{revision:previous.revision,board})
 const verification={candidateId:corrected.candidateId,chapter:3,passage:'信留在抽屉。',check:'交谈中只提船期。'}
 assert.throws(()=>call('lg_chat_update',{revision:previous.revision,verification}))
 await pre(turn,5)
 assert.throws(()=>call('lg_chat_update',{revision:previous.revision,verification:{...verification,candidateId:draft.candidateId}}))
 assert.throws(()=>call('lg_chat_update',{revision:previous.revision,verification:{...verification,passage:'一句不在卡片里的话'}}))
 const written=call('lg_chat_update',{revision:previous.revision,verification})
 assert.equal(written.board.beats[0].chapters[0].note,'信留在抽屉。他问渡船何时靠岸。')
})

test('plain line breaks in a changed card and its plot do not add another paragraph',()=>{
 const chapter={id:'u',number:3,title:'车站',note:'火车停下。\n写作提醒：留白，不直说。',status:'planned'}
 const beat={id:'b',title:'返乡',note:'归乡。\n重逢。',chapters:[chapter]}
 const before=emptyBoard(),board={...before,beats:[beat]}
 const text=renderChapterReply({revision:8,board},before)
 assert.ok(text.includes('归乡。  \n重逢。'))
 assert.ok(text.includes('火车停下。  \n写作提醒：留白，不直说。'))
 assert.equal(chapter.note,'火车停下。\n写作提醒：留白，不直说。')
})

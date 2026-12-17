// Only the model transport is scripted. Real DSH loops own every call and result.
import {join} from 'node:path'
import {appendFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const {LlmAdapter}=await import(pathToFileURL(join(process.env.LG_DSH_ROOT,'packages/llm/llm/lib/index.js')))
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
export const inject=['sessions','sessionPersistence','workspaceRegistry','llm','literaryTeams','literaryChat']
export async function apply(ctx){
 const coords={provider:'lg-local-fixture',id:'planning-test',name:'Planning fixture',reasoning:{defaultEffort:'off',efforts:[{id:'off',name:'Off'}]}}

 const seen=new Set()
 const record=value=>appendFileSync(process.env.LG_TEST_LOG,JSON.stringify(value)+'\n')
 const call=(name,args)=>{
  const id=randomUUID(),str=JSON.stringify(args)
  return [{type:'block-start',index:0,blockType:'tool-call'},
   {type:'tool-call-delta',index:0,id,name,argumentsDelta:str},
   {type:'block-end',index:0,block:{type:'tool-call',id,name,arguments:str}},
   {type:'finish',reason:{kind:'tool-calls'}}]
 }
 function answer(text){return [{type:'block-start',index:0,blockType:'text'},
   {type:'text-delta',index:0,text},
   {type:'block-end',index:0,block:{type:'text',text}},
   {type:'finish',reason:{kind:'stop'}}]}
 let attempts=0
 ctx.on('tools/result',(exec,res)=>{
   record({tool:exec.name,agent:exec.agent?.id,ok:!res.isError,error:res.isError?res.content?.[0]?.text?.slice(0,110):undefined,painted:res.value?.presentation?.status})
 })
 class Offline extends LlmAdapter{
  async resolveModel(){return coords}
  async listModels(){return [coords]}
  async *stream(opts){
   if(++attempts>18)throw Error('test request limit')
   const task=ctx.literaryTeams.store.taskForChild(opts.sessionId)
   record({request:opts.purpose??'normal',agent:opts.sessionId,role:task?.role??'Main'})
   const text=JSON.stringify(opts.messages)
   if(task){
    if(!seen.has(task.id)){
     seen.add(task.id)
     // Keep the first real handoff open while the desktop inspects its live
     // controls. Fixed delays can expire while a slow host captures the page.
     if(seen.size===1){
       const until=Date.now()+20000
       while(!existsSync(process.env.LG_TEST_LOG+'.inspected')){
         if(Date.now()>until)throw Error('desktop did not inspect the live member')
         await sleep(50,null,{signal:opts.signal})
       }
     }else await sleep(1200,null,{signal:opts.signal})
     yield* call('lg_team_context',{});return
    }
    const frozen=JSON.parse(opts.messages.findLast(m=>m.role==='tool').content[0].text).source
    if(!frozen?.plan)throw Error('member received no frozen board')
    const decided=frozen.plan.authorAnswer==='暂不公开'
    const move=decided?'她把信收回袖中，只问末班渡船何时离岸。':'她把未拆的信推到桌子中央，等对方先开口。'
    record({memberTask:task.id,revision:frozen.plan.revision,chapters:frozen.chapters.length,answer:frozen.plan.authorAnswer})
    await sleep(850,null,{signal:opts.signal})
    yield* call('lg_planning_submit',{summary:decided?'用船期试探来意，信件仍由她保管。':'从失约的渡船写到桌上的信，保留公开与否的选择。',alternatives:[{id:'a',title:'雨夜来信',premise:'来访者不愿说明自己从哪里来。',beats:['渡船误点，她却在栈桥听见脚步。','来访者把一张过期船票压在杯底。',move],tradeoffs:['保留悬念']}],constraints:['不明示来访者的身份'],open_questions:decided?[]:['是否公开信件？']});return
   }
   if(opts.purpose==='lg-chat-opening-plan'){
    const repeat=text.includes('暂不公开')
    yield* call('lg_chat_progress',{delivery:'chapter_plan',summary:repeat?'尊重暂不公开的决定，重新安排试探。':'先推演渡口的相遇，再安排三章。',titles:[repeat?'暂不公开，改用船期试探':'推演渡口相遇的三个转折',repeat?'更新第 3 章卡':'整理 1–3 章卡']});return
   }
   if(opts.purpose==='lg-chat-plan-integration'){
    const material=opts.messages.at(-1)?.content[0].text
    const report=JSON.parse(material.slice(material.indexOf('\n')+1))
    if(!report.candidate||!report.artifact?.alternatives)throw Error('no real candidate')
    const boardView=ctx.literaryChat.read(opts.sessionId)
    const plan=report.artifact,version=boardView.revision
    const run=boardView.activity.findLast(e=>e.steps)
    const lastReceipt=opts.messages.findLast(m=>m.role==='tool')
    const pending=lastReceipt&&JSON.parse(lastReceipt.content[0].text)
    if(lastReceipt?.isError)throw Error('unexpected tool rejection')
    record({consumed:report.task_id,revision:report.revision})
    if(pending?.candidateId){
     yield* call('lg_chat_update',{revision:version,verification:{candidateId:pending.candidateId,chapter:3,passage:'把信收回袖中',check:'原件未公开，船期问话也未透露信件内容。'}});return
    }
    if(run.steps[0].status==='running'){
     yield* call('lg_chat_progress',{summary:plan.summary,steps:run.steps.map((s,i)=>({...s,status:i===0?'done':'running'}))});return
    }
    const chapters=plan.alternatives[0].beats.map((note,i)=>({number:i+1,id:'chapter-'+i,title:['误点','旧票','试探'][i],note,status:i===2?'current':'planned'}))
    const board={...boardView.board,mode:'planning',version:2,goal:'雨夜渡口的试探',beats:[{id:'pier',title:'不速之客',note:plan.alternatives[0].premise,chapters,status:'current'}],tasks:boardView.board.tasks.length?boardView.board.tasks:[{id:'letter',kind:'author_review',title:'第 3 章公开信件吗？',choices:['暂不公开','当场公开'],note:'这会影响她试探对方的方式。',status:'waiting',beatId:'pier',chapterId:'chapter-2'}]}
    yield* call('lg_chat_update',{revision:version,board});return
   }
   yield* answer('普通对话测试回复')
  }
 }
 ctx.llm.registerAdapter(['lg-local-fixture'],new Offline())
 const cwd=process.env.LG_FIXTURE_BOOK
 const detached=ctx.sessions.prepare('lg-dialogue-acceptance',{meta:{cwd,agentPreset:process.env.LG_TEST_PRESET}})
 const handle=await ctx.sessionPersistence.create(detached.header)
 await handle.append([{seq:0,time:Date.now(),type:'agent-preset/selected',data:{agentPreset:process.env.LG_TEST_PRESET}},{seq:1,time:Date.now(),type:'session/title',data:{title:'渡口的来信',messageSeqs:[],source:{kind:'user'}}}]);await handle.close()
 const w=await ctx.workspaceRegistry.create(cwd,'守灯人工作室');await w.attachSession(detached.id)
}

// Only the model transport is scripted. Real DSH loops own every call and result.
import {join} from 'node:path'
import {appendFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const {LlmAdapter}=await import(pathToFileURL(join(process.env.LG_DSH_ROOT,'packages/llm/llm/lib/index.js')))
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
export const inject=['sessions','sessionPersistence','workspaceRegistry','llm','literaryTeams','literaryChat']
export async function apply(ctx){
 const coords={toolUpdate:'in-history',provider:'lg-local-fixture',id:'planning-test',name:'Planning fixture',reasoning:{defaultEffort:'off',efforts:[{id:'off',name:'Off'}]}}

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
 let attempts=0,comparisons=0,failFinal=process.env.LG_TEST_RECOVERY==='final'
 ctx.on('tools/result',(exec,res)=>{
   record({tool:exec.name,agent:exec.agent?.id,ok:!res.isError,error:res.isError?res.content?.[0]?.text?.slice(0,110):undefined,painted:res.value?.presentation?.status})
 })
 async function* longPlan(opts,task,text){
   const waitFor=async stage=>{
     const until=Date.now()+20000
     while(!existsSync(process.env.LG_TEST_LOG+'.'+stage)){
       if(Date.now()>until)throw Error('desktop did not inspect '+stage)
       await sleep(50,null,{signal:opts.signal})
     }
   }
   const outline=[{from:3,to:5,title:'渡口',summary:'先看灯'},{from:6,to:10,title:'城里',summary:'递消息'}]
   if(task){
     if(!seen.has(task.id)){seen.add(task.id);yield* call('lg_team_context',{});return}
     if(opts.purpose==='lg-team-refinement'){
       const {source}=JSON.parse(opts.messages[0].content[0].text)
       if(source.plan.previous.selected!=='two'||source.plan.previous.alternatives.length!==1)throw Error('wrong proposal')
       yield* answer('摘要|等雨停后再去传消息。\n情节|3-5|渡口|先看灯\n情节|6-10|城里|递消息\n交稿')
       return
     }
     yield* call('lg_planning_submit',{summary:'雨夜渡口的两种走法。',alternatives:[
       {id:'one',title:'连夜开船',premise:'不等引渡人。',beats:['趁夜出发'],tradeoffs:['暴露行迹']},
       {id:'two',title:'等雨停',premise:'先看渡口的灯。',beats:['第3章等守卫换班','第4章船夫熄灭灯火','第6章传消息后进城'],tradeoffs:['脚印可能冲淡']}
     ],constraints:[],open_questions:[],evidence:[]})
     return
   }
   if(opts.purpose==='lg-chat-opening-plan'){
     if(text.includes('等雨停')){
       if(opts.tools?.length)throw Error('unexpected mutable contract')
       yield* answer('概括|按已选方向分两段展开。\n分段|安排两段情节\n拟卡|写入第3—10章卡\n交稿')
       return
     }
     yield* call('lg_chat_progress',{delivery:'chapter_plan',summary:'选定方向后再拟章卡。',
       titles:['比较两个方案','交作者选择','写入第3—10章卡'],
       contract:{stepKinds:['options','choice','cards'],optionCount:2,checks:[]}})
     return
   }
   if(opts.purpose==='lg-chat-event-review'){
     const {revision,reviewId,checks,cards}=JSON.parse(opts.messages.at(-1).content[0].text)
     if(opts.tools.length!==1||checks.length!==1||cards.length!==1||cards[0].number!==4||
        checks[0].expected!=='船夫熄灭灯火'||!opts.tools[0].parameters.properties.judgments||opts.tools[0].parameters.properties.batch)throw Error('unscoped comparison')
     if(process.env.LG_TEST_RECOVERY==='1'){
       record({reviewId,attempt:++comparisons,revision})
       if(comparisons===1){yield* call('lg_chat_read',{});return}
       if(comparisons===2){
         if(!opts.system?.includes('上次没有收到有效核对'))throw Error('missing corrective instruction')
         yield* call('lg_chat_update',{revision,verification:{check:'wrong phase'}})
         return
       }
     }
     yield* call('lg_chat_update',{revision,reviewId,judgments:[{index:1,chapter:4,passage:'引渡人吹灭了提灯',verdict:'same',reason:'船夫吹熄了灯。'}]})
     return
   }
   if(opts.purpose==='lg-chat-card-edit'){
     const fields=opts.tools[0].parameters.properties
     if(opts.tools.length!==1||fields.board||fields.batch||String(fields.edits.items.properties.number.enum)!=='7')throw Error('exposed extra edits')
     const revision=JSON.parse(opts.messages.at(-1).content[0].text.split('\n').at(-1)).revision
     yield* call('lg_chat_update',{revision,edits:[{number:7,note:revision===5?'先让引渡人点起黄灯。':'守卫不许阿离出城。'}]})
     return
   }
   if(opts.purpose!=='lg-chat-plan-integration'){yield* answer('普通回复');return}
   const msg=opts.messages.at(-1).content[0].text,report=JSON.parse(msg.slice(msg.indexOf('\n')+1))
   const {revision,draft}=report
   if(!report.basis.previous){yield* call('lg_chat_update',{revision,decision:{title:'雨夜过河还是等天亮？',note:'先选方向。'}});return}
   if(!report.outline){yield* call('lg_chat_update',{revision,outline});return}
   if(JSON.stringify(report.outline)!==JSON.stringify(outline)||report.originalChapters.length!==3)throw Error('lost chapter assignments')
   const response=report.authorDecisions?.[0]
   const keep=response?.answer==='保留原安排'
   if(response&&(response.changes[0].chapter!==8||response.changes[0].from!==6))throw Error('lost author decision')
   if(draft){
     if(draft.plots.length!==2||draft.chapters.length!==8||draft.comparison.findings.length||!response)throw Error('incomplete comparison')
     await waitFor('reviewed')
     record({candidateId:draft.candidateId,selected:response.answer,contents:JSON.stringify(draft.chapters)})
     if(failFinal){
       failFinal=false
       yield {type:'finish',reason:{kind:'error',failure:{code:'MALFORMED_RESPONSE',message:'Interrupted during final review'}}}
       return
     }
     yield* call('lg_chat_update',{revision,verification:{candidateId:draft.candidateId,
       coverage:draft.chapters.map(c=>({chapter:c.number,passage:c.note,check:'核对'+c.title+'阶段的衔接。'}))}})
     return
   }
   if(report.repairChapters){
     if(!keep||JSON.stringify(report.repairChapters)!=='[6,8]'||report.staged.count!==6)throw Error('wrong repair scope')
     if(opts.tools[0].parameters.properties.batch||!opts.tools[0].parameters.properties.edits)throw Error('repair exposed full page')
     yield* call('lg_chat_update',{revision,edits:[{number:6,note:'传消息后进城。'},{number:8,note:'处理线索「水迹」。'}]})
     return
   }
   const first=!report.staged,from=first?3:9
   if(!first){
     if(!response)throw Error('continued before decision')
     await waitFor('inspected')
   }
   const titles=['等灯','船票','暗号','入夜','敲门','水迹','门框','送达']
   const batch={from,chapters:Array.from({length:first?6:2},(_,i)=>{
     const number=i+from,title=titles[number-3],note=number===3?'等守卫换班，灯灭后再走。':number===4?'引渡人吹灭了提灯。':number===9?'阿离走出城门，踏上石桥。':number===(keep?6:8)?'传消息后进城。':'处理线索「'+title+'」。'
     return {number,title,note}
   })}
   record({page:from,count:batch.chapters.length})
   // The final page can arrive with a sibling description. Its shape
   // must not force another generation or count as verification.
   yield* call('lg_chat_update',first?{revision,batch:{...batch,check:'已复查本批。'}}:
     {revision,batch,check:'交完本批，等待单独核对。'})
 }
 class Offline extends LlmAdapter{
  async resolveModel(){return coords}
  async listModels(){return [coords]}
  async *stream(opts){
   if(++attempts>(process.env.LG_TEST_SCENARIO==='trial'?26:18))throw Error('test request limit')
   const task=ctx.literaryTeams.store.taskForChild(opts.sessionId)
   record({request:opts.purpose??'normal',agent:opts.sessionId,role:task?.role??'Main'})
   const text=JSON.stringify(opts.messages)
   if(process.env.LG_TEST_SCENARIO==='character'){
     if(opts.purpose!=='lg-team-character'||task?.role!=='character'||opts.tools?.length||opts.messages.length!==1||
       opts.messages[0].role!=='user'||opts.messages[0].content.length!==1||attempts>2)throw Error('actor did not get a fresh request')
     const payload=JSON.parse(opts.messages[0].content[0].text)
     const first=payload.profile.includes('守灯人'),all=JSON.stringify([opts.system,payload])
     if(/医馆|严守秘密|伤口愈合|event:|person:|lg_chat_|lg_team_/.test(all)||
       (first?(!all.includes('父亲已经死亡')||!all.includes('believes')||/查清去向|铜钥匙|船夫/.test(all)):
         (!all.includes('铜钥匙')||/守灯人|父亲|避开旧事|信封压进衣襟/.test(all))))throw Error('actor perspective leaked')
     record({isolated:task.role,persona:first?1:2,model:opts.model.id??opts.model})
     yield* answer(JSON.stringify(first?{choice:2,action:'她把信封压进衣襟。',line:'让它跟我回去。',basis:[1],cost:'错过查明信件来历的机会。'}:
       {choice:1,action:'他停下解缆的手，点了点封口。',line:'要找人，先得知道去处。',basis:[1],cost:'可能耽误出航。'}))
     return
   }
   if(process.env.LG_TEST_SCENARIO==='trial'&&task?.trial){
     if(!seen.has(task.id)){seen.add(task.id);yield* call('lg_team_context',{});return}
     const {source,inputs}=JSON.parse(opts.messages.findLast(m=>m.role==='tool').content[0].text)
     const withRef=process.env.LG_TEST_PRESET==='lg'
     if(!source.trial?.chapter.note.includes('把信收回袖中')||source.chapters.length!==Number(withRef)||
       withRef&&source.chapters[0].number!==1)throw Error('trial received incorrect chapter card')
     const step=task.trial.step
     record({trial:step,session:opts.sessionId})
     if(step==='evidence'){
       yield* call('lg_analysis_submit',{summary:'核对了关灯动作',findings:[{kind:'observation',category:'knowledge',
         claim:'第一章写到林澈关灯。',evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯。'}]}],unknowns:[]})
       return
     }
     if(step==='write'&&withRef&&inputs[0]?.artifact?.findings[0]?.evidence[0]?.quote!=='林澈关上灯。')throw Error('writer lost upstream evidence')
     if(step==='review'){
       const draft=inputs[0]
       if(Object.keys(draft.artifact).length!==1)throw Error('writer self-review leaked')
       const findings=draft.artifact.text.includes('她很紧张')?[{kind:'observation',category:'style',claim:'可以用动作收住情绪。',
         evidence:[{candidate_task_id:draft.id,paragraph:2,quote:'她很紧张。'}]}]:[]
       yield* call('lg_analysis_submit',{summary:findings.length?'第二段可再克制。':'保留了来信。',findings,unknowns:[]})
     }else yield* call('lg_writing_submit',{summary:'以船期试探。',text:step==='write'?'她攥住袖口。\n她很紧张。\n“末班船什么时候走？”':'水从衣袖滴在船票上。',checks:['未露信件'],open_questions:[]})
     return
   }
   if(['refine','expand'].includes(process.env.LG_TEST_SCENARIO)){yield* longPlan(opts,task,text);return}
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

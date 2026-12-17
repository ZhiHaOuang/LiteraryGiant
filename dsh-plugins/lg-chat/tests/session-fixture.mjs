import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
export const inject=['sessions','sessionPersistence','workspaceRegistry','literaryChat','connection']
export async function apply(ctx){
 // Synthetic member state for animation checks only, never installed in the daily profile.
 let live=false,reference=false
 const members=[
  {id:'visual-live',role:'writing',status:'running',objective:'描写场景 · 延续雨夜的情绪'},
  {id:'visual-failed',role:'analysis',status:'failed',objective:'核对人物认知',error:'执行失败，尚未产生审查结果。'},
  {id:'visual-starting',role:'analysis',status:'starting',objective:'整理下一幕的上下文'},
  {id:'visual-done',role:'planning',status:'completed',objective:'安排本场试探',artifact:{summary:'已提交候选，等待主 Agent 读取。'}},
  {id:'visual-cancelled',role:'writing',status:'cancelled',objective:'另一版描写尝试'},
  {id:'visual-interrupted',role:'analysis',status:'interrupted',objective:'复核线索',error:'执行中断；不会自动重试。'},
 ].map((member,i)=>({...member,inputs:i===0?['visual-done']:[],created_at:new Date(Date.now()-60000+i*1000).toISOString(),updated_at:new Date().toISOString(),owner:'lg-chat-ui-first'}))
 ctx.provide('literaryTeams',{store:{tasks:()=>reference?members.slice(0,4):live?members:[]}})
 ctx.effect(()=>ctx.connection.fetch.register({path:'/api/lg-chat-ui-fixture/live',methods:['POST'],requestBody:'buffered',async fetch(request){live=(await request.json()).live===true;return Response.json({ok:true})}}))

 ctx.effect(()=>ctx.connection.fetch.register({path:'/api/lg-chat-ui-fixture/member',methods:['POST'],requestBody:'buffered',async fetch(request){
 const {status}=await request.json();members[0].status=status;members[0].updated_at=new Date().toISOString();
 return Response.json({ok:true})
 }}))
 ctx.effect(()=>ctx.connection.fetch.register({path:'/api/lg-chat-ui-fixture/reference',methods:['POST'],async fetch(){
  const {revision,board}=ctx.literaryChat.read('lg-chat-ui-first')
  ctx.literaryChat.update('lg-chat-ui-first',revision,{...board,tasks:[
   {id:'choice',kind:'planning',title:'确定下一幕的叙事视角',note:'两个候选方向等待作者选择',status:'blocked'},
   {id:'paused',kind:'style',title:'调整对话节奏',note:'主会话已暂停，保留当前进展',status:'running'},
  ]},'author')
  reference=true
  return Response.json({ok:true})
 }}))

 const seed=[]; const event=(type,data,surface=false)=>seed.push({seq:seed.length,time:Date.now()+seed.length,type,data,...(surface?{surfaceOp:'append'}:{})})
 event('agent-preset/selected',{agentPreset:'standard'})
 event('session/title',{title:'创作界面 · The bridge at dawn',messageSeqs:[],source:{kind:'user'}})
 for(let turn=1;turn<=2;turn++){
 event('turn/start',{turn});event('step/start',{turn,step:1})
 event('user/message',{id:randomUUID(),role:'user',content:[{type:'text',text:turn===1?'请核对人物的身份与当前认知，保留原文的悬念。':'请把对白归属解释清楚，同时保持克制的表达。'}],source:{kind:'user'}},true)
 const text=turn===1?`## 正文依据 · Narrative evidence

The bridge at dawn holds a quiet promise. 她知道钥匙在哪里，却不知道是谁推开了门。

- **世界事实**：钥匙仍在窗沿。
- **人物认知**：来访者以为钥匙已经遗失。
- **作者要求**：保留误会，不提前揭示身份。

| 层面 | 当前状态 |
| --- | --- |
| Story state | 候选，等待作者判断 |
| Character knowledge | 尚未获知钥匙位置 |

### 需要审查的部分

人物动机需要通过动作体现。参考 [chapter.md:3](./chapter.md:3)，保持原有事实；也可以查看 [创作参考](https://example.com/reference)。`:`### 修改建议 · Revision notes

“I thought you had left,” she said. 门外的人没有回答，只把伞靠在墙边。

补充说话者之后，动作和对白的关系更清楚。当前仍是候选，尚未采纳。

A deliberately long source name tests wrapping: [chapter-with-a-long-name-and-current-character-knowledge.md:23](./chapter.md:3)。

这段示例只用于界面验证，不会调用模型，也不会修改任何作品。`
 event('assistant/message',{turn,step:1,stream:[],message:{id:randomUUID(),role:'assistant',content:[{type:'text',text}],source:{kind:'model',provider:'fixture',model:'offline'}}},true)
 event('step/end',{turn,step:1});event('turn/end',{turn,reason:{kind:'completed'}})
 }
 const cwd=fileURLToPath(new URL('.',import.meta.url)).replace(/\/$/,'')
 ctx.provide('literaryBooks',{list:()=>[{path:cwd}]})
 ctx.effect(()=>ctx.connection.fetch.register({path:'/api/lg/books',methods:['POST'],requestBody:'buffered',async fetch(request){
  const input=await request.json()
  if(input.action!=='story-data'||input.path!==cwd)return Response.json({ok:false,error:'Fixture path mismatch'},{status:400})
  const all=[{id:'person',type:'entity',title:'来访者',summary:'想确认主角的来历',payload:{entity_kind:'character',name:'来访者',description:'暂不暴露自己的身份'}},
   {id:'conflict',type:'thread',title:'情报与身份',summary:'双方都想探知来意，同时隐藏身份',payload:{thread_kind:'conflict',progress:'open',planned_payoff:'',actual_payoff:[]}},
   {id:'key-thread',type:'thread',title:'旧钥匙',summary:'钥匙被认出，用途尚未揭示',payload:{thread_kind:'foreshadowing',progress:'open',planned_payoff:'后续解释钥匙用途',actual_payoff:[]}}]
  const records=all.filter(r=>r.id===input.options.id).map(r=>({...r,revision:'r1',approval:'candidate',freshness:'current',related_changed:[],scope:{targets:[],description:'本情节'},story_time:{kind:'unknown'},evidence:[],links:[]}))
  return Response.json({ok:true,value:{api_version:'lg.story-data.read.v1',data_revision:'a'.repeat(64),book_id:'fixture',chapters:[],entities:[],records,runs:[],total:records.length,offset:0,limit:1,catalog:{},counts:{},directory:{}}})
 }}))
 ctx.effect(()=>ctx.connection.fetch.register({path:'/api/lg-chat-ui-fixture/goal',methods:['POST'],requestBody:'buffered',async fetch(request){
  const {text='提前揭露身份'}=await request.json(),snapshot=ctx.literaryChat.read('lg-chat-ui-first')
  ctx.literaryChat.update('lg-chat-ui-first',snapshot.revision,{...snapshot.board,beats:snapshot.board.beats.map(b=>b.id==='meeting'?{...b,goalProposal:{text,reason:'建议把冲突提前，交给作者决定'}}:b)},'agent')
  return Response.json({ok:true})
 }}))
 const detached=ctx.sessions.prepare('lg-chat-ui-first',{meta:{cwd}})
 const handle=await ctx.sessionPersistence.create(detached.header)
 await handle.append(seed)
 await handle.close()
 const workspace=await ctx.workspaceRegistry.create(cwd,'Chat UI fixture')
 await workspace.attachSession(detached.id)
 ctx.literaryChat.update(detached.id,0,{version:2,goal:'让主角与来访者第一次交锋，保留身份悬念',mode:'review',
  beats:[
   {id:'arrival',title:'陌生来信',note:'上一场景：主角收到一封没有落款的信。',status:'completed'},
   {id:'meeting',title:'雨夜的第一次交锋',note:'保持主角的警惕，不揭露来访者的身份。动作要承接上一场的压抑情绪。',status:'current',chapters:[{id:'c101',number:101,title:'门外的脚步',note:'主角发现伞沿的泥痕，暂时不拆穿来访者。',status:'completed'},{id:'c102',number:102,title:'没有说出的名字',note:'以动作延续压抑情绪，留下身份线索。',status:'current'},{id:'c103',number:103,title:'窗沿的钥匙',note:'来访者离开，主角发现遗落的钥匙。',status:'planned'}]},
   {id:'key',title:'留下钥匙的线索',note:'为后续重逢保留一个可回收的细节。',status:'planned'},
   {id:'choice',title:'决定是否离开山城',note:'两种方向仍需作者判断。',status:'needs_author'}],
  tasks:[
   {id:'context',kind:'analysis',title:'核对人物当前认知',note:'已整理本场可见信息。',status:'completed'},
   {id:'plan',kind:'planning',title:'安排相遇与试探',note:'保留一个暂不解释的动作。',status:'completed'},
   {id:'draft',kind:'writing',title:'完成对话候选',note:'正文仍为候选。',status:'completed'},
   {id:'review',kind:'author_review',choices:['保留沉默','改用对白'],title:'审阅上一章候选',note:'主角可以在码头保持沉默，让来访者先开口。如果你选对白，第三章会提前交代两人的分歧。两种安排都保留信件的署名，直到夜航之后才揭晓。',status:'waiting',chapterId:'c101'},
   {id:'later',kind:'foreshadowing',title:'埋下钥匙的伏笔',note:'在合适位置出现，不提前解释。',status:'queued',scope:{from:101,to:120}},
   {id:'paused',kind:'style',title:'恢复雨夜相遇场景中尚未完成的文风修订，保留人物没有说出口的试探与原有情绪',note:'会话已经空闲，等待继续。',status:'running'}]},'agent')
 const approved=ctx.literaryChat.read(detached.id)
 ctx.literaryChat.update(detached.id,approved.revision,{...approved.board,beats:approved.board.beats.map(b=>b.id==='meeting'?{...b,goal:'识破试探，暂不揭露双方身份',storyRefs:{characters:['person'],conflict:['conflict'],foreshadowing:['key-thread']}}:b)},'author')
 const ready=ctx.literaryChat.read(detached.id)
 ctx.literaryChat.update(detached.id,ready.revision,{...ready.board,beats:ready.board.beats.map(b=>b.id==='meeting'?{...b,chapters:b.chapters.map(c=>c.id==='c102'?{...c,note:'访客用假地名试探，主角借旧钥匙反问；双方身份仍未揭露。'}:c)}:b)},'agent')
 const second=ctx.sessions.prepare('lg-chat-ui-second',{meta:{cwd}})
 const other=await ctx.sessionPersistence.create(second.header)
 await other.append(seed.map(e=>e.type==='session/title'?{...e,data:{...e.data,title:'另一会话 · Harbor'}}:e))
 await other.close();await workspace.attachSession(second.id)
 ctx.literaryChat.update(second.id,0,{goal:'另一会话的独立目标',mode:'idle',beats:[],tasks:[]},'author')
 const legacy=ctx.sessions.prepare('lg-chat-ui-legacy',{meta:{cwd}})
 const legacyLog=await ctx.sessionPersistence.create(legacy.header)
 const older=seed.map(e=>e.type==='session/title'?{...e,data:{...e.data,title:'旧规划 · Harbor Outline'}}:e)
 const finalMessage=older.findLastIndex(e=>e.type==='assistant/message')
 older[finalMessage]={...older[finalMessage],data:{...older[finalMessage].data,message:{...older[finalMessage].data.message,content:[{type:'text',text:'[当前细纲](plans/outline.md)\n第 12 章草案已写入候选。'}]}}}

 await legacyLog.append(older);await legacyLog.close();await workspace.attachSession(legacy.id)
 ctx.literaryChat.update(legacy.id,0,{goal:'保留港口夜访的身份悬念',mode:'writing',beats:[
  {id:'read',title:'读取细纲与近章',status:'completed'},
  {id:'write',title:'写第12章草案',status:'completed'},
  {id:'review',title:'交作者试读',status:'current'}],tasks:[]},'author')

}

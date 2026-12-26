import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Context,Service} from '@deepseek-ai/cordis'
import {native,hostBaseUrl} from './runtime.mjs'
const {LlmAdapter,createUserMessage} = await native('dsh-llm')
const {mountAgentLoopTestDependencies} = await native('dsh-agent-loop-testkit')
const {default:AgentLoop} = await native('dsh-agent-loop')
const {default:SubagentRuntime} = await native('dsh-subagent')
const Spawn = await native('dsh-subagent-spawn-in-process')
const Persistence = await native('dsh-session-persistence-jsonl')
const {default:SessionQuery}=await native('dsh-session-query')
import * as plugin from '../index.js'
import * as presets from '../presets/index.js'
import * as chatPlugin from '../../lg-chat/index.js'
import {unfinishedChoice} from '../../lg-chat/src/planning-handoff.js'
import {delegationAllowed} from '../src/chapter-review.js'
const withoutChat=names=>names.filter(name=>!name.startsWith('lg_chat_'))
import {mainPresetTools,memberTools,presetPrompt} from '../presets/roles.js'

class Directory extends Service {
 directories=new WeakMap()
 constructor(ctx){super(ctx,'workingDirectory')}
 get(session){return this.directories.get(session)??session.header.cwd}
 async ensure(agent){return this.get(agent.session)}
 async set(agent,path){this.directories.set(agent.session,path);return path}
}
function chunks(name,args,id){return [
 {type:'block-start',index:0,blockType:'tool-call'},
 {type:'tool-call-delta',index:0,id,name,argumentsDelta:JSON.stringify(args)},
 {type:'block-end',index:0,block:{type:'tool-call',id,name,arguments:JSON.stringify(args)}},
 {type:'usage',usage:{inputTokens:10,outputTokens:5,cacheReadTokens:3}},
 {type:'finish',reason:{kind:'tool-calls'}},
]}
const answer=text=>[{type:'block-start',index:0,blockType:'text'},{type:'text-delta',index:0,text},{type:'block-end',index:0,block:{type:'text',text}},{type:'usage',usage:{inputTokens:10,outputTokens:5}},{type:'finish',reason:{kind:'stop'}}]
const analysis={summary:'她的认知与世界状态须分开',findings:[{kind:'observation',category:'knowledge',claim:'她相信守卫仍在桥上',evidence:[{chapter:1,paragraph:1,quote:'她以为守卫仍在桥上'}]}],unknowns:['守卫真实位置']}
const planning={summary:'用脚印引导行动',alternatives:[{id:'a',title:'门下',premise:'她发现新脚印',beats:['她放轻脚步靠近门缝'],tradeoffs:['保持身份未知']}],constraints:['不揭露身份'],open_questions:[]}
const writing={summary:'场景候选',text:'她收住了脚步。门缝外，一行湿脚印通向墙根。',checks:['不揭露身份'],open_questions:[]}

const brief='核对读信者有无连续性问题。'
const prior='告别式上，始终是姐姐在台上读信。'
const drafts={
 no_findings:'次日，在母亲床前，弟弟把那封信重新读了一遍。',
 insufficient_evidence:'信封上记着“弟弟读的”，没有日期和场合。',
 issues_found:'回到告别式当时，台上从头到尾读信的是弟弟。',
}
async function harness(t,mode='team',limit=100,selected,budgetMode='limited',profile=false,review,assignment){

 const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-team-host-'))),ctx=new Context(),db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE project_meta(key TEXT,value TEXT);INSERT INTO project_meta VALUES('project_id','fixture');
 CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);
 CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT);
 INSERT INTO documents VALUES(1,'chapter','draft',1,1,'第一章');INSERT INTO documents VALUES(2,'chapter','draft',2,2,'不得读取的后文');
 INSERT INTO document_versions VALUES(1,1,'城门已经关闭。她以为守卫仍在桥上。');INSERT INTO document_versions VALUES(2,2,'未来秘密：守卫是她父亲。');`)
 if(review){
  const update=db.prepare('UPDATE document_versions SET content=? WHERE id=?')
  update.run(prior,1);update.run(drafts[review]??drafts.no_findings,2)
 }
 await mountAgentLoopTestDependencies(ctx)
 await ctx.plugin(Directory)
 await ctx.plugin(Persistence,{root:join(root,'sessions')})
 await ctx.plugin(AgentLoop,{agents:[]})
 if(selected){
  ctx.baseUrl=hostBaseUrl
  const {default:Loader}=await native('cordis-plugin-loader'),{default:Group}=await native('cordis-plugin-group')
  await ctx.plugin(Loader);ctx.loader.builtins.group=Group
  for(const name of ['dsh-token-meter','dsh-commands','dsh-user-questions','dsh-agent-preset-registry']){
   const {default:service}=await native(name)
   await ctx.plugin(service,name==='dsh-agent-preset-registry'?{default:'standard'}:{})
  }
  await ctx.agentPresets.register({id:'standard',name:'Fixture Standard',plugins:[]})
 }
 await ctx.plugin(SubagentRuntime)
 await ctx.plugin(Spawn,{providerName:'spawn'})
 ctx.provide('literaryBooks',{list:()=>[{path:root,name:'合成作品'}],readState:(_path,fn)=>fn(db),storyData:()=>({total:0,records:[]})})
 ctx.tools.register({name:'shell',description:'forbidden fixture',parameters:{type:'object',properties:{}},output:{schema:{type:'object',additionalProperties:true},render:()=>[]},execute(){throw Error('unreachable shell')}})
 ctx.systemPrompt.section({name:'tool-fixture',order:3000,text:'Independent tool guidance retained.'})
 if(profile)ctx.provide('profileContext',{dir:root,name:'fixture'})
 const fork=ctx.plugin(plugin,{stateDirectory:join(root,'state'),budgetId:'offline',...budgetMode?{budgetMode}:{},requestLimit:limit,methods:true,activation:selected?'preset':'registered-book'})
 await fork
 if(selected){
  await ctx.plugin(presets)
  const roster=await ctx.agentPresets.list()
  assert.equal(roster.length,5)
  for(const row of roster)assert.ok(!row.broken,JSON.stringify(row))
 }
 const requests=[],results=[],stages=new Map();let main=0
 class Adapter extends LlmAdapter{
  async resolveModel(provider,model){return {provider,id:model,name:model,reasoning:{defaultEffort:'off',efforts:[{id:'off',name:'Off'}]}}}
  async *stream(options){
   requests.push(options)
   if(requests.length>30)throw Error('Fixture runaway')
   const task=ctx.literaryTeams.store.taskForChild(options.sessionId)
   let response
   if(task){
    const step=stages.get(task.id)??0;stages.set(task.id,step+1)
    if(mode==='progress'&&step===0)response=chunks('lg_chat_progress',{summary:'正在核对本场人物认知'},'progress-'+requests.length)
    else if(step===(mode==='progress'?1:0))response=chunks('lg_team_context',{},'c'+requests.length)
    else if(task.trial?.step==='write'||task.trial?.step==='revise')response=chunks('lg_writing_submit',{
     ...writing,text:task.trial.step==='write'?'她停在桥头。\r\n\r\n她很难过。\r\n雨还没停。':'门缝渗进一线水。',checks:['自检无误']},'dw'+requests.length)
    else if(task.trial?.step==='review'){
     const prior=ctx.literaryTeams.store.task(task.trial.draft)
     response=chunks('lg_analysis_submit',{summary:'校对完毕',unknowns:[],findings:prior.trial.step==='write'?
       [{claim:'情绪直说，改成一个可见动作',kind:'inference',category:'style',evidence:[{candidate_task_id:prior.id,paragraph:2,quote:'她很难过。'}]}]:[]},'dr'+requests.length)
    }
    else if(mode==='plan-empty')response=answer('尚未提交')
    else if(options.purpose==='lg-team-refinement')response=answer(typeof assignment.refinement==='function'?assignment.refinement(options,step):assignment.refinement)
    else if(assignment?.rejectOnce&&task.role==='planning'&&step===1)response=answer('尚未提交')
    else if(assignment&&task.role==='planning')response=chunks('lg_planning_submit',typeof assignment.response==='function'?assignment.response(step):assignment.response,'c'+requests.length)
    else if(task.role==='planning'&&task.option_count>1){
     const alternatives=Array.from({length:task.option_count},(_,i)=>({...planning.alternatives[0],id:'a'+i,title:'方案'+i}))
     response=chunks('lg_planning_submit',{...planning,alternatives},'c'+requests.length)
    }
    else if(review){
     if(review==='failed')response=answer('没有提交候选。')
     else{
      const findings=review==='issues_found'?[{kind:'observation',category:'plot',claim:'同场宣读者不同',evidence:[
       {chapter:1,paragraph:1,quote:'姐姐在台上读信'},{chapter:2,paragraph:1,quote:'读信的是弟弟'},
      ]}]:[]
      const unknowns=review==='insufficient_evidence'?['题注是否指告别式上的那一次']:[]
      response=chunks('lg_analysis_submit',{summary:'关于读信者的核对',findings,unknowns},'c'+requests.length)
     }
    }
    else if(task.operation==='read-draft'){
     const candidate=results.find(r=>r.name==='lg_team_context'&&r.session===task.child).value.inputs[0]
     const report=structuredClone(analysis)
     report.findings[0].evidence.push({candidate_task_id:candidate.id,paragraph:1,quote:'门缝外，一行湿脚印通向墙根。'})
     response=chunks('lg_analysis_submit',report,'d'+requests.length)
    }
    else if(mode==='adversarial'&&task.role==='analysis'&&step===1)response=chunks('shell',{},'c'+requests.length)
    else if(mode==='adversarial'&&task.role==='analysis'&&step===2){const bad=structuredClone(analysis);bad.findings[0].evidence[0].quote='这是凭空编造的句子';response=chunks('lg_analysis_submit',bad,'c'+requests.length)}
    else response=chunks('lg_'+task.role+'_submit',{analysis,planning,writing}[task.role],'c'+requests.length)
   }else if(options.purpose==='lg-team-chapter-review'){
    const report=JSON.parse(options.messages.at(-1).content[0].text).report
    response=answer('本章审读：'+report.summary+'。原文：'+report.findings[0].evidence[0].quote)
   }else if(review){
    const step=main++
    if(step===0)response=chunks('lg_team_prepare',{chapters:[1,2],through_chapter:2,brief},'prepare')
    else if(step===1)response=chunks('lg_team_delegate',{role:'analysis',closed_check:true,source_id:results.find(r=>r.name==='lg_team_prepare').value.source_id,objective:'额外要求列出所有遗漏',inputs:[],operation:'review'},'delegate')
    else if(step===2)response=chunks('lg_team_result',{task_id:ctx.literaryTeams.store.tasks('main')[0].id},'result')
    else response=answer('已收到审读回执。')
   }else if(mode==='auto-plan'||mode==='plan-empty'){
    // The fixture Main never requests delegation. It can only use an actual returned candidate.
    const report=JSON.stringify(options.messages).includes(planning.alternatives[0].premise)
    if(options.purpose==='lg-chat-card-edit'){
     const revision=ctx.literaryChat.read('main').revision
     response=chunks('lg_chat_update',{revision,edits:[{number:4,note:'两人沿河走到石桥下。'}]},'patch-'+requests.length)
    }else if(options.purpose==='lg-chat-opening-plan'){
     if(assignment?.rejectOpening){assignment.rejectOpening=false;throw Error('MALFORMED_RESPONSE')}
     if(!options.tools?.length)response=answer('概括|等雨停再过桥。\n核实|原题核实城门状态\n分段|按桥头和城里两个地点细化情节\n拟卡|逐章核对第3—32章\n交稿')
     else response=chunks('lg_chat_progress',{summary:'先核对试探，再整理章节卡。',titles:['推演门口的线索','把结果写入章节卡'],delivery:'chapter_plan',...assignment?.opening},'opening-'+requests.length)
    }else if(assignment?.integrate)response=chunks('lg_chat_update',assignment.integrate({state:ctx.literaryChat.read('main'),results}),'apply-'+requests.length)
    else if(!report)response=answer('Main 没有收到规划')
    else{
     const state=ctx.literaryChat.read('main'),steps=state.activity.findLast(e=>e.steps)?.steps
     if(!steps||!steps.some(s=>s.status==='running'))response=answer('已收到候选：'+planning.summary)
     else if(steps[0].status==='running')response=chunks('lg_chat_progress',{summary:planning.summary,steps:steps.map((s,i)=>({...s,status:i?'running':'done'}))},'next-'+requests.length)
     else response=chunks('lg_chat_update',{revision:state.revision,board:{...state.board,version:2,mode:'planning',beats:[{id:'scene',title:'门口',status:'current',chapters:[{id:'ch3',title:'门下',number:3,status:'current',note:planning.alternatives[0].premise}]}]}},'write-'+requests.length)
    }
   }else if(mode==='natural-review'){
    const tasks=ctx.literaryTeams.store.tasks('main')
    const source=results.find(r=>r.name==='lg_team_prepare')?.value?.source_id
    if(main++===0)response=chunks('lg_team_prepare',{chapters:[1],through_chapter:1,brief:'作者请核对开篇对守卫的推测'},'prepare')
    else if(main===2)response=chunks('lg_team_delegate',{role:'analysis',source_id:source,objective:'这是谁的判断，证据是什么？',operation:'natural-reading',inputs:[]},'delegate')
    else if(main===3)response=chunks('lg_team_result',{task_id:tasks[0].id},'result')
    else response=answer(results.find(r=>r.name==='lg_team_result').value.artifact.summary)
   }else if(mode==='chat'){
    const step=main++
    if(step===0)response=chunks('lg_chat_read',{},'chat-read')
    else if(step===1){const state=results.find(r=>r.name==='lg_chat_read').value;response=chunks('lg_chat_update',{revision:state.revision,board:{...state.board,version:2,goal:'主 Agent 接收作者调整',mode:'planning'}},'chat-update')}
    else response=answer('计划已同步。')
   }else if(['direct','blank','late-book'].includes(mode))response=answer('这是直接讨论，无需成员。')
   else if(mode==='source'||mode==='stale'){
    if(main++===0)response=chunks('lg_team_prepare',{chapters:[1],through_chapter:1,brief:'直接核对她知道什么。'},'c'+requests.length)
    else if(main===2){
     if(mode==='stale')db.exec("UPDATE document_versions SET content='原文已被作者修改' WHERE id=1")
     response=chunks('lg_team_source',{source_id:results.find(r=>r.name==='lg_team_prepare').value.source_id},'c'+requests.length)
    }else response=answer('她相信守卫仍在桥上，这不等于守卫的真实位置。')
   }
   else{
    const tasks=ctx.literaryTeams.store.tasks(options.sessionId)
    const source=results.find(r=>r.name==='lg_team_prepare')?.value?.source_id
    const step=main++
    if(step===0)response=chunks('lg_team_prepare',{chapters:[1],through_chapter:1,brief:'保持身份未知，分析后规划并试写候选。'},'c'+requests.length)
    else if([1,3,5].includes(step)){
     const role=['analysis','planning','writing'][(step-1)/2]
     response=chunks('lg_team_delegate',{role,source_id:source,objective:'保持身份未知并完成'+role,inputs:tasks.filter(t=>t.status==='completed').map(t=>t.id),operation:role},'c'+requests.length)
    }else if([2,4,6].includes(step))response=chunks('lg_team_result',{task_id:tasks.at(-1).id},'c'+requests.length)
    else response=answer('分析、规划与候选正文已返回，等待作者判断。')
   }
   yield* response
  }
 }
 ctx.llm.registerAdapter(['fixture'],new Adapter())
 ctx.on('tools/result',(exec,result)=>results.push({name:exec.name,isError:result.isError,value:result.value,content:result.content,session:exec.agent?.id}))
 const handle=await ctx.agents.create({sessionId:'main',meta:{cwd:mode==='late-book'?tmpdir():root,...selected?{agentPreset:selected}:{}},agentOptions:{provider:'fixture',model:'fixture',reasoningEffort:'off'},...selected?{setup:async agentCtx=>{await ctx.agentPresets.mount(agentCtx,selected)}}:{}})
 t.after(async()=>{await ctx.subagents.drainDescendants([handle.agent]);await handle.dispose();await ctx.fiber.dispose();db.close()})
 if(mode==='blank'||mode==='chat'||mode==='progress'||mode==='natural-review'||mode==='auto-plan'||mode==='plan-empty')return {ctx,db,requests,results,handle,root}
 if(mode==='late-book')await ctx.workingDirectory.set(handle.agent,root)
 handle.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:review?brief:mode==='direct'?'讨论一下这个想法':'分析第一章，规划一个方向，试写候选。'}]}))
 await handle.agent.whenIdle()
 while(await ctx.subagents.waitForTreeWork(handle.agent))await handle.agent.whenIdle()
 await handle.agent.whenIdle()
 if(!requests.length&&selected!=='lg-analysis')assert.fail(JSON.stringify(handle.agent.session.snapshotEvents().filter(e=>e.type==='turn/end'||e.type==='diagnostic')))
 return {ctx,db,requests,results,handle,root}
}

test('native DSH loop: analysis → planning → writing, automatic reports, scoped context and usage',{timeout:15000},async t=>{
 const h=await harness(t),tasks=h.ctx.literaryTeams.store.tasks('main')
 assert.equal(tasks.length,3);assert.deepEqual(tasks.map(t=>t.status),['completed','completed','completed'],JSON.stringify({tasks:tasks.map(t=>({role:t.role,error:t.error})),errors:h.results.filter(r=>r.isError)}))
 assert.deepEqual(tasks.at(-1).artifact,writing)
 assert.equal(h.results.filter(r=>r.isError).length,0,JSON.stringify(h.results.filter(r=>r.isError)))
 for(const request of h.requests){
  assert.ok(!JSON.stringify(request).includes('守卫是她父亲'))
  assert.ok(!request.tools.some(t=>t.name==='shell'))
  assert.ok(JSON.stringify(request).includes('Independent tool guidance retained.'))
 }
 const ctxs=h.results.filter(r=>r.name==='lg_team_context').map(r=>r.value)
 assert.equal(ctxs[1].inputs[0].artifact.summary,analysis.summary)
 assert.equal(ctxs[2].inputs[1].artifact.summary,planning.summary)
 assert.ok(h.requests.filter(r=>r.sessionId==='main').some(r=>JSON.stringify(r.messages).includes(writing.text)))
 const usage=h.ctx.literaryTeams.overview();assert.equal(usage.requests,h.requests.length);assert.equal(usage.roles[1].requests,2);assert.equal(usage.roles[2].requests,2);assert.equal(usage.roles[3].requests,2)
 const recorded=usage.monitoring.series
 assert.equal(recorded.length,h.requests.length)
 for(const row of recorded){
  assert.equal(row.telemetry.context.version,1)
  assert.ok(row.telemetry.context.turn>=1)
  assert.ok(row.telemetry.context.step>=1)
  assert.ok(row.telemetry.context.tokens.system>0)
  assert.ok(row.telemetry.context.items.schemas>0)
  assert.ok(!JSON.stringify(row.telemetry).includes('保持身份未知'))
 }
 assert.ok(recorded.some(row=>row.telemetry.calledTools.includes('lg_team_result')))
 assert.ok(recorded.some(row=>row.telemetry.context.tokens.tool>0))
 const snapshot=h.results.filter(r=>r.name==='lg_team_result').at(-1).value.request_snapshot
 assert.equal(snapshot.conversation.requests,h.requests.length-1)
 assert.deepEqual(snapshot.conversation.by_role,{coordinator:7,analysis:2,planning:2,writing:2})
 assert.equal(snapshot.budget.used,h.requests.length-1)
 assert.equal(snapshot.budget.remaining,100-snapshot.budget.used)
 assert.match(snapshot.scope,/不包含此后/)
})
test('member shell and fabricated evidence fail inside the real executor, then valid candidate succeeds',{timeout:15000},async t=>{
 const h=await harness(t,'adversarial')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').filter(t=>t.status==='completed').length,3)
 assert.equal(h.results.filter(r=>r.isError).length,2)
 assert.equal(h.results.find(r=>r.name==='shell').isError,true)
 assert.match(JSON.stringify(h.results.find(r=>r.name==='lg_analysis_submit'&&r.isError)),/引文/)
})
test('simple discussion runs in main agent without forced delegation',{timeout:10000},async t=>{
 const h=await harness(t,'direct');assert.equal(h.requests.length,1);assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
})
test('actual DSH loop stops before the fourth adapter request when the shared ceiling is three',{timeout:15000},async t=>{
 const h=await harness(t,'team',3)
 assert.equal(h.requests.length,3);assert.equal(h.ctx.literaryTeams.overview().budget.used,3)
 assert.equal(h.ctx.literaryTeams.store.tasks('main')[0].status,'failed')
 const ending=h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')
 assert.equal(ending.data.reason.kind,'error');assert.match(JSON.stringify(ending),/额度已耗尽/)
})

test('four native presets load and spawn independent role scopes through the real registry',{timeout:15000},async t=>{
 const h=await harness(t,'adversarial',100,'lg'),tasks=h.ctx.literaryTeams.store.tasks('main')
 assert.deepEqual(tasks.map(t=>t.status),['completed','completed','completed'])
 assert.deepEqual(tasks.map(t=>t.preset),['lg-analysis','lg-planning','lg-writing'])
 assert.ok(tasks.every(t=>t.method===false))
 assert.equal(h.ctx.agentPresets.composedPreset(h.handle.agent.ctx),'lg')
 for(const request of h.requests){
  const task=tasks.find(t=>t.child===request.sessionId),allowed=task?memberTools(task.role):withoutChat(mainPresetTools)
  assert.deepEqual(request.tools.map(t=>t.name).sort(),[...allowed].sort())
  assert.ok(!JSON.stringify(request).includes('守卫是她父亲'))
  assert.ok(JSON.stringify(request).includes('Independent tool guidance retained.'))
  assert.ok(JSON.stringify(request).includes(presetPrompt(task?.role??'coordinator').split('\n')[0]))
  if(task)assert.ok(!JSON.stringify(request).includes(presetPrompt('coordinator').split('\n')[0]))
 }
 assert.equal(h.results.find(r=>r.name==='shell').isError,true)
 assert.equal(h.ctx.literaryTeams.overview().requests,h.requests.length)
 assert.equal(h.ctx.literaryTeams.catalog()[0].preset,'lg-analysis')
})
test('LG main reads frozen paragraphs directly without creating members',{timeout:10000},async t=>{
 const h=await harness(t,'source',100,'lg')
 assert.equal(h.requests.length,3)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 const result=h.results.find(r=>r.name==='lg_team_source')
 assert.equal(result.isError,false)
 assert.equal(result.value.chapters[0].paragraphs[0].paragraph,1)
 assert.ok(result.value.chapters[0].paragraphs[0].text.includes('她以为'))
 assert.equal(result.value.chapters.length,1)
 assert.equal(result.value.path,undefined)
 assert.equal(h.ctx.literaryTeams.overview().requests,3)
})
test('new main source tool rejects stale frozen content',{timeout:10000},async t=>{
 const h=await harness(t,'stale',100,'lg')
 assert.equal(h.results.find(r=>r.name==='lg_team_source').isError,true)
})
test('ordinary Standard keeps its native scope and bypasses LG request accounting',{timeout:10000},async t=>{
 const h=await harness(t,'direct',100,'standard')
 assert.ok(h.requests[0].tools.some(t=>t.name==='shell'))
 assert.ok(!JSON.stringify(h.requests[0]).includes('你是 LiteraryGiant'))
 assert.equal(h.ctx.literaryTeams.overview().requests,0)
 assert.equal(h.ctx.literaryTeams.store.session('main'),undefined)
})
test('unassigned member preset stops before the provider is called',{timeout:10000},async t=>{
 const h=await harness(t,'direct',100,'lg-analysis')
 assert.equal(h.requests.length,0)
 const ending=h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')
 assert.match(JSON.stringify(ending),/派发任务/)
})
test('blank-session preset switching binds and releases LG policy without leaking',{timeout:10000},async t=>{
 const h=await harness(t,'blank',100,'standard'),agent=h.handle.agent
 await h.ctx.agentPresets.select(agent,'lg')
 assert.equal(h.ctx.literaryTeams.store.session('main').role,'coordinator')
 assert.equal(h.ctx.agentPresets.composedPreset(agent.ctx),'lg')
 await h.ctx.agentPresets.select(agent,'standard')
 assert.equal(h.ctx.agentPresets.composedPreset(agent.ctx),'standard')
 agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:'只讨论'}]}))
 await agent.whenIdle()
 assert.ok(h.requests[0].tools.some(t=>t.name==='shell'))
 assert.equal(h.ctx.literaryTeams.overview().requests,0)
})
test('LG selected before the book still binds scope and budget before its first request',{timeout:10000},async t=>{
 const h=await harness(t,'late-book',100,'lg')
 assert.equal(h.requests.length,1)
 assert.deepEqual(h.requests[0].tools.map(t=>t.name).sort(),withoutChat(mainPresetTools).sort())
 assert.equal(h.ctx.literaryTeams.overview().requests,1)
 assert.equal(h.ctx.literaryTeams.store.session('main').path,h.root)
})
test('new preset path preserves the same hard request ceiling',{timeout:10000},async t=>{
 const h=await harness(t,'team',3,'lg')
 assert.equal(h.requests.length,3)
 assert.equal(h.ctx.literaryTeams.overview().budget.used,3)
 assert.match(JSON.stringify(h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')),/额度已耗尽/)
})
test('App usage mode continues past stale experiment limits while metering native requests',{timeout:10000},async t=>{
 const h=await harness(t,'team',1,'lg','usage')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').filter(t=>t.status==='completed').length,3)
 assert.ok(h.requests.length>6)
 assert.equal(h.ctx.literaryTeams.overview().requests,h.requests.length)
 assert.equal(h.ctx.literaryTeams.overview().budget.id,'interactive-usage')
 assert.equal(h.ctx.literaryTeams.overview().budget.limit,null)
 assert.equal(h.ctx.literaryTeams.store.db.prepare('SELECT count(*) AS n FROM requests WHERE budget=?').get('offline').n,0)
})
test('legacy profile config without a mode stays count-only in the App',{timeout:10000},async t=>{
 const h=await harness(t,'team',1,'lg',null,true)
 assert.equal(h.ctx.literaryTeams.overview().budget.mode,'usage')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').filter(t=>t.status==='completed').length,3)
 assert.equal(h.ctx.literaryTeams.overview().requests,h.requests.length)
})
test('bare experiment mounts without a mode retain finite defaults',{timeout:10000},async t=>{
 const h=await harness(t,'team',1,'lg',null)
 assert.equal(h.ctx.literaryTeams.overview().budget.mode,'limited')
 assert.equal(h.requests.length,1)
 assert.match(JSON.stringify(h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end')),/额度已耗尽/)
})

for(const outcome of [...Object.keys(drafts),'failed']){
 test('closed continuity review reaches main with '+outcome,{timeout:10000},async t=>{
  const h=await harness(t,'closed',100,'lg','limited',false,outcome)
  const task=h.ctx.literaryTeams.store.tasks('main')[0]
  const result=h.results.find(r=>r.name==='lg_team_result').value
  const memberCalls=h.requests.filter(r=>r.sessionId===task.child)
  assert.equal(task.objective,brief)
  assert.ok(memberCalls.length>=2)
  for(const r of memberCalls){
   assert.deepEqual(r.tools.map(tool=>tool.name).sort(),['lg_analysis_submit','lg_team_context'])
   assert.match(JSON.stringify(r),/连续性审读成员/)
   assert.doesNotMatch(JSON.stringify(r),/新增人物登记|额外要求列出所有遗漏/)
  }
  if(outcome==='failed'){
   assert.equal(result.status,'failed');assert.equal(result.artifact,null);assert.equal(result.review_outcome,undefined)
  }else{
   assert.equal(result.status,'completed');assert.equal(result.review_outcome,outcome)
   assert.equal(result.artifact.findings.length,outcome==='issues_found'?1:0)
   assert.equal(result.artifact.unknowns.length,outcome==='insufficient_evidence'?1:0)
   assert.ok(h.requests.filter(r=>r.sessionId==='main').some(r=>JSON.stringify(r.messages).includes(outcome)))
  }
 })
}


test('optional lg-chat activates after the main session and participates in the native tool loop',{timeout:15000},async t=>{
 const h=await harness(t,'chat',20,'lg','limited',true)
 assert.ok(!h.handle.agent.ctx.tools.get('lg_chat_read'))
 const chat=h.ctx.plugin(chatPlugin);await chat
 assert.ok(h.handle.agent.ctx.tools.get('lg_chat_read'))
 h.ctx.literaryChat.update('main',0,{goal:'作者刚调整的目标',mode:'idle',beats:[],tasks:[]},'author')
 h.handle.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:'按调整后的计划继续'}]}))
 await h.handle.agent.whenIdle()
 assert.equal(h.results.find(r=>r.name==='lg_chat_read').value.board.goal,'作者刚调整的目标')
 assert.equal(h.results.find(r=>r.name==='lg_chat_update').isError,false)
 assert.equal(h.ctx.literaryChat.read('main').board.goal,'主 Agent 接收作者调整')
 assert.equal(h.ctx.literaryChat.read('main').revision,2)
 assert.ok(h.requests.some(r=>JSON.stringify(r.messages).includes('作者最近调整 revision=1')))
 assert.ok(h.requests.every(r=>r.tools.some(t=>t.name==='lg_chat_update')))
 await chat.dispose()
 assert.ok(!h.handle.agent.ctx.tools.get('lg_chat_read'))
})


test('native main and members publish work progress before candidate completion',{timeout:15000},async t=>{
 const h=await harness(t,'progress',30,'lg','limited',true)
 const chat=h.ctx.plugin(chatPlugin);await chat
 const snapshots=[]
 h.ctx.on('tools/result',(exec,result)=>{if(exec.name==='lg_chat_progress'&&!result.isError)snapshots.push(h.ctx.literaryChat.read('main'))})
 h.handle.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:'按计划协作并在执行中汇报进展'}]}))
 await h.handle.agent.whenIdle()
 while(await h.ctx.subagents.waitForTreeWork(h.handle.agent))await h.handle.agent.whenIdle()
 assert.equal(snapshots.length,3,JSON.stringify(h.results.filter(r=>r.isError)))
 for(const snapshot of snapshots){
  const event=snapshot.activity.findLast(e=>e.source==='agent')
  assert.equal(event.summary,'正在核对本场人物认知')
  assert.ok(['starting','running'].includes(snapshot.members.find(m=>m.id===event.taskId).status))
 }
 const final=h.ctx.literaryChat.read('main')
 assert.equal(final.members.length,3);assert.ok(final.members.every(m=>m.status==='completed'))
 assert.equal(final.activity.filter(e=>e.source==='agent').length,3)
 assert.ok(final.activity.some(e=>e.summary==='开始处理作者任务'))
 assert.ok(h.requests.filter(r=>r.sessionId!=='main').every(r=>r.tools.some(t=>t.name==='lg_chat_progress')))
 assert.ok(h.requests.every(r=>JSON.stringify(r.messages).includes('文学创作工作面板')))
 await chat.dispose()
})

test('trial: author can acknowledge a future chapter without publishing or inventing a document',async t=>{
 const h=await harness(t,'blank',16,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 const chat=h.ctx.literaryChat,trials=h.ctx.literaryTeams.trials
 const board={...chat.read('main').board,mode:'planning',beats:[{id:'gate',title:'试探',status:'current',chapters:[
   {id:'later',number:101,note:'用水迹暗示有人。',status:'current',title:'桥头'}]}]}
 chat.update('main',0,board,'author')
 const reply=await ask(h,'按第101章章卡试写并独立审读。【工作板 v1】')
 const trial=trials.panel('main')
 assert.match(reply,/第 101 章试稿/)
 assert.equal(trial.status,'waiting')
 assert.equal(trial.hasTarget,false)
 const qty=h.requests.length
 assert.throws(()=>trials.save('main',trial.id,1),/不符/)
 assert.throws(()=>trials.retain('other',trial.id,1),/会话/)
 const kept=trials.retain('main',trial.id,1)
 assert.equal(kept.changesManuscript,false)
 assert.deepEqual(trials.retain('main',trial.id,1),kept)
 assert.equal(trials.panel('main').status,'retained')
 assert.equal(trials.panel('main').text,trial.text)
 assert.equal(h.requests.length,qty)
 assert.equal(h.db.prepare('select count(*) as n from document_versions').get().n,2)
})

for(const preset of ['lg','standard'])test(preset+' trial: write, review independently, repair one paragraph and recheck in separate native sessions',async t=>{
 const h=await harness(t,'blank',22,preset,'limited',true)
 await h.ctx.plugin(chatPlugin)
 const chat=h.ctx.literaryChat,teams=h.ctx.literaryTeams
 const board={...chat.read('main').board,mode:'planning',beats:[{id:'gate',title:'试探',status:'current',chapters:[
  {id:'two',number:2,note:'用水迹暗示有人。',status:'current',title:'桥头'},
  {id:'three',number:3,note:'不应读取这张卡',status:'planned',title:'秘密'}]}]}
 chat.update('main',0,board,'author')
 const reply=await ask(h,'按第2章章卡试写并独立审读，参考第1章。【工作板 v1】')
 assert.match(reply,/独立审读/,reply)
 const before=teams.trials.panel('main')
 assert.equal(before.status,'waiting')
 assert.equal(before.findings[0].paragraph,2)
 assert.ok(reply.includes(before.text))
 const tasks=teams.store.tasks('main')
 assert.deepEqual(tasks.map(t=>[t.role,t.trial.step]),[['analysis','evidence'],['writing','write'],['analysis','review']])
 const context=task=>h.results.find(r=>r.name==='lg_team_context'&&r.session===task.child).value
 assert.deepEqual(context(tasks[1]).inputs.map(v=>v.id),[tasks[0].id])
 assert.deepEqual(context(tasks[2]).inputs[0].artifact,{text:before.text})
 assert.doesNotMatch(JSON.stringify(tasks.map(context)),/不应读取这张卡|未来秘密|自检无误/)
 assert.equal(teams.trials.panel('someone'),undefined)
 assert.throws(()=>teams.trials.save('someone',before.id,1),/会话/)
 const command=before.findings[0].command
 const revised=await ask(h,command)
 const after=teams.trials.panel('main')
 assert.match(revised,/门缝渗进一线水。/,revised)
 assert.equal(after.text,before.text.replace('她很难过。','门缝渗进一线水。'))
 assert.deepEqual(after.findings,[])
 assert.equal(new Set(teams.store.tasks('main').map(t=>t.child)).size,5)
 assert.equal(teams.store.tasks('main').at(-1).inputs[0],teams.store.tasks('main').at(-2).id)
 const qty=h.requests.length
 const compare=answer=>teams.trials.compare('main',after.id,answer)
 const pair=compare()
 assert.equal(pair.revised,undefined)
 assert.deepEqual(compare(),pair)
 assert.deepEqual(new Set(pair.texts),new Set([before.text,after.text]))
 const response={key:pair.key,choice:'equal',use:'minor',reason:'合成场景仅测试评阅记录。'}
 assert.throws(()=>compare({...response,key:'old'}),/本次选择/)
 assert.throws(()=>compare({...response,reason:''}),/理由/)
 const rating=compare(response)
 assert.equal(pair.texts[rating.revised==='A'?0:1],after.text)
 assert.deepEqual(compare(response),rating)
 assert.throws(()=>compare({...response,choice:'A'}),/已评阅/)
 assert.equal(teams.trials.panel('main').rated,true)
 assert.equal(h.requests.length,qty)
 assert.match(await ask(h,command),/最新一次审读/)
 assert.equal(h.requests.length,qty)
 assert.throws(()=>teams.trials.save('main',before.id,1),/最新/)
 chat.update('main',1,{...board,goal:'作者改变安排'},'author')
 assert.throws(()=>teams.trials.save('main',after.id,2),/最新/)
 assert.throws(()=>teams.trials.save('main',after.id,1),/变化/)
 assert.throws(()=>compare(),/变化/)
 assert.match(await ask(h,'按第2章章卡试写并独立审读。【工作板 v1】'),/当前工作板版本/)
 assert.match(await ask(h,'按第2章章卡试写并独立审读，参考第2章。'),/早于目标章/)
 assert.equal(h.requests.length,qty)
 assert.equal(h.db.prepare('select count(*) as n from document_versions').get().n,2)
})

async function ask(h,text){
 h.handle.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text}]}))
 await h.handle.agent.whenIdle()
 while(await h.ctx.subagents.waitForTreeWork(h.handle.agent))await h.handle.agent.whenIdle()
 const message=h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='assistant/message')?.data
 return (message?.message??message)?.content?.find(b=>b.type==='text')?.text
}

for(const preset of ['standard','lg'])test(preset+' focused edit uses current instructions only and reserves one request before generation',async t=>{
 const h=await harness(t,'auto-plan',1,preset,'limited',true)
 await h.ctx.plugin(chatPlugin)
 const chat=h.ctx.literaryChat,store=h.ctx.literaryTeams.store
 const board={...chat.read('main').board,mode:'planning',beats:[{id:'gate',title:'巷口',status:'current',
  chapters:[{id:'a',number:4,note:'两人沿河走。',status:'current',title:'夜行'}]}]}
 chat.update('main',0,board,'author')
 const brief='只修改第4章的章卡，走到石桥下。不要委派。'
 const answer=await ask(h,brief)
 assert.match(answer,/两人沿河走到石桥下/)
 assert.equal(h.requests.length,1)
 const [request]=h.requests
 assert.equal(request.purpose,'lg-chat-card-edit')
 assert.equal(request.messages[0].content[0].text,brief)
 assert.doesNotMatch(JSON.stringify(request.messages),/Independent tool guidance retained/)
 assert.equal(store.requestSnapshot('main').conversation.by_role.coordinator,1)
 assert.equal(store.budgetBlocked(),true)
 assert.equal(store.tasks('main').length,0)
 await ask(h,'只调整第4章的章卡，改成白天。')
 assert.equal(h.requests.length,1)
 assert.equal(chat.read('main').revision,2)
})

for(const preset of ['standard','lg'])test(preset+' planning request uses a real member between the opening report and chapter cards',{timeout:15000},async t=>{
 const h=await harness(t,'auto-plan',20,preset,'limited',true)
 await h.ctx.plugin(chatPlugin)
 let live
 h.ctx.on('tools/result',exec=>{if(exec.name==='lg_team_context')live=h.ctx.literaryChat.read('main')})
 const reply=await ask(h,preset==='standard'?'在100章之后的内容，帮我做一个规划':'规划一下前后章节的内容')
 const panel=h.ctx.literaryChat.read('main')
 assert.equal(panel.members.length,1,JSON.stringify({reply,tools:h.results.map(r=>r.name)}))
 const [member]=panel.members
 assert.equal(member.role,'planning');assert.equal(member.status,'completed')
 assert.equal(h.ctx.literaryTeams.task(member.id).preset,'lg-planning')
 assert.equal(live.members[0].status,'running')
 assert.equal(live.revision,0)
 assert.equal(live.activity.find(e=>e.opening).steps[0].status,'running')
 assert.equal(h.requests[0].purpose,'lg-chat-opening-plan')
 for(const req of h.requests.filter(r=>r.purpose==='lg-chat-plan-integration')){
  assert.deepEqual(req.tools.map(t=>t.name).sort(),[...preset==='lg'?['ask_user_question']:[],'lg_chat_progress','lg_chat_read','lg_chat_update'])
 }
 assert.deepEqual(h.requests.slice(1,3).map(r=>r.sessionId),[member.child,member.child])
 assert.deepEqual(h.requests[1].tools.map(t=>t.name).sort(),['lg_chat_progress','lg_planning_submit','lg_team_context'])
 assert.deepEqual(h.results.filter(r=>r.session===member.child).map(r=>r.name),['lg_team_context','lg_planning_submit'])
 assert.equal(h.results.find(r=>r.name==='lg_team_result').value.id,member.id)
 assert.equal(panel.revision,1)
 const note=panel.board.beats[0].chapters[0].note
 assert.equal(note,planning.alternatives[0].premise)
 assert.ok(reply.includes(note));assert.match(reply,/工作板 v1/)
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
})

test('the native route carries a fresh Main contract into the child before it starts and assesses the result before and after save',async t=>{
 const titles=['核实城门是否已经关闭','整理第3章卡']
 const contract={stepKinds:['evidence','cards'],optionCount:3,checks:['门的开闭状态']}
 const h=await harness(t,'auto-plan',20,'standard','limited',true,null,{opening:{titles,contract},response:planning})
 await h.ctx.plugin(chatPlugin)
 // The empty second slot must not leak the later version or become a new chapter 2.
 h.db.exec("UPDATE documents SET sequence=3 WHERE id=2; INSERT INTO documents VALUES(9,'chapter','draft',2,9,'第二章');INSERT INTO document_versions VALUES(9,9,'')")
 const text=await ask(h,'帮我规划一下第 2 章之后的内容')
 const parent=h.requests.find(r=>r.purpose==='lg-chat-opening-plan')
 assert.match(parent.system,/"anchorAvailable":false/)
 assert.match(parent.system,/"latest":1/)
 const context=h.results.find(r=>r.name==='lg_team_context').value.source
 const frozen=context.plan.contract
 assert.equal(frozen.optionCount,3)
 assert.deepEqual(frozen.checks,contract.checks)
 assert.deepEqual(frozen.deliverables.map(d=>d.title),titles)
 assert.equal(h.results.find(r=>r.name==='lg_chat_progress').value.contract.optionCount,3)
 assert.deepEqual(context.chapters.map(ch=>ch.number),[1])
 assert.deepEqual(context.narrative.missing,[2])
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
 assert.equal(h.ctx.literaryTeams.store.tasks('main')[0].option_count,3)
 assert.equal(h.results.filter(r=>r.isError).length,0)
 const snapshot=h.ctx.literaryChat.read('main')
 assert.equal(snapshot.members[0].delivery.status,'partial')
 assert.equal(snapshot.revision,1)
 const reports=snapshot.activity.filter(e=>e.steps)
 assert.deepEqual(reports.at(-2).steps.map(s=>s.status),['missing','running'])
 assert.deepEqual(reports.at(-1).steps.map(s=>s.status),['missing','partial'])
 assert.equal(snapshot.activity.findLast(e=>e.summary==='本轮执行结束'&&e.role==='coordinator').status,'missing')
 assert.ok(text.includes('1 / 3 个独立候选')&&text.includes(snapshot.board.beats[0].chapters[0].note))
})


for(const [route,name] of [
 ['expand','Main can expand the verified choice directly, with the original evidence and no second member'],
 ['new-check','a new check overrides a request to expand, and reaches a second planning member'],
 ['opening','a malformed post-choice opening retains the selected scope and still dispatches a planner on author retry'],
 ['normal','native two-turn route: Main can ask first, then carry the exact chosen branch and verify the changed text'],
 ['recover','an explicit continuation returns to the failed child with the original contract, not to a Main-only expansion'],
 ['malformed','a malformed conversion resumes the actual opening and verifies a single card on explicit retry'],
 ['long','the selected member returns chapter ranges without retyping JSON or the chosen proposal'],
 ['remap','one member repairs excessive references and out-of-range notes without repeating its outline'],
 ['correction','a sealed invalid submission is corrected by the same child, locking the accepted sections'],
 ['multi','an explicit long repair retains the same assignment and only writes after all 30 cards are checked'],
 ['changed','a changed manuscript blocks continuation even when the old choice and working board still match']
])test(name,async t=>{
 const direct=route==='expand'||route==='new-check'
 const recover=['recover','malformed','multi','changed'].includes(route),multi=['multi','long','correction','remap','opening'].includes(route)
 const evidence=[{check:1,chapter:1,paragraph:1,quote:'城门已经关闭'}]
 const other={id:'b',title:'等过第3章的雨',premise:'主角避开门口绕到桥头',beats:['桥头等人'],tradeoffs:['晚一步']}
 const assignment={
   opening:{titles:['核实城门状态','比较两条路线','请作者选路线','安排第3章卡'],
     contract:{stepKinds:['evidence','options','choice','cards'],optionCount:2,checks:['城门是否开着']}},
   response:{...planning,evidence,alternatives:[planning.alternatives[0],other]},
   integrate:({state})=>({revision:state.revision,decision:{title:'走哪条线？',note:'等雨会晚一步。'}})
 }
 const outline=[{from:3,to:10,title:'桥头',summary:'等人'},{from:11,to:32,title:'进城',summary:'躲雨'}]
 if(route==='opening')other.beats=['第3—10章：她在桥头等到雨停','第11—32章：她在桥头等到雨停']
 if(multi){
   assignment.opening.titles[3]=recover?'写入第3—32章卡':'按所选方向拟卡'
   assignment.refinement=['摘要|在桥上等雨停','情节|3-10|桥头|等人','情节|11-32|进城|躲雨','依据|1|1|1',recover?'':'交稿'].join('\n')
 }
 if(route==='remap'){
   const draft=assignment.refinement.replace('交稿',[
     '依据|1|1|1|城门','依据|1|1|1|已经','依据|1|1|1|关闭','依据|1|1|3',
     '待核|1|来人身份','待核|2|开门时刻','交稿'
   ].join('\n'))
   assignment.refinement=(opts,step)=>{
     if(step===1)return draft
     const data=JSON.parse(opts.messages[0].content[0].text)
     assert.equal(data.source,undefined)
     assert.deepEqual(data.notes,['来人身份','开门时刻'])
     assert.deepEqual(data.choices.map(c=>[c.check,c.passages.length]),[[1,5]])
     return '选引|1\n归类|0,1'
   }
 }
 if(route==='correction'){
   const good=assignment.refinement
   assignment.refinement=(opts,step)=>{
     if(step===1)return good.replace('交稿','依据|1|1|1\n'.repeat(4)+'交稿')
     const {repair}=JSON.parse(opts.messages[0].content[0].text)
     assert.deepEqual(repair.only,[1])
     assert.match(repair.reason,/最多 4|至多 4/)
     return '依据|1|1|1\n交稿'
   }
 }
 const h=await harness(t,'auto-plan',18,'standard','limited',true,null,assignment)
 if(!h.ctx.get('sessionQuery'))await h.ctx.plugin(SessionQuery)
 await h.ctx.plugin(chatPlugin)
 h.db.exec("UPDATE documents SET sequence=3 WHERE id=2; INSERT INTO documents VALUES(9,'chapter','draft',2,9,'第二章'); INSERT INTO document_versions VALUES(9,9,'')")
 h.db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('城门已经关闭。\n'+'夜雨。'.repeat(250)+'\n第三段留给巡夜人。')
 const first=await ask(h,'规划第2章之后的内容')
 const panel=h.ctx.literaryChat.read('main')
 assert.equal(panel.revision,1,JSON.stringify({first,errors:h.results.filter(r=>r.isError)}))
 assert.deepEqual(panel.board.beats,[])
 const [item]=panel.board.tasks
 assert.deepEqual(item.choices,['门下',other.title])
 assert.equal(item.status,'waiting')
 const reports=panel.activity.filter(a=>a.steps)
 assert.deepEqual(reports.at(-2).steps.map(s=>s.status),['missing','done','running','queued'])
 assert.deepEqual(reports.at(-1).steps.map(s=>s.status),['missing','done','waiting','queued'])
 assert.equal(reports.at(-1).outcome.checked,1)
 assert.deepEqual(reports.at(-2).material.chapters,[{number:1,version:1,paragraphs:3}])
 assert.equal(reports.at(-2).material.checks[0].locations[0].paragraph,1)
 assert.ok(!JSON.stringify(reports.at(-2).material).includes('夜雨'))
 assert.ok(first.includes(other.premise)&&first.includes(other.beats[0])&&first.includes('Waiting'))
 const req=h.requests.find(r=>r.purpose==='lg-chat-plan-integration')
 const payload=req.messages.at(-1).content[0].text
 const report=JSON.parse(payload.slice(payload.indexOf('\n')+1))
 const memberSource=h.results.find(r=>r.name==='lg_team_context').value.source
 assert.deepEqual(report.basis.chapters,memberSource.chapters)
 assert.equal(report.basis.chapters[0].paragraphs[0].text,'城门已经关闭。')
 assert.deepEqual(report.basis.checks,[{question:'城门是否开着',citations:evidence}])
 assert.equal(report.basis.path,undefined)
 assert.deepEqual(req.tools.map(t=>t.name),['lg_chat_update'])
 assert.deepEqual(req.tools[0].parameters.required,['revision','decision'])
 const note='她在桥头等到雨停。'+(route==='malformed'?'等'.repeat(1242)+'回头':'')
 let malformed=route==='malformed',retryCommand
 if(recover&&!multi)assignment.rejectOnce=true
 assignment.response={...planning,evidence,alternatives:[{...other,beats:[note]}]}
 assignment.opening={titles:['按作者的决定改为等雨','写入第3章卡'],
   contract:{stepKinds:['outline','cards'],optionCount:1,checks:['城门是否开着']}}
 if(route==='long'||route==='correction'||route==='remap'){
   assert.equal(reports[0].contract.cards,undefined)
   assignment.opening.titles[1]='整理所选路线章卡'
   assignment.opening.contract.cardRange={from:3,to:32}
 }
 if(route==='opening'){
   assignment.rejectOpening=true
   assignment.opening={titles:['细化桥头走向','交回完整章卡']}
 }
 if(direct)assignment.opening.contract.selection='expand'
 if(route==='new-check')assignment.opening.contract.checks.push('巡夜人在哪里')
 assignment.integrate=({state,results})=>{
   const draft=results.findLast(r=>r.value?.candidateId)?.value
   if(draft&&multi)return {revision:state.revision,verification:{candidateId:draft.candidateId,
     coverage:draft.changedChapters.map(({number})=>({chapter:number,passage:'桥头等到雨停',check:'没有去门口。'})),
     evidenceReview:[{index:1,verdict:'supported',passage:'城门',reason:'城门已经关闭。'}]}}
   if(draft)return {revision:state.revision,verification:{candidateId:draft.candidateId,chapter:3,passage:'桥头等到雨停',check:'没有去门口。'}}
   if(multi){
     assert.equal(state.revision,2)
     assert.equal(state.board.beats.length,0)
     assert.ok(state.members.at(-1).status==='completed')
     const from=results.findLast(r=>r.value?.next?.from)?.value.next.from??3
     return {revision:state.revision,batch:{from,chapters:Array.from({length:6},(_,i)=>({
       title:'等雨'+(from+i),note
     }))}}
   }
   if(malformed){malformed=false;throw Error('MALFORMED_RESPONSE')}
   return {revision:state.revision,card:{plot:'桥头',summary:'避开门口。',title:'等雨',note}}
 }
 let second=await ask(h,'【作者答复 '+item.id+'】\n'+item.title+'\n决定：'+other.title)
 if(route==='opening'){
   const waiting=h.ctx.literaryChat.read('main')
   assert.equal(waiting.members.length,1)
   assert.equal(waiting.board.beats.length,0)
   const action=unfinishedChoice(waiting)
   assert.equal(action?.reopen,true)
   assert.equal(action?.answer,other.title)
   assert.equal(unfinishedChoice({...waiting,revision:3}),undefined)
   const count=h.requests.length
   second=await ask(h,action.command)
   assert.equal(h.requests[count].purpose,'lg-chat-opening-plan')
   assert.deepEqual(h.requests[count].tools,[])
   assert.equal(h.ctx.literaryChat.read('main').activity.findLast(e=>e.opening).format,'main-public-lines')
   assert.ok(h.requests[count].system.includes('第 3—32 章'))
   assert.notEqual(h.requests[count+1].sessionId,'main')
 }
 const memberInputs=h.results.filter(r=>r.name==='lg_team_context').map(job=>h.requests.find(r=>r.sessionId===job.session))
 if(direct){
   const openings=h.requests.filter(r=>r.purpose==='lg-chat-opening-plan')
   assert.equal(openings[0].tools[0].parameters.properties.contract.properties.selection,undefined)
   assert.deepEqual(openings[1].tools[0].parameters.properties.contract.properties.selection.enum,['expand','refine'])
   assert.ok(JSON.stringify(openings[1].messages).includes(other.premise))
   const last=h.ctx.literaryChat.read('main')
   assert.equal(last.revision,3,second)
   assert.equal(last.activity.findLast(e=>e.opening).contract.selection,route==='expand'?'expand':'refine')
   assert.equal(last.board.beats[0].chapters[0].note,note)
   assert.equal(last.board.tasks[0].status,'done')
   assert.ok(last.activity.some(e=>e.key==='verified:3'))
   assert.ok(second.includes('工作板 v3')&&second.includes(note))
   if(route==='expand'){
     assert.equal(memberInputs.length,1)
     assert.equal(last.members.length,1)
     const reused=last.activity.find(e=>e.key.startsWith('reuse:'))
     assert.deepEqual(reused.material.selection,{title:other.title,beats:other.beats,earlier:[]})
     assert.equal(reused.outcome.checked,1)
     assert.equal(reused.outcome.expected,1)
     return
   }
 }
 assert.equal(memberInputs.length,2)
 for(const [i,request] of memberInputs.entries()){
   const params=request.tools.find(t=>t.name==='lg_planning_submit').parameters.properties
   assert.equal(params.alternatives.maxItems,[2,1][i])
   assert.deepEqual(params.evidence.items.properties.chapter.enum,[1])
   const progress=request.tools.find(t=>t.name==='lg_chat_progress').parameters
   assert.deepEqual(Object.keys(progress.properties),['summary'])
   assert.equal(progress.properties.summary.maxLength,240)
 }
 assert.equal(h.ctx.tools.get('lg_planning_submit').parameters.properties.alternatives.maxItems,undefined)
 assert.ok(h.ctx.tools.get('lg_chat_progress').parameters.properties.steps)
 const selected=h.results.filter(r=>r.name==='lg_team_context')[1]?.value.source
 assert.equal(selected?.plan.authorAnswer,other.title,second)
 assert.equal(selected.plan.previous.selected,other.id)
 assert.deepEqual(selected.plan.previous.locations,[{check:1,chapter:1,paragraph:1}])
 if(route==='new-check')assert.deepEqual(selected.plan.contract.checks,['城门是否开着','巡夜人在哪里'])
 assert.deepEqual(selected.plan.previous.alternatives,[other])
 assert.equal(selected.plan.previous.brief,'规划第2章之后的内容')
 assert.deepEqual(selected.chapters,memberSource.chapters,'chapter number in a label must not expand scope')
 assert.equal(selected.plan.revision,2)
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
 if(multi){
   assert.deepEqual(selected.plan.contract.cards,{from:3,to:32,total:30})
   const meter=h.ctx.literaryTeams.store.requestSnapshot('main')
   assert.equal(meter.budget.used,h.requests.length)
   const attempts=recover?3:route==='correction'||route==='remap'?2:1
   assert.equal(meter.conversation.by_role.planning,3+attempts)
   const compact=h.requests.filter(r=>r.purpose==='lg-team-refinement')
   assert.equal(compact.length,attempts)
   assert.ok(compact.every(r=>r.sessionId===compact[0].sessionId))
   assert.equal(compact[0].tools?.length??0,0)
   assert.deepEqual(JSON.parse(compact[0].messages[0].content[0].text).source,selected)
   assert.equal(h.requests.filter(r=>r.sessionId===compact[0].sessionId).length,attempts+1)
   if(!recover){
     const latest=h.ctx.literaryTeams.store.taskForChild(compact[0].sessionId)
     assert.equal(latest.status,'completed',JSON.stringify({second,error:latest.error,correction:latest.correction}))
     assert.deepEqual(latest.sections,outline)
     assert.equal(latest.artifact.alternatives[0].id,other.id)
     if(route==='remap'){
       assert.equal(latest.rejections,1)
       assert.deepEqual(latest.artifact.open_questions,['来人身份','第 1 项 · 开门时刻'])
       assert.equal(JSON.parse(compact[1].messages[0].content[0].text).task_id,latest.id)
     }
     assert.deepEqual(latest.artifact.evidence,[{...evidence[0],quote:'城门已经关闭。'}])
   }
 }
 if(recover){
   const failed=h.ctx.literaryChat.read('main')
   assert.equal(failed.revision,2)
   assert.equal(failed.board.beats.length,0)
   assert.match(second,/已保留原任务/)
   const task=failed.members.at(-1)
   assert.equal(task.status,'failed')
   const retry=unfinishedChoice(failed)
   assert.equal(retry?.answer,other.title)
   assert.equal(unfinishedChoice({...failed,revision:3}),undefined)
   assert.equal(unfinishedChoice({...failed,activity:[...failed.activity,{role:'coordinator',ended:true,status:'done'}]}),undefined)
   assert.equal(unfinishedChoice({...failed,conversationView:{answers:{[item.id]:{title:item.title,answer:'其他',seq:0}}}}),undefined)
   if(route==='changed'){
     h.db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('城门已经敞开。')
     const attempt=await ask(h,retry.command)
     assert.match(attempt,/已变化/)
     assert.equal(h.ctx.literaryChat.read('main').revision,2)
     assert.equal(h.results.filter(r=>r.name==='lg_team_context').length,2)
     return
   }
   if(multi)assignment.refinement+='交稿'
   assignment.opening.contract.checks=['核对新问题','城门是否开着']
   const callCount=h.requests.length
   retryCommand=retry.command
   second=await ask(h,retryCommand)
   const resumedRequest=h.requests[callCount]
   assert.equal(resumedRequest?.sessionId,task.child,second)
   if(multi){
     const receipt=JSON.parse(resumedRequest.messages[0].content[0].text)
     assert.equal(receipt.task_id,task.id)
     assert.deepEqual(receipt.source,selected)
     assert.equal(resumedRequest.purpose,'lg-team-refinement')
   }else assert.ok(JSON.stringify(resumedRequest.messages).includes('继续原任务 '+task.id))
   const repaired=h.ctx.literaryTeams.store.task(task.id)
   assert.equal(repaired.status,'completed',second)
   assert.equal(repaired.child,task.child)
   assert.equal(repaired.continuations,1)
   assert.equal(h.ctx.literaryTeams.store.tasks('main').length,2)
   if(route==='malformed'){
     const interrupted=h.ctx.literaryChat.read('main')
     assert.equal(interrupted.revision,2)
     assert.equal(interrupted.board.beats.length,0)
     const resume=unfinishedChoice(interrupted)
     assert.equal(resume?.member,false)
     assert.notEqual(resume.command,retryCommand)
     retryCommand=resume.command
     const count=h.requests.length
     second=await ask(h,retryCommand)
     assert.deepEqual(h.requests.slice(count).map(r=>r.purpose),['lg-chat-plan-integration','lg-chat-plan-integration'])
     assert.equal(h.requests[count].reasoningEffort,'off')
     assert.deepEqual(h.requests[count].tools[0].parameters.required,['revision','card'])
   }
   const call=h.requests.findLast(r=>r.purpose==='lg-chat-plan-integration')
   const message=call.messages.at(-1).content[0].text
   const restored=JSON.parse(message.slice(message.indexOf('\n')+1))
   assert.equal(restored.repaired,true)
   assert.equal(restored.task_id,task.id)
   assert.deepEqual(restored.contract,selected.plan.contract)
   const verification=call.tools[0].parameters.properties.verification
   assert.deepEqual(verification.properties.candidateId.enum,[restored.draft.candidateId])
   if(multi){
     assert.deepEqual(restored.draft.plots,[
       {title:'桥头',note,from:3,to:10},{title:'进城',note,from:11,to:32}
     ])
     assert.equal(restored.draft.chapters.length,30)
     assert.deepEqual(restored.draft.chapters.map(c=>c.number),Array.from({length:30},(_,i)=>i+3))
     assert.deepEqual(restored.outline,outline)
     assert.equal(verification.properties.coverage.minItems,30)
     assert.equal(verification.properties.coverage.maxItems,30)
     assert.deepEqual(verification.properties.coverage.items.properties.chapter.enum,restored.draft.chapters.map(c=>c.number))
   }else assert.deepEqual(verification.properties.chapter.enum,[3])
   assert.equal(restored.draft.chapters[0].note,note)
   assert.deepEqual(restored.artifact.alternatives,repaired.artifact.alternatives)
   assert.deepEqual(restored.basis.previous.alternatives,[other])
   assert.deepEqual(restored.basis.previous.locations,[{check:1,chapter:1,paragraph:1}])
   assert.equal(restored.basis.checks.length,1)
   assert.equal(restored.basis.checks[0].citations[0].check,1)
   assert.equal(h.results.filter(r=>r.name==='lg_team_context').length,2)
   assert.deepEqual(call.tools.map(t=>t.name),['lg_chat_update'])
 }
 const saved=h.ctx.literaryChat.read('main')
 assert.equal(saved.revision,3,second)
 assert.equal(unfinishedChoice(saved),undefined)
 assert.equal(saved.board.tasks[0].status,'done')
 assert.equal(saved.board.beats[0].chapters[0].note,note)
 if(multi){
   assert.deepEqual(saved.board.beats.map(b=>b.chapters.length),[8,22])
   const pages=saved.activity.filter(e=>e.key.startsWith('batch:'))
   assert.deepEqual(pages.map(r=>r.outcome.drafted),[6,12,18,24])
   assert.deepEqual(saved.activity.find(e=>e.outline)?.outline,outline)
   assert.ok(pages.every(r=>r.steps.find((_,i)=>r.outcome.kinds[i]==='outline')?.status==='done'))
   assert.equal(saved.activity.findLast(e=>e.steps).steps.at(-2).status,'done')
   assert.ok(pages.every(r=>r.outcome.changedCards===0&&r.steps.at(-1).status==='running'))
   assert.equal(saved.activity.findLast(e=>e.steps).outcome.changedCards,30)
   assert.ok(second.includes('第 32 章'))
 }
 assert.ok(second.includes(note)&&second.includes('工作板 v3')&&second.includes(other.title))
 const draft=saved.activity.find(e=>e.key.startsWith('draft:'))
 assert.equal(draft.steps.at(-1).status,'running')
 assert.equal(draft.outcome.changedCards,0)
 const verified=saved.activity.find(e=>e.key==='verified:3')?.review
 const anchor={chapter:3,passage:'桥头等到雨停',check:'没有去门口。'}
 if(multi){
   assert.deepEqual(verified.coverage,Array.from({length:30},(_,i)=>({...anchor,chapter:i+3})))
   assert.deepEqual(verified.scope,{mode:'full',numbers:verified.coverage.map(c=>c.chapter),questions:[1]})
   assert.deepEqual(saved.board.beats.map(b=>b.note),[note,note])
 }else assert.deepEqual(verified,anchor)
 assert.equal(saved.activity.findLast(e=>e.steps).outcome.status,'missing')
 assert.equal(h.results.filter(r=>r.isError&&!(recover&&r.name==='lg_planning_submit')).length,0)
 if(recover){
   const calls=h.requests.length
   const attempt=await ask(h,retryCommand)
   assert.match(attempt,/原方案或工作板已变化/)
   assert.equal(h.requests.length,calls)
   assert.equal(h.ctx.literaryChat.read('main').revision,3)
 }
})

test('citation repair binds only erroneous checks in the original member and keeps both plots intact',async t=>{
 const contract={optionCount:2,stepKinds:['evidence','options','choice','cards'],checks:['守卫的位置','她是否确定']}
 const a={check:1,chapter:1,paragraph:1,quote:'守卫仍在桥上'},b={check:2,chapter:1,paragraph:1,quote:'她以为'}
 const initial={...planning,alternatives:[...planning.alternatives,{...planning.alternatives[0],id:'b',title:'另一条路',beats:['过桥前折返']}],
   evidence:[a,...Array(5).fill(b)]}
 const h=await harness(t,'auto-plan',15,'standard','limited',true,null,{
   opening:{titles:['查证守卫位置','比较两条路线','请作者选择','整理第3章卡'],contract},response:step=>step===1?initial:step===2?{evidence:[a]}:{evidence:[b]},
   integrate:()=>({revision:0,decision:{title:'要过桥吗？',note:'选择方向'}})
 })
 await h.ctx.plugin(chatPlugin)
 const answer=await ask(h,'参考第1章的正文，规划第三章')
 const tasks=h.ctx.literaryTeams.store.tasks('main')
 assert.equal(tasks.length,1,answer)
 const [member]=tasks
 const attempts=h.results.filter(r=>r.name==='lg_planning_submit')
 assert.equal(attempts.length,3,answer)
 assert.equal(attempts.every(r=>r.session===member.child),true)
 assert.match(attempts[0].content[0].text,/只提交第 2 题/)
 assert.doesNotMatch(attempts[0].content[0].text,/重交完整/)
 assert.ok(attempts[1].isError)
 assert.equal(member.status,'completed',answer)
 assert.equal(member.evidenceDraft,undefined)
 assert.deepEqual(member.artifact,{...initial,evidence:[a,b]})
 const calls=h.requests.filter(r=>r.sessionId===member.child)
 for(const call of calls.slice(-2)){
   const tool=call.tools.find(t=>t.name==='lg_planning_submit')
   assert.deepEqual(Object.keys(tool.parameters.properties),['evidence'])
   assert.deepEqual(tool.parameters.properties.evidence.items.properties.check.enum,[2])
 }
 assert.ok(h.ctx.tools.get('lg_planning_submit').parameters.properties.alternatives)
})
test('a rejected planning member receives joint diagnostics, and its safe reason survives the per-member stop',async t=>{
 const contract={optionCount:1,stepKinds:['evidence','cards'],checks:['城门的状态']}
 const wrong={...planning,alternatives:[planning.alternatives[0],{id:'two',title:'另一条路',premise:'不同',beats:['场景']}],
   evidence:[{check:1,chapter:20,paragraph:1,quote:'not supplied'}]}
 const h=await harness(t,'auto-plan',15,'standard','limited',true,null,{opening:{contract},response:wrong})
 await h.ctx.plugin(chatPlugin)
 const text=await ask(h,'参考第1章的正文，规划第三章')
 const attempts=h.results.filter(r=>r.name==='lg_planning_submit')
 assert.ok(attempts.length>0)
 const feedback=attempts[0].content[0].text
 for(const phrase of ['只交 1 个方向','tradeoffs','第 20 章没有提供正文','第 1 章'])assert.ok(feedback.includes(phrase),feedback)
 assert.doesNotMatch(feedback,/not supplied/)
 assert.match(text,/最多 6 次请求/)
 assert.match(text,/第 20 章没有提供正文/)
 assert.doesNotMatch(text,/UNKNOWN|not supplied/)
 const panel=h.ctx.literaryChat.read('main')
 assert.equal(panel.revision,0)
 assert.equal(panel.members[0].status,'failed')
 assert.equal(unfinishedChoice(panel),undefined)
 assert.equal(panel.recovery.exhausted,true)
 assert.equal(panel.activity.findLast(e=>e.steps).outcome.status,'failed')
 assert.equal(h.handle.agent.session.snapshotEvents().findLast(e=>e.type==='turn/end').data.reason.kind,'error')
})

test('tasks-only board save is legal for actionable author review without manufactured chapter progress',async t=>{
 const item={id:'review',title:'要公开信件吗？',kind:'author_review',status:'waiting',choices:['公开','保密']}
 const assignment={response:planning,integrate:({state})=>({revision:state.revision,board:{...state.board,tasks:[item]}})}
 const h=await harness(t,'auto-plan',8,'standard','limited',true,null,assignment)
 await h.ctx.plugin(chatPlugin)
 const text=await ask(h,'帮我规划第三章')
 const state=h.ctx.literaryChat.read('main')
 assert.equal(state.revision,1)
 assert.equal(state.board.beats.length,0)
 assert.equal(state.board.tasks[0].status,'waiting')
 assert.match(text,/Waiting/)
 assert.equal(state.activity.findLast(e=>e.steps).steps.at(-1).status,'queued')
 assert.equal(h.results.filter(r=>r.isError).length,0)
})

test('planning request for alternatives passes the frozen brief and references only selected chapters',async t=>{
 const h=await harness(t,'auto-plan',20,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 const question='请参考第一章的正文，规划第3章，给出两个方案。'
 const reply=await ask(h,question)
 const record=h.results.find(r=>r.name==='lg_team_context')?.value
 assert.equal(record.source.brief,question)
 assert.equal(record.source.plan.revision,0)
 assert.deepEqual(record.source.chapters.map(c=>c.number),[1])
 assert.match(record.source.chapters[0].paragraphs[0].text,/城门/)
 assert.equal(record.source.path,undefined)
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
 const task=h.ctx.literaryTeams.store.tasks('main')[0]
 assert.equal(task.artifact.alternatives.length,2)
 assert.equal(h.ctx.literaryTeams.overview().budget.used,h.requests.length)
 assert.ok(reply.includes(planning.alternatives[0].premise))
})

test('planning route works without a chapter on an empty board and ends with the turn',async t=>{
 const h=await harness(t,'auto-plan',20,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 const reply=await ask(h,'帮我设计一个雨夜渡口相遇的场景')
 assert.match(reply,/收到候选/)
 const context=h.results.find(r=>r.name==='lg_team_context').value.source
 assert.deepEqual(context.chapters,[])
 assert.deepEqual(context.plan.board.beats,[])
 const n=h.ctx.literaryTeams.overview().budget.used
 assert.equal(n,h.requests.length)
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
 await ask(h,'上一条只是讨论，解释一下你的意思')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,1)
 assert.equal(h.ctx.literaryTeams.overview().budget.used,n)
 assert.notEqual(h.requests.at(-1).purpose,'lg-chat-plan-integration')
})

for(const problem of ['budget','no candidate','missing source','author edit','source edit'])test('planning failure cannot produce a Main-only chapter card: '+problem,{timeout:15000},async t=>{
 const h=await harness(t,problem==='no candidate'?'plan-empty':'auto-plan',problem==='budget'?1:20,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 if(problem==='missing source')h.db.exec("UPDATE document_versions SET content='' WHERE id=1")
 h.ctx.on('tools/result',exec=>{
  if(exec.name!=='lg_planning_submit')return
  const chat=h.ctx.literaryChat
  if(problem==='author edit')chat.update('main',0,{...chat.read('main').board,goal:'作者改变了本场目标'},'author')
  if(problem==='source edit')h.db.exec("UPDATE document_versions SET content='原文更新' WHERE id=1")
 })
 const reply=await ask(h,'请参考第1章正文，规划第3章')
 assert.match(reply,/规划未完成|旧规划候选已停止使用/)
 assert.ok(!h.requests.some(r=>r.purpose==='lg-chat-plan-integration'))
 assert.ok(!h.results.some(r=>r.name==='lg_chat_update'))
 const panel=h.ctx.literaryChat.read('main')
 assert.deepEqual(panel.board.beats,[])
 assert.equal(panel.revision,problem==='author edit'?1:0)
 if(problem==='author edit')assert.equal(panel.board.goal,'作者改变了本场目标')
 assert.equal(panel.members.length,problem==='missing source'?0:1)
  if(problem==='no candidate'){
    const returned=panel.activity.findLast(e=>e.role==='planning'&&e.summary==='本轮执行结束')
    assert.equal(returned.status,'failed')
    assert.ok(!panel.activity.findLast(e=>e.steps).steps.some(s=>s.status==='done'))
  }
 if(problem==='budget')assert.equal(h.requests.length,1)
})

for(const verb of ['分析','检查','核对','审读'])test('planning reads only the explicit source before planning: '+verb,async t=>{
 const h=await harness(t,'auto-plan',20,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 const reply=await ask(h,'先'+verb+'第1章的人物认知，再规划第3章的情节')
 const tasks=h.results.filter(r=>r.name==='lg_team_delegate').map(r=>h.ctx.literaryTeams.task(r.value.id))
 assert.deepEqual(tasks.map(t=>t.role),['analysis','planning'])
 assert.deepEqual(h.requests.filter(r=>r.sessionId!=='main').map(r=>r.sessionId),[tasks[0].child,tasks[0].child,tasks[1].child,tasks[1].child])
 assert.deepEqual(tasks[1].inputs,[tasks[0].id])
 const integrated=h.requests.find(r=>r.purpose==='lg-chat-plan-integration')
 assert.ok(JSON.stringify(integrated.messages).includes('城门已经关闭。她以为守卫仍在桥上。'))
 assert.equal(tasks[1].source_id,tasks[0].source_id)
 const context=h.results.find(r=>r.session===tasks[1].child&&r.name==='lg_team_context').value
 assert.equal(context.inputs[0].artifact.summary,analysis.summary)
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
 assert.match(reply,/她发现新脚印/)
})

test('planning failure after handoff rejects manuscript changes during Main integration',async t=>{
 const h=await harness(t,'auto-plan',20,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 h.ctx.on('tools/result',(exec,result)=>{
  if(exec.name==='lg_chat_progress'&&result.value?.steps&&!result.value.openingPlan)h.db.exec("UPDATE document_versions SET content='临时改稿' WHERE id=1")
 })
 const reply=await ask(h,'参考第1章的正文，帮我规划第3章')
 assert.match(reply,/已变化|重新规划/)
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,1)
})

test('planning refusal and unregistered sessions stay in the ordinary conversation',async t=>{
 const h=await harness(t,'blank',10,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 for(const input of ['请你自己规划，不要派成员，拆成三章','总结101章内容，向我说明整体规划','查看你之前的情节规划']){
  assert.match(await ask(h,input),/直接讨论/)
 }
 await h.ctx.workingDirectory.set(h.handle.agent,tmpdir())
 assert.match(await ask(h,'请帮我规划下一章'),/直接讨论/)
 assert.ok(!h.results.length)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.ctx.literaryTeams.store.session('main'),undefined)
})

test('planning route in LG does not start a new chapter card to explain an old one',async t=>{
 const h=await harness(t,'blank',10,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 for(const question of ['总结101章内容，向我说明整体规划','说说你之前为什么重新规划了第3章','查看目前的第1章章卡']){
  assert.match(await ask(h,question),/直接讨论/)
 }
 assert.ok(h.requests.every(r=>!r.purpose))
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
})

test('planning refusal still blocks a voluntary tool call after preparation, then releases the guard',async t=>{
 const h=await harness(t,'auto-plan',10,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 const agent=h.handle.agent
 async function use(name,args){
  const result=await h.ctx.tools.execute({agent,signal:new AbortController().signal,calls:[
   {type:'tool-call',id:'manual-'+name,name,arguments:JSON.stringify(args)}]})
  return result.results[0].result
 }
 let refusal
 h.ctx.on('llm/stream',async function*(options,next){
  if(options.sessionId==='main'&&!refusal){
   const prepared=await use('lg_team_prepare',{chapters:[1],through_chapter:1,brief:'核对开头'})
   refusal=await use('lg_team_delegate',{role:'planning',source_id:prepared.value.source_id,objective:'另行规划',inputs:[],operation:'attempt'})
  }
  yield* next()
 },{prepend:true})
 await ask(h,'只让你规划下一章，不要委派')
 assert.equal(refusal?.isError,true)
 assert.match(JSON.stringify(refusal.content),/独立处理/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 await ask(h,'现在可以让规划成员安排下一章')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,1)
 assert.equal(h.ctx.literaryChat.read('main').revision,1)
})

for(const preset of ['standard','lg'])test(preset+' chapter review delegates before Main answers and exposes the real member to the panel',{timeout:15000},async t=>{
 const h=await harness(t,'blank',20,preset,'limited',true)
 await h.ctx.plugin(chatPlugin)
 let live
 h.ctx.on('tools/result',exec=>{if(exec.name==='lg_team_context')live=h.ctx.literaryChat.read('main').members[0]})
 const reply=await ask(h,'分析一下第1章合理不合理')
 const panel=h.ctx.literaryChat.read('main')
 assert.equal(panel.members.length,1,JSON.stringify({reply,results:h.results,errors:h.handle.agent.session.snapshotEvents().filter(e=>e.type==='turn/end').map(e=>e.data.reason)}))
 assert.equal(panel.agentPreset,preset)
 assert.equal(live.status,'running')
 assert.equal(panel.members[0].role,'analysis')
 assert.equal(panel.members[0].status,'completed')
 assert.match(reply,/她以为守卫仍在桥上/)
 assert.deepEqual(h.requests.map(r=>r.sessionId),[live.child,live.child,'main'])
 assert.equal(h.requests.at(-1).purpose,'lg-team-chapter-review')
 const sent=JSON.parse(h.requests.at(-1).messages.at(-1).content[0].text)
 assert.deepEqual(sent.passages,[{chapter:1,paragraph:1,excerpt:'城门已经关闭。她以为守卫仍在桥上。'}])
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
 assert.ok(h.results.some(r=>r.name==='lg_team_result'&&r.value?.source.chapters[0].version_id===1))
 assert.equal(h.ctx.literaryTeams.store.requestSnapshot('main').conversation.requests,3)
})

test('a blank selected chapter has an actionable reply, zero members and zero provider requests',async t=>{
 const h=await harness(t,'blank',10,'standard')
 h.db.exec("UPDATE document_versions SET content='' WHERE id=1")
 assert.match(await ask(h,'分析一下第一章合理不合理'),/没有可读的正文.*补入正文.*章卡/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.requests.length,0)
})

test('a waiver, a chapter-card review and multi-chapter inputs remain with the normal Main loop',async t=>{
 const h=await harness(t,'blank',10,'standard')
 for(const q of ['第1章合理吗？不要派成员','第1章的章卡合理吗','前100章合理吗','对照第1章和第2章看看合理不合理','第一章开头那句话如何润色？']){
  assert.match(await ask(h,q),/直接讨论/)
 }
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
})

test('Main withholds a superseded member report before calling the synthesis model',async t=>{
 const h=await harness(t,'blank',10,'standard')
 h.ctx.on('tools/result',(exec,result)=>{
  if(exec.name==='lg_analysis_submit'&&!result.isError)h.db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('作者刚刚改写了本段。')
 })
 const reply=await ask(h,'分析一下第1章合理不合理')
 assert.match(reply,/版本已变化/)
 assert.ok(h.results.some(r=>r.name==='lg_team_result'&&r.value?.source_stale))
 assert.equal(h.requests.filter(r=>r.sessionId==='main').length,0)
})

test('failed or budget-limited evidence collection cannot turn into a Main verdict',async t=>{
 const h=await harness(t,'blank',1,'standard')
 const reply=await ask(h,'分析第1章的情节合理吗？')
 assert.match(reply,/审读未完成/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main')[0].status,'failed')
 assert.equal(h.requests.filter(r=>r.sessionId==='main').length,0)
})


test('book-bound Standard can choose evidence delegation for an open-ended question through the ordinary model loop',async t=>{
 const h=await harness(t,'natural-review',15,'standard','limited',true)
 const reply=await ask(h,'开篇她以为桥上有人，这到底是她的判断还是已经发生的事？给我一处依据。')
 const tasks=h.ctx.literaryTeams.store.tasks('main')
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].preset,'lg-analysis')
 assert.equal(tasks[0].status,'completed')
 assert.equal(reply,analysis.summary)
 assert.deepEqual(h.results.filter(r=>r.session==='main').map(r=>r.name),['lg_team_prepare','lg_team_delegate','lg_team_result'])
 assert.ok(h.requests.every(r=>r.purpose!=='lg-team-chapter-review'))
 const denied=await h.ctx.tools.execute({agent:h.handle.agent,signal:new AbortController().signal,calls:[{type:'tool-call',id:'scope-check',name:'lg_team_delegate',arguments:JSON.stringify({role:'writing',source_id:tasks[0].source_id,objective:'另写一段',inputs:[],operation:'no-writing'})}]})
 assert.ok(denied.results[0].result.isError)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,1)
})

test('ordinary Standard outside a registered work cannot prepare a chapter for delegation',async t=>{
 const h=await harness(t,'blank',5,'standard'),agent=h.handle.agent
 await h.ctx.workingDirectory.set(agent,tmpdir())
 assert.match(await ask(h,'分析一下第1章合理不合理'),/直接讨论/)
 const result=await h.ctx.tools.execute({agent,signal:new AbortController().signal,calls:[{type:'tool-call',id:'unregistered',name:'lg_team_prepare',arguments:JSON.stringify({chapters:[1],through_chapter:1,brief:'审读'})}]})
 assert.ok(result.results[0].result.isError)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.ctx.literaryTeams.store.session('main'),undefined)
})

test('an unbound manuscript check stops before planning but board-only plans remain available',async t=>{
 const h=await harness(t,'auto-plan',20,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 const gap=await ask(h,'先检查上一次修改的正文，再规划第3章的情节')
 assert.match(gap,/正文章号/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
 await ask(h,'只用工作板，先检查第1章的章卡，再规划第3章的情节')
 assert.deepEqual(h.ctx.literaryTeams.store.tasks('main').map(t=>t.role),['planning'])
 assert.equal(h.results.find(r=>r.name==='lg_team_context').value.source.chapters.length,0)
})
for(const preset of ['standard','lg'])test(preset+' session-only refusal survives turns and guards manual and routed delegation until released',async t=>{
 const h=await harness(t,'auto-plan',30,preset,'limited',true)
 await h.ctx.plugin(chatPlugin)
 await ask(h,'本次对话只在主会话处理，不要委派。')
 await ask(h,'第1章合理吗？')
 await ask(h,'请解释“现在可以委派了”这句话。')
 await ask(h,'请帮我规划下一章')
 const agent=h.handle.agent
 async function use(name,args){
  const r=await h.ctx.tools.execute({agent,signal:new AbortController().signal,calls:[{type:'tool-call',id:'solo-'+name,name,arguments:JSON.stringify(args)}]})
  return r.results[0].result
 }
 const source=await use('lg_team_prepare',{chapters:[1],through_chapter:1,brief:'核对城门'})
 const rejected=await use('lg_team_delegate',{role:'analysis',source_id:source.value.source_id,objective:'核对城门',inputs:[],operation:'manual-attempt'})
 assert.equal(rejected.isError,true)
 assert.match(JSON.stringify(rejected.content),/独立处理/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
 await ask(h,'现在可以委派了，请规划下一章')
 assert.deepEqual(h.ctx.literaryTeams.store.tasks('main').map(t=>t.role),['planning'])
})
test('a conversation waiver applies even without the optional workspace',async t=>{
 const h=await harness(t,'blank',12,'lg')
 await ask(h,'本次会话不要派成员。')
 await ask(h,'第1章合理吗？')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
})
test('a short review does not discard the active plot goal or recent instructions',async t=>{
 const h=await harness(t,'blank',10,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 const marker='只核对换岗前，勿揭晓真相'
 h.ctx.literaryChat.update('main',0,{...h.ctx.literaryChat.read('main').board,mode:'writing',beats:[{id:'gate',title:'夜问城门',note:'换岗',goal:marker,status:'current',chapters:[{id:'c1',number:1,title:'城门',note:'等候',status:'current'}]}]},'author')
 await ask(h,'第1章合理吗？')
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.ok(JSON.stringify(h.requests.at(-1).messages).includes(marker))
 assert.ok(!h.requests.at(-1).purpose)
})

test('resume recovers an explicit conversation boundary, not a quote, a question or a one-turn waiver',()=>{
 const message=(text,kind='user')=>({source:{kind},content:[{type:'text',text}]})
 const log=[]
 const session={snapshotEvents:()=>log.map(data=>({type:'user/message',data}))}
 log.push(message('这轮不要委派。'),message('她说“本次会话禁止委派”。'))
 assert.equal(delegationAllowed(session),true)
 log.push(message('本次对话，不要派成员。'),message('现在可以委派了。','runtime-context'),message('现在可以委派了吗？'))
 assert.equal(delegationAllowed(session),false)
 assert.equal(delegationAllowed(session,[message('现在可以让规划成员安排下一章')]),true)
 assert.equal(delegationAllowed({snapshotEvents:()=>[]}),true)
})
test('a bare follow-up retains previous author instructions in Main',async t=>{
 const h=await harness(t,'blank',10,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 await ask(h,'接下来只看人物的认知，不要判断剧情走向')
 await ask(h,'第1章是否合理？')
 assert.ok(h.requests.every(r=>r.sessionId==='main'&&!r.purpose))
 assert.match(JSON.stringify(h.requests.at(-1).messages),/只看人物的认知/)
})

async function teamCall(h,name,args){
 const request={type:'tool-call',id:'probe-'+h.results.length,name,arguments:JSON.stringify(args)}
 const batch=await h.ctx.tools.execute({agent:h.handle.agent,signal:new AbortController().signal,calls:[request]})
 const r=batch.results[0].result
 if(r.isError)throw Error(r.content[0].text)
 if(name!=='lg_team_delegate')return r.value
 while(await h.ctx.subagents.waitForTreeWork(h.handle.agent))await h.handle.agent.whenIdle()
 await h.handle.agent.whenIdle()
 return h.ctx.literaryTeams.task(r.value.id)
}
test('closed members may narrow to an exact author focus without replacing the brief',async t=>{
 const h=await harness(t,'blank',30,'lg')
 const brief='分别核对人物认知和城门状态。不要审文风。'
 const {source_id}=await teamCall(h,'lg_team_prepare',{chapters:[1],through_chapter:1,brief})
 const assign=focus=>teamCall(h,'lg_team_delegate',{role:'analysis',closed_check:true,source_id,inputs:[],focus,operation:focus,objective:'擅自检查第三章。'})
 for(const focus of ['人物认知','城门状态']){
  const child=await assign(focus)
  const {value}=h.results.find(r=>r.name==='lg_team_context'&&r.session===child.child)
  assert.equal(value.source.brief,brief)
  assert.equal(value.focus,focus)
  assert.ok(value.objective.includes(focus))
  assert.ok(!value.objective.includes('擅自'))
 }
 await assert.rejects(assign('擅自检查文风'),/作者原话/)
 await assert.rejects(assign('文风'),/核对分项|作者原话/)
})
test('an analysis can bind a second quote to the exact writing input, separately from the chapter',async t=>{
 const h=await harness(t,'blank',25,'lg')
 const {source_id}=await teamCall(h,'lg_team_prepare',{chapters:[1],through_chapter:1,brief:'试写后对照审读。'})
 const w=await teamCall(h,'lg_team_delegate',{role:'writing',source_id,operation:'draft',objective:'试写',inputs:[]})
 const a=await teamCall(h,'lg_team_delegate',{role:'analysis',source_id,operation:'read-draft',objective:'核对候选',inputs:[w.id]})
 assert.equal(a.status,'completed',JSON.stringify(h.results.filter(r=>r.isError).slice(-1)))
 assert.equal(a.evidence_bindings[0].version_id,1)
 assert.equal(a.evidence_bindings[1].candidate_task_id,w.id)
 assert.match(a.evidence_bindings[1].sha256,/^[a-f0-9]{64}$/)
 assert.equal(a.evidence_bindings[1].version_id,undefined)
 assert.equal((await teamCall(h,'lg_team_result',{task_id:a.id})).source_stale,false)
 h.ctx.literaryTeams.store.update(w.id,{artifact:{...writing,text:'被替换的试稿'}})
 assert.equal((await teamCall(h,'lg_team_result',{task_id:a.id})).source_stale,true)
 assert.equal(h.db.prepare('SELECT count(*) n FROM documents').get().n,2)
})
test('an explicitly named chapter card can inform writing without granting board or planning task access',async t=>{
 const h=await harness(t,'blank',30,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 const board={...h.ctx.literaryChat.read('main').board,mode:'planning',beats:[{id:'gate',title:'夜问城门',status:'current',chapters:[
  {id:'third',number:3,note:'只出现水迹',status:'current',title:'探门'},
  {id:'four',number:4,note:'不传后续藏匿处',status:'planned',title:'归队'}]}]}
 h.ctx.literaryChat.update('main',0,board,'author')
 await ask(h,'请按第3章的章卡试写正文。')
 const {source_id}=await teamCall(h,'lg_team_prepare',{chapters:[1],through_chapter:1,brief:'请按第3章的章卡试写正文。'})
 const write=(chapter_card,operation)=>teamCall(h,'lg_team_delegate',{role:'writing',source_id,operation,objective:'试写',inputs:[],chapter_card})
 await assert.rejects(write({number:4,revision:1},'future'),/作者.*指定/)
 await assert.rejects(write({number:3,revision:0},'stale'),/版本|更新/)
 const w=await write({number:3,revision:1},'selected')
 const ctx=h.results.find(r=>r.name==='lg_team_context'&&r.session===w.child).value
 assert.equal(ctx.chapter_card.candidate,true)
 assert.equal(ctx.chapter_card.chapter.note,'只出现水迹')
 assert.ok(!JSON.stringify(ctx).includes('不传后续藏匿处'))
 h.ctx.literaryChat.update('main',1,{...board,goal:'换了目标'},'author')
 assert.equal((await teamCall(h,'lg_team_result',{task_id:w.id})).source_stale,true)
})

test('a forbidden future chapter cannot leak through an automatic planning handoff',async t=>{
 const h=await harness(t,'auto-plan',28,'lg','limited',true)
 await h.ctx.plugin(chatPlugin)
 await ask(h,'先检查第1章的认知，再规划第3章，不要阅读第2章。')
 const entries=h.results.filter(r=>r.name==='lg_team_context')
 assert.equal(entries.length,2)
 for(const r of entries)assert.deepEqual(r.value.source.chapters.map(c=>c.number),[1])
 assert.ok(!JSON.stringify(h.requests).includes('守卫是她父亲'))
})
test('contradictory reading permissions produce no member or saved card',async t=>{
 const h=await harness(t,'auto-plan',15,'standard','limited',true)
 await h.ctx.plugin(chatPlugin)
 assert.match(await ask(h,'先检查第1章，再规划第3章，不要阅读第1章。'),/冲突/)
 assert.equal(h.ctx.literaryTeams.store.tasks('main').length,0)
 assert.equal(h.ctx.literaryChat.read('main').revision,0)
})

for(const typo of ['card','evidence'])test('incremental repair survives a failed verification, preserves the member and rechecks a remote dependency · '+typo,async t=>{
 const other={id:'b',title:'等过第3章的雨',premise:'主角避开门口绕到桥头',beats:['桥头等人'],tradeoffs:['晚一步']}
 const evidence=[{check:1,chapter:1,paragraph:1,quote:'城门已经关闭'}]
 const assignment={
   opening:{titles:['核实城门状态','比较两条路线','请作者选路线','写入第3—32章卡'],
     contract:{stepKinds:['evidence','options','choice','cards'],optionCount:2,checks:['城门是否开着']}},
   response:{...planning,evidence,alternatives:[planning.alternatives[0],other]},
   refinement:'摘要|在桥上等雨停\n情节|3-10|桥头|等人\n情节|11-32|进城|躲雨\n依据|1|1|1\n交稿',
   integrate:({state})=>({revision:state.revision,decision:{title:'走哪条线？',note:'等雨会晚一步。'}})
 }
 const h=await harness(t,'auto-plan',22,'standard','limited',true,null,assignment)
 if(!h.ctx.get('sessionQuery'))await h.ctx.plugin(SessionQuery)
 await h.ctx.plugin(chatPlugin)
 h.db.exec("UPDATE documents SET sequence=3 WHERE id=2; INSERT INTO documents VALUES(9,'chapter','draft',2,9,'第二章'); INSERT INTO document_versions VALUES(9,9,'')")
 h.db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('城门已经关闭。')
 const read=()=>h.ctx.literaryChat.read('main')
 await ask(h,'规划第2章之后的内容')
 const task=read().board.tasks[0]
 const respond=(t,answer)=>ask(h,'【作者答复 '+t.id+'】\n'+t.title+'\n决定：'+answer)
 const packets=[]
 let interrupt=true
 const old=n=>n===6?'她从敞开的城门直接通过。':n===31?'守卫抄录她的通行时间。':'桥上的第'+n+'盏灯亮了。'
 const fixed='守卫先开小门，验过文书才放她通过。'
 assignment.integrate=({state,results})=>{
   const req=h.requests.at(-1)
   const packet=JSON.parse(req.messages.at(-1).content[0].text.split('\n').at(-1))
   packets.push(packet)
   const {revision}=state
   if(packet.repairChapters)return {revision,edits:[{number:6,note:fixed}]}
   if(packet.draft){
     if(packet.draft.changed&&interrupt){interrupt=false;throw Error('MALFORMED_RESPONSE')}
     const coverage=packet.draft.chapters.map(c=>({chapter:c.number,passage:c.note,check:'检查通行条件及先后。',...c.number===31?{links:[6]}:{}}))
     const verification={candidateId:packet.draft.candidateId,coverage}
     if(!packet.draft.context){
       if(typo==='card')coverage[12].passage='这句话抄错了'
       verification.evidenceReview=[{index:1,verdict:'supported',passage:typo==='card'?'城门已经关闭':'城门早已关闭',reason:'门已关闭'}]
       verification.conflicts=[{earlier:1,paragraph:1,prior:'城门已经关闭',chapter:6,passage:'敞开的城门',reason:'缺少开门的过程。'}]
     }
     if(packet.draft.changed&&typo==='evidence')verification.evidenceReview=[{index:1,verdict:'supported',passage:'城门已经关闭',reason:'门已关闭'}]
     return {revision,verification}
   }
   const from=results.findLast(r=>r.value?.next?.from)?.value.next.from??3
   return {revision,batch:{from,chapters:Array.from({length:6},(_,i)=>({title:'等雨'+(from+i),note:old(from+i)}))}}
 }
 const asked=await respond(task,other.title)
 const waiting=read(),issue=waiting.board.tasks.find(t=>t.status==='waiting')
 assert.ok(issue,asked)
 if(typo==='card'){
   assert.deepEqual(packets.at(-1).draft.chapters.map(c=>c.number),[15])
   assert.equal(packets.at(-1).draft.context.length,29)
 }else{
   assert.equal(packets.filter(p=>p.draft).length,1)
   assert.equal(waiting.activity.findLast(r=>r.outcome).outcome.supported,0)
 }
 assert.equal(waiting.members.length,2)
 assert.deepEqual(waiting.review.findings[0].editNumbers,[6])
 assert.equal(waiting.board.beats.length,0)
 await respond(issue,'保留原安排')
 const paused=read(),action=unfinishedChoice(paused)
 assert.ok(action,JSON.stringify(paused.draft?.action))
 assert.equal(paused.draft.cards.length,30)
 assert.match(paused.draft.action,/复核第 5、6、7、31 章/)
 const count=h.requests.length
 const answer=await ask(h,action.command)
 const delivered=read()
 assert.equal(h.requests.length,count+1,answer)
 assert.equal(delivered.members.length,2)
 assert.equal(packets.filter(p=>p.repairChapters).length,1)
 assert.deepEqual(packets.at(-2).draft,packets.at(-1).draft)
 const {draft,basis}=packets.at(-1)
 assert.deepEqual(draft.changed,[6])
 assert.deepEqual(draft.chapters.map(c=>c.number),[5,6,7,31])
 assert.equal(draft.context.length,26)
 if(typo==='card'){
   assert.equal(draft.verifiedEvidence[0].passage,'城门已经关闭')
   assert.deepEqual(basis.checks,[])
 }else{
   assert.deepEqual(draft.verifiedEvidence,[])
   assert.deepEqual(basis.checks.map(c=>c.index),[1])
 }
 assert.equal(basis.chapters[0].paragraphs[0].text,'城门已经关闭。')
 const cards=delivered.board.beats.flatMap(b=>b.chapters)
 assert.equal(cards.length,30)
 for(const c of cards){
   assert.equal(c.note,c.number===6?fixed:old(c.number))
   assert.ok(answer.includes(c.note))
 }
 const result=delivered.activity.findLast(a=>a.key.startsWith('verified:')).review
 assert.equal(result.coverage.length,30)
 assert.equal(result.scope.mode,'delta')
 assert.deepEqual(result.scope.numbers,[5,6,7,31])
 assert.equal(delivered.activity.findLast(e=>e.steps).outcome.supported,1)
})

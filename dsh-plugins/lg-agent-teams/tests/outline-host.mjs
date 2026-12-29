import assert from 'node:assert/strict'
import {join} from 'node:path'
import {Context,Service} from '@deepseek-ai/cordis'
import {native,hostBaseUrl} from './runtime.mjs'
import * as books from '../../lg-books/index.js'
import * as outline from '../../lg-storydata/index.js'
import * as teams from '../index.js'
import * as presets from '../presets/index.js'

const {LlmAdapter,LlmError,createUserMessage}=await native('dsh-llm')
const {mountAgentLoopTestDependencies}=await native('dsh-agent-loop-testkit')
const {default:AgentLoop}=await native('dsh-agent-loop')
const {default:Subagents}=await native('dsh-subagent')
const spawn=await native('dsh-subagent-spawn-in-process')

// Fixed dispatch for a reproducible host experiment. The two callbacks see only
// their own task's delivered source, old dossier or review diff, and validation feedback.
export async function runOutlineCase({path,state,ids,brief,propose,review,scan,attemptForbidden=false,outline_target,lookup,rounds=1,sync,commit=true,previewFirst=false,replay=false,requestLimit=24*rounds,accountFixture=false}) {
  const ctx=new Context(), events=[],requests=[],steps=new Map()
  let handle,sequence=0
  try {
    await mountAgentLoopTestDependencies(ctx)
    ctx.provide('configEditor',{edit(){throw Error('fixture configuration is read-only')}})
    await ctx.plugin(books,{projects:[path]})
    await ctx.plugin(outline)
    class Directory extends Service {
      directories=new WeakMap()
      constructor(ctx){super(ctx,'workingDirectory')}
      get(session){return this.directories.get(session)??session.header.cwd}
      async set(agent,path){this.directories.set(agent.session,path);return path}
      async ensure(agent){return this.get(agent.session)}
    }
    await ctx.plugin(Directory)
    await ctx.plugin(await native('dsh-session-persistence-jsonl'),{root:join(state,'sessions')})
    await ctx.plugin(AgentLoop,{agents:[]})
    ctx.baseUrl=hostBaseUrl
    const {default:Loader}=await native('cordis-plugin-loader'),{default:Group}=await native('cordis-plugin-group')
    await ctx.plugin(Loader)
    ctx.loader.builtins.group=Group
    for(const name of ['dsh-token-meter','dsh-commands','dsh-user-questions','dsh-agent-preset-registry']){
      const {default:plugin}=await native(name)
      await ctx.plugin(plugin,name==='dsh-agent-preset-registry'?{default:'standard'}:{})
    }
    await ctx.agentPresets.register({id:'standard',name:'Standard',plugins:[]})
    await ctx.plugin(Subagents)
    await ctx.plugin(spawn,{providerName:'spawn'})
    await ctx.plugin(teams,{stateDirectory:state,budgetId:'outline-case',budgetMode:'limited',requestLimit,methods:true,activation:'preset'})
    await ctx.plugin(presets)
    ctx.on('tools/result',(exec,result)=>events.push({session:exec.agent?.id,name:exec.name,error:result.isError,value:result.value,content:result.isError?result.content:undefined}))
    const main='outline-test-main'
    const last=(session,name)=>events.findLast(e=>e.session===session && e.name===name && !e.error)?.value
    async function next(session,options) {
      const task=ctx.literaryTeams.store.taskForChild(session)
      const step=steps.get(session)??0
      steps.set(session,step+1)
      if(task){
        if(sync){
          assert.equal(options.tools.length,1)
          const data=JSON.parse(options.messages[0].content[0].text)
          const answer=await sync(options.purpose,data,task,step,options.tools[0].parameters)
          return answer?[options.tools[0].name,answer]:null
        }
        if(!step) return ['lg_team_context',{}]
        const input=last(session,'lg_team_context')
        if (!input) throw Error('成员未获得上下文')
        if(task.outline_action==='review') {
          if(task.outline_blind){
            if(attemptForbidden&&step===1)return ['lg_outline_review',{items:[],coverage:[]}]
            const compared=last(session,'lg_outline_scan')
            if(!compared)return ['lg_outline_scan',scan?await scan(input):{previous:[],findings:[]}]
            return ['lg_outline_review',{coverage:[],...await review({...input,...compared})}]
          }
          if(attemptForbidden && step===1)return ['lg_outline_propose',{}]
          return ['lg_outline_review',await review(input)]
        }
        if(step<=ids.length) return ['lg_outline_prior',typeof ids[step-1]==='string'?{id:ids[step-1]}:ids[step-1]]
        const priors=events.filter(e=>e.session===session && e.name==='lg_outline_prior' && !e.error).map(e=>e.value)
        return ['lg_outline_propose',await propose(input,priors,events.findLast(e=>e.session===session && e.error)?.content)]
      }
      const tasks=orderedTasks()
      const source_id=last(main,lookup?'lg_team_outline_find':'lg_team_prepare')?.source_id
      if(!step&&lookup)return ['lg_team_outline_find',lookup]
      if (!step) return ['lg_team_prepare',{chapters:[1],through_chapter:1,brief,outline_target}]
      if(sync)return step===1||(replay||previewFirst)&&step===2?
        ['lg_team_outline_sync',{source_id,operation:'case',commit_approved:commit&&(!previewFirst||step!==1)}]:null
      if (!tasks.length) return ['lg_team_delegate',{role:'analysis',source_id,objective:brief,operation:'propose',outline_action:'propose',inputs:[]}]
      const [proposal,decision]=tasks.slice(Math.floor((tasks.length-1)/2)*2)
      if (proposal.status!=='completed' || (decision && decision.status!=='completed')) throw Error('成员中断 '+JSON.stringify(tasks.map(t=>[t.status,t.error])))
      if (!decision && (proposal.artifact.status==='pending'||proposal.artifact.next==='review')) return ['lg_team_delegate',{role:'analysis',source_id,objective:'逐项比较原文、旧摘要、候选和关联，决定是否值得保留。',operation:'review-'+tasks.length,outline_action:'review',inputs:[proposal.id]}]
      if(decision && !events.some(e=>e.name==='lg_team_outline_commit'&&e.value?.token===decision.artifact.token) &&
        (decision.artifact.status==='approved'||attemptForbidden&&!outline_target&&!events.some(e=>e.name==='lg_team_outline_commit')))return ['lg_team_outline_commit',{review_task_id:decision.id}]
      if(decision?.artifact.next==='repair'&&tasks.length<rounds*2)return ['lg_team_delegate',{role:'analysis',source_id,objective:brief,operation:'repair-'+tasks.length,outline_action:'propose',inputs:[decision.id]}]
      return null
    }
    const orderedTasks=()=>ctx.literaryTeams.store.tasks(main).sort((a,b)=>
      (a.outline_round??0)-(b.outline_round??0)||a.outline_action.localeCompare(b.outline_action))
    const harnessErrors=[]
    class CaseAdapter extends LlmAdapter {
      async resolveModel(provider,model){return {provider,id:model,name:model,reasoning:{defaultEffort:'off',efforts:[{id:'off',name:'off'}]}}}
      async *stream(options){
        requests.push({session:options.sessionId,tools:options.tools.map(t=>t.name)})
        if(!sync&&outline_target?.title){
          const proposal=options.tools.find(t=>t.name==='lg_outline_propose')
          const reviewTool=options.tools.find(t=>t.name==='lg_outline_review')
          if(proposal)assert.deepEqual(proposal.parameters.properties.changes.items.required,outline_target.subject?['op','key','topic','evidence']:['operations','evidence'])
          if(reviewTool)assert.deepEqual(reviewTool.parameters.required,['items','coverage'])
        }
        const result=await next(options.sessionId,options).catch(error=>{harnessErrors.push(error.message);throw error})
        if(result?.[1]==='malformed-response')throw new LlmError('test malformed tool arguments','MALFORMED_RESPONSE')
        if(result?.[1]==='malformed-block'){
          // Messages ends the block and reports usage before checking the JSON.
          const [name]=result,id='call-'+(++sequence),args='{"r1_decision":'
          yield {type:'block-start',index:0,blockType:'tool-call'}
          yield {type:'tool-call-delta',index:0,id,name,argumentsDelta:''}
          yield {type:'tool-call-delta',index:0,id,argumentsDelta:args}
          yield {type:'block-end',index:0,block:{type:'tool-call',id,name,arguments:args}}
          yield {type:'usage',usage:{inputTokens:24,outputTokens:5,totalTokens:29}}
          throw new LlmError('test invalid JSON after block end','MALFORMED_RESPONSE')
        }
        if(result?.[1]==='max-tokens'){
          yield {type:'finish',reason:{kind:'max-tokens'}}
          return
        }
        if(result&&result[1]!==null){
          const [name,args]=result,id='call-'+(++sequence),argumentsText=JSON.stringify(args)
          yield {type:'block-start',index:0,blockType:'tool-call'}
          yield {type:'tool-call-delta',index:0,id,name,argumentsDelta:argumentsText}
          yield {type:'block-end',index:0,block:{type:'tool-call',id,name,arguments:argumentsText}}
          yield {type:'finish',reason:{kind:'tool-calls'}}
        }else{
          yield {type:'block-start',index:0,blockType:'text'}
          yield {type:'text-delta',index:0,text:'完成'}
          yield {type:'block-end',index:0,block:{type:'text',text:'完成'}}
          yield {type:'finish',reason:{kind:'stop'}}
        }
      }
    }
    // A local adapter, including for the account-specific wire format. No provider plugin is mounted.
    const provider=accountFixture?'deepseek-account':'outline-case'
    ctx.llm.registerAdapter([provider],new CaseAdapter())
    handle=await ctx.agents.create({sessionId:main,meta:{cwd:path,agentPreset:'lg'},agentOptions:{provider,model:'case',reasoningEffort:'off'},
      setup:async agentCtx=>{await ctx.agentPresets.mount(agentCtx,'lg')}})
    handle.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:brief}]}))
    await handle.agent.whenIdle()
    while(await ctx.subagents.waitForTreeWork(handle.agent)) await handle.agent.whenIdle()
    await handle.agent.whenIdle()
    const tasks=orderedTasks()
    assert.deepEqual(harnessErrors,[],JSON.stringify({harnessErrors,events:events.map(e=>[e.name,e.content]),requests:requests.length}))
    if(lookup)return {tasks,requests,errors:events.filter(e=>e.error),main:ctx.literaryOutline.main(path),
      reply:handle.agent.session.snapshotEvents().findLast(e=>e.type==='assistant/message')?.data.message.content.filter(c=>c.type==='text').map(c=>c.text).join(''),
      lookup:last(main,'lg_team_outline_find'),receipts:events.filter(e=>e.name==='lg_team_outline_sync'&&!e.error).map(e=>e.value)}
    assert.equal(tasks.length,2*rounds+(sync?1:0),JSON.stringify({tasks:tasks.map(t=>[t.status,t.error]),errors:events.filter(e=>e.error)}))
    const interrupted=sync&&last(main,'lg_team_outline_sync')?.status==='interrupted'
    if(interrupted)assert.equal(tasks.at(-1).status,'failed')
    assert.ok((interrupted?tasks.slice(0,-1):tasks).every(t=>t.status==='completed'),JSON.stringify({tasks:tasks.map(t=>[t.status,t.error]),events:events.map(e=>[e.name,e.content]),requests:requests.length}))
    const [a,b]=tasks.slice(-2)
    assert.notEqual(a.child,b.child)
    assert.ok(requests.filter(r=>r.session===a.child).every(r=>!r.tools.includes('lg_outline_review')))
    assert.ok(requests.filter(r=>r.session===b.child).every(r=>!r.tools.includes('lg_outline_propose')))
    const diff=a.artifact.token?ctx.literaryOutline.inspect(path,a.artifact.token):null
    if(diff){
      assert.equal(diff.actor,a.child)
      if(interrupted)assert.equal(diff.status,'pending')
      else{
        assert.equal(diff.reviewer,b.child)
        assert.equal(diff.status,b.artifact.status==='approved'?commit?'committed':'approved':'rejected')
      }
    }else assert.equal(a.artifact.status,'no_change')
    return {tasks,requests,diff,errors:events.filter(e=>e.error),main:ctx.literaryOutline.main(path),
      receipts:events.filter(e=>e.name==='lg_team_outline_sync').map(e=>e.value)}
  }finally{
    if(handle){await ctx.subagents.drainDescendants([handle.agent]);await handle.dispose()}
    await ctx.fiber.dispose()
  }
}


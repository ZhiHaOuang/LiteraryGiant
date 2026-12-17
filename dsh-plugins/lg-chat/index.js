import {join} from 'node:path'
import {createBoardStore} from './src/store.js'
import {locateCurrentBeat,orderedBeats,sessionKey,updateSchema,validateBoard,withPlotFields} from './src/board.js'
import {publicEvent,teamSnapshot,teamActivity,isWorkBeat,boardChanges} from './src/activity.js'
import {briefSection,buildBrief} from './src/brief.js'
import {reportChapterStep,requireWriteStep,renderChapterReply,chapterReplyStream} from './src/chapter-work.js'
import {chapterPlanInput,openingPlan,withOpeningReceipts} from './src/opening-plan.js'
import {planningRequest,soloRequest,newPlanningChoices,planningChoiceSource} from './src/planning-request.js'
import {receivePlan,choiceBeforeCards,decisionBoard,waitingSteps,planningLink,resumePlanning,unfinishedChoice,singleCardBoard,planningIntegration} from './src/planning-handoff.js'
import {contractSchema,planningContract} from './src/planning-contract.js'
import {recordPreparation,assessPlanning} from './src/planning-outcome.js'
import {boardDiscussion,discussionRequest,completedDiscussionStep,executeDiscussionStep,discussionSummary} from './src/discussion-step.js'
import {createPlanPresentation} from './src/plan-presentation.js'
import {workGuidance,teamWorkGuidance,memberGuidance} from './src/guidance.js'
import {createPlanReader,continuationOutline} from './src/plan-file.js'
import {initialView,foldEvent,restoreQuestionNotes} from './src/conversation.js'
import {randomUUID} from 'node:crypto'
export const inject=['profileContext','tools']
export function apply(ctx){
  const store=createBoardStore(join(ctx.profileContext.dir,'lg-chat.sqlite3'))
  ctx.effect(()=>()=>store.close(),'lg-chat: close working plans')
  const readPlan=createPlanReader(),presentation=createPlanPresentation()
  ctx.effect(()=>()=>presentation.close(),'lg-chat: visible plans')
  const generating=new Map(),chapterWork=new WeakMap(),soloTurns=new WeakSet()
  const integrationTools=new Set(['lg_chat_progress','lg_chat_read','lg_chat_update','ask_user_question'])
  ctx.inject(['literaryTeams','tools'],scope=>{
    scope.tools.guard(exec=>{
      if(soloTurns.has(exec.agent)&&exec.name==='lg_team_delegate')return '作者要求本轮由 Main 独立处理'
      if(chapterWork.get(exec.agent)?.candidate&&!integrationTools.has(exec.name))return '整理规划候选时只能使用工作板和作者澄清工具'
    })
  })
  ctx.inject(['llm','agents'],scope=>{
    scope.on('llm/stream',async function*(options,next){
      const id=options.sessionId
      if (!id || options.purpose || scope.agents.get(id)?.session.header.parentSession) {
        yield* next();return
      }
      const agent=scope.agents.get(id),work=chapterWork.get(agent)
      if(work?.staleChoice){
        yield* chapterReplyStream('原方案或工作板已变化，请按最新进展重新规划。',options.signal)
        return
      }
      if(!options.tools?.some(t=>t.name==='lg_chat_progress')){
        if(work?.planning)yield* chapterReplyStream('规划未完成。当前会话缺少协作面板工具，请在已登记作品的主会话中发起。',options.signal)
        else yield* next()
        return
      }
      const reply=work?.reply
      if(reply?.accepted && work.step===reply.step+1){
        work.reply=null
        const current=store.read(id)
        const text=current.revision===reply.revision
          ?renderChapterReply(current,reply.before,work.authorAnswer,reply.outcome,reply.alternatives)
          :renderChapterReply(current,reply.before,work.authorAnswer)
        yield* chapterReplyStream(text,options.signal)
        return
      }
      const attempt={phase:'waiting'}
      generating.set(id,attempt)
      try {
        const observe=chunk=>{
          if(((chunk.type==='text-delta'||chunk.type==='reasoning-delta')&&chunk.text) ||
             (chunk.type==='tool-call-delta'&&(chunk.name||chunk.argumentsDelta))){
            if(!work?.candidate)attempt.phase='receiving'
            else if(work.pending)attempt.phase='review'
            else if(choiceBeforeCards(work))attempt.phase='compare'
            else attempt.phase='organize'
          }
        }
        if(work?.planning&&!Object.hasOwn(work.planning,'prepared')){
          try{
            const prepared=ctx.get('literaryTeams').preparePlanning?.(agent,work.planning)??null
            work.planning.prepared=prepared
            if(prepared)recordPreparation(store,id,work.planning.messageId,prepared)
          }catch(error){
            options.signal?.throwIfAborted()
            work.stopStatus='missing'
            store.record(id,{key:'prepare-failed:'+work.planning.messageId,at:new Date().toISOString(),role:'coordinator',source:'context',status:'missing',summary:'规划材料未就绪'})
            yield* chapterReplyStream('规划未完成。'+error.message,options.signal)
            return
          }
        }
        if(work?.opening && (scope.llm?.prepareCall||work.planning)){
          const task=work.opening
          work.opening=null
          const chunks=await openingPlan(scope.llm,options,task,options.tools.find(t=>t.name==='lg_chat_progress'),observe,work.discussion,work.planning)
          if(chunks){work.separateOpening=true;yield* chunks;return}
        }
        if(work?.planning){
          try{
            if(work.candidate)ctx.get('literaryTeams').checkPlan(agent,work.candidate)
            else{
              if(!['lg_team_delegate','lg_team_result'].every(name=>options.tools.some(t=>t.name===name)))throw Error('本会话缺少文学协作工具')
              if(work.task&&(!work.plan||!work.contract||!work.openingAccepted&&!work.resumedPlan))throw Error('Main 的首报尚未获得有效回执，未派发规划任务')
              const snapshot=await readConversation(id,options.signal,true)
              const beats=snapshot.board.beats.filter(b=>!isWorkBeat(b))
              const board={...snapshot.board,beats:beats.length?beats:orderedBeats(snapshot.conversationView?.outline??[])}
              work.candidate=await ctx.get('literaryTeams').plan(agent,{
                ...work.planning,contract:work.contract,board,revision:snapshot.revision,
                authorAnswer:work.planning.reuse??snapshot.conversationView?.authorReply??null,steps:work.plan?.map(s=>s.title)??[]
              },options.signal)
              options.signal?.throwIfAborted()
              ctx.get('literaryTeams').checkPlan(agent,work.candidate)
              const target=work.contract?.cards
              if(work.planning.resume?.optionId&&work.authorAnswer&&target?.total===1&&target.from&&
                 !board.beats.length&&!snapshot.board.beats.length)work.singleChapter=target.from
              if(work.contract)store.record(id,receivePlan(work))
            }
          }catch(error){
            options.signal?.throwIfAborted()
            work.stopStatus=/缺少正文|缺少材料|章节不存在|阅读截止章超出作品/u.test(error.message)?'missing':'failed'
            store.record(id,{key:'plan-failed:'+work.planning.messageId,at:new Date().toISOString(),role:'coordinator',source:'execution',status:work.stopStatus,summary:'本轮规划未完成，未写入章节卡'})
            yield* chapterReplyStream('规划未完成。'+error.message,options.signal)
            return
          }
        }
        if(work?.separateOpening && work.discussion && work.plan){
          const snapshot=store.read(id)
          const request=discussionRequest(options,work,snapshot.board)
          if(request){
            work.dispatchedStep=work.step;work.dispatchedRevision=snapshot.revision
            yield* executeDiscussionStep(scope.llm,request,observe)
            return
          }
        }
        const messages=withOpeningReceipts(options.messages)
        let stream
        if(work?.candidate){
          const request=planningIntegration(options,messages,work,integrationTools)
          // After a failed conversion, serialize the selected proposal into
          // four short fields. The separate review keeps the author's model settings.
          if(work.resumedPlan&&work.singleChapter&&!work.pending&&scope.llm.prepareCall){
            const prepared=await scope.llm.prepareCall({provider:options.provider,model:options.model},options.signal,(controls,info)=>{
              if(!info.reasoning?.efforts.some(e=>e.id==='off'))return controls
              return {...controls,reasoningEffort:'off',maxTokens:Math.min(3072,options.maxTokens??3072)}
            })
            stream=prepared.stream({...request,...prepared.config})
          }else stream=scope.llm.stream(request)
        }else stream=messages===options.messages?next():scope.llm.stream({...options,messages})
        for await(const chunk of stream){
          observe(chunk)
          yield chunk
        }
      } finally {
        if(generating.get(id)===attempt)generating.delete(id)
      }
    },{prepend:true})
  })
  const read=id=>{
    const teams=ctx.get('literaryTeams')
    const snapshot=store.read(id)
    const all=teams?teams.store.tasks(id).filter(t=>t.owner===id):[],members=teamSnapshot(all)
    const linkedMembers=all.filter(t=>snapshot.board.tasks.some(r=>r.teamTaskId===t.id)&&!members.some(m=>m.id===t.id))
    const activity=[...store.activity(id),...teamActivity(members)].sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-100)
    const agent=ctx.get('agents')?.get(id)
    const agentPreset=agent && (ctx.get('agentPresets')?.composedPreset(agent.ctx)??agent.session.header.agentPreset)
    return {...snapshot,agentPreset:agentPreset??null,modelPhase:generating.get(id)?.phase??null,conversationView:store.conversation(id)?.view??initialView(),members,linkedMembers:teamSnapshot(linkedMembers),activity,teamsAvailable:!!teams,omittedMembers:Math.max(0,all.length-members.length)}
  }
  async function readConversation(id,signal,showPlan=false){
    sessionKey(id)
    const query=ctx.get('sessionQuery')
    if(!query)return read(id)
    const observation=await query.observeSession(id,{signal,projectionMode:'none'})
    try{
      const previous=store.conversation(id),cursor=observation.cursor
      if(cursor>(previous?.cursor??-1)){
        const start=Math.max(observation.inheritedEventCount,previous?previous.cursor+1:cursor-599,0)
        const view=previous?.view??initialView()
        const events=observation.events
        if(previous)restoreQuestionNotes(view,events)
        for(let i=start;i<=cursor;i++){
          const event=events[i]
          const receipt=foldEvent(view,event)
          if(receipt){
            const previous=store.read(id)
            const answered=previous.board.tasks.find(t=>t.id===receipt.id&&t.title===receipt.title&&t.status==='waiting')
            if(answered)store.update(id,previous.revision,{...previous.board,tasks:previous.board.tasks.map(t=>t===answered?{...t,status:'done'}:t)},'author')
          }
        }
        store.saveConversation(id,cursor,view)
      }
      const snapshot=read(id)
      if(previous?.cursor===cursor)restoreQuestionNotes(snapshot.conversationView,observation.events)
      snapshot.agentPreset??=observation.events.findLast(e=>e.type==='agent-preset/selected')?.data?.agentPreset??observation.header?.agentPreset??null
      const books=ctx.get('literaryBooks')
      snapshot.bookPath=books?.list().find(b=>!b.error&&!b.archived&&b.path===observation.header.cwd)?.path??null
      if(showPlan&&snapshot.conversationView.planLink&&!snapshot.board.beats.some(b=>!isWorkBeat(b))){
        const view=snapshot.conversationView
        const beats=await readPlan(observation.header.cwd,view.planLink,view.workingChapter,ctx.get('literaryBooks'))
        if(beats.length)snapshot.conversationView={...view,outline:beats,outlineFile:view.planLink}
      }
      return snapshot
    }finally{observation[Symbol.dispose]()}
  }
  const update=(id,revision,board,actor)=>{
    const tasks=ctx.get('literaryTeams')?.store.tasks(id)??[]
    for(const item of board.tasks??[])if(item.teamTaskId&&!tasks.some(t=>t.owner===id&&t.id===item.teamTaskId))throw Error('绑定的 Agent 任务不属于当前会话')
    const previous=store.read(id).board
    if(actor==='agent'){
      board=locateCurrentBeat(board)
      const existing=previous.beats
      for(const beat of board.beats??[]){
        if(isWorkBeat({...beat,chapters:beat.chapters??[]})&&!existing.some(b=>b.id===beat.id&&b.title===beat.title))throw Error('情节必须描述故事里发生的事。任务拆分请用 lg_chat_progress 的 steps。')
      }
    }
    const next=store.update(id,revision,board,actor)
    if(actor==='agent')for(const [i,change] of boardChanges(previous,next.board).entries()){
      store.record(id,{key:'board:'+next.revision+':'+i,at:new Date().toISOString(),role:'coordinator',status:'done',...change,revision:next.revision,source:'board'})
    }
    return next
  }
  { const scope=ctx
    const own=exec=>{const agent=exec.agent;if(!agent||agent.session.header.parentSession)throw Error('仅当前主会话可以修改此工作面板');return agent.id}
    const register=(name,description,parameters,execute)=>scope.tools.register({name,description,parameters,output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},execute})
    scope.effect(()=>register('lg_chat_read','读取当前会话工作面板、情节计划和进度版本。不代表正式故事状态。需要当前面板且尚未从进展汇报取得版本，或版本冲突时读取。',{type:'object',properties:{},required:[],additionalProperties:false},(_args,exec)=>ctx.get('sessionQuery')?readConversation(own(exec)):read(own(exec))),'lg-chat: read tool')
    function writeBoard({revision,board,verification,decision,card},exec){
      const id=own(exec),work=chapterWork.get(exec.agent)
      if(card!==undefined&&(!work?.singleChapter||board!==undefined||decision||verification))throw Error('请在本轮单章规划中单独提交 card。')
      if(decision&&(!work?.candidate||board!==undefined||verification))throw Error('只能在当前规划交回后单独发起方向选择。')
      if(!work && !verification)return update(id,revision,board,'agent')
      if(work?.planning&&!work.candidate)throw Error('等待规划成员交回候选后再修改工作板。')
      if(work?.candidate&&work.candidate.revision!==revision)throw Error('规划候选与当前工作板版本不符。')
      if(work?.candidate)ctx.get('literaryTeams').checkPlan(exec.agent,work.candidate)
      if(verification&&(!work?.pending||board!==undefined))throw Error('请单独核对当前轮候选，使用其 candidateId。')
      const before=store.read(id)
      if(before.revision!==revision)throw Error('计划已被更新，请重新读取后再修改。')
      if(work.singleChapter&&!verification&&!card)throw Error('请提交本轮指定单章的 card，保留作者答复。')
      if(card!==undefined)board=singleCardBoard(before.board,work.singleChapter,card)
      if(work.candidate?.reused&&!verification){
        if(decision||!Array.isArray(board?.beats))throw Error('请沿用当前作者选择，只提交情节和章节。')
        board={...before.board,beats:board.beats}
      }
      if(decision)board=decisionBoard(work,before.board,decision,'direction:'+randomUUID())
      const pending=work.pending
      if(verification){
        if(verification.candidateId!==pending.id || revision!==pending.revision || work.step<=pending.step)throw Error('候选版本已变化。请按当前工作板重新提交、再核对。')
        const note=pending.changed.find(c=>c.number===verification.chapter)?.note
        if(!verification.passage?.trim()||!note?.includes(verification.passage)||!verification.check?.trim())throw Error('请引用本次变动章节的实际语句，并说明核对结果。')
      }
      const candidate=verification?pending.board:validateBoard(locateCurrentBeat(withPlotFields(before.board,board)))
      const chapterRows=b=>b.beats.filter(beat=>beat.chapters.length)
      const changesChapters=JSON.stringify(chapterRows(before.board))!==JSON.stringify(chapterRows(candidate))
      const choices=work.candidate&&work.contract?newPlanningChoices(before.board,candidate):[]
      const waitOnly=!changesChapters&&work.delivery==='chapter_plan'&&choices.length>0
      if(waitOnly){
        if(JSON.stringify(candidate.beats)!==JSON.stringify(before.board.beats)||!choices.every(q=>candidate.tasks.find(t=>t.id===q.id)?.choices?.length>=2))
          throw Error('先选方向时请保留原情节，并给每个待作者回应的问题提供 2—4 个选项。')
      }else if(!changesChapters){
        if(work.plan && work.delivery==='chapter_plan')throw Error('请保存实际章卡，或先提交需要作者选择的 author_review 待办。')
        const next=update(id,revision,candidate,'agent')
        if(work.candidate)work.candidate.revision=next.revision
        return next
      }
      if(!waitOnly&&choiceBeforeCards(work))throw Error('首报保留了作者选择，请先提交本轮待选方向。')
      requireWriteStep(work)
      if(changesChapters&&work.delivery==='chapter_plan' && work.authorAnswer && !verification){
        const oldNotes=new Map(before.board.beats.flatMap(b=>b.chapters.map(c=>[c.number,c.note])))
        const changed=candidate.beats.flatMap(b=>b.chapters).filter(c=>c.note&&oldNotes.get(c.number)!==c.note)
        if(changed.length){
          const candidateId=randomUUID()
          work.pending={id:candidateId,step:work.step,revision,board:candidate,changed}
          if(work.contract){
            work.plan=work.plan.map((s,i)=>({...s,status:i===work.plan.length-1?'running':'done'}))
            const progress=assessPlanning(work,work.plan)
            store.record(id,{key:'draft:'+candidateId,at:new Date().toISOString(),role:'coordinator',source:'agent',
              status:'reported',summary:'已拟 '+changed.length+' 张章卡，核对作者答复后再保存',...progress})
          }
          return {saved:false,candidateId,revision,authorAnswer:work.authorAnswer,changedChapters:changed,
            next:'先审读候选的全部改动。逐场核对动作、物件、对话、信息接收人是否遵守作者决定，考虑间接泄露；发现违例就改写并重新提交完整 board。全都满足时单独调用 lg_chat_update({revision,verification:{candidateId,chapter,passage,check}})，引用关键章的真实原句并说明依据。'}
        }
      }
      const next=update(id,revision,candidate,'agent')
      const plannedChoices=work.candidate?newPlanningChoices(before.board,next.board):[]
      const link=planningLink(work,plannedChoices,next.board)
      const completed=waitOnly?waitingSteps(work):work.plan.map(s=>({...s,status:'done'}))
      const {steps,outcome}=assessPlanning(work,completed,before.board,next.board)
      const alternatives=work.candidate?.artifact.alternatives
      const linkedAfter=work.planning?.prepared?.after
      work.outcome=outcome
      work.candidate=null;work.planning=null
      work.pending=null
      if(verification)store.record(id,{key:'verified:'+next.revision,at:new Date().toISOString(),role:'coordinator',source:'agent',status:'reported',summary:'核对第 '+verification.chapter+' 章：'+verification.check.slice(0,240)})
      store.record(id,{key:'written:'+next.revision,at:new Date().toISOString(),role:'coordinator',source:'board',discussion:!!work.discussion,plannedChoices,planningLink:link,linkedAfter,status:outcome?.status??'done',summary:(waitOnly?'候选待作者决定 · 工作板 v':'章节卡已写入工作板 v')+next.revision,steps,outcome})
      if(work.delivery==='chapter_plan'){
        work.reply={before:before.board,step:work.step,callId:exec.callId,accepted:false,revision:next.revision,outcome,alternatives}
      }
      work.plan=null
      return next
    }
    scope.effect(()=>register('lg_chat_update','更新当前会话情节（内含章节）和独立阶段待办，不能用操作 todo 代替情节。先读 revision，提交完整 board version=2。作者审阅只能由作者完成。此工具不启动成员、不采用正文。',updateSchema,writeBoard),'lg-chat: update tool')
    scope.effect(()=>register('lg_chat_progress','发布一句面向作者的工作进展，在开始、交接或遇阻时使用。只概括工作，不输出内部推理或命令。主会话提交步骤会同时取得当前 board、revision 和本轮作者答复，可直接据此规划；成员只可汇报自己的任务。',{type:'object',properties:{contract:contractSchema,titles:{type:'array',minItems:2,maxItems:6,items:{type:'string',maxLength:120},description:'独立首报的有序步骤标题。'},completedTitle:{type:'string',description:'单步讨论调用时回传当前已完成的标题。'},delivery:{type:'string',enum:['chapter_plan','continue'],description:'章节写作安排首报必填。chapter_plan 表示章节规划即本轮交付，聊天从成功保存的卡片生成；continue 表示写卡后还需继续其他任务。'},summary:{type:'string',maxLength:1200,description:'公开概括至多240字；独立单步成果可附完整结果，超长时折叠显示。'},steps:{type:'array',maxItems:12,description:'本轮具体任务拆分及最新状态，每次提供完整清单，仅在多步骤工作时填写',items:{type:'object',properties:{title:{type:'string',maxLength:120},status:{type:'string',enum:['queued','running','done','waiting']}},required:['title','status'],additionalProperties:false}}},required:['summary'],additionalProperties:false},({summary,steps,titles,delivery,completedTitle,contract},exec)=>{
      const outcome=completedTitle===undefined?null:discussionSummary(summary)
      if(outcome)summary=outcome.summary
      if(typeof summary!=='string'||!summary.trim()||summary.length>240||summary.includes('```'))throw Error('请填写 1—240 字的工作概括')
      if(steps!==undefined&&(!Array.isArray(steps)||steps.length>12||steps.some(s=>!s||typeof s.title!=='string'||!s.title.trim()||s.title.length>120||!['queued','running','done','waiting'].includes(s.status))))throw Error('步骤必须包含简短标题和有效状态')
      const agent=exec.agent,task=agent&&ctx.get('literaryTeams')?.store.taskForChild?.(agent.id)
      if(!agent||agent.session.header.parentSession&&!task)throw Error('当前 Agent 没有工作汇报身份')
      if(task&&!['starting','running'].includes(task.status))throw Error('成员任务已经结束')
      const id=task?.owner??own(exec)
      const work=!task&&chapterWork.get(agent)
      if(titles!==undefined){
        if(!work?.separateOpening || work.plan || steps || completedTitle || !Array.isArray(titles) || titles.some(t=>typeof t!=='string'||!t.trim()||t.length>120))throw Error('请仅在 Main 首报中提交有序的步骤标题。')
        steps=titles.map((title,i)=>({title:title.trim(),status:i===0?'running':'queued'}))
      }
      if(work && work.dispatchedStep===work.step && completedTitle===undefined)throw Error('请通过 completedTitle 交回当前一步的成果。')
      if(completedTitle!==undefined){
        if(delivery||steps)throw Error('单步完成回执不能同时提交另一份计划。')
        steps=completedDiscussionStep(work,completedTitle,store.read(id).revision)
      }
      if(work?.discussion && work.separateOpening && !work.plan && steps?.length)delivery='chapter_plan'
      if(delivery && (!['chapter_plan','continue'].includes(delivery)||task))throw Error('章节工作安排仅属于主会话。')
      const openingReport=!!(work?.separateOpening && !work.plan && delivery && steps?.length)
      const previousReport=store.activity(id).findLast(e=>e.role==='coordinator'&&e.steps)
      if(contract!==undefined&&(!openingReport||!work.planning))throw Error('只允许 Main 在协作规划首报中指定任务契约。')
      const assignment=openingReport&&work.planning?planningContract(work.planning,steps.map(s=>s.title),contract):null
      if(work && (delivery||work.plan) && (steps||delivery))reportChapterStep(work,steps,delivery)
      if(assignment){
        work.contract=assignment
        work.openingCallId=exec.callId
      }
      if(completedTitle!==undefined)work.outcomes.push({title:completedTitle,summary:outcome.detail??summary.trim()})
      const beat=!task&&(work?work.plot:store.read(id).board.beats.find(b=>b.status==='current'&&!isWorkBeat(b)))
      const published=steps?assessPlanning(work,steps):{}
      const completed=completedTitle||published.steps?.some((s,i)=>s.status==='done'&&previousReport?.steps?.[i]?.title===s.title&&previousReport.steps[i].status==='running')
      const result=beat&&completed?{beatId:beat.id,goal:beat.goal,summary:summary.trim(),detail:outcome?.detail??summary.trim(),label:'Main Report'}:null
      const reportKey='report:'+randomUUID()
      store.record(id,{key:reportKey,...(result?{result}:{}),...(openingReport?{opening:true,contract:assignment}:{}),...(completedTitle?{awaitPaint:true}:{}),...(outcome?.detail?{detail:outcome.detail}:{}),at:new Date().toISOString(),role:task?.role??'coordinator',taskId:task?.id??'',status:'reported',summary:summary.trim(),source:'agent',...published})
      if(!task && steps?.length){
        // Apply any accepted panel reply before returning the editable revision.
        return Promise.all([readConversation(id,exec.signal),(openingReport||completedTitle)?presentation.wait(id,reportKey,exec.signal):null]).then(([{revision,board,conversationView},shown])=>{
          const authorAnswer=work?.planning?.reuse??conversationView.authorReply??null
          if(work)work.authorAnswer=authorAnswer
          return {recorded:true,revision,board,...(openingReport?{openingPlan:true}:{}),...(assignment?{contract:assignment}:{}),...(completedTitle?{discussionResult:true}:{}),...(shown?{presentation:shown}:{}),authorAnswer,...(published.outcome?{outcome:published.outcome}:{}),...(work?.plan?{steps:work.plan,next:work.contract?'成员交回后依据实际成果推进。可直接保存章节草案，或先提交作者待选事项。':work.plan.at(-1).status==='running'?'下一次调用 lg_chat_update，写卡后依据实际交付显示进度。':'按 steps 推进一项，保留标题。进度只标记执行顺序，实际交付以 outcome 为准。'}:{})}
        })
      }
      return {recorded:true}
    }),'lg-chat: progress tool')
  }
  ctx.inject(['agents','systemPrompt'],scope=>{
    const attached=new Map(),briefs=new WeakMap()
    scope.on('agent/pre-step',async ({agent,turn,step},next)=>{
      const decision=await next()
      if(decision.kind!=='enter'||agent.session.header.parentSession)return decision
      const preset=ctx.get('agentPresets')?.composedPreset(agent.ctx)??agent.session.header.agentPreset
      const authorInput=decision.messages.some(m=>m.source?.kind==='user')
      const work=chapterWork.get(agent)
      if(authorInput || work?.turn!==turn){
        if(authorInput){
          if(soloRequest(decision.messages))soloTurns.add(agent)
          else soloTurns.delete(agent)
        }
        const author=decision.messages.find(m=>m.source?.kind==='user')
        const answer=author?.content?.[0]?.type==='text'&&author.content[0].text.match(/^【作者答复 ([\w:-]{1,80})】\n([^\n]+)\n决定：([\s\S]{1,1200})$/)
        const retry=author?.content?.[0]?.type==='text'&&author.content[0].text.startsWith('【继续拟卡 ')
        if(retry){
          const choice=unfinishedChoice(read(agent.id))
          if(choice&&author.content.length===1&&author.content[0].text===choice.command&&
             decision.messages.filter(m=>m.source?.kind==='user').length===1&&
             ctx.get('literaryTeams')?.beginPlanning?.(agent,decision.messages)){
            const task=choice.command
            const planning={brief:task,messageId:author.id,optionCount:1,optionRange:{min:1,max:1},resume:choice.resume,reuse:choice.answer}
            const work={turn,step,opening:task,task,planning,outcomes:[],authorAnswer:choice.answer}
            if(choice.opening){
              work.opening=null
              work.resumedPlan=choice.opening.key
              work.delivery='chapter_plan'
              work.plan=choice.opening.steps
              work.contract=choice.opening.contract
            }
            chapterWork.set(agent,work)
          }else chapterWork.set(agent,{turn,step,staleChoice:true})
          return decision
        }
        const history=answer?store.activity(agent.id):[]
        const previous=history.findLast(e=>e.key.startsWith('written:'))
        const linked=answer&&planningChoiceSource(history,store.read(agent.id).board,answer[1],answer[2])
        const task=linked?answer[0]:authorInput?chapterPlanInput(decision.messages):null
        const resume=linked&&resumePlanning(linked,store.read(agent.id).board,answer[1],answer[3])
        const intent=authorInput&&['standard','lg'].includes(preset)?planningRequest(decision.messages,task):null
        const planning=intent&&ctx.get('literaryTeams')?.beginPlanning?.(agent,decision.messages)?intent:null
        if(planning&&linked){
          // A selected label describes a single existing branch. Numbers in
          // its title are never a request to regenerate multiple directions.
          if(resume?.optionId)Object.assign(planning,{optionCount:1,optionRange:{min:1,max:1},analysisFirst:false})
          if(resume)planning.resume=resume
          if(linked.linkedAfter&&(!linked.planningLink||resume))planning.linkedAfter=linked.linkedAfter
        }
        if(preset!=='lg'&&!planning){briefs.delete(agent);chapterWork.delete(agent);return decision}
        if(authorInput)briefs.set(agent,buildBrief(decision.messages,turn))
        chapterWork.set(agent,{turn,step,opening:task,task,planning,outcomes:[],discussion:boardDiscussion(task,!!previous?.discussion,turn===1)})
      }
      else {
        work.step=step
        if(decision.messages.some(m=>m.source?.kind!=='runtime-context'))work.reply=null
      }
      const current=store.read(agent.id).board.beats.find(b=>b.status==='current'&&!isWorkBeat(b))
      chapterWork.get(agent).plot=current?{id:current.id,goal:current.goal}:null
      return decision
    })
    const attach=agent=>{
      if(attached.has(agent))return
      const progress=agent.session.header.parentSession&&ctx.get('literaryTeams')?.store.taskForChild?.(agent.id)&&ctx.tools.get('lg_chat_progress',agent)
      const offProgress=progress&&agent.ctx.tools.register({...progress,
        description:'可选。用一句话向作者汇报一项具体发现，最多 240 字。无需汇报工具和执行过程。',
        parameters:{type:'object',properties:{summary:{type:'string',maxLength:240,minLength:1}},required:['summary'],additionalProperties:false}})
      const offPrompt=agent.ctx.systemPrompt.section({name:'lg-chat:working-panel',order:3400,interpolate:false,text:()=>{
        if(agent.session.header.parentSession)return memberGuidance
        const snapshot=store.read(agent.id),author=snapshot.history.findLast(e=>e.actor==='author')
        const current=snapshot.board.beats.find(b=>b.status==='current'&&!isWorkBeat(b))
        const goalContext=current?'\n当前主情节：'+current.title+'；生效目标：'+(current.goal||'尚未由作者确认')+'；待确认建议：'+(current.goalProposal?JSON.stringify(current.goalProposal):'无')+'。作者调整后，下一步检查正在做的工作是否冲突，按最新目标继续；旧目标下的产物需重新核对。':''
        return (chapterWork.get(agent)?.planning?teamWorkGuidance:workGuidance)+goalContext+'\n当前面板 revision='+snapshot.revision+'；作者最近调整 revision='+(author?.revision??0)+'。提交 steps 也会返回当前面板与本轮作者答复。'
      }})
      const offBrief=agent.ctx.systemPrompt.context({name:briefSection,order:3400,required:true,interpolate:false,
        text:()=>briefs.get(agent)??''})
      attached.set(agent,()=>{if(offProgress)offProgress();offBrief();offPrompt();briefs.delete(agent)})
    }
    scope.on('agent/created',({agent})=>attach(agent))
    scope.on('agent/disposed',({agent})=>{attached.get(agent)?.();attached.delete(agent)})
    scope.on('session/event',(session,event)=>{
      let closing
      if(!session.header.parentSession){
        const agent=scope.agents.get(session.id)
        if(event.type==='turn/end')closing=chapterWork.get(agent)
        if((event.type==='turn/start'||event.type==='turn/end')&&agent){
          soloTurns.delete(agent)
          chapterWork.delete(agent)
          if(event.type==='turn/start')briefs.delete(agent)
        }
        if(event.type==='tool/result'){
          const work=chapterWork.get(agent),reply=work?.reply
          if(work?.openingCallId&&event.data.message.toolCallId===work.openingCallId)work.openingAccepted=!event.data.message.isError
          if(reply && event.data.message.toolCallId===reply.callId)reply.accepted=!event.data.message.isError
        }
      }
      if(!['turn/start','turn/end','tool/call'].includes(event.type))return
      const task=ctx.get('literaryTeams')?.store.taskForChild?.(session.id)
      if(session.header.parentSession&&!task)return
      const record=publicEvent(event,{role:task?.role??'coordinator',taskId:task?.id??''})
      if(event.type==='turn/end'&&record?.status==='done'){
        if(closing?.contract&&closing.plan&&!closing.outcome){
          const {steps,outcome}=assessPlanning(closing,closing.plan)
          const status=closing.stopStatus??(outcome.missing?'missing':'partial')
          record.steps=steps.map(s=>s.status==='running'?{...s,status}:s)
          record.outcome={...outcome,status}
        }
        const memberStatus=task?.role==='planning'&&(task.artifact?task.metrics?.status:'failed')
        record.status=closing?.outcome?.status||closing?.stopStatus||record.outcome?.status||
          (memberStatus&&memberStatus!=='completed'?memberStatus:'done')
      }
      if(record)store.record(task?.owner??session.id,record)
    })
    for(const agent of scope.agents.list())attach(agent)
    scope.effect(()=>()=>{for(const off of attached.values())off();attached.clear()})
  })
  const readContinuation=(path,after)=>continuationOutline(path,after,ctx.get('literaryBooks'))
  ctx.effect(()=>ctx.provide('literaryChat',{read,update,readContinuation}),'lg-chat: working plans')
  ctx.inject(['connection'],scope=>scope.effect(()=>scope.connection.fetch.register({path:'/api/lg/chat',methods:['POST'],requestBody:'buffered',async fetch(request){
    try{
      const input=await request.json()
      let value
      if(input.action==='read'){
        value=await readConversation(input.sessionId,request.signal,true)
        if(input.visible===true)presentation.visible(input.sessionId)
      }else if(input.action==='plan-painted'){
        presentation.painted(sessionKey(input.sessionId),input.reportKey)
        value={received:true}
      }
      else if(input.action==='update'){update(input.sessionId,input.revision,input.board,'author');value=await readConversation(input.sessionId,request.signal,true)}
      else throw Error('未知面板操作')
      return Response.json({ok:true,value},{headers:{'cache-control':'no-store'}})
    }catch(error){return Response.json({ok:false,error:error.message},{status:400,headers:{'cache-control':'no-store'}})}
  }}),'lg-chat: author API'))
}

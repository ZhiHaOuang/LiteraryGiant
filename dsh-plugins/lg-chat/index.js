import {authoredSelection} from './src/planning-contract.js'
import {join} from 'node:path'
import {createBoardStore} from './src/store.js'
import {locateCurrentBeat,orderedBeats,sessionKey,updateSchema,validateBoard,withPlotFields} from './src/board.js'
import {publicEvent,teamSnapshot,teamActivity,isWorkBeat,boardChanges} from './src/activity.js'
import {briefSection,buildBrief} from './src/brief.js'
import {reportChapterStep,requireWriteStep,renderChapterReply,chapterReplyStream} from './src/chapter-work.js'
import {chapterPlanInput,openingPlan,withOpeningReceipts} from './src/opening-plan.js'
import {planningRequest,focusedChapter,soloRequest,newPlanningChoices,planningChoiceSource} from './src/planning-request.js'
import {receivePlan,requiresChoice,choiceBeforeCards,decisionBoard,waitingSteps,planningLink,resumePlanning,unfinishedChoice,draftPreview,savedWork,restoreWork,singleCardBoard,planningIntegration} from './src/planning-handoff.js'
import {bindBatchVersion,planningEnvelope} from './src/planning-envelope.js'
import {allowPlanningCall,planningGuard,checkUpdateFields} from './src/planning-tools.js'
import {beginSelection,completeSelection} from './src/plot-selection.js'
import {beginReview,completeReview} from './src/event-review.js'
import {checkedConflicts} from './src/story-continuity.js'
import {auditReceipt,auditScope,completeAudit} from './src/chapter-audit.js'
import {projectPlots} from './src/plot-synopsis.js'
import {draftComparison,suspendDraft,continueDraft,reviewView,reviewFocusedEdit} from './src/plan-review.js'
import {stageBatch,stageEdits,focusedRequest,needsOutline,validateOutline,batchRange,pageWidth} from './src/planning-batches.js'
import {contractSchema,planningContract} from './src/planning-contract.js'
import {recordPreparation,assessPlanning,coverageCorrection} from './src/planning-outcome.js'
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
      const work=chapterWork.get(exec.agent)
      if(work?.candidate&&!integrationTools.has(exec.name))return '整理规划候选时只能使用工作板和作者澄清工具'
      return planningGuard(work,exec.name)
    })
  })
  ctx.inject(['llm','agents'],scope=>{
    scope.on('llm/stream',async function*(options,next){
      const id=options.sessionId
      if (!id || options.purpose || scope.agents.get(id)?.session.header.parentSession) {
        yield* next();return
      }
      const agent=scope.agents.get(id),work=chapterWork.get(agent)
      if(work?.waitingNotice){
        yield* chapterReplyStream(work.waitingNotice,options.signal)
        return
      }
      if(work?.staleChoice){
        yield* chapterReplyStream(work.notice??'原方案或工作板已变化，请按最新进展重新规划。',options.signal)
        return
      }
      if(!options.tools?.some(t=>t.name==='lg_chat_progress')){
        if(work?.planning||work?.focus)yield* chapterReplyStream('规划未完成。当前会话缺少协作面板工具，请在已登记作品的主会话中发起。',options.signal)
        else yield* next()
        return
      }
      const reply=work?.reply
      if(reply?.accepted && work.step===reply.step+1){
        work.reply=null
        const current=store.read(id)
        const text=current.revision===reply.revision
          ?reply.pause??renderChapterReply(current,reply.before,work.authorAnswer,reply.outcome,reply.alternatives)
          :reply.pause?'面板已变化，请重新查看当前待办。':renderChapterReply(current,reply.before,work.authorAnswer)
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
            else if(work.correctingBatch)attempt.phase='correcting'
            else if(work.pending?.selecting)attempt.phase='selection'
            else if(work.pending||work.review)attempt.phase='review'
            else if(choiceBeforeCards(work))attempt.phase='compare'
            else attempt.phase='organize'
          }
        }
        if(work?.planning&&!Object.hasOwn(work.planning,'prepared')){
          try{
            // Persist the actual click before Main's opening request, even if
            // the panel is backgrounded and the provider rejects its first call.
            if(work.planning.resume?.optionId)await readConversation(id,options.signal)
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
          if(work.planning&&!work.planning.resume&&task===work.planning.brief&&!task.startsWith('【作者答复 ')){
            work.firstSubmission={revision:store.read(id).revision,sourceId:work.originalAuthor??work.planning.messageId}
          }
          const chunks=await openingPlan(scope.llm,options,task,options.tools.find(t=>t.name==='lg_chat_progress'),observe,work.discussion,work.planning,
            issue=>{
              if(work.firstSubmission)work.firstSubmission.issue=issue
              else if(work.planning?.resume?.optionId)work.openingIssue=issue
            })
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
                authorAnswer:work.planning.repair?work.authorAnswer:work.authorAnswer??snapshot.conversationView?.authorReply??null,steps:work.plan?.map(s=>s.title)??[]
              },options.signal)
              options.signal?.throwIfAborted()
              ctx.get('literaryTeams').checkPlan(agent,work.candidate,work.candidate.sections?.map(s=>s.summary))
              const target=work.contract?.cards
              const selected=work.planning.resume?.optionId&&work.authorAnswer
              const direct=target?.total>6&&work.contract.optionCount===1&&!work.contract.deliverables.some(d=>d.kind==='choice')
              if(work.delivery==='chapter_plan'&&(selected||direct)&&target?.from&&!board.beats.length&&!snapshot.board.beats.length){
                if(target.total===1)work.singleChapter=target.from
                else if(target.total<=120&&target.total===target.to-target.from+1){
                  work.batchMode=true
                  work.outline=work.candidate.sections
                }
              }
              if(work.contract)store.record(id,receivePlan(work))
            }
          }catch(error){
            options.signal?.throwIfAborted()
            work.stopStatus=/缺少正文|缺少材料|章节不存在|阅读截止章超出作品/u.test(error.message)?'missing':'failed'
            if(error.code==='LG_STORY_READ_CHANGED'){
              work.readsChanged=true
              work.stopSummary='查阅的资料或审查状态已经变化，未写入章卡。请按原要求重新规划。'
            }
            if(error.repair)work.failedMember=error.repair
            const failure=error.repair?'规划未完成，已保留原任务'+(error.repair.exhausted?'。本成员额度已用完':''):'本轮规划未完成，未写入章节卡'
            store.record(id,{key:'plan-failed:'+work.planning.messageId,at:new Date().toISOString(),role:'coordinator',source:'execution',status:work.stopStatus,summary:work.stopSummary??failure})
            yield* chapterReplyStream(work.stopSummary??(failure+'。'+error.message+(error.repair&&!error.repair.exhausted?' 可在阶段待办让原规划成员继续修正。':'')),options.signal)
            return
          }
        }
        if(work?.candidate&&requiresChoice(work)&&!choiceBeforeCards(work)){
          work.stopStatus='partial'
          work.stopSummary='规划成员交回的独立候选不足，无法进行本轮选择。保留原方案，不写入章卡。'
          yield* chapterReplyStream(work.stopSummary,options.signal)
          return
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
        const messages=work?.focus?null:withOpeningReceipts(options.messages)
        let stream,request
        if(work?.focus){
          const current=store.read(id)
          if(current.revision!==work.focus.revision||!work.edit){
            yield* chapterReplyStream('章卡已变化，请查看最新工作板后再决定。',options.signal)
            return
          }
          if(!options.tools.some(t=>t.name==='lg_chat_update')){
            yield* chapterReplyStream('缺少单章修改工具，工作板未动。',options.signal)
            return
          }
          request=focusedRequest(options,work.focus,current,work.validationError)
        }else if(work?.candidate)request=planningIntegration(options,messages,work,integrationTools)
        if(request){
          if(!allowPlanningCall(work,request)){
            work.stopStatus='failed'
            const action=work.review?'章卡与原安排的核对':choiceBeforeCards(work)?'提交候选方向':work.focus?'单章修改':'本步规划'
            const count=work.staged?.rows.length??work.pending?.changed.length??0
            work.stopSummary=action+'连续未通过，已暂停。'+(count?'已保留 '+count+' 张暂稿。':'工作板未改动。')
            yield* chapterReplyStream(work.stopSummary,options.signal)
            return
          }
          const pin=bindBatchVersion(work,request)
          // After a failed conversion, serialize the selected proposal into
          // four short fields. The separate review keeps the author's model settings.
          if(work.resumedPlan&&work.singleChapter&&!work.pending&&!work.review&&scope.llm.prepareCall){
            const prepared=await scope.llm.prepareCall({provider:options.provider,model:options.model},options.signal,(controls,info)=>{
              if(!info.reasoning?.efforts.some(e=>e.id==='off'))return controls
              return {...controls,reasoningEffort:'off',maxTokens:Math.min(3072,options.maxTokens??3072)}
            })
            stream=prepared.stream({...request,...prepared.config})
          }else stream=scope.llm.stream(pin?.request??request)
          if(request.purpose==='lg-chat-plan-integration'&&work.batchMode){
            stream=planningEnvelope(stream,work,options.signal,field=>{
              store.record(id,{key:'envelope:'+work.planning.messageId+':'+work.step,at:new Date().toISOString(),
                role:'coordinator',source:'context',status:'reported',format:'trailing-brace',field,
                summary:'已找回完整的'+(field==='batch'?'本批章卡':'审查意见')+'，继续校验'})
            },pin)
          }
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
  const read=(id,authorPanel=false)=>{
    const teams=ctx.get('literaryTeams')
    const snapshot=store.read(id)
    const state=store.progress(id,snapshot.revision)
    const draft=draftPreview(state)
    const events=store.activity(id)
    // This projection is also used by lg_chat_read. Only the author panel
    // may display these notes, and only for the version actually reviewed.
    for(const event of events)if(event.review&&(!authorPanel||event.key!=='verified:'+snapshot.revision)){
      delete event.review.reportNotes
      delete event.review.readingQuestions
    }
    const end=events.findLast(e=>e.role==='coordinator'&&e.ended)
    const initial=end?.initialPlan
    const recovery=initial&&end.status==='failed'&&initial.revision===snapshot.revision?{
      initial:true,id:initial.id,end:end.key,revision:initial.revision,budgetBlocked:!!teams?.store.budgetBlocked?.()
    }:state?.kind==='retry'&&state.end===end?.key?{id:state.id,end:state.end,revision:snapshot.revision,
      answer:state.work.authorAnswer??null,question:state.work.planning.resume?.question??null,member:!!state.repair,exhausted:!!state.repair?.exhausted,
      budgetBlocked:!!teams?.store.budgetBlocked?.(),recheck:!!teams?.canRecheck?.(id,state.repair)}:undefined
    const review=reviewView(state)
    const all=teams?teams.store.tasks(id).filter(t=>t.owner===id&&t.role!=='character'):[],members=teamSnapshot(all)
    const linkedMembers=all.filter(t=>snapshot.board.tasks.some(r=>r.teamTaskId===t.id)&&!members.some(m=>m.id===t.id))
    const activity=[...events,...teamActivity(members)].sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-100)
    const agent=ctx.get('agents')?.get(id)
    const agentPreset=agent && (ctx.get('agentPresets')?.composedPreset(agent.ctx)??agent.session.header.agentPreset)
    return {...snapshot,...draft?{draft}:{},...recovery?{recovery}:{},...review?{review}:{},agentPreset:agentPreset??null,modelPhase:generating.get(id)?.phase??null,conversationView:store.conversation(id)?.view??initialView(),members,linkedMembers:teamSnapshot(linkedMembers),activity,teamsAvailable:!!teams,omittedMembers:Math.max(0,all.length-members.length)}
  }
  async function readConversation(id,signal,showPlan=false,authorPanel=false){
    sessionKey(id)
    const query=ctx.get('sessionQuery')
    if(!query)return read(id,authorPanel)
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
          if(receipt&&!receipt.id.startsWith('drift:')){
            const previous=store.read(id)
            const answered=previous.board.tasks.find(t=>t.id===receipt.id&&t.title===receipt.title&&t.status==='waiting')
            if(answered)store.update(id,previous.revision,{...previous.board,tasks:previous.board.tasks.map(t=>t===answered?{...t,status:'done'}:t)},'author')
          }
        }
        store.saveConversation(id,cursor,view)
      }
      const snapshot=read(id,authorPanel)
      if(previous?.cursor===cursor)restoreQuestionNotes(snapshot.conversationView,observation.events)
      snapshot.agentPreset??=observation.events.findLast(e=>e.type==='agent-preset/selected')?.data?.agentPreset??observation.header?.agentPreset??null
      const books=ctx.get('literaryBooks')
      snapshot.bookPath=books?.list().find(b=>!b.error&&!b.archived&&b.path===observation.header.cwd)?.path??null
      snapshot.characterStudies=!!(snapshot.bookPath&&!observation.header.parentSession&&
        ['standard','lg'].includes(snapshot.agentPreset)&&ctx.get('literaryTeams')?.characters)
      if(showPlan&&snapshot.conversationView.planLink&&!snapshot.board.beats.some(b=>!isWorkBeat(b))){
        const view=snapshot.conversationView
        const beats=await readPlan(observation.header.cwd,view.planLink,view.workingChapter,ctx.get('literaryBooks'))
        if(beats.length)snapshot.conversationView={...view,outline:beats,outlineFile:view.planLink}
      }
      return snapshot
    }finally{observation[Symbol.dispose]()}
  }
  const update=(id,revision,board,actor,preservePosition=false,state,operation)=>{
    const tasks=ctx.get('literaryTeams')?.store.tasks(id).filter(t=>t.role!=='character')??[]
    for(const item of board.tasks??[])if(item.teamTaskId&&!tasks.some(t=>t.owner===id&&t.id===item.teamTaskId))throw Error('绑定的 Agent 任务不属于当前会话')
    const previous=store.read(id).board
    if(actor==='agent'){
      if(!preservePosition)board=locateCurrentBeat(board)
      const existing=previous.beats
      for(const beat of board.beats??[]){
        if(isWorkBeat({...beat,chapters:beat.chapters??[]})&&!existing.some(b=>b.id===beat.id&&b.title===beat.title))throw Error('情节必须描述故事里发生的事。任务拆分请用 lg_chat_progress 的 steps。')
      }
    }
    const next=store.update(id,revision,board,actor,state,operation)
    if(actor==='agent')for(const [i,change] of boardChanges(previous,next.board).entries()){
      store.record(id,{key:'board:'+next.revision+':'+i,at:new Date().toISOString(),role:'coordinator',status:'done',...change,revision:next.revision,source:'board'})
    }
    return next
  }
  { const scope=ctx
    const own=exec=>{const agent=exec.agent;if(!agent||agent.session.header.parentSession)throw Error('仅当前主会话可以修改此工作面板');return agent.id}
    const register=(name,description,parameters,execute)=>scope.tools.register({name,description,parameters,output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},execute})
    scope.effect(()=>register('lg_chat_read','读取当前会话工作面板、情节计划和进度版本。不代表正式故事状态。需要当前面板且尚未从进展汇报取得版本，或版本冲突时读取。',{type:'object',properties:{},required:[],additionalProperties:false},(_args,exec)=>ctx.get('sessionQuery')?readConversation(own(exec)):read(own(exec))),'lg-chat: read tool')
    function reviewOrAsk(id,work,before,comparison,callId){
      const request=beginReview(work,comparison,before.revision)
      if(!request)return suspendDraft(store,id,work,before,comparison,callId)
      store.record(id,{key:'comparing:'+request.reviewId,role:'coordinator',source:'agent',at:new Date().toISOString(),
        status:'reported',summary:'对照原案 · 核对 '+request.checks+' 项事件的实际含义',...assessPlanning(work,work.plan)})
      return request
    }
    function askAboutConflicts(id,work,before,callId,found,audited){
      if(!found?.length)return
      const state=work.staged??work
      const conflicts=[...state.conflicts??[],...found]
      const subject=work.staged?{...work,staged:{...state,conflicts}}:{...work,conflicts}
      const comparison=draftComparison(subject,work.pending.board,true)
      if(!comparison?.findings.length)return
      state.conflicts=conflicts
      work.pending.comparison=comparison
      if(audited){
        work.evidenceReview=audited.evidenceReview
        work.audit=auditReceipt(work,audited,comparison.findings)
      }
      return suspendDraft(store,id,work,before,comparison,callId)
    }
    function writeBoard(input,exec){
      const id=own(exec),work=chapterWork.get(exec.agent)
      input=checkUpdateFields(work,input)
      const {revision,decision,card,batch,outline,edits,reviewId,judgments}=input
      let {board,verification}=input
      if(work?.reply?.pause||store.progress(id,revision)?.kind==='drift')throw Error('请等待作者确认原方案的调整')
      if(work?.review||reviewId!==undefined||judgments!==undefined){
        if(!work?.review||[board,verification,decision,card,batch,outline,edits].some(v=>v!==undefined))
          throw Error('本次只核对原案与章卡，不写卡或提交其他内容。')
        const before=store.read(id)
        if(revision!==before.revision||work.candidate.revision!==revision)throw Error('工作板已变化，请重新读取。')
        ctx.get('literaryTeams').checkPlan(exec.agent,work.candidate)
        const comparison=completeReview(work,{revision,reviewId,judgments})
        const assessed=work.assessments.slice(-judgments.length)
        const same=assessed.filter(j=>j.verdict==='same').length
        store.record(id,{key:'compared:'+reviewId,role:'coordinator',source:'agent',at:new Date().toISOString(),
          status:'reported',summary:'核对 '+judgments.length+' 项事件 · '+same+' 项原意保留',
          detail:assessed.map(j=>'第 '+j.chapter+' 章 · '+j.reason).join('\n'),...assessPlanning(work,work.plan)})
        if(comparison.findings.length)return suspendDraft(store,id,work,before,comparison,exec.callId)
        return {saved:false,revision,reviewed:judgments.length,next:work.pending?'核对最终版本':'继续拟卡'}
      }
      if(work?.pending?.selecting||input.selections!==undefined||input.candidateId!==undefined){
        const current=store.read(id)
        if(revision!==current.revision||work?.candidate?.revision!==revision)throw Error('工作板已变化，请重新读取。')
        ctx.get('literaryTeams').checkPlan(exec.agent,work.candidate)
        const selection=completeSelection(work,input)
        store.record(id,{key:'selected:'+selection.candidateId,role:'coordinator',source:'agent',at:new Date().toISOString(),
          status:'reported',summary:'已选取 '+selection.selected+' 段情节的前因、转折与结果',...assessPlanning(work,work.plan)})
        return selection
      }
      const editing=edits!==undefined
      if(editing&&(!work?.edit||[board,verification,decision,card,batch,outline].some(v=>v!==undefined))||
         work?.edit&&!editing)throw Error('当前修正仅能提交指定章号的 edits，不能提交其他章或整批草稿。')
      if((work?.batchMode||work?.decisions?.length)&&work.pending&&!verification)throw Error('整批暂稿已冻结，请单独复核当前候选。')
      if(outline!==undefined&&(!work||!needsOutline(work)||[board,verification,decision,card,batch].some(v=>v!==undefined)))
        throw Error('仅可在分批拟卡前单独提交情节分段。')
      if(work?.batchMode&&!work.pending&&!editing&&outline===undefined&&batch===undefined)
        throw Error('本次只可继续分批拟卡，不能重交整版。')
      if(batch!==undefined&&(!work?.batchMode||board!==undefined||card||decision||verification))throw Error('只能在当前分章任务中单独提交 batch。')
      if(card!==undefined&&(!work?.singleChapter||board!==undefined||decision||verification))throw Error('请在本轮单章规划中单独提交 card。')
      if(decision&&(!work?.candidate||board!==undefined||verification))throw Error('只能在当前规划交回后单独发起方向选择。')
      if(!work && !verification)return update(id,revision,board,'agent')
      if(work?.planning&&!work.candidate)throw Error('等待规划成员交回候选后再修改工作板。')
      if(work?.candidate&&work.candidate.revision!==revision)throw Error('规划候选与当前工作板版本不符。')
      if(work?.candidate){
        const rows=edits??batch?.chapters??(card?[card]:board?.beats?.flatMap?.(b=>b?.chapters))
        const notes=Array.isArray(rows)?rows.slice(0,120).map(c=>c?.note??c?.content).filter(t=>typeof t==='string'&&t.length<=4000):[]
        ctx.get('literaryTeams').checkPlan(exec.agent,work.candidate,notes)
      }
      if(verification&&(!work?.pending||[board,batch,outline,decision,card,edits].some(v=>v!==undefined)))throw Error('请单独核对当前轮候选，使用其 candidateId。')
      const before=store.read(id)
      if(before.revision!==revision)throw Error('计划已被更新，请重新读取后再修改。')
      if(work.focus){
        if(revision!==work.focus.revision||!work.edit)throw Error('指定章卡或工作板版本已变化。')
        const {draft}=stageEdits({...work},before.board,edits)
        const receipt=store.progress(id,revision)
        const note=draft.beats.flatMap(b=>b.chapters).find(c=>c.number===work.focus.number).note
        const evidence=receipt?.kind==='written'?ctx.get('literaryTeams').planningEvidence(exec.agent,receipt,revision,[note]):{}
        const source=evidence.receipt
        const waiting=reviewFocusedEdit(store,id,work,before,draft,exec.callId,evidence.chapters,source,evidence.history)
        if(waiting)return waiting
        const next=update(id,revision,draft,'agent',true,source)
        work.edit=null
        work.reply={before:before.board,step:work.step,callId:exec.callId,accepted:false,revision:next.revision}
        return {saved:true,revision:next.revision,edited:[work.focus.number]}
      }
      if((work.batchMode||editing)&&!verification){
        requireWriteStep(work)
        if(outline!==undefined){
          work.outline=validateOutline(outline,work.contract.cards,work.candidate.basis?.previous?.brief??work.planning.brief,work.planning.prepared)
          work.outlineStep=work.step
          work.plan=work.plan.map((s,i)=>({...s,status:i===work.plan.length-1?'running':'done'}))
          const progress=assessPlanning(work,work.plan)
          store.record(id,{key:'outline:'+work.planning.messageId,at:new Date().toISOString(),role:'coordinator',
            source:'agent',status:'reported',summary:'已划分 '+work.outline.length+' 个情节，开始拟卡',outline:work.outline,...progress})
          return {saved:false,revision,outline:work.outline,next:batchRange(work.contract.cards,0,pageWidth(work))}
        }
        let staged
        try{
          staged=editing?stageEdits(work,before.board,edits):stageBatch(work,before.board,batch)
          work.correctingBatch=false
        }catch(error){
          work.correctingBatch=true
          throw error
        }
        if(staged.next){
          const comparison=draftComparison(work,staged.draft)
          if(comparison?.findings.length)return reviewOrAsk(id,work,before,comparison,exec.callId)
          work.plan=work.plan.map((s,i)=>({...s,status:i===work.plan.length-1?'running':'done'}))
          const progress=assessPlanning(work,work.plan)
          const label=staged.edited?'只修正第 '+staged.edited.join('、')+' 章':'暂拟第 '+staged.range.from+'—'+staged.range.to+' 章'
          store.record(id,{key:'batch:'+work.planning.messageId+':'+staged.count,at:new Date().toISOString(),role:'coordinator',
            source:'agent',status:'reported',summary:label+' · '+staged.count+'/'+work.contract.cards.total+' 张，未保存',...progress})
          return {saved:false,revision,staged:staged.count,next:staged.next}
        }
        board=work.batchMode?projectPlots(staged.draft):staged.draft
      }
      if(work.singleChapter&&!editing&&!verification&&!card)throw Error('请提交本轮指定单章的 card，保留作者答复。')
      if(card!==undefined)board=singleCardBoard(before.board,work.singleChapter,card)
      if(work.candidate?.reused&&!verification){
        if(decision||!Array.isArray(board?.beats))throw Error('请沿用当前作者选择，只提交情节和章节。')
        board={...before.board,beats:board.beats}
      }
      if(decision)board=decisionBoard(work,before.board,decision,'direction:'+randomUUID())
      const pending=work.pending
      let audited
      if(verification){
        if(verification.candidateId!==pending.id || revision!==pending.revision || work.step<=pending.step)throw Error('候选版本已变化。请按当前工作板重新提交、再核对。')
        if(work.batchMode){
          const result=completeAudit(work,verification)
          if(result.retry){
            if(result.deferred){
              const {conflicts,audited}=result.deferred
              const question=askAboutConflicts(id,work,before,exec.callId,conflicts,audited)
              if(question)return question
            }
            const {numbers,questions}=result.retry
            const summary='仅补核 '+[numbers.length?'第 '+numbers.join('、')+' 章':'',questions.length?'原文第 '+questions.join('、')+' 题':''].filter(Boolean).join('、')
            store.record(id,{key:'proof:'+pending.id+':'+work.step,at:new Date().toISOString(),role:'coordinator',
              source:'agent',status:'reported',summary,...assessPlanning(work,work.plan)})
            return {saved:false,revision,candidateId:pending.id,next:summary}
          }
          audited=result.audited
          verification=result.complete
        }else{
          const note=pending.changed.find(c=>c.number===verification.chapter)?.note
          if(typeof verification.passage!=='string'||!verification.passage.trim()||!note?.includes(verification.passage)||typeof verification.check!=='string'||!verification.check.trim())throw Error('请引用本次变动章节的实际语句，并说明核对结果。')
        }
      }
      if(work.contract&&(verification||decision)){
        const review=audited?.evidenceReview??(verification??decision).evidenceReview
        work.evidenceReview=Array.isArray(review)&&review.length<=6?review:[]
      }
      const candidate=verification?pending.board:validateBoard(locateCurrentBeat(withPlotFields(before.board,board,work.batchMode)))
      if(verification&&work.contract&&verification.conflicts!==undefined){
        const found=audited?verification.conflicts:checkedConflicts(verification.conflicts,candidate.beats.flatMap(b=>b.chapters),undefined,work.candidate?.basis?.chapters,work.candidate?.basis?.characterHistory)
        const question=askAboutConflicts(id,work,before,exec.callId,found,audited)
        if(question)return question
      }
      const chapterRows=b=>b.beats.filter(beat=>beat.chapters.length)
      const changesChapters=JSON.stringify(chapterRows(before.board))!==JSON.stringify(chapterRows(candidate))
      const choices=work.candidate&&work.contract?newPlanningChoices(before.board,candidate):[]
      const waitOnly=!changesChapters&&(work.delivery==='chapter_plan'||decision&&choiceBeforeCards(work))&&choices.length>0
      if(waitOnly){
        if(JSON.stringify(candidate.beats)!==JSON.stringify(before.board.beats)||!choices.every(q=>candidate.tasks.find(t=>t.id===q.id)?.choices?.length>=2))
          throw Error('先选方向时请保留原情节，并给每个待作者回应的问题提供 2—4 个选项。')
      }else if(!changesChapters){
        if(work.plan && work.delivery==='chapter_plan')throw Error('请保存实际章卡，或先提交需要作者选择的 author_review 待办。')
        const next=update(id,revision,candidate,'agent')
        if(work.candidate)work.candidate.revision=next.revision
        return next
      }
      if(!waitOnly&&requiresChoice(work))throw Error('首报保留了作者选择，请先提交本轮待选方向。')
      requireWriteStep(work)
      if(changesChapters&&work.delivery==='chapter_plan' && (work.authorAnswer||work.batchMode) && !verification){
        const oldNotes=new Map(before.board.beats.flatMap(b=>b.chapters.map(c=>[c.number,c.note])))
        const changed=candidate.beats.flatMap(b=>b.chapters).filter(c=>c.note&&oldNotes.get(c.number)!==c.note)
        if(changed.length){
          const candidateId=randomUUID()
          const comparison=draftComparison(work,candidate,true)
          work.pending={id:candidateId,step:work.step,revision,board:candidate,changed,comparison}
          beginSelection(work)
          const scope=work.batchMode?auditScope(work):null
          const local=scope?.mode==='delta'
          if(local)work.pending.changed=changed.filter(c=>scope.numbers.includes(c.number))
          if(work.contract&&comparison?.findings.length)return reviewOrAsk(id,work,before,comparison,exec.callId)
          if(work.contract){
            work.plan=work.plan.map((s,i)=>({...s,status:i===work.plan.length-1?'running':'done'}))
            const progress=assessPlanning(work,work.plan)
            store.record(id,{key:'draft:'+candidateId,at:new Date().toISOString(),role:'coordinator',source:'agent',
              status:'reported',summary:local?'修正第 '+scope.changed.join('、')+' 章 · 复核 '+scope.numbers.length+' / '+changed.length+' 章及跨章影响':'已拟 '+changed.length+' 张章卡，'+(comparison?.findings.length?comparison.findings.length+' 项原方案安排待核对':work.pending.selecting?'提取情节梗概再复核':'复核后再保存'),...progress})
          }
          return {saved:false,candidateId,revision,...comparison?{comparison}:{},authorAnswer:work.authorAnswer,changedChapters:work.pending.changed,
            next:work.pending.selecting?'先从情节内选择原句生成梗概。':local?'查验修正及跨章影响，只为本次指定的章卡提交 coverage，不重交其他章卡。':
              work.batchMode?'对照全部情节与章卡。单独提交 verification，coverage 逐章引用事件原句。承诺、行动与时间冲突须在 verification.conflicts 引用前后章原句，不重交章卡。':
              '先审读候选的全部改动。逐场核对动作、物件、对话、信息接收人是否遵守作者决定，考虑间接泄露；发现违例就改写并重新提交完整 board。全都满足时单独调用 lg_chat_update({revision,verification:{candidateId,chapter,passage,check}})，引用关键章的真实原句并说明依据。'}
        }
      }
      const receipt=changesChapters&&work.candidate?.source?.fingerprint?
        {kind:'written',task_id:work.candidate.task_id,source:{fingerprint:work.candidate.source.fingerprint,
          ...work.candidate.source.supplement?{supplement:work.candidate.source.supplement}:{}}}:undefined
      const next=update(id,revision,candidate,'agent',false,receipt,verification&&work.batchMode?'batch':undefined)
      const plannedChoices=work.candidate?newPlanningChoices(before.board,next.board):[]
      const link=planningLink(work,plannedChoices,next.board)
      const completed=waitOnly?waitingSteps(work):work.plan.map(s=>({...s,status:'done'}))
      const {steps,outcome}=assessPlanning(work,completed,before.board,next.board)
      if(outcome&&work.decisions?.length)outcome.decisions=work.decisions.map(({title,answer})=>({title,answer}))
      const alternatives=work.candidate?.artifact.alternatives
      const linkedAfter=work.planning?.prepared?.after
      work.outcome=outcome
      work.candidate=null;work.planning=null
      work.pending=null
      if(verification){
        const {chapter,passage,check}=audited?.coverage.find(c=>audited.scope.numbers.includes(c.chapter))??verification
        const summary=audited?(audited.scope.mode==='delta'?'复核 '+audited.scope.numbers.length+' 章及跨章影响，沿用 '+(audited.coverage.length-audited.scope.numbers.length)+' 章核对结果':
          '逐章核对 '+audited.coverage.length+' 张章卡与情节梗概'):'核对第 '+chapter+' 章与作者选择'
        store.record(id,{key:'verified:'+next.revision,at:new Date().toISOString(),role:'coordinator',source:'agent',
          status:'reported',summary,review:{chapter,passage,check,...audited?{scope:audited.scope,coverage:audited.coverage}:{},
            ...audited?.readingQuestions?{readingQuestions:audited.readingQuestions}:{},
            ...audited?.reportNotes?{reportNotes:audited.reportNotes}:{}}})
      }
      store.record(id,{key:'written:'+next.revision,at:new Date().toISOString(),role:'coordinator',source:'board',discussion:!!work.discussion,plannedChoices,planningLink:link,linkedAfter,status:outcome?.status??'done',summary:(waitOnly?'候选待作者决定 · 工作板 v':'章节卡已写入工作板 v')+next.revision,steps,outcome})
      if(waitOnly||work.delivery==='chapter_plan'){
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
      const correction=coverageCorrection(summary,work?.planning?.prepared)
      const reportKey='report:'+randomUUID()
      store.record(id,{key:reportKey,...correction?{correction}:{},...(result?{result}:{}),...(openingReport?{opening:true,contract:assignment,...exec.callId?.startsWith('lg-public-plan-')?{format:'main-public-lines'}:{}}:{}),...(completedTitle?{awaitPaint:true}:{}),...(outcome?.detail?{detail:outcome.detail}:{}),at:new Date().toISOString(),role:task?.role??'coordinator',taskId:task?.id??'',status:'reported',summary:summary.trim(),source:'agent',...published})
      if(!task && steps?.length){
        // Apply any accepted panel reply before returning the editable revision.
        return Promise.all([readConversation(id,exec.signal),(openingReport||completedTitle)?presentation.wait(id,reportKey,exec.signal):null]).then(([{revision,board,conversationView},shown])=>{
          const authorAnswer=work?.authorAnswer??conversationView.authorReply??null
          if(work)work.authorAnswer=authorAnswer
          return {recorded:true,revision,board,...correction?{correction}:{},...(openingReport?{openingPlan:true}:{}),...(assignment?{contract:assignment}:{}),...(completedTitle?{discussionResult:true}:{}),...(shown?{presentation:shown}:{}),authorAnswer,...(published.outcome?{outcome:published.outcome}:{}),...(work?.plan?{steps:work.plan,next:work.contract?'成员交回后依据实际成果推进。可直接保存章节草案，或先提交作者待选事项。':work.plan.at(-1).status==='running'?'下一次调用 lg_chat_update，写卡后依据实际交付显示进度。':'按 steps 推进一项，保留标题。进度只标记执行顺序，实际交付以 outcome 为准。'}:{})}
        })
      }
      return {recorded:true}
    }),'lg-chat: progress tool')
  }
  ctx.inject(['agents','systemPrompt'],scope=>{
    const attached=new Map(),briefs=new WeakMap()
    // The explanatory text is already in the conversation at this point.
    // A failed handoff must also terminate the native turn as a failure.
    scope.on('agent/turn-stopping',({agent,turn})=>{
      const work=chapterWork.get(agent)
      if(work&&work.turn===turn&&work.stopStatus==='failed')throw Error('规划执行失败，未写入章卡。')
    })
    scope.on('agent/pre-step',async ({agent,turn,step},next)=>{
      const decision=await next()
      if(decision.kind!=='enter'||agent.session.header.parentSession)return decision
      const preset=ctx.get('agentPresets')?.composedPreset(agent.ctx)??agent.session.header.agentPreset
      const authorInput=decision.messages.some(m=>m.source?.kind==='user')
      const work=chapterWork.get(agent)
      if(authorInput&&ctx.get('literaryTeams')?.trialRequest?.(decision.messages)){
        briefs.delete(agent);chapterWork.delete(agent);soloTurns.delete(agent)
        return decision
      }
      if(authorInput || work?.turn!==turn){
        if(authorInput){
          if(soloRequest(decision.messages))soloTurns.add(agent)
          else soloTurns.delete(agent)
        }
        const author=decision.messages.find(m=>m.source?.kind==='user')
        const answer=author?.content?.[0]?.type==='text'&&author.content[0].text.match(/^【作者答复 ([\w:-]{1,80})】\n([^\n]+)\n决定：([\s\S]{1,1200})$/)
        if(answer&&answer[1].startsWith('drift:')){
          const teams=ctx.get('literaryTeams')
          let resumed,notice
          if(author.content.length===1&&decision.messages.filter(m=>m.source?.kind==='user').length===1&&
             teams?.beginPlanning?.(agent,decision.messages)){
            try{resumed=continueDraft(store,teams,agent,answer,turn,step,author.id)}
            catch(error){notice='章卡仍未保存。'+error.message}
          }
          chapterWork.set(agent,resumed??{turn,step,staleChoice:true,notice})
          return decision
        }
        const retry=author?.content?.[0]?.type==='text'&&author.content[0].text.startsWith('【继续拟卡 ')
        if(retry){
          const choice=unfinishedChoice(read(agent.id))
          if(choice&&author.content.length===1&&author.content[0].text===choice.command&&
             decision.messages.filter(m=>m.source?.kind==='user').length===1&&
             ctx.get('literaryTeams')?.beginPlanning?.(agent,decision.messages)){
            if(choice.initial){
              // Re-resolve the original author message inside this session.
              // The retry command cannot supply a new prompt, book or scope.
              const initial=store.activity(agent.id).findLast(e=>e.role==='coordinator'&&e.ended)?.initialPlan
              const event=agent.session.snapshotEvents().find(e=>e.seq===initial?.seq&&e.type==='user/message')
              const original=event?.data
              const task=original&&chapterPlanInput([original])
              const request=task&&planningRequest([original],task)
              if(initial?.id!==choice.id||!request||request.brief!==task||task.startsWith('【作者答复 ')){
                chapterWork.set(agent,{turn,step,staleChoice:true})
                return decision
              }
              const planning={...request,messageId:author.id,retryIssue:initial.issue}
              chapterWork.set(agent,{turn,step,task,opening:task,planning,originalAuthor:original.id,outcomes:[]})
              return decision
            }
            if(choice.reopen){
              const {resume}=choice
              const task='【作者答复 '+choice.id.slice(8)+'】\n'+resume.question+'\n决定：'+resume.answer
              const planning={brief:task,messageId:author.id,optionCount:1,optionRange:{min:1,max:1},resume,reopen:true,retryIssue:choice.reason}
              chapterWork.set(agent,{turn,step,task,opening:task,planning,authorAnswer:resume.answer,outcomes:[]})
              return decision
            }
            const state=store.progress(agent.id,store.read(agent.id).revision)
            const work=restoreWork(state,turn,step,author.id)
            if(choice.recheck)work.planning.recheck=true
            store.record(agent.id,{key:'resume:'+author.id,at:new Date().toISOString(),role:'coordinator',
              source:'agent',status:'reported',summary:choice.recheck?'重验原规划成员已交的修正':state.repair?'原规划成员继续修正交稿':'继续整理已交回的规划',
              contract:work.contract,...work.outline?{outline:work.outline}:{},...assessPlanning(work,work.plan)})
            chapterWork.set(agent,work)
          }else chapterWork.set(agent,{turn,step,staleChoice:true})
          return decision
        }
        const number=authorInput&&['standard','lg'].includes(preset)&&focusedChapter(decision.messages)
        if(number){
          const {revision,board}=store.read(agent.id)
          const notice=store.progress(agent.id,revision)?.kind==='drift'?'还有未确认的章卡调整，请先在面板选择。':
            !board.beats.some(b=>b.chapters.some(c=>c.number===number))?'当前工作板还没有第 '+number+' 章卡，其他章节未动。':null
          chapterWork.set(agent,notice?{turn,step,staleChoice:true,notice}:
            {turn,step,focus:{number,revision,brief:author.content.map(b=>b.text).join('\n')},edit:{numbers:[number],board}})
          return decision
        }
        const history=answer?store.activity(agent.id):[]
        const previous=history.findLast(e=>e.key.startsWith('written:'))
        const linked=answer&&planningChoiceSource(history,store.read(agent.id).board,answer[1],answer[2])
        const task=linked?answer[0]:authorInput?chapterPlanInput(decision.messages):null
        const resume=linked&&resumePlanning(linked,store.read(agent.id).board,answer[1],answer[3])
        const intent=authorInput&&['standard','lg'].includes(preset)?planningRequest(decision.messages,task):null
        const planning=intent&&ctx.get('literaryTeams')?.beginPlanning?.(agent,decision.messages)?intent:null
        if(planning&&store.progress(agent.id,store.read(agent.id).revision)?.kind==='drift'){
          chapterWork.set(agent,{turn,step,staleChoice:true,notice:'尚有章卡调整待确认。请先在面板选择保留原安排或按此调整继续。'})
          return decision
        }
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
        // A mixed assignment can continue in the ordinary agent loop. Never
        // unrestrict additional calls from the same response that saved it.
        if(work.outcome&&!work.plan&&!work.candidate&&!work.reply&&work.delivery==='continue'){
          work.allowed=null
          work.phaseKeys=null
        }
        if(decision.messages.some(m=>m.source?.kind!=='runtime-context'))work.reply=null
      }
      const current=store.read(agent.id).board.beats.find(b=>b.status==='current'&&!isWorkBeat(b))
      chapterWork.get(agent).plot=current?{id:current.id,goal:current.goal}:null
      return decision
    })
    const attach=agent=>{
      if(attached.has(agent))return
      const task=agent.session.header.parentSession&&ctx.get('literaryTeams')?.store.taskForChild?.(agent.id)
      const progress=task&&(!task.preset||task.outline_action||task.report_progress)&&ctx.tools.get('lg_chat_progress',agent)
      const offProgress=progress&&agent.ctx.tools.register({...progress,
        description:'可选。用一句话向作者汇报一项具体发现，最多 240 字。无需汇报工具和执行过程。',
        parameters:{type:'object',properties:{summary:{type:'string',maxLength:240,minLength:1}},required:['summary'],additionalProperties:false}})
      const offPrompt=agent.ctx.systemPrompt.section({name:'lg-chat:working-panel',order:3400,interpolate:false,text:()=>{
        if(agent.session.header.parentSession)return progress?memberGuidance:''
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
          if(work?.candidate||work?.batchMode||work?.focus||work?.edit){
            const result=event.data.message
            const detail=result.isError&&result.content?.find(b=>b.type==='text')?.text
            work.validationError=detail?detail.slice(0,480):undefined
          }
          if(work?.openingCallId&&event.data.message.toolCallId===work.openingCallId)work.openingAccepted=!event.data.message.isError
          if(reply && event.data.message.toolCallId===reply.callId)reply.accepted=!event.data.message.isError
          // Checkpoint before the next provider call. Never replace a newer
          // board revision or a pending author choice.
          if(!event.data.message.isError&&work?.candidate&&work.contract&&(work.staged||work.pending)&&!work.outcome){
            const revision=work.candidate.revision
            if(store.read(session.id).revision===revision&&store.progress(session.id,revision)?.kind!=='drift')
              store.saveProgress(session.id,revision,{kind:'staged',work:savedWork(work)})
          }
        }
      }
      if(!['turn/start','turn/end','tool/call'].includes(event.type))return
      const task=ctx.get('literaryTeams')?.store.taskForChild?.(session.id)
      if(session.header.parentSession&&!task)return
      const record=publicEvent(event,{role:task?.role??'coordinator',taskId:task?.id??''})
      if(event.type==='turn/end'&&(record?.status==='done'||record?.status==='failed'&&closing?.stopStatus==='failed')){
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
      if(record?.ended&&record.status==='failed'&&closing?.firstSubmission&&!closing.plan&&!closing.candidate){
        const {sourceId,revision,issue}=closing.firstSubmission
        const original=session.snapshotEvents().find(e=>e.type==='user/message'&&e.data.id===sourceId&&e.data.source?.kind==='user')
        if(original&&store.read(session.id).revision===revision&&!['drift','staged','retry'].includes(store.progress(session.id,revision)?.kind)){
          record.initialPlan={id:'opening:'+randomUUID(),seq:original.seq,revision,issue}
          record.summary=issue?'执行计划未提交。'+issue:'执行计划未提交，尚未委派。'
        }
      }
      if(record?.ended&&record.status==='failed'&&closing?.openingIssue&&!closing.plan&&!closing.candidate){
        record.openingIssue=closing.openingIssue
        record.summary='执行计划未提交。'+closing.openingIssue
      }
      if(record?.ended&&closing?.stopSummary)record.summary=closing.stopSummary
      // Keep the old checkpoint for inspection. A changed page requires a fresh plan.
      if(record?.ended&&closing?.contract&&closing.plan&&!closing.outcome&&!closing.readsChanged&&(closing.failedMember||closing.candidate)&&
         ['failed','partial','missing','paused'].includes(record.status)){
        const revision=closing.failedMember?.revision??closing.candidate.revision
        if(store.read(session.id).revision===revision&&store.progress(session.id,revision)?.kind!=='drift')
          store.saveProgress(session.id,revision,{kind:'retry',id:'resume:'+randomUUID(),end:record.key,
            repair:closing.failedMember,work:savedWork(closing,{retry:true})})
      }
      if(record)store.record(task?.owner??session.id,record)
    })
    for(const agent of scope.agents.list())attach(agent)
    scope.effect(()=>()=>{for(const off of attached.values())off();attached.clear()})
  })
  const readContinuation=(path,after)=>continuationOutline(path,after,ctx.get('literaryBooks'))
  ctx.effect(()=>ctx.provide('literaryChat',{read,update:(id,revision,board,actor,preserve,state)=>update(id,revision,board,actor,preserve,state),readContinuation,validateOutline,authoredSelection}),'lg-chat: working plans')
  ctx.inject(['connection'],scope=>scope.effect(()=>scope.connection.fetch.register({path:'/api/lg/chat',methods:['POST'],requestBody:'buffered',async fetch(request){
    try{
      const input=await request.json()
      let value
      if(input.action==='read'){
        value=await readConversation(input.sessionId,request.signal,true,true)
        const trials=ctx.get('literaryTeams')?.trials
        if(trials&&value.bookPath)value.trial=trials.panel(input.sessionId,value.bookPath)
        if(input.visible===true)presentation.visible(input.sessionId)
      }else if(input.action==='character-cancel'){
        ctx.get('literaryTeams')?.characters?.cancel(sessionKey(input.sessionId),input.ticket)
        value={received:true}
      }else if(['character-menu','character-preview','character-run'].includes(input.action)){
        const owner=sessionKey(input.sessionId),snapshot=await readConversation(owner,request.signal)
        const characters=ctx.get('literaryTeams')?.characters
        if(!snapshot.characterStudies||snapshot.revision!==input.revision||snapshot.review||snapshot.modelPhase)
          throw Error('请在空闲的作品主会话中按最新工作板发起人物推演')
        const binding={owner,path:snapshot.bookPath,revision:snapshot.revision}
        if(input.action==='character-menu')value=characters.menu(binding.path,input.through_chapter)
        else if(input.action==='character-preview')value=characters.prepare(binding,input.form)
        else value=await characters.run(binding,input.ticket,request.signal)
      }else if(['save-trial','retain-trial','trial-compare'].includes(input.action)){
        const trials=ctx.get('literaryTeams')?.trials
        if(!trials)throw Error('请启用文学协作')
        const owner=sessionKey(input.sessionId),snapshot=await readConversation(owner,request.signal)
        if(!snapshot.bookPath||snapshot.revision!==input.revision||snapshot.review||snapshot.modelPhase||
          trials.panel(owner,snapshot.bookPath)?.id!==input.reviewId)throw Error('作品、章卡或试稿已变化')
        if(input.action==='trial-compare')value=trials.compare(owner,input.reviewId,input.response)
        else if(input.action==='retain-trial')value=trials.retain(owner,input.reviewId,input.revision)
        else value=trials.save(owner,input.reviewId,input.revision)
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

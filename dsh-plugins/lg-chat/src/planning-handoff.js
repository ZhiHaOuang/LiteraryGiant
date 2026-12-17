import {chapterNoteSchema} from './board.js'
import {withPlanningResult} from './planning-request.js'
import {assessPlanning} from './planning-outcome.js'

// Credit the deliverables that actually came back. Main still owns the
// outline, any choice and the saved cards. The first unfinished step is live.
export function receivePlan(work){
  const {candidate,contract}=work
  let active=false
  work.plan=contract.deliverables.map(({title,kind})=>{
    const delivered=kind==='evidence'||kind==='options'||kind==='choice'&&!!work.authorAnswer
    const status=delivered?'done':active?'queued':'running'
    if(!delivered)active=true
    return {title,status}
  })
  const {steps,outcome}=assessPlanning(work,work.plan)
  const material={
    fingerprint:candidate.source.fingerprint,
    chapters:candidate.basis?.chapters.map(c=>({number:c.number,version:c.version_id,paragraphs:c.paragraphs.length}))??[],
    records:candidate.basis?.records?.length??0,
    checks:candidate.basis?.checks.map(({question,citations,missingChapter})=>({question,...missingChapter?{missingChapter}:{},locations:citations.map(({chapter,paragraph})=>({chapter,paragraph}))}))??[]
  }
  const reuseSummary=work.resumedPlan?'沿用上次 Main 拆分，按已选方案继续拟卡':'沿用已选规划候选，按原文复核后拟卡'
  return {key:candidate.reused?'reuse:'+work.planning.messageId:'handoff:'+candidate.task_id,material,at:new Date().toISOString(),role:'coordinator',source:'execution',
    status:'reported',summary:candidate.reused?reuseSummary:'规划交回 '+outcome.received+' / '+outcome.expected+' 个候选，附 '+outcome.checked+' / '+outcome.checks+' 项原文依据',steps,outcome}
}

export function branchOptions(work){
  const alternatives=work?.candidate?.artifact.alternatives
  if(work?.delivery!=='chapter_plan'||work.authorAnswer||!(alternatives?.length>=2)||
    work.candidate.metrics?.received!==alternatives.length)return []
  const names=alternatives.map(a=>a.title.trim().replace(/\s+/gu,' '))
  const prefix=new Set(names).size!==names.length||names.some(name=>name.length>80)
  return alternatives.map((a,i)=>({
    id:a.id,label:prefix?String.fromCharCode(65+i)+' · '+names[i].slice(0,76):names[i]
  }))
}

export function choiceBeforeCards(work){
  return work.contract?.deliverables.some(d=>d.kind==='choice')&&branchOptions(work).length>0
}

// Only a question and its rationale come from Main. Labels and mapping are
// derived from the validated member result, never inferred from array order
// on the next turn. No placeholder chapter or target change is required.
export function decisionBoard(work,board,decision,id){
  const options=branchOptions(work)
  if(!options.length||!decision?.title?.trim()||/[\r\n]/u.test(decision.title))throw Error('待选方向需要独立候选和单行问题。')
  const item={id,kind:'author_review',status:'waiting',title:decision.title,note:decision.note,choices:options.map(o=>o.label)}
  return {...board,mode:'planning',tasks:[...board.tasks,item]}
}

export function planningLink(work,choices,board){
  if(!choices.length||!work.candidate||!work.contract)return
  const options=branchOptions(work)
  const {task_id:taskId,source:{fingerprint}}=work.candidate
  return {taskId,fingerprint,assignment:{brief:work.planning.brief,checks:work.contract.checks,cards:work.contract.cards},
    answers:choices.map(({id,title})=>{
      const task=board.tasks.find(t=>t.id===id)
      return {id,title,note:task.note,choices:task.choices?.slice(),options:options.filter(o=>task.choices?.includes(o.label))}
    })}
}

export function resumePlanning(receipt,board,id,answer){
  const link=receipt?.planningLink
  const row=link?.answers.find(t=>t.id===id)
  const task=board.tasks.find(t=>t.id===id)
  if(!row||!task||row.title!==task.title||row.note!==task.note||
     JSON.stringify(row.choices)!==JSON.stringify(task.choices))return
  const selected=row.options.find(o=>o.label===answer)
  return {taskId:link.taskId,fingerprint:link.fingerprint,question:row.title,optionId:selected?.id,assignment:link.assignment}
}

// Only the immediately preceding failed refinement can reuse a saved choice.
// A custom reply, edited task, intervening turn or newer board invalidates it.
export function unfinishedChoice({activity,conversationView,board,revision}){
  const events=activity.filter(e=>e.role==='coordinator')
  const end=events.findLastIndex(e=>e.ended)
  if(end<0||events[end].status!=='failed')return
  const prior=events.findLastIndex(e=>e.ended&&e.status==='waiting')
  if(prior<0)return
  const receipt=events.slice(0,prior).findLast(e=>e.key?.startsWith('written:'))
  const first=events.findIndex((e,i)=>i>prior&&e.ended)
  const turn=events.slice(prior+1,first)
  if(receipt?.key!=='written:'+(revision-1)||!turn.some(e=>e.key?.startsWith('plan-failed:')&&e.status==='failed'))return
  const decisions=receipt.planningLink?.answers??[]
  if(decisions.length!==1)return
  const [{id,title}]=decisions
  const record=conversationView?.answers?.[id]
  if(!record||record.title!==title||!board.tasks.some(t=>t.id===id&&t.kind==='author_review'&&t.status==='done'))return
  const seq=i=>Number(events[i].key.split(':').at(-1))
  if(!(seq(prior)<record.seq&&record.seq<seq(first)))return
  const resume=resumePlanning(receipt,board,id,record.answer)
  if(!resume?.optionId)return
  const cards=resume.assignment.cards??turn.find(e=>e.opening)?.contract?.cards
  // If Main's own conversion failed before a draft, it already issued a
  // plan. Only continue that plan across uninterrupted, source-bound attempts.
  let opening
  for(let i=first;i<end;){
    const next=events.findIndex((e,k)=>k>i&&e.ended)
    const attempt=events.slice(i+1,next)
    const reuse=attempt.find(e=>e.key?.startsWith('reuse:'))
    if(events[i].status!=='failed'||reuse?.material?.fingerprint!==resume.fingerprint||
       attempt.some(e=>e.key?.startsWith('draft:')))return
    opening??=attempt.find(e=>e.opening&&e.contract?.optionCount===1)
    if(!opening||opening.contract.deliverables.at(-1)?.kind!=='cards')return
    i=next
  }
  return {id,answer:record.answer,opening,resume:{...resume,assignment:{...resume.assignment,cards}},
    command:'【继续拟卡 '+id+' v'+revision+' #'+seq(end)+'】\n沿用已选方向「'+record.answer+'」，'+(opening?'按上次的 Main 拆分继续拟章卡。':'按原任务继续拟章卡。')}
}

export function waitingSteps(work){
  const kinds=work.contract.deliverables.map(d=>d.kind)
  let index=kinds.indexOf('choice')
  if(index<0)index=work.plan.findIndex(s=>s.status==='running'||s.status==='waiting')
  if(index<0)index=work.plan.length-1
  return work.plan.map((s,i)=>({...s,status:i===index?'waiting':s.status==='done'?'done':'queued'}))
}

// Only for one explicitly numbered target on an empty plot. The author has
// already selected the direction. No task, status, goal or id comes from the LLM.
const singleCardSchema={type:'object',required:['plot','summary','title','note'],additionalProperties:false,properties:{
  plot:{type:'string',minLength:1,maxLength:160,description:'情节名称'},
  summary:{type:'string',minLength:1,maxLength:1000,description:'情节梗概'},
  title:{type:'string',minLength:1,maxLength:160,description:'章名'},
  note:{...chapterNoteSchema,minLength:1}
}}
export function singleCardBoard(board,number,card){
  if(!Number.isSafeInteger(number)||number<1||board.beats.length||!card||
    Object.keys(card).length!==4||singleCardSchema.required.some(k=>typeof card[k]!=='string'||!card[k].trim()))
    throw Error('仅在空白情节上按本轮明确的单章目标提交完整章卡。')
  return {...board,mode:'planning',beats:[{id:'plot:'+number,title:card.plot,note:card.summary,status:'current',
    chapters:[{id:'chapter:'+number,number,status:'current',title:card.title,note:card.note}]}]}
}

// The request is a projection of the same receipt the author sees. Keep DSH's
// session, controls, history and tool-call identities. No extra summary model.
export function planningIntegration(options,messages,work,allowed){
  const plan=work.candidate
  let tools=options.tools.filter(t=>allowed.has(t.name))
  let instruction=''
  if(work.contract&&work.delivery==='chapter_plan'){
    const deciding=choiceBeforeCards(work)
    const next=deciding?'请比较各方向，根据材料说明核心取舍，只调用 lg_chat_update({revision,decision:{title,note}}) 发起一次方向选择。系统会附上所有候选原名。不要先写卡、假定作者选择或另问。':
      work.pending?'请核对刚才返回的候选与作者答复。符合则提交 verification，否则提交修订后的完整 board。':
      '请按本轮依据完成规划，可直接调用 lg_chat_update({revision,board}) 保存完整的工作板。保留已有作者任务及目标。把作者最新答复落实到具体章节。需作者先决定时允许只保存 author_review 待选任务，给出 2—4 个明确 choices，暂不写卡。'
    instruction=' 使用本次回执中的 revision，执行步骤已按成员成果自动推进，勿为逐项打勾重复汇报。'+next
    if(work.singleChapter){
      instruction=' 本轮只处理第 '+work.singleChapter+' 章的候选。章号、作者答复及待办由工作板保留。'+(work.pending?
        '单独提交 verification，引用刚拟章卡 note 中的原句核对作者答复与事实边界。如不符，单独重交 card 修订。':
        '只调用 lg_chat_update({revision,card:{plot,summary,title,note}}) 一次。按已选方案给出情节名、情节梗概、章名和具体的章卡。缺失部分只能作为假设，勿冒充已读正文。')
      tools=tools.filter(t=>t.name==='lg_chat_update').map(t=>{
        const {revision,verification}=t.parameters.properties
        const properties={revision,card:singleCardSchema}
        if(work.pending){
          properties.verification={...verification,properties:{...verification.properties,
            candidateId:{type:'string',enum:[work.pending.id]},chapter:{type:'integer',enum:[work.singleChapter]}}}
        }
        return {...t,description:'拟定本轮章卡或核对草案；一次只做一项。',parameters:{...t.parameters,properties,required:work.pending?['revision']:['revision','card']}}
      })
    }else if(plan.reused){
      // This action can only modify scenes and chapters. Preserve author tasks,
      // title, goal and mode on the host without having Main retype them.
      instruction+=' 沿用作者选定的原方案。仅提交 board.beats，保留其余情节，其他字段由系统保留。不要重派或重新选择。'
      tools=tools.filter(t=>t.name==='lg_chat_update').map(t=>{
        const {revision,board,verification}=t.parameters.properties
        const properties={revision,board:{type:'object',properties:{beats:board.properties.beats},required:['beats'],additionalProperties:false}}
        if(work.pending)properties.verification=verification
        return {...t,description:'提交当前工作板上的情节及章节，或单独核对刚提交的章卡。',parameters:{...t.parameters,properties,required:work.pending?['revision']:['revision','board']}}
      })
    }else if(deciding){
      tools=tools.filter(t=>t.name==='lg_chat_update').map(t=>{
        const {revision,decision}=t.parameters.properties
        return {...t,description:'保存候选和待作者决定的问题，保留原有章卡。',parameters:{...t.parameters,properties:{revision,decision},required:['revision','decision']}}
      })
    }
  }
  const progress=work.contract?assessPlanning(work,work.plan):{}
  const result={...plan,...progress}
  if(work.pending)result.draft={candidateId:work.pending.id,revision:work.pending.revision,chapters:work.pending.changed}
  return {...options,tools,messages:withPlanningResult(messages,result,instruction),purpose:'lg-chat-plan-integration'}
}

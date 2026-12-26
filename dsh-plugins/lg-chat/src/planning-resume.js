// Shared by the desktop panel and host. Keep the recovery decision free of Node-only imports.
import {authoredSelection} from './planning-contract.js'

export function resumePlanning(receipt,board,id,answer){
  const link=receipt?.planningLink
  const row=link?.answers.find(t=>t.id===id)
  const task=board.tasks.find(t=>t.id===id)
  if(!row||!task||row.title!==task.title||row.note!==task.note||
     JSON.stringify(row.choices)!==JSON.stringify(task.choices))return
  const selected=row.options.find(o=>o.label===answer)
  const authored=!selected&&row.options.length>=2&&authoredSelection(answer,receipt.linkedAfter)
  return {taskId:link.taskId,fingerprint:link.fingerprint,question:row.title,answer,assignment:link.assignment,
    optionId:selected?.id??authored?.id,...authored?{authored:true}:{}}
}

// Only a server-issued receipt for the immediately preceding failed turn is
// actionable. A selected label alone can never substitute for a member result.
export function unfinishedChoice({activity,revision,recovery,board,conversationView}){
  const end=activity.findLast(e=>e.role==='coordinator'&&e.ended)
  if(!end)return
  if(!recovery&&end.status==='failed'){
    // The provider may reject Main's tool JSON before there is a contract or
    // a new member. Only retry the exact, still-current author selection.
    const receipt=activity.findLast(e=>e.key==='written:'+(revision-1))
    const choices=receipt?.planningLink?.answers
    if(choices?.length!==1)return
    const [{id,title}]=choices,record=conversationView?.answers?.[id]
    if(!record||title!==record.title||!board.tasks.some(t=>t.id===id&&t.kind==='author_review'&&t.status==='done'))return
    const start=activity.findIndex(e=>e.role==='coordinator'&&e.started&&Number(e.key.split(':').at(-1))<record.seq&&
      activity.indexOf(e)>activity.indexOf(receipt))
    if(start<0||record.seq>=Number(end.key.split(':').at(-1)))return
    const attempt=activity.slice(start+1,activity.indexOf(end))
    if(!attempt.some(e=>e.key?.startsWith('context:'))||
      attempt.some(e=>e.opening||e.taskId||e.key?.startsWith('plan-failed:')||e.role!=='coordinator'))return
    const resume=resumePlanning(receipt,board,id,record.answer)
    if(resume?.optionId)return {id:'opening:'+id,answer:record.answer,reopen:true,resume,
      command:'【继续拟卡 '+id+' v'+revision+' #'+end.key.split(':').at(-1)+'】\n按上次选择重新提交执行计划。'}
    return
  }
  if(!recovery||end.key!==recovery.end||revision!==recovery.revision||recovery.budgetBlocked||recovery.exhausted&&!recovery.recheck)return
  const {id,member,answer,question}=recovery
  if(question&&answer&&!board.tasks.some(t=>t.title===question&&t.status==='done'&&conversationView?.answers?.[t.id]?.answer===answer))return
  const action=recovery.recheck?'重验原规划成员已交修正，通过后继续拟卡':member?'让原规划成员继续修正':'沿用已交付的规划继续拟卡'
  return {id,answer:answer||action,member,...recovery.recheck?{recheck:true}:{},command:'【继续拟卡 '+id+' v'+revision+' #'+end.key.split(':').at(-1)+'】\n'+action+'。'}
}

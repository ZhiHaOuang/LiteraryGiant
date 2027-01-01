// Use one effort for the entire child turn. The tested scope is the first
// single proposal, not alternative selection, archive-only or long refinement.
export function usePlanningLow(task,source,setting){
  const plan=source.plan
  return setting==='low'&&task.preset==='lg-planning'&&task.option_count===1&&
    !source.archive_domain&&!plan?.previous&&!plan?.authorAnswer&&!plan?.contract?.selection&&
    (plan?.contract?.cards?.total??1)===1
}

// Both the model's tool list and the execution guard use this same scope.
export const storyReadLimit=4
export function memberCanLookup(task){
  return !!task.story_access&&['analysis','planning'].includes(task.role)&&
    !task.closed_check&&!task.outline_action&&!task.trial&&!task.evidenceDraft&&!task.choiceDraft&&
    (task.story_reads?.length??0)<storyReadLimit
}

// Only the current, unquoted author instruction can opt in.
export function requestedProgress(instruction=''){
  return instruction.split(/[，,。！；\n]/u).some(clause=>
    /(?:汇报|报告|同步|反馈)(?:工作|执行|任务)?进(?:度|展)/u.test(clause)&&
    !/(?:不|禁止|勿|别|无需|无须|取消|停止|省略|？|\?)/u.test(clause))
}

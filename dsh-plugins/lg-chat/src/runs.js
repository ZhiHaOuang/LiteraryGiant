// Presentation only: plan reports never replace the Teams execution record.
export function projectRuns(tasks, members, {running=false, pending=false, stale=false}={}) {
  const planState = status => status === 'running'
    ? stale ? ['unknown','待刷新'] : pending ? ['waiting','待回应'] : running ? ['running','运行中'] : ['paused','待继续']
    : ({pending:['queued','待开始'],completed:['done','已完成'],blocked:['waiting','待处理']}[status] ?? ['unknown','状态未知'])
  const memberState = status => stale && ['starting','running'].includes(status) ? ['unknown','待刷新']
    : ({starting:['queued','启动中'],running:['running','运行中'],completed:['done','已完成'],failed:['failed','失败'],cancelled:['cancelled','已取消'],interrupted:['interrupted','已中断']}[status] ?? ['unknown','状态未知'])
  return [
    ...members.map(task=>{const [status,label]=memberState(task.status);return {id:'member:'+task.id,source:'member',title:task.objective,note:task.error||task.summary||'',status,label}}),
    ...tasks.map(task=>{const [status,label]=planState(task.status);return {id:'plan:'+task.id,source:'plan',title:task.title,note:task.note||'',status,label}}),
  ]
}

import {pollOverview,requestTeams as query} from './api.js'
import React,{useEffect,useMemo,useState} from 'react'
import {Card} from './charts.jsx'
import styles from './team-panel.css'
import {TeamUsage} from './team-usage.jsx'
import {AgentSparkline,Companions} from './team-roster.jsx'
import {dateKeys,localDay} from './global-data.js'
import {previewUsageDays} from './roster-data.js'
import {agentCatalog,monitorOf} from './team-data.js'
import {makePreviewRecords,withPreview} from './usage-preview.js'
import coordinatorAvatar from './assets/display/coordinator-avatar.png'
import analysisAvatar from './assets/display/analysis-avatar.png'
import planningAvatar from './assets/display/planning-avatar.png'
import writingAvatar from './assets/display/writing-avatar.png'
const avatars={coordinator:coordinatorAvatar,analysis:analysisAvatar,planning:planningAvatar,writing:writingAvatar}
const names={coordinator:'主 Agent',analysis:'分析',planning:'规划',writing:'创作'}
const statuses={starting:'准备中',running:'执行中',completed:'候选已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断'}
function Result({task}){
 const [value,setValue]=useState(null),[error,setError]=useState('')
 return <details className="lgt-task" onToggle={async e=>{if(e.currentTarget.open&&!value)try{setValue(await query({action:'task',id:task.id}));setError('')}catch(e){setError(e.message)}}}>
  <summary><span>{task.owner?.startsWith('experiment-')?'隔离实验 · ':''}{names[task.role]} · {task.objective.length>80?task.objective.slice(0,80)+'…':task.objective}</span><small>{statuses[task.status]??task.status}</small></summary>
  {error&&<p role="alert">{error}</p>}
  {value&&<div><details><summary>完整任务目标</summary><p>{task.objective}</p></details><p>{value.artifact?.summary??value.error??'等待成员提交。'}</p>
   {value.metrics&&<p><strong>程序实测 {value.metrics.han} 汉字</strong>{value.metrics.min_han!==undefined?` · 要求 ${value.metrics.min_han}—${value.metrics.max_han}`:''}</p>}
   {value.source&&<details><summary>作者要求与来源版本{value.source_current?'':' · 当前无法核对'}</summary><p>{value.source.brief}</p><ul>{value.source.chapters.map(ch=><li key={ch.document_id}>第 {ch.number} 章 · {ch.title} · 版本 {ch.version_id}</li>)}</ul></details>}
   {value.artifact?.text&&<pre className="lgt-prose">{value.artifact.text}</pre>}
   {value.artifact&&<details><summary>完整结构化候选</summary><pre>{JSON.stringify(value.artifact,null,2)}</pre></details>}
   <small>任务 {value.id} · 来源 {value.source_id} · 候选，不代表正式采纳</small>
  </div>}
 </details>
}
function useTeamOverview(filter,period,refresh){
 const [bucketCount,setBucketCount]=useState(24),[result,setResult]=useState(null)
 useEffect(()=>{
  const controller=new AbortController()
  const input={action:'overview',period,buckets:Math.max(2,bucketCount),...filter&&filter!=='unbound'&&{path:filter}}
  const poll=pollOverview(()=>query(input,controller.signal),
   data=>setResult({filter,period,data,error:''}),
   e=>setResult(last=>({filter,period,data:last?.filter===filter&&last?.period===period?last.data:null,error:e.message})))
  void poll.refresh()
  return()=>{poll.dispose();controller.abort()}
 },[period,bucketCount,filter,refresh])
 const current=result?.filter===filter?result:null,ready=current?.period===period
 return {data:current?.data,error:ready&&current?.error,ready,onCapacity:setBucketCount}
}

export function BookAgentStatistics({path,t}){
 const [period,setPeriod]=useState('7d')
 const {data,error,ready,onCapacity}=useTeamOverview(path,period)
 const controls=<span className="lgd-book-agent-period">{data&&!ready&&<small role="status">{t('loading')}</small>}
  <span className="lgd-segment" role="group" aria-label={t('agentPeriod')}>
  {[['7d','period7Days'],['30d','period30Days'],['all','periodAll']].map(([id,label])=>
   <button type="button" key={id} aria-pressed={period===id} onClick={()=>setPeriod(id)}>{t(label)}</button>)}
  </span></span>
 return <Card icon="gauge" title={t('agentStatistics')} className="lgt-monitor lgd-book-agents" meta={controls}>
  <style>{styles}</style>
  {data?<>{error&&<small role="status">{t('agentStale')}</small>}<TeamUsage monitor={monitorOf(data)} onCapacity={onCapacity} book/></>
   :<p role="status" className="lgd-muted">{t(ready?'agentUnavailable':'loading')}</p>}
 </Card>
}

export function TeamPanels({range,filter,refresh,period='7d'}){
 const [preview,setPreview]=useState(true)
 const {data,error,ready,onCapacity}=useTeamOverview(filter,period,refresh)
 const records=useMemo(()=>makePreviewRecords(Date.now()),[])
 const monitor=useMemo(()=>{
  const real=monitorOf(data)
  return filter==='unbound'?real:withPreview(real,records)
 },[data,filter,records])
 const empty=!ready?'正在读取文学协作…':error||'文学协作插件尚未启用。'
 const tasks=filter==='unbound'?[]:data?.tasks??[]
 const timeline=data?.monitoring?.timeline,agentRange=timeline?{from:localDay(new Date(timeline.from)),to:localDay(new Date(timeline.to-1))}:range
 const dayKeys=data?dateKeys(agentRange.from,agentRange.to):[]
 return <><style>{styles}</style><div className="lgt-panels">
  <Card className="lgt-roster" icon="agent" title="文学 Agent" meta={<span className="lgt-roster-meta"><button className="lgt-preview-toggle" aria-pressed={preview} onClick={()=>setPreview(!preview)} title="仅左侧小图使用示例数据，不计入真实统计">Preview</button><span>1 主 + 3 成员</span></span>}>
   {data&&error&&<p role="alert">更新失败，以下为上次结果：{error}</p>}
   {!data&&<p role="status">{empty}</p>}
   {data&&agentCatalog(data.catalog).map(role=><details className="lgt-role" key={role.id}>
    <summary><img src={avatars[role.id]} draggable={false} className={'lgt-avatar lgt-avatar-'+role.id} alt=""/><span><b>{role.name}</b><small>{role.output}</small></span><AgentSparkline days={preview?previewUsageDays(dayKeys,role.id):filter==='unbound'?{}:data.monitoring?.roles?.find(r=>r.role===role.id)?.days} dayKeys={dayKeys} name={role.name} preview={preview}/><span className="lgt-role-chevron">›</span></summary>
    <p>{role.description}</p>{role.prompt?<details><summary>职责 Prompt{role.version?' · v'+role.version:''}</summary><pre>{role.prompt}</pre></details>:<small>重启 App 后可读取主 Agent 的实际职责 Prompt。</small>}
    {role.method&&<details><summary>可选方法草稿 · 待你审查</summary><pre>{role.method}</pre></details>}
   </details>)}
   {data&&<Companions/>}
  </Card>
  <Card className="lgt-monitor" icon="gauge" title="文学 Agent 统计">
   {data&&error&&<p role="alert">用量更新失败，以下为上次结果。</p>}
   {!data?<p role="status">{empty}</p>:<TeamUsage monitor={monitor} unbound={filter==='unbound'} onCapacity={onCapacity}/>}
  </Card>
 </div>{tasks.length>0&&<details className="lgt-results"><summary>文学协作任务与候选 · {tasks.length}</summary>{tasks.slice().reverse().map(task=><Result key={task.id} task={task}/>)}</details>}</>
}

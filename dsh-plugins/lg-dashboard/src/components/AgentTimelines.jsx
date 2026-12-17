import React from 'react'
import {StackedBars} from './StackedBars'
import {agentLabels} from './agent-stacks.js'
import styles from './StackedBars.css'

// Summarizer is the sum of the four roles, not an additional Agent or request source.
export function AgentTimelines({timeline,onCapacity,unbound,mode='tokens',view='combined'}){
 if(unbound)return <p className="lgd-muted">No Agent usage in this workspace.</p>
 if(timeline?.version!==1)return <p role="status" className="lgd-muted">监控后端尚未返回时间统计，请保存编辑后完整退出并重启 App。</p>
 return <div className="lgt-timeline-shell"><div className="lgt-time-groups" aria-label="Agent usage groups" data-mode={mode} data-view={view}><style>{styles}</style>
  {view!=='members'&&<StackedBars mode={mode} timeline={timeline} onCapacity={onCapacity} showScale/>}
  {view!=='summary'&&<div className="lgt-member-timelines" role="group" aria-label="Agent usage by role">
   {Object.entries(agentLabels).map(([role,title],i)=><StackedBars key={role} mode={mode} groupRole={role} title={title} timeline={timeline}
    onCapacity={view==='members'&&i===0?onCapacity:undefined}/>)}
  </div>}
 </div></div>
}

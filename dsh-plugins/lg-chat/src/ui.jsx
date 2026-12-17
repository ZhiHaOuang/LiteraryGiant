import React from 'react'
import {Badge} from '@/components/ui/badge-clean'
import {Tooltip} from '@deepseek-ai/dsh-client-ui-primitives'
export const statusNames={planned:'待写',current:'当前',completed:'完成',needs_author:'待确认',starting:'启动中',running:'Running',queued:'Queued',undone:'Undone',waiting:'Waiting',missing:'缺材料',partial:'部分完成',done:'Done',failed:'Failed',paused:'Paused',cancelled:'Cancelled',interrupted:'Interrupted',unknown:'待刷新',idle:'待命',reported:'进展'}
export function StatusBadge({status,live=true}){return <Badge tone={status==='current'?'info':['running','done','completed'].includes(status)?'success':['waiting','needs_author','missing','partial'].includes(status)?'warning':status==='failed'?'danger':'neutral'} live={live&&status==='running'} dot={status==='waiting'}>{statusNames[status]??status}</Badge>}
export function IconButton({label,onClick,children,...props}){return <Tooltip label={label} portal><button type="button" className="lgc-icon" aria-label={label} onClick={onClick} {...props}>{children}</button></Tooltip>}

import React,{useMemo} from 'react'
import {Card,number} from './charts.jsx'
import {localDay} from './global-data.js'
import {bookDashboardUsage} from './context-data.js'
import {useContextRows,offlinePrices} from './use-context-rows.js'
import {formatCost} from '../../dsh-context/src/client/cost'
import {BookAgentStatistics} from './team-panel.jsx'
import {LastSevenDays} from './usage'

export function BookUsage({path,books,slotProps,t,children}){
  const {rows,ready,error}=useContextRows(slotProps)
  const stats=useMemo(()=>ready?bookDashboardUsage(rows,books,path,offlinePrices):null,[ready,rows,books,path])
  const usage=stats?.totals,status=error?t('bookUsageUnavailable'):!ready?t('loading'):undefined
  const display=(key,format=number)=>usage?.[key]==null?'—':format(usage[key])
  return <div className="lgd-book-analytics">
    <BookAgentStatistics key={path} path={path} t={t}/>
    <Card icon="gauge" title={t('bookTokenUsage')} meta={t('bookUsageScope')} className="lgd-book-usage">
      <dl>{[['tokens',display('tokens')],['usageInput',display('input')],['usageOutput',display('output')],
        ['usageRequests',display('requests')],['usageCache',display('cacheHit',n=>(n*100).toFixed(1)+'%')],
        ['usageCost',display('cost',n=>formatCost(n,'cny'))]].map(([key,value])=>
        <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}</dl>
      {(status||usage?.partial)&&<small role="status">{status??t('bookUsagePartial')}</small>}
    </Card>
    <LastSevenDays days={stats?.days??{}} currency="cny" today={localDay()} status={status} t={t}/>
    {children}
  </div>
}

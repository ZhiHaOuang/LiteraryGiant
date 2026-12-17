import {kpisOf,aggregateDays,skillLoadsOf,tallyStatsOf,usageTotalsOf} from '../../dsh-context/src/client/overview'
import {estimateSessionCost,mergeCostUsage,priceOf} from '../../dsh-context/src/client/cost'
import {dateKeys,groupRows} from './global-data.js'
import {recentSessions} from './roster-data.js'

export {fetchOverviewBatch,rowsOfSnapshot,sessionsSnapshotOf,workspacesSnapshotOf} from '../../dsh-context/src/client/overview'
export {openSessionVia} from '../../dsh-context/src/client/services'
export {estimateSessionCost} from '../../dsh-context/src/client/cost'

export function bookDashboardUsage(rows,books,path,prices) {
  const scoped=groupRows(rows,books).rowsByBook.get(path)??[]
  return {totals:bookConversationUsage(scoped,prices),days:aggregateDays(scoped,prices,'cny')}
}

// Per member, the lifetime timeline and the sum of its daily buckets describe the same requests.
export function bookConversationUsage(rows,prices) {
  let tokens=0,requests=0,measured=false,counted=false,partial=false
  const costs=[]
  for(const row of rows) {
    const family=row.family?.length?row.family:[row.timeline]
    for(const [index,timeline] of family.entries()){
      const activity=row.familyActivity?.[index]??(family.length===1?row.activity:null)
      const days=Object.values(activity?.days??{})
      const dayTokens=days.reduce((sum,day)=>sum+day.tokens,0)
      const dayRequests=days.reduce((sum,day)=>sum+day.requests,0)
      const dailyCost=mergeCostUsage(...days.map(day=>day.cost))
      const dailyTotal=usageTotalsOf(dailyCost)?.total
      const lifetimeTotal=usageTotalsOf(timeline?.cost)?.total
      const cost=lifetimeTotal!=null&&lifetimeTotal>(dailyTotal??-1)?timeline.cost:dailyCost
      const itemized=Math.max(dailyTotal??0,lifetimeTotal??0)
      const recorded=Math.max(dayTokens,itemized)
      const hasUsage=cost!=null||dayTokens>0
      if(cost)costs.push(cost)
      tokens+=recorded
      requests+=dayRequests
      counted||=activity!=null
      measured||=hasUsage
      partial||=!activity||itemized<recorded||(dayRequests>0&&!hasUsage)
    }
  }
  const usage=mergeCostUsage(...costs),detail=usageTotalsOf(usage)
  const empty=rows.length===0||(counted&&requests===0&&tokens===0&&!partial)
  const complete=detail!==null&&detail.total===tokens
  const priced=complete&&Object.entries(usage).every(([provider,models])=>Object.keys(models).every(model=>priceOf(prices,provider,model)!==null))
  const input=complete?detail.input+detail.cacheRead+detail.cacheWrite:empty?0:null
  return {tokens:measured||empty?tokens:null,requests:counted||empty?requests:null,input,
    output:complete?detail.output:empty?0:null,cacheHit:input>0?detail.cacheRead/input:null,
    cost:priced?estimateSessionCost(usage,prices,'cny'):empty?0:null,partial}
}

// Keep Context's aggregation semantics here; cards consume the computed values.
export function deriveUsage(rows, rowsByBook, range, prices, filter) {
  const keys=dateKeys(range.from,range.to)
  const valid=keys.length>0&&keys.at(-1)===range.to
  const scope={start:+new Date(range.from+'T00:00:00'),end:+new Date(range.to+'T23:59:59.999')}
  const scoped=filter===null?rows:rowsByBook.get(filter)??[]
  const kpisByBook=new Map([...rowsByBook].map(([path,members])=>[path,valid?kpisOf(members,prices,'cny',scope):null]))
  const stats=!valid?null:filter===null?kpisOf(rows,prices,'cny',scope):kpisByBook.get(filter)??kpisOf([],prices,'cny',scope)
  const agents=valid?scoped.map(row=>{
    const days=aggregateDays([row],prices,'cny')
    const n=keys.reduce((sum,key)=>sum+(days[key]?.requests??0),0)
    return {row,n,kpi:kpisOf([row],prices,'cny',scope)}
  }).filter(agent=>agent.n>0).sort((a,b)=>b.n-a.n):[]
  return {
    scoped,kpisByBook,stats,agents,dayKeys:valid?keys:[],tasks:recentSessions(scoped,scope),
    // Fixed-seven-day and Activity cards deliberately use all dates and books.
    days:aggregateDays(rows,prices,'cny'),
    skills:valid?skillLoadsOf(scoped,{scope,day:null}):[],
    tools:valid?tallyStatsOf(scoped,{scope,day:null,field:'tools'}):[],
  }
}

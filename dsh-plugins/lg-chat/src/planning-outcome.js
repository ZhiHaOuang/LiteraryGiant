import {reviewResults} from './evidence-review.js'
import {newPlanningChoices} from './planning-request.js'

// A public model summary remains attributed to its author. Correct only
// explicit claims of missing prose that contradict this turn's frozen inputs.
export function coverageCorrection(summary,prepared){
  if(!prepared?.recent?.length)return
  const list=String.raw`(\d{1,6}(?:\s*章?\s*[/、，,]\s*第?\s*\d{1,6})*)`
  const claims=[...summary.matchAll(new RegExp('(?:第|稿)?'+list+'\\s*章?\\s*(?:缺失|缺正文|无正文|未提供正文)','gu')),
    ...summary.matchAll(new RegExp('(?:缺失|缺少|缺)\\s*第?\\s*'+list+'\\s*章','gu'))]
  const found=claims.some(m=>m[1].match(/\d+/g).some(n=>prepared.recent.includes(Number(n))))
  const span=String.raw`第?\s*(\d{1,6})\s*章?\s*[-—–至到~～]\s*第?\s*(\d{1,6})\s*章`
  const ranges=[...summary.matchAll(new RegExp(span+'\\s*(?:全部|均|皆|都)?(?:缺失|缺正文|无正文|未提供正文)','gu')),
    ...summary.matchAll(new RegExp('(?:缺失|缺少|缺)\\s*'+span,'gu'))]
  if(!found&&!ranges.some(m=>prepared.recent.some(n=>n>=Number(m[1])&&n<=Number(m[2]))))return
  return '资料校正 · 已读取第 '+prepared.recent.join('、')+' 章正文。'+(prepared.missing.length?'缺第 '+prepared.missing.join('、')+' 章。':'当前范围未标记缺章。')
}

export function recordPreparation(store,id,messageId,p){
  const {coverage:c,priorPlan}=p
  // The source index also lists an out-of-book boundary as unavailable.
  // That sentinel is not an empty manuscript slot.
  const missing=p.missing.filter(n=>n<p.after||n===p.after&&!p.outOfRange)
  const anchor=p.outOfRange?'超出作品':missing.includes(p.after)?'缺正文':
    p.omitted.includes(p.after)?'本轮未读':'未取得正文'
  const summary=[p.anchorAvailable?'从第 '+p.after+' 章续接':'第 '+p.after+' 章'+anchor,
    p.latest?'最近有效第 '+p.latest+' 章':'未取得近期正文'].join(' · ')
  const detail=[
    p.recent.length?'本次读取第 '+p.recent.join('、')+' 章':'未读取正文',
    missing.length?'缺第 '+missing.join('、')+' 章':'',
    p.omitted.length?'篇幅超出本次预算，未读第 '+p.omitted.join('、')+' 章':'',
    p.charactersToCheck?.length?'出场需核对 · '+p.charactersToCheck.join('、'):'',
    ...p.manuscriptOnly?['仅取正文，本轮未查人物、线索与分章提案。']:[
      c.stateThrough?'人物状态资料只到第 '+c.stateThrough+' 章':'暂无有效人物状态资料',
      c.threadThrough?'线索记录截至第 '+c.threadThrough+' 章，选取 '+c.threads+' / '+c.availableThreads+' 条':'暂无有效的未决线索记录',
      c.threadThrough?'其中标注的伏笔共 '+(c.openClues??0)+' 条未结、'+(c.possibleClues??0)+' 条待核实':'',
      priorPlan?'已有第 '+priorPlan.from+'–'+priorPlan.to+' 章规划提案，未采纳':'未找到对应的分章提案'
    ]
  ].filter(Boolean).join('\n')
  store.record(id,{key:'context:'+messageId,at:new Date().toISOString(),role:'coordinator',source:'context',
    position:{after:p.after,latest:p.latest,anchorAvailable:p.anchorAvailable},
    status:p.anchorAvailable?'reported':'missing',summary,detail})
}

// A step advance is a scheduling receipt. The visible result depends on the
// returned candidates, source evidence and actual board changes for this turn.
export function archiveLabel({domain,cited,hit}){
  const scope={people:'人物',world:'环境',plot:'情节',all:''}[domain]??''
  return ['已审'+scope+'档案',cited?'分析引用 '+cited+' 项':'',hit?'规划检索命中':'',
    !cited&&!hit?'未取得匹配事项':'','未核正文'].filter(Boolean).join(' · ')
}

export function assessPlanning(work,steps,before,after){
  const contract=work?.contract
  if(!contract)return {steps}
  const metrics=work.candidate?.metrics
  const prepared=work.planning?.prepared
  const missing=metrics?.missing??(prepared&&!prepared.anchorAvailable?prepared.after:null)
  const expected=contract.optionCount,received=metrics?.received??0
  const archive=metrics?.archive
  const checks=archive?0:contract.checks.length,checked=metrics?.checked??0
  const evidence=reviewResults(work)
  const supported=evidence?.filter(c=>c.verdict==='supported').length
  const insufficient=archive?!archive.cited&&!archive.hit:checked<checks||supported!==undefined&&supported<checks
  const optionsShort=received<expected||expected>1&&!metrics?.tradeoffs
  const pending=after?newPlanningChoices(before,after).length+after.beats.filter(b=>b.goalProposal&&
    !before.beats.some(old=>old.id===b.id&&old.goalProposal?.text===b.goalProposal.text)).length:0
  const cards=after?.beats.flatMap(b=>b.chapters).filter(c=>c.note&&
    !before.beats.some(b=>b.chapters.some(old=>old.number===c.number&&old.note===c.note&&old.title===c.title)))??[]
  const comparison=work.pending?.comparison
  const target=contract.cards
  const matched=target?.from?cards.filter(c=>c.number>=target.from&&c.number<=target.to).length:cards.length
  const kinds=contract.deliverables.map(d=>d.kind)
  const dependentOnChoice=kinds.includes('choice')&&(!work.authorAnswer||pending)
  const drafting=work.staged&&!after&&target?.total>work.staged.rows.length
  const projected=steps.map((step,i)=>{
    if(step.status==='waiting'&&!pending)return {...step,status:'running'}
    if(step.status!=='done')return step
    let status='done'
    switch(kinds[i]){
      case 'evidence':
        if(archive)status=insufficient?'partial':'done'
        else if(missing||!work.candidate?.source?.chapters?.length)status='missing'
        else if(!checks||insufficient)status='partial'
        break
      case 'options':
        if(optionsShort)status='partial'
        break
      case 'choice':
        if(dependentOnChoice)status=after&&!pending?'partial':'waiting'
        break
      case 'cards':
        if(!cards.length||target&&matched<target.total||comparison?.findings.length)status='partial'
        else if(pending&&!kinds.includes('choice'))status='waiting'
        else if(missing||optionsShort||insufficient||dependentOnChoice)status='partial'
        break
      default:
        if(kinds[i]==='outline'&&drafting&&!work.outline||!received||optionsShort&&!kinds.includes('options'))status='partial'
    }
    return {...step,status}
  })
  const partial=optionsShort||insufficient||projected.some(s=>s.status==='partial')
  const status=pending?'waiting':missing||projected.some(s=>s.status==='missing')?'missing':partial?'partial':'done'
  const outcome={expected,received,...archive&&{archive},...comparison?{comparison}:{},missing,checks,checked,...evidence?{evidence,supported}:{},pending,changedCards:cards.length,
    ...work.staged&&!after?{drafted:work.staged.rows.length}:{},
    ...work.batchMode&&work.candidate?.task_id?{planningTaskId:work.candidate.task_id}:{},
    kinds,cardStatus:projected.at(-1)?.status??null,matchedCards:matched,expectedCards:target?.total??null,
    status:after?status:'running',hasResult:!!metrics,tradeoffs:metrics?.tradeoffs??null}
  return {steps:projected,outcome}
}

export function outcomeLines(outcome){
  if(!outcome)return []
  const {missing,expected,received,checked,checks,pending,hasResult,tradeoffs,changedCards,status}=outcome
  return [
    outcome.archive?archiveLabel(outcome.archive):'',
    missing?'缺材料 · 第 '+missing+' 章未取得正文':'',
    hasResult&&received<expected?'部分完成 · 收到 '+received+' / '+expected+' 个独立候选':'',
    hasResult&&expected>1&&tradeoffs===false?'部分完成 · 方案取舍未列全':'',
    hasResult&&checks?'引文定位 '+checked+' / '+checks+' 项'+(outcome.evidence?' · Main 判为充分 '+outcome.supported+' / '+checks+' 项':''):'',
    !changedCards&&pending?'待选定方向后再写章卡':outcome.expectedCards&&outcome.matchedCards<outcome.expectedCards?'部分完成 · 目标章卡 '+outcome.matchedCards+' / '+outcome.expectedCards:
      changedCards&&outcome.cardStatus==='partial'?changedCards+' 张章卡已暂存为草案，尚待核实或选择':'',
    outcome.comparison?.findings.length?'原方案对照 · '+outcome.comparison.findings.length+' 项待核对，暂未确认变更':'',
    status!=='running'&&!changedCards&&!pending?'本轮未交付新章卡':'',
    pending?'Waiting · '+pending+' 项待作者决定':''
  ].filter(Boolean)
}

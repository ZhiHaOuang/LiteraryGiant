import {domainFor,isNarrative} from './narrative-items.js'
import React from 'react'
import {beliefHeading,BeliefStatement,ReviewDisclosure,ReviewLocations,TrackDetail} from './registration-value.jsx'
import {baseRegistration} from './registration.js'
import {bookPassageRows,groupPassageRows} from './passage-view.js'
import {useInventory} from './use-inventory.js'

const roles={actor:['参与人','Participant'],reference:['关联记录','Reference'],location:['地点','Location'],scope:['适用对象','Scope']}

function position(p,compact){
  const {chapter,scene,sceneParagraph,paragraph}=p??{}
  if((scene===undefined)!==(sceneParagraph===undefined))return
  if(![chapter,...(scene===undefined?[paragraph]:[scene,sceneParagraph])].every(n=>Number.isSafeInteger(n)&&n>0))return
  if(compact)return 'Ch. '+chapter+' · '+(scene?'Scene '+scene+' · ':'')+'Para. '+(sceneParagraph??paragraph)
  return '第 '+chapter+' 章'+(scene?'第 '+scene+' 场':'')+'第 '+(sceneParagraph??paragraph)+' 段'
}

function ChangedSources({target,compact}){
  const {knowledge,skill,reviewLocations}=target.sourceReview??{}
  const notes=[]
  if(knowledge)notes.push(compact?knowledge+' '+(knowledge===1?'belief':'beliefs')+' excluded':knowledge+' 项认知暂不对照')
  if(skill)notes.push(compact?skill+' '+(skill===1?'skill':'skills')+' checked by field':skill+' 项能力只对照有效字段')
  if(!notes.length)return null
  return <div>
    <small>{target.title} · {compact?'Source review · ':'来源待复核 · '}{notes.join(' · ')}</small>
    <ReviewLocations compact={compact} points={reviewLocations}/>
  </div>
}

function LaterCitations({target,compact}){
  const {end,knowledge,skill}=target.laterCitations??{}
  const stop=position(end,compact)
  if(!stop)return null
  return [[knowledge,'认知','belief'],[skill,'能力','skill']].map(([group,kind,term])=>{
    const {count,both,first}=group??{}
    const start=position(first,compact)
    if(!start||!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(both)||both<0||both>count)return null
    const overlap=!both?'':compact?
      ` ${both} also ${both===1?'cites':'cite'} that paragraph or earlier text.`:
      (both===count?'另有较早的依据。':`其中 ${both} 项也有较早的依据。`)
    const summary=compact?
      `${count} current ${term}${count===1?'':'s'} cite${count===1?'s':''} text after ${stop}. First later source at ${start}.`:
      `当前有 ${count} 项${kind}引用了${stop}之后的原文。后续引文始于${start}。`
    return <div key={kind}><small>{target.title} · {summary}{overlap}</small></div>
  })
}

const skillLabels=Object.fromEntries(baseRegistration.categories.find(c=>c.id==='ability').fields
  .find(f=>f.id==='skill').shape.members.map(m=>[m.id,m.label]))

function Passage({item,target,path,compact}){
  const {id,section,revision,module}=item
  const {value,error}=useInventory('passageRecords',path,{id,section,revision,...domainFor(section,module)&&{module},person:target.id,edition:target.passage.edition})
  if(!value&&!error)return <small role="status">{compact?'Checking…':'正在核对…'}</small>
  if(error||!Array.isArray(value?.beliefs)||!Array.isArray(value.skills)||position(value.end,compact)!==position(target.laterCitations.end,compact))
    return <small role="alert">{compact?'Refresh to check again.':'资料有变化，请刷新后核对。'}</small>
  if(!value.beliefs.length&&!value.skills.length)return <small>{compact?'No earlier sources to show.':'暂无能在此处列出的资料。'}</small>
  return <PassageRows value={value} compact={compact}/>
}

export function PassageRows({value,compact,heading,at}){
  const locations=points=>{
    const label=points.map(p=>position(p,compact)).join(' / ')
    return label===at?'':label
  }
  const names=[...new Set(value.beliefs.filter(x=>x.targetAmbiguous).map(x=>x.target))]
  return <div className="lg-passage-records">
    <small>{heading?<strong>{heading}</strong>:compact?'By text position · active items and their earlier versions':'按原文位置 · 仅看在档事项及其旧版'}
      {names.length>0&&(compact?' · Check names · ':' · 同名待辨 · ')+names.join('、')}</small>
    {value.beliefs.map((b,i)=><div key={i}>
      <div><strong>{beliefHeading(b)}</strong>
        <small>{[b.method==='未知'?'来源未知':b.method,locations(b.sourcePositions)].filter(Boolean).join(' · ')}</small>
      </div>
      <BeliefStatement value={b}/>
    </div>)}
    {value.skills.map((skill,i)=>{
      const nameAt=locations(skill.sourcePositions)
      const shared=skill.fields.every(f=>locations(f.sourcePositions)===nameAt)
      return <div key={skill.name+i}>
        <div><strong>{skill.name}</strong>{nameAt&&<small>{at&&'Name source · '}{nameAt}</small>}</div>
        {!skill.fields.length&&<small>{compact?'Only the skill name is supported here.':'此处仅能核对能力名称。'}</small>}
        {skill.fields.map(({member,value,sourcePositions},j)=><div key={j}>
          <span>{skillLabels[member]} · {Array.isArray(value)?value.join('、'):value}</span>
          {!shared&&locations(sourcePositions)&&<small>{locations(sourcePositions)}</small>}
        </div>)}
      </div>
    })}
  </div>
}

function ExtractedPassageRows({path,item,chapters,compact,focus}){
  // Matching coordinates can belong to a later, multi-source claim.
  // Never imply that a paragraph by itself establishes the claim.
  const missing=focus?.shared?<small role="status">Same paragraph, but no independently supported item to compare at this point.</small>:null
  const {id,revision}=item
  const participants=['event','scene'].includes(item.type)
  const byParagraph=compact&&(participants||focus?.shared||focus?.chapter)
  const scope=byParagraph&&!participants?{scope:'holder'}:{}
  const {value,error}=useInventory(byParagraph?'extractionComparisons':'extractionPassages',path,{id,revision,...scope})
  if(!error&&!value)return compact?null:<small role="status">正在核对同段登记…</small>
  const retry=<small role="alert">{compact?'Refresh the record to check sources again.':'请刷新后再核对同段登记。'}</small>
  if(error)return retry
  if(byParagraph){
    const rows=bookPassageRows(item,chapters,value)
    if(!rows||rows.some(r=>!position(r.position,true)))return retry
    if(!rows.length)return missing
    const {selected,other}=groupPassageRows(rows,focus?.chapter)
    const render=({position:p,actors},i)=>{
      const at=position(p,true)
      return actors.map(group=><PassageRows key={i+'-'+group.slot} value={group} compact
        at={at} heading={at+' · '+group.title}/>)
    }
    return <ReviewDisclosure label={'Compare character sources · '+rows.length+' / '+value.paragraphs+' paragraphs'}>
      <small>Active Main items and earlier versions at each paragraph. Check each claim separately.</small>
      {selected.length?selected.map(render):missing??<small>No comparisons for the selected chapter.</small>}
      {other.length>0&&<ReviewDisclosure key={focus.chapter} label={'Other chapters · '+other.length+(other.length===1?' paragraph':' paragraphs')}>
        {other.map(render)}
      </ReviewDisclosure>}
    </ReviewDisclosure>
  }
  const end=position(value?.end,compact)
  if(!end||!Array.isArray(value.groups)||!chapters.includes(value.end.chapter)||
     value.shared?.some(p=>!chapters.includes(p.chapter))||!compact&&value.groups.length>1)return retry
  // Inside a character dossier, use the person already selected. The
  // current title of the linked entity can belong to a later chapter.
  if(!compact)return value.groups.length?<PassageRows value={value.groups[0]} compact={false}
    heading={'同段登记 · 截至'+end+' · 仅供对照，可能涉及其他事项'}/>:<small>未找到此处可核对的在档事项。</small>
  if(!value.groups.length)return null
  return <ReviewDisclosure label={'Compare character sources · Through '+end}>
    {value.shared?.length>0&&<small>Shared paragraphs · {value.shared.length} / {value.paragraphs} · {value.shared.map(p=>position(p,true)).join(' / ')}</small>}
    <small>Check each claim separately. Active Main items and earlier versions only.</small>
    {value.groups.map((group,i)=><PassageRows key={i} value={group} compact heading={group.title}/>)}
  </ReviewDisclosure>
}

export function ExtractedPassages({item,path,chapters,compact=true,focus}){
  return path&&item.canComparePassages?<ExtractedPassageRows item={item} path={path} chapters={chapters} compact={compact} focus={focus}/>:null
}

function ThroughLink({target,item,compact,path}){
  const stop=position(target.laterCitations?.end,compact)
  if(!target.passage?.edition||!stop)return null
  const {ability,state}=target.passage
  const kind=ability&&state?['认知及能力','Records']:ability?['能力','Skills']:['认知','Beliefs']
  return <ReviewDisclosure label={target.title+' · '+(compact?kind[1]+' through '+stop:'截至'+stop+'的'+kind[0]+'依据')}>
    <Passage {...{item,target,compact,path}}/>
  </ReviewDisclosure>
}

function Matches({item,path,compact,onCompare}){
  const {id,section,revision,module}=item
  const {value,error}=useInventory('references',path,{id,section,revision,...domainFor(section,module)&&{module}})
  if(!error&&!value)return <small role="status">{compact?'Checking…':'正在核对…'}</small>
  if(error||!Array.isArray(value.items)||!value.items.every(t=>t&&Object.hasOwn(roles,t.via)&&
    ['people','plot','world'].includes(t.section)&&typeof t.title==='string'&&typeof t.id==='string'&&t.id))
    return <small role="alert">{compact?'Could not compare records. Refresh to retry.':'暂时无法核对，请刷新后重试。'}</small>
  if(!value.items.length)return <small role="status">{compact?'No additional matches.':'没有可对照的其他当前档案。'}</small>
  return <>
    <small>{compact?'Extraction only · links not reviewed':'仅供对照，提取到的关联尚未独立审查。'}</small>
    {value.items.map(t=>t.section==='people'&&t.sourceReview&&<ChangedSources key={t.id} target={t} compact={compact}/>)}
    {value.items.map(t=>t.section==='people'&&t.laterCitations&&<LaterCitations key={t.id} target={t} compact={compact}/>)}
    {value.items.map(t=>t.section==='people'&&t.passage&&<ThroughLink key={t.passage.edition}
      item={item} target={t} path={path} compact={compact}/>)}
    <div className={compact?'lg-summary-references':'lgd-record-values'}>
      {value.items.map(t=><button key={t.id} className={compact?undefined:'lgd-data-link'} type="button"
        onClick={()=>onCompare(t,item.title)}>{roles[t.via][compact?1:0]} · {t.title}</button>)}
    </div>
  </>
}

// Emphasize just the differing span, keeping the sentence on either side
// readable. Never split a combining character or emoji in a quote.
function changedSpan(before,after){
  const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'})
  const [a,b]=[before,after].map(text=>Array.from(segmenter.segment(text),part=>part.segment))
  let first=0,end=0
  const count=Math.min(a.length,b.length)
  while(first<count&&a[first]===b[first])first++
  while(first+end<count&&a[a.length-1-end]===b[b.length-1-end])end++
  return [a,b].map(text=>[text.slice(0,first).join(''),text.slice(first,text.length-end).join(''),text.slice(text.length-end).join('')])
}

function RevisionComparison({item,path,compact}){
  const {id,section,revision,module}=item
  const {value,error}=useInventory('summaryChange',path,{id,section,revision,...domainFor(section,module)&&{module}})
  if(!value&&!error)return <small role="status">{compact?'Comparing…':'正在对照…'}</small>
  if(value?.revision===revision&&value.previousUnavailable)
    return <small role="status">{compact?'Previous sources changed. Comparison unavailable.':'上一版原引已失效，暂不展示旧内容。'}</small>
  const {previous,current,evidence,links}=value??{}
  const tally=d=>d&&[d.added,d.removed,d.kept].every(n=>Number.isSafeInteger(n)&&n>=0)
  if(error||value?.revision!==revision||current?.text!==(item.text??item.value)||
    ![previous,current].every(row=>typeof row?.text==='string'&&row.text.length&&
      Array.isArray(row.sourcePositions)&&row.sourcePositions.length&&row.sourcePositions.every(p=>position(p,compact))&&
      (!row.sourceVoice||typeof row.sourceVoice==='string')&&(!row.plotCheck||typeof row.plotCheck.stage==='string'&&typeof row.plotCheck.focus==='string'))||
    !tally(evidence)||!tally(links))
    return <small role="alert">{compact?'Refresh to compare this version.':'档案或依据有变化，请刷新后核对。'}</small>
  const sourcesChanged=evidence.added+evidence.removed>0
  const same=previous.text===current.text
  const rows=same?null:changedSpan(previous.text,current.text)
  const label=(d,name)=>name+(compact?' · '+d.kept+' kept':' · 沿用 '+d.kept)+
    (d.added?' · +'+d.added:'')+(d.removed?' · −'+d.removed:'')
  return <div className="lg-summary-change">
    {same&&<small>{compact?'Summary text unchanged':'摘要文字未变'}</small>}
    {[previous,current].map((row,i)=>{
      const [start,span,tail]=rows?.[i]??[]
      const stage=row.plotCheck
      return <blockquote key={i}>
        <cite>{(compact?['Previous','Current']:['上一版','当前版'])[i]} · v{revision-1+i}
          {row.sourceVoice&&' · '+row.sourceVoice}{stage&&' · '+stage.stage+' · '+stage.focus}
          {row.basis==='inference'&&(compact?' · Inference':' · 推断')}</cite>
        <TrackDetail module={module} fact={row.fact}/>
        {row.fact?.holders&&<div>{[row.fact.action,row.fact.qualification,row.fact.holders.join('、')].filter(Boolean).join(' · ')}</div>}
        {!same&&<div>{start}{span&&(i?<ins>{span}</ins>:<del>{span}</del>)}{tail}</div>}
        {sourcesChanged&&<small>{row.sourcePositions.map(p=>position(p,compact)).join(' / ')}</small>}
      </blockquote>
    })}
    <small>{label(evidence,compact?'Citations':'引文')}{!!(links.added||links.removed)&&' · '+label(links,compact?'Links':'关联')}</small>
  </div>
}

// No request while the disclosure is closed. Explicit Main links stay separate.
export function SummaryReferences({item,path,compact=false,onCompare}){
  if(!path||!onCompare||!isNarrative(item.section,item.module)||!['plot','world'].includes(item.section)||
    item.freshness!=='current'||!Number.isSafeInteger(item.revision))return null
  return <React.Fragment key={JSON.stringify([path,item.id,item.module,item.revision])}>
    {item.revision>1&&<div className="lg-main-quotes">
      <ReviewDisclosure label={(compact?'Compare versions':'对照上一版')+' · v'+(item.revision-1)+' → v'+item.revision}>
        <RevisionComparison item={item} path={path} compact={compact}/>
      </ReviewDisclosure>
    </div>}
    <div className="lg-summary-links">
      <ReviewDisclosure label={compact?'Compare records':'查提取线索'}>
        <Matches item={item} path={path} compact={compact} onCompare={onCompare}/>
      </ReviewDisclosure>
    </div>
  </React.Fragment>
}

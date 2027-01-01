import React from 'react'
import {trackFor} from './narrative-items.js'
import {useInventory} from './use-inventory.js'
import {beliefTopic,beliefTopicIssue} from './registration.js'
import {citationRole,summaryCitations} from './record-examples.js'

export function RegistrationField({label,name=label,children}){
  return <div role="group" aria-label={name}><dt>{label}</dt><dd>{children}</dd></div>
}

export function TrackDetail({module,fact,condensed=false}){
  const track=trackFor(module)
  if(!track||!fact?.stage)return null
  const signature={origin:'起点引文署名',finding:'判断引文署名'}[fact.signatureAt]??'引文署名'
  const {timing}=fact
  const details=<>
    {timing&&<div><small>所述 · {timing.subject}</small></div>}
    <div><small>{track.first} · {fact.start}</small></div>
    {fact.result&&<div><small>{track.last} · {fact.result}</small></div>}
  </>
  return <div className="lg-narrative-finding">
    <div><small><b>{fact.stage}</b>{fact.scope&&<> · {fact.scope}</>} · {fact.voice}{fact.by&&<> · {signature} {fact.by}</>}</small></div>
    {timing&&<div className="lg-report-time">
      <small>事发 · {timing.event}</small>
      <small>{fact.by}得知 · {timing.learned}</small>
      <small>发言场景 · {timing.spoken}</small>
    </div>}
    {condensed?<details className="lgd-dossier-passage">
      <summary>核对{track.first}{fact.result?'与'+track.last:''}</summary>
      {details}
    </details>:details}
  </div>
}

// A reviewed summary can outlive the manuscript it described. Do not
// include obsolete prose in the panel's readable text until requested.
export function SummaryValue({module,text,freshness,revision,plotCheck,fact,compact=false}){
  if(freshness!=='stale')return <>
    <span>{text}</span>
    {freshness==='current'&&<TrackDetail module={module} fact={fact} condensed/>}
    {freshness==='current'&&plotCheck&&<div><small><b>{plotCheck.stage}</b> · {plotCheck.focus}
      {plotCheck.stage==='指令已下达'&&' · 执行未核实'}</small></div>}
    {freshness==='current'&&fact?.holders&&<div><small><b>{fact.action}主体</b> · {fact.holders.join('、')}
      {fact.qualification&&<> · 限定「{fact.qualification}」</>}{compact&&<> · {fact.voice}</>}</small></div>}
  </>
  return <ReviewDisclosure label={compact?'Previous summary'+(revision?' · v'+revision:''):'查看上次登记'}>
    <span>{text}</span>
  </ReviewDisclosure>
}

export function ReviewDisclosure({label='独审待核 · 查看已登记值',children}){
  const [open,setOpen]=React.useState(false)
  // Native toggle events can be coalesced. Release the old request on
  // close even if the next activation reopens this very same disclosure.
  return <details className="lgd-dossier-passage" onToggle={e=>{
    if(e.target===e.currentTarget)setOpen(e.currentTarget.open)
  }}>
    <summary onClick={e=>{if(e.currentTarget.parentElement.open)setOpen(false)}}>{label}</summary>
    {open&&children}
  </details>
}

// These positions help find obsolete evidence. They never certify the new text.
export function ReviewLocations({points,compact=false}){
  if(!points?.length)return null
  const where=p=>compact?'Ch. '+p.chapter+' · '+(p.scene?'Scene '+p.scene+' · ':'')+'Former para. '+(p.sceneParagraph??p.paragraph):
    '第 '+p.chapter+' 章'+(p.scene?' · 场景 '+p.scene:'')+' · 旧版第 '+(p.sceneParagraph??p.paragraph)+' 段'
  const note=p=>{
    if(p.matchingParagraph)return compact?
      'Same text at para. '+p.matchingParagraph+(p.scene?' in this scene':'')+'.':
      '新版'+(p.scene?'同一场景':'')+'第 '+p.matchingParagraph+' 段文字相同。'
    if(p.repeatedText)return compact?'Repeated paragraph. Check the location manually.':'存在相同段落，需人工确认位置。'
    if(p.sameText)return compact?'Same text here.':'新版同段文字相同。'
    return compact?'No exact paragraph match.':'新版未找到相同的完整段落。'
  }
  const group=points.length>1
  const count=compact?points.length+' prior passages':points.length+' 处'
  const label=(compact?'Source changed · ':'复核原引 · ')+(group?count:where(points[0]))
  return <ReviewDisclosure label={label}>
    {points.map((p,i)=><div key={i}>{group&&where(p)+' · '}
      {note(p)}
    </div>)}
    <small>{compact?'Chapter order is current. Verify context before citing.':'章和场景按当前顺序，请先核对上下文再引用。'}</small>
  </ReviewDisclosure>
}

// These are two readings of one proposition, not a superseded Main entry.
// Require the later location to match a visible source of the same version.
export function BeliefBasis({value,proof,withExcerpt=false}){
  const lead=!proof?.basisHistory&&proof?.basisLead
  const {inferred=lead?.earlier,reported}=proof?.basisHistory??lead??{}
  if(!reported||!Array.isArray(inferred)||!inferred.length||proof.reviewPending||
     value?.method!=='转述'||value.stance!=='相信'||!Array.isArray(proof.sourcePositions))return null
  const paragraph=p=>p.sceneParagraph??p.paragraph
  const same=p=>p&&p.chapter===reported.chapter&&p.scene===reported.scene
  if(!proof.sourcePositions.some(p=>same(p)&&paragraph(p)===paragraph(reported))||
     !inferred.every(p=>same(p)&&paragraph(p)<paragraph(reported)))return null
  const at=sourcePositions=>summaryCitations({freshness:'current',sourcePositions})
  const first=at(inferred),last=at([reported])
  if(first.length!==1||last.length!==1)return null
  if(lead)return <ReviewDisclosure label={'较早线索待核 · '+first[0]}>
    <small>人物可能在转述前就已持有这一判断。首次获知的时间和途径尚不确定。</small>
    {!withExcerpt&&<div>转述依据 · {last[0]}</div>}
  </ReviewDisclosure>
  return <ReviewDisclosure label="获知经过 · 推断 → 转述">
    <div>先有推断 · {first[0]}</div>
    {!withExcerpt&&<div>听到转述 · {last[0]}</div>}
  </ReviewDisclosure>
}

export function beliefHeading(value,target=value.target){
  const topic=beliefTopic(value)
  return topic.includes(value.target)?topic.replace(value.target,()=>target):target+' · '+topic
}

export function BeliefIndex({value}){
  if(!beliefTopicIssue(value))return null
  return <ReviewDisclosure label="登记题名">
    <div>{value.topic}</div>
    <small>题名只用于检索，不能反推相反情形。</small>
  </ReviewDisclosure>
}

function findingPositions(points,total){
  const lines=new Map()
  let listed=0
  for(const {chapter,paragraph,count} of points){
    if(!lines.has(chapter))lines.set(chapter,[])
    lines.get(chapter).push('第 '+paragraph+' 段'+(count>1?'（'+count+' 条）':''))
    listed+=count
  }
  const labels=[...lines].map(([chapter,ns])=>'第 '+chapter+' 章'+ns.join('、'))
  if(listed<total)labels.push('另有 '+(total-listed)+' 条未列出')
  return labels.join(' / ')
}

const chaptersAtCheck=(ns,total)=>'第 '+ns.join('、')+' 章'+(ns.length<total?'等':'')

// Revision of the individual judgment, never a claim about chapters checked.
export function BeliefEdition({revision,entry,proof}){
  const changed=entry.changedAtRevision
  if(!Number.isSafeInteger(revision)||revision<2||!Number.isSafeInteger(changed)||changed<1||changed>revision||
    proof?.freshness!=='current'||entry.suspended||proof.reviewPending)return null
  const label=changed<revision?'沿用 v'+changed:proof.previousBelief?'本版更新':'本版登记'
  return <small className="lg-belief-edition">{label}</small>
}

function ReviewedChange({path,options,item}){
  const {follow,status}=item
  const {value,error}=useInventory('reviewPassages',path,{...options,follow:follow.ref})
  if(!error&&!value)return <small role="status">正在核对变更…</small>
  const change=value?.change,statement=change?.statement
  if(error||change?.revision!==follow.revision||change.status!==status||!change.sources?.length||
    (status==='updated'?!statement?.conclusion:statement!==undefined))
    return <small role="status">变更依据已失效或无法核实，请刷新档案。</small>
  return <>
    {statement?<div><BeliefStatement value={statement}/>{' '}
      <small>{statement.method==='未知'?'获知方式未明':statement.method}</small></div>:
      <small>这一版撤下了旧判断，未据此认定相反结论。</small>}
    {statement&&<BeliefBasis value={statement} proof={{...change,sourcePositions:change.sources}} withExcerpt/>}
    {change.sources.map((p,i)=><div key={i}>
      <small>第 {p.chapter} 章{p.scene?' · 第 '+p.scene+' 场':''} · 第 {p.sceneParagraph??p.paragraph} 段</small>
      <div>「{p.quote}」</div>
    </div>)}
  </>
}

// Mount inside the disclosure. Closing it cancels any pending read and
// drops the historical text from both the DOM and the accessibility tree.
function ReviewPassages({record,points}){
  const {path,id,key,revision,atRevision}=record
  const positions=points.map(p=>[p.chapter,p.paragraph,p.count,p.methodDifferences??0])
  const options={id,key,revision,positions,...atRevision&&{atRevision}}
  const {value,error}=useInventory('reviewPassages',path,options)
  if(error)return <small role="status">未能核对。请重新打开或刷新档案。</small>
  if(!value)return <small role="status">正在核对已审档案…</small>
  if(!value.groups.length)return <small>没有可核实的同段登记。</small>
  const states=atRevision?{current:'核对结束时相同',updated:'同轮更新',retired:'同轮撤下'}:
    {current:'现值相同',updated:'后来更新',retired:'后来撤下'}
  return <>
    <small>仅列同轮同段的已审登记。段落相同，未必指同一件事。</small>
    {value.groups.map(g=>{
      const byQuote=new Map()
      for(const item of g.items){
        if(!byQuote.has(item.quote))byQuote.set(item.quote,[])
        byQuote.get(item.quote).push(item)
      }
      const scene=g.scene?'（场景 '+g.scene+' · 第 '+g.sceneParagraph+' 段）':''
      return <div key={g.chapter+'-'+g.paragraph}>
        {Array.from(byQuote,([quote,rows],i)=><blockquote key={i}>
          <ReviewDisclosure label={'第 '+g.chapter+' 章 · 第 '+g.paragraph+' 段'+scene+' · 已审 v'+g.revision+' · 原引'}>
            <div>「{quote}」</div>
          </ReviewDisclosure>
          {rows.map((item,j)=><div role="group" aria-label={item.topic} key={j}>
            <BeliefStatement value={item}/>{' '}
            <small>{item.method==='未知'?'获知方式未明':item.method} · {states[item.status]}</small>
            {item.sameQuoteMethod&&<div><small>同一原引 · 获知方式有分歧</small></div>}
            {item.follow&&<ReviewDisclosure key={item.follow.ref}
              label={(item.status==='retired'?'撤下依据':'更新依据')+' · v'+item.follow.revision}>
              <ReviewedChange path={path} options={options} item={item}/>
            </ReviewDisclosure>}
          </div>)}
        </blockquote>)}
      </div>
    })}
    {value.groups.length<points.length&&<small>其余位置没有可核实的同段登记。</small>}
  </>
}

// Review scope is session metadata. Keep it out of the approved statements.
export function BeliefCheck({name,check,record}){
  if(!check)return null
  const {through,matched,prior,checked,review,pending,missing,openNew,openPrior,contested}=check
  const unresolved=openNew+openPrior
  const different=check.findingPositions?.filter(p=>Number.isSafeInteger(p.methodDifferences)&&
    p.methodDifferences>0&&p.methodDifferences<=p.count).map(p=>({...p,count:p.methodDifferences}))??[]
  const methods=different.reduce((n,p)=>n+p.count,0)
  const status=unresolved?unresolved+' 条待核':review||pending?(review+pending)+' 章待核':missing+' 章缺正文'
  const {atRevision}=check
  const heading=atRevision?'历史核对 · '+name+' · v'+atRevision+' · 当时 '+status:
    '上次核对 · '+name+' · '+(check.interrupted?'已中断 · ':'')+status
  return <ReviewDisclosure label={heading}>
    {atRevision&&<small>以下为 v{atRevision} 的核对记录。这组判断和引文沿用至今，当前版本未重新核对整组。</small>}
    {check.interrupted&&<div>补提或复审中断。已通过的登记保留。</div>}
    <div>截至第 {through} 章，命中 {matched} 章{prior>0&&'，此前已核 '+prior+' 章'}</div>
    <div>本轮核完 {checked} 章 · 同批待核 {review} 章 · 未核对 {pending} 章</div>
    {unresolved>0&&<div>发现待核 {openNew} 条 · 旧项待核 {openPrior} 条</div>}
    {contested>0&&<div>其中 {contested} 条发现仍有独审分歧</div>}
    {check.findingPositions?.length>0&&<div>核对时的位置 · {findingPositions(check.findingPositions,openNew)}</div>}
    {methods>0&&methods<=contested&&<>
      <div>获知方式不同 {methods} 条 · {findingPositions(different,methods)}</div>
      <small>与当时同段登记的判断和态度一致，获知方式仍待核实。</small>
    </>}
    {openNew>1&&<div>多条意见可能指向同一事项</div>}
    {record?.path&&check.findingPositions?.length>0&&<div className="lg-main-quotes">
      <ReviewDisclosure label="对照同段登记">
        <ReviewPassages record={{...record,atRevision}} points={check.findingPositions}/>
      </ReviewDisclosure>
    </div>}
    {check.pendingChapters?.length>0&&<div>当时未核对 · {chaptersAtCheck(check.pendingChapters,pending)}</div>}
    {missing>0&&<div>另有 {missing} 章无可读正文{check.missingChapters?.length>0&&
      ' · '+chaptersAtCheck(check.missingChapters,missing)}</div>}
  </ReviewDisclosure>
}

const passage=p=>[p.scene&&'Scene '+p.scene,'Para. '+(p.sceneParagraph??p.paragraph),citationRole(p.roles)].filter(Boolean).join(' · ')

export function RecordLocation({chapters,sources,prefix=''}){
  const label=<small>{prefix}Ch. {chapters.join(', ')}</small>
  if(!sources?.length)return label
  if([...new Set(sources.map(p=>p.chapter))].join()!==chapters.join())
    return <small>Chapter order changed · refresh to locate</small>
  if(sources.length===1)return <div className="lg-record-location">{label}<small> · {passage(sources[0])}</small></div>
  return <details className="lg-record-location">
    <summary>{label} · {sources.length} passages</summary>
    {sources.map((p,i)=><div key={i}>Ch. {p.chapter} · {passage(p)}</div>)}
  </details>
}

// Follow one descending run only. A malformed or missing step cannot
// lend its chapter references to an older state.
export function skillHistory(head,revision){
  const cited=ns=>Array.isArray(ns)&&ns.length>0&&ns.every(n=>Number.isSafeInteger(n)&&n>0)
  const trail=[]
  if(!Number.isSafeInteger(revision))return trail
  for(const old of [head,...Array.isArray(head?.earlier)?head.earlier.slice(0,5):[]]){
    if(typeof old?.value!=='string'||!old.value||!Number.isSafeInteger(old.revision)||old.revision<1||
      old.revision>=revision||!cited(old.chapters)||!cited(old.updatedChapters))break
    trail.push(old)
    revision=old.revision
  }
  return trail
}

function EarlierMember({label,old,cleared}){
  const [open,setOpen]=React.useState(false)
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>原{label} · 已审 v{old.revision} → v{old.revision+1}</summary>
    {open&&<><span>{old.value}</span>
      <RecordLocation prefix="原依据 " chapters={old.chapters} sources={old.sourcePositions}/>
      <RecordLocation prefix={cleared?'撤下依据 ':'修订依据 '} chapters={old.updatedChapters} sources={old.updatedSourcePositions}/></>}
  </details>
}

// Bind the label and its location together in both the dossier and Book Records.
// Older combined evidence remains a group, including after a new use is appended.
export function skillMembers(members,entry,proof){
  const uses=entry?.structured?.uses
  if(entry?.suspended||!proof||!Array.isArray(uses)||uses.length<2)return members
  const byName=new Map(proof.usePositions?.map(p=>[p.label,p.positions]))
  return members.flatMap(m=>{
    if(m.id!=='uses')return [m]
    const grouped=uses.filter(label=>!byName.has(label))
    return uses.flatMap((label,i)=>{
      const positions=byName.get(label)
      const row={...m,rowKey:'use-'+i,label:'用途 '+(i+1)}
      if(positions?.length){
        const chapters=[...new Set(positions.map(p=>p.chapter))]
        return [{...row,part:{value:[label],chapters,positions}}]
      }
      if(proof.useGroups?.length){
        const group=proof.useGroups.find(g=>g.indexes.includes(i))
        // An individual use may have lost its citation. Keep its slot
        // separate even when a later group still has all of its sources.
        if(!group)return [{...row,part:{value:[label],chapters:[],positions:[]}}]
        if(group.indexes[0]!==i)return []
        const chapters=[...new Set(group.positions.map(p=>p.chapter))]
        if(group.indexes.length>1)row.label=proof.useGroups.length===1?'其余用途':'用途组 '+(proof.useGroups.indexOf(group)+1)
        return [{...row,grouped:true,part:{value:group.indexes.map(n=>uses[n]),chapters,positions:group.positions}}]
      }
      if(label!==grouped[0])return []
      if(grouped.length>1)row.label=byName.size?'其余用途':m.label
      return [{...row,grouped:true,
        part:{value:grouped,chapters:proof.fields.uses,positions:proof.fieldPositions?.uses}}]
    })
  })
}

export function previousSkillMember(proof,member){
  if(proof?.freshness==='current'||proof?.fieldPositions?.name?.length&&proof.fieldPositions[member]?.length)
    return proof.previousSkill?.[member]
}

// The dossier and Book Records use the same availability rules. The name
// remains a locator even if the passage identifying this skill has changed.
export function SkillMember({entry,proof,member,compact=false}){
  const {id:key,part}=member
  const {value,chapters,positions}=part??{value:entry.structured[key],chapters:proof.fields[key],positions:proof.fieldPositions?.[key]}
  if(entry.suspended||proof.freshness==='stale'&&!chapters?.length)
    return <span className="lg-reg-unknown">{key==='name'&&value+' · '}{entry.suspended?'已暂停':'待复核'}</span>
  const old=previousSkillMember(proof,key)
  const removal=proof.removals?.[key],cleared=value===null&&(old||removal)
  return <>{cleared?<span className="lg-reg-unknown">旧记录已撤下</span>:
    <RegistrationValue shape={member.shape} value={value} compact={compact}/>}
    {member.grouped&&chapters?.length>0&&<small> 整组依据</small>}
    {compact&&chapters?.length>0&&<RecordLocation chapters={chapters} sources={positions}/>}
    {removal&&<small> 已审 v{removal.revision} → v{removal.revision+1} · 原记录待复核</small>}
    {compact&&old&&skillHistory(old,entry.revision).map((step,i)=><EarlierMember key={step.revision} label={member.label} old={step} cleared={!i&&cleared}/>)}
  </>
}

// A stored proposition may be the exact opposite of the holder's belief.
// Present the attitude next to the unmodified proposition, even in history.
export function BeliefStatement({value}){
  return <span className="lg-belief-statement"><b>{value.stance}</b>「<span>{value.conclusion}</span>」</span>
}

export function RegistrationValue({shape,value,compact=false,skill,belief=false}){
  if(value==null)return <span className="lg-reg-unknown">未知</span>
  const joinStance=belief&&value.conclusion&&value.stance
  if(shape.members)return <dl className="lg-reg-members">{skillMembers(shape.members,skill,skill?.skillProof).filter(m=>Object.hasOwn(value,m.id)&&
    !(joinStance&&(m.id==='stance'||m.id==='topic'&&beliefTopicIssue(value)))&&(!compact||!Array.isArray(value[m.id])||value[m.id].length>0)).map(m=><div key={m.rowKey??m.id}><dt>{m.label}</dt>
    <dd>{joinStance&&m.id==='conclusion'?<><BeliefStatement value={value}/><BeliefIndex value={value}/></>:skill?<SkillMember entry={skill} proof={skill.skillProof} member={m} compact={compact}/>:
      <RegistrationValue shape={m.shape} value={value[m.id]} compact={compact}/>}</dd></div>)}</dl>
  if(Array.isArray(value))return <span className="lg-reg-labels">{value.length?value.map(v=><b key={v}>{v}</b>):'空列表'}</span>
  if(shape.choices)return <span className="lg-reg-labels"><b>{value}</b></span>
  if(shape==='integer')return <span className="lg-reg-number">{value}</span>
  if(compact&&typeof value==='string'&&value.length>120)return <details className="lgd-dossier-passage"><summary>{Array.from(value).slice(0,64).join('')}…</summary><p>{value}</p></details>
  return <span>{value}</span>
}

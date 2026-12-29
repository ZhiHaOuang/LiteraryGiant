import {chapterPoint,localPoint} from './manuscript.js'
import {includesBelief} from './belief-scope.js'
import {resolveSkill} from './skill-scope.js'
import {hash,objectSchema} from './contracts.js'
import {beliefForm,beliefScopeIssue,beliefWording,differentAct,claimIssue,citedDenial,matchingDenial,separateReport,methods,normalizeMethod,stances,withdrawalIssue} from './outline-facts.js'

const text={type:'string',minLength:1,maxLength:300}
const method={type:'string',enum:['原文',...methods,'亲闻']}
const evidence=objectSchema({chapter:{type:'integer',minimum:1},paragraph:{type:'integer',minimum:1},quote:text})
const list=(items,maxItems,description)=>({type:'array',items,maxItems,description})
export const scanSchema=objectSchema({
  previous:list(objectSchema({ref:text,action:{type:'string',enum:['keep','change','remove','suggest']},reason:text}),192,
    '逐个读 current。仍成立 keep，仅可补充细节 suggest（指出缺什么），有明确矛盾须更正 change，不再适用 remove。remove 有 member 时只移除该属性。每条理由都针对该 current，不要拿早期原文当成当前登记值。没有旧项填 []。'),
  findings:list(objectSchema({claim:{...text,description:'认知任务以目标对象名称开头，一条短判断，不要多个分句。'},method,
    evidence:{...evidence,description:'仅一处依据，含数字 chapter、paragraph 与逐字短引文 quote。'}}),24,
    '独立读原文后应新增或改变的当前判断。每条仅一个可独立纠正的命题和一处逐字依据。能力用原文，认知用人物获知方式。可以为空。')
})
const coverageRow=objectSchema({ref:text,key:{type:'string',maxLength:120},reason:text})
coverageRow.properties.unsupported={type:'boolean',description:'复查发现自己的初判缺乏依据时填 true，key 留空并写明原因。'}
export const correctionLimit=2
// One discovery pass in addition to the initial review and any repairs.
const findingLimit=24*(correctionLimit+2)
export const coverageSchema=list(coverageRow,findingLimit,
  '每个 f 编号仅放在这里。key 为准确覆盖该判断的有效事项标识，遗漏或未准确登记填空字符串。没有发现时填 []。')
export const blindObjective='独立阅读原文与旧 Main。先调用 lg_outline_scan 固定旧值复核和新发现，看到候选后才用 lg_outline_review 逐项决定并核对遗漏。'
const compact=v=>typeof v==='string'&&v.trim()&&v.length<=300
function byRef(expected,submitted,label,maxReason=300){
  if(!Array.isArray(submitted)||expected.length!==submitted.length)
    throw Error(label+'须逐项填写，编号为 '+(expected.map(x=>x.ref).join('、')||'空数组 []'))
  const indexed=new Map(submitted.map(x=>[x?.ref,x]))
  return expected.map(({ref})=>{
    const answer=indexed.get(ref)
    if(!answer)throw Error(label+'缺失或重复编号，请为每一行填写 ref，包括 '+ref)
    if(typeof answer.reason!=='string'||!answer.reason.trim()||answer.reason.length>maxReason)
      throw Error(label+' '+ref+' 的 reason 需要 1–'+maxReason+' 字')
    return answer
  })
}

// The reviewer only sees the approved snapshot here, never the proposal,
// the proposer's description or even whether it contained any operations.
// A method or stance may have its own evidence. Only legacy whole-item
// records lack field attribution and can use the entire source list.
export function conclusionSources(item,entry){
  const fields=item?.entryMeta?.find(m=>m.key===entry?.key)?.fields
  return (fields?fields.conclusion:entry?.sources)??[]
}

export function auditPlan(prior,source){
  const snapshot=prior.item
  const {subject,skill}=source.outline_target
  const key=skill&&resolveSkill(snapshot,skill)
  const entries=(snapshot?.entries??[]).filter(e=>skill?e.key===key:!subject||includesBelief(source,e))
  if(source.author_request?.belief_item&&entries.length!==1)throw Error('指定判断已变化，请重新核对题名')
  if(skill&&entries.some(e=>e.suspended))throw Error('此技能已暂停，请先独立确认恢复条件')
  const checks=[]
  const add=(entry,member)=>{
    if(skill&&source.author_request?.skill_member&&member!==source.author_request.skill_member)return
    const {key,structured}=entry
    const fields=snapshot.entryMeta?.find(m=>m.key===key)?.fields
    const refs=subject&&entry.facet==='knowledge'?conclusionSources(snapshot,entry):fields?.[member]??entry.sources??[]
    const proof=refs.slice(-3).map(n=>snapshot.evidence?.[n-1]).filter(Boolean)
      .map(e=>({...chapterPoint(source,e),quote:e.quote}))
    checks.push({ref:'p'+(checks.length+1),key,...member&&{member},
      current:member?structured[member]:structured,proof})
  }
  for(const entry of entries){
    const fields=entry.facet==='skill'&&snapshot.module==='core@2.ability'
      ?Object.keys(entry.structured).filter(member=>member!=='name'&&entry.structured[member]!=null):[]
    if(fields.length)for(const member of fields)add(entry,member)
    else add(entry)
  }
  return {revision:prior.revision,entries:entries.map(({key,facet,structured,suspended})=>({key,facet,
      ...facet==='skill'&&{name:structured.name},...suspended&&{suspended}})),checks,
    instruction:'现在只调用 lg_outline_scan，传 previous 和 findings 两个数组。current 是当前登记，proof 是至多三处旧依据。复核截止章是否仍成立，可改进措辞不构成错误。临时安排与偶发表现不能充当长期条件或限制。独立检查新出现的行动前提，特别是足以改变持有人原先判断的亲眼所见。对前因的推断另列。findings 只列原文中未被 current 准确表达、需要另行登记或实际改变的命题。理由简短，引用连续原文。'}
}

export function captureScan(plan,source,input){
  const previous=byRef(plan.checks,input?.previous,'旧值复核').map(({action,reason},i)=>{
    const slot=plan.checks[i]
    if(!['keep','change','remove','suggest'].includes(action))throw Error(slot.ref+' 只接受 keep、change、remove、suggest。remove 的范围由宿主绑定。')
    const removal=slot.member?'clear':'retire'
    return {ref:slot.ref,key:slot.key,...slot.member&&{member:slot.member},action:action==='remove'?removal:action,reason}
  })
  if(!Array.isArray(input?.findings)||input.findings.length>24)throw Error('独立发现需为数组，最多 24 项')
  const errors=[]
  const findings=input.findings.map((row,index)=>{
    const {claim,method:raw,evidence:proof,stance}=row??{}
    if(stance!==undefined&&(!beliefForm(source.outline_target)||!stances.includes(stance)))
      errors.push('第 '+(index+1)+' 项认知态度无效')
    const how=normalizeMethod(raw)
    const {chapter,paragraph,quote}=proof??{}
    const ch=source.chapters.find(c=>c.number===chapter)
    if(!compact(claim)||!method.enum.includes(how)||source.outline_target.subject&&how==='原文')
      errors.push('第 '+(index+1)+' 项需要简短命题和获知方式，认知任务须从 '+methods.join('、')+' 中选择')
    const issue=beliefForm(source.outline_target)&&claimIssue(claim,source.outline_target.subject)
    if(issue)errors.push('第 '+(index+1)+' 项 '+issue)
    if(!ch||!Number.isSafeInteger(paragraph)||paragraph<1||!compact(quote)||!ch.paragraphs[paragraph-1]?.includes(quote))
      errors.push('第 '+(index+1)+' 项引文必须逐字出自指定章节与段落')
    const field=source.outline_target.skill?{member:row.member,...row.clear&&{clear:true}}:{}
    return {claim,method:how,...field,...stance!==undefined&&{stance},evidence:{chapter,paragraph,quote}}
  })
  if(errors.length)throw Error(errors.join('。\n'))
  const {subject,skill}=source.outline_target
  return {revision:plan.revision,...subject&&{subject},...skill&&{skill},previous,findings}
}

// A statement can supply the conclusion but not the way it was learned.
// Only use a common, unique basis. Legacy single-citation items still work.
export function statementSources(item,entry){
  if(!entry)return []
  const refs=conclusionSources(item,entry)
  const fields=item?.entryMeta?.find(e=>e.key===entry.key)?.fields
  if(refs.length!==1||!['method','stance'].every(k=>(fields?fields[k]:entry.sources)?.includes(refs[0])))return []
  return refs
}

// Same words alone are insufficient: keep an inference as an earlier
// basis only when the character subsequently receives that exact report
// in the same scene. Different causes, qualifications or stances stay open.
export function earlierInference(source,f,value,proof){
  const subject=source?.outline_target?.subject
  if(!subject||f?.method!=='推断'||f.stance!=='相信'||value?.method!=='转述'||
    value.stance!=='相信'||value.target!==subject||!f.claim?.startsWith(subject)||
    beliefWording(f.claim,subject)!==beliefWording(value.conclusion,subject)||proof?.length!==1)return
  const a=f.evidence,b=proof[0]
  const chapter=source.chapters?.find(c=>!c.evidence_only&&c.number===a?.chapter)
  const present=p=>p?.chapter===chapter.number&&Number.isSafeInteger(p.paragraph)&&p.paragraph>0&&
    typeof p.quote==='string'&&p.quote.trim()&&chapter.paragraphs[p.paragraph-1]?.includes(p.quote)
  if(!chapter||!present(a)||!present(b)||a.paragraph>=b.paragraph)return
  if(chapter.scenes&&localPoint(chapter,a.paragraph).document_id!==localPoint(chapter,b.paragraph).document_id)return
  return {claim:f.claim,chapter:a.chapter,inferred:a.paragraph,reported:b.paragraph}
}

// Both the live receipt and the author-only lookup validate the same
// frozen reading. A hint cannot cross a scene or borrow another report.
export function* earlierStatements(source,scan,revision){
  const subject=source.outline_target?.subject
  if(!subject||scan?.subject!==subject||scan.revision!==revision||
      !Array.isArray(scan.findings)||!Array.isArray(scan.basis_history))return
  for(const pair of scan.basis_history){
    const {claim,earlier:a,later:b}=pair??{}
    if(!claim||!a||!b||a.chapter!==b.chapter||!Number.isSafeInteger(a.paragraph)||a.paragraph<1||
        !Number.isSafeInteger(b.paragraph)||b.paragraph<=a.paragraph)continue
    const ch=source.chapters.find(c=>!c.evidence_only&&c.number===b.chapter)
    if(!ch||![a,b].every(e=>typeof e.quote==='string'&&e.quote.trim()&&ch.paragraphs[e.paragraph-1]?.includes(e.quote))||
        ch.scenes&&localPoint(ch,a.paragraph).document_id!==localPoint(ch,b.paragraph).document_id)continue
    if(!scan.findings.some(f=>f.claim===claim&&f.stance==='相信'&&f.method==='转述'&&f.evidence&&
        f.evidence.chapter===b.chapter&&f.evidence.paragraph===b.paragraph&&f.evidence.quote===b.quote))continue
    yield {claim,earlier:a,later:b,ch}
  }
}

// An optional earlier citation is a reading lead, not a vote about how
// the character first learned something. Match both excerpts and the
// exact approved statement. Never add this quote to the direct evidence.
export function basisLeads(source,item,keys,readers,history=[]){
  const subject=source.outline_target?.subject
  if(!subject||!item||!keys.length)return []
  const leads=[]
  const same=(a,b)=>a.chapter===b.chapter&&a.paragraph===b.paragraph&&a.quote===b.quote
  for(const [reader,scan] of Object.entries(readers)){
    for(const {claim,earlier:a,later:b} of earlierStatements(source,scan,item.expected_revision)){
      const matches=item.entries.filter(e=>{
        const v=e.structured
        if(e.suspended||e.facet!=='knowledge'||v?.target!==subject||v.method!=='转述'||
            v.stance!=='相信'||v.conclusion!==claim)return false
        const [ref]=statementSources(item,e)
        const q=ref&&item.evidence[ref-1]
        return q&&same({...chapterPoint(source,q),quote:q.quote},b)
      })
      if(matches.length!==1||!keys.includes(matches[0].key))continue
      const {key}=matches[0]
      if(history.some(h=>h.key===key&&h.chapter===b.chapter&&h.inferred===a.paragraph&&h.reported===b.paragraph))continue
      const prior=leads.find(l=>l.key===key&&l.chapter===b.chapter&&l.earlier===a.paragraph&&l.reported===b.paragraph)
      if(!prior)leads.push({key,reader,chapter:b.chapter,earlier:a.paragraph,reported:b.paragraph})
      else if(prior.reader!==reader)prior.reader='both'
    }
  }
  return leads
}

// Only an explicit, independently matched pair can annotate a new report.
// A lone reader's statement.earlier, or a link to an untouched old key,
// remains a scan/receipt. Translate chapter offsets before leaving the team.
export function reviewedInferences(source,diff,check){
  const links=[]
  for(const {ref,key,chapter,inferred,reported} of check.basis_history??[]){
    const row=diff.review_items.find(r=>r.key===key)
    if(!row||!['create','update'].includes(row.op))continue
    const finding=check.findings.find(f=>f.ref===ref)
    const ch=source.chapters.find(c=>c.number===chapter)
    const a=localPoint(ch,inferred),b=localPoint(ch,reported)
    if(a.document_id!==b.document_id||a.version_id!==b.version_id||a.paragraph>=b.paragraph||
        finding?.evidence?.chapter!==chapter||finding.evidence.paragraph!==inferred)
      throw Error('推断和转述需要同一场景内已复核的两处依据')
    links.push({ref:row.ref,...a,quote:finding.evidence.quote,reported:b.paragraph})
  }
  return links.length?{basisHistory:links}:{}
}

function resolveOld(check,before,after){
  const key=check.key
  const old=before.get(key),entry=after.get(key)
  if(!entry)return check.action==='retire'
  if(check.action==='retire')return false
  const value=e=>check.member?e?.structured?.[check.member]:e?.structured
  if(check.action==='clear')return value(entry)==null
  return value(entry)!=null&&hash(value(old)??null)!==hash(value(entry))
}

const unique=(list,id)=>[...new Map(list.map(x=>[id(x),x])).values()]
const identifyFinding=subject=>f=>hash([f.stance?beliefWording(f.claim,subject):f.claim,
  f.method,f.evidence,f.stance,...f.member?[f.member,!!f.clear]:[]])
// A repair reviewer forms an independent list before seeing any issues left
// by the previous review. A second omission cannot silently erase the first.
export function reconcileScan(scan,diff,carry){
  const findingId=identifyFinding(scan.subject)
  const findings=unique([...(carry?.findings??[]),...scan.findings],findingId)
    .map((finding,i)=>({...finding,ref:'f'+(i+1)}))
  if(findings.length>findingLimit)throw Error('待复核命题过多，请分开核对')
  const obligations=unique([...(carry?.previous??[]),...scan.previous.filter(x=>!['keep','suggest'].includes(x.action))],
    x=>hash([x.key,x.member,x.action]))
  // Explicit removal supersedes a generic request to revise the exact same
  // value. A member-level clear never licenses retiring the entire entry.
  const slot=x=>hash([x.key,x.member])
  const removals=new Set(obligations.filter(x=>['clear','retire'].includes(x.action)).map(slot))
  const required=obligations.filter(x=>x.action!=='change'||!removals.has(slot(x)))
  const before=new Map((diff.changes[0]?.before?.entries??[]).map(e=>[e.key,e]))
  const after=new Map((diff.changes[0]?.after.entries??[]).map(e=>[e.key,e]))
  const pending=required.filter(x=>!resolveOld(x,before,after))
  // A later proposer may dispute the old correction itself. The blind
  // reviewer must independently keep exactly that attribute. The final
  // coverage still has to reject *every* disputed finding supporting it.
  const disputed=new Set(carry?.disputed?.map(findingId))
  const contested={}
  if(scan.skill&&disputed.size)for(const x of pending){
    if(!x.member||!['clear','change'].includes(x.action)||
      !scan.previous.some(p=>slot(p)===slot(x)&&p.action==='keep')||
      scan.findings.some(f=>f.member===x.member))continue
    const basis=findings.filter(f=>f.member===x.member&&!!f.clear===(x.action==='clear'))
    if(basis.length&&basis.every(f=>disputed.has(findingId(f))))contested[x.member]=basis.map(f=>f.ref)
  }
  const scope={}
  if(scan.subject)for(const {ref,key,op,sources,topic_issue} of diff.review_items){
    const entry=op==='retire'?before.get(key):after.get(key)
    if(!['create','update','retire'].includes(op)||entry?.facet!=='knowledge')continue
    const {before:old,after:next}=diff.changes[0]
    const quotes=(item,refs)=>(refs??[]).map(n=>item.evidence?.[n-1]?.quote).filter(Boolean)
    const issue=op==='retire'?
      withdrawalIssue(entry.structured,quotes(old,conclusionSources(old,entry)),quotes(next,sources)):
      beliefScopeIssue(entry.structured,quotes(next,sources))??(op==='create'?topic_issue:undefined)??
      separateReport(before.get(key)?.structured,{method:entry.structured.method,claim:entry.structured.conclusion})
    if(issue)scope[ref]=issue
  }
  const blocked=diff.review_items.filter(r=>scope[r.ref]||pending.some(x=>x.key===r.key&&!contested[x.member])).map(r=>r.ref)
  return {findings,required,pending,blocked,...Object.keys(scope).length&&{scope},...Object.keys(contested).length&&{contested},
    instruction:'用 lg_outline_review 提交两组。items 仅放 r 编号，blocked 必须退回。只审实际变化和明确的矛盾，不为补充措辞退回。属性清空后其引用是清空的依据。coverage 仅放 f 编号，缺失或被退回时 key 填空字符串。复查发现初判缺乏依据时另填 unsupported 为 true 并说明。勿用主题不同、主体不同或仅摘要提到的事项充数。'}
}

// A reviewer may also send a verdict for each finding. These are notes
// about evidence only. Never let one authorize a write or replace coverage.
function reviewRows(units,findings,input){
  const rows=input?.items
  const notes=Array.isArray(rows)?rows.filter(row=>/^f[1-9]\d*$/.test(row?.ref)):[]
  const decisions=byRef(units,notes.length?rows.filter(row=>!notes.includes(row)):rows,'事项审查',1000)
  const coverage=byRef(findings,input?.coverage,'查漏核对')
  const extra=notes.length?byRef(findings,notes,'初判复核',1000):[]
  return {decisions,coverage:coverage.map((row,i)=>{
    const note=extra[i]
    if(note&&(!['approved','rejected'].includes(note.decision)||Object.keys(note).sort().join()!=='decision,reason,ref'))
      throw Error('初判意见只能记录结论和理由')
    if(row.unsupported!==undefined&&(typeof row.unsupported!=='boolean'||note&&row.unsupported!==(note.decision==='rejected')))
      throw Error('初判意见与覆盖结果冲突')
    const unsupported=row.unsupported??(note?.decision==='rejected')
    if(unsupported&&row.key!=='')throw Error('缺乏依据的初判不能标记为已覆盖')
    return {ref:row.ref,key:row.key,reason:row.reason,...row.sameUse&&{sameUse:row.sameUse},
      ...row.restates&&{restates:row.restates},...row.earlier&&{earlier:row.earlier},...unsupported&&{unsupported:true},...note&&{review_note:note.reason}}
  })}
}

export function assessReview(scan,diff,carry,input,source){
  const {findings,required,blocked,contested,scope={}}=reconcileScan(scan,diff,carry)
  const {decisions,coverage}=reviewRows(diff.review_items,findings,input)
  const accepted=new Set(),held=new Map()
  for(const [i,{ref,decision,reason}] of decisions.entries()){
    if(!['approved','rejected'].includes(decision))throw Error('逐项决定只能批准或退回')
    if(scope[ref]){
      // No approval by default or by a mistaken match. Reject only this
      // operation and keep the original review distinct from the guard.
      decisions[i]={ref,decision:'rejected',reason:('【待核】'+scope[ref]+'。原审查 '+decision+' · '+reason).slice(0,300)}
      held.set(diff.review_items[i].key,scope[ref])
      continue
    }
    if(decision==='approved'){
      if(blocked.includes(ref))throw Error(ref+' 仍保留已判定过时的值，须退回修正，不能仅凭提议说明批准')
      accepted.add(ref)
    }
  }
  const before=new Map((diff.changes[0]?.before?.entries??[]).map(e=>[e.key,e]))
  const effective=new Map(before)
  const submitted=new Map((diff.changes[0]?.after.entries??[]).map(e=>[e.key,e]))
  for(const {ref,key} of diff.review_items)if(accepted.has(ref)){
    if(submitted.has(key))effective.set(key,submitted.get(key))
    else effective.delete(key)
  }
  const missing=[],basis_history=[]
  const findingId=identifyFinding(scan.subject)
  const inherited=new Set(carry?.findings?.map(findingId))
  const disputed=new Set(carry?.disputed?.map(findingId))
  const acceptedKeys=coverage.map(r=>r.key).filter(Boolean)
  const shared=new Set(acceptedKeys.filter((key,i)=>acceptedKeys.indexOf(key)!==i))
  for(const [i,{key,ref,reason}] of coverage.entries()){
    const finding=findings[i]
    const entry=effective.get(key)
    const issue=held.get(key)||separateReport(entry?.structured,finding)||
      (scan.subject&&differentAct(entry?.structured,finding.claim)&&'是否发出指令与执行结果须分别核对')
    if(issue){
      const note={ref,key:'',reason:(issue+'。'+reason).slice(0,300)}
      coverage[i]=note
      missing.push({...finding,...note})
      continue
    }
    if(typeof key!=='string'||key!==''&&!entry)throw Error(ref+' 只能填写通过后的准确事项 key，漏项或退回填空字符串')
    if(key&&scan.subject&&(entry.facet!=='knowledge'||entry.structured?.target!==scan.subject))
      throw Error(ref+' 不能用另一对象的事项代替，请核对 key，漏项填空字符串')
    if(key&&scan.skill){
      const value=entry.structured?.[finding.member]
      if(entry.facet!=='skill'||entry.structured?.name!==scan.skill||!finding.member||
         (finding.clear?value!==null:value==null))throw Error(ref+' 不属于同一技能的有效属性')
      if(finding.member==='uses'&&!finding.clear){
        const label=coverage[i].sameUse
        const approved=Array.isArray(value)&&value.includes(label??finding.claim)&&
          (!label||carry?.sameUses?.some(x=>x.label===label&&findingId(x.finding)===findingId(finding)))
        if(!approved){
          const note={ref,key:'',reason:('核对具体用途，名称不同时须双方确认同一用名。'+reason).slice(0,300)}
          coverage[i]=note
          missing.push({...finding,...note})
          continue
        }
      }
    }
    if(entry?.suspended)throw Error(ref+' 暂停的事项不是当前有效判断')
    if(entry?.structured?.method&&finding.method!=='原文'&&finding.method!==entry.structured.method)
      throw Error(ref+' 获知方式不符，亲见与推断等必须分开，请标记为漏项或说明初判有误')
    if(key&&finding.stance&&finding.stance!==entry?.structured?.stance)
      throw Error(ref+' 认知态度不符，不能用相信的事项承接存疑判断')
    // A one-to-one permutation has no shared keys. Even then the reviewer
    // cannot silently match a paraphrase to a different item from the
    // writer, or skip a live item carrying the exact judgment. Leave the
    // finding open, without choosing a substitute or vetoing other writes.
    if(key&&scan.subject&&entry.structured.conclusion!==finding.claim){
      const id=findingId(finding)
      const binding=carry?.bindings?.find(b=>findingId(b.finding)===id)
      const wording=text=>beliefWording(text,scan.subject)
      const paraphrase=wording(entry.structured.conclusion)!==wording(finding.claim)
      const other=paraphrase&&
        [...effective.values()].some(e=>e.facet==='knowledge'&&!e.suspended&&
          e.structured.target===scan.subject&&e.structured.method===finding.method&&
          (!finding.stance||e.structured.stance===finding.stance)&&wording(e.structured.conclusion)===wording(finding.claim))
      const conflict=other||disputed.has(id)||binding&&binding.key!==key
      // A deferral (or a late discovery unseen by the proposer) cannot be
      // silently closed by pointing to a single unrelated retained claim.
      const unbound=carry?.bindings&&!binding&&paraphrase
      if(conflict||unbound||carry?.bindings&&shared.has(key)&&!binding){
        const advice=conflict?'该命题与所选事项的对应有分歧。请按判断内容和依据逐项核对。':
          unbound?'该表述尚未得到提议与审查双方的同义确认。请独立登记或明确指向同义项。':
          '多个判断指向同一事项，尚无独立的同义确认。若有新的施事、原因、结果或手段，须分别提议。'
        const note={ref,key:'',reason:(advice+reason).slice(0,300)}
        coverage[i]=note
        missing.push({...finding,...note})
        continue
      }
    }
    const earlier=coverage[i].earlier
    if(earlier){
      if(key||coverage[i].unsupported||coverage[i].restates)throw Error('先前推断不能同时充作当前依据或无依据项')
      const candidate=diff.review_items.find(r=>r.key===earlier)
      const slot=effective.get(earlier)
      const confirmed=candidate?accepted.has(candidate.ref)&&candidate.op!=='retire':
        scan.previous.some(p=>p.key===earlier&&p.action==='keep')&&!required.some(x=>x.key===earlier)
      const binding=carry?.earlier?.some(b=>b.key===earlier&&findingId(b.finding)===findingId(finding))
      if(binding&&confirmed&&slot?.facet==='knowledge'&&!slot.suspended&&source){
        const item=diff.changes[0][candidate?'after':'before']
        const proof=statementSources(item,slot).map(n=>item.evidence[n-1]).filter(Boolean)
          .map(e=>({...chapterPoint(source,e),quote:e.quote}))
        const link=earlierInference(source,finding,slot.structured,proof)
        if(link){
          basis_history.push({ref,key:earlier,...link})
          continue
        }
      }
      delete coverage[i].earlier
      coverage[i].reason='未独立核实先推断后听取同一陈述的两段依据。'+reason.slice(0,240)
    }
    const repeat=coverage[i].restates
    if(repeat){
      // No mutation and no promotion. Only a repair with two independent
      // decisions about the same, still-current judgment.
      const slot=before.get(repeat)
      const isolated=!scan.findings.length&&!diff.review_items.length
      const proofs=source?conclusionSources(diff.changes[0]?.before,slot).map(n=>diff.changes[0]?.before?.evidence?.[n-1]).filter(Boolean)
        .map(e=>({...chapterPoint(source,e),quote:e.quote})):[]
      const identical=!diff.review_items.some(r=>r.key===repeat)&&citedDenial(slot?.structured,finding,proofs)
      const eligible=!key&&!coverage[i].unsupported&&scan.subject&&
        slot?.facet==='knowledge'&&!slot.suspended&&slot.structured.target===scan.subject&&!differentAct(slot.structured,finding.claim)&&
        (identical||isolated&&(matchingDenial(slot.structured,finding)||slot.structured.method==='亲见'&&
          slot.structured.stance==='相信'&&finding.stance==='相信'&&finding.method==='推断'))&&
        scan.previous.some(p=>p.key===repeat&&p.action==='keep')&&
        carry?.restatements?.some(r=>r.key===repeat&&findingId(r.finding)===findingId(finding))
      if(eligible)continue
      delete coverage[i].restates
      if(key||coverage[i].unsupported)throw Error('复述不可同时登记或作无依据处理')
    }
    if(!key){
      // A blind reader can change their mind after seeing the candidate,
      // but cannot be the only person to dismiss their own new finding.
      // Routed writers record their explicit objections, even when none
      // were raised. A new finding has not yet been put to that writer.
      const needsSecondView=inherited.has(findingId(finding))||scan.subject&&Array.isArray(carry?.bindings)||
        scan.skill&&Array.isArray(carry?.disputed)
      if(!coverage[i].unsupported||needsSecondView&&!disputed.has(findingId(finding))){
        // A blocked candidate is absent from the selectable matches. Keep
        // its naming advice with this exact finding on the next pass.
        const title=scan.subject&&!coverage[i].unsupported&&diff.review_items.find(unit=>{
          if(!unit.topic_issue||scope[unit.ref]!==unit.topic_issue)return false
          const v=submitted.get(unit.key)?.structured
          return v?.target===scan.subject&&v.conclusion===finding.claim&&v.method===finding.method&&
            (!finding.stance||v.stance===finding.stance)
        })
        const gap={...finding,...coverage[i]}
        if(title)gap.reason=(title.topic_issue+gap.reason).slice(0,300)
        missing.push(gap)
      }
    }
  }
  const retained=[]
  const previous=required.filter(x=>{
    if(resolveOld(x,before,effective))return false
    // Only two explicit, independent objections can close a withdrawal.
    // Neither silence nor a rejected edit grants permission to keep it.
    if(scan.subject&&x.action==='retire'&&carry?.retained?.length&&!diff.review_items.some(r=>r.key===x.key)){
      const old=before.get(x.key)
      const objection=carry.retained.find(d=>d.key===x.key)
      const keep=scan.previous.find(p=>p.key===x.key&&p.ref===objection?.prior&&p.action==='keep')
      if(objection&&keep&&!old?.suspended&&old?.facet==='knowledge'&&old.structured.target===scan.subject){
        retained.push({ref:keep.ref,chapter:objection.chapter,paragraph:objection.paragraph})
        return false
      }
    }
    // For a challenged revision the writer must identify the very same
    // source. The sealed keep is only half the check: final coverage must
    // also accept that precise finding on the same unchanged key.
    if(scan.subject&&x.action==='change'&&!diff.review_items.some(r=>r.key===x.key)){
      const agreed=carry?.bindings?.filter(b=>b.recheck&&b.key===x.key)??[]
      if(agreed.length===1&&coverage.filter(c=>c.key===x.key).length===1){
        const [{finding,recheck}]=agreed
        const keep=scan.previous.find(p=>p.ref===recheck&&p.key===x.key&&p.action==='keep')
        const i=findings.findIndex(f=>findingId(f)===findingId(finding))
        if(keep&&coverage[i]?.key===x.key){
          const {chapter,paragraph}=finding.evidence
          retained.push({ref:keep.ref,chapter,paragraph})
          return false
        }
      }
    }
    const refs=contested?.[x.member]
    if(!refs)return true
    if(refs.every(ref=>coverage.some(c=>c.ref===ref&&c.unsupported)))return false
    if(diff.review_items.some(r=>r.key===x.key&&accepted.has(r.ref)))
      throw Error('保留有争议的旧属性须明确否决相应反证，不能以漏项或其他值替代')
    return true
  })
  const gaps=previous.length||missing.length?{previous,findings:missing}:undefined
  return {items:decisions,coverage,gaps,findings,...retained.length&&{retained},...basis_history.length&&{basis_history}}
}

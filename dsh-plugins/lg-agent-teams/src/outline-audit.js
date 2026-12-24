import {hash,objectSchema} from './contracts.js'
import {beliefForm,claimIssue,methods,normalizeMethod} from './outline-facts.js'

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
export function auditPlan(prior,source){
  const snapshot=prior.item
  const subject=source.outline_target.subject
  const entries=(snapshot?.entries??[]).filter(e=>!subject||e.structured?.target===subject)
  const checks=[]
  const chapters=new Map(source.chapters.map(c=>[c.document_id,c.number]))
  const add=(entry,member)=>{
    const {key,structured}=entry
    const fields=snapshot.entryMeta?.find(m=>m.key===key)?.fields
    const refs=fields?.[member]??entry.sources??[]
    const proof=refs.slice(-3).map(n=>snapshot.evidence?.[n-1]).filter(Boolean)
      .map(({document_id,paragraph,quote})=>({chapter:chapters.get(document_id),paragraph,quote}))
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
    const {claim,method:raw,evidence:proof}=row??{}
    const how=normalizeMethod(raw)
    const {chapter,paragraph,quote}=proof??{}
    const ch=source.chapters.find(c=>c.number===chapter)
    if(!compact(claim)||!method.enum.includes(how)||source.outline_target.subject&&how==='原文')
      errors.push('第 '+(index+1)+' 项需要简短命题和获知方式，认知任务须从 '+methods.join('、')+' 中选择')
    const issue=beliefForm(source.outline_target)&&claimIssue(claim,source.outline_target.subject)
    if(issue)errors.push('第 '+(index+1)+' 项 '+issue)
    if(!ch||!Number.isSafeInteger(paragraph)||paragraph<1||!compact(quote)||!ch.paragraphs[paragraph-1]?.includes(quote))
      errors.push('第 '+(index+1)+' 项引文必须逐字出自指定章节与段落')
    return {claim,method:how,evidence:{chapter,paragraph,quote}}
  })
  if(errors.length)throw Error(errors.join('。\n'))
  const {subject}=source.outline_target
  return {revision:plan.revision,...subject&&{subject},previous,findings}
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
const findingId=f=>hash([f.claim,f.method,f.evidence])
// A repair reviewer forms an independent list before seeing any issues left
// by the previous review. A second omission cannot silently erase the first.
export function reconcileScan(scan,diff,carry){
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
  const blocked=diff.review_items.filter(r=>pending.some(x=>x.key===r.key)).map(r=>r.ref)
  return {findings,required,pending,blocked,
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
    return {ref:row.ref,key:row.key,reason:row.reason,...unsupported&&{unsupported:true},...note&&{review_note:note.reason}}
  })}
}

export function assessReview(scan,diff,carry,input){
  const {findings,required,blocked}=reconcileScan(scan,diff,carry)
  const {decisions,coverage}=reviewRows(diff.review_items,findings,input)
  const accepted=new Set()
  for(const {ref,decision} of decisions){
    if(!['approved','rejected'].includes(decision))throw Error('逐项决定只能批准或退回')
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
  const previous=required.filter(x=>!resolveOld(x,before,effective))
  const missing=[]
  const inherited=new Set(carry?.findings?.map(findingId))
  const disputed=new Set(carry?.disputed?.map(findingId))
  for(const [i,{key,ref,reason}] of coverage.entries()){
    if(typeof key!=='string'||key!==''&&!effective.has(key))throw Error(ref+' 只能填写通过后的准确事项 key，漏项或退回填空字符串')
    const finding=findings[i]
    const entry=effective.get(key)
    if(key&&scan.subject&&(entry.facet!=='knowledge'||entry.structured?.target!==scan.subject))
      throw Error(ref+' 不能用另一对象的事项代替，请核对 key，漏项填空字符串')
    if(entry?.suspended)throw Error(ref+' 暂停的事项不是当前有效判断')
    if(entry?.structured?.method&&finding.method!=='原文'&&finding.method!==entry.structured.method)
      throw Error(ref+' 获知方式不符，亲见与推断等必须分开，请标记为漏项或说明初判有误')
    if(!key){
      // A new unsupported guess can be dropped. Prior unresolved findings
      // must stay visible to the next member, including explicit dissent.
      if(!coverage[i].unsupported||inherited.has(findingId(finding))&&!disputed.has(findingId(finding)))
        missing.push({...finding,...coverage[i]})
    }
  }
  const gaps=previous.length||missing.length?{previous,findings:missing}:undefined
  return {items:decisions,coverage,gaps,findings}
}

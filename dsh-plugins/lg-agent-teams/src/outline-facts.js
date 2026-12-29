import {objectSchema} from './contracts.js'

// Only the focused, named belief task uses this form. All other registrations
// retain the general operations contract, including custom fields and proofs.
export const beliefForm=target=>Boolean(target?.subject&&target.title&&target.module==='core@2.state')
export const methods=['亲见','亲历','听闻','转述','推断','回忆','未知']
export const normalizeMethod=method=>method==='亲闻'?'听闻':method
const str={type:'string',minLength:1}
const locator=objectSchema({chapter:{type:'integer',minimum:1},paragraph:{type:'integer',minimum:1},quote:{...str,maxLength:300}})
export const stances=['相信','怀疑','否认','不确定']
export function beliefParameters(subject){
  const row=objectSchema({
    op:{type:'string',enum:['create','update','retire','support']},
    key:{...str,description:'同一命题沿用原 key。新命题用独立的 ASCII 标识。'},
    topic:{...str,maxLength:48,description:'新增填关于「'+subject+'」的简短主题。对旧项操作须逐字沿用 topic。'},
    evidence:{...locator,description:'直接支持这一个判断的最小充分逐字依据。'}
  })
  Object.assign(row.properties,{
    conclusion:{...str,maxLength:160,description:'新增与更新必填。以「'+subject+'」开头的一个判断，不写认知持有人前缀，不含逗号或并列分句。'},
    method:{type:'string',enum:methods,description:'新增与更新必填。亲见限持有人看到的现象，由现象反推原因另列推断。'},
    stance:{type:'string',enum:stances,description:'新增与更新必填。'},
    reason:{...str,description:'退出事项时必填。'}
  })
  return objectSchema({changes:{type:'array',maxItems:24,items:row,
    description:'先列本章改变持有人判断的关键新事实，再核对旧项的改动或退出。每个独立命题一行。无变化传 []。'}})
}

// This only resolves a jointly reviewed restatement of a retained judgment.
// Do not rewrite a stance, merge two keys, or infer a denial from doubt.
function denialPredicates(value,finding,cited=false){
  const name=value?.target
  if(!name||!methods.includes(value.method)||value.method!==finding?.method)return false
  const positive=value.stance==='否认'&&finding.stance==='相信' ? value.conclusion :
    value.stance==='相信'&&finding.stance==='否认' ? finding.claim : null
  if(!positive?.startsWith(name+'是'))return false
  const predicate=positive.slice(name.length+1)
  if(!/^(?!不|否|没|无|非|未|说|指|可能|也许)[\p{L}\p{N}·]{1,32}$/u.test(predicate))return false
  const negative=value.stance==='否认'?finding.claim:value.conclusion
  if(negative?.startsWith(name+'不是'))return [predicate,negative.slice(name.length+2)]
  // A categorical rejection of a quality can be compared at the exact
  // citation only. Never turn modal language about events into a denial.
  if(cited&&negative?.startsWith(name+'不可能是'))return [predicate,negative.slice(name.length+4),true]
  return false
}

// Same predicate with a different personal suffix can be considered only
// against the identical quote in the same current edition. This can offer
// a retained reference for review. It never merges, edits or creates items.
export function citedDenial(value,finding,proof){
  const pair=denialPredicates(value,finding,true)
  const e=finding?.evidence
  if(!pair||!e?.quote||!e.chapter||!e.paragraph||!proof?.some(p=>
    p.chapter===e.chapter&&p.paragraph===e.paragraph&&p.quote===e.quote))return false
  const [a,b,modal]=pair
  if(!modal&&a===b)return true
  const quality=/^([\p{Script=Han}]{2,8}?)(者|之人|的人|的)$/u
  const left=quality.exec(a),right=quality.exec(b)
  if(!left||!right||left[1]!==right[1]||!e.quote.includes(left[1]))return false
  const form=[left[2],right[2]].sort().join('/')
  return form==='的/的人'||!modal&&form==='之人/者'
}

export function matchingDenial(value,finding){
  const pair=denialPredicates(value,finding)
  return Boolean(pair&&pair[0]===pair[1])
}

// Comparison only: keep the quoted text and the approved sentence intact.
// Never remove a qualifier, question mark, actor or action from a claim.
export function beliefWording(text,subject){
  if(!subject||!text?.startsWith(subject))return text
  return subject+text.slice(subject.length).replace(/^已经被/u,'已被').replace(/。$/u,'')
}

// These checks only flag a change in the scope of the proposition. They
// never infer that an order was (or was not) issued, or that a condition held.
// Strong indicators of issuing an order. A courier, a signal pistol and
// putting down a badge are not directives. Weak nouns can corroborate a
// verb in the other wording, but do not trigger this check on their own.
const issuing=/下令(?!牌|箭)|发令(?!枪|器|台|旗)|勒令|下旨|吩咐|(?:下达|发出|发布)(?:了|过|的)?(?:命令|指令)/u
const directive=/命令|指令(?!集)|授意|传令(?!兵|官|使|旗)|口谕|旨意|令其|奉.{1,12}之命/u
const mentionsOrder=text=>issuing.test(text)||directive.test(text)
export function differentAct(value,claim){
  const old=value?.conclusion
  return !!old&&!!claim&&(issuing.test(old)&&!mentionsOrder(claim)||issuing.test(claim)&&!mentionsOrder(old))
}

// An action and the reported reason for it may share one speaker, quote
// and stance. Preserve explicit scan roles. For old rows use only a clear
// motive or a bare passive assertion, never derive an act from a reason.
export function reportFocus(text,target){
  if(!target||!text?.startsWith(target))return
  const clause=text.slice(target.length).replace(/。$/u,'')
  if(/是因为|是由于|是出于|为了|为[^，。]{1,20}而|缘于|原因是|理由是|目的是/u.test(clause))return 'reason'
  if(/^是被[\p{L}\p{N}·]{2,40}的$/u.test(clause)&&!/因|为|目的|动机|只要|条件|如果|缘故/u.test(clause))return 'action'
}

export function separateReport(value,finding){
  if(value?.method!=='转述'||finding?.method!=='转述'||!value.target||!finding.claim||
     value.conclusion===finding.claim)return
  const why=/(?:原因|理由|缘由|动机|目的|用意)$|为何|为什么/u.test(value.topic)
  const old=reportFocus(value.conclusion,value.target)??(why?'reason':undefined)
  const next=finding.focus??reportFocus(finding.claim,value.target)
  if((old==='action'&&next==='reason')||(old==='reason'&&next==='action'))
    return '行为与当事人说明的缘由须分别核对，不能用一项代替另一项'
}

export function hasOrderBasis(value,quotes){
  return issuing.test(value?.conclusion)&&quotes.some(mentionsOrder)
}

// A counterexample to the intended result does not retract an order that
// was separately attested. A denial, a revoked or forged instruction, or
// a challenge to the original source still goes to the independent reader.
export function withdrawalIssue(value,earlier,quotes){
  if(!hasOrderBasis(value,earlier))return
  const authority=/手令|调令|诏书|旨意|口令|谕旨|敕令|吩咐|指示|授命|伪造|假传|冒名|杜撰|捏造|伪证|误传|误听|撤回|撤销|作废|矫诏|下达|签发/u
  if(!quotes.some(q=>mentionsOrder(q)||authority.test(q)))
    return '旧依据单独提及指令。执行结果不同不足以撤下指令，请另核该命令或其消息来源'
}

export function beliefScopeIssue(value,quotes){
  if(!value?.topic||!value.conclusion)return
  if(differentAct(value,value.topic))return '指令和执行结果是不同问题，不能用其中一项改写另一项'
  if(!quotes.length)return
  if(issuing.test(value.conclusion)&&value.method==='推断'&&!quotes.some(mentionsOrder))
    return '推断涉及下令，所引内容未明确指令，请另核依据，不能仅凭结果反推'
  // A reported condition with a matching consequence warrants review if
  // that consequence is stated unconditionally. Be conservative when the
  // same words have separate support elsewhere in this citation.
  if(value.method!=='转述'||quotes.length!==1)return
  const end=value.conclusion.replace(/[。！？!?]$/u,'').match(/[\p{Script=Han}]{2}$/u)?.[0]
  if(!end)return
  const [quote]=quotes
  const claim=value.conclusion.replace(value.target??'','')
  for(const m of quote.matchAll(/(只要|只有|唯有|除非)([^，,。！？；\n]{1,60}?)([，,]|才|就)([^，,。！？；\n]+)/gu)){
    const [,marker,condition,link,result]=m
    if((marker==='只有'||marker==='唯有')&&link!=='才'&&!/[才方]/u.test(result))continue
    if(!result.includes(end)||quote.replace(m[0],'').includes(end))continue
    if(/如果|倘若|只要|只有|唯有|除非|前提|条件|情况下|若/u.test(claim)||
       [...condition.replace(/没有|已经|可以|能够/gu,' ').matchAll(/(?=(\p{Script=Han}{2}))/gu)].some(([,part])=>claim.includes(part)))continue
    return '引文给结果附加了条件，须保留适用条件或另引独立证据'
  }
}

export function claimIssue(text,subject){
  if(typeof text!=='string'||!text.startsWith(subject)||text.length<=subject.length)
    return '请用「'+subject+'」作开头和主语，可含当事人对该对象明说的处置缘由或条件，不收只谈第三方的态度与动机'
  if(/^是被.{1,16}(?:下令(?!牌|箭)|下旨|勒令).{1,18}的[。]?$/.test(text.slice(subject.length)))
    return '请分清下令与执行。只登记命令时用“甲是乙下令护送的对象”这样的表述；结果另列并独立举证'
  if(/[，,；;、\n。！？!?]/u.test(text.replace(/[。！？!?]$/u,'')))
    return '一行只能写一个短判断，请拆开多个分句，把直接感知与对过程、原因的推断分列'
}

export function beliefProposal(input,target,prior){
  if(!Array.isArray(input?.changes)||input.changes.length>24)throw Error('认知事项需逐行提交，最多 24 行')
  const heading=target.title+'对'+target.subject+'的认知'
  if(!input.changes.length)return {beat:heading,changes:[]}
  const evidence=[],errors=[],keys=new Set()
  const operations=input.changes.map((row,i)=>{
    if(!row||typeof row!=='object')throw Error('第 '+(i+1)+' 行需要命题对象')
    const {key,topic,op,evidence:proof,conclusion,stance,reason}=row
    const method=normalizeMethod(row.method)
    const add=msg=>errors.push((key||'第 '+(i+1)+' 行')+' — '+msg)
    if(keys.has(key))add('同一个 key 只能有一项操作')
    keys.add(key)
    const old=prior?.entries.find(e=>e.key===key)
    if(op==='create'&&old)add('key 已被其他登记占用。请对照旧值，命题不同时另取 key')
    if(op!=='create'&&(!old||topic!==old.structured.topic))add('key 与原主题不匹配，不得换题。新命题使用 create 并另取 key')
    if(Object.keys(row).some(k=>!['op','key','topic','evidence','conclusion','method','stance','reason'].includes(k)))add('仅同一层命题行，不要传嵌套 operations 或其他字段')
    if(!proof||typeof proof.quote!=='string'||!proof.quote.trim()||proof.quote.length>300||
       !Number.isSafeInteger(proof.chapter)||!Number.isSafeInteger(proof.paragraph)||
       Object.keys(proof).sort().join()!=='chapter,paragraph,quote'){
      add('需要一份含 chapter、paragraph、quote 的 evidence')
      return
    }
    // Several distinct judgments can be supported by the exact same passage.
    const seen=evidence.findIndex(e=>e.chapter===proof.chapter&&e.paragraph===proof.paragraph&&e.quote===proof.quote)
    const sources=[seen<0?evidence.push(proof):seen+1]
    const attrs={op,key,sources,...reason&&{reason}}
    if(op==='retire'||op==='support'){
      if(op==='retire'&&(typeof reason!=='string'||!reason.trim()))add('退出须说明 reason')
      if(conclusion||method||stance)add('退出或佐证不能同时改变判断')
      return attrs
    }
    if(!['create','update'].includes(op))add('无效操作')
    if(op==='create'&&(typeof topic!=='string'||!topic.trim()||topic.length>48))add('新主题需要 1–48 字')
    const issue=claimIssue(conclusion,target.subject)
    if(issue)add(issue)
    if(!methods.includes(method))add('method 从 '+methods.join('、')+' 中选一项')
    if(!stances.includes(stance))add('stance 从 '+stances.join('、')+' 中选一项')
    return {...attrs,...op==='create'&&{facet:'knowledge'},structured:{target:target.subject,topic,conclusion,stance,method}}
  })
  if(errors.length)throw Error('请修正后重交完整的命题行。\n'+errors.join('\n'))
  // There is no separate narrative slot where an assertion can be mentioned
  // without being registered and reviewed. The summary names a real row.
  const first=operations.find(op=>op.structured)?.structured.conclusion
  return {beat:first||heading,changes:[{operations,evidence}]}
}

export const beliefFormHint='仅交 changes 数组，无单独摘要。先登记旧档缺少的关键事实，再处理旧项。每条新增用 create、新 key、topic、conclusion、stance、method、evidence。更新用 update，原 key 和 topic 逐字沿用。退出只传 retire、原 key、原 topic、reason、evidence。evidence 是单个 {chapter,paragraph,quote}，quote 取一个段落内最短的充分原句片段。不要嵌套 operations 或 sources。'

export function beliefInstruction({title,subject}){
  return '持有人是「'+title+'」，只核对关于「'+subject+'」本人的命题。辨认持有人当下能看见的现象，用亲见。从现象推知的其他时间或地点的事情另列为推断。对象本人遭遇了什么、是谁对他做了什么、事情怎样发生，若各自影响持有人的判断则分开登记。对象作为受事者也属于本人。已知对象收到某项判定与认同判定内容，是两件事。未指明作出判定的人或机构时，不得补写。直接针对对象的处置缘由或适用条件可以单列。只谈第三方自身的动机、态度或无关言行时不收。误放在这里的旧项可退出，不能借旧 key 改成新主题。每个判断必须直接以「'+subject+'」为主语开头，一条短句，不含逗号，不写持有人前缀。'
}

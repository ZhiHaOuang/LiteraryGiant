import {objectSchema} from './contracts.js'

// Only the focused, named belief task uses this form. All other registrations
// retain the general operations contract, including custom fields and proofs.
export const beliefForm=target=>Boolean(target?.subject&&target.title&&target.module==='core@2.state')
export const methods=['亲见','亲历','听闻','转述','推断','回忆','未知']
export const normalizeMethod=method=>method==='亲闻'?'听闻':method
const str={type:'string',minLength:1}
const locator=objectSchema({chapter:{type:'integer',minimum:1},paragraph:{type:'integer',minimum:1},quote:{...str,maxLength:300}})
const stances=['相信','怀疑','否认','不确定']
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

export function claimIssue(text,subject){
  if(typeof text!=='string'||!text.startsWith(subject)||text.length<=subject.length)
    return '请用「'+subject+'」作开头和主语，只保留关于该对象本人的判断，不收第三方的态度与动机'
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
  return '持有人是「'+title+'」，只核对关于「'+subject+'」本人的命题。辨认持有人当下能看见的现象，用亲见。从现象推知的其他时间或地点的事情另列为推断。只含他人言行、动机、态度或与对象有关的旁支时不收。误放在这里的旧项可退出，不能借旧 key 改成新主题。每个判断必须直接以「'+subject+'」为主语开头，一条短句，不含逗号，不写持有人前缀。'
}

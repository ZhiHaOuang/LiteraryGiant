import {createHash} from 'node:crypto'
import {objectSchema} from './contracts.js'
import {coverageSchema,correctionLimit} from './outline-audit.js'

const string = {type:'string'}, integer = {type:'integer'}
const array = items => ({type:'array',items})
const evidence = objectSchema({chapter:integer,paragraph:integer,quote:string})
const entry = objectSchema({id:string,title:string,section:{enum:['people','plot','world'],type:'string'},
  text:string,basis:{type:'string',enum:['text','inference']},links:array(string),evidence:array(evidence)})
entry.properties.module = {type:'string',description:'新版用 core@2. 加 registration_protocol 类别 id；旧模块见 character_protocol'}
entry.properties.entries = {type:'array',items:{type:'object',additionalProperties:true},description:'完整人物条目集。core@2 模块用 key、facet、structured、sources；facet 为字段 ID，structured 是符合 shape 的单项值。见 registration_protocol。'}
entry.properties.operations = {type:'array',minItems:1,maxItems:24,items:{type:'object',additionalProperties:true},
  description:'core@2 人物优先按事项提交，与 entries 二选一。每项含 op、key、sources。按 registration_protocol.itemProtocol 操作，省略的事项和属性保留。'}
export const proposalSchema = objectSchema({beat:string,changes:array(entry)})
const verdict={decision:{type:'string',enum:['approved','rejected']},reason:{type:'string',minLength:1,maxLength:1000}}
export const reviewSchema = objectSchema({})
reviewSchema.properties={...verdict,coverage:coverageSchema,items:{type:'array',minItems:0,maxItems:576,
  description:'有 review_items 时按所有 ref 逐项独立审查，仅传 items。无编号的旧提议仅传 decision 和 reason。',
  items:objectSchema({ref:string,...verdict})}}
export const summaryModule = 'core@1.summary'

// The coordinator already selected the dossier. Do not ask a member to
// generate its identity again, or let a prose heading act as a rename.
export function itemParameters(action,blind=false){
  if(action==='review'){
    const items=reviewSchema.properties.items
    return objectSchema(blind
      ?{items:{...items,description:'逐项审查每个 r 编号。无变更填 []，仍须填写 coverage。'},coverage:coverageSchema}
      :{items})
  }
  const refs={type:'array',minItems:1,maxItems:8,uniqueItems:true,items:{type:'integer',minimum:1}}
  const operation=objectSchema({op:{type:'string',enum:['create','update','extend','support','suspend','retire']},
    key:{type:'string',description:'稳定的英文事项标识。同一项在一个模块中只操作一次。'},sources:refs})
  Object.assign(operation.properties,{
    facet:{type:'string',description:'仅 create 使用，取登记字段 id。'},
    structured:{description:'新增的登记值或需改变的成员。未写的属性全部继续生效。删除失效的可选属性须明确填写 null。'},
    field_sources:{type:'object',additionalProperties:refs,description:'多个成员且 sources 多于一条时，逐个成员指定引文编号数组。仅需一处依据时用单元素 sources。'},
    scope:string,nature:string,event_id:string,target_id:string,
    reason:{type:'string',description:'操作简述，仅暂停或结束时必填。'},resume:{type:'boolean'},review_group:string
  })
  const change=objectSchema({operations:{...array(operation),minItems:1,maxItems:24},evidence:array(evidence)})
  Object.assign(change.properties,{basis:entry.properties.basis,links:entry.properties.links})
  return objectSchema({beat:{type:'string',maxLength:200},changes:{...array(change),maxItems:1,
    description:'只提交本模块的 operations 和 evidence。无变化时 changes 为空数组。档案信息由宿主绑定。'}})
}

// Some providers send an extra top-level verdict alongside the required
// item list. It can never override a dissenting decision or fill a missing ref.
export function reviewInput(input){
  if(!Array.isArray(input?.items)||!Object.hasOwn(input,'decision'))return input
  if(Object.keys(input).sort().join()!=='decision,items'||!input.items.length||
     !input.items.every(item=>item?.decision===input.decision))
    throw Error('逐项审查只提交 items 数组，请移除顶层 decision 和 reason，保留每项原判断')
  return {items:input.items}
}

export function outlineProtocols(outline,source){
  const target=source.outline_target
  const registration_protocol=structuredClone(outline.registration?.())
  if(registration_protocol){
    if(target)registration_protocol.categories=registration_protocol.categories.filter(c=>'core@2.'+c.id===target.module)
    if(target?.subject)for(const group of registration_protocol.categories)group.fields=group.fields.filter(f=>f.kind==='belief')
    // UI examples are illustrations, not evidence for the current book.
    for(const group of registration_protocol.categories)for(const field of group.fields){
      delete field.example
      delete field.additionalExamples
    }
  }
  return {registration_protocol,...!target&&{character_protocol:outline.characterProtocol()}}
}

function checkTarget(source,id,module){
  const target=source.outline_target
  if(target&&(target.id!==id||target.module!==module))throw Error('该档案不在本次人物登记范围内')
}

function inScope(source,item) {
  if (!item) return
  if (!item.evidence.every(e=>source.chapters.some(ch=>ch.document_id===e.document_id && ch.version_id===e.version_id))) {
    throw Error('该档案引用本任务范围外的原文，请重新选择包含原依据的章节')
  }
}

export function priorKey(id,module=summaryModule) {
  return module===summaryModule?id:id+'/'+module
}

export function priorSummary(outline,source,id,module=summaryModule) {
  checkTarget(source,id,module)
  if (module!==summaryModule && !outline.characterProtocol().groups.some(group=>group.module===module) && !outline.registration?.().categories.some(c=>'core@2.'+c.id===module)) throw Error('不支持的 Main 模块')
  const [prior] = outline.history(source.path,{id,module,limit:1})
  inScope(source,prior?.item)
  return prior ? {revision:prior.revision,item:prior.item} : {revision:0,item:null}
}

// Report independent scope and citation errors together. A model should not
// have to spend one correction round per bad key to see the rest of a batch.
function checkTargetedOperations(operations,prior,subject,group){
  const errors=[]
  for(const op of operations){
    const issues=[]
    if(subject){
      const old=prior?.entries.find(e=>e.key===op.key)
      if(old&&op.structured?.topic!==undefined&&op.structured.topic!==old.structured.topic)
        issues.push('不能替换原主题「'+old.structured.topic+'」，不同命题用 create 和新 key，区分亲见与推断')
      const facet=op.op==='create'?op.facet:old?.facet
      if((old&&old.structured?.target!==subject)||!group?.fields.some(f=>f.id===facet&&f.kind==='belief')||
          (op.structured?.target??old?.structured?.target)!==subject)
        issues.push('只处理对「'+subject+'」本人的认知，排除其他对象，勿改名')
    }
    const fields=op.structured&&typeof op.structured==='object'&&!Array.isArray(op.structured)?Object.keys(op.structured):[]
    if(op.sources.length>1&&fields.length>1){
      const missing=fields.filter(k=>op.structured[k]!==null&&!Object.hasOwn(op.field_sources??{},k))
      if(missing.length)issues.push('field_sources 缺少逐属性引文编号数组（'+missing.join('、')+'）')
    }
    if(op.field_sources&&Object.keys(op.field_sources).some(k=>!fields.includes(k)))
      issues.push('field_sources 只能指向本次提交的 structured 成员，清除可选属性须显式提交 null')
    if(issues.length)errors.push(op.key+' — '+issues.join('。'))
  }
  if(errors.length)throw Error('请逐项修正，保留完整 evidence。\n'+errors.join('\n'))
}

function targetedChange(outline,source,task,input){
  const {id,module,subject,title:boundTitle}=source.outline_target
  checkTarget(source,input.id??id,input.module??module)
  const seen=task.outline_priors?.[priorKey(id,module)]
  if(seen===undefined)throw Error('请先用 lg_outline_prior 读取拟更新的档案')
  const prior=priorSummary(outline,source,id,module)
  if(prior.revision!==seen)throw Error('Main 版本已变化，请重新比较')
  if(!Array.isArray(input.operations)||!input.operations.length)throw Error('定向人物登记须使用 operations 分项提出变更。没有变动时只交空数组 changes:[]')
  if(input.operations.some(op=>!op||typeof op!=='object'||!Array.isArray(op.sources)))
    throw Error('每个操作都需要 op、key 和 sources 编号数组')
  const group=subject&&outline.registration().categories.find(c=>'core@2.'+c.id===module)
  checkTargetedOperations(input.operations,prior.item,subject,group)
  // Routing fields are already bound to the version this member saw.
  // Never synthesize a judgment, a structured value, a citation or a key.
  const title=prior.item?.title??boundTitle??input.title
  if(!title)throw Error('首次登记需要人物 title')
  if(boundTitle&&boundTitle!==title||input.title!==undefined&&input.title!==title)
    throw Error('定向登记不能更改人物名称，请省略 title')
  return {id,module,title,section:'people',links:[],basis:'inference',text:title+' · 分项登记',...input}
}

export function proposeSummary(outline,books,source,task,input) {
  if (!Array.isArray(input.changes) || input.changes.length>24) throw Error('一次最多更新 24 个模块')
  if(source.outline_target&&!input.changes.length){
    const {id,module}=source.outline_target
    if(priorSummary(outline,source,id,module).revision!==task.outline_priors?.[priorKey(id,module)])
      throw Error('无变化也须先读取本次 Main 版本')
  }
  // Team source IDs use a serialized-object digest. Outline binds evidence to raw UTF-8 manuscript bytes.
  const hashes = books.readState(source.path,db=>{
    const query=db.prepare('SELECT content FROM document_versions WHERE id=? AND document_id=?')
    return new Map(source.chapters.map(ch=>{
      const row=query.get(ch.version_id,ch.document_id)
      if (!row) throw Error('原文版本不可用')
      return [ch.version_id,createHash('sha256').update(row.content).digest('hex')]
    }))
  })
  const changes=input.changes.map(raw=>{
    const item=source.outline_target?targetedChange(outline,source,task,raw):raw
    const module=item.module??summaryModule, key=priorKey(item.id,module)
    checkTarget(source,item.id,module)
    if(!Array.isArray(item.evidence)||!item.evidence.length)
      throw Error('每个模块需要 evidence 原文数组，每条含 chapter、paragraph 和逐字 quote。没有变动时只交空数组 changes:[]')
    if (!Object.hasOwn(task.outline_priors??{},key)) throw Error('请先用 lg_outline_prior 读取拟更新的每个档案')
    return {...item,expected_revision:task.outline_priors[key],module,evidence:item.evidence.map(e=>{
      const ch=source.chapters.find(ch=>ch.number===e.chapter)
      if (!ch || !Number.isSafeInteger(e.paragraph) || !ch.paragraphs[e.paragraph-1]?.includes(e.quote)) throw Error('引文与所选章节或段落不符，请逐字核对第 '+e.chapter+' 章第 '+e.paragraph+' 段')
      return {document_id:ch.document_id,version_id:ch.version_id,sha256:hashes.get(ch.version_id),paragraph:e.paragraph,quote:e.quote}
    })}
  })
  return outline.propose(source.path,{schema:'lg.outline.change.v1',book_id:source.book_id,beat:input.beat,changes},task.child)
}

export function reviewTarget(outline,store,source,task) {
  const proposal=store.task(task.inputs[0])
  if (proposal.owner!==task.owner || proposal.source_id!==task.source_id || proposal.child===task.child ||
      proposal.status!=='completed' || proposal.outline_action!=='propose') throw Error('需要同一主会话和来源的独立提议')
  if(source.outline_target&&proposal.artifact?.status==='no_change'){
    const {id,module}=source.outline_target
    const prior=priorSummary(outline,source,id,module)
    if(prior.revision!==proposal.outline_priors?.[priorKey(id,module)])throw Error('无变更判断所依据的版本已变化')
    return {status:'no_change',review_items:[],changes:prior.item?[{before:prior.item,after:prior.item}]:[]}
  }
  if(!proposal.artifact?.token)throw Error('需要同一主会话和来源的独立提议')
  const diff=outline.inspect(source.path,proposal.artifact.token)
  if (diff.actor!==proposal.child || diff.book_id!==source.book_id) throw Error('提议身份或作品不符')
  for(const {before,after} of diff.changes){
    checkTarget(source,after.id,after.module)
    inScope(source,before);inScope(source,after)
  }
  return diff
}

// A revision starts in a new child, using the same frozen source. Already
// approved siblings must be committed first so a repair sees their real values.
export function repairTarget(outline,store,source,task){
  const review=store.task(task.inputs[0])
  if(!source.outline_target||review.owner!==task.owner||review.source_id!==task.source_id||
      review.status!=='completed'||!review.artifact?.gaps||
      review.child===task.child||!review.audit_scan)throw Error('需要同一来源的独立复核记录与待修事项')
  if(task.belief_sync&&review.belief_sync&&review.outline_action==='discover'){
    const {id,module}=source.outline_target
    const revision=review.audit_scan.revision
    if(priorSummary(outline,source,id,module).revision!==revision)throw Error('查漏后 Main 版本已变化，请重新比较')
    return {round:0,revision,gaps:review.artifact.gaps}
  }
  if(review.outline_action!=='review')throw Error('需要独立审查任务')
  const round=(review.outline_round??0)+1
  if(round>correctionLimit)throw Error('复核仍有分歧，请交作者判断')
  const diff=reviewTarget(outline,store,source,review)
  if(diff.token&&(diff.reviewer!==review.child||diff.token!==review.artifact.token||!['committed','rejected'].includes(diff.status)))
    throw Error('请先提交上轮已获准的独立事项')
  const {id,module}=source.outline_target
  const revision=review.audit_scan.revision+(diff.status==='committed'?1:0)
  if(priorSummary(outline,source,id,module).revision!==revision)throw Error('复核后 Main 版本已变化，请重新比较')
  return {round,revision,gaps:review.artifact.gaps}
}

export function taskTools(task) {
  if(task?.belief_sync)return task.outline_action==='propose'?['lg_outline_propose']:
    task.outline_action==='review'?['lg_outline_scan','lg_outline_review']:['lg_outline_scan']
  if (task?.outline_action==='propose') return ['lg_chat_progress','lg_team_context','lg_outline_prior','lg_outline_propose']
  if (task?.outline_action==='review') return ['lg_chat_progress','lg_team_context',...task.outline_blind?['lg_outline_scan']:[],'lg_outline_review']
  return ['lg_chat_progress','lg_team_context','lg_'+task.role+'_submit']
}


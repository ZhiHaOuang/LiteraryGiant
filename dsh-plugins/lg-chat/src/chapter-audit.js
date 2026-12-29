import {auditPoints,coversPoints,proofSchema} from './audit-points.js'
import {createHash} from 'node:crypto'
import {reviewResults} from './evidence-review.js'
import {eventBody} from './planning-drift.js'
import {checkedConflicts,distinctConflicts,sameConflict,attributionFor,sameAttribution} from './story-continuity.js'
import {crossChapterChecks} from './cross-chapter-logic.js'
import {isProjected} from './plot-synopsis.js'
import {chapterNumber} from './planning-contract.js'

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const cardsOf=board=>board.beats.flatMap(b=>b.chapters)
const identity=({number,title,note})=>hash([number,title,note])
const plain=({number,title,note})=>({number,title,note})
const indices=work=>(work.candidate?.basis?.checks??[]).map((_,i)=>i+1)

// The public board legitimately advances when answering a question. Bind
// reuse to the private manuscript, original selection, versioned evidence,
// plot boundaries and prior decisions instead of the board revision alone.
function basisKey(work,board){
  const {task_id,source,basis,artifact}=work.candidate
  return hash([task_id,source,basis,artifact,work.contract,work.authorAnswer,work.planning?.brief,
    work.outline,work.anchors,board.goal,board.beats.map(({id,title,goal,storyRefs,chapters,synopsisOrigin})=>
      [id,title,goal,storyRefs,synopsisOrigin,chapters.map(c=>[c.id,c.number])])])
}

// A conflict can cite additional cards in prose even when coverage.links
// omitted them. These references can only expand the read and review sets.
function citedCards(reason,rows){
  const refs=new Set()
  const number=/[\d零〇一二两三四五六七八九十百千]{1,8}/gu
  for(const block of (reason??'').matchAll(/(?:第\s*)?[\d零〇一二两三四五六七八九十百千]{1,8}(?:\s*章?\s*[、和及—–~～至到-]\s*第?\s*[\d零〇一二两三四五六七八九十百千]{1,8})*\s*章/gu)){
    let last
    for(const match of block[0].matchAll(number)){
      const n=chapterNumber(match[0])
      if(last&&/[—–~～至到-]/u.test(block[0].slice(last.end,match.index))){
        for(const row of rows)if(row.number>last.n&&row.number<n)refs.add(row.number)
      }
      refs.add(n)
      last={n,end:match.index+match[0].length}
    }
  }
  return refs
}

function intactReceipt(work,board,rows){
  const audit=work.audit
  if(!board||!audit||!work.candidate?.source?.fingerprint||!work.candidate?.task_id)return
  const {seal,...prior}=audit
  const decisions=work.decisions??[]
  if(prior.version!==1||seal!==hash(prior)||prior.basis!==basisKey(work,board)||
    prior.decisions!==hash(decisions.slice(0,prior.count))||decisions.length<=prior.count||
    board.beats.some(b=>!isProjected(b)))return
  const answers=decisions.slice(prior.count)
  const known=new Set(prior.issues.map(f=>f.version))
  if(answers.some(d=>!d.versions?.length||d.versions.some(v=>!known.has(v))))return
  const allowed=new Set(answers.filter(d=>d.answer==='保留原安排').flatMap(d=>d.changes.flatMap(c=>c.affected??[c.chapter])))
  const changed=rows.filter((c,i)=>identity(c)!==prior.hashes[i]).map(c=>c.number)
  if(changed.some(n=>!allowed.has(n)))return
  return {prior,answers,changed}
}

export function auditScope(work){
  const board=work.pending.board,rows=board?cardsOf(board):work.staged.rows,all=rows.map(c=>c.number)
  const full={mode:'full',numbers:all,questions:indices(work)}
  const receipt=intactReceipt(work,board,rows)
  if(!receipt)return full
  const {prior,answers,changed}=receipt

  // Retain scope for every open conflict, not just the most recent click.
  // Check the two seams, declared long-range links and both ends of moves.
  const direct=new Set([...changed,...prior.issues.flatMap(f=>[f.earlier,f.chapter,...f.affected??[]])].filter(n=>all.includes(n)))
  if(!direct.size)return full
  const affected=new Set(direct)
  for(const answer of answers)for(const f of answer.changes){
    for(const n of citedCards(f.reason,rows))affected.add(n)
  }
  for(const n of direct){affected.add(n-1);affected.add(n+1)}
  for(const row of prior.coverage)for(const other of row.links??[]){
    if(direct.has(row.chapter))affected.add(other)
    if(direct.has(other))affected.add(row.chapter)
  }
  // A bridge can disappear without changing either endpoint, even if
  // neither endpoint linked back to that card in the previous review.
  const knownChecks=new Set(prior.crossChecks)
  for(const point of crossChapterChecks(rows)){
    const {earlier,chapter}=point
    if(knownChecks.has(hash(point))&&!direct.has(earlier)&&!direct.has(chapter))continue
    affected.add(chapter)
    if(earlier)affected.add(earlier)
  }
  const numbers=all.filter(n=>affected.has(n))
  if(numbers.length===all.length)return full
  const questions=indices(work).filter(i=>!prior.evidence.some(e=>e.index===i))
  return {mode:'delta',numbers,changed,questions}
}

export function auditSchema(scope,id,conflicts,work){
  const numbers=scope.numbers
  const schema={type:'object',additionalProperties:false,required:['candidateId'],properties:{
    candidateId:{type:'string',enum:[id]},conflicts
  }}
  if(!numbers.length){
    if(scope.sourceOnly)delete schema.properties.conflicts
    return schema
  }
  schema.required.push('coverage')
  schema.properties.coverage={type:'array',minItems:numbers.length,maxItems:numbers.length,items:{
      type:'object',additionalProperties:false,required:['chapter','passage','check'],properties:{
        chapter:{type:'integer',enum:numbers},
        passage:{type:'string',minLength:2,maxLength:120,description:'本章事件中的一段连续原句，建议 6—16 字'},
        check:{type:'string',minLength:2,maxLength:160,description:'这张卡的依据、因果承接或具体疑点，简短一句'},
        links:{type:'array',maxItems:12,items:{type:'integer'},description:'因果上直接关联的其他章卡号，包括跨情节的远章'}
      }}}
  if(work){
    const fields=schema.properties.coverage.items.properties
    const cards=work.pending.board?cardsOf(work.pending.board):work.staged.rows
    fields.links.items.enum=cards.map(c=>c.number)
    const sources=[...sourceNumbers(work)].filter(n=>!fields.links.items.enum.includes(n))
    if(sources.length)fields.sourceLinks={type:'array',maxItems:12,items:{type:'integer',enum:sources},
      description:'可选。正文或人物史章号只放此处，仅作定位，不能代替引文或证据审查。'}
  }
  if(work&&auditPoints(work,work.pending.board?cardsOf(work.pending.board):work.staged.rows).some(p=>numbers.includes(p.chapter)))
    schema.properties.coverage.items.properties.proofs=proofSchema
  return schema
}

export function auditInstruction(scope){
  const confirmed=scope.mode==='delta'?'对 draft.confirmed 中的章卡仍写 check，在 links 中列出 earlier。已确认的原疑点无需重报，新问题另报。':''
  if(scope.sourceOnly)return '仅补上轮不合格的原文核实题。沿用 candidateId，仅提交 verification.evidenceReview，按原编号逐题补齐，不要重交 coverage 或改动章卡。'
  if(scope.repair)return confirmed+'只补上轮不合格的核对项，沿用 candidateId。仅提交工具声明的字段，不重交其他章或已核引文，既有疑点保留。可在 conflicts 增补带双方原句的新疑点。'+
    (scope.numbers.length?'coverage 按 draft.chapters 顺序每章一项 {chapter,passage,check,links?,sourceLinks?}，passage 逐字摘取 note 中的事件短句，check 写核对结论。':'')
  const action=scope.mode==='delta'?
    '上次已逐章核对。只重新核对 draft.chapters 中的变动、衔接与依赖章。draft.context 是其余已核章卡，仍须逐一检查本次变动对所有远章的影响，有矛盾也要报告。':
    '逐章核对全部章卡。'
  return action+confirmed+' 逐段核对 draft.plots 中的成稿梗概与段内事件，outline 是原先意图，检查事件错段、缺少前因和人物条件。'+
    '只调用一次 lg_chat_update，提交 revision 和 verification:{candidateId,coverage,conflicts?}。coverage 按 draft.chapters 顺序每章一项 {chapter,passage,check,links?,sourceLinks?}，passage 逐字截取本章 note 的短句，check 简述实际核对结果，links 只填直接关联的其他拟卡章号，原文定位放 sourceLinks。勿重写章卡。'
}

// Card dependencies affect which neighbours must be rechecked. A frozen
// manuscript pointer is only a locator, never an answer or a dependency.
function sourceNumbers(work){
  const basis=work.candidate?.basis
  const numbers=new Set()
  for(const c of basis?.chapters??[])if(c.version_id!=null&&c.paragraphs?.length)numbers.add(c.number)
  for(const h of basis?.characterHistory??[])for(const e of h.evidence??[]){
    if(e.document_id!=null&&e.version_id!=null&&e.paragraph>0&&e.quote)numbers.add(e.chapter)
  }
  return numbers
}

function separateLinks(row,all,sources){
  const {links=[],sourceLinks=[]}=row
  if(!Array.isArray(links)||!Array.isArray(sourceLinks)||links.length+sourceLinks.length>12)return
  const prose=n=>Number.isSafeInteger(n)&&n>0&&sources.has(n)&&!all.has(n)
  if(!sourceLinks.every(prose))return
  const cards=new Set(),locations=new Set(sourceLinks)
  for(const n of links){
    if(prose(n))locations.add(n)
    else if(all.has(n)&&n!==row.chapter)cards.add(n)
    else return
  }
  return {...cards.size?{links:[...cards]}:{},...locations.size?{sourceLinks:[...locations]}:{}}
}

function validatedRows(input,rows,numbers,sources){
  if(!Array.isArray(input)||input.length!==numbers.length)throw Error('coverage 只核对指定章卡，每章提交一次原句和核对结果。')
  const all=new Map(rows.map(c=>[c.number,c.note]))
  return numbers.map((chapter,i)=>{
    const row=input[i],passage=row?.passage?.trim?.(),check=row?.check?.trim?.()
    const refs=row&&separateLinks(row,all,sources)
    if(row?.chapter!==chapter||!passage||passage.length<2||passage.length>120||!eventBody(all.get(chapter)).includes(passage)||
      !check||check.length<2||check.length>160||!refs||
      Object.keys(row).some(k=>!['chapter','passage','check','links','sourceLinks','proofs'].includes(k)))
      throw Error('coverage 第 '+(i+1)+' 项须按顺序核对第 '+chapter+' 章，引用 note 中的连续事件原句。links 仅填其他已拟章号。')
    return {chapter,passage,check,...row.proofs?.length?{proofs:row.proofs}:{},...refs}
  })
}

// A source answer can describe the edited candidate itself. Treat any
// reference to the new range, proposed cards or a revision as dependent.
function sourceOnly(question,target){
  if(!question||!target||/(?:章卡|草稿|草案|候选|选案|本案|改写|改动|修正|纠偏|本版|拟卡|续写|新稿|新方案|情节规划)/u.test(question))return false
  for(const m of question.matchAll(/([\d零〇一二两三四五六七八九十百千]+)\s*章/gu)){
    const n=chapterNumber(m[1])
    if(!n||n>=target.from)return false
  }
  return true
}

const question=f=>hash([f.kind,f.earlier,f.chapter,f.expected,f.proposal,f.reason])
function granted(work,scope){
  if(!scope?.changed)return []
  const {count,issues,resolved=[]}=work.audit
  return work.decisions.flatMap((d,index)=>d.answer!=='按此调整继续'?[]:(d.changes??[]).flatMap((f,i)=>{
    const candidates=index<count?resolved:issues
    const issue=candidates.find(item=>item.attribution&&item.version===d.versions?.[i]&&item.question===question(f))
    if(!issue||scope.changed.some(n=>n>=issue.earlier&&n<=issue.chapter||issue.references.includes(n)))return []
    return [{issue,f}]
  }))
}

// The board may be fully in scope even when the receipt is intact. Keep
// the full audit in that case, but do not request a duplicate author vote.
export function settledAttributions(work,board){
  const rows=cardsOf(board)
  const grantedIssues=granted(work,intactReceipt(work,board,rows))
  if(!grantedIssues.length)return ()=>false
  const checks=crossChapterChecks(rows)
  return f=>{
    const point=attributionFor(f,rows,checks)
    if(!point)return false
    const id=hash(point)
    const cited=[...citedCards(f.reason,rows)].filter(n=>n!==f.earlier&&n!==f.chapter)
    return grantedIssues.some(({issue,f:old})=>issue.attribution===id&&
      cited.every(n=>citedCards(old.reason,rows).has(n))&&(issue.question===question(f)||sameAttribution(old,f,point)))
  }
}

// A vote covers only a named, uniquely cited claim on the sealed draft.
// Keep checking both cards. Reopen the point if any cited dependency or
// any intervening scene changed, even with unchanged endpoint quotations.
function activePoints(work,scope,rows){
  const points=auditPoints(work,rows)
  if(scope.mode!=='delta')return points
  const reusable=new Set(granted(work,scope).map(({issue})=>issue.attribution))
  if(!reusable.size)return points
  for(const point of points){
    const {index,...check}=point
    if(reusable.has(hash(check)))point.confirmed=true
  }
  return points
}

// Only answers with a validated direct quote are reusable.
// Keep their original question numbers. A partial or unverified answer
// never becomes sufficient just because the cards have been repaired.
export function checkAudit(work,verification){
  const scope=auditScope(work),rows=cardsOf(work.pending.board)
  const prior=scope.mode==='delta'?work.audit:null
  const changed=validatedRows(verification.coverage,rows,scope.numbers,sourceNumbers(work))
  const points=activePoints(work,scope,rows)
  if(changed.some(c=>!coversPoints(points,c,rows,verification.conflicts)))
    throw Error('缺少具体审读依据。请在 links 中保留所需早章卡号，逐项补 proofs 原句或双引 conflicts。')
  const coverage=rows.map(c=>changed.find(r=>r.chapter===c.number)??prior?.coverage.find(r=>r.chapter===c.number))
  if(coverage.some(c=>!c))throw Error('缺少逐章复核，请重新核对。')
  const supplied=verification.evidenceReview??[]
  if(!Array.isArray(supplied)||supplied.length!==scope.questions.length||
    scope.questions.some(i=>supplied.filter(e=>e?.index===i).length!==1))
    throw Error('仅可按本次指定核实题的原编号提交 evidenceReview。')
  const evidenceReview=[...prior?.evidence??[],...supplied]
  const results=reviewResults({...work,evidenceReview})
  const evidence=evidenceReview.filter(r=>results?.[r.index-1]?.verdict==='supported'&&
    sourceOnly(results[r.index-1].question,work.contract.cards))
  return {scope,coverage,evidenceReview,evidence}
}

export function auditReceipt(work,validated,findings){
  const board=work.pending.board,decisions=work.decisions??[]
  const rows=cardsOf(board),checks=crossChapterChecks(rows)
  const linked=({chapter,earlier})=>{
    const endpoint=n=>n===chapter||n===earlier
    return validated.coverage.flatMap(r=>endpoint(r.chapter)?r.links??[]:r.links?.some(endpoint)?[r.chapter]:[])
  }
  const issues=findings.map(f=>{
    const {version,chapter,earlier,affected}=f
    const issue={version,chapter,earlier,affected}
    const hit=attributionFor(f,rows,checks)
    if(!hit)return issue
    return {...issue,attribution:hash(hit),question:question(f),references:[...new Set([...linked(f),...citedCards(f.reason,rows)])]}
  })
  // Starting a fresh receipt for an unrelated question must not erase
  // previous votes. Carry only unchanged point hashes, never proof text.
  const crossChecks=checks.map(hash)
  const resolved=work.audit?granted(work,intactReceipt(work,board,rows)).flatMap(({issue})=>{
    if(!crossChecks.includes(issue.attribution)||issues.some(f=>f.attribution===issue.attribution))return []
    return [{...issue,references:[...new Set([...issue.references,...linked(issue)])]}]
  }):[]
  const prior={version:1,basis:basisKey(work,board),decisions:hash(decisions),count:decisions.length,
    crossChecks,
    hashes:rows.map(identity),issues,...resolved.length?{resolved}:{},
    coverage:validated.coverage,evidence:validated.evidence}
  return {...prior,seal:hash(prior)}
}

export function auditDraft(work,result){
  const scope=requestedAudit(work)
  const rows=cardsOf(work.pending.board)
  result.draft.chapters=rows.filter(c=>scope.numbers.includes(c.number)).map(plain)
  const points=activePoints(work,scope,rows).filter(c=>scope.numbers.includes(c.chapter))
  const confirmed=points.filter(p=>p.confirmed).map(({chapter,earlier,index})=>({chapter,earlier,index}))
  if(confirmed.length)result.draft.confirmed=confirmed
  const crossChecks=points.filter(p=>!p.confirmed)
  if(crossChecks.length)result.draft.crossChecks=crossChecks
  if(scope.repair&&work.pending.proof.returns?.length)
    result.draft.returnedChecks=work.pending.proof.returns
  if(scope.mode==='delta'||scope.repair){
    result.draft.context=rows.filter(c=>!scope.numbers.includes(c.number)).map(plain)
    result.draft.changed=scope.changed
    result.draft.verifiedEvidence=[...scope.mode==='delta'?work.audit.evidence:[],...scope.repair?work.pending.proof.answers:[]]
    result.basis={...result.basis,checks:(result.basis.checks??[]).flatMap((c,i)=>scope.questions.includes(i+1)?[{...c,index:i+1}]:[])}
  }
  return scope
}

// These are serialisation choices, not evidence filters. Send every record
// (including time, provenance and approval), chapter and author instruction.
// Do not ask the model to reconcile duplicate copies of the same evidence.
export function compactPlanningPacket(result){
  const {basis,artifact}=result
  if(!basis)return
  if(basis.records?.length){
    const columns=[...new Set(basis.records.flatMap(r=>Object.keys(r)))]
    const rows=basis.records.map(r=>columns.map(k=>r[k]??null))
    result.basis={...basis,records:{columns,rows}}
  }
  if(artifact){
    const {evidence,alternatives,constraints,...rest}=artifact
    const cited=basis.checks?.flatMap(c=>c.citations)??[]
    const exact=evidence?.every(e=>cited.some(c=>hash(e)===hash(c)))
    const same=hash([constraints])===hash([basis.previous?.constraints])
    result.artifact={...rest,...!exact?{evidence}:{},...!same?{constraints}:{},alternatives}
  }
  if(result.outline&&hash(result.outline)===hash(result.sections??null))delete result.sections
  delete result.steps
  delete result.outcome
}

// Writing a rejected card and reviewing its effects are separate steps.
// Only the repair sees a smaller neighbourhood. The audit still reads all
// other cards and recomputes all deterministic checks against the whole book.
export function repairContext(work,rows){
  const chosen=work.edit.numbers
  const relevant=new Set(chosen.flatMap(n=>[n-1,n,n+1]))
  for(const d of work.decisions??[])for(const f of d.changes){
    if(chosen.includes(f.chapter)||f.affected?.some(n=>chosen.includes(n))){
      for(const n of [f.earlier,f.actualFrom,f.chapter,...f.affected??[],...citedCards(f.reason,rows)])relevant.add(n)
    }
  }
  for(const r of work.audit?.coverage??[]){
    if(chosen.includes(r.chapter))for(const n of r.links??[])relevant.add(n)
    if(r.links?.some(n=>chosen.includes(n)))relevant.add(r.chapter)
  }
  return rows.filter(r=>relevant.has(r.number)).map(plain)
}

// A transcription error is not a new draft. Keep valid entries only for
// this exact version. Reassemble and validate the entire answer before any
// authority to reuse it, report a conflict, or write cards can be granted.
function proofKey(work,scope,{coverage,answers,conflicts,returns}){
  const {id,revision,board}=work.pending
  return hash([id,revision,scope,basisKey(work,board),board,work.decisions,coverage,answers,conflicts,...returns?[returns]:[]])
}

export function requestedAudit(work){
  const scope=auditScope(work),proof=work.pending.proof
  if(!proof||proof.key!==proofKey(work,scope,proof))return scope
  const numbers=scope.numbers.filter(n=>!proof.coverage.some(r=>r.chapter===n))
  const questions=scope.questions.filter(n=>!proof.answers.some(r=>r.index===n))
  const independent=!numbers.length&&questions.every(n=>sourceOnly(work.contract.checks[n-1],work.contract.cards))
  return {...scope,repair:true,numbers,questions,sourceOnly:independent}
}

// The previous attempt is input to a second reading, never proof. Only
// echo locatable text on the sealed board, not a rejected free-form claim.
function returnChecks(points,item,rows,conflicts){
  const {chapter,proofs}=item
  if(!Array.isArray(proofs))return []
  return points.filter(p=>p.chapter===chapter).flatMap(point=>{
    const {index}=point
    const same=proofs.filter(q=>q?.index===index)
    if(same.length!==1||coversPoints([point],{...item,proofs:same},rows,conflicts))return []
    const [{chapter:at,passage}]=same
    const card=rows.find(r=>r.number===at)
    const body=card&&eventBody(card.note)
    const cite=typeof passage==='string'&&passage.trim().length>=3&&passage.length<=240&&
      at<=chapter&&body?.includes(passage)
    const reason=!cite?'缺少可定位的本章或早章事件原句':
      at<chapter&&!item.links?.includes(at)?'缺少所引早章的 links':
      point.kind!=='attribution'?'引文未通过原判断的校验，请核对上下文、指代和状态变化':
      at===chapter&&body.indexOf(passage)+passage.length>body.indexOf(point.passage)?
      '引文包含判断或落在判断之后，不能用结论证明获知经过':
      '未验证从消息来源到当事人收悉的完整路径，可能是表达省略。请重读交接双方与时间'
    return [{chapter,index,...cite?{at,passage}:{},reason}]
  })
}

export function completeAudit(work,input){
  const {pending}=work
  const scope=auditScope(work),attempt=requestedAudit(work)
  if(input.candidateId!==pending.id)throw Error('候选版本已变化。')
  const prev=attempt.repair?pending.proof:null
  const supplied=input.evidenceReview??[],items=input.coverage??[]
  const rows=cardsOf(pending.board)
  if(!Array.isArray(items)||items.length!==attempt.numbers.length||
    items.some((c,i)=>c?.chapter!==attempt.numbers[i]))throw Error('coverage 只核对本次指定章卡，每章按顺序提交一次。')
  if(!Array.isArray(supplied)||supplied.length!==attempt.questions.length||
    attempt.questions.some(i=>supplied.filter(e=>e?.index===i).length!==1))
    throw Error('请按原编号逐项提交本次指定的核实题，不能覆盖已核结果。')
  if(attempt.sourceOnly&&input.conflicts!==undefined)throw Error('补引只能提交本次的原文核实题。')
  const notes=[],questions=[]
  const added=checkedConflicts(input.conflicts,rows,undefined,work.candidate.basis?.chapters,work.candidate.basis?.characterHistory,notes,questions)
  const conflicts=distinctConflicts([...prev?.conflicts??[],...added],rows)
  if(conflicts.length>6)throw Error('本版新增核对疑点合计最多 6 项。')
  // Preserve optional reading notes through a retry or a vote on this
  // exact draft. They cannot satisfy a proof, consume an issue or grant edits.
  function rememberNotes(){
    const saved=pending.reportNotes
    if(!notes.length&&!saved)return
    const draft=hash([basisKey(work,pending.board),rows.map(identity)])
    const version=hash([pending.id,pending.revision])
    const previous=saved&&(saved.version===version||scope.mode==='delta')&&
      saved.key===hash([draft,saved.version,saved.items])?saved.items:[]
    const items=distinctConflicts([...previous,...notes],rows)
      .filter(n=>!conflicts.some(c=>sameConflict(n,c,rows))).slice(0,6)
    if(!items.length){delete pending.reportNotes;return}
    pending.reportNotes={key:hash([draft,version,items]),version,items}
    return items
  }
  // Keep the model's words separate from adjudicated conflicts. Never
  // carry these across an edit, a new source version or a new candidate.
  const questionKey=hash([pending.id,pending.revision,basisKey(work,pending.board),rows.map(identity)])
  const saved=pending.readingQuestions
  const previous=saved?.key===questionKey?saved.items:[]
  const open=distinctConflicts([...previous,...questions],rows)
    .filter(q=>!conflicts.some(c=>sameConflict(q,c,rows))).slice(0,6)
  if(open.length)pending.readingQuestions={key:questionKey,items:open}
  else delete pending.readingQuestions
  const coverage=[...prev?.coverage??[]],returns=[]
  const points=activePoints(work,scope,rows),sources=sourceNumbers(work),all=new Set(rows.map(c=>c.number))
  for(const item of items){
    if(!separateLinks(item,all,sources))continue
    if(!coversPoints(points,item,rows,conflicts)){
      returns.push(...returnChecks(points,item,rows,conflicts))
      continue
    }
    const body=eventBody(rows.find(c=>c.number===item.chapter).note)
    if(typeof item.passage==='string'&&!body.includes(item.passage.trim()))continue
    coverage.push(...validatedRows([item],rows,[item.chapter],sources))
  }
  // A correction to an early chapter arrives after already accepted later
  // entries. Keep the proof and deferred author question in reading order.
  coverage.sort((a,b)=>a.chapter-b.chapter)
  const combined=[...prev?.answers??[],...supplied]
  const results=reviewResults({...work,evidenceReview:combined})
  const answers=combined.filter(e=>results?.[e.index-1]?.verdict!=='unreviewed')
  if(coverage.length<scope.numbers.length||answers.length<scope.questions.length){
    const partial={coverage,answers,conflicts,...returns.length?{returns}:{}}
    pending.proof={key:proofKey(work,scope,partial),...partial}
    const {numbers,questions}=requestedAudit(work)
    // A fully quoted card conflict already needs an author decision and
    // another review. Pass only the validated subset to that checkpoint.
    // If the conflict is already settled the retry is still mandatory.
    const deferred=!numbers.length&&conflicts.length?{
      conflicts,audited:checkAudit(work,{coverage,evidenceReview:combined,conflicts})
    }:undefined
    rememberNotes()
    return {retry:{numbers,questions},deferred}
  }
  const complete={candidateId:pending.id,coverage,
    evidenceReview:combined,conflicts}
  const audited=checkAudit(work,complete)
  const reportNotes=rememberNotes()
  if(reportNotes)audited.reportNotes=reportNotes
  if(open.length)audited.readingQuestions=open
  return {audited,complete}
}

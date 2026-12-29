import {isDeepStrictEqual} from 'node:util'
import {readScenes} from './manuscript.js'
import {hash} from './contracts.js'
import {prepareSource} from './context.js'
import {runRoutedMember} from './chapter-review.js'
import {skillSnapshot} from './skill-proof.js'
import {resolveSkill} from './skill-scope.js'
import {includesBelief} from './belief-scope.js'
import {beliefCitations,syncItems} from './outline-sync.js'
import {targetEvidence} from './outline-prior.js'
import {checkSelection,previousJudgments,priorChapters,wholeBookFocus} from './outline-lookup.js'
import {previewOutcome} from './outline-request.js'
import {chapterIndex} from './outline-locator.js'

const distinct=values=>[...new Set(values)].sort((a,b)=>a-b)
const maxWindows=6,windowSize=8

// One performance per window can otherwise erase an earlier milestone
// before it ever receives a review. Keep the same two remaining windows,
// but prefer a break in the character's appearances over an arbitrary cut.
// A gap is only a reading boundary, never evidence of a change in the story.
function skillWindowEnd(selection,anchors,todo,index){
  if(!index||index+2>maxWindows||todo.length<=windowSize||todo.length>=2*windowSize||
    !selection.outline_target?.skill||!/(?:变化|转变|演变|历程|前后|进展|成长)/u.test(selection.brief)||
    anchors.some(n=>n>=todo[0]))return windowSize
  const hits=new Set(selection.co_chapters)
  const min=Math.max(todo.length-windowSize,Math.floor(todo.length/3))
  let end=windowSize,gap=1
  for(let i=min;i<=todo.length-min;i++){
    const distance=todo[i]-todo[i-1]
    if(distance<=1||distance<gap||!todo.slice(0,i).some(n=>hits.has(n))||!todo.slice(i).some(n=>hits.has(n)))continue
    if(distance>gap||Math.abs(i-todo.length/2)<Math.abs(end-todo.length/2)){
      end=i
      gap=distance
    }
  }
  return end
}

// Establish an initial standpoint before processing later evidence. An existing
// Main is never rolled back to the earliest chapter for the sake of a timeline.
export function selectWindow(selection,anchors,todo,first,index=0){
  const next=todo.slice(0,first?windowSize:skillWindowEnd(selection,anchors,todo,index))
  if(!first)return next
  if(!anchors.length){
    const earliest=selection.first_close??selection.co_chapters[0]
    return next.filter(n=>!earliest||n<=earliest)
  }
  // Recheck an established dossier through its latest source together,
  // then read the subsequent developments. Don't lose a window of coverage
  // or split a short reading that already fits.
  const boundary=next.indexOf(anchors.at(-1))+1
  if(selection.outline_target?.subject&&todo.length>next.length&&boundary&&todo.length-boundary<=windowSize*(maxWindows-1))
    return next.slice(0,boundary)
  return next
}

function freezeWindow(books,selection,source_id,prior,todo,windows,commit){
  const index=windows.length
  const anchors=priorChapters(books,selection,prior?.item)
  const focus=wholeBookFocus(selection)
  const evidence=targetEvidence(prior?.item,focus)
  const next=selectWindow(selection,anchors,todo,index===0&&(!prior||commit)&&todo[0]===selection.positions[0],index)
  // Only dialogue already read in this run can disambiguate a later
  // recheck. Never infer permission from an old citation or a saved cursor.
  const heard=commit&&selection.outline_target.subject?windows.flatMap(w=>w.read):[]
  const dialogue_chapters=anchors.filter(n=>heard.includes(n))
  while(next.length){
    const through_chapter=next.length===todo.length?selection.through_chapter:Math.max(anchors.at(-1)??0,next.at(-1))
    try{
      const source=prepareSource(books,selection.path,{
        brief:selection.brief,chapters:next,through_chapter,outline_target:selection.outline_target
      },{...selection.author_request,selection_id:source_id,window:index,...focus&&{focus_prior:true},...dialogue_chapters.length&&{dialogue_chapters},
        ...selection.holder_scope&&{holder_alias:selection.holder_scope.alias},
        ...selection.holder_scope?.conflicts&&{holder_conflicts:selection.holder_scope.conflicts.filter(p=>next.includes(p.chapter))},
        revisited:anchors.filter(n=>!next.includes(n))},undefined,evidence)
      return {source,next}
    }catch(e){
      if(!e.message.includes('上下文超过')||next.length===1)throw e
      next.pop()
    }
  }
  throw Error('未找到可核对的新章节')
}

function snapshot(source,head){
  if(source.outline_target.skill)return skillSnapshot(source,head?.item)
  return (head?.item.entries??[]).filter(e=>includesBelief(source,e)&&!e.suspended)
    .map(e=>({key:e.key,...e.structured,evidence:beliefCitations(source,head.item,e)}))
}

// An author checkpoint is not a completed sweep. Give the coordinator
// final dispositions for its own writes, without publishing unrelated rows
// or treating a disputed old value as a newly verified belief.
function partialHead(windows,current,skill){
  const latest=new Map(),stored=new Map(current.map(e=>[e.key,e]))
  const held=new Set()
  for(const w of windows){
    for(const r of w.written)latest.set(r.key,r)
    for(const {key} of w.gaps?.previous??[])if(stored.has(key))held.add(key)
  }
  for(const [key,row] of latest){
    const expected=row.op==='retire'?undefined:{key,...row.value,
      ...skill?{fieldEvidence:row.fieldEvidence,...row.useEvidence&&{useEvidence:row.useEvidence}}:{evidence:row.evidence}}
    if(!isDeepStrictEqual(expected,stored.get(key)))throw Error('停止前的写入与最终回读不符，不能推算在档数')
  }
  for(const w of windows)w.written=w.written.map(row=>({...row,
    at_head:latest.get(row.key)!==row?'superseded':row.op==='retire'?'retired':held.has(row.key)?'disputed':'stored'}))
  const review_fields=skill&&windows.flatMap(w=>(w.gaps?.previous??[]).flatMap(({key,member})=>{
    const value=stored.get(key)?.[member]
    return value==null?[]:[{key,member,stamp:hash([key,member,value])}]
  }))
  return {stored_count:stored.size,review_keys:[...held],...review_fields?.length&&{review_fields}}
}

// Pass the character's findings and locators to the parent, not every other
// assertion in the same paragraph. The full excerpt stays on the audit record.
function discoveries(task,brief){
  const quote=/引文|摘录|原句|原话|逐字|原文证据|引用原文/u.test(brief)
  return task.audit_scan.findings.map(({claim,method,stance,evidence,member,clear})=>({
    claim,method,...stance&&{stance},...member&&{member},...clear&&{clear},chapter:evidence.chapter,paragraph:evidence.paragraph,
    ...quote&&{quote:evidence.quote}
  }))
}

// Recheck the prefix in one bounded query only on explicit continuation.
// An in-place edit can keep both a version ID and a name match unchanged.
const appendDigest=(digest,chapterHash)=>hash([digest,chapterHash])
function checkedDigest(books,selection,offset){
  return books.readState(selection.path,db=>{
    const rows=[...chapterIndex(db,selection.through_chapter).chapters.values()]
    const digests=[]
    const versions=selection.positions.slice(0,offset).map((n,i)=>{
      const row=rows[n-1]
      if(!row.scenes)return row.version
      digests[i]=readScenes(db,row.scenes).sha256
      return null
    })
    const query=db.prepare('SELECT p.key AS i,v.content FROM json_each(?) p JOIN document_versions v ON v.id=p.value')
    for(const {i,content} of query.iterate(JSON.stringify(versions)))digests[i]=hash(content)
    return digests.reduce(appendDigest,'')
  })
}

// A new author message always gets a fresh permission check. A continuation
// may reuse coverage only, never a former approval, draft or unread result.
function continuation(books,selection,commit,revision,tasks){
  const {path,book_id,edition,positions,co_chapters,unavailable,through_chapter,outline_target}=selection
  const request=selection.brief.replace(/^(?:请帮我|请|帮我|麻烦你)\s*/u,'')
  const brief=request.replace(/^(?:继续|接着)[，,\s]*(?=梳理|核对|核实|分析|整理|检查|更新|登记|把|将)/u,'')
  const scope=hash({path,book_id,edition,positions,co_chapters,unavailable,through_chapter,outline_target,commit,brief,
    ...selection.holder_scope&&{holder_scope:selection.holder_scope},
    ...selection.author_request.reading_basis&&{basis:selection.author_request.reading_basis}})
  const start={scope,offset:0,digest:''}
  if(request===brief)return start
  const index=tasks.findLastIndex(t=>t.series_receipt)
  const {series_receipt:r,series_cursor:c}=tasks[index]??{}
  if(!c||c.scope!==scope||r.issue||r.status!=='partial'||r.revision!==revision||
    c.last!==tasks.at(-1).id||tasks.slice(index).some(t=>t.status!=='completed'))return start
  const offset=positions.length-r.coverage.pending_count
  if(!Number.isSafeInteger(offset)||offset<=0||offset>=positions.length||
    offset!==(r.coverage.previously_checked_count??0)+r.coverage.checked_count)return start
  if(c.digest!==checkedDigest(books,selection,offset))throw Error('上次核对的正文已变化，请从头核实')
  return {scope,offset,digest:c.digest}
}

function reviewedTerminal(store,review){
  if(review.gaps||!['written','no_change'].includes(review.status))return
  if(!review.rounds.length)return review.status==='no_change'&&review.empty_check
  for(const r of review.rounds){
    const proposal=store.task(r.proposal),check=store.task(r.review)
    if(!proposal.child||!check.child||proposal.child===check.child||r.rejected?.length||!Array.isArray(r.approved)||
      r.approved.some(ref=>!r.written.some(w=>w.ref===ref))||
      !r.approved.length&&proposal.artifact?.status!=='no_change')return
  }
  return review.rounds.at(-1).review
}

export async function syncSelection(runtime,args){
  const {ctx,agent,books,source:selection,outline,signal,route,active,store}=runtime
  const {source_id,commit_approved}=args
  const {id,module,subject,skill}=selection.outline_target
  const reading=selection.author_request.reading_basis==='chapter_text'
  const head=()=>reading?undefined:outline.history(selection.path,{id,module,limit:1})[0]
  const revision=row=>reading?outline.headRevision(selection.path,{id,module}):row?.revision??0
  const recheck=()=>checkSelection(books,selection.path,agent,selection,commit_approved,()=>outline)
  recheck()
  if(reading&&(commit_approved||selection.author_request.allowed))throw Error('限章原文回看不能用于登记')
  const member=selection.author_request.skill_member,only=selection.author_request.belief_item
  if(commit_approved&&member&&!resolveSkill(head()?.item,skill))
    throw Error('这项技能尚未登记。单独修改属性只适用于已有技能，本次未写入。')
  const runId=hash({book:selection.book_id,turn:selection.author_request.message_id,
    ...selection.holder_scope&&{holder_scope:selection.holder_scope},
    id,module,subject,...only&&{only},...skill&&{skill},...member&&{member},...reading&&{basis:'chapter_text'},edition:selection.edition,positions:selection.positions,commit_approved}).slice(0,28)
  const tasks=store.tasks(agent.id)
  const saved=tasks.find(t=>t.series_id===runId)?.series_receipt
  if(saved){
    if(!reading&&revision(head())!==saved.revision)throw Error('上次核对后档案已变化，请重新定位')
    return saved
  }
  const initial_revision=revision(head())
  let expected=initial_revision
  const verifiedHead=()=>{
    const row=head()
    if(revision(row)!==expected)throw Error('阅读期间档案被其他任务更新，须按当前版本重新核实')
    priorChapters(books,selection,row?.item)
    return row
  }
  const {scope,offset,digest}=continuation(books,selection,commit_approved,reading?undefined:initial_revision,tasks)
  let checkedDigestSoFar=digest
  let pending=selection.positions.slice(offset),firstTask,issue,lastSource,awaitingReview
  const windows=[],terminals=[],empty=[],sceneChecks=[]
  async function read(source_id,operation,previous){
    if(previous)route.readingOf=previous.id
    try{
      const task=await runRoutedMember(ctx,agent,{assignment:{
        role:'analysis',source_id,operation,objective:selection.brief,outline_action:'discover',inputs:[]
      }},signal,route,active,store)
      const checked=store.task(task.id)
      if(checked.status!=='completed'||!Array.isArray(checked.audit_scan?.findings))
        throw Error('只读核对未交回有效结果')
      if(previous&&(!checked.child||!previous.child||checked.child===previous.child||
        previous.source_id!==source_id||checked.source_id!==source_id||checked.reading_check!==previous.id))
        throw Error('只读结果缺少独立复核')
      return checked
    }finally{if(previous)delete route.readingOf}
  }
  while(pending.length&&windows.length<maxWindows){
    signal.throwIfAborted()
    try{
      if(windows.length)recheck()
      const {source,next}=freezeWindow(books,selection,source_id,verifiedHead(),pending,windows,commit_approved)
      const key=store.source(agent.id,source)
      const operation='series-'+runId+'-'+windows.length
      const part={read:next}
      lastSource=source
      if(commit_approved){
        const review=await syncItems({...runtime,source},{source_id:key,operation,commit_approved})
        firstTask??=review.discovery
        if(review.initial_revision!==expected)throw Error('提议前档案版本已变化')
        expected+=review.rounds.filter(r=>r.written.length>0).length
        if(review.revision!==expected)throw Error('审查版本与本轮提交次数不符')
        Object.assign(part,{status:review.status,revision:review.revision,...review.empty_check&&{double_checked:true},
          written:review.rounds.flatMap(r=>r.written),...review.gaps&&{gaps:review.gaps}})
        const history=review.rounds.flatMap(r=>r.basis_history??[])
        if(history.length)part.basis_history=history
        const leads=review.rounds.flatMap(r=>r.basis_leads??[])
        if(leads.length)part.basis_leads=leads
        // Keep scene layout checks on the host, outside the model receipt.
        // A reordered sibling can move a quote without editing its own scene.
        if(subject&&review.gaps?.findings?.length)for(const c of source.chapters){
          if(c.scenes&&next.includes(c.number)&&review.gaps.findings.some(f=>f.evidence?.chapter===c.number)){
            const parts=c.scenes.map(s=>[s.document_id,s.version_id,s.sha256])
            sceneChecks.push([windows.length,c.number,hash([c.number,c.document_id,c.version_id,parts])])
          }
        }
        windows.push(part)
        // Leave disputed observations on this window. A distinct subsequent
        // belief still gets its own proposal, review and evidence. Never move
        // past a stale Main value, a shared skill, or an interrupted review.
        const isolated=subject&&review.status==='author'&&review.gaps?.findings?.length&&
          review.gaps.previous?.length===0
        if(!isolated&&(review.gaps||!['written','no_change'].includes(review.status))){
          awaitingReview=review.gaps?.previous?.length||
            review.status==='interrupted'&&part.written.length
          issue=review.message??'仍有待独立核实的事项，停止后续登记'
          break
        }
        terminals.push(reviewedTerminal(store,review))
      }else{
        // An informational question must not create a proposal or an approval.
        const task=await read(key,operation)
        firstTask??=task.id
        let checked=task
        if(task.audit_scan.findings.length){
          checked=await read(key,operation+'-check',task)
          terminals.push(checked.id)
        }else empty.push({key,operation,task,part})
        Object.assign(part,{status:'read_only',findings:discoveries(checked,selection.brief)})
        windows.push(part)
      }
      for(const chapter of source.chapters)if(!chapter.evidence_only)
        checkedDigestSoFar=appendDigest(checkedDigestSoFar,chapter.sha256)
      pending=pending.slice(next.length)
    }catch(error){
      signal.throwIfAborted()
      issue=error.message.split('。上次未通过的数据：')[0]
      break
    }
  }
  // Only a full page with more to read needs independently checked empty
  // windows. Reuse their frozen source, with no hint of the first outcome.
  if(empty.length&&!issue&&pending.length&&windows.length===maxWindows){
    for(const {part} of empty)part.status='unverified'
    try{
      const remaining=store.requestLimit===null?null:store.requestSnapshot?.(agent.id)?.budget?.remaining
      if(remaining!=null&&remaining<empty.length)throw Error('剩余额度不足以复核空窗口')
      for(const {key,operation,task,part} of empty){
        signal.throwIfAborted()
        recheck();verifiedHead()
        if(!task.child||task.source_id!==key||task.reading_check)throw Error('空窗口缺少独立初读')
        if(store.budgetBlocked?.())throw Error('只读复核额度不足')
        const blind=await read(key,operation+'-blind')
        if(!blind.child||task.child===blind.child||blind.source_id!==key||blind.reading_check)
          throw Error('空窗口缺少同一来源的独立盲核')
        let checked=blind
        if(blind.audit_scan.findings.length){
          if(store.budgetBlocked?.())throw Error('只读复核额度不足')
          checked=await read(key,operation+'-blind-check',blind)
          if(checked.child===task.child)throw Error('补充发现缺少独立复核')
        }
        Object.assign(part,{status:'read_only',double_checked:true,findings:discoveries(checked,selection.brief)})
        terminals.push(checked.id)
      }
    }catch(error){
      signal.throwIfAborted()
      issue=error.message.split('。上次未通过的数据：')[0]
    }
  }
  // Never expose a concurrent writer's values (possibly from later chapters)
  // in a response for the previous reading horizon, even on the last window.
  let current,partial
  try{
    recheck()
    const last=verifiedHead()
    if(!issue&&!reading)current=snapshot(lastSource,last)
    else if(awaitingReview){
      // Even when every change was turned down the current dossier may
      // contain the disputed key. A stale or unrelated key cannot mark it.
      const checkpoint=partialHead(windows,snapshot(lastSource,last),skill)
      if(checkpoint.review_keys.length||windows.some(w=>w.written.length))partial=checkpoint
    }
  }catch(error){issue=error.message}
  // An item can be created, revised and withdrawn during one request.
  // Count verified operations separately from the final visible items.
  const writes=windows.flatMap(w=>w.written??[])
  const count=writes.length,operation_counts={}
  for(const {op} of writes)operation_counts[op]=(operation_counts[op]??0)+1
  const disputed=windows.filter(w=>w.gaps||!['written','no_change','read_only'].includes(w.status))
  const reviewChapters=distinct(disputed.flatMap(w=>w.read))
  const openFindings=disputed.flatMap(w=>w.gaps?.findings??[])
  const objections=openFindings.filter(f=>f.unsupported===true).length
  const openPrior=disputed.reduce((n,w)=>n+(w.gaps?.previous.length??0),0)
  const unresolved=openFindings.length+openPrior
  const checked=distinct(windows.filter(w=>!disputed.includes(w)).flatMap(w=>w.read))
  // The last window can be on both sides of a stop before pending advances.
  pending=pending.filter(n=>!reviewChapters.includes(n))
  const status=issue||pending.length||disputed.length?'partial':!commit_approved?'read_only':count?'written':'no_change'
  let previous
  if(status==='no_change'&&subject&&expected>1&&current.length&&!offset&&/变化|转变|演变|历程|前后/u.test(selection.brief)){
    previous=previousJudgments(books,outline,selection,expected,current,checked)
    recheck()
    verifiedHead()
  }
  // Lead with the boundary of a partial result. Long evidence arrays come
  // afterwards, and an interrupted tool may not have returned a final head.
  const progress=status==='partial'?'本轮仅部分完成。命中章中，核完 '+checked.length+' 章，已读但所在窗口待核 '+
    reviewChapters.length+' 章，未核对 '+pending.length+' 章。'+
    (commit_approved?'有回执的写操作 '+count+' 次。':'仅阅读。')+
    (unresolved?'发现待核 '+openFindings.length+' 条（其中独审存疑 '+objections+' 条），旧项待核 '+openPrior+' 条。':'')+
    (partial?'已核对的档案版本中仍在档 '+partial.stored_count+' 项，含待核旧项 '+partial.review_keys.length+' 项。':''):null
  const receipt=previewOutcome(selection.author_request,{status,...progress&&{progress},commit_approved,count,operation_counts,windows,
    ...reading?{reading_basis:'chapter_text'}:{initial_revision,revision:expected},
    ...previous?.length&&{previous},
    coverage:{through_chapter:selection.through_chapter,holder:selection.outline_target.title,
      ...selection.holder_scope&&{holder_qualified:true},
      ...offset&&{previously_checked_count:offset,resumed_after:selection.positions[offset-1]},
      ...only&&{belief_topic:only.topic},...member&&{skill_member:member},named_chapters:selection.positions.length,...skill?{skill}:{subject},...selection.subject_ambiguous&&{subject_ambiguous:true},co_mentions:selection.co_chapters.length,
      checked,checked_count:checked.length,pending:pending.slice(0,32),pending_count:pending.length,
      ...disputed.length&&{review_chapters:reviewChapters,unresolved_count:unresolved,
        finding_count:openFindings.length,contested_count:objections,prior_count:openPrior},
      missing_text:selection.unavailable.slice(0,32),missing_count:selection.unavailable.length},
    ...issue?{issue,...partial&&{partial_head:partial}}:current&&{current,current_count:current.length},
    notice:(only?'范围只含指定题名，其他判断未重新核对。':'')+(member?'本次只核对指定的单个属性，其他属性沿用原档，未重新审查。':'')+(reading?'仅按指定章以内的原文回看，未读取当前档案。不可推断在档情况或加入后续情节。':'')+
      (progress?'请在开头说明本轮仅部分完成，按 progress 分列核对与写入情况。':'')+
      (windows.some(w=>w.basis_leads)?'basis_leads 只标记可能更早相信同一判断的线索。按 key 对照 written，分别说明较早段和后来转述段，勿断言首次知情时间或途径。未另行审定，不计入写入或漏项。':'')+
      (windows.some(w=>w.basis_history)?'basis_history 是同章先推断（inferred 段）后听到说明（reported 段）的经过，不另计为写入，不是两个现值。':'')+
      (offset?'此前已独立核实 '+offset+' 个命中章。本轮接续，旧进度不计入 checked。':'')+
      (selection.holder_scope?'档案所属人物有同名者，已按独有别称定位。共同称呼只用于查章，不能据此认定是同一个人。':'')+
      (selection.subject_ambiguous?'同名对象仅按原文称呼核对，不绑定或合并人物档案。':'')+
      (disputed.length?'review_chapters 是已读但有待核事项的窗口。逐项说明 gaps，不把整章算作未读或通过。pending 仅指尚未核对的章。':'')+
      (openFindings.length?'待核意见可能涉及同一在档事项。独审存疑的发现需区分措辞、途径或证据分歧，不能按意见条数断言漏登事实数。':'')+
      '检索候选共 '+selection.positions.length+' 章（姓名、别称或身份依据），其中仅 '+selection.co_chapters.length+
        ' 章同时命中'+(skill?'能力检索词':'对象名')+'。同章命中不代表同时出场或确有施展，不得把 checked 全称为同现。'+
      '本轮核完 '+checked.length+' 章，仅限 checked 列出的章。through_chapter 是检索上限，不是通读进度。missing_text 是无正文的章位，不计入命中。姓名检索可能漏掉代称。'+
      (skill?(reading?'按属性标明出处，不要用未提及的条件补全限制。':'按属性标明出处，以当前回读值为准。null 是旧值撤销，不表示没有限制。'):'按各项 chapter/paragraph 或 evidence 标明出处。只写持有人的判断，保留 stance 与 method。条件、假设、旁人说法不证明真实动机。')+
      (selection.unavailable.length?'缺正文的章位逐个列为 '+selection.unavailable.slice(0,32).join('、')+
        (selection.unavailable.length>32?' 等 '+selection.unavailable.length+' 章位':'')+'，不要补齐中间数字。':'')+
      (status==='no_change'?'本次没有新增或改写。current 是回读的现有档案，written 为空不等于档案为空。':'')+
      (previous?.length?'previous 是对应 key 的已审旧判断，按档案版本排列，只用来对照变化。不要重新调正文工具或把旧值计入本次写入。':'')+
      (partial?(count?'已回读 '+count+' 次写操作。':'本轮未写入，已回读原档。')+'第 '+expected+' 版仍在档 '+partial.stored_count+' 项，含待核旧项 '+partial.review_keys.length+' 项。written 的 at_head 中，stored 仍在档，disputed 仍待核，superseded 已被后续操作取代，retired 已撤下。用此回执说明变化和待核问题，普通重读不能代替独审。':
        count?(only?'已回读指定判断的 '+count+' 次更新。current_count 只计选中项，不能用它推算整份档案。':
          '已回读 '+count+' 次写操作（含更新与撤下）。现有条目数仅看 current_count，缺少时不要推算。'):'')+
      '只把 written 算作登记，findings 是阅读结果，不能当作已登记的档案。'+
      (issue?'本轮已中止，请按已核实结果及缺口向作者说明，不另行重派。':'')})
  // A partial commit has already advanced the head and changed the next
  // reading window. Retrying the same turn must not rebuild the old operation
  // against a new source. A new author message starts from the current head.
  // A confirmed review stop is also terminal for this author message,
  // even without a commit. Keep it available to local status readers.
  if(firstTask&&(!issue||count>0||partial)&&expected===revision(head())){
    recheck()
    const resumable=!issue&&!disputed.length&&pending.length&&windows.length===maxWindows&&
      terminals.length===windows.length&&terminals.every(Boolean)
    store.update(firstTask,{series_id:runId,series_receipt:receipt,
      ...sceneChecks.length&&{series_scene_checks:sceneChecks},
      ...resumable&&{series_cursor:{scope,last:terminals.at(-1),digest:checkedDigestSoFar}}})
  }
  return receipt
}

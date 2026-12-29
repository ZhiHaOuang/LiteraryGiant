import {characterFindings} from './character-presence.js'
import {clippedAttribution,crossChapterChecks,enumerationFindings} from './cross-chapter-logic.js'
import {manuscriptFindings,manuscriptLine,reportedOnly} from './manuscript-continuity.js'
import {eventBody} from './planning-drift.js'
import {reportNote,contextualReport,sourceTransitionNote} from './report-notes.js'

// Compare actual card text. A possible conflict is a question with two
// sources, never a claim about canon. The repair target is the later card.
const excerpt={type:'string',minLength:1,maxLength:240}
export const conflictsSchema={type:'array',maxItems:6,
  description:'明确的跨章疑点。引两张章卡，或原文段落与新章卡。已解释的变化不列入。',
  items:{type:'object',additionalProperties:false,required:['earlier','prior','chapter','passage','reason'],
    properties:{gap:{type:'string',enum:['knowledge','prerequisite'],description:'明确缺少人物获知渠道或行动前提，需要作者裁定时填写。仅有传闻分歧不填。'},earlier:{type:'integer'},paragraph:{type:'integer',minimum:1,description:'仅当 earlier 是正文来源章时必填其原段号'},prior:excerpt,chapter:{type:'integer'},passage:excerpt,reason:excerpt}}}

export const conflictInstruction='逐项检查旧承诺与新行动、人物认知、物件去向和事件先后。对“仅有、全部、只问”等限定清单跨章逐项比对，先确认是同一场，再核实增减与改口原因。读者所见不能代替人物的获知途径。两线合流或由此断定同一主使时，核实双方能相互印证的共同线索及角色如何取得它。时间相近、名单并列或同一来源不能单独证明因果。发现没有交代的矛盾时，在 conflicts 填 earlier、prior（较早章号、原句）、chapter、passage（后章号、原句）、reason（具体疑点）。按人逐项核对能力、时点、在场与前置条件。按正文区分各类别的适用者、例外、范围与代价，禁止把个别条件推广至全员。即使符合选案也要独立对照原文。此前依据来自 basis.chapters 时另填 paragraph，prior 引对应正文段落原句；早年伤亡或失联可引 basis.characterHistory 中同状态的原句，填原章、段号且两处都引全人名，不以证词作事实。来自较早章卡时不填 paragraph。passage 只引新章卡事件原句。传言、角色所信或档案说法不同不等于实际矛盾。已解释的变更及同义改写不算偏移。'

// Only an already pinned, versioned fact about the same person may support
// a continuity question. Never add these snippets to manuscript question slots.
function priorLine(c,chapters,history){
  if(typeof c.prior!=='string'||typeof c.passage!=='string')return
  if(chapters?.some(ch=>ch.number===c.earlier))return manuscriptLine(chapters,c.earlier,c.paragraph)
  for(const {name,status,evidence} of history){
    if(!name||!['injury','missing','death'].includes(status)||
       !c.prior.includes(name)||!c.passage.includes(name))continue
    const ref=evidence.find(e=>e.kind===status&&e.chapter===c.earlier&&e.paragraph===c.paragraph&&
      e.document_id!=null&&e.version_id!=null&&e.quote.includes(c.prior))
    if(ref)return ref.quote
  }
}

// A chapter pair may contain several independent issues. Keep the original
// validated quotes across retries, allowing a wider excerpt of the same event.
function overlaps(a,b,note){
  if(a===b)return true
  // A full paragraph containing two separate complaints is not a duplicate
  // of every shorter quotation from that paragraph.
  const [long,short]=a.length>=b.length?[a,b]:[b,a]
  if(note&&note.indexOf(short)!==note.lastIndexOf(short))return false
  return long.includes(short)&&!/[。；;！？\n]/u.test(long.trim().replace(/[。；;！？]+$/u,''))
}
export function sameConflict(a,b,rows){
  if(a.earlier!==b.earlier||a.paragraph!==b.paragraph||a.chapter!==b.chapter)return false
  const note=number=>rows.find(c=>c.number===number)?.note
  return overlaps(a.prior??a.expected,b.prior??b.expected,note(a.earlier))&&
    overlaps(a.passage??a.proposal,b.passage??b.proposal,note(a.chapter))
}
// Attribution receipts identify a question, not a dispatch or proof that
// the observer knew about it. A quote spanning another judgment is ambiguous.
const endQuote=text=>text.trim().replace(/[。；;！？]+$/u,'')
const attributionTopic=text=>/(?:获知|得知|知情|确知|认定|断定|确认|锁定|证据|凭据|依据|确据|知晓)/u.test(text)&&
  /(?:主使|幕后|派遣人|委派人|指使者|下令者|谁派|何人派|委派者|派出者|派来的|来路)/u.test(text)
export function attributionFor(f,rows,checks){
  if(f.kind!=='continuity'||!f.proposal||!f.expected)return
  const hits=checks.filter(p=>p.kind==='attribution'&&p.chapter===f.chapter&&f.proposal.includes(p.passage))
  const [p]=hits
  if(hits.length!==1||!p.actor||!p.earlier||p.earlier!==f.earlier||!p.prior||
    !f.expected.includes(p.prior)||!p.passage.includes(p.actor)||!p.passage.includes(p.principal))return
  const unique=(n,s)=>{
    const note=rows.find(c=>c.number===n)?.note
    return note?.includes(s)&&note.indexOf(s)===note.lastIndexOf(s)
  }
  if(!unique(p.earlier,p.prior)||!unique(p.chapter,p.passage))return
  if(sameConflict(f,p,rows))return p
  // A quotation mark after an embedded question mark is part of the
  // order's context. Only earlier context can be added to the later claim.
  const tail=endQuote(f.expected).split(p.prior).at(-1).replace(/[“「『][^”」』]*[”」』]/gu,'')
  if(attributionTopic(f.reason)&&!/[。；;！？\n]/u.test(tail)&&endQuote(f.proposal).endsWith(p.passage))return p
}

export function sameAttribution(a,b,point){
  const nested=(u,v)=>endQuote(u).endsWith(endQuote(v))||endQuote(v).endsWith(endQuote(u))
  return (a.reason===b.reason||a.reason.includes(point.actor)&&b.reason.includes(point.actor))&&
    attributionTopic(a.reason)&&attributionTopic(b.reason)&&
    nested(a.expected,b.expected)&&nested(a.proposal,b.proposal)
}

export function distinctConflicts(items,rows){
  const unique=[]
  for(const item of items)if(!unique.some(prior=>sameConflict(item,prior,rows)))unique.push(item)
  return unique
}

// The application validates both quotations even when a provider bypasses
// JSON schema validation. Never let the model grant itself a broader edit.
export function checkedConflicts(input,rows,range,chapters,history=[],reportNotes,questions){
  if(input===undefined)return []
  if(!Array.isArray(input)||input.length>6)throw Error('跨章疑点限 6 项。')
  const byNumber=new Map(rows.map(c=>[c.number,c.note]))
  let checks
  const notes=[],classified=new Set()
  const accepted=input.flatMap(c=>{
    const source=c?.paragraph!==undefined
    const prior=source?priorLine(c,chapters,history):byNumber.get(c?.earlier)
    const quote=byNumber.get(c?.chapter)
    if(!c||source&&(!Number.isSafeInteger(c.paragraph)||c.paragraph<1)||Object.keys(c).some(k=>!Object.hasOwn(conflictsSchema.items.properties,k))||
       !Number.isSafeInteger(c.earlier)||!Number.isSafeInteger(c.chapter)||c.earlier>=c.chapter||
       (range&&(c.chapter<range.from||c.chapter>range.to))||
       ![c.prior,c.passage,c.reason].every(s=>typeof s==='string'&&s.trim().length>=2&&s.length<=240)||
       !prior?.includes(c.prior)||!source&&!eventBody(prior).includes(c.prior)||!quote?.includes(c.passage)||!eventBody(quote).includes(c.passage))
      throw Error('跨章疑点须按先后引用两张已拟章卡或原文段号及章卡的连续原句，后一章须在当前范围。')
    if(c.gap!==undefined){
      // An explicit referral is an author question, never positive proof.
      // Do not let a fragment stripped of its negation / speaker become a
      // decision. Both spans must be unique, whole clauses on this draft.
      const exact=(body,s)=>{
        const i=body.indexOf(s),j=i+s.length
        const boundary=ch=>!ch||/[，,。；;！？：:\n]/u.test(ch)
        return i>=0&&i===body.lastIndexOf(s)&&boundary(body[i-1])&&(boundary(s.at(-1))||boundary(body[j]))
      }
      if(!['knowledge','prerequisite'].includes(c.gap)||c.reason.trim().length<6)
        throw Error('缺口需标明类型和具体缺失的前提。')
      if(!exact(prior,c.prior)||!exact(quote,c.passage))
        throw Error('请引用两处能唯一定位的完整分句，保留主语、否定与转述者。')
      const {gap,...item}=c
      classified.add(c)
      return [item]
    }
    if(clippedAttribution(prior,c.prior)||clippedAttribution(quote,c.passage))return []
    const context=contextualReport(c,prior,quote)
    if(context||reportedOnly(prior,c.prior)||reportedOnly(quote,c.passage)){
      // An incidental report can share a sentence with a separate order
      // or judgment. Require both independent spans on these exact cards.
      if(source){
        const note=context||reportNotes&&(reportNote(c,prior,quote)||sourceTransitionNote(c,prior,quote))
        if(note){notes.push(note);classified.add(c)}
        return []
      }
      checks??=crossChapterChecks(rows)
      const cites=(text,a,b)=>text.indexOf(a)===text.lastIndexOf(a)&&(a.includes(b)||b.includes(a))
      if(!checks.some(p=>p.kind==='attribution'&&p.earlier===c.earlier&&p.chapter===c.chapter&&
        !p.principal.includes(c.prior)&&c.passage.includes(p.principal)&&c.passage.length>p.principal.length+1&&
        cites(prior,c.prior,p.prior)&&cites(quote,c.passage,p.passage))){
        const note=context||reportNotes&&reportNote(c,prior,quote)
        if(note){notes.push(note);classified.add(c)}
        return []
      }
    }
    classified.add(c)
    return [{...c}]
  })
  // The semantic filters above may withhold an author decision. They
  // cannot erase an independent concern with two validated citations.
  // This channel has no authority to count as coverage, grant edits or
  // create canon. Use only when an audit consumer binds it to a draft.
  if(questions)for(const c of input){
    if(classified.has(c)||notes.some(n=>sameConflict(n,c,rows)))continue
    // No unverified prose or clipped quotations in the author panel.
    const {earlier,paragraph,chapter}=c
    const first=paragraph?priorLine(c,chapters,history):eventBody(byNumber.get(earlier))
    const last=eventBody(byNumber.get(chapter))
    const span=(text,quote)=>{
      const at=text.indexOf(quote)
      if(at<0||at!==text.lastIndexOf(quote))return
      const start=Math.max(...Array.from('。！？\n',ch=>text.lastIndexOf(ch,at-1)))+1
      const end=text.slice(at+quote.length).search(/[。！？\n]/u)
      const value=text.slice(start,end<0?undefined:at+quote.length+end).trim()
      if(value.length<=480&&value.includes(quote.trim()))return value
    }
    const prior=span(first,c.prior),passage=span(last,c.passage)
    if(prior&&passage)questions.push({earlier,...paragraph?{paragraph}:{},prior,chapter,passage})
  }
  reportNotes?.push(...notes)
  return accepted
}

const sentences=note=>note.replace(/【(?:依据|来源|原案|原方案|待核实|边界|复核|备注)】[^【]*/gu,'')
  .split(/[。！？\n]/u).map(s=>s.trim()).filter(Boolean)
const exception=/(?:获(?:得|准)|准许|特许|允许|同意|批准|破例|例外|解除|撤销|放宽|解禁|取消|收回|修改|更改|违背|违反|违抗|背着|偷偷|私自|擅自|违令|破戒|不顾|毁约|打破).{0,12}(?:出|离|外|禁|约|令|诺|行动|限制)|(?:解禁|通行证|特批|临时许可|另获许可|破例放行)/u
const ban=/(?:不许|不准|不得|禁止|不让|不允许|不再让|不能|答应不让?|承诺不让?|保证不让?|不可)([\p{L}·]{0,10}?)(?:离开|走出|出|离)(?:这座|本|小|驻|军)?([镇城营村岛府院堡关港])/u
const negative=/(?:并未|未曾|从未|取消|没有|不再|不必|无需|暂不|不准|不能|不得|如果|假如|原本打算|设想|尚未|并非|拒绝)/u
const pronoun=/^(?:她们|他们|二人|两人|众人|她|他|任何人|任何一个人)?$/u
const away=/(?:前往|赶往|赶赴|潜入|混入|去往|抵达|去了?|到|进入|来到|绕到|踏上).{0,10}(?:外地|远处|哨所|[前新旧岗]哨|边关|敌营|邻镇|邻村|前线|异国|外城|城外|镇外|营外|关外)/u

function released(text,name,place){
  for(const clause of sentences(text)){
    if(!exception.test(clause)||/(?:不|未|没有|拒绝)(?:允许|批准|同意|特许|解禁|撤销)/u.test(clause))continue
    if(clause.includes(name)||clause.includes('解除'+place+'禁')||
       /(?:全员|所有人|一律|全面|全城|全镇|解除禁令|撤销禁令)/u.test(clause))return true
  }
  return false
}

function movement(earlier,later,between){
  const old=earlier.parts.find(s=>ban.test(s))
  if(!old)return
  const m=old.match(ban),place=m[2],who=m[1]
  if(negative.test(old.slice(Math.max(0,m.index-5),m.index)))return
  const direct=new RegExp('(?:走出|出了?|离开|离)(?:这座|本|小|驻|军)?'+place+'|'+place+'外','u')
  const inside=new RegExp(place+'(?:内|里|中)|未出'+place+'|在家|远程|传音|由他人|代为|托人|原地|遥控','u')
  for(const current of later.parts){
    const action=current.match(direct)??current.match(away)
    if(!action||ban.test(current)||inside.test(current)||negative.test(current.slice(Math.max(0,action.index-10),action.index)))continue
    // For a group pronoun require a named participant in the earlier scene,
    // not just the same person giving an order or another unnamed traveller.
    const participant=current.slice(0,action.index).split(/[，,；;]/u)[0].split(/[让派命由令把将请叫]/u).at(-1)
    const named=pronoun.test(who)?participant.slice(0,2):who
    const same=pronoun.test(who)
      ?named.length===2&&earlier.note.includes(named)&&(!who||!old.slice(0,m.index).endsWith(named))
      :current.slice(0,action.index).includes(who)
    if(!same||released(later.note,named,place)||between.some(c=>released(c.note,named,place)))continue
    return {prior:old,passage:current,reason:'前文限制离'+place+'，后文行动可能越界。地点或许可是否已交代？'}
  }
}

const answered=/(?:回信|复信|回函|答复|回复)(?:说|只说|提到|明确|给|了|称|中|道|表示|写道|要求)|(?:已经|已|当日|当场|随即|立即|亲自|当晚|当天|寄出|送出|发出|递出|写好|写了)(?:给[\p{L}·]{1,8}的)?(?:回信|回函|复信|答复|回复)/u
const delayed=/(?:不急着|不急于|还没|尚未|暂不|没有|未曾|迟迟未|仍未|准备|打算|第一次|决定暂缓)(?:给[\p{L}·]{1,8})?(?:答复|回信|回函|复信|回复)/u
const distinct=/(?:另[一有]|又一|第二|第三|两封|再(?:次|回|答)|新(?:的)?(?:一封|来信|问题|消息|条件|请求)|追问|补充|正式答复|前信|上封|口头|并非同一|尚未寄出)/u

function correspondence(earlier,later){
  if(later.number-earlier.number>3)return
  for(const current of later.parts){
    const wait=current.match(delayed)
    if(!wait||distinct.test(later.note))continue
    const actor=current.slice(0,wait.index).split(/[，,；;：:]/u).at(-1).replace(/(?:依旧|仍旧|依然|这次|这时|却|还|仍|也|又)$/u,'')
    if(actor.length<2||actor.length>8)continue
    for(const old of earlier.parts){
      const sent=old.match(answered)
      if(!sent||!old.slice(0,sent.index+1).includes(actor)||distinct.test(old)||
        /(?:收到|接到|等来|读到|等待|见到|拟好|尚未|没有|未曾|拒绝|准备|打算|计划|来日|如果|暂不).{0,6}$/u.test(old.slice(0,sent.index)))continue
      const addressee=current.slice(wait.index+wait[0].length).match(/^([\p{L}·]{2,8})(?:[，,；;：:]|$)/u)?.[1]
      if(addressee&&!earlier.note.includes(addressee))continue
      return {prior:old,passage:current,reason:'前文已回信，后文仍待答复。是否是不同的信件或事项？'}
    }
  }
}

// "X may take the post, on condition Y" is different from X simply
// promising not to leave. Tie the later action to both the person and
// the role/place in that permission. A later success cannot satisfy Y early.
const condition=/(?:条件是|条件为|前提是|前提为|但要先|但必须先|但须先|但得先|不过要先)(?:必须)?(?:先)?([^，,；;。！？]{2,48})/u
const permission=/(?:准许|批准|允许|同意|安排|改成|改为|答应|可以|许可|分派|让|派|交给|交由|只许)/u
const fulfilled=/(?:已|终于|成功|完成|造出|做出|取得|领到|拿到|到手|达标|获准|到齐|办好|备齐|兑现|办妥|修好|过关|送到|生效|签发|通过)/u
const pending=/(?:仍未|尚未|还没|没有|不能|未能|不曾|未曾|没能|还差|未达|未办|未获|未造|未拿|未通过|计划|准备|争取|等到|如果|假如|一旦|试图|打算)/u
function conditionMet(text,person,need){
  return sentences(text).some(line=>{
    if(pending.test(line))return false
    if(/(?:特许|特批|破例|临时获准|越权|违令|擅自|私自|偷偷)/u.test(line)&&line.includes(person))return true
    const object=need.replace(/(?:以后|之后|才能|再说|方可)$/u,'').slice(-4)
    return (line.includes(object)||line.includes(object.slice(-3)))&&fulfilled.test(line)
  })
}

function prerequisite(earlier,later,between){
  for(const prior of earlier.parts){
    const limit=prior.match(condition)
    if(!limit)continue
    const rule=prior.slice(0,limit.index).replace(/[，,；;：:\s]+$/u,'')
    const job=rule.split(/[，,；;：:]/u).at(-1)
    if(!permission.test(rule)||job.length<3)continue
    const key=job.slice(-2)
    if(!/^\p{L}{2}$/u.test(key)||/^(?:行动|计划|工作|任务|条件|离开|出去|回去|的人|这件)$/u.test(key))continue
    for(const passage of later.parts){
      const at=passage.indexOf(key)
      if(at<0)continue
      const start=passage.slice(0,at).split(/[，,；;：:]/u).at(-1)
      const participant=start.match(/^([\p{L}·]{2,8}?)(?:已经|终于|悄悄|首次|正式|此时|就|正|已|又|才|也)?(?:在|到达|抵达|登上|站上|接管|进入|来到|走进|驻守|守在|接替|前往|赴|值守|接手|坐上|带领|带着|负责|赶到|上了|登临|出任|接任|掌管|穿上|走上|站在|出席|加入|参加|执掌|出发去)[\p{L}·]{0,8}$/u)
      const person=participant?.[1]
      if(!person||!earlier.note.includes(person)||negative.test(start)||pending.test(start))continue
      if(conditionMet(later.note.slice(0,later.note.indexOf(passage)+at),person,limit[1])||
          between.some(row=>conditionMet(row.note,person,limit[1])))continue
      return {prior,passage,reason:person+'已在后章行动。前文要求先「'+limit[1]+'」，何时达成或获准例外？'}
    }
  }
}

// Both ends must explicitly claim the same unique, physical original.
// A memory, replica, proposal or an account of how it survived is not a reuse.
const destroyed=/(?:烧光|烧毁|焚毁|销毁|焚尽|烧尽|熔毁|彻底毁掉)了?(?:[^，。；]{0,9}?)唯一(?:一[张件份把本册枚块幅封支只条])?的?([\p{Script=Han}·]{2,9})(?=[，,。；！]|$)/u
const restored=/(?:复原|复制|复刻|抄本|仿制|赝品|调包|掉包|替换|幻觉|幸存|抢救|重制|修复|复写|烧的(?:却|其实|原来)|并未烧|未被烧|没有烧|没烧|回忆|倒叙|当年|梦见|假设|如果|此前|伪造|据说|传闻)/u
function originalUses(sorted){
  const missing=new Map(),results=[]
  let last
  for(const {number,note} of sorted){
    if(last!==number-1)missing.clear()
    last=number
    for(const part of eventBody(note).split(/[。！？；\n]/u)){
      const line=part.trim()
      if(!line||reportedOnly(note,line)||/^(?:写作提醒|作者备注|提示|待核)[：:]/u.test(line))continue
      for(const [item,earlier]of missing){
        if(!line.includes(item))continue
        if(restored.test(line)){missing.delete(item);continue}
        if(earlier.chapter===number||line.length>240||!/(?:原件|原物|真迹|原本)/u.test(line)||
           !/(?:递给|铺开|出示|展开|打开|递出|取出|拿出|取回|交还|翻开|展示|交出)/u.test(line)||
           /(?:不|没|想|若|准备|打算|要求|试图|无法|不能|未能)/u.test(line))continue
        results.push({earlier:earlier.chapter,chapter:number,prior:earlier.line,passage:line,
          reason:'前文写明唯一的「'+item+'」已被销毁，后文再次使用原件。中间如何保全了它？'})
        missing.delete(item)
      }
      const match=line.match(destroyed)
      if(!match||restored.test(line)||line.length>240||/(?:打算|想要|试图|并非|未|没有|避免|阻止|下令|不曾|可能|只要|决定|听说|准备|计划|要求)/u.test(line))continue
      missing.set(match[1],{line,chapter:number})
    }
  }
  return results
}

export function continuityFindings(cards,reported=[],chapters=[],history=[]){
  const sorted=cards.map(c=>{
    const note=eventBody(c.note)
    return {...c,note,parts:sentences(note)}
  }).sort((a,b)=>a.number-b.number)
  const findings=[]
  // A later model review can quote a wider span of an already answered
  // discrepancy. Keep its original evidence key, not a second author vote.
  const lists=[...enumerationFindings(cards),...originalUses(sorted)]
  findings.push(...reported,...manuscriptFindings(cards,chapters))
  for(let i=0;i<sorted.length;i++){
    const a=sorted[i]
    if(!ban.test(a.note)&&!answered.test(a.note)&&!condition.test(a.note))continue
    for(let j=i+1;j<sorted.length;j++){
      const b=sorted[j]
      const between=sorted.slice(i+1,j)
      const issue=prerequisite(a,b,between)??movement(a,b,between)??correspondence(a,b)
      if(issue){findings.push({earlier:a.number,chapter:b.number,...issue});break}
    }
  }
  const cast=characterFindings(sorted,history)
  const separate=distinctConflicts([...lists,...findings],cards).filter(f=>!cast.some(h=>
    h.earlier===f.earlier&&h.paragraph===f.paragraph&&h.affected.includes(f.chapter)&&
    f.passage.includes(h.character)&&h.expected.includes(f.prior)&&
    (h.chapter!==f.chapter||overlaps(h.proposal,f.passage))))
  return [...cast,...separate.map(({earlier,chapter,paragraph,prior,passage,reason})=>({
    kind:paragraph?'source':'continuity',from:chapter,to:chapter,chapter,earlier,
    ...paragraph?{paragraph}:{},expected:prior,proposal:passage,reason}))]
}

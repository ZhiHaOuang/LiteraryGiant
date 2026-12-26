import {characterFindings} from './character-presence.js'
import {manuscriptFindings,manuscriptLine,reportedOnly} from './manuscript-continuity.js'
import {eventBody} from './planning-drift.js'

// Compare actual card text. A possible conflict is a question with two
// sources, never a claim about canon. The repair target is the later card.
const excerpt={type:'string',minLength:1,maxLength:240}
export const conflictsSchema={type:'array',maxItems:6,
  description:'明确的跨章疑点。引两张章卡，或原文段落与新章卡。已解释的变化不列入。',
  items:{type:'object',additionalProperties:false,required:['earlier','prior','chapter','passage','reason'],
    properties:{earlier:{type:'integer'},paragraph:{type:'integer',minimum:1,description:'仅当 earlier 是正文来源章时必填其原段号'},prior:excerpt,chapter:{type:'integer'},passage:excerpt,reason:excerpt}}}

export const conflictInstruction='逐项检查旧承诺与新行动、人物认知、物件去向和事件先后。发现没有交代的矛盾时，在 conflicts 填 earlier、prior（较早章号、原句）、chapter、passage（后章号、原句）、reason（具体疑点）。按人逐项核对能力、时点、在场与前置条件。按正文区分各类别的适用者、例外、范围与代价，禁止把个别条件推广至全员。即使符合选案也要独立对照原文。此前依据来自 basis.chapters 时另填 paragraph，prior 引对应正文段落原句；来自较早章卡时不填 paragraph。passage 只引新章卡事件原句。传言、角色所信或档案说法不同不等于实际矛盾。已解释的变更及同义改写不算偏移。'

// The application validates both quotations even when a provider bypasses
// JSON schema validation. Never let the model grant itself a broader edit.
export function checkedConflicts(input,rows,range,chapters){
  if(input===undefined)return []
  if(!Array.isArray(input)||input.length>6)throw Error('跨章疑点限 6 项。')
  const byNumber=new Map(rows.map(c=>[c.number,c.note]))
  return input.flatMap(c=>{
    const source=c?.paragraph!==undefined
    const prior=source?manuscriptLine(chapters,c.earlier,c.paragraph):byNumber.get(c?.earlier)
    const quote=byNumber.get(c?.chapter)
    if(!c||source&&(!Number.isSafeInteger(c.paragraph)||c.paragraph<1)||Object.keys(c).some(k=>!Object.hasOwn(conflictsSchema.items.properties,k))||
       !Number.isSafeInteger(c.earlier)||!Number.isSafeInteger(c.chapter)||c.earlier>=c.chapter||
       (range&&(c.chapter<range.from||c.chapter>range.to))||
       ![c.prior,c.passage,c.reason].every(s=>typeof s==='string'&&s.trim().length>=2&&s.length<=240)||
       !prior?.includes(c.prior)||!quote?.includes(c.passage)||!eventBody(quote).includes(c.passage))
      throw Error('跨章疑点须按先后引用两张已拟章卡或原文段号及章卡的连续原句，后一章须在当前范围。')
    if(reportedOnly(prior,c.prior)||reportedOnly(quote,c.passage))return []
    return [{...c}]
  })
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

export function continuityFindings(cards,reported=[],chapters=[],history=[]){
  const sorted=cards.map(c=>({...c,parts:sentences(c.note)})).sort((a,b)=>a.number-b.number)
  const findings=new Map()
  function add(earlier,chapter,{paragraph,prior,passage,reason}){
    const id=[earlier,paragraph,chapter].join('-')
    if(!findings.has(id))findings.set(id,{kind:paragraph?'source':'continuity',from:chapter,to:chapter,chapter,earlier,
      ...paragraph?{paragraph}:{},expected:prior,proposal:passage,reason})
  }
  for(const c of [...reported,...manuscriptFindings(cards,chapters)])add(c.earlier,c.chapter,c)
  for(let i=0;i<sorted.length;i++){
    const a=sorted[i]
    if(!ban.test(a.note)&&!answered.test(a.note)&&!condition.test(a.note))continue
    for(let j=i+1;j<sorted.length;j++){
      const b=sorted[j]
      const between=sorted.slice(i+1,j)
      const issue=prerequisite(a,b,between)??movement(a,b,between)??correspondence(a,b)
      if(issue){add(a.number,b.number,issue);break}
    }
  }
  const cast=characterFindings(sorted,history)
  const other=[...findings.values()].filter(f=>!cast.some(h=>h.earlier===f.earlier&&h.paragraph===f.paragraph&&
    h.affected.includes(f.chapter)&&f.proposal.includes(h.character)))
  return [...cast,...other]
}

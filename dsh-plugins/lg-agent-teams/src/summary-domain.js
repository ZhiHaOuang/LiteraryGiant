import {timeKeys,timeLabels} from '../../lg-books/src/story-data/report-time.js'
import {tracks,trackFor,narrativeModules,sourceVoices} from '../../lg-books/src/story-data/narrative-fields.js'
export {tracks,trackFor,narrativeModules}
import {objectSchema} from './contracts.js'

// These are module names in the optional story-data service, never model
// arguments. The book, subject, section and slot are bound before delegation.
export const progress='core@1.event-progress'
export const attribution='core@1.rule-attribution'
export const isSlot=target=>target?.section==='plot'&&target.module===progress||
  target?.section==='world'&&target.module===attribution||!!target?.section&&trackFor(target.module)?.section===target.section

const progressSuffix=/(?:的)?(?:事件进度|事件进展|情节进度|情节进展|当前进度|进展情况|进展|进度)$/u
const attributionSuffix=/(?:的)?(?:世界规则归属|规则归属|签发资格|签发权限|适用主体|权责归属|权限归属)$/u
const aliases={
  '因果关系':'因果关系|因果链|因果',
  '未决事项':'未决事项|未决问题|悬而未决的问题',
  '伏笔':'伏笔(?:的?埋设与回收|回收)?|铺垫与回收',
  '适用条件':'(?:规则的?)?适用条件',
  '规则例外':'规则例外|例外情形|例外',
  '失效机制':'(?:规则的?)?失效机制|失效条件'
}
export const trackSuffixes=tracks.map(t=>({...t,suffix:new RegExp('(?:的)?(?:'+aliases[t.label]+')$','u')}))

export function requestedSlot(section,text,requested){
  if(typeof requested!=='string'||!['plot','world'].includes(section))return
  const aspect=trackSuffixes.find(t=>t.section===section&&text.split(/[，,。；;！？!?\n]/u).some(part=>
    t.suffix.test(part.trim())&&part.includes(requested.replace(t.suffix,''))))
  const plot=section==='plot',suffix=aspect?.suffix??(plot?progressSuffix:attributionSuffix)
  const name=requested.replace(suffix,'')
  if(!name||!text.includes(name))return
  const match=text.split(/[，,。；;！？!?\n]/u).some(part=>{
    const term=part.split(/登记|更新|录入|记入|写入|归入|保存/u).find(v=>v.includes(name))
    return term&&suffix.test(term.trim())
  })
  if(match)return {name,module:aspect?.module??(plot?progress:attribution),suffix}
}

// A directory heading can append a result to an event. Authorize only
// the named action, never write the index's suggested outcome as evidence.
export function eventPrefix(label,topic){
  if(topic.length<4||/未|没|不|无|假|撤销|取消|冒充|代替|拒绝|否认|失败|并非/u.test(label))return false
  const short=label.replace(/(?:响应|参与|参加|接受)(?=.{2})/u,'')
  return [label,short].some(s=>s.startsWith(topic)&&(!s.slice(topic.length)||
    /^(?:被|随后|之后|并|后|却|时)\p{Script=Han}{1,16}$/u.test(s.slice(topic.length))))
}

const index={type:'integer',minimum:1,maximum:8,description:'在本次 evidence 中直接支撑该判断的序号，从 1 开始。'}
const word=maxLength=>({type:'string',pattern:'\\S',maxLength})
export const authority=objectSchema({
  action:{...word(40),description:'原文中的权责动词。'},
  holders:{type:'array',items:word(64),uniqueItems:true,minItems:1,maxItems:12,description:'有此权限、职责或受该规则直接约束的主体，按原文顺序逐个填写。'}
})
authority.properties.qualification={...word(80),description:'保留原文限定词或生效条件。原文没有才省略。'}
export const ruleFact=objectSchema({...authority.properties,voice:{enum:['叙述明示','人物说法','传闻'],type:'string'},claim:index})
ruleFact.required=ruleFact.required.filter(k=>k!=='qualification')
ruleFact.properties.speaker={...index,description:'仅人物说法必填，指向证明说话人身份的引文，可与 claim 相同。'}
export const progressFact=objectSchema({focus:{...word(80),description:'被核实的具体动作，勿把题名当成结果。'},
  stage:{type:'string',enum:['仅有意向','指令已下达','已发生','尚无定论'],description:'选落点。只有打算为仅有意向。已作出要求、任命或分派，未见落实，选指令已下达。已发生须有目标行为或结果本身的依据。'},claim:index})

export const itemGuide={
  [progress]:'事件进度只登记本事件。text 写必要前序和最新已证落点，fact.focus 写与 stage 对应的具体一步，claim 指向该步本身的 evidence 序号。区分意向、下达和执行。已交办但未见受命方落实，固定选「指令已下达」，focus 写谁把什么任务交给谁。不能因发话动作本身发生就选「已发生」，也不能把指派降成打算。已见执行才按实际动作登记。',
  [attribution]:'规则归属只登记这一条规则的适用主体、权责与限定，区分规则效力与消息来源。fact.action、holders 各项和 qualification 必须在同一条 claim 原句中逐字可见，也原样保留在 text 里。不要把履行权责的个例或叙述者误填为适用主体。'
}

export function trackForms(forms,track,at,quote){
  const {stages,section,first,last}=track
  const stage={type:'string',enum:stages}
  const voice={type:'string',enum:sourceVoices}
  const fact=objectSchema({
    start:{...word(100),description:first+'。只写一个具体事项。'},
    stage,voice,
    anchor:{...index,description:first+'的引文序号。'},
    claim:{...index,description:last+'的直接引文序号。未有结果时同 anchor。'},
    ...section==='world'&&{scope:{...word(80),description:'有效地域、时段、对象等范围，保留限定。'}}
  })
  fact.properties.result={...word(140),description:last+'。只有待解或疑似铺垫时省略，其余必填。'}
  fact.properties.by={...word(32),description:'人物说法必填发言人，写入 text 且有引文署名。'}
  fact.properties.speaker={...index,description:'仅人物说法，指向含发言人姓名或称呼的原句。'}
  const point=objectSchema({at,quote})
  const timing=review=>{
    const spec=objectSchema({
      subject:{...word(56),minLength:2,description:'发言中所述的一件事，摘 2–56 字连续原句，不含获知或发言背景。'},
      report:{...review?point:index,description:'包含 subject 的发言原引。'}
    })
    for(const key of timeKeys)spec.properties[key]={
      ...review?objectSchema({at,quote,cue:word(32)}):objectSchema({ref:index,cue:word(32)}),
      description:timeLabels[key]+'时间。'+(review?'重定位包含该时间词的原引。':'cue 摘原文时间短语，ref 指向完整依据。')+'不明时省略。'
    }
    return {...spec,description:'有署名的发言人转述事件时填写。得知专指此人获悉消息。'}
  }
  fact.properties.timing=timing(false)
  forms.lg_outline_propose.properties.fact=fact
  const check=objectSchema({stage,voice,anchor:{...point,description:first+'原句'},claim:{...point,description:last+'原句，未有结果时同起点。'}})
  check.properties.timing=timing(true)
  check.properties.speaker=point
  check.properties.by=word(32)
  const fields=forms.lg_outline_review.properties
  delete fields.plot_scope
  delete fields.world_scope
  fields.finding=check
  return forms
}

// When the author names an actual phrase in the selected prose, require
// the finding itself (not an ancillary citation or the synopsis) to be
// anchored to that subject. Paraphrased directory titles need no verbatim hit.
export function literalSubject(source){
  const title=source.summary_target?.title
  if(title?.length>=3&&title.length<=40&&source.chapters.some(c=>c.paragraphs.some(p=>p.includes(title))))
    return title
}

// A broad setting in “period 与 practice” can retrieve many unrelated
// rules. Where the author’s second phrase is itself locatable, keep at
// least one of its terms near the rule or its concrete application. A
// pass is only a focus check, never evidence for the claim.
export function ruleFocus(source){
  const {section,title}=source.summary_target??{}
  if(section!=='world'||!title||literalSubject(source))return []
  const pair=/^(.{2,32})与([\p{Script=Han}]{2,12})$/u.exec(title)
  if(!pair||pair[1].includes('与')||pair[2].includes('与'))return []
  const located=term=>source.chapters.some(c=>c.paragraphs.some(p=>p.includes(term)))
  if(!located(pair[1]))return []
  const words=Array.from(new Intl.Segmenter('zh-Hans',{granularity:'word'}).segment(pair[2]),p=>p.segment)
  return words.every(w=>w.length>=2&&located(w))?[...new Set(words)]:[]
}

export function trackInstructions(track,reviewing){
  return [
    '只核对标题自身的「'+track.label+'」。'+track.guide,
    '题名限定主语与对象。同场人物、所属组织、上位规则的其他行为不是本题。若删掉标题对象，这条结论仍原样成立，就不收。没有切题证据时以 unchanged 结束。不要将同一材料分摊到每一类。',
    '原文有指代或省略时，核实前一段指的具体动作，影响判断时一并短引。记录条件和后果的方向。比较或预测要保留语气，不能推成已落实的事实。指代无法确认就缩小结论，不写无所指的“此举”。',
    '留意不同人和不同时点的判断。某时有人说某事已经发生，只能定位发言时间，不能据此断定事情就在当时发生。前提和后续依据分别出自不同人时，start 与 result 各自写清归属，正文也要分清。voice、by、speaker 描述本次核心主张，不能让一个人代言先后全部材料。不要把旁观者的判断升格为客观结果。',
    '有署名的发言人报告先前发生的具体事件（含信件转述、听闻）时，用人物说法和 timing。原文只有无署名传闻，保留传闻，不虚构发言人或日期。by 是报告人，非当事人或听者。subject 从报告直接摘动作，report 指向含它的原引。event 仅限事发时间，原引含 subject；learned 仅限 by 接报或听说的时间，原引含获知动作；spoken 是本次说话的时点，可引紧邻的场景时间。都只摘原字，不换算。三者分别核对，无确证就省去该键。只知报告中事情已经发生，不能用报告场景或收信时间补事发日期。没有具体转述的计划、一般规则不填 timing。',
    'by 只管当前核心判断。speaker 应能辨认这次发言人。同段可短引时，优先用一条连续引文同时覆盖署名、发言提示和所述动作，speaker、report、claim 可共用它。勿只摘人物履历。',
    '同人同段对同一件事的转述，仍有效的时间逐项沿用。纠正旧误撤下时间时，在新旧比较和独审理由中各自引用原时间词说明依据。',
    reviewing?'对有转述的事项，独立辨明时间词修饰的动作。正文或结果把获知、发言背景写成事发时间，缺漏或混淆时间归属，必须 rejected。批准时 finding.timing 用同一原文 subject、report:{at,quote}，每个有证时间用 {at,quote,cue}。独立核对后保留成立的原摘录，不另行缩写。quote 必须含 cue。不要抄序号。':
      'timing.report 是发言原引序号。各时间用 {ref:引文序号,cue:原文短语}。例如“我昨日才听说三天前封港”中，subject 是封港，event 的 cue 是三天前，learned 是昨日才听说，无发言时点则省略 spoken。不要用时间词作推断。不改写直接依据。',
    '一项只保留一个判断。text 简述目前能确定的答案和仍待核处，通常 40–80 字。不按章复述，不罗列周边细节。旁支来历能省就省。仅在短引中有明确依据时保留来源、时地和数量，原文「疑似」不可断言。起点是最初问题、症结或具体线索，不把提问者的疑惑当已证事实。',
    ...track.module==='core@1.rule-exception'?[
      '核对三件事：当时公开的一般安排、个别对象实际的行动、是否有明文许可。有新安排时以新安排为起点，与旧制的整体差异另属失效机制。遵守新安排的常规行动不能当成旧制例外。anchor 引当时安排，claim 引行动。即使事先料到有人另作选择，也不能据此否定实际的个案偏离，更不能把预料当成授权。明确列出的常规分支按规则处理。仅有预期或制度更替用 unchanged。谁报告行动就标谁，不用规则发布者代替。'
    ]:[],
    ...track.module==='core@1.rule-expiry'?[
      '只核对使原有适用性发生改变的宣告、期限或条件。claim 指向改变的依据。仅有通知或转述时须保留归属，不据此声称全部执行。另有个人实际行动放到例外，不在这里复述。'
    ]:[],
    ...track.module==='core@1.causality'?[
      '只建立一条直接因果关系。claim 指向实际后果本身的原句。若后来有补救措施，只在 text 简述它怎样纠正先前预判，附上后续依据。不要把补救结果当作原事件直接造成的后果。区分操作要求和实际行为，不能从有要求推断其每一项都被违反。'
    ]:[],
    'start 为'+track.first+'，result 为'+track.last+'。anchor 和 claim 分别标出二者依据。已有旧档时，始终在同一问题或规则上更新。条件不列个案，规则停止不复述个案。新证据没有改变判断时用 unchanged，不能因改写标题、压缩旧档、增补相同意思的出处而重写。没有该类证据则 unchanged，不凑条目。',
    '阶段为待解或疑似铺垫时不填 result，claim 必须等于 anchor。推测、条件待核、全部伏笔判断用 basis=inference。传闻或推断不能认定正式废止。人物说法用 by 写明实际发言人，并在 text 保留其归属，speaker 引用有署名的原句。其余来源不填 by 或 speaker。',
    reviewing?'先核对本题的核心事实和反证，再看提议。你只能批准原样入档或退回，无权删改。若需要压缩、补证或调整任何分句，必须 rejected，不能在理由中代为修改。核对题名边界、归属、当前阶段和两端引文。理由简短，指出要改的具体一两处，允许忠实压缩。只有批准 create 或 update 时填写 finding，独立给出阶段、来源，并用 {at,quote} 分别重新定位起点和结果。短引须在 proposal.evidence 相应短引中，若是人物说法同时提交 by 与 speaker 原句。未找到直接依据或结论失当须退回。':'创建或更新必须提交 fact，unchanged 不填 fact。所有引文序号均从 1 开始，引用本轮 evidence 的位置。每个变化都要写入 fact 和 text。'
  ]
}

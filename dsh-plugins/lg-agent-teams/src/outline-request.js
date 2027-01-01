import {chapterNumber} from './chapter-selection.js'
import {hash} from './contracts.js'

// A briefing, model-generated tool argument, quote inside a manuscript, or a
// previous turn's permission must never substitute for the current request.
function instructions(text,keepLimit=false){
  return text.replace(/\x60{3}[\s\S]*?(?:\x60{3}|(?![\s\S]))|~~~[\s\S]*?(?:~~~|(?![\s\S]))|^\s*[>＞].*$|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|《[^》]*》|〈[^〉]*〉|"[^"\n]*"|'[^'\n]*'|\x60[^\x60]*\x60/gmu,
    quote=>keepLimit&&/^[“‘「『"']/u.test(quote)&&standaloneCutoff(quote.slice(1,-1))?quote.slice(1,-1):' ')
}

const change=/(?:更新|登记|录入|写入|写进|记入|记到|存入|归入|整理进|入档|归档|入库|提交|保存)/u
const dossier=/(?:档案|人物资料|Main\b|人物|角色|认知|看法|判断|情节|环境|模块|称谓|处境|状态|经历|关系|能力|技能|性格|事项|设定)/iu
const tentative=/(?:只读|仅供参考|先讨论|只[做看要]?(?:分析|梳理|整理|预览|建议|讨论|查看)|预览即可|模拟|演示|假设|如果|假如|若|等我|待我|确认后|同意后|能否|能不能|需不需要|应不应该|先问我|先让我|先给我看|先过目|批准后|再决定|等确认)/u
const description=/(?:解释|介绍|例子|举例|示例|说法|讨论|流程|教程|方案|打算|建议|想知道|何时|之前|正文改写|资料库|报告|记录表|日志|已经|刚刚|上次|曾经|上周|有更新|我已|我会|我自己|我说|说要|可登记|已更新|已登记|更新了|登记了|更新情况|登记情况|开玩笑)/u

// Only a complete, standalone request not to edit the manuscript is
// orthogonal to reading it or updating a dossier. Keep mixed prohibitions
// intact. The original message still binds the source and review.
const noEdit=/(?:请)?(?:暂时|先)?(?:不(?:要|必|准|得|能|用|需要|许)?|别|请勿|勿|无需|无须)(?:再|直接)?(?:改写|改动|编辑|修改|动|重写|改)/u
const keepProse=new RegExp('^(?:(?:正文|原文)'+noEdit.source+'|'+noEdit.source+'(?:正文|原文))$','u')
const keepDossier=new RegExp('(?:档案|资料|Main|记录)'+noEdit.source,'iu')
function dossierInstructions(text){
  return text.replace(/[^，,。；;！!？?\n]+/gu,clause=>keepProse.test(clause.trim())?'':clause)
}

// A preview can follow an imperative. Sending a result after completion
// is different from submitting a proposal for the author's decision.
function pendingDecision(part){
  if(/(?:我|作者)(?:先|亲自)?(?:过目|确认|同意|批准|点头)(?:才|再|了|以|之)|(?:计划|打算)(?:稍后|明天|以后|下次)|请问/u.test(part))return true
  if(/(?:跟|与|向|找|经|请|征得|问过?)(?:我|作者)(?:先|再次)?(?:的)?(?:确认|同意|批准|审核|许可|意见|授权)|(?:待|等)(?:待)?(?:审批|审核|批准|许可)/u.test(part))return true
  if(/(?:草稿|草案|提案|候选|预案|计划|差异).{0,8}(?:给我|给作者)|(?:给|供)(?:我|作者)(?:先)?(?:审核|审阅|审批)/u.test(part))return true
  if(/(?:确认|同意|批准|过目)(?:之|以)后再|(?:我|作者)(?:先|再)?(?:过目|看看|觉得合适|确认无误)|(?:发|交|递|供|给)(?:给)?(?:我|作者)(?:先)?(?:确认|批准|过目)/u.test(part))return true
  if(/^(?:完成|更新|登记|提交)(?:成功|完)?(?:之|以)?后/u.test(part))return false
  if(/预览|(?:提议|候选(?!人)|草案|备选(?!人)|讨论稿|草稿)(?:就好|就行|即可|给我)/u.test(part))return true
  return /(?:只|仅|限于|作为|先(?:出|做|写|给|生成|发)).{0,10}(?:草稿|草案|预案|备选(?!人)|候选(?!人)|提议|对比)/u.test(part)
}

// Only an explicit, complete number clause can corroborate a target.
// Undefined means absent. Null means present but unusable or conflicting.
const numberLabel=/(?:人物)?档案\s*(?:编号|ID)/iu
const numberClause=/^(?:人物)?档案\s*(?:编号|ID)\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9._:-]{0,119})$/iu
export function dossierNumber(text){
  if(!numberLabel.test(text))return
  const parts=text.split(/[，,。；;！!？?\n]/u).filter(part=>numberLabel.test(part))
  return parts.length===1?numberClause.exec(parts[0].trim())?.[1]??null:null
}

// A separate lead-in may specify what to read, who to check or where to
// file it. A detached example or instruction for critique is not a request.
function filingContext(part){
  const note=part.normalize('NFKC').replace(/\s+/gu,'')
  if(/^重点(?:看|核对)[\p{L}·]{2,16}的转述$/u.test(note)&&
    !/作者|同意|提议|审批|确认|允许|转交|撤回|权限/u.test(note)&&!change.test(note))return true
  if(filingFollowup(part)||standaloneCutoff(note.replace(/^(?:仅|只)限于?/u,'')))return true
  const lead=note.replace(/^(?:请你?|你|麻烦你?|帮我|替我|给我|先|再|只|仅)+/u,'')
  if(/^(?:结合|读)第?[0-9零〇一二两三四五六七八九十百千]+章(?:[、和及]第?[0-9零〇一二两三四五六七八九十百千]+章)*$/u.test(lead))return true
  if(/^(?:你好|好[的吧]?|可以|谢谢|就这样|按原计划|照此办理)$/u.test(note))return true
  if(/^(?:梳理|整理|核实|核对|查证|对照|查看|查阅|分析|检查|阅读|审查|看一下|看看|查一下|找出|提取|追踪|回顾|确认无误)/u.test(lead))return true
  if(/^(?:在|给|为|到|向).{1,60}(?:档案|资料|Main)(?:里|中|内)?$/iu.test(lead))return true
  return /^(?:按|依据|据|根据|只读|以).*(?:章|正文|原文|依据|事实|准)$/u.test(lead)||
    /(?:认知|看法|变化|技能|能力|情节|事件|环境|设定|规则|制度|剧情|线索)$/u.test(lead)||
    /(?:不知道|不知情|不相信|不了解)/u.test(lead)
}

// Extra clauses after a write can qualify or withdraw it. Admit a clear
// request to report the outcome, cite sources, or compare another record.
// Everything else can still be read, but needs a fresh filing instruction.
function filingFollowup(part){
  const note=part.normalize('NFKC').replace(/\s+/gu,'').replace(/\.$/u,'')
  if(!note||standaloneCutoff(note)||numberClause.test(part))return true
  if(/^(?:(?:只|仅)改(?:人物|角色)?档案|(?:正文|原文)保持原样|(?:其他|其余)(?:人物|角色)不动)$/u.test(note))return true
  const action=note.replace(/^(?:请)?(?:并且?|然后|再|之后|同时|顺便)?(?:请)?/u,'')
  if(/^(?:对比|比较|参考|查看)[\p{L}·]{1,48}的(?:外貌|职业|称谓|身份|状态|经历|性格|能力|认知|关系)$/u.test(action))return true
  if(/^(?:附上|注明|给出|列出|标注)(?:原文|相应|具体|相关)?(?:依据|引文|证据|出处|来源|章号|段号)(?:和(?:出处|来源|段号))?$/u.test(action))return true
  const report=action.replace(/^(?:(?:完成|改完|处理完)(?:以|之)?后|事后)(?:再)?(?:请)?/u,'')
  return /^(?:(?:给我看|告诉我|通知我|回复我|汇报)(?:一下)?(?:结果|改动|变化)?|(?:把|将)?(?:核实的|最后的|最终)?(?:结果|改动|变化)(?:发给我|告诉我|给我看|列给我))$/u.test(report)
}

// An imperative can be the text to edit, or qualified by a later clause.
// Keep the original brief for reading. Only withhold its authority to write.
function withheld(request,instruction){
  if(/(?:原话|引文|留言|台词|对白|原文|节选|引用|转述|写道|说的?|下面是文字)(?:是|为|如下)?\s*[：:]/u.test(request))return true
  const wording=/(?:这|那|前|后|一|两|几)(?:句|行|段(?:话|文字)|条指令)|句子|措辞|原话/u
  if(wording.test(request)&&/改|换|译|翻成|润色|校对|转述|复述/u.test(request)||
     /(?:翻译|翻成|译成|润色|校对|改写).{0,24}[：:]/u.test(request))return true
  // An alternative is not a choice of chapter, person or destination.
  if(/(?:二选一|任选一|[\p{L}\p{N}]\s*(?:或|还是(?!请|想|希望|要|把))\s*[\p{L}\p{N}])/u.test(instruction))return true
  const clauses=instruction.split(/[，,。；;！!\n]/u).map(p=>p.trim())
  const action=clauses.findIndex(part=>change.test(part))
  return clauses.some((part,index)=>{
    if(pendingDecision(part)||keepDossier.test(part))return true
    if(/先问问?我|审批通过再|(?:先(?:交|发|传|给|让|写|递)|待|等).{0,4}(?:我|作者).{0,6}(?:看|过目|确认|决定|批准|点头)|(?:我|作者)(?:确认|同意|批准)以后/u.test(part))return true
    if(/(?:给|让|供)(?:我|作者)(?:看看?|过目|预览|确认).{0,4}再(?:定|决定|处理|操作|更新|登记|写)/u.test(part))return true
    if(index<action)return !filingContext(part)
    return action>=0&&index>action&&!filingFollowup(part)
  })
}

// In a single explicit plot registration, a postponement can be the
// event itself. Do not extend this exception to deferrals of an operation.
export function namedPlotEvent(text){
  const match=/^(?:请(?:帮我|你)?|帮我)?(?:把|将)((?:暂缓|取消)([\p{Script=Han}]{2,12}))(?:的(?:过程|经过|情节|事件)|这(?:一|个)(?:情节|事件))登记到情节档案[。.]?$/u.exec(text)
  if(!match||change.test(match[2])||/操作|处理|执行|申请|请求|指令|上条|审批|写|修改|改动|档案|正文|以及|和|与|或|并|再|同时|然后|的/u.test(match[2]))return
  return match[1]
}

// A holder and subject can identify several independent assertions. A
// qualifier limits that set, even when its text is inside quotation marks.
// A field-specific workflow must establish its own narrower grant.
function detailOnly(text){
  const task=text.normalize('NFKC').replace(/[“”「」『』‘’"'\s]/gu,'').replace(bound,'〈章〉').replace(explicit,'〈章〉')
    .replace(/(?:只|仅)改(?:人物|角色)?档案(?=[,。;!?]|$)/gu,'')
  const subset=/(?:只|仅)(?:允许|需|要|能)?(?:动|改|处理|涉及|核实|核对|检查|审核|纠正|修正|修订|关注|补充|针对|限(?:于)?(?!于|〈章〉))|(?:其余|其他|别的)(?:各|所有|的)?(?:条目|字段|事项|属性|部分|内容|判断|认知|用途|限制|项目)(?:都|先)?(?:保留|保持|维持|不|别|勿)/u
  const qualifier=/(?:认知|认识|判断|看法|误解|理解|想法|印象|能力|本领|技能)(?:变化|进展)?(?:里|中|的)?(?:关于|有关|涉及|仅有|这一[条项]|那一[条项])|(?:这|那|其中的?|某)一(?:个)?(?:条|项|点|字段|部分)(?!能力|技能|本领)/u
  const scope=/(?:^|[,。;!?])(?:本次|这次|本轮|此次)?(?:(?:处理|更新|登记)?范围(?:是|为|限于?|:)|限于?)(?!于?〈章〉)|(?:只|仅)(?:考虑|着眼于|记录|收录|看(?!〈章〉))|(?:这|那)(?:个)?(?:问题|方面|点)(?=$|[,。;!?])/u
  return subset.test(task)||qualifier.test(task)||scope.test(task)
}

export function recordPermission(text){
  if(detailOnly(text))return false
  const request=dossierInstructions(instructions(text,true)).trim()
  if(!request||tentative.test(request)||/[“‘「『"'\x60]/u.test(request))return false
  const denial=/(?:不要|暂不|先不|不能|不会|不必|不得|不准|不允许|不需要|不想|不用|不再|拒绝|不(?!知道|知情|相信|了解)|没(?:有)?(?=让|同意|允许|说|要求|决定|授权|登记|更新|录入|写|归|提交|保存)|勿|别(?!名)|禁止|无需|无须|暂缓|取消)[^。；;\n]*/gu
  // Manuscript editing and dossier updates are separate permissions.
  const writes=request.replace(/(?:不要|不必|请勿|不用|别|无需)(?:再|直接)?(?:改|改写|改动|编辑|修改|动|重写)正文(?=[，,。；;！!\s]|$)/gu,'')
  const event=namedPlotEvent(request)
  const directives=event?writes.replace(event,event.slice(2)):writes
  if([...directives.matchAll(denial)].some(([s])=>{
    const phrase=s.split(/[，,]/u)[0]
    if(/^(暂缓|取消).+(?:情节|剧情|事件|场景|线索)/u.test(phrase)&&!change.test(phrase))return false
    return change.test(s)||/改动|写|修改|处理|执行|动.{0,4}档案/u.test(s)
  }))return false
  if(/(?:先别|不要|不用|取消|停下|算了|暂缓|等等|再说|暂停|别动|不急|慢着|先缓缓|不允许|不行|先不做|撤回|收回|作废)(?:操作|处理|执行|上条指令|上一条|上条|请求|指令|要求|了|吧|啦|啊|哦|\s)*[。！!.\s]*$/u.test(request))return false
  // A question can be followed by a separate explicit instruction.
  const instruction=request.split(/[？?]/u).at(-1)
  if(withheld(writes,instruction))return false
  return instruction.split(/[。；;\n]/u).some(s=>change.test(s)&&dossier.test(s)&&
    !description.test(s)&&!/(?:如何|怎么|为什么|是否|什么|吗(?:[，！!\s]|$))/u.test(s))
}

// Only these complete single-task sentences supply a title without quotes.
// Never infer a title from tool arguments or from an open-ended description.
function singleChapter(brief){
  const frame=/^(?:请帮我|请你?|帮我)?(?:梳理|整理)第[ \t]*([1-9]\d{0,5}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])[ \t]*章[ \t]*(.{2,34}?)(?:[，,][ \t]*并?|并)(?:登记到|记入|记进)(情节|环境)档案[。.]?$/u.exec(brief)
  if(!frame)return
  const section=frame[3]==='情节'?'plot':'world'
  const slot=section==='plot'?/^(?:中|里)?发生的([\p{Script=Han}]{2,20}?)(?:事件|一事|这件事)?$/u:
    /^(?:(?:中|里)?的)?([\p{Script=Han}]{2,20})的环境$/u
  const name=slot.exec(frame[2])?.[1]
  if(!name||/某|这|那|各|每|几|谁|哪|第|所在|上述|全部|所有|其他|相关|主要|重要|最后|[一二两三四五六七八九十多首末][件个处项座桩场条段]/u.test(name)||
    /的|然后|之后|同时|顺便|另外|分别|接着|和|与|及|或|并|又|再|档案|正文|原文|登记|修改|更新|新增|记入|记进|写入|整理|梳理|情节|环境/u.test(name)||
    /^(?:新|旧)?(?:事件|事情|事宜|地点|场所|地方|题名|主题|事项|内容|资料|本章|此处|周围|前者|后者|规则|制度|设定)$/u.test(name)||
    section==='plot'&&/.{2,}后./u.test(name))return
  return {section,name,chapter:chapterNumber(frame[1])}
}

// Only an explicit, single-field instruction can narrow an update to a
// skill member. The owner and skill still have to match the entire topic.
const skillMembers=new Map([
  ['表现','performance'],['具体表现','performance'],['代表性表现','performance'],['掌握程度','level'],
  ['用途','uses'],['已验证用途','uses'],
  ['条件','condition'],['必要条件','condition'],['限制','limit'],['代价','cost']
])
function standaloneCutoff(value){
  const limit=value?.normalize('NFKC')
  return limit&&/^(?:截至|截止|前)/u.test(limit)&&limit.match(bound)?.[0]===limit
}

// Only strip a complete inclusive limit at the start of the topic. This is
// for matching the subject, never for deciding what can be read or written.
export function withoutTopicLimit(value){
  const lead=/^\s*([^章]*章)\s*的?\s*/u.exec(value)
  return lead&&standaloneCutoff(lead[1])?value.slice(lead[0].length):value
}

function skillFieldRequest(brief){
  const split=brief.search(/[，,。；;]/u)
  const body=split>0&&standaloneCutoff(brief.slice(0,split))?brief.slice(split+1).trim():brief
  const match=/^(?:请(?:你|帮我)?|帮我)?(?:只|仅)?更新([^，,。；;！!？?\s]{2,100}?(?:能力|技能|本领))(?:(?:中|里)?的|[，,。；;]\s*(?:只|仅)改)([\p{Script=Han}]{2,6})[。.]?$/u.exec(body)
  if(!match)return
  const [,phrase,label]=match,member=skillMembers.get(label)
  const order='更新'+phrase
  if(member&&recordPermission(order))return {phrase,member,order}
}

// Treat a quoted dossier heading as a literal selector, never as a
// command. Only a complete single-person task can carry that selector.
function beliefFieldRequest(brief){
  const split=brief.search(/[，,。；;]/u)
  const body=split>0&&standaloneCutoff(brief.slice(0,split))?brief.slice(split+1).trim():brief
  const match=/^(?:请(?:帮我|你)?|帮我)?(?:只|仅|单独)?(核对|核实|更新)([\p{L}\p{N}·]{1,48})对([\p{L}\p{N}·]{1,48})的认知(档案)?(?:[里中]的?|[，,]\s*(?:只|仅)(看))?(?:「([^」]+)」|“([^”]+)”)(?:这一[条项])?[。.]?$/u.exec(body)
  if(!match)return
  const [,action,name,subject,archive,readOnly,first,second]=match
  const topic=first??second
  if(!/^[\p{L}\p{N}· ]{1,48}$/u.test(topic)||topic!==topic.trim())return
  // Do not let the title itself supply an action. Authority is granted
  // only at lookup, for the exact current key, never for a manual source.
  const order='更新'+name+'对'+subject+'的认知'
  const write=action==='更新'&&!readOnly&&recordPermission(order)&&pairPermission(order,name,subject,name)
  return {name,subject,topic,archive:!!archive,write}
}

// A cancellation can be an event, and a prohibition can be a world rule.
// Extract the entire title from an explicit author instruction, before
// considering any model-supplied label. Only an exact directory match in
// the specified section may use this exception to the general refusal.
function restrictedTopic(brief){
  const body=brief.replace(/^(?:请(?:帮我|你)?|帮我)/u,'').replace(/[。.]$/u,'')
  const found=/^(?:核实|核对|梳理)([^，,。；;\n]{3,64})的(情节|事件|环境设定|环境|设定|规则)[，,](?:并|核实后)(?:登记|更新)到(情节|环境)?档案(?:里|中)?$/u.exec(body)??
    /^(?:把|将)([^，,。；;\n]{3,64})的(情节|事件|环境设定|环境|设定|规则)(?:更新|登记)到(情节|环境)?档案(?:里|中)?$/u.exec(body)??
    /^(?:更新|登记)([^，,。；;\n]{3,64})的(情节|事件|环境设定|环境|设定|规则)$/u.exec(body)
  if(!found)return
  const name=withoutTopicLimit(found[1]),plot=/^(?:情节|事件)$/u.test(found[2])
  const label=plot?'情节':'环境'
  if(found[3]&&found[3]!==label)return
  const match=plot?/^\p{Script=Han}{0,12}(?:暂缓|取消)\p{Script=Han}{2,12}$/u:
    /^(?:\p{Script=Han}{1,12}(?:禁止|不许|不得|不准)\p{Script=Han}{1,12}|\p{Script=Han}{0,12}仅限\p{Script=Han}{2,12})$/u
  // Never mask an instruction, a second topic or a deferred decision.
  if(!match.test(name)||change.test(name)||/作者|用户|读者|编者|助手|系统|我|你|本次|这次|本轮|档案|资料|指令|正文|以及|同时|然后|并|或|与|和|后再/u.test(name)||
     /记录|操作|处理|执行|授权|批准|确认|审批|申请|写|改|删|撤回|变更|编辑|创建|新增|添加|收录|采纳|应用|发布|提议|复核|调整|运行|任务|修订|审核/u.test(name))return
  if(!recordPermission(brief.replace(name,'该'+label)))return
  return {section:plot?'plot':'world',name,kind:plot?'event':'world_rule'}
}

// Quoted dialogue is never an instruction. Recognize only a complete
// request to file one literal name; keep it out of general write grants.
function callNameRequest(brief){
  const task=brief.replace(/^(?:请(?:帮我|你)?|帮我)/u,'').replace(/[。.!！]$/u,'')
  const direct=/^登记([\p{L}\p{N}·]{1,48})的(称谓|称呼|别称|别名)(.+)$/u.exec(task)
  const filing=/^(?:在|给|为)([\p{L}\p{N}·]{1,48})的(?:人物)?(?:简介|档案)(?:里|中)?(?:登记|增加|添加|加上|补充)(.+)$/u.exec(task)
  if(!direct&&!filing)return
  const title=(direct??filing)[1],tail=(direct??filing).at(-1)
  const prefix=/^(?:一个)?(?:别名|称呼|别称|称谓)/u,suffix=/(?:这个|这一)?(?:称呼|别名|别称|称谓)$/u
  if(filing&&!prefix.test(tail)&&!suffix.test(tail))return
  const literal=direct?tail.replace(/到(?:人物)?档案(?:里|中)?$/u,''):prefix.test(tail)?tail.replace(prefix,''):tail.replace(suffix,'')
  const plain=direct&&(/^(?:[，,]别名|[:：])(.+)$/u.exec(literal)?.[1]??
    (direct[2]==='别名'?literal.replace(/^为/u,''):undefined))
  const pair=({'“':'”','「':'」','『':'』','‘':'’','"':'"',"'":"'"})[literal[0]]
  const alias=pair&&literal.endsWith(pair)?literal.slice(1,-1):plain
  if(!alias||!/^[\p{L}\p{N}·]{1,48}$/u.test(alias)||alias===title||
      plain&&!pair&&/(?:吗|呢|么|吧|以后|先看)$|^(?:不|别再|是否|能否|应该|仅供|不要|改为|等我|需要|请)/u.test(alias)||
      [title,alias].some(s=>change.test(s)||tentative.test(s)||description.test(s)||
        /请勿|不要|取消|删除|正文|改写|修改|拒绝|待确认|别动|暂不|然后|同时|以及|档案/u.test(s)))return
  return {title,alias}
}

// In a single, chapter-bound question "能否" can belong to the plot.
// Preserve every other permission check. This never grants a manual batch,
// an inferred title, a request for advice or a question about registration.
function questionTitle(brief){
  const m=/章[，,](?:梳理|核对|追踪|整理|分析)(([\p{L}\p{N}·]{2,32}?)(能否|能不能|是否)([\p{L}\p{N}·]{2,40}?))的(?:未决事项|未决问题|(?:前后|最新|后续)?变化)[，,](?:请|并)?(?:按需)?(?:更新|登记到|记入)(?:情节|剧情)档案[。.]?$/u.exec(brief)
  if(!m||/作者|我们|助手|档案|提议|申请|确认|同意|许可|修改|批准|审核|允许|只读|预览|执行|操作|工作|处理|写作|帮我|建议/u.test(m[1])||
    change.test(m[1])||!recordPermission(brief.replace(m[1],m[2]+m[4])))return
  return m[1]
}

export function authorRequest(agent,optional=false){
  const msg=agent?.session?.snapshotEvents().findLast(e=>e.type==='user/message'&&e.data.source?.kind==='user')?.data
  if(optional&&!msg?.id)return {}
  if(!msg?.id)throw Error('没有当前作者请求，无法确定登记范围')
  const brief=msg.content.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()
  if(!brief||brief.length>8000)throw Error('当前请求缺少可核验的文字范围')
  const textOnly=msg.content.every(b=>b.type==='text')
  const field=textOnly&&skillFieldRequest(brief)
  const belief=textOnly&&beliefFieldRequest(brief)
  const addition=textOnly&&callNameRequest(brief)
  const allowed=textOnly&&!addition&&!field&&!belief&&recordPermission(brief)
  const windowQuestion=textOnly&&!allowed&&!addition&&!field&&!belief&&questionTitle(brief)
  const topic=textOnly&&!allowed&&!field&&!belief&&restrictedTopic(brief)
  const single=singleChapter(brief)
  // “记进” is scoped to this single new summary, never a general write grant.
  if(single)single.allowed=textOnly&&recordPermission(brief.replace('记进','记入'))
  return {brief,text:instructions(brief),...windowQuestion&&{windowQuestion},...addition&&{addition},binding:{message_id:msg.id,digest:hash(brief),allowed,...!allowed&&!field&&detailOnly(brief)&&{detail_only:true}},...field&&{field},...belief&&{belief},...single&&{single},...topic&&{topic}}
}

// Only project the already scoped author request. These fields are not
// permission to write: each call still validates the binding and its sources.
export function lookupIntent(binding,detail){
  const allowed=binding.allowed===true
  const mode=allowed?'本轮作者已要求更新这份档案。commit_approved=true 发起独审登记，只写入审查通过的事项。':
    (binding.detail_only?'作者限定了单项范围，不能自动改动整项。':'')+'本轮仅可核对。commit_approved=false，不得写入档案。'
  return {can_commit:allowed,intent:allowed?'reviewed_update':'read_only',
    notice:mode+detail+'当前仅定位，未登记。此 source_id 已绑定 lg_team_outline_sync 的核对范围，自动分批读取原文，无需另行选章。'}
}

export function previewOutcome(binding,result){
  if(result.status!=='read_only'||binding?.allowed!==true)return result
  return {...result,update_pending:true,
    notice:'本次仅核对，作者要求的档案更新尚未登记。同一定位凭据可用于独审登记。'+result.notice}
}

export function checkRequest(agent,binding,commit=false){
  const {binding:now,single,field,belief,topic,addition,windowQuestion}=authorRequest(agent)
  if(!binding||binding.message_id!==now.message_id||binding.digest!==now.digest)
    throw Error('作者请求已变化，请按当前消息重新定位资料')
  const scoped=binding.create_only&&binding.standalone&&single?.allowed&&binding.lookup?.name===single.name&&
    binding.lookup.section===single.section&&binding.lookup.through_chapter===single.chapter
  const permitted=addition||binding.name_only?!!addition&&binding.name_only===true&&!binding.lookup&&!binding.selection_id:
    binding.belief_item?belief?.write&&belief.topic===binding.belief_item.topic&&!!binding.belief_item.key:
    binding.create_only?scoped:field?binding.skill_member===field.member:
    binding.windowed&&windowQuestion?binding.lookup?.section==='plot'&&binding.lookup.name===windowQuestion&&!binding.skill_member:
    !binding.skill_member&&(now.allowed||!!topic&&binding.lookup?.section===topic.section&&binding.lookup.name===topic.name)
  if(commit&&(!binding.allowed||!permitted))
    throw Error('作者本轮未明确要求登记到档案，仅可梳理或预览')
}

const bound=/(?:截至|截止到?|读到|看到|查到|不超过|到第|前)\s*第?\s*([0-9零〇一二两三四五六七八九十百千]+)\s*章/gu
const explicit=/(?:第\s*)?([0-9零〇一二两三四五六七八九十百千]+)\s*章/gu
// Only an inclusive prefix or explicitly listed whole chapters can be
// represented. Preserve the polarity around a matched number: e.g. reading
// "up to 10" and "before 10" must never authorize the same text.
function unsupportedWindow(rest,hasCutoff){
  const marked=rest.replace(explicit,'〈单章〉').replace(/[ \t]/gu,'')
  // An explicit upper bound already excludes later chapters.
  const text=hasCutoff?marked.replace(/(?:别|不要|勿)(?:再)?(?:看|读|查阅|翻)(?:后续|后面|之后)的?章节?(?=[,。;!?！\n]|$)/gu,''):marked
  const excluded=/(?:不|(?<!分)别(?!名)|勿|无需|禁止|跳过|忽略|略过|排除|除去|除了|刨去)[^,。;!?\n]{0,12}〈(?:截止|单章)〉/u
  const declined=/〈(?:截止|单章)〉(?:先|暂时|都|一律)?(?:不[要必许用准得]?|别|勿|无需|禁止)(?:再)?(?:看|读|查|翻|参考|用|算|计入)|〈(?:截止|单章)〉(?:先|暂时|都)?(?:跳过|忽略|略过)/u
  const reversed=/(?:从|自)〈(?:截止|单章)〉|〈(?:截止|单章)〉(?:[以之]?[前后](?!往)|以外|起|开始|为起点|往[前后])/u
  const partial=/〈(?:截止|单章)〉(?:里|中)?的?(?:开头|结尾|中间|[上下前后]半|(?:第|前|后|最后)?[0-9零〇一二两三四五六七八九十百千几]+[节场段页句行])/u
  if(excluded.test(text)||declined.test(text)||reversed.test(text)||partial.test(text))return true

  // Relative excerpts, notes and conversations are not chapter selectors.
  const selection=/(?:只|仅)(?:允许|能|可|准)?(?:限于?|使用|用|看|查看|查阅?|读取?|阅读|分析|参考|根据|依据|基于|凭|按|据|以|(?=往[前后]))(?=([^,。;!?\n]{0,16}))/gu
  const relative=/^(?:我|你|[他她](?=提供|提交|交给|给|发|贴|所知|知道|当时|掌握|亲眼|亲耳)|刚才|这|那|本次|此次|上次|之前|前面|前文|上文|下文|开头|开篇|结尾|序章|序幕|终章|尾声|卷|[前后]言|往[前后]|工作板|对话|节选|片段|笔记|已提取|现有|已有|既有|当前的?(?:资料|档案|记录)|Main\b|第?[0-9零〇一二两三四五六七八九十百千]+[节场段页句行])/iu
  const enough=/(?:已有|既有|现有|当前|已登记)的?(?:人物|提取|故事)?(?:资料|档案|记录|笔记|Main\b)(?:就)?(?:够了?|好|行|足够|可以)/iu
  const withheld=/(?:不|别|勿|无需|无须|禁止)[^,。;!?\n]{0,10}(?:往[前后](?:看|查|读|翻)|(?:查阅?|读|看|翻到?|检索|访问)(?:本书|整|全|其他|别的|[前后]面|后续|之后|新章|其余|章节|书|接下来))/u
  return enough.test(text)||withheld.test(text)||[...text.matchAll(selection)].some(([,value])=>relative.test(value))
}

// A quoted range can narrow a read, even though quoted prose cannot grant a write.
function scope(brief){
  const text=dossierInstructions(brief.normalize('NFKC').replace(/[“”「」『』‘’"']/gu,''))
  // A chapter card used as a writing target is not a request to read the
  // corresponding draft. Preserve any independent limit on source chapters.
  const chapters=text.replace(/按(?:照)?第?\s*[0-9零〇一二两三四五六七八九十百千]+\s*章的?章卡(?=试写|续写|撰写|写)/gu,'')
  const dates=[...chapters.matchAll(bound)].map(m=>chapterNumber(m[1]))
  const rest=chapters.replace(bound,'〈截止〉')
  const listed=[...rest.matchAll(explicit)].map(m=>chapterNumber(m[1]))
  const limited=/(?:现有|已有|已登记|当前)(?:人物)?(?:资料|档案|记录)(?:就好|就行|即可|足够)|(?:原文|正文|全书|全文)(?:先)?(?:不|暂不|无需|别)|(?:不|别|禁止|勿|无需)[^，,。；;\n]{0,12}(?:读|翻|看|查|检索)(?:阅|读|整本|任何|全|原文|正文|第|前)|(?:只|仅)(?:读|看|用|限|查|根据|依据|参考)\s*(?:本章|当前|已有|现有|已登记|档案|资料|这些|指定|此处|节选|原文片段|[，,。\n]|$)/u
  if(new Set(dates).size>1||unsupportedWindow(rest,dates.length>0)||limited.test(rest)||/指定章节|从第|(?:前|后|最近|最后|开头)(?:的)?(?:几|数)章|(?:本|这|上一|下[一几]?)章(?:内|为止|即可|就好)|[0-9零〇一二两三四五六七八九十百千]+\s*(?:卷|[-~～—至到])/u.test(rest))
    throw Error('无法自动确定可读范围，明确选章请按作者指定的章号准备来源，不扩大范围')
  if([...dates,...listed].some(n=>!Number.isSafeInteger(n)||n<1))throw Error('章节范围无效')
  return {limit:dates[0],listed}
}

export function readingCutoff(text,provided){
  const {limit,listed}=scope(text)
  if(listed.length||provided!==undefined&&provided!==limit)
    throw Error('只能采用作者明确给出的截止章，未指定时省略 through_chapter')
  return limit
}

export function checkReadingLimit(brief,through,chapters=[]){
  const {limit,listed}=scope(brief)
  if(limit!==undefined&&through>limit||listed.length&&through>Math.max(...listed)||
     chapters.some(c=>c.number>through||listed.length&&!listed.includes(c.number)))
    throw Error('所选正文超出作者明确指定的阅读范围')
}

// A cutoff and a name can be adjacent. A bare 章 might itself be a surname.
const left=/(?:^|[0-9０-９零〇一二两三四五六七八九十百千]\s*章|[本这上前下后]章|章[的中里]|[（(，、：,。！？:\s]|请|把|将|给|看|一下|梳理|整理|理一理|查|核实|核对|检查|归纳|分析|记录|登记|更新|确认|总结|概括|了解|关于|人物|角色|知道|看看|说说|里|中|想问|追踪)$/u
const relation=/^(?:[（(]([^()（）]{1,48})[)）])?\s*(?:对于|对|眼中(?:的)?|眼里(?:的)?|认为|看待|认识|了解|知道|关于|如何看待|怎么看待?|相信|得知)\s*/u
const right=/^(?:$|[）)的在是有已还会怎了曾从、，,。！？?：\s]|没|到底|这个人|什么|哪些|是否|多少|看法|态度|认知|一事|变化|归入|入档)/u

export function namedPair(text,name,subject){
  return pairBinding(text,name,subject).end
}

export function pairBinding(text,name,subject){
  for(const value of [name,subject]){
    if(typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>48||/[\r\n\t]/u.test(value)||!text.includes(value))
      throw Error('请按作者原话分别提供认知持有人和对象的称呼，不使用档案 ID 或猜测的名字')
  }
  if(name===subject)throw Error('请区分认知持有人与对象')
  if(/的$|[()（）]/u.test(subject))throw Error('认知对象只填原话里的主称呼，不带括注或末尾的“的”')
  // Match complete local pairs, including repeated names and parenthesized aliases.
  let pair
  for(let i=text.indexOf(name);i>=0;i=text.indexOf(name,i+1)){
    if(!left.test(text.slice(0,i)))continue
    const tail=text.slice(i+name.length),verb=relation.exec(tail)
    if(!verb||!tail.startsWith(subject,verb[0].length))continue
    const rest=tail.slice(verb[0].length+subject.length)
    const note=/^[（(]([^()（）]{1,48})[)）]/u.exec(rest)
    const end=i+name.length+verb[0].length+subject.length+(note?.[0].length??0)
    if(!right.test(text.slice(end)))continue
    if(pair&&(pair.alias!==verb[1]||pair.subjectAlias!==note?.[1]))throw Error('同一对称呼有不同的限定，请分别确认')
    pair??={end,alias:verb[1],subject,subjectAlias:note?.[1]}
  }
  if(pair)return pair
  throw Error('需要先确定谁对谁的认知，不能调换或截短称呼')
}

// “核对原文后更新” carries the topic across an evidence check. Match only
// a complete, subjectless check joined to a filing verb. An author decision,
// another object or an unqualified “通过后” is never a bridge.
const verifiedFiling=new RegExp(
  '([，,。；;\\n]|并且?|然后)\\s*(?:请)?(?:先)?'+
  '(?:(?:经|根据原文|按原文)?(?:核实|核对|查证)(?:原文)?(?:无误)?|独立审查通过)'+
  '(?:(?:以|之)?后(?:再)?|再|并且?)\\s*(?='+change.source+')','gu')

// One unambiguous write action, optionally referring back to a topic in the
// previous clause. A separate "核对/查看" object is never a write argument.
export function writeScope(text){
  const parts=dossierInstructions(text).replace(verifiedFiling,'$1').split(/[，,。；;？！?!\n]|(?:并且?|以及|同时|接着|然后|顺便|另外|再|之后|后)(?=(?:只|仅|先|再|请|帮我|把|将|核对|核实|梳理|检查|审查|查阅|查看|阅读|看看|解释|了解|对照|分析|更新|登记|写入|录入|记入|提交|归入|保存))/u)
    .map(p=>p.trim()).filter(Boolean)
  const actions=parts.flatMap((clause,index)=>[...clause.matchAll(new RegExp(change,'gu'))].map(match=>({clause,index,match})))
  if(actions.length!==1)return
  const {clause,index,match}=actions[0]
  const before=clause.slice(0,match.index),after=clause.slice(match.index+match[0].length)
  if(/正文|稿件|台词|对白|小说里|原稿|章节里|书稿|故事里|小节标题/u.test(clause))return
  if(/核对|核实|检查|查阅|查看|阅读|对照|梳理|分析/u.test(after.replace(/(?:已|经)?(?:核实|核对|检查)(?:过|后)?的/gu,'')))return
  return {clause,index,parts,before,after}
}

// A destination can precede the action or stand in its own clause. It may
// veto a mismatched holder, never supply a name or permission by itself.
export function matchesDestination({parts,index,before,after},...holders){
  const destination=/(?:(?<!现)在|(?:给|为|替)(?!我)|向|到|进|入|至)\s*(.*?)(?:的)?(?:人物|角色|个人|技能|能力)?(?:档案|资料|Main\b)/giu
  for(const part of [...parts.slice(0,index),before,after,...parts.slice(index+1)]){
    for(const [,owner] of part.replace(bound,'').matchAll(destination)){
      const target=owner.trim()
      if(!target||holders.includes(target))continue
      // Only the existing facet-specific rules can resolve a back-reference.
      if(part===after&&/^(?:他|她|其|本人|该)$/u.test(target))continue
      return false
    }
  }
  return true
}

// A standalone chapter limit can be placed before the topic or between
// the topic and its destination. No other clause can be skipped, and the
// full, unmodified request still determines the permitted reading range.
export function precedingTopic(parts,index){
  const previous=parts[index-1]
  return standaloneCutoff(previous)?parts[index-2]:previous
}

const beliefFacet=/^的?(?:当时|原有|过去|最新|已有|当前|现有|个人|真实|具体|初始|现在|新)?(?:认知|认识|判断|看法|了解|误解|误判|印象|理解|想法|知情情况)/u

// Binding two names permits checking what the holder thinks of the
// subject. Writing across that history also needs a whole-facet request.
// Do not silently drop a claim in “认为乙还活着” or the tail of “认知中的…”.
function wholeBeliefTopic(tail,refersBack){
  const body=tail.normalize('NFKC').replace(/\s/gu,'').replace(/\(([^()]*)\)/gu,(all,note)=>
    standaloneCutoff(note)||/^.{1,48}对.{1,48}的(?:认知|看法|判断|认识)(?:仅作对照)?$/u.test(note)?'':all)
  const [topic,...dest]=body.split(/(?:到|给)(?=.*(?:档案|Main|资料))/iu)
  if(dest.length&&(dest.length!==1||!refersBack(dest[0])))return false
  if(!topic)return true
  const label=beliefFacet.exec(topic)
  if(!label)return false
  const rest=topic.slice(label[0].length)
  if(!rest||/^(?:档案|记录|变化记录|变化过程|变化历程)$/u.test(rest))return true
  return /^(?:[中里内]的?|的|及其)?(?:(?:有原文依据|已核实|核实过|可核实|可确认)的)?(?:最新|全部|所有|总体)?(?:变化|变动|发展|转变|进展|演变|过程|历程|情况|结果|内容)$/u.test(rest)
}

// Only the directory lookup can supply a verified qualifier. A filing
// destination may repeat it, but cannot introduce an alias or change the
// holder. Match the complete destination after the single write verb.
function holderFiling(text,name,alias){
  const scope=writeScope(text)
  if(!scope||!alias)return scope
  const match=/^((?:到|进|入|给|至)\s*)(.+?)((?:的)?(?:人物|角色|个人|技能|能力)?(?:档案|资料|Main)(?:里|中|内)?)$/iu.exec(scope.after)
  if(!match||![alias,name+'（'+alias+'）',name+'('+alias+')'].includes(match[2]))return scope
  const after=match[1]+name+match[3]
  const clause=scope.clause.slice(0,-scope.after.length)+after
  scope.parts[scope.index]=clause
  return {...scope,clause,after}
}

export function pairPermission(text,name,subject,title,verifiedAlias){
  const scope=holderFiling(text,name,verifiedAlias)
  if(!scope||!matchesDestination(scope,name,title))return false
  const {parts,clause,index,before,after}=scope
  const mentions=parts.filter(c=>/(?:对于|(?<!核)对|眼中|眼里|看待|认为|了解|相信).{1,48}(?:认知|判断|态度|认识|看法|了解|误解)/u.test(c))
  if(mentions.length>1||mentions.some(c=>!c.includes(name)||!c.includes(subject)))return false
  const refersBack=s=>!s.replaceAll(title,'').replaceAll(name,'').replace(
    /(?:请|帮我|替我|给我|然后|再|同时|一并|顺便|并且|并|把|将|核实|核对|确认|审查|通过|无误|后|过|已|的|结果|事实|有依据|其中|部分|这[些项次个]?|上述|新|当前|相关|变化|内容|情况|认知|判断|资料|到|入|进|他|她|其|本人|该|人物|角色|档案|里|中|一下|Main\b|\s)/giu,'')
  const direct=clause.includes(name)&&clause.includes(subject)
  const topic=direct?clause:precedingTopic(parts,index)
  if(!topic)return false
  let end
  try{end=namedPair(topic,name,subject)}catch{return false}
  // A directional relationship is not necessarily a belief (e.g. a debt).
  // Accept a locally named belief facet or an unambiguous mental-state verb.
  const suffix=topic.slice(end).split(/[（(）)]/u)[0]
  const pair=topic.slice(0,end)
  // A qualifier after the holder closes before the subject. A second
  // pair inside a comparison note must not inherit the outer write.
  if((pair.match(/[（(]/gu)?.length??0)!==(pair.match(/[）)]/gu)?.length??0))return false
  if(!beliefFacet.test(suffix)&&
     !/(?:眼中|眼里|看待|认为|了解|知道|相信|得知)/u.test(pair))return false
  if(/债务|关系|态度|约定|承诺|外貌|职业|身份档案|情节|场景|环境|正文|原稿/u.test(suffix))return false
  // Reject a second pair or a different request in the same clause. Ignore
  // an alias supplied in brackets, already resolved to this dossier above.
  const primary=topic.replace(/[（(][^（）()]*[)）]/gu,'')
  if((primary.match(/(?:对于|(?<!核)对|眼中|眼里|看待|认为|相信)/gu)??[]).length>1)return false
  // A separate subject qualifier cannot be treated as a display hint.
  if(parts.some(s=>s!==topic&&s!==clause&&/^(?:关于|有关|围绕)|为主$/u.test(s)))return false
  const whole=direct&&before.length>=end?before:topic
  if(!wholeBeliefTopic(whole.slice(end),refersBack))return false
  if(!direct)return refersBack(before)&&refersBack(after)
  if(before.length>=end)return refersBack(after)&&!/情节|环境|剧情|设定|档案|正文/u.test(before.slice(end))
  const pos=after.indexOf(name)
  if(pos<0||!refersBack(withoutTopicLimit(after.slice(0,pos))))return false
  const rest=topic.slice(end)
  const destination=/(?:到|给|归入|写入|写进|登记)(.+)$/u.exec(rest)
  return !/正文|剧情|情节|环境|另一个|角色设定/u.test(rest)&&(!destination||refersBack(destination[1]))
}

// A write is about one concrete skill, not "ability" as a whole. Extract the
// qualifier from the user turn independently of the name supplied by a model.
export function skillTopic(text,name,provided){
  if(typeof name!=='string'||!name||name.length>48||name!==name.trim()||/[\r\n\t]/u.test(name))
    throw Error('技能需要作者所指定的人物')
  const found=[]
  for(let i=text.indexOf(name);i>=0;i=text.indexOf(name,i+1)){
    if(!left.test(text.slice(0,i)))continue
    const match=/^(?:[(（]([^（）()，,。；;\n]{1,48})[)）])?\s*的?\s*([^，,。；;！？?!\s()（）]{1,48}?)(能力|技能|本领)/u.exec(text.slice(i+name.length))
    if(!match)continue
    const [,alias,skill]=match
    if(/以及|与|和|、|的|或|分别|所有|各项|别的|哪|全部|其他|掌握|学习|使用|想要|评价|看待|关于|是否|认为|核实|了解|分析|更新|档案|对.+|跟.+/u.test(skill))continue
    found.push({skill,...alias&&{alias},phrase:name+match[0]})
  }
  if(found.length!==1||provided!==undefined&&provided!==found[0].skill&&provided!==found[0].skill+'能力'&&provided!==found[0].skill+'技能')
    throw Error('请按原话提供一位人物及其一项具体技能，不能改写、截短或同时选择多个')
  return found[0]
}

export function skillPermission(text,name,title,topic,verifiedAlias){
  const scope=holderFiling(text,name,verifiedAlias)
  if(!scope||!matchesDestination(scope,name,title))return false
  const {clause,index,parts,before,after}=scope
  // A direct reference to the preceding topic may bind a destination.
  // Do not strip other names or free prose.
  const reference=s=>{
    const body=s.trim().replace(/^(?:请|帮我|并|把|将|只|仅|也|给|再|直接|到|进(?!展)|入|在|按|已|经|核实|核对|检查|过|后|这项|这次|上述|这些|其|该|最新|相关|的|结论|结果|发现|内容|信息|变化|进展|情况|当前|确认|可确认|证实|已知|部分|事实)*/u,'')
    const dest=[...new Set([name,title])].find(n=>body.startsWith(n))
    return /^(?:的)?(?:(?:人物|角色|技能|能力)?档案|人物资料|Main|技能|能力)?(?:中|里|内)?$/iu.test(dest?body.slice(dest.length):body)
  }
  const direct=clause.includes(topic.phrase)
  const subject=direct?clause:precedingTopic(parts,index)
  if(!direct&&(!subject?.includes(topic.phrase)||!reference(before)||!reference(after)))return false
  const [prefix,suffix]=subject.split(topic.phrase)
  if(/与|及|和|另|、|其余|换成|同时|还有|顺便|情节|环境|认知|状态|关系|外貌|性格|经历/u.test(prefix+suffix))return false
  if(!direct)return /^(?:的|有何|如何|变化|经过|情况|进展|演变|发展|历程|现状|提升|过程|\s)*$/u.test(suffix)
  // Check the lead in both “在甲的档案里登记乙的技能” and “把乙的技能登记…”.
  // A name or destination before the verb must not be discarded.
  const fronted=before.includes(topic.phrase)
  const lead=(fronted?prefix:before).replace(bound,'').trim()
    .replace(/^(?:我想|我希望你?|希望你|请你?|麻烦你?|帮我|给我|替我|先|现在|立即|直接|按(?:照)?原文|根据原文|据原文|\s)+/u,'')
  if(!reference(fronted?lead.replace(/(?:把|将)$/u,''):lead))return false
  if(fronted)return reference(before.split(topic.phrase)[1])&&reference(after)
  return reference(withoutTopicLimit(after.split(topic.phrase)[0]))&&reference(suffix)
}

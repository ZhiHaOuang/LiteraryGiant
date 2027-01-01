import {chapterTopic,windowSources,windowSelection} from './summary-window.js'
import {requestedSlot,eventPrefix,progress,attribution,trackFor} from './summary-domain.js'
import {hash,objectSchema} from './contracts.js'
import {prepareSource} from './context.js'
import {chapterConflict} from './outline-receipt.js'
import {lookupIntent,dossierNumber,authorRequest,checkReadingLimit,checkRequest,readingCutoff,namedPlotEvent,writeScope,precedingTopic,withoutTopicLimit} from './outline-request.js'
import {chapterNumber} from './chapter-selection.js'
import {lookupSchema} from './outline-lookup.js'
import {aliasConflict,sameLabel,summaryDirectory} from './summary-locator.js'

export const findSchema=objectSchema({
  name:{type:'string',minLength:1,maxLength:80,description:'按作者原话填写人物称呼或事项，选章梳理时只传 section、name。完整照抄“梳理”之后的主题，保留“与”连接的两部分和“的”，不要拆成关键词。不带末尾“的变化”或“这条线索”。事件进度或规则归属填事件或规则的主题名，不带“的事件进度”“的签发资格”等字段名。按单章登记时照抄引号内原题，或原句“发生的…事件”“…的环境”里的完整事件名、地名，不含“事件”“的环境”，不另拟题。'}
})
Object.assign(findSchema.properties,{
  section:{type:'string',enum:['people','plot','world'],description:'人物认知或能力 people（默认），情节 plot，环境或设定 world。'},
  subject:lookupSchema.properties.subject,
  skill:{type:'string',minLength:1,maxLength:48,description:'人物的一项具体技能。按作者原话填写技能名，省略“能力/技能”后缀，不能同时填 subject。'},
  through_chapter:lookupSchema.properties.through_chapter
})

const domains={plot:/情节|剧情|事件|伏笔|线索|情节点/u,world:/环境|设定|世界观|规则|制度|地点|地理|物件/u}
const pairs=s=>[...new Set(Array.from(s.matchAll(/(?=([\p{L}\p{N}]{2}))/gu),m=>m[1]))]

// A shared generic word may rank a title, but cannot authorize writing to it.
// Use an exact title or multiple independent signals with a unique best match.
const compact=s=>s.normalize('NFKC').replace(/[的\s]/gu,'')
function identify(matches,name,clause){
  const terms=pairs(compact(clause)),key=compact(name)
  const ranked=matches.map(match=>{
    const title=compact(match.title)
    const overlap=terms.filter(term=>title.includes(term))
    const signal=new Set(overlap.join('')).size
    const exact=title===key
    const score=exact?Infinity:signal>=3&&overlap.length>=2&&pairs(key).some(term=>title.includes(term))?overlap.length:0
    return {match,score}
  }).sort((a,b)=>b.score-a.score)
  if(ranked[0]?.score&&ranked[0].score!==ranked[1]?.score)return ranked[0].match
}

// Unknown material between matching runs may change the actor, polarity or
// geographical scope. Only admit short, explicit refinements of the request.
function refinement(topic,before,extra,after,signing){
  if(/不|未|无|免|非|伪|假|作废|取消|撤销|改为|代替|冒充|以外|之外/u.test(extra))return false
  // Only a named signing-authority request may omit the requirement
  // between the action and its document. A denial or a different action
  // cannot grant the same write. Ordinary summaries keep the stricter rule.
  if(signing&&before.length>=2&&after.length>=2&&
     /^(?:所需要?|(?:需要?|须|必须)由?\p{Script=Han}{1,6}(?:[或和及]\p{Script=Han}{1,6})?签发)$/u.test(extra))return true
  if(topic.startsWith(before+'所需'))
    return /^(?:需要?|须|必须)(?:有|持有?|携带|出示|提供)?(?:由?\p{Script=Han}{1,4}(?:[或和及]\p{Script=Han}{1,4})?(?:签发|核发|开具|颁发))?$/u.test(extra)
  if(/第一次|首次|初次/u.test(topic)){
    if(/在.+$/u.test(before)&&/^(?:见到|遇到|遇见)/u.test(after))
      return /^(?:\p{Script=Han}{1,2}[头口边街场楼桥站馆铺店]|最?[上中下顶底内外][层侧部])$/u.test(extra)
    if(/(?:见到|遇到|遇见)$/u.test(before))
      return /^\p{Script=Han}{1,2}[工师匠士兵卫官医员巫]$/u.test(extra)
    return false
  }
  return /^(?:当[日夜晚晨天时]|时\p{Script=Han}{1,2}[塔灯钟桥门船炉台])$/u.test(extra)
}

// Broad coverage can veto a conflicting title, but cannot grant a write.
function covers(label,topic,grant=false,signing=false){
  if(label===topic)return true
  const terms=topic.replace(/(?:所需要?|第一次|首次|初次)/gu,'')
  if(terms.length<4||!label.startsWith(terms.slice(0,2))||!label.endsWith(terms.slice(-2)))return false
  if(/(?:第一次|首次|初次)/u.test(topic)&&/(?:再次|重逢|第二次|第[二三四五六七八九十0-9]次)/u.test(label))return false
  let offset=0,run=0,extra=''
  for(const c of label){
    if(terms[offset]===c){
      if(grant&&extra&&!refinement(topic,terms.slice(0,offset),extra,terms.slice(offset),signing))return false
      extra=''
      offset++;run++
    }else{
      if(run===1)return false
      extra+=c
      run=0
    }
  }
  return offset===terms.length&&run>=2
}

// A previously registered shorter author heading may cover the full label
// on a fresh extraction (or vice versa). Never merge IDs by title alone.
export function summaryConflict(reserved,id,title){
  const topic=compact(title)
  return reserved.some(r=>r.id===id||r.title&&(sameLabel(r.title,title)||covers(compact(r.title),topic)||covers(topic,compact(r.title))))
}

const lead=/^(?:请|帮我|给我|麻烦|先|只(?=把|将|核实|核对|查证|梳理|整理|分析|看看|查一下|提取)|把|将|核实|核对|查证|梳理|整理|分析|看看|查一下|一下|提取|这本书)+/u

function requestedTopic(section,text,name,directory,slot){
  const event=section==='plot'&&namedPlotEvent(text)
  if(event)return event===name?name:false
  const scope=writeScope(text)
  if(!scope||/人物档案|角色档案|人物认知/u.test(text))return false
  const {clause:part,parts,index,before,after}=scope
  const other=section==='plot'?domains.world:domains.plot
  if(/正文|稿件|人物资料/u.test(part)||other.test(part))return false
  // “只登记” narrows the action. “只有 / 只许 / 只能” in the
  // requested title narrows the rule itself and must survive matching.
  const prefix=slot&&/^(?:请|并|请帮我)?按需$/u.test(before)?'':before
  const clean=(/^(?:请|帮我|给我|麻烦|先|\s)*只$/u.test(prefix)?prefix.slice(0,-1):prefix)+after
  const here=compact(part).includes(compact(name))
  const clause=here?clean:precedingTopic(parts,index)
  if(!clause||!compact(clause).includes(compact(name))||other.test(clause)||
     !(domains[section].test(clause)||domains[section].test(part)))return false
  if(!here&&clean.replace(/(?:请|并且|并|然后|再|帮我|麻烦|把|将|按|已|核实|核对|查证|审查|确认|通过|后|原文|有依据|新|相关|其|这个|这项|该|上述|的|部分|内容|变化|结果|信息|到|进|入|情节|剧情|环境|规则|世界|设定|现有|对应|档案|Main|里|中|\s)/giu,''))return false
  const literal=clause.normalize('NFKC').trim().replace(lead,'')
    .replace(/(?:的?(?:这段|这项|到|进|入)?(?:情节|剧情|事件|环境|规则|设定|世界观|档案|Main)(?:里|中)?)+$/iu,'').trim()
  // A literal title or alias such as “前三章禁航” must not become a
  // different item “禁航”. Only remove the prefix outside the named topic.
  const limited=withoutTopicLimit(literal)
  const subject=limited===literal?literal:limited.replace(lead,'').trim()
  const label=slot?subject.replace(slot.suffix,''):subject
  if(label!==literal&&(!compact(label).includes(compact(name))||
     directory.some(row=>[row.title,...row.aliases??[]].some(n=>compact(n)===compact(literal)))))return false
  if(label.length<2||label.length>80||/(?:并且?|同时|另|以及|然后|转而|改为|[、])/u.test(label))return false
  return label
}

function titleDecision(section,text,name,candidate,directory,slot){
  const label=requestedTopic(section,text,name,directory,slot)
  if(!label)return {}
  if(aliasConflict(directory,candidate.id,candidate.title)||aliasConflict(directory,candidate.id,label))return {ambiguous:true}
  const topic=compact(label)
  // An alias or an old title can reveal ambiguity, never grant permission
  // against a differently named current Main.
  const prefix=title=>slot?.module===progress&&candidate.kind==='event'&&eventPrefix(compact(title),topic)
  const covered=directory.filter(m=>[m.title,...m.aliases??[]].some(n=>covers(compact(n),topic)||prefix(n)))
  if(covered.length>1)return {ambiguous:true}
  const signing=slot?.module===attribution&&/签发(?:资格|权限)/u.test(text)
  if(covered[0]?.id!==candidate.id||covered[0]?.title!==candidate.title||!covers(compact(candidate.title),topic,true,signing)&&!prefix(candidate.title))return {}
  // Bind the first heading to the author's topic, never let an unreviewed
  // extraction title turn an allegation into a world rule. Existing titles stay.
  return {heading:covered[0].registered||compact(candidate.title)===topic?candidate.title:label}
}

export function grantedTitle(section,text,name,candidate,directory){
  return titleDecision(section,text,name,candidate,directory).heading
}

// A quoted span is data, never permission. The entire unquoted frame must
// ask for one registration, and both chapter and target come from that frame.
function namedChapter(brief,input,single){
  if(single)return exactChapter(brief,input,single.name,single.section,single.chapter)
  const quote=brief.match(/《([^》]+)》|“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/u)
  if(!quote)return
  const title=quote.slice(1).find(Boolean)
  if(!/^[\p{Script=Han}A-Za-z0-9·]{2,40}$/u.test(title)||!/\p{L}\p{L}/u.test(compact(title))||
     /^(?:新|新增|一条|某个|这个)?(?:主题|事项|事件|规则|制度|资料|设定)$/u.test(title)||
     /登记|更新|档案|正文|提取|修改|第.+章|情节|环境|同时|然后|以及|全部|所有|全书|不要|是否|吗|能否|和|与|并|或/u.test(title))return
  const frame=brief.replace(quote[0],'#').replace(/^(?:请帮我|请|帮我)/u,'').replace(/[。.]$/u,'')
  const chapter=frame.match(/第([1-9]\d{0,5}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])章/u)
  if(!chapter)return
  const form=frame.replace(chapter[0],'@')
  const match=/^(?:(?:按|根据|依据)@(?:原文)?[，,]?(?:核实并)?登记|登记@的?)(环境(?:规则|设定)?|情节)(?:档案)?#$/u.exec(form)??
    /^(?:把|将)@的?#登记到(环境|情节)档案$/u.exec(form)
  if(!match)return
  return exactChapter(brief,input,title,match[1].startsWith('环境')?'world':'plot',chapterNumber(chapter[1]))
}

function exactChapter(brief,input,title,section,number){
  if(input&&(Object.keys(input).some(k=>!['name','section','through_chapter'].includes(k))||
    input.name!==title||input.section!==section||
    input.through_chapter!==undefined&&input.through_chapter!==number))
    throw Error('只可按作者明确指定的一章、资料域和原题登记')
  checkReadingLimit(brief,number,[{number}])
  return number
}

// A hand-written briefing cannot turn a failed lookup into another grant.
export function checkManualSummary(agent){
  const {brief,single}=authorRequest(agent,true)
  if(brief&&chapterTopic(brief))throw Error('按章节核对独立事项须先定位原题，禁止改用手工登记')
  if(brief&&namedChapter(brief,undefined,single))throw Error('单章题名登记只接受定位后的核对。定位不明请先澄清，不能改用手工提议。只读分析请省略 outline_action。')
}

function resolve(books,path,agent,input,onClarify,replay=false){
  const {section,through_chapter,subject,skill}=input
  const {text,brief,binding,single,topic}=authorRequest(agent)
  const chapter=namedChapter(brief,input,single)
  const slot=!chapter&&requestedSlot(section,text,input.name)
  const name=slot?.name??input.name
  if(chapter){
    const lookup={section,name,through_chapter:chapter}
    if(single)Object.assign(binding,{allowed:single.allowed,create_only:true,standalone:true,lookup})
    if(!binding.allowed)throw Error('没有明确的单项登记授权')
    const {opening_id:id,matches,previous}=summaryDirectory(books,path,lookup,true)
    if(single&&id&&(previous||matches.length&&!replay))
      return {status:previous?'needs_review':'existing',can_commit:false,matches:[],
        message:previous?'同题旧档依据已过期，请明确要求重新核实原档。本次未登记。':'同章已有同题档案，本次未重复登记。若需改动，请明确要更新的原档。'}
    if(!id){
      const scene=section==='world'&&matches.some(m=>m.kind==='scene'&&m.chapters.length===1&&m.chapters[0]===chapter)
      onClarify?.(binding,scene)
      const question=chapterConflict(binding,scene)??(scene?'同章场景题名有重叠。请确认是补充场景，还是另有一条规则及其适用范围。本次未登记。':
        '请先确认题名和依据范围。单章登记不能跨章改写。本次未登记。')
      return {status:'ambiguous',can_commit:false,matches:[],message:question+'不可猜测标识、改题或绕行手工提议。'}
    }
    const source=prepareSource(books,path,{brief,chapters:[chapter],through_chapter:chapter},
      {...binding,lookup,standalone:true,...previous&&{previous_summary:previous}},{id,section,title:name})
    if(single&&!source.chapters[0].paragraphs.some(line=>line.includes(name))){
      const example='请按第'+chapter+'章登记'+(section==='plot'?'情节':'环境')+'《'+name+'》。'
      return {status:'unmatched',can_commit:false,matches:[],
        message:'本章正文未逐字出现该名称，本次未登记。若这是你拟定的题名，可直接说“'+example+'”'}
    }
    return {source}
  }
  const clause=typeof name==='string'&&text.split(/[，,。；;！!？?\n]/u).find(p=>compact(p).includes(compact(name)))
  if(skill!==undefined||subject!==undefined||!Object.hasOwn(domains,section)||!domains[section].test(text)||
      !clause||!pairs(name).length)
    throw Error('请按作者原话提供情节或环境中的一个具体事项，不附加人物对象或自拟标题')
  const limit=readingCutoff(brief,through_chapter)
  const lookup={section,name,...limit&&{through_chapter:limit}}
  const {matches,total,directory,reserved,previous,through_chapter:through}=summaryDirectory(books,path,lookup,false,binding.allowed,slot?.module)
  const candidate=identify(matches,name,clause)
  if(slot&&candidate&&!(trackFor(slot.module)?candidate.kind==='summary'||(section==='plot'?['event','thread'].includes(candidate.kind):candidate.kind==='world_rule'):
    candidate.kind===(slot.module===progress?'event':'world_rule')))
    throw Error('请先确认目录项是事件或世界规则，不能用线索、地点等其他条目代填')
  const {heading,ambiguous}=candidate?titleDecision(section,text,name,candidate,directory,slot):{}
  const renew=previous&&heading===name&&candidate?.title===name
  const conflicts=renew?reserved.filter(row=>row.id!==candidate.id):reserved
  if(ambiguous||candidate&&summaryConflict(conflicts,candidate.id,heading??candidate.title))
    return {status:'ambiguous',total,matches:[],message:'无法确认该目录项与已有档案的对应关系，请先核对名称和原文版本。'}
  if(!candidate)return {status:total?'ambiguous':'unmatched',total,
    matches:matches.map(({title,kind,chapters})=>({title,kind,chapters})),
    message:total?'现有目录无法唯一定位，请核实具体标题。':'在本次范围未找到对应的有效目录项，不猜测其他条目。'}
  const {id,chapters}=candidate
  binding.allowed&&=!!heading
  if(topic&&section===topic.section&&name===topic.name&&candidate.kind===topic.kind&&candidate.title===name&&heading===name){
    binding.allowed=true
    delete binding.detail_only
  }
  const number=dossierNumber(text)
  if(number!==undefined&&number!==id)binding.allowed=false
  const title=binding.allowed?heading:candidate.title
  if(chapters.length>8)throw Error('此事项涉及八章以上，请先核对档案范围，不能忽略旧依据')
  // A first registration promotes the short heading and moves the source
  // title into aliases. Preserve this replay, but reject a different source.
  const {aliases}=directory.find(m=>m.id===id)
  const labels=hash([candidate.kind,[...new Set([title,candidate.title,...aliases])].sort()])
  const source=prepareSource(books,path,{brief,chapters,through_chapter:through},
    {...binding,lookup,labels,...renew&&{previous_summary:previous},
      ...candidate.event_positions&&{event_positions:candidate.event_positions}},
    {id,title,section,...slot&&{module:slot.module}})
  return {source}
}

export function findSummary(books,path,agent,input,store,onClarify,outline){
  const window=windowSources(books,path,agent,input)
  if(window)return windowSelection(window,store,agent,outline?.())
  const result=resolve(books,path,agent,input,onClarify)
  if(!result.source)return result
  const {source}=result
  return {status:'located',source_id:store.source(agent.id,source),title:source.summary_target.title,
    ...source.summary_target.module&&{item:trackFor(source.summary_target.module)?.label??(source.summary_target.module===attribution?'规则归属':'事件进度')},
    section:source.summary_target.section,chapters:source.chapters.map(c=>c.number),
    ...lookupIntent(source.author_request,source.author_request.previous_summary?
      '原档引文版本已过期。请按新版正文重新核实。':source.author_request.standalone?
        '仅绑定作者指定的单章与题名。':'仅定位到已有目录项。标题不是结论。')}
}

export function checkSummarySource(books,path,agent,source,commit,replay=false){
  checkRequest(agent,source.author_request,commit)
  if(path!==source.path||!source.author_request.lookup||!source.summary_target)
    throw Error('本次来源不属于当前作品或未绑定目录项')
  if(source.author_request.windowed){
    const current=windowSources(books,path,agent,source.author_request.lookup,source.summary_target.module)
    if(current?.length!==1||current[0].source.fingerprint!==source.fingerprint)throw Error('正文、题名或事项已变化，请重新定位')
    return
  }
  const result=resolve(books,path,agent,source.author_request.lookup,undefined,replay)
  // A successful renewal consumes the historical digest. Only replay
  // of its stored receipt may ignore that single difference.
  if(replay&&commit&&source.author_request.previous_summary&&result.source&&!result.source.author_request.previous_summary){
    const {fingerprint,...current}=result.source
    current.author_request.previous_summary=source.author_request.previous_summary
    if(hash(current)===source.fingerprint)return
  }
  if(result.source?.fingerprint!==source.fingerprint)throw Error('正文或档案目录已变化，请重新定位')
}

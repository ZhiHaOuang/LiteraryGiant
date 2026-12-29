import {eventBody,quotedEvent} from './planning-drift.js'
import {reportedOnly,inSpeech} from './manuscript-continuity.js'

// Work on the same flat [{number,note}] snapshot as the plan review. A plot
// boundary need not end the action. A gap or duplicate is not a safe seam.
function readCards(cards){
  const rows=new Map()
  for(const {number,note} of cards){
    if(!Number.isSafeInteger(number)||typeof note!=='string')continue
    if(rows.has(number)){rows.set(number,null);continue}
    const body=eventBody(note).replace(/(?:^|\n)\s*(?:写作提醒|作者批注|写作要求|提示|假设|待核)[：:][^\n]*/gu,'')
    const sentences=body.split(/[。！；;\n]/u).map(x=>x.trim()).filter(Boolean)
    const lines=sentences.filter(s=>!reportedOnly(note,s)||resolved(s)&&!/[“「『"]|据说|传闻|声称/u.test(s))
    rows.set(number,{number,body,lines,sentences})
  }
  return [...rows.values()].filter(Boolean).sort((a,b)=>a.number-b.number)
}

const unsettled=/(?:[?？]|假如|如果|打算|准备|设想|尚未|并未|(?<!有)没有|还未|尚待|有待|未必|可能|或许|也许|留下疑问|待核|暂定|并非|并不|不只|不止|不光|不仅|至少|例如|比如|包括但不限于)/u
const unreliable=/(?:有意|故意|刻意|隐瞒|设疑|留疑|漏报|假装)/u
const separate=/(?:另[一有]|下一(?:轮|次|场)|第[2-9二三四五六七八九十]+(?:天|日|次|轮|场)|隔[天日]|次[日晨]|翌[日晨]|新一(?:场|轮|次)|后来|改为|改问|补充|追加|再次|转而|换了|换到|分别|接着|随后|再度)/u
const anaphora=/(?:同一(?:轮|次|场|段)|那(?:一)?(?:轮|次|场)|全程|自始至终|从头到尾|复盘|回顾|回看|回想|事后核对)/u
const digit='[2-6两二三四五六]',unit='[件个项点种处样类道张枚本]'
const heading='(?:了|过)?(?:这|那|以下)?(?:(?<count>'+digit+')'+unit+'(?:事情?|问题|东西|物品|事项)?)?[：:]?'
const ask='(?:询问|盘问|问起|问及|打听|问)'
const closed=new RegExp('(?:'+[
  String.raw`(?<repeat>\p{L}{1,2})来\k<repeat>去(?:只|仅)(?:围绕|围着|绕着|涉及|有)`,
  String.raw`(?:只|仅仅?|一共|总共)(?<action>\p{L}{1,4}?)(?=了|过|`+digit+unit+'|[：:])',
  '(?:只|仅)(?<bare>'+ask+'|核对|检查)',
].join('|')+')'+heading,'u')
const count=n=>n==='两'?2:Number(n)||'〇一二三四五六'.indexOf(n)
const question=new RegExp('^'+ask+'$','u')

// Only the exhaustive side defines the comparison verb. For the other side
// accept the same predicate or the active 把/将 construction, never a bare list.
function parseList({line,part,at},other){
  const [front,...rest]=part.split('、')
  let cut=front.match(closed),action=other?.action
  const exclusive=!!cut
  if(cut){
    const {repeat,bare,action:word}=cut.groups
    action=repeat??word??bare
    if(question.test(action))action='问'
  }else if(action){
    const v=action==='问'?ask:action
    const end=rest.at(-1).match(new RegExp('(?:全都|都|逐一|全部)?'+v+'(?:了|过)?(?:个|一)?(?:遍|次)?$','u'))
    cut=end?front.match(/[把将]/u):front.match(new RegExp(v+heading,'u'))
    if(!cut)return
    if(end)rest[rest.length-1]=rest.at(-1).slice(0,end.index)
  }else return
  const n=cut.groups?.count
  const size=n?count(n):other?.items.length
  if(size===rest.length+2){
    const last=rest.at(-1).split(/(?:以及|和|与)/u)
    if(last.length===2)rest.splice(-1,1,...last)
  }
  const items=[front.slice(cut.index+cut[0].length),...rest].map(s=>s.trim())
  if(items.length<2||n&&size!==items.length||new Set(items).size!==items.length)return
  if(items.some(s=>!/^[\p{L}\p{N}·]{1,16}$/u.test(s)||/(?:等[等人物事项]?|之类|诸如)$/u.test(s)))return
  return {line,exclusive,head:front.slice(0,cut.index),before:line.slice(0,at),items,action,passage:part}
}

const corrected=/(?:前|先|原|最初|第一|上[次一]).{0,8}(?:笔录|记录|口供|清单|抄本|说法|问项).{0,12}(?:漏记|错记|误记|抄错|记错|写错|录错|误写|笔误|误传|有误)/u
const correction=/(?:校正|更正|纠正|修正|改正|澄清|勘误|更改|改回|订正)/u
function resolved(line){
  return corrected.test(line)&&correction.test(line)&&!/(?:未|不|待|拟|打算|没有|准备).{0,5}(?:校正|更正|纠正|修正|澄清|勘误|订正)/u.test(line)
}
function lists(lines){
  const result=[]
  for(const [i,line] of lines.entries()){
    if(!line.includes('、')||separate.test(line)||unreliable.test(line))continue
    const previous=lines[i-1]??''
    if(unreliable.test(previous)||previous.length<12&&separate.test(previous))continue
    for(const match of line.matchAll(/[^，,]+/gu)){
      const part=match[0]
      if(!part.includes('、')||part.split('、').length>6)continue
      if(unsettled.test(line.slice(0,match.index+part.length)))continue
      const source={line,part,at:match.index}
      if(resolved(line)||resolved(lines[i+1]??''))continue
      const item=parseList(source)
      result.push({source,item,context:[previous,line,lines[i+1]??'']})
    }
  }
  return result
}

const witness=/(?:跟着|跟踪|跟随|盯着|监视|观察)([\p{L}·]{2,8}?)(?:(?:\p{L}?了)?[\d一二两三四五六七八九十]+(?:天|日|夜|小时|时辰))?[，,](?:才|就|却)?(?:发现|看到|看见|察觉)(?:他|她)/u
const when=/(?:^|[，,])(清晨|早晨|上午|正午|中午|午后|下午|傍晚|晚上|深夜|凌晨|今[晨晚夜]|昨[日夜晚])(?=[，,])/u
const place=/(?:^|[，,])(?:在|来到|到了)([\p{L}·]{2,8})(?=[，,])/u
const dependent=s=>!s||/^(?:在|于|向|到|从|把|再|又|先|只|也|却|则|还|而|接着|并|顺便|一面|一边|[\p{L}]{1,6}(?:里|中|上|旁|附近))/u.test(s)
function sameEvent(a,b){
  if(a.action!==b.action)return
  for(const context of [when,place]){
    const x=a.before.match(context)?.[1],y=b.before.match(context)?.[1]
    if(x&&y&&x!==y)return
  }
  const who=x=>x.head.replace(/(?:曾经|曾|已经|已|也|到底|总共|一共|其实|实际|原来|当时|在场|自始至终|从头到尾|全程)$/u,'')
  const speaker=who(a)
  let later=who(b)
  if(speaker&&later==='我'&&anaphora.test(b.line)&&b.before.includes(speaker)&&
    /(?:切换|转到|换成|转为|改用|切到)[^，,]{1,18}第一人称/u.test(b.before))later=speaker
  if(speaker&&later&&speaker===later&&/^[\p{L}·]{1,8}$/u.test(speaker)&&!/^(?:[你我他她它]们?(?:在|向|对|跟|把|$)|有人|众人|对方|大家|先$|再$)/u.test(speaker)){
    return {same:anaphora.test(b.line),speaker}
  }
  // A witness can be the grammatical subject of the recap. Bind the person
  // followed to an explicit earlier actor; don't equate two bare pronouns.
  const seen=(b.before+b.head).match(witness),person=seen?.[1]
  if(!person||later&&!/^(?:才|就|却)?(?:发现|看到|看见|察觉)(?:他|她)$/u.test(later)||/^[你我他她它]们?$/u.test(person))return
  const rest=b.before.slice(seen.index+seen[0].length).split(/[，,：:]/u).slice(1)
  if(!rest.every(dependent))return
  if(speaker===person)return {same:true,speaker:person}
  if(speaker)return
  const prior=a.before.split(/[，,：:]/u)
  const start=prior.findLastIndex(s=>s.startsWith(person)&&/^(?:也|却|先|在|向|则|又|正|已|并)/u.test(s.slice(person.length)))
  if(start<0||!prior.slice(start+1).every(dependent))return
  return {same:true,speaker:person}
}

// Match common topics first, in any order. A shared topic is deliberately
// not a contradiction even when the aspect or phrasing differs.
const topic=s=>s.replace(/(?:多少|几许|是否|何时|几时|多高|多远|多长|在哪|如何|[哪几]个)/gu,'')
function similar(a,b){
  if(a===b)return true
  const x=topic(a),y=topic(b)
  for(let i=0;i+1<x.length;i++)if(y.includes(x.slice(i,i+2)))return true
  return false
}
function dimension(s){
  if(/(?:是否|有没有|(.)(?:不|没)\1|[在与]否)/u.test(s))return 'truth'
  if(/(?:多少|几许|多[高长远大宽厚]|几[个人名件次])/u.test(s))return 'amount'
  if(/(?:何时|几时|哪天|哪日)/u.test(s))return 'time'
  if(/(?:何处|哪里|哪儿)/u.test(s))return 'place'
}

function alias(lines,x,y){
  return lines.some(line=>line.includes(x)&&line.includes(y)&&
    /(?:别称|别名|又称|又叫|俗称|也叫|另称|也称|同一件|同一样)/u.test(line)&&
    !/(?:并非|不叫|不是|否认|绝非|未必|冒充)/u.test(line))
}

function compare(a,b,earlier,chapter,context){
  const event=sameEvent(a,b)
  if(!event||chapter>earlier+1&&!event.same)return
  if(!event.same&&Math.min(a.items.length,b.items.length)<3)return
  const witnessLine=(b.before+b.head).match(witness)
  const passage=witnessLine?b.before.slice(witnessLine.index)+b.passage:b.passage
  if(passage.length>240||a.passage.length>240)return
  const pair={earlier,chapter,prior:a.passage,passage}
  if(a.items.length!==b.items.length){
    // An open subset is compatible with a longer list. An exhaustive subset
    // of the same, explicitly identified event must account for the extra item.
    const [short,long]=a.items.length<b.items.length?[a,b]:[b,a]
    if(!event.same||!short.exclusive||!short.items.every(x=>long.items.includes(x)))return
    const extra=long.items.filter(x=>!short.items.includes(x))
    return {hard:true,issue:{...pair,reason:event.speaker+'的同一次记录有一处限定为 '+short.items.length+' 项，另一处还包括「'+extra.join('、')+'」。是否缺少说明？'}}
  }
  // Remove exact matches first, then require an unambiguous correspondence
  // for every shared topic. A greedy match can invent a change after a reorder.
  const before=a.items.filter(x=>!b.items.includes(x)),after=b.items.filter(y=>!a.items.includes(y))
  const links=before.map(x=>after.filter(y=>similar(x,y)))
  if(links.some(pair=>pair.length>1))return
  const matched=new Set(links.flat())
  if(matched.size!==before.length-1||!links.some(pair=>!pair.length))return
  const x=before[links.findIndex(pair=>!pair.length)],y=after.find(item=>!matched.has(item))
  const kind=dimension(x),other=dimension(y)
  // Never turn a possible synonym into a decision simply because the
  // strings differ. Require different kinds of question or an express denial.
  const denied=(list,item)=>list.line.slice(list.line.indexOf(list.passage)+list.passage.length)
    .match(/(?:没(?:有)?|并未|从未|未曾)(?:问起|问及|提及|打听|询问|提到|提起|问|提)(?:过)?([^，,]+)/u)?.[1]===item
  const different=(kind&&other&&kind!==other)||denied(b,x)||denied(a,y)
  if(alias(context,x,y)||!different&&kind&&kind===other)return
  if(a.items.length===2&&!different)return
  const issue={...pair,
    reason:event.speaker+'的两段记录分别包含「'+x+'」和「'+y+'」。后文限定的范围包括前次行动吗？'}
  return {issue,hard:!!(event.same&&different)}
}

function comparisons(rows){
  const results=new Map(),history=[]
  for(const row of rows){
    if(history.at(-1)?.number!==row.number-1)history.length=0
    const current=lists(row.lines)
    for(const next of current){
      // Beyond an adjacent chapter require an explicit recap and exactly one
      // matching earlier event. Do not join two unrelated visits by proximity.
      const recap=anaphora.test(next.source.line)
      const matches=[]
      for(const past of recap?history:history.slice(-1))for(const old of past.lists){
        if(!old.item&&!next.item)continue
        const a=old.item??parseList(old.source,next.item)
        const b=next.item??parseList(next.source,old.item)
        if(!a||!b||!sameEvent(a,b))continue
        matches.push({a,b,past,old})
      }
      const adjacent=matches.filter(m=>m.past.number===row.number-1)
      for(const {a,b,past,old} of adjacent.length?adjacent:matches.length===1?matches:[]){
        const result=compare(a,b,past.number,row.number,[...old.context,...next.context])
        if(!result)continue
        const key=row.number+'-'+result.issue.reason
        if(!results.has(key)||result.hard)results.set(key,result)
      }
    }
    history.push({number:row.number,lists:current})
  }
  return [...results.values()]
}

export function enumerationFindings(cards){
  return comparisons(readCards(cards)).filter(x=>x.hard).map(x=>x.issue)
}

// The narrator can know who gave an order before the viewpoint character
// does. A leap to a specific principal needs an evidence check, not a veto.
const inferred=/(?:据此|由此|因此|因而|随即|凭借?|根据|仅靠|单靠)[^，,]{0,25}(?:[，,](?<observer>[\p{L}·]{0,8}?)(?:便|就|才|随即)?)?(?:认定|断定|确认|确定|确信|查明|判定|笃定|断言)/u
const assigned=/^.{0,15}?(?:是|由|受|奉)([\p{L}·]{2,8}?)(?:派(?:来|出|遣|去)|指使|授意|命令|主使|所为|下令|之命|之托)/u
const principalOf=/^(?:幕后主使|幕后人|主谋|派[\p{L}·]{1,6}来的人?|下令的人)(?:就|正)?是([\p{L}·]{2,8})$/u
// A bystander seeing a signature gives no one else knowledge of an order.
const uncertain=/(?:没|未|不曾|否认|无从|无法|假称|伪造|仿造|虚构|假冒|以为|梦见|谣言|并非|如果|假使|尚待|或许|可能|是否|也许|猜想|假设|(?:说|说起|说道|声称|询问)[，,：:]|[？?])/u
const command=/(?:委托书|委任书|派遣书|授权书|委派书|任命书|委托状|指令|手令|口谕|调令|密令|命令|军令|派令)/u
const instructed=/^(?:亲口|当场|亲自)?(?:吩咐|授意|指使|派遣|下令|命令|命[他她人]|派[人来出去的了]|之命|之托|委派)/u
const signed=/^(?:的|本人|亲自|亲手)?(?:亲笔|署名|落款|签[名字章署]|具名|盖印)/u
function uncertainAccount(text){
  return uncertain.test(text)||unreliable.test(text)||reportedOnly(text,text)
}
function directOrder(line,principal){
  if(!line||uncertainAccount(line))return false
  const at=line.indexOf(principal)
  if(at<0)return false
  // Retain in-scene signed orders and explicit admissions of the principal.
  const before=line.slice(0,at),after=line.slice(at+principal.length)
  return !before&&/^在.{0,8}(?:令|委托书)上(?:签[名字章]|署名|落款|盖印)/u.test(after)||
    !/(?:听|见|看|说|称|转告|向|对|跟|给)/u.test(before)&&/(?:供认|坦白|招供|招认|承认)(?:了)?(?:主使|主谋|幕后人|幕后主使)(?:正|就)?是$/u.test(before)
}

// Only a direct witness of the order can skip review. Messages and signed
// documents can support a review, provided the named actor received them.
function learned(text,actor,principal,recipient){
  if(!actor||/^[他她你它]们?$|^我们$/u.test(actor))return
  text=spokenTo(text,actor)
  // A name itself may contain a negative particle.
  if(uncertainAccount(text.replace(actor,'甲').replace(principal,'乙')))return
  const at=text.indexOf(actor)
  if(at<0)return
  const left=text.slice(0,at),right=text.slice(at+actor.length)
  const told=/(?:告知|告诉|转告|通知)(?:了)?$/u.test(left)
  const admission=/[向对跟]$/u.test(left)&&right.match(/^(?:当面|亲口)?(?:供认|坦白|招供|招认|承认|明说)(?:了)?/u)
  if(!told&&!admission&&left&&!/[，,]$/u.test(left))return
  const passive=right.match(/^被[\p{L}·]{0,8}?(?:告知|通知)/u)
  const seen=right.match(/^(?:(?:在|借着|借助)[\p{L}·]{1,8}?)?(?:当场|当面|亲自|终于|随后|当即|早已|此前|先前)?(?:亲耳|亲眼)?(?:读到|读完|读了|看见|看到|见到|目睹|听到|听见|收到|接到)(?:了)?/u)
  if(!told&&!passive&&!seen&&!admission)return
  const content=right.slice(told?0:(admission||passive||seen)[0].length).replace(/^[，,：:]/u,'')
  const speaker=left.replace(/(?:亲口|当面|当场|明确)?(?:告知|告诉|转告|通知)了?$/u,'')
  if(told&&speaker===principal&&(/^[\p{L}·]{1,8}是(?:自己|我)派来的$/u.test(content)||/(?:派[\p{L}·]{1,12}|主使|主谋|下令[\p{L}·]{1,8})(?:正|就)?是(?:自己|我)$/u.test(content)))return 'order'
  const name=content.indexOf(principal)
  if(name<0)return
  const before=content.slice(0,name),after=content.slice(name+principal.length)
  if(/(?:[，,]|告诉|转告|看|见|听|读|收|告知|得知|说|称|认定|断定)/u.test(before))return
  const renewed=recipient&&after.match(/^(?:再次|重新)?(?:命令|下令|委派|派遣|派|委托)(.+)/u)?.[1].startsWith(recipient)
  if(instructed.test(after)||renewed){
    if(!before&&seen&&/亲耳|亲眼|目睹/u.test(seen[0]))return 'witness'
    return 'order'
  }
  if(/(?:主使|主谋|幕后人|幕后主使)(?:正|就)?是$/u.test(before))return 'order'
  if(command.test(content)&&(signed.test(after)||/(?:署名|落款|签[名字章]|具名)(?:是|为|[：:])?$/u.test(before)))return 'document'
}

// Match the actual addressee and verbal payload of direct speech. A quote
// embedded in a rumour or uttered to a different person is not a receipt.
function spokenTo(text,actor){
  const match=text.match(/^([\p{L}·]{2,24})[：:][“「『"]([^”」』"。！？\n]+)[。！]?[”」』"]$/u)
  if(!match||!actor)return text
  const [,intro,body]=match
  if(/(?:转述|复述|声称|谎称|据说|传闻|猜测|如果|假设|否认|没|未)/u.test(intro))return text
  for(const verb of ['告诉','告知','通知','对','向']){
    const recipient=verb+actor+(['对','向'].includes(verb)?'说':'')
    if(intro.endsWith(recipient))return intro.slice(0,-recipient.length)+'告诉'+actor+'，'+body
  }
  return text
}

// Use an omitted subject only in an uninterrupted reading/deduction pair.
// A fresh paragraph, second actor or distant chapter is not a binding.
function localReader(body,quote,claim){
  const at=body.indexOf(quote),to=body.indexOf(claim)
  if(!/^[，,。]$/u.test(body.slice(at+quote.length,to))||!/^[他她]?(?:据此|因此|由此|因而)/u.test(claim))return
  const reader=quote.match(/^([\p{L}·]{1,8}?)(?=读到|看到|看见|亲眼|亲耳|听见|收到|听到)/u)?.[1]
  if(reader&&!uncertainAccount(reader)&&!/(?:[和与及或们]|说|宣称|只有|只是|已经|才刚)/u.test(reader))return reader
}

// The quotation must still be true in its enclosing sentence. Scope an
// unrelated negative to its own clause, but never cut off a reporting frame.
function accountClause(event,phrase){
  const offset=event.indexOf(phrase)
  const before=event.slice(0,offset),after=event.slice(offset+phrase.length)
  if(before&&(!/[，,]$/u.test(before)||/(?:[转复]述|说|称|否认|询问|假设|如果|声辩|建议|梦见|假如|谎报|宣告|想象|传闻|[“「『"])/u.test(before)))return event
  if(after&&(!/^[，,]/u.test(after)||/(?:伪造|造假|谎言|误信|假设|虚构|捏造|撤销|作废)/u.test(after)))return event
  return phrase
}

// A shared name, object or location is not enough to identify an assignment.
// Compare explicit subjects and purposes before falling back to the common
// topic check for general orders and descriptions without a target.
// Strip aspect / direction markers, not an arbitrary leading glyph: a
// longer personal name can start with the exact same characters.
const unmodified=s=>s.replace(/^(?:当场|立即|立刻|亲自|先|赶紧|尽快|负责|马上)/u,'')
const taskText=s=>purpose(unmodified(s)).replace(/^打(?=开)/u,'')
// Compare intact objects before and after a 把/将 marker. A destination
// can follow either form but must be identical in both.
function fronted(a,b){
  const m=unmodified(a).match(/^(?:把|将|去|到|往|赴|前往)(.+)$/u)
  if(!m)return false
  const body=m[1],other=unmodified(b)
  const [left,dest]=body.split(/[去到往](.*)/u),[right,target]=other.split(/[去到往](.*)/u)
  if(dest!==target)return false
  for(let n=1;n<=3&&n<=left.length-2;n++){
    if(left.slice(-n)+left.slice(0,-n)===right)return true
  }
  return false
}
function sameJob(a,b){
  const x=taskText(a),y=taskText(b)
  if(x===y||fronted(a,b)||fronted(b,a))return true
  if(!x||!y)return false
  const aspect=(s,t)=>s[0]===t[0]&&/[好住着完妥到过了起上掉下开启]/u.test(t[1])&&sameTask(s,t)
  if(aspect(x,y)||aspect(y,x))return true
  // The same full object and a shared verb stem can be a paraphrase.
  // Reject changes of direction, reversal or a wholly different action.
  if(x.length<4||x.slice(2)!==y.slice(2))return false
  const reversal=/^[弃停撤禁解免拒失没]/u, direction=/[出入进退走回来去上下开闭]/u
  if(reversal.test(x)||reversal.test(y)||direction.test(x[1]+y[1]))return false
  const result=(s,t)=>/[住好完妥着]/u.test(s[1])&&s[0]===t[1]
  return x[0]===y[0]||x[1]===y[1]||result(x,y)||result(y,x)
}
function entrusted(role,task,verb){
  // A worker was explicitly sent to protect. A title that itself describes
  // that duty can be used, but a shared first character is not a title.
  return /^(?:派遣?|委派|指派)$/u.test(verb)&&/^[护守卫保]{2}$/u.test(role)&&taskText(task).startsWith(role[0])
}
const instruction=/(命令|命[他她人]|授意|吩咐|指派|指使|委派|派遣(?!书)|下令|派(?!遣|来|去|出|的|令))([\p{L}·]{2,})/u
function relatesToOrder(point,text,chapter){
  const statement=text.match(instruction),detail=statement?.[2]
  const subject=point?.passage.match(/(?:认定|断定|确认|确定|确信|查明|判定|笃定|断言)([\p{L}·]{1,8}?)(?:是|由|受|奉)/u)?.[1]
  const named=subject&&!/^(?:他|她|此人|这人|幕后主使|主谋|幕后人|下令的人)$/u.test(subject)
  if(named&&/是[\p{L}·]{1,8}派来的/u.test(text)&&!text.includes(subject))return false
  const earlier=point?.prior?.slice(point.principal.length).split(/[，,]/u).at(-1)
  const old=earlier?.match(instruction)
  const job=point.passage.split(point.principal).at(-1).match(/^派(?:来|去|出|遣)([\p{L}·]*?)的([\p{L}·]*)/u)
  if(named&&job?.[1]){
    // A seal or the correct addressee alone does not identify the job.
    // Keep explicit actions attached to the recipient in the evidence.
    if(!detail||withdrawn(text.slice(statement.index+statement[0].length)))return false
  }
  if(named&&detail){
    const payload=/^(?:命令|吩咐|下令)$/u.test(statement[1])&&
      /^(?:要|让)/u.test(detail)&&detail.slice(1).startsWith(subject)?detail.slice(1):detail
    const target=payload.startsWith(subject)
    const prior=old?.[2]
    const task=target?payload.slice(subject.length):payload
    // An explicit admission identifies the sender, not a second task.
    if(!job?.[1]&&target&&/^的(?:正|就)?是(?:自己|我)$/u.test(task))return !earlier||chapter>=point.earlier
    // A witness of an anonymous order cannot establish a newly asserted role.
    if(!target&&(job?.[1]||job?.[2]||/^(?:派遣?|委派|指派|命令|吩咐|授意|指使)$/u.test(statement[1])))return false
    if(job?.[1]&&!sameJob(job[1],task))return false
    if(target&&prior?.startsWith(subject)){
      if(!sameJob(prior.slice(subject.length),task))return false
      // A new role still needs a shared action, in addition to a named
      // worker and the same instruction in both sources.
      const role=job?.[2]
      if(role?.length>=2&&!job[1]&&!similar(role,task)&&!entrusted(role,task,old[1]))return false
      return true
    }
  }
  if(!earlier)return !named||text.includes(subject)
  if(!detail)return chapter>=point.earlier
  if(old&&/^(?:命[他她人]|下令)$/u.test(old[1])&&/^(?:命[他她人]|下令)$/u.test(statement[1]))
    return sameJob(old[2],detail)
  return similar(earlier,detail)
}

// A later repudiation is a question for review. It is not a decision that
// the character's conclusion is wrong or that the chapter must be edited.
function supersededEvidence(point,rows,chapter,phrase){
  const subject=point.passage.match(/(?:认定|断定|确认|确定|确信|查明|判定|笃定|断言)([\p{L}·]{2,10}?)(?:是|由|受|奉)/u)?.[1]
  for(const card of rows){
    if(card.number<chapter||card.number>point.chapter)continue
    let text=card.body??eventBody(card.note)
    if(card.number===point.chapter)text=text.slice(0,text.indexOf(point.passage))
    if(card.number===chapter)text=text.slice(text.indexOf(phrase)+phrase.length)
    for(const line of text.split(/[。！？；\n]/u)){
      if(!line||reportedOnly(line,line)||unsettled.test(line))continue
      if(command.test(phrase)&&line.includes(point.principal)&&!/(?:另[有一]|别的|其他)/u.test(line)&&
        /(?:签[名字章署]|署名|落款|文书|印章)/u.test(line)&&/(?:伪造|冒签|仿造|作废|被调包)/u.test(line))return true
      if(!subject||!line.includes(subject))continue
      const at=line.indexOf(subject)
      if(/^(?:已|已经|曾)?(?:被|遭)(?:撤回|召回|撤换|换掉|解雇|替换|遣返)/u.test(line.slice(at+subject.length))||
        /(?:撤回|召回|撤换|换掉|解雇|替换|遣返)(?:了)?(?:原来的|原先的|那名)?$/u.test(line.slice(0,at)))return true
    }
  }
  return false
}

const purpose=text=>text.replace(/^(?:再|去|来|把|将)+|的$/gu,'')
function sameTask(task,detail){
  if(!task)return true
  const action=purpose(detail)
  if(action===task)return true
  // An expanded verb can retain the same action, but the common object
  // alone cannot distinguish opposing orders such as opening/closing a gate.
  return action.length===task.length+1&&action.endsWith(task.slice(1))&&
    action.slice(0,2).includes(task[0])&&!/[不未没别禁]/u.test(action)
}

// A copy changing hands and the text of the same order can occupy two
// adjacent sentences. Require both in the quote, with a named issuer,
// a completed delivery and the subject of the order. Never infer receipt
// from a seal or a narrator's description alone.
function deliveredOrder(point,actor,phrase){
  if(point.counter||!actor||point.prior||framed(phrase)||
    /(?:[“「『"”」』]|差点|计划|本想|准备|打算|或将|没能|不曾|未曾|拒绝|声称|假冒|造假|篡改|涂改|仿制|转述|撤销|作废|伪印|调包|冒签|冒用|如果|一旦|希望|试图|据传|若|想象|另[一有]|其他|假印|涂掉|伪装|撤回|否决|否定|已失效|拒收|代签|冒名)/u.test(phrase))return false
  const parts=phrase.split(/[。；;]/u)
  if(parts.length!==2||parts.some(s=>reportedOnly(s,s)))return false
  const [receipt,order]=parts
  // "Check whether …" is an instruction, not a doubtful receipt.
  if(uncertainAccount(receipt)||uncertainAccount(order.replace(/(?:核实|查明|调查|查证|确认)([\p{L}·]{0,12})是否/gu,'核实$1')))return false
  const name=point.principal,at=receipt.indexOf(name)
  if(at<0||at!==receipt.lastIndexOf(name))return false
  const issuer=receipt.slice(at+name.length)
  const doc=issuer.match(/^(?:的)?(?:亲笔签[发署]|签[发署名]|亲笔|亲印|私印|印鉴|印信|盖印|署名)的?([\p{L}]{2,5})[，,]/u)?.[1]
  if(!doc||!command.test(doc)||!order.startsWith(doc))return false
  const delivery=issuer.slice(issuer.indexOf(doc)+doc.length)
  const transfer=delivery.match(/(?:^|[，,])(?:随后|随即|当面|亲手|又|(?:抄录|抄写|抄下|誊写|誊录|复制|复印)后)?(?:把|将)(抄本|副本|原件|原文|该令|这份命令)(?:亲手|当面)?(?:交给|递给|交到|送到|递到)([\p{L}·]+)$/u)
  if(!transfer||![actor,actor+'手里',actor+'手中',actor+'手上'].includes(transfer[2]))return false
  if(/^(?:抄本|副本)$/u.test(transfer[1])&&!/(?:抄录|抄写|抄下|誊写|誊录|复制|复印)/u.test(delivery.slice(0,transfer.index+transfer[0].indexOf(transfer[1]))))return false
  const task=order.slice(doc.length).match(/^(?:上|中)?(?:写明|明令|要求|命令?|派遣|委派|指派)([\p{L}·]{3,40})(?:[，,、]|$)/u)?.[1]
  if(!task||withdrawn(order))return false
  const target=point.passage.match(/(?:认定|断定|确认|确定|确信|查明|判定|笃定|断言)([\p{L}·]{1,8}?)(?:是|由|受|奉)/u)?.[1]
  if(!target)return false
  // Pronouns need an explicit referent, e.g. the named holder from
  // whose luggage the very same order was taken.
  const source=receipt.slice(0,at)
  const recipient=/^(?:他|她|此人|这人)$/u.test(target)?
    source.match(/从([\p{L}·]{2,8}?)(?:的|随身)?(?:行李|包袱|箱子|书箱|手中|身上|衣袋)/u)?.[1]??
    // Match the addressee of the order to the subject of the opening
    // circumstance rather than assuming every prior pronoun is that person.
    source.match(/趁([\p{L}·]{2,8}?)(?:外出|出门|下楼|离开|离席|不在|熟睡|转身|离去)/u)?.[1]:target
  if(!recipient||!task.startsWith(recipient)||task.length<recipient.length+2)return false
  const purpose=point.passage.split(name).at(-1).match(/^派(?:来|去|出|遣)([\p{L}·]*?)的/u)?.[1]
  return !purpose||sameJob(purpose,task.slice(recipient.length))
}

export function knowledgeProof(point,chapter,note,passage,rows){
  // A short excerpt can hide a negation, attribution or hypothetical.
  // Bind it to one event and check order before accepting a direct quote.
  const phrase=passage.trim().replace(/[。；;！？]+$/u,'')
  const event=quotedEvent(note,phrase)
  if(!event)return false
  const {principal}=point
  const body=eventBody(note)
  const actor=point.actor??(chapter===point.chapter?localReader(body,phrase,point.passage):null)
  if(!actor)return false
  if(/[。；;！？\n]/u.test(spokenTo(phrase,actor))){
    if(event!==phrase||!deliveredOrder(point,actor,phrase))return false
    if(chapter===point.chapter&&body.indexOf(phrase)+phrase.length>body.indexOf(point.passage))return false
    const end=chapter===point.chapter?body.indexOf(point.passage):body.length
    if(withdrawn(body.slice(body.indexOf(phrase)+phrase.length,end)))return false
    return !supersededEvidence(point,rows,chapter,phrase)
  }
  if(point.counter){
    if(point.counter==='disputed'&&(chapter<point.earlier||
      chapter===point.earlier&&body.indexOf(phrase)<body.indexOf(point.prior)+point.prior.length))return false
    const at=phrase.indexOf(point.recipient)
    if(at<0||!sameTask(point.task,phrase.slice(at+point.recipient.length)))return false
  }else if(!relatesToOrder(point,event,chapter))return false
  if(supersededEvidence(point,rows,chapter,phrase))return false
  if(chapter===point.chapter){
    if(body.indexOf(phrase)+phrase.length>body.indexOf(point.passage))return false
  }
  const channel=text=>learned(text,actor,principal,point.recipient)
  const source=channel(phrase)
  return !!source&&channel(accountClause(event,phrase))===source
}
// A signed order or direct message may have explained a review point even
// though it is not a first-hand witness. Compare both versions with the
// same proof validator as the full audit. Never infer a grant from a name.
export function hasKnowledgeChannel(point,cards){
  for(const {number,note} of cards){
    if(number>point.chapter)continue
    const body=eventBody(note)
    const stop=number===point.chapter?body.indexOf(point.passage):-1
    const prior=stop<0?body:body.slice(0,stop)
    const sentences=prior.match(/[^。；;！？\n]+[。；;！？]*[”」』"]*/gu)??[]
    for(const [i,sentence] of sentences.entries()){
      if(point.actor&&!sentence.includes(point.actor))continue
      const quote=sentence.trim().replace(/[，,]$/u,'')
      const valid=s=>s&&knowledgeProof(point,number,note,s,cards)
      if(sentences[i+1]&&command.test(sentence)&&valid(sentence+sentences[i+1]))return true
      if(valid(quote)||/[，,]/u.test(quote)&&quote.split(/[，,]/u).some(valid))return true
    }
  }
  return false
}

// Search the current, uninterrupted candidate, including earlier plots.
// A named principal may enter after the opening clause. A new named subject
// before the order ends that binding.
const dispatch=/^(?:(?:在|于|向|对)[\p{L}·]{1,18}?)?(?:亲自|随即|当即|便|又|再|就|随后|于是|曾|已|暗中)?(?:授意|派遣|指使|下令|命[他她人]|命令|令[他她其](?=借|以|把|将|去|往|赴|前往|向|带|持|先|再|随|从|按|亲自|立即)|派出|委派|派(?=[\p{L}·]{1,8}(?:去|来|往|赴)))/u

const conditional=/(?:如果|假使|假如|假设|除非|倘若|若是|(?:^|[，,])若(?=[^，,]+[，,]))/u
const framed=text=>conditional.test(text)||
  /(?:^|[，,])(?:据闻|据说|据传|听说|传闻|传言|谣传)|否认(?:[，,]|[^，,]*$)|[“「『"]|(?:[转复]述|自称|声称|据说|听说|据传|说|写道)[，,：:]/u.test(text)
const denied=/(?:并未|并不|不曾|没有|未能|从未|无法|不能|不敢|未曾|没|未)(?:据此|由此|因此|因而)?$/u
const identified=/(?:认定|断定|确认|确定|确信|查明|判定|笃定|断言)/u
function withdrawn(after){
  // A second observer can retract their own judgment in the same sentence.
  const correction=/(?:撤回|撤销|收回|否认|推翻|取消)了?(?:这|该|项|自己|刚才|先前|此前|原先|上述|先|原|份|道|一|个|条|的){0,6}(?:判断|结论|原判|认定|说法|话|命令|指令|委托|派遣|决定)|(?:判断|结论)(?:有误|错误)|(?:只是|实为|仅是|实属|原来是|不过是)[^，,]{0,8}(?:传闻|传言|谣言|猜测|假想|设想|假设|误解)/gu
  for(const part of after.split(/[，,]/u)){
    const verb=part.match(identified)
    if(verb){
      const object=part.slice(verb.index+verb[0].length)
      if(assigned.test(object)||principalOf.test(object))break
    }
    for(const m of part.matchAll(correction)){
      if(!/(?:没|未|没有|不曾|未曾|并不|并非)$/u.test(part.slice(0,m.index)))return true
    }
  }
  return false
}

// A shorter quote cannot detach an accusation from its hypothetical,
// denial or retraction. Keep full negative statements for manual review.
export function clippedAttribution(text,quote){
  const phrase=quote.trim().replace(/[。；;！？]+$/u,'')
  if(!identified.test(phrase)&&!assigned.test(phrase)&&!principalOf.test(phrase)&&
    !/(?:授意|派遣|命令|命[他她人]|令[他她其]|下令|派出|委派)/u.test(phrase))return false
  const event=quotedEvent(text,phrase)
  if(!event)return false
  const at=event.indexOf(phrase)
  const before=event.slice(0,at)
  const opening=phrase.split(/[，,]/u,1)[0]
  const lead=before.split(/[，,]/u).at(-1),verb=lead.match(identified)
  return framed(before)||denied.test(lead)||verb&&denied.test(lead.slice(0,verb.index))||
    opening!==phrase&&conditional.test(opening)||withdrawn(event.slice(at+phrase.length))
}

// The relative clause "a visitor who claims …" modifies the visitor.
// A different named subject can give an order after that introduction.
function afterIntroduction(line){
  const m=line.match(/(?:^|[，,])[\p{L}·]{0,12}自称[\p{L}·]{1,32}的[\p{L}·]{1,24}[，,]/u)
  if(!m)return line
  const end=m.index+m[0].length,intro=line.slice(0,end).replace('自称','')
  if(reportedOnly(intro,intro)||framed(intro)||unsettled.test(intro)||unreliable.test(intro)||
    /(?:说|称|转述|提及|提到|供述|报告|透露|表示|声辩|讲述|写道|答道|喊道)/u.test(intro))return line
  return line.slice(end)
}

// An explicit selection followed by an order to that person identifies
// the assignment better than an earlier generic instruction to "someone".
// This locates a question for review. It does not give the observer knowledge.
function appointment(s,principal){
  const pattern=/(?:^|[，,])(([\p{L}·]{1,12}?)(?:亲自|随即|当即|随后|便|又)?(?:选定|选中|选派|挑中|指定|点名|任命)[\p{L}·、]{2,56}(?:[，,](?:发下|交给|发给|交付|给了|赐给|递给)[\p{L}·、]{1,22})?[，,](?:并|随即|当即|又)?(?:命令?|吩咐|嘱咐|派|令)(?:他|她|其)[\p{L}·、]{2,50})(?=[，,]|$)/u
  const m=s.match(pattern)
  if(!m||m[2]!==principal)return
  const start=m.index+m[0].length-m[1].length
  const end=start+m[1].length,frame=s.slice(0,end)
  if(framed(frame)||unsettled.test(frame)||unreliable.test(frame)||reportedOnly(frame,frame)||
    /(?:未曾|不能|拒绝|想要|商议|设想|猜测|听闻|告知|告诉|转告|通知|转述|听说|提到|宣称|声称|假称|声言|[说问道称][，,：:])/u.test(frame)||
    withdrawn(s.slice(end)))return
  return m[1]
}

function previousOrder(principal,index,rows){
  const orders=[]
  for(let j=index-1;j>=0&&rows[j].number===rows[j+1].number-1;j--){
    for(const raw of rows[j].sentences){
      if(!raw.includes(principal)||inSpeech(rows[j].body,raw))continue
      const s=afterIntroduction(raw.replace(/^[”」』]/u,''))
      const picked=appointment(s,principal)
      if(picked)orders.push({earlier:rows[j].number,prior:picked,selected:true})
      let start
      for(const m of s.matchAll(/[^，,]+/gu)){
        const named=m[0].startsWith(principal)
        if(named)start=m.index
        if(start===undefined)continue
        const clause=named?m[0].slice(principal.length):m[0]
        if(dispatch.test(clause)&&!/(?:听到|听见|看见|看到|转述|听闻)/u.test(clause)){
          const end=m.index+m[0].length,frame=s.slice(0,end)
          if(unsettled.test(frame)||framed(frame)||reportedOnly(frame,frame)||withdrawn(s.slice(end))||
            /(?:未曾|不能|拒绝|想要)/u.test(frame))continue
          // A message about an order can prove receipt. It is not a second
          // independent order that would erase the earlier source.
          if(/(?:告知|告诉|转告|通知)了?[\p{L}·]{1,8}[，,：:]$/u.test(s.slice(0,start)))continue
          const prior=s.slice(start,m.index+m[0].length)
          if(prior.length<=240&&picked!==prior)orders.push({earlier:rows[j].number,prior})
          start=undefined
        }else if(!named&&!dependent(clause))start=undefined
      }
    }
  }
  const concrete=orders.filter(o=>o.selected)
  const pick=concrete.length===1&&orders.every(o=>o.selected||
    o.earlier<concrete[0].earlier&&/^命人/u.test(o.prior.slice(principal.length)))
    ?concrete[0]:orders.length===1?orders[0]:null
  if(pick)return {earlier:pick.earlier,prior:pick.prior}
}
function witnessed(index,rows,accept){
  for(let j=index-1;j>=0&&rows[j].number===rows[j+1].number-1;j--){
    if(rows[j].lines.some(s=>accept(s,rows[j].number,rows[j].body)))return true
  }
  return false
}

// Explicit counterevidence can precede a claim even without a causal
// connective. Find the same observer, principal and recipient, not a keyword
// alone. A negative witness report can be answered by another channel.
function counterexample(row,index,rows){
  for(const line of row.lines){
    if(inferred.test(line)||unsettled.test(line)||unreliable.test(line)||/[“「『"若不否]/u.test(line))continue
    const claim=line.match(/^([\p{L}·]{2,6})(?:断定|认定|判定|确信)([^，,]{4,50})/u)
    if(!claim)continue
    const [,actor,text]=claim
    const passive=text.match(/^([\p{L}·]{2,8}?)(?:这[次趟回])?(?:是)?(?:受|奉)([\p{L}·]{2,8}?)(?:指使|委托|委派|授意|之命|之托)(.*)$/u)
    const active=!passive&&text.match(/^是?([\p{L}·]{2,8}?)(?:派遣|指使|委托|委派|派)([\p{L}·]{2,})/u)
    if(!passive&&!active)continue
    const principal=passive?.[2]??active[1]
    let query
    for(let j=index-1;j>=0&&row.number-rows[j].number<=4;j--){
      if(rows[j].number!==rows[j+1].number-1)break
      for(const prior of rows[j].lines.toReversed()){
        if(!prior.includes(actor)||!prior.includes(principal)||prior.length>240||
          /(?:另一|别的|其他|并非|并未|不是|否认|听说|如果|假如|[?？])/u.test(prior))continue
        // Without an explicit name boundary require a repeated identifier.
        const recipient=passive?.[1]??active[2].match(/^([\p{L}·]{2,8}?)(?=去|来|把|将|在|于|往|向|从)/u)?.[1]??
          Array.from({length:7},(_,n)=>active[2].slice(0,8-n)).find(s=>prior.split(s).length>2)
        if(!recipient||!prior.includes(recipient))continue
        const names=prior.split(recipient)
        const boundary=names.length>2||/^(?:[，,的去来把将]|手[上中里]|$)/u.test(names[1])
        if(!passive&&!boundary&&!/[，,]$/u.test(names[0]))continue
        const task=purpose(passive?.[3]??active[2].slice(recipient.length))
        const revoked=/^(?:已|当众|亲自)?(?:撤销|收回|终止|取消)[^，,]{0,8}(?:委托|授权|委派|命令)/u.test(prior.split(principal)[1])
        const forged=/(?:手令|委托书|调令|派遣书)[^，,]{0,10}(?:伪造|冒签|作废)/u.test(prior)
        const denial=prior.split(/(?:没有|从未|不曾)(?:派遣?|委托|指使|授权)/u).slice(1).find(s=>s.startsWith(recipient))
        const missed=/(?:未|没(?:有)?)(?:读|拆)[^，,]{0,8}(?:信|函|封|原件|委托书)/u.test(prior)||
          prior.split(/[，,]/u).some(s=>s.includes(principal)&&s.includes(recipient)&&/(?:未|没(?:有)?)(?:听见|看见|听到|看到)[^，,]{0,24}(?:委托|派|下令|指使)/u.test(s))
        if(!revoked&&!forged&&!denial&&!missed||/(?:没有|未曾|并不)(?:撤销|取消|收回|终止|伪造|作废)/u.test(prior))continue
        // A weak match must not invalidate a direct, older order.
        const overturned=forged||revoked&&(passive||boundary)||denial&&purpose(denial.slice(recipient.length))===task
        if(!query||overturned)query={kind:'attribution',chapter:row.number,passage:claim[0],actor,principal,recipient,task,
          earlier:rows[j].number,prior,counter:overturned?'disputed':'access',
          reason:overturned?'请核对委托是否仍生效、当事人如何得知。':'前章的获知渠道有疑点，是否有另一份直接依据？'}
        if(overturned)return query
      }
    }
    // A second missed channel does not erase a direct, undisputed order.
    if(query&&!witnessed(index,rows,(s,n,body)=>n<query.earlier&&knowledgeProof(query,n,body,s,rows)))return query
  }
}

// A categorical identification can follow a comparison with no causal
// connective. Keep the comparer separate from a witness whose report is used.
function namedClaim(line){
  if(/(?:[“「『"]|若|假如|假设|未敢|不能|不敢|暂不|尚不|猜测|试图|否认|有人说)/u.test(line))return
  const m=line.match(/(?:认定|断定|确认|确定|确信|判定|笃定|断言)(?=(?:[\p{L}·]{1,8}(?:(?:是|由)[\p{L}·]{2,8}派(?:来|去|出|遣)(?:[\p{L}·]{2,14})?的|受[\p{L}·]{2,8}指使(?=[，,]|$))|(?:幕后主使|幕后人|主谋|下令的人)(?:就|正)?是))/u)
  if(!m)return
  // A deictic identification alone need not identify a particular
  // person or sender ("this is someone sent from the port").
  if(/^(?:这|那)(?:是|由)/u.test(line.slice(m.index+m[0].length)))return
  const before=line.slice(0,m.index)
  const step=before.match(/(?:^|[，,])([\p{L}·]{1,8}?)(?:(?:把|将|用|拿|同|和|与)[^，,]{1,32}?(?:一对|一比|比对|核对|对照|对比|印证)(?:完|后|过)?|(?:核对|比对|对照)[^，,]{1,24}后)[，,]$/u)
  const actor=step?.[1]??before.split(/[，,]/u).at(-1).replace(/(?:随即|当即|终于|这才|此时才|便|就|才)$/u,'')
  if(!/^[\p{L}·]{1,8}$/u.test(actor)||/(?:们|似乎|能够|无法|表示|能否|想要|声称|仍未|不是|只是|并不|不知道|[不未没])$/u.test(actor))return
  // A report in the grammatical subject is still hearsay. A document
  // among the items being compared is not the speaker.
  const assertion=step?before.slice(0,step.index)+actor+line.slice(m.index):line
  if(reportedOnly(assertion,assertion)||/(?:撤销|撤回|否定|推翻|想象|准备|暗示|据传)/u.test(before))return
  return {index:m.index,word:m[0],actor,start:before.lastIndexOf(actor)}
}

// A subsequent negative action does not negate the attribution. Keep
// governing conditions, reports and explicit retractions in scope.
function* assertionLines(raw){
  raw=raw.replace(/^[”」』]/u,'')
  let from=0
  for(const m of raw.matchAll(/[^，,]+/gu)){
    const verb=m[0].match(identified)
    if(!verb)continue
    const end=m.index+m[0].length
    const line=raw.slice(from,end)
    from=end+1
    if(denied.test(m[0].slice(0,verb.index))||framed(raw.slice(0,end))||withdrawn(raw.slice(end)))continue
    yield line
  }
}

function attributions(row,index,rows){
  const points=[]
  for(const [i,sentence] of row.sentences.entries())for(const raw of assertionLines(sentence)){
    if(inSpeech(row.body,sentence))continue
    // A denied or second-hand sighting can precede a separate affirmative
    // conclusion in the same sentence. Keep the latter open for review.
    const tail=!/[“”「」『』"]/u.test(raw)&&raw.match(/[，,]([\p{L}·]{2,8}(?:据此|由此|因此|因而)[^，,]+)$/u)
    const line=tail&&/(?:[转复]述|自称|没|未)/u.test(raw.slice(0,tail.index))?tail[1]:raw
    if(line!==raw){
      const intro=raw.slice(0,tail.index).replace(/(?:自称|[转复]述)/u,'')
      if(reportedOnly(intro,intro))continue
    }
    const inferredClaim=line.match(inferred)
    const direct=!inferredClaim&&namedClaim(line)
    if(!direct&&!inferredClaim||inferredClaim&&reportedOnly(line,line)||unsettled.test(line)||unreliable.test(line)||
      /(?:若.{0,48}才会|假设|暂不|尚不|仍不|(?:说|称|道)[：:][“「『"]|无法|无从|不足以|不能|仍难|未能|是否|不是|不敢)/u.test(line))continue
    const claim=inferredClaim??direct
    const end=claim.index+(direct?direct.word:claim[0]).length,object=line.slice(end).split(/[，,]/u)[0]
    const principal=object.match(assigned)?.[1]??object.match(principalOf)?.[1]
    if(!principal||/^(?:某人|别人|他人|其他人|有人|何人)$/u.test(principal))continue
    const prefix=line.slice(0,claim.index).split(/[，,]/u).at(-1)
    const subject=direct?direct.actor:(claim.groups.observer||prefix)
    const passage=line.slice(direct?direct.start:claim.index-Math.min(8,prefix.length),end+Math.min(36,object.length))
    const actor=/^[\p{L}·]{1,8}$/u.test(subject)&&!/(?:在|凭|听|看|拿|读|因为|之后|于是|突然|这才|终于|他们|她们|我们|你们|^[他她你它仅只]$)/u.test(subject)?subject:undefined
    const point={kind:'attribution',chapter:row.number,passage,principal,...actor?{actor}:{},
      ...previousOrder(principal,index,rows),reason:'核实视角人物当时能否锁定具体主使，区分读者所知与角色已获证据。'}
    if(!point.earlier)point.reason='请在 proofs 另引当事人此前得知主使的原句。缺过渡可引用相关早章与本句提交 conflicts，单引本句不足以核实。'
    const accept=(s,n)=>learned(s,actor,principal)==='witness'&&relatesToOrder(point,s,n)&&!supersededEvidence(point,rows,n,s)
    if([row.sentences[i-1],line.slice(0,claim.index)].some(s=>s&&(!direct&&directOrder(s,principal)||accept(s,row.number)))||
      witnessed(index,rows,accept))continue
    if(!points.some(p=>p.passage===passage))points.push(point)
  }
  if(points.length)return points
  const counter=counterexample(row,index,rows)
  return counter?[counter]:[]
}

export function crossChapterChecks(cards){
  const rows=readCards(cards)
  const weak=comparisons(rows).filter(x=>!x.hard).map(({issue})=>({kind:'enumeration',...issue}))
  return [...weak,...rows.flatMap(attributions)]
}

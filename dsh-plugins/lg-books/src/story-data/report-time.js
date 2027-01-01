// A report locates an utterance, not the event or the first time anyone
// knew about it. Only explicit cues are persisted. An absent slot within
// a timed report means "not established"; a legacy item has no report.
export const timeLabels={event:'事发',learned:'得知',spoken:'发言'}
export const timeKeys=Object.keys(timeLabels)
export function timeView({subject,event,learned,spoken}){
  return {subject,event:event?.cue??'未知',learned:learned?.cue??'未知',spoken:spoken?.cue??'未知'}
}

const reception=/听说|听到|听闻|得知|获知|获悉|才知|听人说|听人提|听见|听来|接到|接获|收到|接报|被告知|传到|打听到|才知道|才明白|才发现|才看见/u
// A short quotation such as "刚" and "我刚接到… " may point to the
// same cue. Do not equate a different adverb, date, holder or occurrence.
const clock=/^(?:刚刚|刚才|刚|昨天|昨日|前天|今早|今天|今晨|当天|当晚|清晨|黎明|傍晚|午后|昨夜|昨晚|[零〇一二三四五六七八九十百两半\d]+(?:天|日|月|年|时辰|刻钟)(?:前|后))$/u
// Do not shorten “yesterday I heard three days ago…” to “yesterday”
// when the supplied cue also contains the event's own clock.
const moreTime=new RegExp(clock.source.slice(1,-1),'u')
function multipleClocks(cue){
  const verb=reception.exec(cue)
  if(!verb)return false
  return moreTime.test(cue.slice(0,verb.index))&&moreTime.test(cue.slice(verb.index+verb[0].length))
}
export function clockPart(key,raw){
  if(key==='learned'&&multipleClocks(raw))return raw
  let part=raw.trim().replace(/[，。！？,!?]$/u,'')
  if(key==='learned')part=part.split(reception,1)[0].replace(/^我/u,'').replace(/我(?:才)?$/u,'')
  part=part.replace(/^[在于到]/u,'')
  if(part.endsWith('时')&&clock.test(part.slice(0,-1)))part=part.slice(0,-1)
  if(!clock.test(part)&&part.endsWith('才'))part=part.slice(0,-1)
  return clock.test(part)?part:raw
}
// Only strip the optional terminal stop, not negation, modal words or
// a question mark. The original subject and cues are retained as evidence.
export const subjectKey=text=>typeof text==='string'?text.replace(/[。！!]$/u,''):''
export function cueKey(key,cue,quote){
  const word=clockPart(key,cue)
  return quote.indexOf(word)===quote.lastIndexOf(word)?word:cue
}
export function sameCue(key,a,b,quote){
  if(typeof a!=='string'||typeof b!=='string'||!a||!b||!quote?.includes(a)||!quote.includes(b))return false
  return quote.indexOf(a)===quote.lastIndexOf(a)&&quote.indexOf(b)===quote.lastIndexOf(b)&&
    cueKey(key,a,quote)===cueKey(key,b,quote)
}

// “三月” can name a calendar month. “三个月” alone is a duration.
const bareDuration=/^[零〇一二三四五六七八九十百两半几多余\d]+(?:个(?:多|半)?月|(?:天|周|时辰|刻钟)(?:有余|之久)?|(?:日|月|年)(?:有余|之久))$/u
const clause=/[，,。！？!?；;“”「」：:\n]/u
const tidy=s=>typeof s==='string'&&s===s.trim()&&!!s&&!/[\p{Cc}\u2028\u2029]|^(?:未知|不明|没有|不详|未提及|不确定)$/u.test(s)
const at=(evidence,n)=>Number.isSafeInteger(n)&&n>0&&evidence[n-1]?.quote

// A locality check is a veto, not a substitute for independent reading.
// A date in "yesterday I heard ..." cannot date the event in a report.
// If the text explicitly gives two clocks, keep the other one admissible.
function learnedCue(quote,cue){
  const i=quote.indexOf(cue)
  const right=quote.slice(i+cue.length).split(clause,1)[0]
  return reception.test(cue)||/^(?:[我他她们才刚就也又都曾方只便还亲耳]{0,5})(?:听说|听到|听闻|得知|获知|获悉|接到|接获|收到|接报|被告知|才知道)/u.test(right)
}

// Do not transfer an adjacent scene cue inside a quotation, or pull a
// date next to the reported action back out onto the act of speaking.
function phraseRole(quote,cue,subject){
  const i=quote.indexOf(cue),j=quote.indexOf(subject)
  if(j<i+cue.length)return
  const bridge=quote.slice(i+cue.length,j)
  if(/^[，,、\s]?[^。！？：:“”「」]{0,18}?(?<!听|据|传)(?:说|说到|感叹|报告|禀报|转述|提到|答|问|道)(?:道)?[，,:：\s“「]/u.test(bridge))
    return 'spoken'
  if(/^(?:的|已|就|便|时|有|[，,、\s]){0,4}$/u.test(bridge))return 'event'
}

export function checkTiming(fact,evidence){
  const timing=fact.timing
  if(!timing)return
  const {subject,report}=timing
  const words=at(evidence,report)
  if(fact.voice!=='人物说法'||!fact.by||!words||!tidy(subject)||!subjectKey(subject)||!words.includes(subject))
    throw Error('timing 只用于有署名的人物说法。subject 须逐字摘自 report 所指的发言原句，写一件具体的事。')
  const seen=[]
  for(const key of timeKeys){
    if(!Object.hasOwn(timing,key))continue
    const {cue,ref}=timing[key]??{}
    const quote=at(evidence,ref)
    if(!quote||!tidy(cue)||!quote.includes(cue))
      throw Error(timeLabels[key]+'时间须从对应 evidence 的一条原引逐字摘取，无依据时省略该项。')
    if(quote.indexOf(cue)!==quote.lastIndexOf(cue))
      throw Error(timeLabels[key]+'的时间短语在原引中重复出现。请多摘几个字，明确指向哪个动作。')
    if(bareDuration.test(cue))
      throw Error('时长本身不能定位时间。请摘取含起算事件或前后关系的原文短语，若无法定位则省略。')
    if(key==='learned'&&multipleClocks(cue))
      throw Error('得知短语包含多个时间。请只摘修饰获知动作的时间，事发线索另列。')
    const point=evidence[ref-1],word=cueKey(key,cue,quote)
    if(seen.some(other=>other.word===word&&other.point.document_id===point.document_id&&
        other.point.paragraph===point.paragraph&&(other.quote.includes(quote)||quote.includes(other.quote))))
      throw Error('同一处时间词不能同时证明事发、获知或发言。分别给出包含指向的短语。')
    seen.push({point,quote,word})
    if(cue===subject||cue===fact.by||key==='learned'&&/^(?:我|他|她)?(?:听说|得知|获悉|收到|接到|接报|获知)$/u.test(cue))
      throw Error('动作或人名本身不能标记时间。没有时间词时省略该时间。')
    if(key==='event'&&!quote.includes(subject))
      throw Error('事发时间的原引须同时出现 subject 所述动作。只有发言背景或他人获知的时间时省略 event。')
    const role=phraseRole(quote,cue,subject)
    if(key==='event'&&role==='spoken')throw Error('该时间修饰发言背景，不是所述事件的时间。请核对 spoken。')
    if(key==='spoken'&&role==='event')throw Error('该时间修饰所述动作，请核对 event，不要补作发言时间。')
    if(key!=='learned'&&learnedCue(quote,cue))
      throw Error('这处时间词修饰了获知信息的动作，不能当作事发或发言时间。请核对 learned。')
    if(key==='learned'&&!learnedCue(quote,cue)&&!reception.test(quote.slice(0,quote.indexOf(cue)).split(clause).at(-1).slice(-4)))
      throw Error('得知时间需有该发言人获知消息的依据。请把收到或听说的动作一同引入，否则省略 learned。')
  }
}

// Compare the author's actual choice, never a member's later paraphrase.
// Explicit headings and a dated action in the selected title are commitments.
// A chapter mentioned in passing, a premise or a condition is not.
import {chapterNumber} from './planning-contract.js'
import {alignedEvent,eventConflict} from './event-alignment.js'
const label=String.raw`第?\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*`
const marker=new RegExp('(?:^|[；;。，、,\\n])\\s*(?:[-*•]\\s*)?(?:(?:章节卡|章卡|分章|细纲|章节安排|分章安排)\\s*[：:]\\s*)?'+label+'(?:章?\\s*[—–~～至到-]\\s*'+label+')?章\\s*[：:·、.\\-]?\\s*','gu')
// Test each promise independently. A matching first action must not hide
// a change of actor in the second one. Preserve quoted or parenthetic text.
function chapterPromises(text){
  const result=[],closers=[]
  const pairs={'“':'”','‘':'’','「':'」','『':'』','（':'）','(':')','"':'"'}
  let part=''
  for(const ch of text){
    if(closers.length&&ch===closers.at(-1))closers.pop()
    else if(pairs[ch])closers.push(pairs[ch])
    else if(!closers.length&&/[；;。\n]/u.test(ch)){
      if(part.trim())result.push(part.trim())
      part=''
      continue
    }
    part+=ch
  }
  if(part.trim())result.push(part.trim())
  return result
}

export function planAnchors(candidate){
  const original=candidate?.basis?.previous
  const selected=original?.selected&&original.alternatives.find(a=>a.id===original.selected)
  if(!selected)return []
  const anchors=new Map()
  const dated=new RegExp('(?:^|[，,；;：:])\\s*(?:把|将)?([^，,；;：:。？?]{2,28}?)(?:推迟|延后|提前|安排|定|挪|移|放)(?:到|至|在)\\s*第\\s*'+label+'章(?:$|[，,；;。])','gu')
  for(const m of (selected.title??'').matchAll(dated)){
    const expected=m[1].trim(),from=chapterNumber(m[2])
    if(!from||/若|可能|假如|如果|是否|不要|不必|暂定/u.test(expected))continue
    anchors.set(JSON.stringify([from,from,expected]),{from,to:from,expected})
  }
  for(const beat of selected.beats){
    const parts=[...beat.matchAll(marker)]
    for(const [i,m] of parts.entries()){
      const from=chapterNumber(m[1]),to=m[2]?chapterNumber(m[2]):from
      const body=beat.slice(m.index+m[0].length,parts[i+1]?.index).trim()
        .replace(/^(?:的)?(?:情节与转折|剧情与转折|核心事件|主要情节|情节梗概|情节|剧情|转折|安排)\s*[：:]\s*/u,'')
      if(!from||to<from)continue
      const promises=to>from?[body.replace(/[；;。\n]+$/u,'').trim()]:chapterPromises(body)
      for(const expected of promises){
        if(!expected)continue
        if(/^(?:之[前后]|以后|以前|起(?:至|算|，)|若|如[果有]|假如|假设|原文|缺(?:失|正文)|未读|无正文|待核|已写|接第\s*\d+\s*章|(?:备选|可选|依据|来源|注|备注|写作提醒)[：:])/u.test(expected))break
        anchors.set(JSON.stringify([from,to,expected]),{from,to,expected})
      }
    }
  }
  return [...anchors.values()].sort((a,b)=>a.from-b.from||a.to-b.to)
}

const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
const caution=/(?:没有|并非|取消|放弃|否认|推迟|延后|挪到|拒绝|改到|未|不)/u
// A writing note can follow the event on the same line. Preserve speech
// verbatim and keep offsets in UTF-16, also for a non-BMP character.
const memo=/(?:^|(?<=[。！？!?」』”’"]))[ \t　]*(?:(?:写作提醒|写作提示|写作要求|作者备注|作者批注|执笔提醒|写法|备忘)[：:]|【(?:写作提醒|写作提示|写作要求|作者备注|作者批注|执笔提醒|写法|备忘)】)[^\n]*/gmu
function withoutWritingNotes(text){
  const masked=text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"/gu,
    s=>s.slice(0,-1).replace(/[^\n]/g,'·')+s.at(-1))
  for(const match of [...masked.matchAll(memo)].reverse()){
    text=text.slice(0,match.index)+text.slice(match.index+match[0].length)
  }
  return text
}
export function eventBody(note){
  // A quote from the original proposal in a source note is not enactment.
  const marked=[...note.matchAll(/【(?:章内事件|核心事件|主要事件|本章内容|梗概|草案事件|章末去向|章末钩子)】\s*([^【]+)/gu)]
  const body=marked.length?marked.map(m=>m[1]).join('\n'):note.replace(/【(?:依据|来源|原案|原方案|待核实|边界|复核|备注)】[^【]*/gu,'')
  return withoutWritingNotes(body.replace(/(?:^|\n)\s*(?:原方案|原计划|依据|来源|备注)[：:][^\n]*/gu,''))
}
// Use the full event around a unique quote. An omitted actor, negation
// or a second occurrence makes a prior decision unsafe to transfer.
export function quotedEvent(note,quote){
  const text=eventBody(note),phrase=quote.trim().replace(/[。；;！？]+$/u,'')
  const at=text.indexOf(phrase)
  if(!phrase||at<0||at!==text.lastIndexOf(phrase))return
  const boundary=/[。；;！？\n]/u
  return (text.slice(0,at).split(boundary).at(-1)+phrase+text.slice(at+phrase.length).split(boundary)[0]).trim()
}
const eventText=note=>norm(eventBody(note).replace(/宣(?:告|布)(?:向|与|对)[^，；。\n]{1,16}?开战/gu,'宣战'))
function matches(text,term){
  const at=text.indexOf(term)
  return at>=0&&!caution.test(text.slice(Math.max(0,at-4),at))
}

// Text overlap is a lead for human review, never a semantic verdict. Require
// two independent spans in the same card before counting a paraphrase as a
// related passage. A repeated character name alone cannot prove a move.
function related(text,expected){
  if(expected.length<4||expected.length>80||caution.test(expected))return false
  let covered=0,hits=0
  for(let i=0;i<expected.length-1;){
    let n=Math.min(expected.length-i,8)
    while(n>=2&&!matches(text,expected.slice(i,i+n)))n--
    if(n<2)i++
    else {
      const at=text.indexOf(expected.slice(i,i+n))
      text=text.slice(at+n)
      hits++;covered+=n;i+=n
    }
  }
  return hits>=2&&covered/expected.length>=0.6
}

function elsewhere(cards,term){
  if(term.length<3||term.length>80)return
  if(caution.test(term)){
    const hits=cards.filter(c=>matches(c.text,term))
    if(hits.length===1)return {chapter:hits[0].number,phrase:term}
    return
  }
  for(let n=Math.min(term.length,12);n>=Math.max(3,Math.min(12,Math.ceil(term.length/2)));n--){
    const matchesByChapter=new Map()
    for(let i=0;i+n<=term.length;i++){
      const phrase=term.slice(i,i+n)
      // Do not grant edit access to a second chapter just because its
      // subject and first verb share a short prefix with this one.
      if(n===3&&term.length>n&&(i===0||cards.filter(c=>c.text.includes(phrase.slice(0,2))).length>1))continue
      for(const c of cards)if(matches(c.text,phrase))matchesByChapter.set(c.number,phrase)
    }
    if(matchesByChapter.size>1)return
    if(matchesByChapter.size===1){
      const [[chapter,phrase]]=matchesByChapter
      return {chapter,phrase}
    }
  }
}

// A multi-chapter promise may be distributed across several scenes. Look
// for distinct spans in the dated cards, never in the outline alone.
function distributed(cards,term){
  if(term.length<8||term.length>500)return false
  const spans=new Set(),chapters=new Set()
  for(let i=0;i<term.length-1;i++){
    const word=term.slice(i,i+2)
    for(const c of cards)if(matches(c.text,word)){spans.add(word);chapters.add(c.number)}
  }
  return chapters.size>=2&&spans.size>=Math.max(5,Math.min(8,term.length*.32),term.length*.13)
}

const conditional=/(?:只在|仅在|只有|若|如果|须经|需经|视作者|待作者|经作者|改为|替代|不再安排|暂不兑现|取消)/u
function changedConditions(expected,rows){
  if(conditional.test(expected))return []
  const changes=new Map()
  for(const row of rows){
    for(const clause of row.note.split(/[；;。\n]|(?<!确认|核实|同意|决定)[，,]/u)){
      if(!conditional.test(clause)||!/(?:作者.{0,10}(?:确认|决定|核实|同意)|(?:待|需)核实|改为|替代|不再安排|暂不兑现)/u.test(clause))continue
      const text=norm(clause),term=norm(expected)
      if(term.length<2||text.length>500)continue
      // A character choosing a tactic inside a scene is not a change to
      // the author's plan. Require the displaced event, not just a shared
      // subject or a word from the replacement after “改为”.
      const swap=clause.match(/(?:把|将)([^，；。]{2,40}?)改为/u)
      const explicit=/作者|待核实|原定|原本|原案|原计划|原先安排/u.test(clause)
      const object=swap&&norm(swap[1])
      const shortEvent=object&&expected.split(/[，,；;：:。\n]/u).some(part=>norm(part).endsWith(object))
      if(object&&!explicit&&!shortEvent&&object.length<4)continue
      search:for(let n=Math.min(8,term.length);n>=2;n--)for(let i=0;i<=term.length-n;i++){
        const phrase=term.slice(i,i+n).replace(/^[的与和将把]|[的与和在于]$/gu,'')
        if(phrase.length<2||!text.includes(phrase)||/^(?:落地|之时|情节|人物|本章|处理|原定|出现|确认|原文|问题|结算|安排|结果|如果|否则|要求|原案|其他|条件|阶段|保留|原有)$/u.test(phrase))continue
        // The same actor can change tactics while honouring the original beat.
        // A bare actor followed by “改为” is not evidence the payoff changed.
        if(!explicit&&/改为|替代/u.test(clause)){
          if(object&&!object.includes(phrase))continue
          if(phrase.length<=3&&term.length>phrase.length&&!shortEvent)continue
        }
        if(!changes.has(text))changes.set(text,{chapter:row.number,phrase,proposal:clause.trim(),...row.outline?{outline:true}:{}})
        break search
      }
    }
  }
  return [...changes.values()]
}

// A named arrival and a closing dilemma have a stronger temporal meaning than
// a loose set of shared words. Flag only explicit contrasts, not the absence
// of a passage from a page that has not been drafted.
function dilemma(text){
  for(const clause of text.split(/[；;。\n]/u)){
    const pair=clause.match(/([^，,：:]{2,38})[，,]?还是([^，,：:]{2,38})/u)
    if(!pair)continue
    const a=norm(pair[1].replace(/^.*(?:选择|是|究竟|要么)/u,''))
    const b=norm(pair[2].replace(/(?:的选择|的抉择|的问题)$/u,''))
    if(a.length>=2&&b.length>=2)return {clause:clause.trim(),a,b}
  }
}

function shiftedOutline(anchor,anchors,plots,scoped){
  const {from,to,expected}=anchor
  const here=plots.filter(p=>p.from<=to&&p.to>=from)
  if(from===to||!here.length||!here.every(p=>p.summary))return
  if(/结尾|收束|尾声|终局|结束|结局|章末/u.test(expected)){
    const original=dilemma(expected)
    const next=dilemma(here.at(-1).summary)
    if(original&&next){
      const overlaps=[original.a,original.b].some(s=>Array.from(s.slice(1),(_,i)=>s.slice(i,i+2))
        .some(w=>next.a.includes(w)||next.b.includes(w)))
      if(!overlaps)return {kind:'dilemma',proposal:next.clause,outline:true}
    }
  }
  for(const clause of expected.split(/[，,；;。\n：:]/u)){
    const subject=clause.trim().match(/^([\p{L}\p{N}·]{4,14}?)(?:出现|登场|现身|抵达|到达|到场|赶到|进城|入城|来到|闯入|露面|归来|到访)/u)?.[1]
    if(!subject||/如果|是否|可能|或者|待定|计划|随后|终于|首次|突然|准备|开始|之前|之后|已经|再次|^若|^当/u.test(subject))continue
    const phrase=norm(subject)
    if(anchors.some(a=>a!==anchor&&norm(a.expected).includes(phrase))||
      here.some(p=>p.text.includes(phrase))||scoped.some(c=>c.text.includes(phrase)))continue
    const elsewhere=plots.filter(p=>p.summary&&matches(eventText(p.summary),phrase))
    if(elsewhere.length!==1)continue
    const [plot]=elsewhere
    const proposal=plot.summary.split(/[；;。\n]/u).find(s=>norm(s).includes(phrase))
    if(proposal)return {kind:'outline-move',phrase,actualFrom:plot.from,actualTo:plot.to,proposal:proposal.trim(),outline:true}
  }
}

export const requiresOrder=expected=>/[；;。]\s*[\p{L}]{0,12}在[此这]之前[，,、\p{L}]/u.test(expected)

export function comparePlan(anchors,board,outline,staging=false){
  if(!anchors?.length)return
  const cards=board.beats.flatMap(b=>b.chapters.map(c=>({number:c.number,text:eventText(c.note),note:c.note})))
  const plots=outline?outline.map(s=>({...s,text:norm(s.title)+' '+eventText(s.summary)})):board.beats.filter(b=>b.chapters.length).map(b=>({
    text:norm(b.title)+' '+eventText(b.note??''),from:b.chapters[0].number,to:b.chapters.at(-1).number
  }))
  const findings=[]
  let exact=0,similar=0
  for(const anchor of anchors){
    const {from,to,expected}=anchor
    const scoped=cards.filter(c=>c.number>=from&&c.number<=to)
    const term=norm(expected)
    const notes=plots.filter(b=>b.from<=to&&b.to>=from&&b.summary).map(b=>({number:Math.max(b.from,from),note:b.summary,outline:true}))
    const changes=changedConditions(expected,[...scoped,...notes])
    if(changes.length){
      findings.push(...changes.map(change=>({...anchor,...change,kind:'conditional'})))
      continue
    }
    const shifted=shiftedOutline(anchor,anchors,plots,scoped)
    if(shifted)findings.push({...anchor,...shifted})
    if(scoped.length!==to-from+1){
      if(!staging)findings.push({...anchor,kind:'missing'})
      continue
    }
    if(to>from&&term.length>=3){
      const hits=plots.filter(b=>matches(b.text,term))
      if(hits.length===1){
        const [plot]=hits
        if(plot.from!==from||plot.to!==to){
          findings.push({...anchor,kind:'range',actualFrom:plot.from,actualTo:plot.to})
          continue
        }
        // A restored summary may quote the contract verbatim. Long promises
        // still need support in the actual cards, even after an author veto.
        if(!outline||term.length<8){exact++;continue}
      }
    }
    if(term&&scoped.some(c=>matches(c.text,term)||eventBody(c.note).split(/[，,；;。！？\n]/u).some(s=>matches(norm(s),term)))){exact++;continue}
    const conflict=from===to?eventConflict(expected,eventBody(scoped[0].note)):undefined
    if(conflict){findings.push({...anchor,kind:'check',explicit:true,reason:conflict});continue}
    if(term&&scoped.some(c=>c.text.includes(term))){findings.push({...anchor,kind:'check',explicit:true,reason:'原定事件前出现否定或改期措辞'});continue}
    const aligned=from===to?alignedEvent(expected,eventBody(scoped[0].note)):undefined
    if(aligned===null){findings.push({...anchor,kind:'check'});continue}
    // Matching both events in different cards proves nothing about "before".
    // Route explicit relative order through the existing read-only comparison.
    const order=to>from&&requiresOrder(expected)
    if(aligned??(scoped.some(c=>related(c.text,term))||to>from&&distributed(scoped,term))){
      if(order)findings.push({...anchor,kind:'check',order:'before'})
      else similar++
      continue
    }
    if(aligned===false){findings.push({...anchor,kind:'check',explicit:true,reason:'人物分工或分歧未与原案对齐'});continue}
    const other=elsewhere(cards,term)
    if(other&&(other.chapter<from||other.chapter>to))findings.push({...anchor,kind:'moved',...other})
    else findings.push({...anchor,kind:'check',...order?{order:'before'}:{}})
  }
  return {total:anchors.length,exact,similar,findings}
}

// The draft viewer and the timeline must highlight the same source and
// destination chapters, not the next page waiting to be written.
export function touchesDraft(f,from,to=from){
  return !!f.affected?.some(n=>n>=from&&n<=to)||f.from<=to&&f.to>=from||f.earlier>=from&&f.earlier<=to||f.chapter>=from&&f.chapter<=to||f.actualFrom<=to&&f.actualTo>=from
}

export function driftLabel(item){
  if(item.schedule)return '改期已确认，核对情节内容 · '+(item.reason||'新日期内的章卡尚不足以证明约定已兑现')
  if(item.kind==='continuity')return item.reason
  if(item.kind==='declared')return '第 '+item.chapter+' 章拟调整 · '+item.reason
  if(item.kind==='conditional')return '「'+item.phrase+'」出现新条件或替代安排'
  if(item.kind==='outline-move')return '分段只在'+anchorLabel({from:item.actualFrom,to:item.actualTo})+'提到「'+item.phrase+'」，出场时间待确认'
  if(item.kind==='dilemma')return '结尾的两种选择发生变化，待确认'
  if(item.kind==='missing')return '缺少对应章卡'
  if(item.kind==='range')return '同名情节覆盖'+anchorLabel({from:item.actualFrom,to:item.actualTo})+'，分段待核对'
  if(item.kind==='moved')return '疑似移至第 '+item.chapter+' 章'+(item.phrase===norm(item.expected)?'':'，相关措辞「'+item.phrase+'」')
  return item.reason||'请核对章卡是否落实了原安排'
}
export function anchorLabel({from,to}){
  return '第 '+from+(from===to?'':'—'+to)+' 章'
}

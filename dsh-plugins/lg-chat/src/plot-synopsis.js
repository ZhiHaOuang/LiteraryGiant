import {eventBody} from './planning-drift.js'
import {projectionVersion} from './board.js'

// A member's outline is an intention. The displayed synopsis must be
// attributable to events actually drafted *inside* this plot. Never splice
// clauses at commas: a condition or negation could be on the other side.
const turn=/(?:却|反而|直到|终于|没想到|不料|原来|只得|迫使|导致|于是|拒绝|改为|决定|转而|发现|失去|暴露|代价)/u
function events(card){
  const body=eventBody(card.note)
  const parts=body.match(/[^。！？\n]+[。！？]*[”’」』]*/gu)??[]
  // A quotation may run over several sentences. Only select complete units.
  const result=[]
  let pending=''
  for(const part of parts){
    pending+=part
    if(/[「『“‘]/u.test(pending)&&(pending.match(/[「『“‘]/gu)?.length??0)>(pending.match(/[」』”’]/gu)?.length??0))continue
    const text=pending.trim()
    if(text&&text.length<=320&&body.includes(text)&&card.note.includes(text))result.push(text)
    pending=''
  }
  return {number:card.number,lines:result,body:body.trim()}
}

// A new object or event at the beginning of the next card can refer
// back to a cause even when the event has no explicit connective.
function leadsTo(text,next,seen){
  const head=next.match(/^[\p{L}]{2,8}/u)?.[0]
  if(!head)return false
  // Parallel entries such as 登记「甲」 and 登记「乙」 share a verb,
  // not the newly introduced object that the next card acts on.
  if(text.startsWith(head)){
    const label=/^[「『“‘《"]([^」』”’》"]+)[」』”’》"]/u
    const a=text.slice(head.length).match(label),b=next.slice(head.length).match(label)
    if(a&&b&&a[1]!==b[1])return false
  }
  const words=new Set()
  for(let i=0;i<head.length-1;i++){
    const word=head.slice(i,i+2)
    if(text.includes(word)&&!seen.has(word))words.add(word)
  }
  return words.size>=2||words.has(head.slice(0,2))
}

// Only restore a named object when it is actually used in a later landmark.
// A shorter name needs a second reference in the original card. Sharing a
// single character or prefix ("印" and "印章") is never enough.
function uses(text,item){
  if(item.length>1&&text.startsWith(item)&&/^(?:[与和同、，。；]|经|由|被|随|送|落入|传到)/u.test(text.slice(item.length)))return true
  return ['把','将'].some(v=>{
    const start=text.indexOf(v+item)
    return start>=0&&/^[与和同、，。]|^$/u.test(text.slice(start+1+item.length))
  })
}
function introduces(row,next,text){
  const mention=/一[件封枚张幅本块份只把支卷盏柄串袋面瓶盒套根包段台罐辆条筒](?:[\p{L}]{1,20}的)?([\p{L}]{1,7})(?=[，,。；;？！]|$)/gu
  for(const m of row.text.matchAll(mention)){
    const prefix=row.text.slice(0,m.index)
    if(/(?:假如|若|如果|原以为|要是|尚未|没有|不曾|并未|未能|没能|没法|无法|差一点|差点|险些|并非|未曾|打算|准备|计划|传言|声称|据说)[^，,；]{0,14}$/u.test(prefix))continue
    if(/[「『“‘][^」』”’]*$/u.test(prefix))continue
    // A rejected or counterfeit object is not a provenance for the genuine one.
    if(/(?:假货|赝品|伪造品|仿制品)/u.test(row.text.slice(m.index+m[0].length))&&
      /(?:真品|真迹|原件|正本)/u.test(text))continue
    if((m[1].length>1||next?.text===text&&next.chapter===row.chapter)&&uses(text,m[1]))return true
    if(next?.chapter!==row.chapter||!adjacent(row,next))continue
    for(const [,short] of next.text.matchAll(/[把将]([\p{L}]{2,6}?)(?=[与和同、，。])/gu)){
      if(m[1].endsWith(short)&&uses(text,short))return true
    }
  }
  return false
}

function middleEvents(items){
  if(items.length<3)return []
  const candidates=[],seen=new Set(),last=items.at(-1)
  const subject=last.lines[0].match(/^[\p{L}]{2,3}/u)?.[0]
  for(let i=0;i<items.length-1;i++){
    const row=items[i],next=items[i+1]
    if(i)for(const text of row.lines){
      const link=leadsTo(text,next.lines[0],seen)
      const restored=text.match(/^([\p{L}·]{2,8}?)(?:并未(?:死|遇害)|没(?:有)?死|仍然活着|平安归来|已经康复)/u)
      const transition=restored&&last.lines[0].startsWith(restored[1])||
        subject&&!items[0].lines[0].includes(subject)&&text.includes(subject)&&
        /(?:确认|查明|澄清|核实|证实)/u.test(text)&&!/(?:未能|未|没有|无法|不曾)(?:确认|查明|澄清|核实|证实)/u.test(text)
      const pivot=(turn.test(text)||byReference.test(text)?1:0)-Math.abs(i/(items.length-1)-.5)
      candidates.push({chapter:row.number,text,rank:pivot+(transition?3:link?2:0),pivot,link,next})
    }
    for(const line of row.lines)for(let k=0;k<line.length-1;k++)seen.add(line.slice(k,k+2))
  }
  const {chapter,text,link,next}=candidates.sort((a,b)=>b.rank-a.rank||Number(b.next===last)-Number(a.next===last))[0]
  const out=[{chapter,text}]
  if(link&&next!==last&&text.length+next.lines[0].length<=140){
    out.push({chapter:next.number,text:next.lines[0]})
  }else if(link&&next===last&&items.length>=4){
    // A late setup for the closing scene need not replace the midpoint.
    const mid=candidates.filter(r=>r.chapter!==chapter).sort((a,b)=>b.pivot-a.pivot)[0]
    if(mid&&(items.length>=5||mid.pivot>0)&&text.length+mid.text.length<=190)out.unshift({chapter:mid.chapter,text:mid.text})
  }
  return out
}

const projection=chapters=>chapters.map(events).filter(c=>c.lines.length)
export function plotSource(chapters){
  return projection(chapters).flatMap(c=>c.lines.map(text=>({chapter:c.number,text})))
}
const byReference=/^[\p{L}]{0,8}(?:据此|由此|凭此|循此|因此|依此|以此为据|见状|闻言|听罢|闻声|(?:看|听)到信号[，,])/u
const pronoun=/^(?:他|她|它|二人|两人|众人)/u
const decision=/(?:决定|坚持|拒绝|照旧|维持|撤回|取消|放弃|改为|收回|撤销|仍按)/u

function adjacent(a,b){
  if(a.chapter===b.chapter)return a.body.includes(a.text+b.text)||a.body.includes(a.text+'\n'+b.text)
  return a.chapter+1===b.chapter&&a.body.endsWith(a.text)&&b.body.startsWith(b.text)
}

// Mark source sentences (including both halves of a closing pair).
function withSetups(items,anchors){
  const rows=items.flatMap(c=>c.lines.map(text=>({chapter:c.number,text,body:c.body})))
  const active=new Set(),chosen=new Map()
  for(const anchor of anchors){
    const {chapter,text}=anchor
    const i=rows.findIndex((r,j)=>r.chapter===chapter&&(r.text===text||
      rows[j+1]?.chapter===chapter&&r.text+rows[j+1].text===text&&r.body.includes(text)))
    if(i<0)return anchors
    chosen.set(i,anchor)
    active.add(i)
    if(rows[i].text!==text)active.add(i+1)
  }

  // Resolve explicit links in either direction: the turning point may be
  // the observation or the conclusion. Never join across an omitted event.
  const causes=new Set(),outcomes=new Set()
  for(let i=1;i<rows.length;i++){
    if(active.has(i)===active.has(i-1))continue
    const earlier=rows[i-1],later=rows[i]
    if(!adjacent(earlier,later))continue
    const attempt=later.text.match(/^[\p{L}]{0,8}?([\p{L}]{2})(?:无果|未果|落空)/u)
    if(byReference.test(later.text)||attempt&&earlier.text.includes(attempt[1])||
        earlier.chapter===later.chapter&&pronoun.test(later.text)&&
          (decision.test(earlier.text)||active.has(i)&&decision.test(later.text))||
        /(?:梦见|梦中|梦里)/u.test(earlier.text)&&/^(?:[\p{L}]{0,5})(?:醒来|梦醒|惊醒|醒过来)/u.test(later.text)){
      if(active.has(i))causes.add(i-1)
      else outcomes.add(i)
    }
  }
  for(const i of active){
    // A specific object can return anywhere within the same plot. Only
    // adjacent source sentences may establish an abbreviation or pronoun.
    for(let j=i-1;j>=0;j--){
      if(introduces(rows[j],rows[j+1],rows[i].text)){
        if(!active.has(j))causes.add(j)
        break
      }
    }
  }

  // Keep the original landmarks. Add at most three short, complete source
  // sentences, within the same 1,000-character limit as a board note.
  let space=Math.min(140,1000-anchors.reduce((sum,r)=>sum+r.text.length+1,0))
  for(const i of [...causes,...outcomes]){
    if(chosen.size>=anchors.length+3)break
    const {chapter,text}=rows[i]
    if(text.length+1>space||[...chosen.values()].some(p=>p.text===text))continue
    chosen.set(i,{chapter,text})
    space-=text.length+1
  }
  return [...chosen].sort(([a],[b])=>a-b).map(([,r])=>r)
}

export function plotLandmarks(chapters){
  const items=projection(chapters)
  if(!items.length)return []
  const first=items[0],last=items.at(-1)
  const result=[{chapter:first.number,text:first.lines[0]}]
  result.push(...middleEvents(items))
  // Include the premise of a closing reaction (e.g. a rumour followed by
  // disbelief). Do not promote the response to an unexplained new event.
  const pair=last.lines.slice(-2).join('')
  const end=pair.length<=150&&last.body.includes(pair)&&chapters.find(c=>c.number===last.number).note.includes(pair)?pair:last.lines.at(-1)
  if(first===last&&end.startsWith(first.lines[0]))result.length=0
  result.push({chapter:last.number,text:end})
  return withSetups(items,result.filter((r,i,all)=>all.findIndex(x=>x.text===r.text)===i))
}

const joinSentences=lines=>lines.map(({text})=>/[。！？!?.」』”’]$/u.test(text)?text:text+'。').join('')
export function synopsis(chapters){
  const lines=plotLandmarks(chapters)
  if(!lines.length)return [...new Set([chapters[0]?.title,chapters.at(-1)?.title].filter(Boolean))].join(' → ')
  return joinSentences(lines)
}

// Selections refer only to whole, ordered sentences in one frozen plot.
// A title, an outline and an author's instruction are never eligible.
export class InvalidSelection extends Error {}

export function selectPlot(beat,ids){
  const source=plotSource(beat.chapters)
  if(!Array.isArray(ids)||ids.length<2||ids.length>7||
     ids.some((n,i)=>!Number.isSafeInteger(n)||n<1||n>source.length||i>0&&n<=ids[i-1]))
    throw new InvalidSelection('请按原文顺序选择本情节的 2—7 个不同句序号。')
  const pieces=ids.map(n=>source[n-1])
  if(pieces[0].chapter===pieces.at(-1).chapter)throw new InvalidSelection('跨章情节需要至少两章的原句。')
  const note=joinSentences(pieces)
  if(note.length>1000)throw new InvalidSelection('所选原句超过梗概的长度限制。')
  return {...beat,note,synopsisOrigin:projectionVersion,synopsisLines:[...ids]}
}

// Only project at the draft -> review boundary. Keep the frozen outline as
// a separate comparison target, never use the projection to prove alignment.
export function projectPlots(board){
  return {...board,beats:board.beats.map(({synopsisLines,...beat})=>({...beat,note:synopsis(beat.chapters),synopsisOrigin:projectionVersion}))}
}

export function isProjected(beat){
  if(beat?.synopsisOrigin!==projectionVersion)return false
  if(!beat.synopsisLines)return beat.note===synopsis(beat.chapters)
  try{return selectPlot(beat,beat.synopsisLines).note===beat.note}
  catch{return false}
}

// A writing cue does not change the events. Preserve the reviewed selection
// in that case. Never reuse indices after inserting or moving an event.
export function refreshPlot(beat,chapters){
  if(!isProjected(beat))return {...beat,chapters}
  if(beat.synopsisLines&&JSON.stringify(plotSource(beat.chapters))===JSON.stringify(plotSource(chapters)))
    return {...beat,chapters}
  const {synopsisLines,...rest}=beat
  return {...rest,chapters,note:synopsis(chapters)}
}

// A plural reference alone is not enough. Require two named speakers
// giving accounts together or each speaking in their own clause.
function pairedAccount(text,next){
  if(!/^(?:两人|二人)(?:的)?(?:讲述|证词|说法|证言|口供|回答|叙述|描述|陈述)/u.test(next)||
     /听说|据说|传言|传闻|打算|准备|没有|并未|未曾|没能|本应|是否|回忆中/u.test(text))return false
  const names=text.match(/^([\p{L}·]{2,6})[和与、]([\p{L}·]{2,6}?)(?=先后|分别|各自|相继|被问|面对|接受|回答)/u)
  if(!names||names[1]===names[2])return false
  const rest=text.slice(names[0].length)
  if(/^(?:先后|分别|各自|相继)(?:作证|回答|交代|讲述|陈述|说起|谈到|描述|回忆)/u.test(rest))return true
  const clauses=rest.split(/[，,：:；;]/u)
  return names.slice(1).every(name=>clauses.some(c=>c.startsWith(name)&&
    /^(?:说|称|答|讲|交代|回忆|提到|描述)/u.test(c.slice(name.length))))
}

// A report can lose its only source when the previous sentence is left
// behind. Require the same observer and a shared topic, not a repeated name.
function directBridge(before,after){
  const a=before.text,b=after.text
  if(!adjacent(before,after)||/[“「『"？]|梦|如果|要是|假如|想象|声称|否认|并非|险些|差点/u.test(a))return false
  if(before.chapter===after.chapter&&pairedAccount(a,b))return true
  const report=b.match(/^([\p{L}·]{2,8}?)(?:把|将)([^，,；;。]{2,32}?)(?:上报|报告|汇报|转告|禀报|报[给进知送])/u)
  if(report){
    const [,actor,topic]=report
    for(const clause of a.split(/[，,；;。]/u)){
      if(!clause.startsWith(actor))continue
      const learned=clause.slice(actor.length).match(/^(?:才|刚|刚刚|这才|随后)?(?:听见|听说|得知|看见|收到|获悉|发现|目睹)(.+)/u)
      if(learned&&[...learned[1].matchAll(/(?=([\p{L}]{2}))/gu)].some(m=>topic.includes(m[1])&&!/^(?:这件|那件|事情|消息|此事|的事)$/u.test(m[1])))return true
    }
  }
  const action=b.match(/^([\p{L}·]{2,6}?)(?:按|照|按照|遵照|依照|根据)([\p{L}]{2,6}?)(?:让|命|安排|吩咐|指派|要求)([\p{L}]{2})/u)
  if(!action||/未|没|不曾|打算|计划|准备/u.test(a))return false
  const [,actor,item,other]=action
  const transfer=a.slice(a.lastIndexOf(item)+item.length).match(/^(?:分别|各自)?(?:交到|交给|送到|递给|发给)(.+)/u)
  return a.includes(item)&&!!transfer&&(transfer[1].startsWith(actor)||
    /^(?:二人|两人|他们|她们)/u.test(transfer[1])&&a.includes(other))
}

// Enrich only a fresh selection. Replaying a stored board must reproduce
// the exact ids that were shown to the reviewer and the author.
export function reviewPlot(beat,ids){
  const selected=selectPlot(beat,ids)
  const items=projection(beat.chapters)
  const rows=items.flatMap(c=>c.lines.map(text=>({chapter:c.number,text,body:c.body})))
  const keep=new Set(ids)
  let remaining=1000-selected.note.length
  for(const id of ids){
    if(keep.size>=7)break
    if(id<=1||keep.has(id-1))continue
    const before=rows[id-2]
    if(before.text.length+1>remaining||!directBridge(before,rows[id-1]))continue
    keep.add(id-1)
    remaining-=before.text.length+1
  }
  return keep.size===ids.length?selected:selectPlot(beat,[...keep].sort((a,b)=>a-b))
}

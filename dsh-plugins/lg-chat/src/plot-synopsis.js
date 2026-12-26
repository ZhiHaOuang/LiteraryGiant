import {eventBody} from './planning-drift.js'

// A member's outline is an intention. The displayed synopsis must be
// attributable to events actually drafted *inside* this plot. Never splice
// clauses at commas: a condition or negation could be on the other side.
const turn=/(?:却|反而|直到|终于|没想到|不料|原来|只得|迫使|导致|于是|拒绝|改为|决定|转而|发现|失去|暴露|代价)/u
const instruction=/^\s*(?:写作提醒|写作提示|写作要求|作者备注|执笔提醒|写法|备忘)[：:]/u
function events(card){
  const body=eventBody(card.note).split('\n').filter(line=>!instruction.test(line)).join('\n')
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
  return result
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

// A later sentence can name an object without saying where it came from.
// Only score a complete noun phrase, never splice the modifier off the noun.
function introduces(text,following,ending){
  const mention=/一[件封枚张幅本块份只把支卷盏柄串袋面瓶](?:[\p{L}]{1,14}的)?([\p{L}]{1,5})(?=[，,。；;？！]|$)/gu
  for(const [,item] of text.matchAll(mention)){
    if(item.length>1&&ending.startsWith(item))return true
    if(following&&['把','将'].some(v=>{
      const start=following.indexOf(v+item)
      return start>=0&&/^[与和同、，。]|^$/u.test(following.slice(start+1+item.length))
    }))return true
  }
  return false
}

function middleEvents(items){
  if(items.length<3)return []
  const candidates=[],seen=new Set(),last=items.at(-1)
  const subject=last.lines[0].match(/^[\p{L}]{2,3}/u)?.[0]
  for(let i=0;i<items.length-1;i++){
    const row=items[i],next=items[i+1]
    if(i)for(const [j,text] of row.lines.entries()){
      const link=leadsTo(text,next.lines[0],seen)
      const transition=subject&&!items[0].lines[0].includes(subject)&&text.includes(subject)&&
        /(?:确认|查明|澄清|核实|证实)/u.test(text)&&!/(?:未能|未|没有|无法|不曾)(?:确认|查明|澄清|核实|证实)/u.test(text)
      const pivot=(turn.test(text)?1:0)-Math.abs(i/(items.length-1)-.5)
      candidates.push({chapter:row.number,text,following:row.lines[j+1],rank:pivot+(transition?3:link?2:0),pivot,link,next})
    }
    for(const line of row.lines)for(let k=0;k<line.length-1;k++)seen.add(line.slice(k,k+2))
  }
  const {chapter,text,link,next}=candidates.sort((a,b)=>b.rank-a.rank||Number(b.next===last)-Number(a.next===last))[0]
  const out=[{chapter,text}]
  if(link&&next!==last&&text.length+next.lines[0].length<=140){
    out.push({chapter:next.number,text:next.lines[0]})
  }else if(link&&next===last&&items.length>=5){
    // A late setup for the closing scene need not replace the midpoint.
    const mid=candidates.filter(r=>r.chapter!==chapter).sort((a,b)=>b.pivot-a.pivot)[0]
    if(mid&&text.length+mid.text.length<=190)out.unshift({chapter:mid.chapter,text:mid.text})
  }
  // Keep the existing turning point. Add at most one preceding complete
  // sentence if the selected action or the ending depends on its object.
  if(out.length===1){
    const start=candidates.find(c=>(c.chapter<chapter||c.chapter===chapter&&c.following===text)&&c.text!==text&&
      c.text.length+text.length<=190&&introduces(c.text,c.following===text?text:null,last.lines.at(-1)))
    if(start)out.unshift({chapter:start.chapter,text:start.text})
  }
  return out
}

export function plotLandmarks(chapters){
  const items=chapters.map(c=>({number:c.number,lines:events(c)})).filter(c=>c.lines.length)
  if(!items.length)return []
  const first=items[0],last=items.at(-1)
  const result=[{chapter:first.number,text:first.lines[0]}]
  result.push(...middleEvents(items))
  // Include the premise of a closing reaction (e.g. a rumour followed by
  // disbelief). Do not promote the response to an unexplained new event.
  const pair=last.lines.slice(-2).join('')
  const end=pair.length<=150&&chapters.at(-1).note.includes(pair)?pair:last.lines.at(-1)
  if(first===last&&end.startsWith(first.lines[0]))result.length=0
  result.push({chapter:last.number,text:end})
  return result.filter((r,i,all)=>all.findIndex(x=>x.text===r.text)===i)
}

export function synopsis(chapters){
  const lines=plotLandmarks(chapters)
  if(!lines.length)return [...new Set([chapters[0]?.title,chapters.at(-1)?.title].filter(Boolean))].join(' → ')
  return lines.map(({text})=>/[。！？!?.」』”’]$/u.test(text)?text:text+'。').join('')
}

// Only project at the draft -> review boundary. Keep the frozen outline as
// a separate comparison target, never use the projection to prove alignment.
export function projectPlots(board){
  return {...board,beats:board.beats.map(beat=>({...beat,note:synopsis(beat.chapters)}))}
}

// No inferred ownership over hand-written summaries. On a local edit,
// refresh our projection only if an actual backing event was removed.
export function refreshPlot(beat,chapters){
  const note=beat.note
  if(!note||note!==synopsis(beat.chapters))return {...beat,chapters}
  const backed=plotLandmarks(beat.chapters).every(({chapter,text})=>
    chapters.some(c=>c.number===chapter&&eventBody(c.note).includes(text)))
  return {...beat,chapters,note:backed?note:synopsis(chapters)}
}

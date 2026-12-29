import {speechContext} from './summary-speech.js'

// An independent reader chooses the milestone. Return a contradiction
// for correction, never pick a different passage or infer a missing event.
const order=/(?:下令|命令|发令|吩咐|责令|嘱咐|下达.{0,8}指令)/u
const speechAct=/(?:下令|命令|发令|吩咐|责令|嘱咐|指令|指示|请求|喊话|表态|发话|要求|提议|说出|宣告|宣布)/u
const waiting=/(?:等候|等待|等着|待命|听候|尚待)/u
const imperative=/^(?:(?:立即|立刻|马上|赶紧|务必|请|快)(?:把|将|带|给|让|去|派)|(?:带|领|叫|押|送|放)(?:他|她|人|他们|她们)(?:进|出|上|下|过|回)[来去])/u

// A short verbatim quote can start just after "did not" or "plans to".
// Challenge a completed milestone only where the same action is directly
// qualified in the source. A refusal can itself be the requested event.
const qualifier=/(?:未能|没能|没有|并未|还未|尚未|未曾|从未|不曾|拒绝|计划|准备|打算|想要|试图|企图|决定|答应|承诺|声称要|差点|险些)/gu
function qualifiedAction(line,quote,focus){
  if(!line||/(?:未遂|失败|落空|作罢|受阻|取消|放弃|否认|能否|是否)/u.test(focus))return false
  const step=focus.replace(/[。！？；，,.\s]+$/u,'')
  const markers=new Map()
  for(const match of line.matchAll(qualifier)){
    const before=line.slice(Math.max(0,match.index-6),match.index)
    if(step.includes(match[0])||/(?:并非|不是|未必|不曾|不能说|险些|差点)$/u.test(before))continue
    markers.set(match.index+match[0].length,match.index)
  }
  for(const [start,cue] of markers){
    for(let i=0;i<step.length-1;i++){
      const action=step.slice(i)
      if(!line.startsWith(action,start))continue
      // Bound the search to quotes that intersect this occurrence.
      const left=Math.max(0,start-quote.length+2)
      const slice=line.slice(left,start+action.length+quote.length-2)
      const offset=slice.indexOf(quote)
      if(offset<0)break
      const pos=left+offset
      if(Math.min(pos+quote.length,start+action.length)-Math.max(pos,start)<2)break
      // A longer citation may include a later result as well. Repeating
      // a failure or a plan twice still doesn't establish completion.
      let another=false
      const actor=step.slice(0,i)
      const named=actor&&line.slice(Math.max(0,cue-actor.length),cue)===actor
      for(let j=quote.indexOf(action);j>=0;j=quote.indexOf(action,j+action.length)){
        if(markers.has(pos+j))continue
        const clause=quote.slice(0,j).split(/[，。！？；,.;!?]/u).at(-1)
        if(named&&!clause.includes(actor)&&/(?:另一(?:名|个|位|人|方)|另由|改由)/u.test(clause))continue
        another=true
        break
      }
      if(!another)return true
    }
  }
  return false
}

function orderAlone(context,quote){
  if(!context)return false
  const {line,spans}=context
  const start=line.indexOf(quote)
  if(start<0||start!==line.lastIndexOf(quote))return false
  const end=start+quote.length
  const before=line.slice(0,start).split(/[，。！？；,.;!?]/u).at(-1)
  const plain=(before+quote).trim().replace(/[，。；！,.;!]+$/u,'')
  if(!/[，。！？；,.;!?]/u.test(plain)&&order.test(plain)&&
    !/(?:执行|遵照|按照|接到|完成|服从|拒绝|违抗|撤销|收回|传达|刚下|随后|于是|已|终于|照办|了|令[之以]?[后前])/u.test(plain))return true
  // A short quote may omit the quotation marks or the order itself.
  // Check the actual sentence. Ordinary narration can use identical words.
  for(const span of spans){
    if(start>=span.end||end<=span.start)continue
    const speech=line.slice(span.start,span.end).trim()
    if(!imperative.test(speech)||/了|已经|完毕/u.test(speech))continue
    const rest=(line.slice(start,span.start)+line.slice(span.end,end))
      .replace(/[“”「」『』"，。；：！？,.;:!?\s]/gu,'')
    if(!rest||rest.length<=32&&/[说喊道令]$/u.test(rest))return true
  }
  return false
}

function sharesRun(step,quote,length){
  for(let i=0;i+length<=step.length;i++){
    const word=step.slice(i,i+length)
    if(/^\p{Script=Han}+$/u.test(word)&&quote.includes(word))return true
  }
  return false
}

export function progressObjection(source,{stage,focus,at,quote},evidence){
  if(stage!=='已发生')return
  const steps=focus.trim().split(/(?:之后|接着|然后|随后|最终|最后|后(?=[被由将把才又]))[，,、 ]*/u)
  const last=steps.at(-1)
  if(!last)return
  const [chapter,paragraph]=at.slice(1).split('p').map(Number)
  const context=speechContext(source,{chapter,paragraph})
  if(qualifiedAction(context?.line,quote,last))
    return at+' 的动作前有未遂或意图等限定。请核对完整分句，若核实的是落实结果，须单独引用结果；若写的是决定或失败本身，请说明所核动作。'
  if(speechAct.test(last))return
  if(orderAlone(context,quote))return at+' 的短引只见指令。若核对的是执行结果，请直接引用落实这一步的原句。若只核对下令本身，请把核对动作写清楚。'
  // Require positive evidence of a mismatch, not a lexical similarity
  // threshold for paraphrasing. Source order cannot establish story order.
  if(steps.length===1||sharesRun(last,quote,2)||!evidence.some(e=>sharesRun(last,e.quote,4)))return
  if(steps.slice(0,-1).some(step=>sharesRun(step,quote,4))||waiting.test(quote)||/(?:点头|摇头|道|说)[。！]?$/.test(quote))
    return at+' 指向前一步或说话动作。请单独核对“'+last+'”及其实际进度，在本项引文中找直接落点，未发生时不要标为已发生。'
}

import {clockPart,timeKeys,timeLabels,timeView} from '../../lg-books/src/story-data/report-time.js'

// Archive-only work has no manuscript from which to infer an extra clock.
// Veto a direct reassignment within the same report. Do not constrain an
// invented scene, a question, or a comparison between different reports.
const tentative=/[?？]|(?:是否|何时|未必|未能|并非|并不|不是|不能|不可|不足|不应|不等|不代表|无从|未知|未明|不详|不确定|辟谣|误[传解读认以]|错[传称把误]|谎称|假如|假设|倘若|如果|若是|可能|待核|追问|质疑|反驳|造谣|故意|谣言|推断为|尚未证实)/u
const occurrence=/^(?:时|的|就|已经?|才|刚|便|曾|有一人|有人|跟着|发生了?){0,3}/u
const reception=/^(?:听说|听闻|听到|得知|获知|获悉|知道|接到|接获|收到|接报|被告知|打听到)/u
const speaking=/^(?:说起|说出|说到|说话|感叹|发言|转述|禀报|提到|声称|开口|报告|告知)/u
function clock(cue,key){
  if(!cue||cue==='未知')return
  const t=clockPart(key,cue)
  return t.length<=12?t:undefined
}
const speakerName=s=>s.replace(/[.．・]/gu,'·')
const invention=/拟写|假定|新设|虚构|设想|安排一场|补写|下一场|新增情节/u
function checkListener(sentence,by,support){
  const name=speakerName(by)
  for(const after of speakerName(sentence).split(name).slice(1)){
    const match=/^(?:曾|又|刚|当面|亲自)?(?:向|对|给)([\p{L}·]{1,16}?)(?:禀报|转述|报告|汇报|通报|说起|提及|说[道过：了])/u.exec(after)
    if(!match||/谁|某人|他人|旁人|外人|何人|众人|别人/u.test(match[1]))continue
    if(!support.some(t=>t.includes(name+match[0])))
      throw Error('档案只支持发言人与所述事项，没有依据把这人指定为听者。请去掉推定的禀报对象和收讯时间，保留未核实的问题，重交完整候选。')
  }
}
// An exact action split by a new date is stronger evidence than a pair
// of generic words in the same sentence. Leave short matches to review.
function insideAction(before,after,subject){
  const left=/[\p{L}\d]{1,4}$/u.exec(before)?.[0]
  const right=/^[\p{L}\d]{2,5}/u.exec(after)?.[0]
  if(!left||!right)return false
  for(let n=1;n<=left.length;n++){
    const rest=Math.max(2,6-n)
    if(right.length>=rest&&subject.includes(left.slice(-n)+right.slice(0,rest)))return true
  }
  return false
}
function textOf(artifact){
  return [artifact.summary,...(artifact.findings??[]).map(f=>f.claim),
    ...(artifact.alternatives??[]).flatMap(a=>[a.title,a.premise,...a.beats])]
}

export function checkReportUse(artifact,read,inputs=[]){
  const fromAnalysis=inputs.flatMap(t=>t.role==='analysis'?t.artifact.reviewed??[]:[])
  const reports=new Map()
  for(const item of [...read,...fromAnalysis]){
    if(item.source!=='reviewed_main'||!item.change?.timing)continue
    const {by,timing}=item.change
    if(!by)continue
    reports.set(JSON.stringify([by,timing]),{by,timing,item})
  }
  if(reports.size)checkStatements(textOf(artifact),[...reports.values()],true)
}

// The independent model sees the unmodified candidate first. This last
// veto cannot approve an item or repair it on behalf of the reviewer.
export function checkReportSummary({fact,text}){
  if(!fact.timing)return
  checkStatements([text,fact.result??fact.start],[{by:fact.by,timing:timeView(fact.timing)}],false)
}

function checkStatements(texts,reports,archive){
  const owners=new Map()
  for(const {timing} of reports)for(const k of timeKeys){
    const cue=clock(timing[k],k)
    if(cue)owners.set(cue,(owners.get(cue)??0)+1)
  }
  const sentences=texts.filter(Boolean).flatMap(t=>t.match(/[^。；;！？!?\n]+[。！？!?]?/gu)??[])
  const support=archive?reports.flatMap(({item})=>[item.text,item.value,item.change.start,item.change.result])
    .filter(Boolean).map(speakerName):[]
  for(const {by,timing:t} of reports){
    const clocks=Object.fromEntries(timeKeys.map(k=>[k,clock(t[k],k)]))
    for(const sentence of sentences){
      if(archive&&invention.test(sentence))continue
      if(archive&&!/[?？]/u.test(sentence)){
        for(const clause of sentence.split(/[，；;]/u))if(!tentative.test(clause))checkListener(clause,by,support)
      }
      if(tentative.test(sentence))continue
      for(const key of timeKeys){
        const when=clocks[key]
        if(!when||!sentence.includes(when))continue
        // If two filings can support different readings, leave it to review.
        if(owners.get(when)!==1)continue
        const parts=sentence.split(when)
        for(let i=1;i<parts.length;i++){
          const before=parts[i-1].split(/[，,；;]/u).at(-1)
          const following=parts[i].replace(/^时/u,'')
          if(/^[一二两三四五六七八九十百\d]+段(?:称|说|提到|感叹|报告|转述)/u.test(following))
            throw Error('来源的章、段号只供定位，不能拼进时间短语。请重交并把出处与时间分开。')
          const tail=(speakerName(following).startsWith(speakerName(by))?following.slice(by.length):following).replace(/^(?:我|才|就|自己|便|刚){0,3}/u,'')
          const action=following.replace(occurrence,'').slice(0,2)
          const reportsHere=speakerName(before).includes(speakerName(by))||speakerName(following).startsWith(speakerName(by))
          // "X said that, by dawn, …" puts dawn inside the reported event.
          // "At dawn X said …" puts it on the speech instead.
          const ending=t.subject.replace(/[。！!了]+$/u,'').slice(-2)
          const shifted=key==='spoken'&&reportsHere&&/(?:说|称|表示|报告|转述|提到|禀报)[「“：:\s在到]*$/u.test(before)&&
            ending.length===2&&/^(?:仍|还|已|就|有|发生)/u.test(following)&&following.split(/[，,；;]/u,1)[0].includes(ending)
          const event=shifted||action.length===2&&t.subject.includes(action)&&!/[，。、：」“”\s]/u.test(action)
          const role=reception.test(tail)&&reportsHere?'learned':speaking.test(tail)&&reportsHere?'spoken':
            (event&&(reportsHere||sentence.includes(t.subject))||insideAction(before,following,t.subject))?'event':undefined
          if(!role||role===key||clocks[role]===when)continue
          throw Error('请重核转述中的时间归属。「'+when+'」是'+timeLabels[key]+'线索。事发、报告人得知、发言场景依次为「'+
            timeKeys.map(k=>t[k]).join('」「')+'」。'+(key==='spoken'?'发言场景只能修饰发言动作，请把它放在“说”之前。':'')+'未知保持未知，重交完整候选。')
        }
      }
    }
  }
}

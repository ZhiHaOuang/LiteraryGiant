import {inSpeech,reportedOnly} from './manuscript-continuity.js'
import {quotedEvent} from './planning-drift.js'

// Keep the receipt distinct from what was reported. Both excerpts are
// already checked against card events. Never publish the model's inference.
const receipt=/(?:收到|接到|接获|接过|收下|读到|收悉)了?([^，,。；;！？\n]{0,40}?)(?:回报|禀报|汇报|密报|急报|来报|报告|口信|信件|来信|回信|密信|书信|消息|电报|情报|线报|战报|通知)/u
const framed=/(?:未|没|不|否认|若|倘|假如|如果|一旦|是否|也许|或许|可能|打算|准备|将要|将会|会|希望|声言|听闻|说|称|表示|告诉|[“「『"])/u
const hearsay=/(?:只是|仅是|不过是|纯属|实为)(?:一则|一个)?(?:传言|传闻|谣言|谣传|猜测)|[吗么][呢啊]?$|随后否认|据说|据传/u

// Only for a source already filtered as testimony. A later card can
// presuppose a separate handoff by that listener. Ask about the missing
// step without endorsing the report, the object, or the model's explanation.
const listener=/(?:^|[，,：:])([\p{L}·]{1,14}?)(?:(?:从|向|在)[\p{L}·]{1,24})?(?:听说|听闻|听到)/gu
const delivery=/^(?:亲自|亲手|此前|已经|曾经|曾|刚刚|刚)?(带回|带来|送回|送来|送交|转交|递交|交出|交给|递给|交到|取回|取来|拿回|拿来|送达)(?:了|的)?[\p{L}·]{2,}/u
const missingLink=/(?:缺|未|没有|无|略去|跳过|省略)[^，,。；;]{0,12}(?:交接|交付|移交|转交|递交|递送|传递)/u
const unexplained=/(?:缺|未|没有|无|略去|跳过|省略)[^，,。；;]{0,12}(?:写|说明|交代|提及|此段|过渡|铺垫|衔接|过程|来源|依据|环节|情节|前置|前因|桥段|场景)/u
export function sourceTransitionNote(c,first,last){
  if(!c.paragraph||!reportedOnly(first,c.prior)||reportedOnly(last,c.passage)||
     !/(?:只|仅)(?:是|有|写|提|记|说|听|为|知|交代|表明|涉及|说明|能看出)/u.test(c.reason))return
  const prior=quotedEvent(first,c.prior),passage=quotedEvent(last,c.passage)
  if(!prior||!passage||prior.length>240||passage.length>240||!first.includes(prior)||!last.includes(passage)||
     inSpeech(first,c.prior)||inSpeech(last,c.passage)||/[。！？?；;\n“”「」『』"]/u.test(prior+passage)||
     last.includes(passage+'？')||hearsay.test(passage))return
  const rest=last.slice(last.indexOf(passage)+passage.length).replace(/^。/u,'').split(/[。！？；\n]/u)[0]
  if(/(?:误记|记错|记录有误|叙述有误|一面之词|从未|并没有|并未|未曾|只是设想)/u.test(passage+rest))return
  for(const [,actor] of c.prior.matchAll(listener)){
    const at=c.passage.indexOf(actor)
    if(at<0||at!==c.passage.lastIndexOf(actor)||/^(?:他|她|我|你|有人|大家|他们|她们)$/u.test(actor))continue
    const verb=c.passage.slice(at+actor.length).match(delivery)?.[1]
    if(!verb||first.includes(verb)||!(missingLink.test(c.reason)||c.reason.includes(verb)&&unexplained.test(c.reason)))continue
    const prefix=passage.slice(0,passage.indexOf(actor))
    if(framed.test(prefix)||/(?:假设|设想|计划|料想|怀疑|等候|等待|打听|想象|要是|一旦|谣传)/u.test(prefix))continue
    return {earlier:c.earlier,paragraph:c.paragraph,prior,chapter:c.chapter,passage}
  }
}

// A model may quote one sentence of lead-in. Recognise only an
// independently identifiable receipt in the second sentence. A passing
// mention elsewhere must not hide a separate contradiction.
export function contextualReport(c,first,last){
  const second=quote=>{
    const parts=quote.replace(/。$/u,'').split('。')
    if(parts.length===2&&parts[0]&&!receipt.test(parts[0]))return parts[1]
  }
  const prior=second(c.prior),passage=second(c.passage)
  if(!prior&&!passage)return
  if(!reportedOnly(first,prior||c.prior)&&!reportedOnly(last,passage||c.passage))return
  if(passage&&!c.paragraph&&!receipt.test(passage))return
  return reportNote({...c,prior:prior||c.prior,passage:passage||c.passage},first,last)
}

export function reportNote(c,first,last){
  if(c.prior.trim().length<3||!/(?:传|报|递|送信|消息|知情|告知|渠道|获知|得知|来源|信使)/u.test(c.reason))return
  if(inSpeech(first,c.prior)||inSpeech(last,c.passage))return
  const prior=quotedEvent(first,c.prior),passage=quotedEvent(last,c.passage)
  if(!prior||!passage||prior.length>240||passage.length>240||!first.includes(prior)||!last.includes(passage)||
    /[！？?；;\n]/u.test(prior)||prior.split('。').length>2||/[。！？?；;\n]/u.test(passage)||
    last.includes(passage+'？')||hearsay.test(passage))return
  // A subsequent correction can revoke the reported delivery itself.
  // Disputing the content of a received message is a different event.
  const rest=last.slice(last.indexOf(passage)+passage.length).replace(/^。/u,'').split(/[。！？；\n]/u)[0]
  if(/(?:误记|记错|记录有误|叙述有误|一面之词|从未(?:收到|接到|接获|下过令|下过这道命令))/u.test(passage+rest))return
  if(c.paragraph)return observedDetail(c,prior,passage)
  const [action,subject]=c.passage.match(receipt)??[]
  if(!action)return
  // A named topic needs at least one textual link. This is only a
  // relevance filter, never proof that the two events refer to one person.
  const topic=subject.replace(/^(?:关于|有关)/u,'').replace(/的$/u,'')
  if(topic&&!prior.includes(topic[0]))return
  if(topic.length>1&&![...topic.matchAll(/(?=(\p{L}{2}))/gu)].some(m=>prior.includes(m[1])))return
  const at=passage.indexOf(action),before=passage.slice(0,at)
  if(at<1||at!==passage.lastIndexOf(action)||framed.test(before)||reportedOnly(before,before))return
  return {earlier:c.earlier,prior,chapter:c.chapter,passage}
}

// A testimony elsewhere in this sentence may have suppressed an observation
// carried into an actual instruction. Show the two sources as a reading
// question only, never as an asserted delivery or a continuity violation.
function observedDetail(c,prior,passage){
  const observation=c.prior.search(/目睹|亲眼|所见|看见|望见|看到|映入|视野|眼前|耳闻|听见|听到/u)
  if(observation<0||framed.test(prior.slice(0,prior.indexOf(c.prior.trim().replace(/[。！？;；]+$/u,''))+observation))||hearsay.test(prior)||
    prior.split('。').some(s=>s&&reportedOnly(s,s))||
    /(?:绝不|未能|无法|根本没|不可能|没(?:有)?|未曾|从未)(?:亲眼|亲耳)?(?:看见|看到|目睹|听见|听到)/u.test(prior)||
    /[“”「」『』"]/u.test(prior+passage))return
  if(/(?:如果|假如|倘若|若是|只要|一旦|假设|万一)/u.test(passage))return
  const order=c.passage.match(/(?:让|派|命|吩咐|要求|指示|嘱咐)[^，,。]{0,12}?(?:按照?|依据|根据|对照)([^，,。]{4,})/u)
  if(!order)return
  const clauses=passage.split(/[，,]/u).filter(s=>s.includes(order[0]))
  if(clauses.length!==1||framed.test(clauses[0])||reportedOnly(clauses[0],clauses[0]))return
  const detail=order[1]
  // The witness may see only part of an event. Keep that qualification
  // visible. Require two different non-overlapping fragments in the pair.
  for(let i=0;i<=detail.length-4;i++){
    const a=detail.slice(i,i+2)
    if(!c.prior.includes(a))continue
    for(let j=i+2;j<=detail.length-2;j++){
      const b=detail.slice(j,j+2)
      if(a!==b&&c.prior.replace(a,' ').includes(b))
        return {earlier:c.earlier,paragraph:c.paragraph,prior,chapter:c.chapter,passage}
    }
  }
}

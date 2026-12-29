import {eventBody} from './planning-drift.js'

// Only direct participation needs a bridge. Preserve the distinction between
// a character speaking now and people discussing, quoting or remembering them.
const mediated=/(?:想起|回想|忆起|回忆|记起|记得|追忆|讲述|提起|提及|谈及|提到|说起|复述|转述|回顾|昔日|当年|过去的|从前|闪回|幻觉|幻影|梦到|梦见|梦中|梦里|传闻|谣传|传言|相传|盛传|传出|传来消息|据传|据说|听说|听闻|曾见|曾经见|写着|写道|坚称|相信|认为|想知道|否认|假定|即便|即使|不排除|设想|想象|想像|假扮|扮成|模仿|冒充|伪装成|以为|前情|倒叙|追述|生前|怀疑|猜测|假设|假如|如果|倘若|要是|除非|只要|若|或许|可能|是否|一旦|万一|[“「『"]|(?:信中|档案|日记|记录|报告|口供|证词|旧信).{0,8}(?:写|称|显示|记载|记录|提及?)|(?:声称|谎称|告诉.{1,8}说|据称))/u
const memory=/^(?:的|当年|曾经|曾|过去|当初|昔日|从前|生前|此前|之前|当时|早年|旧日|留下的|当年的|从未|从来(?:就|也|都)?(?:没|未|不)|没有|不会|没能|同名|尚未|不再|并未|未曾|若|如果|可能|或许)/u
const yearsAgo=/(?:[\d零〇一二两三四五六七八九十百千几多半数]+(?:多)?(?:年|月|天|日|周|载|个?月)(?:以|之)?前|旧时|往昔|昔年)/u
const documentary=/(?:旧信|书信|信件|来信|照片|相片|画像|录像|记录|旧档|手记|日记|回忆录|画面|告示|碑文|雕塑|传记|遗像|梦境|倒影|影像)(?:之中|之上|中|上|里|内|显示|写着|提到|可见)/u
const indirect=/(?:在[^，。]{0,8}(?:记忆|梦境?|回忆|画面|照片|相片|录像|画像|影像|书信|档案|日记|日志|故事|幻象|幻觉|传闻|传说)(?:之中|中|上|里)|在梦里|的回忆|的幻觉|的旧事|旧日的|幻象|遗言|旧信|回响|重现|(?:的|之)(?:旧照|旧画|照片|合影|合照|记载|往事|传说|记录|影像))/u

// A report or flashback can end before a new action in the same sentence.
// A hypothetical, dream or dated account needs a stronger return to the present.
function contextOf(before,tail){
  const context=before.split(/回到现在|回到眼下|镜头切回|回到现实|此时此刻|话音[刚未]落/u).at(-1).trimEnd()
  if(/(?:如果|假如|倘若|若|一旦|只要|假设|除非|假定|万一|即使|即便|梦见|梦到|梦里|梦中|幻觉)/u.test(context))return context
  const clause=context.split(/[，,]/u).at(-1)
  if(/^(?:如今|现在|眼下|现实中)/u.test(clause))return clause
  if(documentary.test(context)||yearsAgo.test(context))return context
  if(/^(?:但是?|然而|可是?|此时|片刻后|稍后|转眼|忽然|突然)/u.test(clause)||
      !clause&&/^(?:本人)?(?:却|反而|随后|随即|接着|此时|忽然|突然)/u.test(tail))return clause
  return context
}

// Attribute negation to the claim or attempted rescue it modifies. A refusal
// by the person ("不肯", "不同意") is itself evidence of an action.
const pending=/(?:没有?|不|未|难以|无|别|禁止|需|待|想|欲|拟|准备|计划|打算|试图|希望|下令|求|请)[^，,]{0,8}(?:预设|默认|假定|排除|代表|意味着|安排|知道|见到?|确认|确定|断定|断言|判定|认定|显示|表明|证明|证实|核实|查明|查证|肯定|看到|听到|目睹)[过了]?$/u
const attempted=/(?:没有?|未|无法|不能|不敢|不肯|需|待|想|欲|拟|准备|计划|打算|试图|试着|尝试|希望|命令|下令|发誓|答应|求|请|等|托|如何|谁能)[^，,]{0,10}$/u
const disputed=/(?:有待核实|待核实|未确认|尚待确认|(?:尚?未|无(?:人)?|没有)(?:曾|能|获|得到|被)?(?:证实|证据|核实)|是否属实|不属实|(?:纯属|只是|不过是|是个).{0,4}(?:捏造|虚构|传闻|谣言|谎言|猜想|猜测))/u
function uncertain(first){
  if(/^(?:本人|还|仍然?)?(?:在不在|到没到|来没来)/u.test(first)||/(?:的话$|在场则)/u.test(first))return true
  // A letter or rumor can itself be the object of a direct action.
  if(/^(?:本人|当场|亲口|当众|亲自|亲手|正在){0,3}(?:把|否认|要求|驳斥|宣布|证实|质疑|询问|调查|挂起|翻看|打开|望着)/u.test(first))return false
  if(/^在[^，,。]{0,7}(?:名单|榜单|清单|名册|旧照|回忆录|通告|账本|档案)(?:中|上|里|内|之上|之中)/u.test(first))return true
  return indirect.test(first)||disputed.test(first)||/的(?:消息|传言|传闻|说法)/u.test(first)
}
// Read claims in the surrounding sentence, even when the reviewer quoted
// only a few words. Ignore the mere recitation of somebody else's sighting.
const deniedSight=/(?:无人|没人|没有人?|未曾?|没能?|无一人|不曾|未曾有人|否认|复述|转告|听闻|说(?!话|完|罢|着|明|笑))[^，,。；]{0,8}(?:[看听][到见]|见到?|目睹|目击|见证|亲见)(?:了|过)?$/u
const unidentified=/(?:[看听]不[见到]|等待|等候|盼望|期盼|等着)$/u

function indirectUse(before,first){
  if(deniedSight.test(before)||unidentified.test(before))return true
  if(yearsAgo.test(first)||uncertain(first))return true
  // A name inside the recipient phrase is not the subject of the following verb.
  // Keep the modifier local so “向导指路，…” and “向某人走去” remain separate.
  if(/(?:向|给|朝|冲|对着?|替|为)[^，,。；、]{1,10}的$/u.test(before)&&
     /^(?:交代|说明|解释|讲述|传达|汇报|致意|汇告|喊|说|问|答|道|致辞|递|示意|劝|宣布|发问)/u.test(first))return true
  if(/(?:另一个|同名的?|化名|名叫|小|老|大|不是|非|向|替|对着?|寻找|冲着|朝着?)$/u.test(before))return true
  if(/(?:说|称|说道|说过|听闻|听到|告诉[^，,]{1,12}|听人讲|讨论|说(?:他|她|自己)[^，,]{0,10})[，,:：\s]*$/u.test(before))return true
  return pending.test(before)||documentary.test(before)||yearsAgo.test(before)||mediated.test(before)||/问起?$/u.test(before)
}

const returnClue=/^(?:(?:原来|实际上|其实)(?:只是|是)?|此前|先前|事先|早在|上周|上月|今天|今日|昨天|昨日|前天|次日|翌日|隔天|随后|后来|才|已经|早已|已|终于|竟然|竟|意外|仍然|仍|并|当时|从昏迷中?|[在于][^，,。]{1,10}){0,3}(?:幸存|活着回来|还活着|没死|没有死|假死|诈死|死里逃生|逃过一劫|脱险|获救|被[^，。]{0,8}救了?(?:回来|回|下|出|活|起|上)|伤愈|康复|养好伤|苏醒|醒来|复活|重生|脱困|平安归来|死而复生|重新获救|获释)/u
const present=/^(?:(?:便|反手|本人|亲手|已|已经|竟然|竟|匆匆|连夜|立即|正在|又|仍然|仍|亲自|亲口|当众|当场|立刻|随即|突然|随后|当面|直接|率先|再次|正|也|却|又一次|径直|缓缓|上前|赶来|主动|带头|独自|重新|公然|冷冷地|毫不犹豫地?|当着[^，,。]{1,6}的面|轻声|一边|还|低声|大声|开口|从(?!未|没|来|不)[^，,。]{1,8}){0,4})(?:放下|掀开|取回|提起|登台|挡住|端来|收下|摘下|攀上|起身|递出|交出|拿走|转身|跑|说|道|喊|叫|骂|斥|问|答|阻止|拒绝|不同意|不服|不肯|不愿|反对|要求|质问|否认|反驳|表示|驳斥|承认|证实|调查|挂起|望着|出面|对[^，,]{1,5}说|回答|解释|答复|申辩|交代|辩解|询问|走|来|致辞|出场|现身|登场|露面|赶到|到场|抵达|参加|出席|回到|返回|归来|重返|站|坐|看|听|盯|冲|带|领|把|将|与|同|和|率|召集|向|派|接过|抢过|夺过|在|命令|宣布|下令|提出|担任|坚持|主持|伸手|推门|出手|挥|举起|拿|推开|递|拔|决定|签|劝|笑|示意|闯|迎|出发|上前|点头|摇头|打断|阻拦|救下|翻|打开|写|发言|辩|抽出|掏出|踏|坐下|质疑|出现)/u

// A draft may verify survival after an injury. Require an observed
// transition, not a plan to investigate or a second-hand report.
function verifiedSurvival(before,tail){
  if(/(?:即便|即使|假定|说|转述|声称|谎报|传来|口信|听闻|梦见|写着|纸上|传出|捏造)/u.test(before)||
     /(?:不实|谣|假消|未获证实|捏造|编造|为假|误报|误传|失实)/u.test(tail))return false
  const observed=/(?:查明|核验|查验|检验|检查|亲见|亲眼|当场|当面|见到|找到|追上|赶到|查到|认出)[^。；]{0,24}(?:确认|查明|证实|核实|确定)$/u
  if(observed.test(before)&&!/(?:没|未|否|不|难|无|欲|想|求|能否|打算|准备|等待|将|拟|待)[^，,]{0,6}(?:确认|查明|证实|核实|确定)$/u.test(before)&&
    /^(?:身负重伤|重伤|伤重|伤势严重|身受重伤|受伤)(?:但|却)?(?:人)?(?:仍然?活|尚活|尚存一息|还活着|并未身亡|并未死去)/u.test(tail))return true
  // Being carried back alone says nothing about being alive.
  return /^被(?:人|众人|同伴)?(?:抬|搀扶|护送|送|背)(?:入|进|回|到)[^，,。]{1,12}[，,](?:[^，,。]{1,20}(?:未愈|未好|流血|虚弱|溃烂)[，,]){0,2}(?:他|她)?(?:开口|亲口|亲自|仍要|回答|交代|醒来|睁开眼|说话)/u.test(tail)
}

// Direct physical action can be unambiguous without an explicit speech verb.
// Exclude the object of a portrait, reported events and namesakes upstream.
const handled=/^(?:本人)?(?:亲手|亲自|亲口|亲身)(?!没|不|未|若|曾|将要|准备|计划|的)[\p{Script=Han}]{2}/u
function acts(before,first){
  // Keep the patient of a transfer separate from the person moving them.
  // A rank ending in 将 is not a disposal marker. Neither role proves recovery.
  const moved=/[把将]$/u.test(before)&&!/[守副主名上中少老武猛大]将$/u.test(before)
  if(moved&&/^从[^，,]{1,14}(?:带|抬|背|搬|运)(?:走|回|出)(?:了?[^，,]{0,8}(?:营地|营|院|馆|城|镇|村|屋|家|站|船))?$/u.test(first))return false
  const now=first.replace(/^(?:上周|上月|今天|今日|昨天|昨日|前天|次日|翌日|隔天)/u,'')
  return present.test(now)||handled.test(now)||observed.exec(now.replace(/^(?:本人)?(?:当场|亲眼|亲自)?/u,''))?.index===0||
    /^(?:本人|本尊)$/u.test(first)&&/(?:竟|正|果然|原来|就)是$/u.test(before)
}

const reply=/^[^，,]{0,14}[，,](?:当众|当即|开口|怒)?(?:骂|斥责|质问|举起|大喊|拔出|拍桌|拒绝|宣布|发誓)/u
const pivot=/^[^，,]{1,20}[，,](?:但是?|可是?|却|反而|反手|径直|仍然?|这回|这次|如今|(?:直到)?此刻|当晚|忽然|突然|随后|随即)([^，,]+)/u
// Identify the patient of a rescue, not the person witnessing it. Check
// intent against the rescue verb, never against an unrelated refusal.
// The correction must negate this claim, not a later statement by the survivor.
const retracted=/^(?:了|一事|的说法|的消息)?[，,]?(?:这|但|却|后来|随后|事后|其实|最终|已|又|才|被)*(?:查明|证实|证明|澄清|发现)?(?:是|为|系|属于|只是|实为)?(?:假的|假话|假消息|假(?=$|[，,])|误传|误报|谣言|捏造|虚构|编造|不实|不属实|伪造|被证伪)/u
const rescue=/(?:(?:救活|救回|救出|救下|救起|治好|复活)了?|获救(?:的|者)是)$/u
const observed=/(?:见证|目[睹击送]|看[到见着]|听[到见]|见到|望见|旁观|注视|发现|等待|等候|等着)/u
const otherClaim=s=>observed.test(s)||/(?:证实|得知|获悉|盼望|盼着|宣布|确认|转述|读到|说|告诉|通知)/u.test(s)
function classify(before,tail,stop,status){
  const first=tail.split(/[，,]/u)[0]
  if(indirectUse(before,first))return
  // A completed search resolves absence only. A relative, a possession
  // or a promised search cannot supply a living participant.
  const found=status==='missing'&&!first&&/找到了?(?:失踪|失联|失散|走失)(?:[\d一二两三四五六七八九十百数几多半]+(?:天|日|周|个?月|年|小时))?的$/u.exec(before)
  if(found&&(/(?:说|声称|转述|承诺|只有|打算|若能|设法|想办法|保证|务必)[^。；]{0,16}$/u.test(before.slice(0,found.index))||
    /^[，,][^，,]{0,5}(?:遗体|尸首|尸骨)/u.test(tail)))return
  const active=rescue.exec(before)||found
  const passive=/[把将]$/u.test(before)&&/^(?:救了?[活回出下起]|治好|复活)/u.test(first)
  const clue=returnClue.exec(first)?.[0]
  if(clue&&retracted.test(tail.slice(clue.length)))return
  if(active&&first.startsWith('的'))return
  if(active||passive){
    if(attempted.test(before.slice(0,active?.index??-1)))return
  }else if(clue&&!otherClaim(clue)){
    if(/(?:没|未|无法|是否|能否)/u.test(clue.replace(/没有?死$/u,'')))return
  }else if(status==='death'||!verifiedSurvival(before,tail)){
    if((/[?？]/u.test(stop)||/(?:吗|么|呢)$/u.test(first))&&!/(?:问|说|喊|答|道)[：:]$/u.test(tail))return
    if(!memory.test(first)&&(acts(before,first)||reply.test(tail)))return 'action'
    // A fresh predicate may share the subject even after a negated first one.
    const next=pivot.exec(tail)?.[1]
    if(!next||first.startsWith('的')||memory.test(next)||uncertain(next))return
    if(!returnClue.test(next))return acts(before,next)?'action':undefined
  }
  if(/[?？]/u.test(stop)||/(?:吗|么|断气|尸体|尸身)/u.test(first)||
      /[，,](?:但|然而|却)?[^，,]{0,10}(?:待核实|未曾证实|不治身亡)/u.test(tail))return
  return 'bridge'
}

// A multi-sentence explanation can use a pronoun or a paraphrased
// outcome. Let Main assess that link, but do not treat it as an automatic
// return or accept an isolated action as its own justification.
const outcome=/(?:康复|痊愈|复健|伤已?愈|伤口(?:终于|已经|已)?愈合|恢复了?(?:意识|行动能力|健康)|苏醒|唤醒|获救|救[起回活出上]|脱[险身困]|脱离危险|认错了?人|[误错]判死亡|假死|复活|复生|活着|平安|归[队营家]|回了?家|找到.{0,8}(?:失[踪联散]|走失)|会合)/u
function contextual({before,tail,stop},passage,name){
  const first=tail.split(/[，,]/u)[0]
  if(indirectUse(before,first)||/[?？]/u.test(stop)||
    /^(?:的(?!伤|病|经脉|身体|意识|[骨腿内外旧枪刀]伤)|曾经|可能|也许|如果)/u.test(first))return false
  const full=outcome.exec(tail)
  if(full&&retracted.test(tail.slice(full.index+full[0].length)))return false
  return maskSpeech(passage).split(/[。！？；\n]/u).some(sentence=>{
    if(!sentence.includes(name)&&!/[他她]|伤员|伤者|内伤|外伤|病情/u.test(sentence))return false
    const cue=outcome.exec(sentence)
    if(!cue||retracted.test(sentence.slice(cue.index+cue[0].length)))return false
    const lead=sentence.slice(0,cue.index).split(/[，,]/u).at(-1)
    if(/(?:没|未|不|无从|否认|计划|希望|传言|转述|想要|假如|如果|听说|据说|可能|准备|等待|尚待)/u.test(lead))return false
    const subject=lead.lastIndexOf(name)
    if(subject<0){
      // An outcome before the name must identify the patient, or the text
      // must give us a continuation rather than a second named subject.
      const following=sentence.slice(cue.index+cue[0].length)
      if(following.includes(name)){
        return cue[0]==='获救'&&following.replace(/^(?:的是|者是|的)/u,'').startsWith(name)
      }
      return !lead||/^(?:[他她]|便|趁|确认|正式|伤员|伤者|内伤|外伤|病情)/u.test(lead)
    }
    const act=lead.slice(subject+name.length)
    return !otherClaim(act)&&(!cue[0].startsWith('救')||act.includes('被'))
  })
}

// Scene order and disclosure order can differ. Dates attached to the
// person take precedence over the reporting clause. These are relative
// ordering groups, not a conversion of "last week" to a number of days.
function eventTime({before,tail}){
  const local=before.replace(/[，,]\s*$/u,'').split(/[，,]/u).at(-1)
  const lead=returnClue.exec(tail)?.[0]??tail.match(/^(?:上周|上月|昨天|昨日|前天|今天|今日)/u)?.[0]??''
  return (local+lead).match(/此前|先前|事先|早已|上周|上月|昨天|昨日|前天|今天|今日|次日|翌日|隔天|后来|随后/gu)?.at(-1)
}
const relative={上周:0,上月:0,前天:0,昨天:1,昨日:1,今天:2,今日:2}
function explains(bridge,action){
  if(!action)return true
  const back=eventTime(bridge),acted=eventTime(action)
  if(back in relative&&acted in relative&&back!==acted)return relative[back]<relative[acted]
  if(bridge.at<action.at)return true
  return /^(?:此前|先前|事先|早已)$/u.test(back)||relative[back]<2&&!(acted in relative)
}

// A mention describes the entire card. When verification instead quotes
// a return, locate the very same name in the uncut source sentence.
export function appearanceProof({name,status,chapter},note,{verdict,passage,chapter:source}){
  if(!passage.includes(name)||passage.trim()===name)return false
  if(verdict==='mention')return !appearance(note,name,status)
  const body=eventBody(note)
  const full=[...uses(body,name,status)]
  // A later card can cite this return even while the earlier action is disputed.
  const first=source<chapter?undefined:full.find(c=>c.event==='action')
  const limit=first?.at??Infinity
  for(const quoted of uses(passage,name,status)){
    if(quoted.event!=='bridge'&&!contextual(quoted,passage,name))continue
    for(const claim of full){
      const start=claim.at-quoted.at
      if(start<0||!body.startsWith(passage,start))continue
      if(claim.event==='bridge'){
        if(explains(claim,first))return true
      }else if(claim.event!=='action'&&quoted.event!=='bridge'&&claim.at<limit&&
        contextual(claim,passage.slice(0,limit-start),name))return true
    }
  }
  return false
}

// Mask speech before sentence splitting, retaining offsets for source quotes.
const maskSpeech=body=>body.replace(/“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"/gu,s=>s.replace(/[^。！？?；\n]/g,' '))
function* uses(body,name,status){
  const events=maskSpeech(body)
  for(const match of events.matchAll(/([^。！？?；\n]+)([。！？?；\n]|$)/gu)){
    const [,sentence,stop]=match
    for(let at=sentence.indexOf(name);at>=0;at=sentence.indexOf(name,at+name.length)){
      const tail=sentence.slice(at+name.length).trim()
      const before=contextOf(sentence.slice(0,at),tail)
      const use={at:match.index+at,start:match.index,end:match.index+sentence.length,
        before,tail,stop,event:classify(before,tail,stop,status)}
      yield use
      // A second predicate may share this subject, but a witness cannot
      // inherit the rescue of the person they just saw.
      if(use.event==='action'&&!otherClaim(tail.split(/[，,]/u)[0])){
        const next=tail.match(/^[^，,]+[，,]((?:次日|翌日|隔天|随后|后来).*)/u)?.[1]
        if(next&&classify('',next,stop,status)==='bridge')yield {...use,before:'',tail:next,event:'bridge'}
      }
    }
  }
}
function appearance(note,name,status){
  const body=eventBody(note)
  const events=[...uses(body,name,status)]
  const action=events.find(use=>use.event==='action'),bridge=events.find(use=>use.event==='bridge')
  if(bridge&&explains(bridge,action))return {bridge:true}
  if(!action)return
  const start=Math.max(action.start,action.at-30)
  return {bridge:!!bridge,passage:body.slice(start,Math.min(start+220,action.end))}
}

// One unresolved return may affect several drafted scenes. Keep every affected
// number for a targeted repair, but ask once at the first unbridged action.
export function characterFindings(sorted,history=[]){
  const findings=[]
  for(const {name,status,evidence} of history){
    const primary=evidence.find(e=>e.kind===status)??evidence.find(e=>e.kind==='witness')
    if(!name||!primary)continue
    let first
    const affected=[]
    for(const row of sorted){
      if(row.number<=primary.chapter)continue
      const event=appearance(row.note,name,status)
      if(event?.passage){
        first??={chapter:row.number,proposal:event.passage}
        affected.push(row.number)
      }
      if(event?.bridge)break
    }
    if(!first)continue
    const state={injury:'曾受重伤',death:'前文有死亡描写',missing:'去向未明',reported:'前文只有相关说法'}[status]
    const witness=evidence.find(e=>e.kind==='witness')
    const extra=witness?'。第 '+witness.chapter+' 章第 '+witness.paragraph+' 段是证词「'+witness.quote+'」，不能据此确认生死':''
    findings.push({kind:'source',from:first.chapter,to:first.chapter,...first,earlier:primary.chapter,
      paragraph:primary.paragraph,expected:primary.quote,character:name,affected,
      reason:name+state+extra+'。这里安排本人行动，是否要补充过渡，或改为他人的回忆？'})
  }
  return findings
}

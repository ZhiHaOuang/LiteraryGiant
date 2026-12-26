import {eventBody} from './planning-drift.js'

// Only direct participation needs a bridge. Preserve the distinction between
// a character speaking now and people discussing, quoting or remembering them.
const mediated=/(?:想起|回想|忆起|回忆|记起|记得|追忆|讲述|提起|谈及|提到|说起|复述|转述|回顾|昔日|当年|过去的|从前|闪回|幻觉|幻影|梦到|梦见|梦中|梦里|传闻|谣传|传言|据说|听说|假扮|冒充|伪装成|以为|前情|倒叙|追述|生前|怀疑|猜测|假设|假如|如果|倘若|要是|除非|只要|若|或许|可能|是否|一旦|万一|[“「『"]|(?:信中|档案|日记|记录|报告|口供|旧信).{0,8}(?:写|称|显示|记载|记录)|(?:声称|谎称|告诉.{1,8}说|据称))/u
const memory=/^(?:的|当年|曾经|曾|过去|当初|昔日|从前|生前|此前|之前|当时|早年|旧日|留下的|当年的|没有|不会|没能|同名|尚未|不再|并未|未曾|若|如果|可能|或许)/u
const yearsAgo=/(?:[\d零〇一二两三四五六七八九十百千几多半数]+(?:多)?(?:年|月|天|日|周|载|个?月)(?:以|之)?前|旧时|往昔|昔年)/u
const documentary=/(?:照片|相片|画像|录像|记录|旧档|手记|日记|回忆录|画面|信件|来信|告示|碑文|雕塑|传记|遗像|梦境|倒影|影像)(?:之中|之上|中|上|里|内|显示|写着|提到|可见)/u
const indirect=/(?:在[^，。]{0,8}(?:记忆|梦|回忆|画面|照片|相片|录像|画像|影像|书信|档案|故事|幻象|传说)(?:之中|中|上|里)|在梦里|的回忆|的幻觉|的旧事|旧日的|幻象|遗言|旧信|回响|重现|传闻|有待核实|待核实|未确认|尚待确认|(?:的|之)(?:记载|往事|传说|记录|说法|影像))/u
function indirectUse(before,tail){
  const first=tail.split(/[，,]/u)[0]
  if(memory.test(tail)||indirect.test(first)||yearsAgo.test(first))return true
  if(/(?:另一个|同名的?|化名|名叫|小|老|大)$/u.test(before))return true
  if(/(?:说|称|说道|说过|听闻|听到|告诉他|告诉她|听人讲)[，,:：\s]*$/u.test(before))return true
  // An explicit transition can end a recollection within the same sentence.
  const current=before.split(/(?:回到现在|回到眼下|镜头切回|回到现实|此时此刻)/u).at(-1)
  if(documentary.test(current)||yearsAgo.test(current))return true
  if(/[，,]$/u.test(current)&&/^(?:随后|随即|接着|此时|忽然|突然)/u.test(tail)&&
      !/(?:假如|如果|若|一旦|只要|倘若|梦里|梦中)/u.test(current))return false
  return mediated.test(current)
}
const returnClue=/^(?:(?:原来|实际上|其实)(?:只是|是)?|此前|已经|早已|已|终于|竟然|竟|意外|仍然|仍|并|当时|在[^，。]{1,10}){0,3}(?:幸存|活着回来|还活着|没死|没有死|假死|诈死|死里逃生|逃过一劫|脱险|获救|被[^，。]{0,8}救(?:回|下|出|活)|伤愈|康复|养好伤|苏醒|醒来|复活|重生|脱困|平安归来|死而复生|重新获救|获释)/u
const present=/^(?:(?:本人|已|已经|竟然|竟|匆匆|连夜|立即|正在|又|仍然|仍|亲自|亲口|当众|当场|立刻|随即|突然|随后|当面|直接|率先|再次|正|也|却|又一次|径直|缓缓|上前|赶来|主动|带头|独自|重新|公然|冷冷地|低声|大声|开口|从[^，。]{1,8}){0,4})(?:说|道|喊|叫|骂|斥|问|答|阻止|拒绝|不同意|不服|不肯|反对|要求|质问|走|来|致辞|出场|现身|登场|露面|赶到|到场|抵达|参加|出席|回到|返回|归来|重返|站|坐|看|听|盯|冲|带|领|把|将|与|同|和|率|召集|向|派|接过|在|命令|宣布|下令|提出|担任|坚持|主持|伸手|推门|出手|挥|举起|拿|推开|递|拔|决定|签|劝|笑|示意|闯|迎|出发|上前|点头|摇头|打断|阻拦|救下|翻|打开|写|发言|辩|抽出|掏出|踏|坐下|质疑|出现)/u

// A draft may verify survival after an injury. Require an observed
// transition, not a plan to investigate or a second-hand report.
function verifiedSurvival(before,tail){
  if(/(?:即便|即使|假定|说|转述|声称|谎报|传来|口信|听闻|梦见|写着|纸上|传出|捏造)/u.test(before)||
     /(?:不实|谣|假消|未获证实|捏造|编造|为假|误报|误传|失实)/u.test(tail))return false
  const observed=/(?:查明|核验|查验|检验|检查|亲见|亲眼|当场|当面|见到|找到|追上|赶到|查到|认出)[^。；]{0,24}(?:确认|查明|证实|核实)$/u
  if(observed.test(before)&&!/(?:没|未|否|不|难|无|欲|想|求|能否|打算|准备|等待|将|拟|待)[^，,]{0,6}(?:确认|查明|证实|核实)$/u.test(before)&&
    /^(?:身负重伤|重伤|伤重|伤势严重|身受重伤)(?:但|却)?(?:仍然?活|尚活|尚存一息|还活着|并未身亡|并未死去)/u.test(tail))return true
  // Being carried back alone says nothing about being alive.
  return /^被(?:人|众人|同伴)?(?:抬|搀扶|护送|背)(?:入|进|回|到)[^，,。]{1,12}[，,](?:[^，,。]{1,20}(?:未愈|未好|流血|虚弱|溃烂)[，,]){0,2}(?:他|她)?(?:开口|亲口|亲自|仍要|回答|交代|醒来|睁开眼|说话)/u.test(tail)
}

function appearance(note,name,status){
  for(const [,sentence,stop] of eventBody(note).matchAll(/([^。！？?；\n]+)([。！？?；\n]|$)/gu)){
    for(let at=sentence.indexOf(name);at>=0;at=sentence.indexOf(name,at+name.length)){
      const before=sentence.slice(0,at),tail=sentence.slice(at+name.length)
      const recovery=status!=='death'&&verifiedSurvival(before,tail)||returnClue.test(tail)||/(?:救活|救回|救出|救下|治好|复活)了?$/u.test(before)
      if(indirectUse(before,recovery?tail.replace(/^此前/u,''):tail))continue
      if(recovery){
        if(/[?？]/u.test(stop)||/(?:吗|么|传闻|传言|谣言|消息|说法|未证实|待核实|不属实)/u.test(tail))continue
        return {bridge:true}
      }
      const reaction=/^[^，,]{0,14}[，,](?:当众|当即|开口|怒)?(?:骂|斥责|质问|举起|大喊|拔出|拍桌|拒绝|宣布|发誓)/u
      if(!present.test(tail)&&!reaction.test(tail)&&!/^开口(?:解释|答复|申辩|交代|辩解|询问)/u.test(tail))continue
      const start=Math.max(0,at-30)
      return {passage:sentence.slice(start,start+220)}
    }
  }
}

// One unresolved return may affect several drafted scenes. Keep every affected
// number for a targeted repair, but ask once at the first unbridged action.
export function characterFindings(sorted,history=[]){
  const findings=[]
  for(const {name,status,evidence} of history){
    const primary=evidence.find(e=>e.kind===status)??evidence.find(e=>e.kind==='witness')
    if(!primary)continue
    let first
    const affected=[]
    for(const row of sorted){
      if(row.number<=primary.chapter)continue
      const event=appearance(row.note,name,status)
      if(event?.bridge)break
      if(!event)continue
      first??={chapter:row.number,proposal:event.passage}
      affected.push(row.number)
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

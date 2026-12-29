import {eventBody} from './planning-drift.js'

// A report, a belief or the contents of a document is not evidence of the
// reported event. Inspect the enclosing sentence even for a short quotation.
const testimony=/(?:听说|据说|据传|传闻|谣传|传言|谎称|自称|坚称|声称|宣称|误以为|误信|以为|猜测|怀疑|梦见|转述|复述|口供|供词|证词|据.{1,8}所说|(?:报告|账本|档案|旧档|记录|卷宗|传单|信中|纸上).{0,8}(?:写|称|记|显示)|(?:谎言|误解|误会|错记|说法不一|互有出入))/u
const hypothetical=/(?:假如|假使|如果|若无|只要|一旦|计划|打算|准备尝试|希望|是否|设想|尚未|并未|没有|没能|无法|并非|不能|不会|并不|做不到|未能)/u
function sentence(text,at){
  const left=text.slice(0,at).split(/[。！？；\n]/u).at(-1)
  return left+text.slice(at).split(/[。！？；\n]/u)[0]
}

// A full stop inside a quotation can separate the reporting verb from
// the excerpt and put the closing mark in the next sentence.
const speech=/(?:说|称|道|表示|回答|声辩|争辩|喊|写)[：:]?[“「『"][^”」』"\n]*$/u
export function inSpeech(text,quote){
  const at=text.indexOf(quote)
  return at>=0&&!/^[”」』]/u.test(quote)&&speech.test(text.slice(0,at))
}

export function reportedOnly(text,quote){
  const start=text.indexOf(quote)
  if(start<0)return true
  const context=sentence(text,start)
  return testimony.test(context)||speech.test(context)||inSpeech(text,quote)||/[“「『"].+[”」』"]/u.test(context)&&
    /(?:说|称|道|回答|声辩|争辩|喊|写)[：:“「『"]|[”」』"].{0,8}(?:说|称|道)/u.test(context)
}

export function manuscriptLine(chapters,chapter,paragraph){
  const row=chapters?.find(c=>c.number===chapter)?.paragraphs?.[paragraph-1]
  return row?.paragraph===paragraph&&typeof row.text==='string'?row.text:undefined
}

// Conservative fallback for explicit, named activation constraints. Other
// source conflicts require two validated quotations supplied by Main.
const slow=/(?:转化|施放|施法|施展|发动|启动|生效|附魔|蓄力|准备|转移|转换)(?:的)?(?:过程|速度|时间)?(?:十分|非常|相当|需要|必须|颇为|极为|较为|很|要)?(?:缓慢|漫长|耗时|费时|很久|很长时间|至少[\d一二三四五六七八九十]+(?:分钟|刻钟|小时|时辰))/u
const touch=/(?:必须|只能|需要|须|通过|依靠)(?:直接|亲自|先|以手|用手)?(?:接触|触碰|触摸)(?:目标|物体|对象|对方|受术者|才能)/u
const instant=/(?:瞬间|立时|立刻|立即|顷刻|霎时|当即|转瞬|刹那|眨眼间|一瞬间|马上|瞬息间)(?:就|便|变得|变成|使)?(?:轻|重|变|完成|生效|起效|奏效|转化|消失|浮起|升起|飘|化作|缩小|放大|点燃|成功|启动|附魔|凝固|冻结|结冰|复原|显现|隐形|融化|传送|治愈)/u
const remote=/(?:隔空|遥隔|不(?:必|用|需)接触|未(?:曾)?触碰|并未接触|远程).{0,18}(?:施放|施展|施法|发动|让|使|将|转化|附魔|生效|奏效)/u
const activated=/(?:按(?:上|在|住)|触碰|碰到|触摸|抵住|伸手|贴上|施放|施展|施法|发动|转化|附魔|魔力|能力|咒语|启动|激活|蓄力|转换)/u
const explained=/(?:早已|事先|预先|提前|此前|昨晚|昨夜|先前|早就|已经|完成后|转化后|施法后|准备好|耗时|许久|良久|过了|之后才|获得新|觉醒|突破|改良|进化|例外|等了|等待)/u

function subjects(text){
  const names=new Set()
  for(const match of text.matchAll(/(?:^|[。；\n])([\p{Script=Han}·]{2,6}?)(?=虽然|虽已|的(?:主要|特殊|新)?(?:能力|魔力|法术|附魔|转化|施法|装置)|必须(?:先)?(?:接触|触碰))/gu))names.add(match[1])
  for(const match of text.matchAll(/(?:例如|包括|比如|代表是|如有)([\p{Script=Han}·、]{2,40})(?:。|，|$)/gu)){
    for(const name of match[1].split(/[和与及、]/u))if(name.length>=2&&name.length<=6)names.add(name)
  }
  return [...names].filter(n=>!/^(?:这些|他们|她们|主要|所有|这种|他的|她的|该类|施法者|目标|持有者)/u.test(n))
}

export function manuscriptFindings(cards,chapters=[]){
  const rules=[]
  for(const source of chapters)for(const row of source.paragraphs??[]){
    const text=row.text
    if(!text||!Number.isSafeInteger(row.paragraph)||!slow.test(text)&&!touch.test(text))continue
    for(const pattern of [slow,touch]){
      const m=text.match(pattern)
      if(!m||reportedOnly(text,m[0]))continue
      const prior=sentence(text,m.index)
      if(hypothetical.test(prior)||prior.length>240)continue
      for(const name of subjects(text))rules.push({name,earlier:source.number,paragraph:row.paragraph,prior,pattern})
    }
  }
  const scoped=scopeFindings(cards,chapters)
  if(!rules.length)return scoped
  const found=new Map()
  for(const {number,note} of cards){
    const body=eventBody(note)
    for(const passage of body.split(/[。！？；\n]/u)){
      if(!passage||passage.length>240||testimony.test(passage)||hypothetical.test(passage)||explained.test(passage)||reportedOnly(body,passage))continue
      const immediate=instant.test(passage)&&activated.test(passage),distance=remote.test(passage)
      if(!immediate&&!distance)continue
      for(const {name,earlier,paragraph,prior,pattern} of rules){
        if(earlier>=number||!passage.includes(name))continue
        const slowRule=pattern===slow
        if(slowRule?!immediate:!distance)continue
        const action=passage.slice(passage.indexOf(name)+name.length)
        if(slowRule?!(instant.test(action)&&activated.test(action)):!remote.test(action))continue
        const key=JSON.stringify([number,name,slowRule])
        if(!found.has(key))found.set(key,{earlier,paragraph,prior,chapter:number,passage,
          reason:name+(slowRule?'的能力在原文中生效较慢，章卡写成立即奏效，是否需要补充准备过程？':'的能力需要接触目标，章卡写成隔空施展，条件是否发生了变化？')})
      }
    }
  }
  return [...scoped,...found.values()]
}

// An explicit "can work at a distance" is counter-evidence to a blanket
// contact rule. A missing mention of contact alone is NOT counter-evidence.
// Keep the named examples inside their source paragraph and category.
const distanceRule=/(?:能|可|能够|可以)(?:在.{1,6})?(?:离开自身|远距离|隔空|远程)(?:直接)?(?:施展|施放|生效|起效|发动|使用|奏效)|(?:无须|不必|无需)接触(?:目标|物体|对方|对象)?(?:也能|即可|就能)/u
const contactRule=/(?:必须|须|需要|需|只能|要)(?:先|亲自|直接|通过|靠)?(?:接触|触碰|触摸)(?:目标|物体|对象|对方|受术者|施放|施展|才能|才可|才会|方可|生效|才行)/u
const universal=/(?:所有|全都|一律|各项|全部|都|均|无一例外)/u

function members(text){
  const list=new Set(subjects(text))
  for(const m of text.matchAll(/(?:^|[。：；\n])([\p{Script=Han}·、]{2,70}?)(?:都|均)?(?:归入|属于|归为)(?:这|该|此|第)/gu)){
    for(const name of m[1].split(/[和与及、]/u))if(name.length>=2&&name.length<=8)list.add(name)
  }
  return list
}

export function scopeFindings(cards,chapters=[]){
  const found=[]
  for(const {number:earlier,paragraphs} of chapters)for(const {paragraph,text} of paragraphs??[]){
    const m=text?.match(distanceRule)
    if(!m||!Number.isSafeInteger(paragraph)||reportedOnly(text,m[0])||hypothetical.test(sentence(text,m.index))||
       contactRule.test(text)||text.split(/第[一二三四五六七八九十\d]+类/u).length>2)continue
    const prior=text.length<=240?text:sentence(text,m.index)
    if(prior.length>240)continue
    const names=members(prior)
    if(!names.size)continue
    for(const {number:chapter,note} of cards){
      if(chapter<=earlier)continue
      const body=eventBody(note)
      for(const row of body.split(/[。！？\n]/u)){
        const match=row.match(contactRule)
        if(!match||row.length>240||testimony.test(row)||reportedOnly(body,row)||
           hypothetical.test(row)||/(?:条件改变|新限制|变为|进化|突破|改良|并非|并不|未必|不是|不一定|不都|无需|不需要|除外|误传|一度以为|误认为|暂时|这次|受限于|特例|例外)/u.test(row))continue
        const left=row.slice(0,match.index),own=left.split(/[；，：]/u).at(-1)
        const scope=universal.test(own)&&/^(?:各项|所有人|众人|她们|他们|全都|一律|全部|均|都)/u.test(own)?left:own
        const name=[...names].find(n=>scope.includes(n)&&
          (universal.test(own)||new RegExp(n+'(?:的(?:能力|法术|施法|魔力))?$','u').test(own)))
        if(name)found.push({earlier,paragraph,prior,chapter,passage:row,
          reason:name+'所属类别有离体或远程生效的依据。是否把别人的接触条件套给了这一类，或缺少解释新限制的情节？'})
      }
    }
  }
  return found
}

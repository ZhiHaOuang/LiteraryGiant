const digits='零一二三四五六七八九'
function positiveNumber(value){
  const n=Number(value)
  return Number.isSafeInteger(n)&&n>0?n:0
}
export function chapterNumber(label){
  if(/^\d+$/.test(label))return positiveNumber(label)
  const normalized=label.replaceAll('两','二').replaceAll('〇','零')
  if(/^[零一二三四五六七八九]+$/.test(normalized))
    return positiveNumber([...normalized].map(c=>digits.indexOf(c)).join(''))
  // Reject repeated or ascending units rather than guessing at a chapter.
  let total=0,current=0,previous=Infinity
  for(const c of normalized){
    const unit={十:10,百:100,千:1000}[c]
    if(unit){
      if(unit>=previous)return 0
      total+=(current||1)*unit;current=0;previous=unit
    }else{
      if(current||!digits.includes(c))return 0
      current=digits.indexOf(c)
    }
  }
  return total+current
}

// A future chapter is a target, not permission to fetch it. A reading verb
// must introduce the list. A visible reference to a card is not prose.
const labels=String.raw`(?:\d+|[零〇一二两三四五六七八九十百千]+)`
const item=String.raw`第?\s*${labels}\s*章?`
const span=String.raw`${item}(?:\s*[至到—–\-~～]\s*${item})?`
const reading=/(?:读取|读完|查阅|读一读|读|参考|阅读|审读|检查|核对|基于|根据|依据|对照|结合|参照|分析|看看|看|查)(?:一下|已有|本书|原书|的|\s)*/gu
const chapterList=new RegExp('^(?:原文|正文|手稿)?\\s*('+span+'(?:\\s*[、,，和及与]\\s*'+span+')*)','u')
const negated=/(?:不要|禁止|不允许|不得|不许|不准|请勿|勿|无需|不必|不用|别|不需要|不能|不想|暂时不|先不|不)(?:再|去|继续|额外|直接|单独|先|让成员|让分析成员|\s)*$/u
const insufficient='请指定需要参考的 1—8 个正文章号，或仅按当前章卡规划。'

function authorRequest(brief){
 return brief.replace(/^【作者答复 [\w:-]+】\n[^\n]+\n决定：/,'')
  .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|(?![\s\S]))|^\s*>.*$|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|《[^》]*》|`[^`\n]*`|"[^"\n]*"/gm,' ')
  // "我刚读过的第 2 章" still names a source document, not a reader persona.
  .replace(/((?:只|仅)(?:使用|用|参考|根据|读|看|阅读|按|凭))\s*(?:我|你|我们)?(?:刚刚|刚才|刚|之前|上回|已经|当时)?(?:看过|读过|读到|看到)的(?=\s*(?:第|前|正文|原文|手稿))/gu,'$1')
}
const boardOnly=/(?:只|仅)(?:在|用|使用|凭|按|看|查阅|读|根据|依据|参考|基于)(?:当前|已有)?(?:对话|章卡|工作板|面板)/u
const materials=String.raw`(?:档案|主档|资料|\bMain\b)`
const decline=String.raw`(?:不含|排除|略过|跳过|忽略|禁用|不用|不要|不带|不依赖|不看|不考虑|不加|不需|不必|无需|无须|禁止|不得|勿|搁置|放(?:在|到)?一边|别(?:再|把|让|拿|用|带|加|读|附|从|调))`
const nearby=String.raw`[^，,。！？\n]{0,18}`
// Rank positive instructions only. Quoted dialogue and a request to
// leave a character out cannot make their profile more salient.
const skipTopic=new RegExp(decline+'|不写|不提|不让|不登场|不出场|不再出场|别写|别提|别安排|不许|禁止','u')
export function planningTopic(brief){
 return authorRequest(brief).split(/[，,。！？!?；;\n]/u).filter(part=>!skipTopic.test(part)).join('，')
}

const excludeMain=new RegExp(decline+nearby+materials+'|'+materials+nearby+decline,'iu')

// An explicit exclusion of *only* supplementary documents leaves the
// separately requested manuscript scope intact. Mixed or ambiguous denials
// must still be checked by the normal negative reading rules.
const supplement=String.raw`(?:(?:任何|已有|现有|其他|额外)的?)?(?:人物|故事|角色|背景)?(?:资料档案|档案资料|${materials})`
const supplements=String.raw`${supplement}(?:[和及与、]${supplement}){0,2}`
const extrasAlone=new RegExp(String.raw`(?:不要|不必|无需|禁止|不得|别|勿|不)(?:再|额外|去|直接|\s)*(?:读取|读|看|查询|查阅|查|参考|使用|用|调取|加载|检索|分析|核对|结合|访问|打开)?\s*${supplements}(?:了|哦)?(?=[，,。！？；;\n]|$)`,'giu')
const extrasFirst=new RegExp(String.raw`(?:^|[，,。！？；;\n])\s*${supplements}(?:这次|这回|本轮)?(?:先|暂时)?(?:不|别|不用|无需)(?:读|看|查阅|查|参考|使用|用|加载|引入)(?:了)?(?=[，,。！？；;\n]|$)`,'giu')
function withoutExtras(request){
 return request.replace(extrasAlone,' ').replace(extrasFirst,' ')
}
function readingScope(brief){
 return withoutExtras(authorRequest(brief))
}

// A regular author plan may discuss a viewpoint. A strict knowledge-only
// exercise requires an isolated conversation and confirmed time anchor.
// Read from the scope instruction onwards. "他对自己的认知仅限于身份"
// describes the character. "材料仅限于他的认知" constrains the planner.
const limited=[
 /(?:只|仅|严格)(?:允许|能|许|可|准)?(?:你|成员|模型)?(?:引用|使用|用|查阅|查看|调取|依据|根据|参考|基于|按|从|以|凭)/u,
 /(?:^|你|成员|模型)(?:只|仅)(?:掌握|知道)|(?:只|仅)(?:能|可|准|允许)(?:掌握|知道)/u,
 /仅限|限于|限[制定](?:在|为)|(?:^|材料|资料|信息|范围|取材)限|(?:不得|不能|不要)(?:超出|越过)/u,
]
const knowledge=/(?:所知|所见所闻|见闻|已知|已掌握|(?:认知|知识|知情)范围|的认知|亲眼见过|视野(?:内|里)|(?:知道|知晓|知情|掌握|了解|听说|听见|听到|看到|看见|看过|读到|读过|看得见|能接触到)的)/u
const readerEvidence=/(?:向|给|对)读者(?:已经|已)?(?:展示|揭示|披露|透露|公开|看过)|告诉读者的/u
const forbiddenInfo=/(?:不能|不准|不得|禁止|不允许|不应|不要)(?:看到|知道|使用|获得|接触|提供|透露|传给|传入|给你)/u
function limitedViewpoint(text){
 if(/严格限知/u.test(text))return true
 // A prohibition can come after its object ("她不知道的内容不能提供给你").
 const constrained=scope=>knowledge.test(scope)||readerEvidence.test(scope)
 if(forbiddenInfo.test(text))return constrained(text)
 return limited.some(pattern=>{
  const start=text.search(pattern)
  return start>=0&&constrained(text.slice(start))
 })
}
const onlyText=new RegExp(String.raw`(?:只|仅|限)(?:允许|能|可)?(?:看|查阅|读|阅读|用|使用|参考|根据|依据|分析|核对|基于|按|从|以|凭)\s*(?:第?\s*${labels}\s*(?:章|[、,，和及与至到—–\-~～])|(?:本章|书中|本书|选定的)?(?:正文|原文|手稿))`,'u')
export function planningMaterials(brief=''){
 const request=authorRequest(brief).replace(/(?:不要|不必|无需|不用|不|别|不应)(?:仅仅|仅|只|限于|限[制定](?:在|为)|严格限知)/gu,' ')
 for(const clause of request.split(/[，,。！？\n]/u)){
  // A restriction to prose can itself be narrowed to a person's knowledge
  // ("只用原文中他知道的部分"). A separate discussion of viewpoint needn't be.
  const text=clause.replace(onlyText,(match,i)=>
    /^(?:中|内|里|和|与|及|加上)/u.test(clause.slice(i+match.length))?'只用':' ')
  if(!limitedViewpoint(text.trim()))continue
  if(/读者/u.test(text))throw Error('仅限读者已知内容需要单独核实阅读位置。普通作者规划会使用其他信息，本轮已停止。')
  throw Error('严格限知请用「人物推演」，选择已确认的人物、事件和事件前后。普通作者规划会使用其他信息，本轮已停止。')
 }
 return onlyText.test(request)||excludeMain.test(request)||withoutExtras(request)!==request?'prose':'author'
}

// Without a chapter position, only an explicit request for the CURRENT
// reviewed archive grants a separate lookup. No prose or old extracts are
// selected by this request. Quoted text, board labels and history are inert.
export function currentArchive(brief=''){
 if(/^【作者答复/u.test(brief))return
 const request=authorRequest(brief).replace(/[ \t　]/gu,'')
 if(boardOnly.test(request)||planningMaterials(request)!=='author'||
    /视角|第一人称|限知|闭卷|\bPOV\b|历史|当时|此前|之前|早期|旧版|截至|截止|为止|过去|前文|原文|正文|手稿|先不|(?:不|勿|别|无需|禁止|排除|忽略|禁用|跳过|严禁|避免)[^，,。！？；;\n]{0,20}(?:档案|主档|资料|Main|查|读|参考|用)|[0-9零〇一二两三四五六七八九十百千]+章/iu.test(request.replace(/下一章/gu,'')))return
 const match=/(?:^|[，,。！？；;\n])(?:请|帮我|先|再|仅|只|你|这次|直接|务必|本次)*(?:分析|核对|参考|按|按照|查阅|对照|结合|依据|使用|用|查询|根据|查|看|读取|基于)(?:一下)?(?:本书的?)?(?:当前|最新|现有)的?(?:已(?:独立)?审(?:核|查)?(?:过|通过)?的?)?(人物|角色|情节|剧情|环境|世界)?(?:主档案?|档案|Main)/iu.exec(request)
 if(!match||/(?:档案|主档|Main)/iu.test(request.replace(match[0],'')))return
 return match[1]?({人物:'people',角色:'people',情节:'plot',剧情:'plot',环境:'world',世界:'world'})[match[1]]:'all'
}

const afterPosition=/^(?:之后|以后|后(?!半|段|面部分|来|记|缀))/u
const barePosition=/(?:^|[，,。！？；;\n]|从|在|规划|安排|构思|设计|规划一下)$/u
const rangeEnd=new RegExp(labels+'章?[至到—–\\-~～、和及与]$','u')
const deniedPosition=/(?:不要|别|不想|不是|并非|没让|没有让|不用|不必|禁止|不许|不能|不准|无需|不从|不在|不得|勿)[^，,。！？；;\n]{0,14}$/u
const direct=/(?:^|[，,。！？；;\n])(?:请|你|现在|本次|这次|帮我|麻烦|给我|替我|为我|我们|直接|就|继续|来|先|再|或|或者|规划|安排){0,6}$/u
const join=/(紧接着?|接着|延续|衔接|承接|续接|接续|接上|从)(?:本书的?|现有正文的?)?$/u
const nextStep=/^(?:[，,。！？；;\n]|$|往后|往下|(?:请|帮我|给我|继续|来|再|做个|做一个){0,3}(?:规划|安排|构思|设计|整理|续写|写下一))/u

// A direct continuation verb plus an ordinal can authorize bounded
// look-back. “从第 N 章” alone might just start a list of future targets.
function following(before,tail,last=false){
 const link=join.exec(before)
 if(!link||!direct.test(before.slice(0,link.index)))return false
 if(/^的?(?:结尾处?|末尾|收尾)(?!的规划|的?(?:章卡|章纲|大纲|提纲))/u.test(tail))return true
 if(link[1]==='从'&&/^往(?:后|下)(?:[，,。！？；;\n]|$|继续|规划|安排|构思|设计|续写)/u.test(tail))return true
 return last&&afterPosition.test(tail)||(last||link[1]!=='从')&&nextStep.test(tail)
}

// "After N" grants only bounded look-back, never chapter N+1 prose. Explicit
// reading lists (including exclusions) take precedence over inferred scope.
export function continuationTarget(brief,linkedAfter,latest){
 const request=readingScope(brief)
 if([...request.matchAll(reading)].some(m=>negated.test(request.slice(Math.max(0,m.index-36),m.index))))return null
 if(boardOnly.test(request)||/(?:仅|只)(?:能)?(?:看|查|读|用|参考|依据|根据|按|基于)|(?:不要|别|不得|不许|禁止|不准|勿|无需|不必|不用|不需要|不能|不想|先不|不)(?:再|去|直接|自动|额外|要|\s)*(?:读|阅读|看|查|参考|基于|根据|使用|用|调取|加载|检索|分析|核对|结合|访问|打开|引入|碰)/u.test(request))return null
 const compact=request.replace(/[ \t　]+/gu,'')
 const numeric=compact.replace(/(?:最新一?章|最后一章)/gu,' ')
 const anchors=new Set()
 const numbered=new RegExp('(第?)('+labels+')章','gu')
 if(/(?:不要|别|不得|禁止|不必|不用|无需)(?:再|先|继续|直接)*(?:规划|构思)/u.test(compact))return null
 for(const match of numeric.matchAll(numbered)){
   const before=numeric.slice(0,match.index),tail=numeric.slice(match.index+match[0].length)
   // “下一章之后” and “写三章之后” aren't requests to read chapters 1 or 3.
   if(!match[1]&&!barePosition.test(before))continue
   if(!afterPosition.test(tail)&&!(match[1]&&following(before,tail)))continue
   if(deniedPosition.test(before)||rangeEnd.test(before))return null
   anchors.add(chapterNumber(match[2]))
 }
 if(numeric!==compact&&anchors.size)return null
 if(!anchors.size&&latest&&!/^【作者答复/u.test(brief)&&
    !numbered.test(numeric.replace(/(?:上|下)一章/gu,''))){
   const last=/(?:最新一?章|最后一章)/u.exec(compact)
   if(last&&following(compact.slice(0,last.index),compact.slice(last.index+last[0].length),true)){
     const n=latest()
     if(Number.isSafeInteger(n)&&n>0&&n<=999999)return n
   }
 }
 // An answer can resume only the exact board question that opened this scope.
 // Re-read that position, never reuse its old manuscript or infer from the label.
 if(!anchors.size&&/^【作者答复 [\w:-]+】\n[^\n]+\n决定：/.test(brief)&&
    !new RegExp(labels+'\\s*章','u').test(request)&&linkedAfter)anchors.add(linkedAfter)
 const [n]=anchors
 return anchors.size===1&&Number.isSafeInteger(n)&&n>=1&&n<=999999?n:null
}

export function requestedChapters(brief,analysisFirst=false){
 let requireText=false
 const request=readingScope(brief).replace(
   /(?<!不)(?<!不要)(?<!别)(?:只|仅)(?:允许|能|可)?(?:使用|用|以|从|按|凭|看|查(?!阅))\s*/gu,
   (verb,index,source)=>{
    const rest=source.slice(index+verb.length)
    const list=chapterList.exec(rest)
    const prose=/^(?:原文|正文|手稿)/.test(rest)
    if(prose&&!list){requireText=true;return ' '}
    if(!list||!list[1].trimEnd().endsWith('章'))return verb
    return prose||/^\s*的?\s*(?:原文|正文|手稿)/.test(rest.slice(list[0].length))?'阅读':verb
   })
 if(boardOnly.test(request))return []
 const chapters=new Set(),excluded=[]
 let noProse=false
 for(const match of request.matchAll(reading)){
  const denied=negated.test(request.slice(Math.max(0,match.index-36),match.index))
  const rest=request.slice(match.index+match[0].length)
  const list=chapterList.exec(rest)
  // A bare 看/查 can refer to the board. Require an explicit prose object.
  if(!denied&&/^(?:看|查(?!阅))/.test(match[0]))continue
  if(!list||!list[1].trimEnd().endsWith('章')){
   if(denied){
    if(!/^(?:后文|后续|后面|未来|下[一\d两三四五六七八九十]?[章节])/.test(rest))noProse=true
    continue
   }
   if(/^(?:原文|正文|手稿|前文|前(?:几|[\d一二两三四五六七八九十百千]+)章|设定集|资料库)/.test(rest))throw Error(insufficient)
   continue
  }
  if(/^\s*的?\s*(?:章?卡|章?纲|细纲|大纲|(?:规划|计划|安排)(?!第|[上下前后这本]|[\d一二三四五六七八九十]))/.test(rest.slice(list[0].length)))continue
  for(const token of list[1].replace(/[第章\s]/g,'').split(/[、,，和及与]/)){
   const [a,b=a]=token.split(/[至到—–\-~～]/).map(chapterNumber)
   if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a)throw Error(insufficient)
   if(denied){excluded.push([a,b]);continue}
   if(b-a>=8)throw Error(insufficient)
   for(let n=a;n<=b;n++)chapters.add(n)
  }
 }
 if(chapters.size&&(noProse||excluded.some(([a,b])=>[...chapters].some(n=>a<=n&&n<=b))))throw Error('正文阅读范围冲突，请确认允许参考的章节。')
 if(noProse)return []
 // A request to inspect the board does not grant access to the manuscript.
 // Never silently turn an unresolved prose review into board-only planning.
 if(analysisFirst&&!chapters.size){
  const beforePlan=request.split(/(?:然后|接着|之后|再|并)(?:请|帮我|让)?(?:做个|做一个|做一下)?(?:规划|构思|设计|安排)/u,1)[0]
  if(!/(?:章卡|章纲|大纲|细纲|工作板|面板)/.test(beforePlan)||/(?:正文|原文|手稿)/.test(beforePlan))throw Error(insufficient)
 }
 if(chapters.size>8||requireText&&!chapters.size)throw Error(insufficient)
 return [...chapters].sort((a,b)=>a-b)
}

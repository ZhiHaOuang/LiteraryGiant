const digits='零一二三四五六七八九'
export function chapterNumber(label){
  if(/^\d+$/.test(label))return Number(label)
  if(/^[零〇一二两三四五六七八九]+$/.test(label))return Number([...label.replaceAll('两','二').replaceAll('〇','零')].map(c=>digits.indexOf(c)).join(''))
  let total=0,current=0
  for(const c of label.replaceAll('两','二').replaceAll('〇','零')){
    const unit={十:10,百:100,千:1000}[c]
    if(unit){total+=(current||1)*unit;current=0}
    else current=digits.indexOf(c)
  }
  return total+current
}

// A future chapter is a target, not permission to fetch it. A reading verb
// must introduce the list. A visible reference to a card is not prose.
const labels=String.raw`(?:\d+|[零〇一二两三四五六七八九十百千]+)`
const item=String.raw`第?\s*${labels}\s*章?`
const span=String.raw`${item}(?:\s*[至到—–\-~～]\s*${item})?`
const reading=/(?:读取|读完|查阅|读一读|读|参考|阅读|审读|检查|核对|基于|根据|依据|对照|结合|参照|分析|看看|看|查)(?:一下|已有|本书|原书|的|\s)*/gu
const chapterList=new RegExp('^(?:原文|正文)?\\s*('+span+'(?:\\s*[、,，和及与]\\s*'+span+')*)','u')
const negated=/(?:不要|禁止|不允许|不得|不许|不准|请勿|勿|无需|不必|不用|别|不需要|不能|不想|暂时不|先不|不)(?:再|去|继续|额外|直接|单独|先|让成员|让分析成员|\s)*$/u
const insufficient='请指定需要参考的 1—8 个正文章号，或仅按当前章卡规划。'

function authorRequest(brief){
 return brief.replace(/^【作者答复 [\w:-]+】\n[^\n]+\n决定：/,'')
  .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|(?![\s\S]))|^\s*>.*$|“[^”]*”|「[^」]*」|"[^"\n]*"/gm,' ')
}
const boardOnly=/(?:只|仅)(?:在|用|按|根据|依据|参考|基于)(?:当前|已有)?(?:对话|章卡|工作板|面板)/u
// "After N" grants only bounded look-back, never chapter N+1 prose. Explicit
// reading lists (including exclusions) take precedence over inferred scope.
export function continuationTarget(brief,linkedAfter,latest){
 const request=authorRequest(brief)
 if([...request.matchAll(reading)].some(m=>negated.test(request.slice(Math.max(0,m.index-36),m.index))))return null
 if(boardOnly.test(request)||/(?:仅|只)(?:能)?(?:看|查|读|用|参考|依据|根据|按|基于)|(?:不要|别|不得|不许|禁止|不准|勿|无需|不必|不用|不需要|不能|不想|先不|不)(?:再|去|直接|自动|额外|要|\s)*(?:读|阅读|看|查|参考|基于|根据|使用|用|调取|加载|检索|分析|核对|结合|访问|打开|引入|碰)/u.test(request))return null
 const after=new RegExp('第?\\s*('+labels+')\\s*章\\s*(?:之后|以后|后(?!半|段|面部分|来|记|缀))','gu')
 const numeric=request.replace(/(?:最新一?章|最后一章)/gu,' ')
 const anchors=new Set([...numeric.matchAll(after)].map(m=>chapterNumber(m[1])))
 if(numeric!==request&&anchors.size)return null
 if(!anchors.size&&latest&&!/^【作者答复/u.test(brief)&&
    !new RegExp(labels+'\\s*章','u').test(numeric)&&
    /(?:接着|延续|衔接|从|紧接|续接)\s*(?:本书|现有正文的?)?\s*(?:最新一?章|最后一章)(?:之后|以后|往后|[，,。\s]|$)/u.test(request)){
   const n=latest()
   if(Number.isSafeInteger(n)&&n>0&&n<=999999)return n
 }
 // An answer can resume only the exact board question that opened this scope.
 // Re-read that position, never reuse its old manuscript or infer from the label.
 if(!anchors.size&&/^【作者答复 [\w:-]+】\n[^\n]+\n决定：/.test(brief)&&
    !new RegExp(labels+'\\s*章','u').test(request)&&linkedAfter)anchors.add(linkedAfter)
 const [n]=anchors
 return anchors.size===1&&Number.isSafeInteger(n)&&n>=1&&n<=999999?n:null
}

export function requestedChapters(brief,analysisFirst=false){
 const request=authorRequest(brief)
 if(boardOnly.test(request))return []
 const chapters=new Set(),excluded=[]
 let noProse=false
 for(const match of request.matchAll(reading)){
  const denied=negated.test(request.slice(Math.max(0,match.index-36),match.index))
  // 看/查 alone can indicate exclusions, not new permission to read prose.
  if(!denied&&/^(?:看|查(?!阅))/.test(match[0]))continue
  const rest=request.slice(match.index+match[0].length)
  const list=chapterList.exec(rest)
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
 if(chapters.size>8)throw Error(insufficient)
 return [...chapters].sort((a,b)=>a-b)
}

// Excerpts of the author's instructions, never reported as work performed by Main.
function requestedWork(text) {
  const excerpts = []
  const action = /^(?:请|能(?:否|不能|把)|可(?:否|以)|帮我|麻烦|希望|告诉我|给(?:我|出)|先|再|然后|同时|分别|规划|安排|写出|改写|整理|分析|核对|检查|列出|比较|保留|保持|保住|不要|不得|暂不|只在|每[章节幕]|第\s*[\d一二三四五六七八九十百]+\s*章.{0,16}(?:怎么|怎样|如何))/
  const decision = /(?:留给我|由我|让我)(?:来)?(?:决定|确认|选择|拍板)/
  const prose = text.slice(0,6000).replace(/(`{3}|~{3})[\s\S]*?(?:\1|(?![\s\S]))|^\s*>.*$|“[^”]*(?:”|$)|「[^」]*(?:」|$)|"[^"\n]*(?:"|$)/gm,'…')
  for (const piece of prose.split(/[。？！!?；;\n]+|[，,]\s*(?=同时|然后|再|分别|接着)/u)) {
    const title = piece.trim().replace(/^(?:[-*]|\d+[.、）)])\s*/,'')
    if (title.length < 3 || title.length > 120 || title.includes('…') || (!action.test(title) && !decision.test(title))) continue
    if (!excerpts.includes(title)) excerpts.push(title)
    if (excerpts.length === 5) break
  }
  return excerpts.length > 1 ? excerpts : []
}

export const briefSection='lg-chat:turn-brief'
const replyEnvelope=/^【作者答复 [\w:-]{1,80}】\n[^\n]+\n决定：([\s\S]{1,1200})$/

// These labels route the work. Only a native todo or an agent report can mark steps complete.
function actionFor(line) {
  if (/(?:留给我|由我|让我)(?:来)?(?:决定|选择|拍板|确认)/.test(line)) return '保留作者决定'
  if (/^(?:暂不|不要|不得|只在|保留|保持|保住|同时保)/.test(line)) return '遵守约束'
  if (/情节|故事线|场景/.test(line) && /安排|规划|设计|划分|分成/.test(line)) return '划分情节'
  if (/每一?章|逐章/.test(line)) return '安排逐章事件'
  const chapter=line.match(/第\s*[\d一二三四五六七八九十百]+\s*章/)
  if(chapter) return '设计'+chapter[0]+'的内容'
  if(/核对|核实|检查|比较|分析/.test(line)) return '分析核对'
  return '准备交付'
}

export function buildBrief(messages,turn) {
  const lines=[]
  for(const message of messages.filter(m=>m.source?.kind==='user')){
    const text=message.content.filter(p=>p.type==='text').map(p=>p.text).join('\n').trim()
    for(const title of requestedWork(text.match(replyEnvelope)?.[1]??text)){
      const item=actionFor(title)+'｜'+title
      if(!lines.includes(item))lines.push(item)
    }
  }
  if(!lines.length)return ''
  return ['本轮工作安排 #'+turn,...lines.slice(0,5)].join('\n')
}

export function readBrief(text,turn){
  if(!text)return []
  const [heading,...items]=text.split('\n')
  return heading==='本轮工作安排 #'+turn ? items.slice(0,5) : []
}


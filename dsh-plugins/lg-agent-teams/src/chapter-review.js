import {randomUUID} from 'node:crypto'
import {chapterNumber} from './chapter-selection.js'

// Match only a self-contained request. Qualifications, waivers, ranges and follow-ups
// remain in the ordinary conversation with all their context.
const lead=String.raw`(?:(?:请|麻烦|能不能|能否|可以|帮我|帮忙|你|给我)\s*)*`
const action=String.raw`(?:(?:分析|审读|审查|检查|判断|评估|看看|看|核对)(?:一下|下|看)?\s*)?`
const subject=String.raw`(?:这本书的|本书的)?第\s*([0-9]+|[零〇一二两三四五六七八九十百千]+)\s*章`
const aspect=String.raw`(?:的)?(?:正文|内容|情节|人物动机|人物行为|行动逻辑|剧情|逻辑)?[\s，,]*`
const judgement=String.raw`(?:是否|是不是|有没有|有无|有)?(?:合理不合理|合不合理|合理|自洽|连贯|说得通|矛盾|逻辑问题|逻辑漏洞)(?:吗|么|呢)?`
const review=new RegExp('^'+lead+action+subject+aspect+judgement+String.raw`[。.!！?？\s]*$`,'u')

/** A short, unambiguous request to judge one existing chapter. Other requests stay with Main. */
export function chapterReviewRequest(messages){
  const author=messages.filter(m=>m.source?.kind==='user')
  if(author.length!==1 || author[0].content.some(b=>b.type!=='text'))return null
  const brief=author[0].content.map(b=>b.text).join('\n').trim()
  const match=brief.length<=200&&review.exec(brief)
  if(!match)return null
  const chapter=chapterNumber(match[1])
  if(!Number.isSafeInteger(chapter)||chapter<1)return null
  return {chapter,brief,messageId:author[0].id}
}


// A turn waiver is handled by the conversation. Only an explicit conversation
// preference survives a turn. Replaying the user's own messages also covers resume.
function sessionPreference(message){
  if(message?.source?.kind!=='user')return
  const text=message.content.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    .replace(/^【作者答复 [\w:-]+】\n[^\n]+\n决定：/,'')
    .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|(?![\s\S]))|^\s*>.*$|“[^”]*”|「[^」]*」|"[^"\n]*"/gm,' ')
  if(/(?:本次|本|这次|整个|这个|当前)(?:对话|会话|聊天)[^。！？\n]{0,24}(?:只(?:在|由|用|让)(?:主会话|主\s*agent|main)|(?:不要|禁止|别|不允许|不用|不再)(?:再|使用|调用|启动|派|让|安排|\s)*(?:委派|分派|派发|(?:子|其他)?成员|子\s*agent))/iu.test(text))return false
  if(/(?:^|[，。！？\n])\s*(?:现在|之后|后续|接下来|从现在起)?(?:允许|可以|恢复|重新允许)(?:继续|重新|使用|派|安排|调用|让|\s)*(?:委派|分派|派发|(?:规划|分析|创作|其他|子)?成员|子\s*agent)(?:了)?(?:[，。！\n]|安排|规划|分析|审读|核对|开始|$)/iu.test(text.trim()))return true
}

export function delegationAllowed(session,incoming=[]){
  // Pre-step runs before DSH appends the current user message to the session.
  for(let i=incoming.length-1;i>=0;i--){
    const allowed=sessionPreference(incoming[i])
    if(allowed!==undefined)return allowed
  }
  const events=session.snapshotEvents()
  for(let i=events.length-1;i>=0;i--){
    if(events[i].type!=='user/message')continue
    const allowed=sessionPreference(events[i].data)
    if(allowed!==undefined)return allowed
  }
  return true
}

export function* reviewNotice(text){
  yield {type:'block-start',index:0,blockType:'text'}
  yield {type:'text-delta',index:0,text}
  yield {type:'block-end',index:0,block:{type:'text',text}}
  yield {type:'finish',reason:{kind:'stop'}}
}

export async function reviewChapter(ctx,agent,request,signal,route,active,store){
  const {chapter,brief,messageId}=request
  const result=await runRoutedMember(ctx,agent,{
    prepare:{chapters:[chapter],through_chapter:chapter,brief},
    assignment:{role:'analysis',objective:brief,inputs:[],operation:'chapter-review:'+messageId},
  },signal,route,active,store)
  return {task_id:result.id,source:result.source,report:result.artifact,passages:result.passages}
}

export function routedTools(ctx,agent,signal,route){
  return async function invoke(name,args){
    signal.throwIfAborted()
    const id=randomUUID()
    route.callId=id
    try{
      const batch=await ctx.tools.execute({agent,signal,calls:[{type:'tool-call',id,name,arguments:JSON.stringify(args)}]})
      signal.throwIfAborted()
      const result=batch.results[0]?.result
      if(!result||result.isError)throw Error(result?.content?.find(b=>b.type==='text')?.text||'文学工具未完成')
      return result.value
    }finally{route.callId=null}
  }
}

// Only this call receives the result directly. Ordinary delegations keep native parent delivery.
export async function runRoutedMember(ctx,agent,{prepare,assignment},signal,route,active,store){
  const planning=assignment.role==='planning',kind=planning?'规划':assignment.role==='writing'?'创作':'审读'
  const invoke=routedTools(ctx,agent,signal,route)
  const args=prepare?{...assignment,source_id:(await invoke('lg_team_prepare',prepare)).source_id}:assignment
  const task=await invoke('lg_team_delegate',args)
  const activation=active.get(task.id)
  if(activation){
    const cancel=()=>{
      if(['starting','running'].includes(store.task(task.id).status))store.update(task.id,{status:'cancelled',error:'作者中止了本次'+kind})
      void activation.dispose().catch(()=>{})
    }
    signal.addEventListener('abort',cancel,{once:true})
    try{if(signal.aborted)cancel();await activation.result;signal.throwIfAborted()}
    finally{signal.removeEventListener('abort',cancel)}
  }
  const result=await invoke('lg_team_result',{task_id:task.id})
  if(result.source_stale)throw Error(kind+'期间正文或资料版本已变化，需要按新版重新'+kind)
  if(result.status!=='completed'||!result.artifact)throw Error(result.error||(assignment.role==='analysis'?'分析成员未交回有效报告':kind+'成员未交回有效候选'))
  if(assignment.role==='analysis'&&!assignment.outline_action&&route.kind!=='trial'){
    // Routed Main cannot open more tools. Return verbatim context around each
    // verified quote, not the whole book or prose supplied by the member.
    const source=store.readSource(agent.id,args.source_id)
    const passages=result.artifact.findings.flatMap(f=>f.evidence.filter(e=>!e.reviewed_ref).map(({chapter,paragraph,quote})=>{
      const line=source.chapters.find(c=>c.number===chapter).paragraphs[paragraph-1]
      const at=line.indexOf(quote)
      return {chapter,paragraph,excerpt:line.slice(Math.max(0,at-80),at+quote.length+80)}
    }))
    return {...result,passages}
  }
  return result
}

import {writeScope} from './outline-request.js'

// A short registration request can be closed from the actual readback.
// Leave literary analysis, multi-task prompts and unfinished work to Main.
function singleRequest(source){
  const {brief,input,outline_target}=source
  if(!input.subject||!source.author_request.allowed||brief.length>180)return false
  // A separate read can be valid alongside one write. Do not strip its
  // names and accidentally close the turn before Main answers that request.
  const scope=writeScope(brief)
  if(!scope)return false
  const {clause,index,parts}=scope
  const topic=clause.includes(input.name)&&clause.includes(input.subject)?index:index-1
  if(parts.some((part,i)=>i!==index&&i!==topic&&/梳理|整理|归纳|核实|核对|检查|给我/u.test(part)))return false
  let rest=brief
  for(const name of [input.name,input.subject,outline_target.title].sort((a,b)=>b.length-a.length))
    rest=rest.replaceAll(name,' ')
  return !rest.replace(/(?:截至|截止到?|到第|前)\s*第?\s*[0-9零〇一二两三四五六七八九十百千]+\s*章/gu,'')
    .replace(/请|麻烦|帮我|给我|梳理|整理|归纳|核实|核对|检查|一下|人物|角色|对于|对|关于|认知|看法|认识|判断|变化|经过|历程|过程|最新|现有|当前|情况|内容|结果|结论|部分|更新|登记|写入|记入|提交|录入|保存|档案|资料|main|已经|已|后|把|的|将|并|在|到|进|里|中|[。.!！,，；;：:\s]/giu,'')
}

// Escape user and model text, including accidental Markdown links in names.
const plain=s=>String(s).replace(/[\r\n\t]/gu,' ').replace(/[\\`*_[\]()#<>~|!]/gu,'\\$&')
const position=f=>f.evidence.map(e=>'第'+e.chapter+'章第'+e.paragraph+'段').join('、')
const describe=f=>plain(f.stance)+'「'+plain(f.conclusion)+'」（'+plain(f.method)+'，'+position(f)+'）'
const different=(a,b)=>a.conclusion!==b.conclusion||a.stance!==b.stance
function numbers(ns,total=ns.length){
  const rows=ns.slice(0,32)
  return rows.join('、')+(total>rows.length?' 等 '+total+' 章':'')
}

// Bind a lead to the final written statement, not just the same topic.
// A later edit or retirement cannot inherit another window's hint.
function earlierNote(windows,now){
  if(now.method!=='转述'||now.stance!=='相信'||now.evidence.length!==1)return ''
  const {chapter,paragraph}=now.evidence[0]
  const window=windows.findLast(w=>w.written.some(r=>r.key===now.key))
  const row=window?.written.findLast(r=>r.key===now.key)
  if(!row||!['create','update'].includes(row.op)||row.value?.target!==now.target||row.value.topic!==now.topic||
      row.value.method!==now.method||different(row.value,now)||row.evidence?.length!==1||
      row.evidence[0].chapter!==chapter||row.evidence[0].paragraph!==paragraph)return ''
  const lines=new Set()
  for(const lead of window.basis_leads??[]){
    if(lead.key===now.key&&lead.chapter===chapter&&lead.reported===paragraph&&
        Number.isSafeInteger(lead.earlier)&&lead.earlier>0&&lead.earlier<paragraph)lines.add(lead.earlier)
  }
  if(!lines.size)return ''
  return ' 第'+chapter+'章第'+[...lines].sort((a,b)=>a-b).join('、')+'段另有较早线索待核，首次获知的时间和途径尚不确定。'
}

// Group by stable item key, not the title or position of the last batch.
// Method corrections alone should not resurrect an already corrected belief.
export function beliefReceipt(result){
  const {current,coverage,revision,windows}=result
  const {holder,subject,checked,missing_count,missing_text}=coverage
  const history=new Map()
  function append(key,point){
    const chain=history.get(key)??[]
    if(chain.length&&!different(chain.at(-1),point))chain.pop()
    chain.push(point)
    history.set(key,chain)
  }
  if(result.status==='no_change')for(const point of result.previous??[]){
    if(!point.evidence?.length||!point.evidence.every(e=>checked.includes(e.chapter)))return
    append(point.key,point)
  }
  for(const w of windows)for(const row of w.written){
    if(row.op==='retire'){history.delete(row.key);continue}
    for(const point of [row.previous,row.value&&{...row.value,evidence:row.evidence}].filter(Boolean)){
      if(point.target!==subject||!point.evidence?.length)continue
      append(row.key,point)
    }
  }
  const changes=[],stable=[]
  for(const now of current){
    if(now.target!==subject||!now.evidence?.length)return
    const past=history.get(now.key)??[]
    if(past.length&&!different(past.at(-1),now))past.pop()
    const description=describe(now)+earlierNote(windows,now)
    if(past.length)changes.push('- **'+plain(now.topic)+'**　'+past.map(describe).join(' → ')+' → **现为** '+description)
    else stable.push('- '+description)
  }
  if(!changes.length)return
  const title='**档案回执 · '+plain(holder)+'对'+plain(subject)+'的认知**'
  const scope='实际核对第 '+numbers(checked)+' 章。'+(missing_count?
    '缺正文的章位为 '+numbers(missing_text,missing_count)+'。':'')+
    (coverage.holder_qualified?'档案所属人物有同名者，已按独有别称定位。':'')+
    (coverage.subject_ambiguous?'对象同名待辨，未绑定具体人物档案。':'')+'按称呼定位，可能漏掉仅用代称的段落。'
  const action=result.status==='no_change'?'本次没有新增或改写。以下对照此前已审的档案与现有第 ':'已独立审查并回读人物档案第 '
  const scopeNote=coverage.belief_topic?'本次只更新指定判断，其他事项未复核。':'以下是人物的判断，当前保留 '+current.length+' 项。'
  return [title,action+revision+' 版。'+scopeNote,
    changes.join('\n'),stable.length&&'**其他当前判断**\n'+stable.join('\n'),scope].filter(Boolean).join('\n\n')
}

export function registrationDelivery(source,result,callId){
  const only=source?.author_request?.belief_item
  if(only){
    const same=v=>v?.target===source.input?.subject&&v.topic===only.topic
    if(result?.status!=='written'||result.coverage?.belief_topic!==only.topic||!Array.isArray(result.windows)||result.current?.length!==1||
      result.current[0].key!==only.key||!same(result.current[0])||
      result.windows.some(w=>!Array.isArray(w.written)||w.written.some(row=>row.op!=='update'||row.key!==only.key||
        !same(row.previous)||!same(row.value))))return
  }else if(result?.coverage?.belief_topic)return
  const repeat=result?.status==='no_change'&&result.previous?.length&&result.count===0&&
    result.initial_revision===result.revision&&result.windows?.every(w=>w.status==='no_change'&&w.written?.length===0)
  if(!callId||!source?.input?.subject||!source.author_request?.allowed||result?.status!=='written'&&!repeat||
    !result.commit_approved||!result.current?.length||result.coverage?.pending_count!==0||
    result.coverage.subject!==source.input.subject||result.coverage.holder!==source.outline_target.title||
    !result.windows?.length||!result.windows.every(w=>['written','no_change'].includes(w.status)&&!w.gaps&&Array.isArray(w.written))||
    !only&&!singleRequest(source))return
  const text=beliefReceipt(result)
  if(text)return {callId,text,source,revision:result.revision}
}

// Only the explicit, single-chapter resolver can ask for this. Neither a
// model argument nor a tool result supplies any part of the reply.
// Only repeat the author's own scope. A historical alias may veto a new
// record but cannot disclose its title, chapter or even which alias matched.
export function chapterConflict(binding,scene){
  const lookup=binding?.create_only&&binding.standalone&&binding.lookup
  if(!lookup||!Number.isSafeInteger(lookup.through_chapter))return
  const what=lookup.section==='plot'?'情节':'环境'
  const reason=scene?'本章场景题名有重叠。':'给定题名和范围不能唯一对应，不能跨章改写。'
  return '第'+lookup.through_chapter+'章的'+what+'未登记。'+reason+
    (scene?'要补充已有场景，还是单独记录一条规则？请说明题名和适用范围。':
      '要核实已有资料，请提供原题名。要另建一项，请给出能区分对象和范围的新题名。')
}

export function clarificationDelivery(path,author_request,scene,callId){
  if(!callId||!author_request?.allowed||!author_request.message_id)return
  const text=chapterConflict(author_request,scene)??(scene?'本次未登记。你想核实已有场景，还是单独记录一条规则？若是新规则，请给出能区分它的题名和适用范围。':
    '本次未登记。你想核实已有资料，还是另建一项？请给出已有资料的名称，或为新事项指定能说明对象和范围的题名。')
  return {callId,text,source:{path,author_request},clarification:true}
}

// A lookup may close only the first, sole call of an otherwise empty turn.
// Check both the native events and the model's actual batch, including
// any parallel calls that never reached the executor.
function loneLookup(callId,messages,events,at){
  const start=events.findLastIndex(e=>e.type==='turn/start')
  const user=messages.findLastIndex(m=>m.role==='user'&&m.source?.kind==='user')
  if(start<0||start>=at||user<0)return false
  const turn=events.slice(start)
  if(turn.filter(e=>e.type==='user/message'&&e.data.source?.kind!=='runtime-context').length!==1||
     turn.filter(e=>e.type==='tool/call').length!==1||turn.filter(e=>e.type==='tool/result').length!==1)return false
  const batch=messages.slice(user+1).filter(m=>m.source?.kind!=='runtime-context')
  if(batch.length!==2||batch[0].role!=='assistant'||!Array.isArray(batch[0].content))return false
  const calls=batch[0].content.filter(b=>b.type==='tool-call')
  return calls.length===1&&calls[0].name==='lg_team_outline_find'&&calls[0].id===callId
}

// A board read or a one-line progress notice need not replace a verified
// receipt with a free-form recap. Require the same serial calls in the model
// batch and native log. A plan, parallel call or failed step stays with Main.
function serialRegistration(ticket,messages,events,at,calls){
  const start=events.findLastIndex(e=>e.type==='turn/start')
  const user=messages.findLastIndex(m=>m.role==='user'&&m.source?.kind==='user')
  if(start<0||start>=at||user<0||calls.length<2||calls.at(-2).data.name!=='lg_team_outline_find')return false
  const turn=events.slice(start)
  if(turn.filter(e=>e.type==='user/message'&&e.data.source?.kind!=='runtime-context').length!==1)return false
  const log=turn.filter(e=>e.type==='tool/call'||e.type==='tool/result')
  const batch=messages.slice(user+1).filter(m=>m.source?.kind!=='runtime-context')
  if(log.length!==2*calls.length||batch.length!==log.length||
    new Set(calls.map(c=>c.data.callId)).size!==calls.length)return false
  return calls.every((event,i)=>{
    const {step,callId,name,arguments:raw}=event.data
    const result=log[2*i+1].data.message,assistant=batch[2*i],tool=batch[2*i+1]
    if(!callId||step!==i+1||log[2*i]!==event||result?.toolCallId!==callId||result.isError||
       tool.role!=='tool'||tool.toolCallId!==callId||tool.isError||
       assistant.role!=='assistant'||!Array.isArray(assistant.content))return false
    const requested=assistant.content.filter(b=>b.type==='tool-call')
    if(requested.length!==1||requested[0].id!==callId||requested[0].name!==name||requested[0].arguments!==raw)return false
    let args
    try{args=JSON.parse(raw)}catch{return false}
    if(!args||typeof args!=='object'||Array.isArray(args))return false
    if(i===calls.length-1)return args.commit_approved===true
    if(i===calls.length-2)return args.name===ticket.source.input.name&&args.subject===ticket.source.input.subject
    if(name==='lg_chat_read')return !Object.keys(args).length
    return name==='lg_chat_progress'&&Object.keys(args).length===1&&typeof args.summary==='string'&&!!args.summary.trim()
  })
}

// An ordinary tool result may be followed by host-only context before the
// next stream. Do not close a parallel call, an intervening real message,
// a new conversation or an unrelated model request.
export function matchesDelivery(ticket,messages,events){
  if(!ticket||!Array.isArray(messages))return false
  const tail=messages.findLast(m=>m.role==='tool'||m.role==='assistant'||m.role==='user'&&m.source?.kind!=='runtime-context')
  if(tail?.role!=='tool'||tail.toolCallId!==ticket.callId||tail.isError)return false
  const at=events.findLastIndex(e=>e.type==='user/message'&&e.data.source?.kind==='user')
  if(at<0||events[at].data.id!==ticket.source.author_request.message_id)return false
  const after=events.slice(at+1)
  if(after.some(e=>e.type==='turn/end'))return false
  const calls=after.filter(e=>e.type==='tool/call')
  const last=calls.at(-1)?.data
  if(last?.callId!==ticket.callId||
     !after.some(e=>e.type==='tool/result'&&e.data.message?.toolCallId===ticket.callId&&!e.data.message.isError))return false
  if(ticket.clarification)return last.name==='lg_team_outline_find'&&last.step===1&&loneLookup(ticket.callId,messages,events,at)
  return last.name==='lg_team_outline_sync'&&serialRegistration(ticket,messages,events,at,calls)
}

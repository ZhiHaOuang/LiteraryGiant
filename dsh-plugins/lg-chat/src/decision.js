// Older conversations stored the whole question as both a title and a note.
// Derive the display at read time; ids and historical answers stay addressable.
export function decisionView(run){
  const original=run.title.trim(),note=(run.note??'').trim()
  const same=note===original || (run.seq!==undefined && note.startsWith(original))
  const source=same?note:original
  const parts=source.match(/^(.{1,64}?)[：:？?]\s*([\s\S]+)$/u)
  const title=parts?parts[1].trim():source
  const suffix=note.startsWith(title)?note.slice(title.length):''
  const explanation=/^[：:？?]/u.test(suffix)?suffix.slice(1).trim():note
  const details=[parts?.[2],same?'':explanation]
    .filter((s,i,all)=>s&&s!==title&&all.indexOf(s)===i).join('\n')
  if(run.choices?.length)return {title,details,choices:run.choices}
  const listed=details.match(/(?:^|\n)(?:选项|备选)[：:]\s*([^\n。；;]+)/u)
  if(listed){
    const choices=listed[1].split(/\s*[｜|]\s*|\s+\/\s+/u).map(s=>s.trim())
    if(choices.length>=2&&choices.length<=4&&choices.every(s=>s.length>=1&&s.length<=80)&&new Set(choices).size===choices.length)return {title,details,choices}
  }
  const question=title.replace(/[？?。]$/u,'').trim()
  // Only short, closed predicates yield binary answers. Leave complex
  // questions to the author or Main; never invent another plot direction.
  const binary=question.match(/是不是([\p{Script=Han}]{1,10})$/u)
  if(binary&&!/或者|还是|以及|并且/.test(binary[1]))return {title,details,choices:['是'+binary[1],'不是'+binary[1]]}
  const verb=question.match(/是否((?:接受|公开|保留|称王|揭露|离开|出场|采纳|推迟)[\p{Script=Han}]{0,10})$/u)?.[1]
  if(verb&&!/或|还是|并且/.test(verb))return {title,details,choices:[verb,'不'+verb]}
  const recommendation=details.match(/^(?:我)?建议[：:\s]*(.+?)(?:[。；;]|$)/u)?.[1]?.trim()
  if(recommendation){
    const label=recommendation.length<=48&&!/如果|否则|或者|或是/.test(recommendation)?recommendation:'采用建议'
    return {title,details,choices:[label,'不采用此建议']}
  }
  return {title,details,choices:[]}
}

export function replyTitle(run){
  // Conversation-derived ids include the hash of the full question. Board
  // tasks retain their original title for the persisted author receipt.
  return run.seq===undefined?run.title:decisionView(run).title.slice(0,160)
}

export function authorMessage(run,answer,requestOptions=false){
  if(requestOptions)return '请给「'+decisionView(run).title+'」列出可直接选择的具体方案。请在工作板保留待决定事项 '+run.id+'，把备选答复放入 choices，仍待我决定。'
  return '【作者答复 '+run.id+'】\n'+replyTitle(run)+'\n决定：'+answer
}

// Recheck the observed question before queuing a decision to the real session.
export function isCurrentDecision(snapshot,run){
  const item=snapshot.board.tasks.find(t=>t.id===run.id)??snapshot.conversationView?.questions?.find(q=>q.id===run.id)
  return !!item&&item.status==='waiting'&&item.title===run.title&&(item.note??'')===(run.note??'')&&
    JSON.stringify(item.choices??[])===JSON.stringify(run.choices??[])&&
    !(snapshot.conversationView?.answers?.[run.id] && item.seq!==undefined)
}

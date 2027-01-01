// Shared book vocabulary only. Storage, grants and review remain in their plugins.
// One (book, subject, module) identifies one judgment, never an entire chapter.
function slot(key,section,label,en,first,last,stages,guide){
  return {module:'core@1.'+key,section,label,en,first,last,stages,guide}
}
export const trackDraftLimit=120
export const tracks=[
  slot('causality','plot','因果关系','Causality','原因','后果',['明示因果','推测关联','原归因被推翻'],
    '给出实际连接两端的证据。先后发生、人物揣测、相同人物或地点不足以证明因果。把直接后果与旁人的预判分开，预判须归于持有人。后文推翻预判时保留原来成立的因果，修正过时的结论，不把整个原因判作错误。'),
  slot('open-thread','plot','未决事项','Open question','问题','进展',['待解','部分解决','已解决','已搁置','重新打开'],
    '只追踪一个可回答的问题。待解时省略 result。部分解决要写出剩余缺口，计划、命令或提问本身不能当作完成。'),
  slot('foreshadowing','plot','伏笔','Setup and payoff','前文线索','后文呼应',['疑似铺垫','部分回收','已回收','关联被否定'],
    '保留前文可辨认的具体细节。没有后文时只记疑似铺垫并省略 result。回收必须由后文解释、兑现或改写该细节，重复出现不够。属于阅读分析，不推断作者意图。'),
  slot('rule-condition','world','适用条件','Conditions','规则','适用前提',['通常适用','有条件适用','条件待核'],
    '指明什么条件下，谁或何物遵循什么规则。个别做法不自动升成通则，保留通常、可能、仅限等限定。只写适用前提与必要边界，个案例外和规则如何失效另行核对。'),
  slot('rule-exception','world','规则例外','Exceptions','原规则','例外情形',['特定例外','个案偏离','例外被否定'],
    '比较当时公开的通行安排和实际个案。制度明定差别才记特定例外。实际行为与通行安排不同，记个案偏离，保留报告人，不推断违规或获得许可。只有制度变化不用本项。'),
  slot('rule-expiry','world','失效机制','Rule validity','原规则','失效或恢复依据',['失效条件','暂时中止','局部失效','明确废止','恢复适用'],
    '只回答原规则为何、何时、在什么范围停止或恢复。区分假设条件与实际停止。明文撤销才可选明确废止。一次偏离或未再提均不算失效。个别对象是否照办不写进本项。')
]
export const trackFor=module=>tracks.find(t=>t.module===module)
export const narrativeModules="('core@1.summary','core@1.event-progress','core@1.rule-attribution',"+tracks.map(t=>"'"+t.module+"'").join(',')+')'
export const sourceVoices=['叙述明示','人物说法','传闻','分析推断']
export const keepOrigin=module=>['core@1.open-thread','core@1.foreshadowing','core@1.rule-condition'].includes(module)
export const openStage=stage=>stage==='待解'||stage==='疑似铺垫'
export const inferenceStage=stage=>['推测关联','条件待核','疑似铺垫','部分回收','已回收','关联被否定'].includes(stage)

// The reviewer re-identifies the evidence and the disposition, without
// requiring a second model to reproduce the first model's sentence.
export function reviewFinding({stage,anchor,claim,voice,speaker,by,timing}){
  return {stage,anchor,claim,voice,...speaker&&{speaker,by},...timing&&{timing}}
}

// A closed set of question forms, never synonyms for the subject or
// its outcome. Resolve only within the author's section and book.
export function topicForms(title){
  const ask=/^([\p{L}\p{N}·]{2,32}?)(能否|能不能|是否能)([\p{L}\p{N}·]{2,40})$/u.exec(title)
  if(!ask||/能否|能不能|是否能|或者|还是/u.test(ask[1]+ask[3]))return [title]
  return [title,...['能否','能不能','是否能'].filter(x=>x!==ask[2]).map(x=>ask[1]+x+ask[3])]
}

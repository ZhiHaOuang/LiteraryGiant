import {paragraphRows} from './evidence.mjs'
const task = '请审读后章相对前章是否有叙事连续性问题。只反馈对作者有用且有原文依据的问题；若可自洽或材料不足，请如实说明。'
const draftTask = task+'\n这是内部取证步骤。寻找至多三处值得跨章对读的陈述。请给出每处简短核对对象，前、后段号及可逐字定位的短引（原文没有对应项就填空串）。暂不判定。只返回 JSON，例如 {"pairs":[{"claim":"需要核对的陈述","prior":"P01","priorQuote":"原文短引","target":"T02","targetQuote":"原文短引"}]}。没有候选可返回 {"pairs":[]}。'
const finalTask = task+'\n请复核初读列出的线索，也可以自行纠正遗漏。核实说话者、事件、时段；写清是文本明说、人物认识还是前文不足。若两个明文对不上而人物可能记错，说明差异并请作者核实意图。只向作者给出必要的判断和依据。'
const finalCheck='引用的字句相符只说明它们写在原文中。要把两句判为必须处理的矛盾，先找出正文把它们绑定到同一对象、同一事件及同一时点或同一统计口径的文字。若只有额外假设才能构成矛盾，就直接放行或说清哪项信息未知；省略过程不需要作者补写。若原文明说是同一次陈述或同一个历史时点，按双方原话判断。'

export function buildReviewRequest(snapshot, arm, draft = '', evidence = null) {
  const tasks = { A: '找出里面的问题', B: task, C: task, P: draftTask, D: finalTask, E: finalTask,
    V: finalTask, T: finalTask }
  if (!Object.hasOwn(tasks, arm)) throw new Error('未知实验组')
  const rows = paragraphRows(snapshot)
  const lines = prefix => rows.filter(row => row.id.startsWith(prefix))
    .map(row => '〔' + row.id + '〕' + row.text)
  const parts = ['【可见前章】', ...lines('P'), '【待审后章】', ...lines('T'), '【作者任务】', tasks[arm]]
  if (['D', 'E', 'V', 'T'].includes(arm)) parts.push('【相同的初读记录】', draft)
  if (['E', 'T'].includes(arm)) {
    parts.push('【已核验的原文定位；核对的是引文位置，冲突与否仍需判断】', JSON.stringify(evidence))
  }
  if (['V', 'T'].includes(arm)) parts.push('【终审判断】', finalCheck)
  return parts.join('\n')
}

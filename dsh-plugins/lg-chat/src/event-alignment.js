// Keep predicates attached to their actors. Merely matching all the names
// somewhere in a paragraph is not proof that each was given the same job.
const clean=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,'')
const synonyms=s=>clean(s)
  .replace(/保鲜|保存/gu,'保存').replace(/说话声|嗓音|口音/gu,'口音')
  .replace(/描绘|复绘|绘制|复画/gu,'画').replace(/仿声|仿学|学说/gu,'模仿')
const denied=/(?:拒绝|没有|不曾|并非|放弃|取消|不再|未能|不得|未曾|暂不|不肯|不许|尚未)/u
function coverage(expected,actual){
  const terms=new Set()
  for(let i=0;i<expected.length-1;i++)terms.add(expected.slice(i,i+2))
  let matched=0
  for(const word of terms)if(actual.includes(word))matched++
  return {matched,total:terms.size}
}

function assignments(expected){
  const parts=expected.match(/^((?:[\p{L}·.]{2,10}、){1,6}[\p{L}·.]{2,10}?)(?:按[^，、。]{1,18}?(?:划分|安排|分工|命令))?(?:被分派去?|分别负责|依次负责|分别去?|各自负责|依次去?)(.+)$/u)
  if(!parts)return
  const names=parts[1].split('、').map(clean)
  const tasks=parts[2].split(/[、，,]/u).map(synonyms)
  if(names.length!==tasks.length||new Set(names).size!==names.length)return
  return names.map((name,i)=>({name,task:tasks[i]}))
}

function dutiesMatch(jobs,note){
  const text=note.split(/[，,；;。！!？?\n]/u).map(synonyms).join('|')
  const aligned=assignments(note.split(/[。；]/u)[0])
  let complete=true
  for(const {name,task} of jobs){
    const start=text.indexOf(name)
    if(start<0){complete=false;continue}
    const tail=text.slice(start+name.length)
    const end=Math.min(60,...[tail.indexOf('|'),...jobs.map(j=>tail.indexOf(j.name))].filter(i=>i>=0))
    const actual=aligned?.find(j=>j.name===name)?.task??tail.slice(0,end)
    if(denied.test(actual)||jobs.some(j=>j.name!==name&&j.task!==task&&actual.includes(j.task)&&!actual.includes(task)))return false
    if(actual.includes(task))continue
    const {matched,total}=coverage(task,actual)
    if(matched<2||matched<total*0.45)complete=false
  }
  return complete?true:null
}

// Detect an inversion only when the same action is present on both sides.
// A nearby negative in a different clause should not negate this promise.
const reversal=/(?:暂时|依旧|仍然|依然|还|仍)?(?:并没有|从未|并未|没有|尚未|还没|未曾|未能|从不|暂不|不再|不能|不得|不会|不肯|不曾|不愿|不许|拒绝|禁止|未|不|没)/gu
export function eventConflict(expected,note){
  const comparable=s=>clean(s).replace(/终于|最终|(?=就是)就/gu,'')
  const goal=comparable(expected),body=comparable(note)
  if(goal.length<4||goal.length>500)return
  // At least two characters of a predicate must survive the reversal.
  for(const m of goal.matchAll(reversal)){
    const tail=goal.slice(m.index+m[0].length)
    if(tail.length>=2&&body.includes(goal.slice(0,m.index)+tail))return '原定的否定或限制被取消'
  }
  for(const m of body.matchAll(reversal)){
    const left=body.slice(Math.max(0,m.index-goal.length),m.index)
    const right=body.slice(m.index+m[0].length,m.index+m[0].length+goal.length)
    const start=(left+right).lastIndexOf(goal,left.length-1)
    if(start>=0&&start<left.length&&start+goal.length>=left.length+2)return '章卡否定了原定行动'
  }
  const handoff=/(?:^|[，,；;。])([\p{L}·]{2,8}?)(?:把|将)([^，,；;。]{1,24}?)(?:交给|送给|递给|还给|转交给|移交给|托付给)([\p{L}·]{2,16})/gu
  const [old]=expected.matchAll(handoff)
  if(!old)return
  for(const next of note.matchAll(handoff)){
    if(old[2]===next[2]&&old[1]!==next[1]&&old[3].startsWith(next[1])&&next[3].startsWith(old[1]))
      return '交付人与接收人对调'
  }
}

// Return undefined when neither construction applies so the generic matcher
// can check the rest. A known role swap or denial must not fall through.
export function alignedEvent(expected,note){
  const jobs=assignments(expected)
  if(jobs)return dutiesMatch(jobs,note)
  const disagreement=/(?:意见不一|意见相左|各执一词|争执|争论|分歧|争辩|争吵)/u
  if(!disagreement.test(expected))return
  const actors=expected.match(/^([\p{L}·]{2,8}?)(?:与|和|同)([\p{L}·]{2,8}?)(?:对|在|为|因|就|围绕)/u)
  if(!actors)return
  if(!note.includes(actors[1])||!note.includes(actors[2]))return null
  if(/(?:没有|并无|消除|化解|未曾|不再|放下|并未).{0,4}(?:争执|争论|分歧|争辩|争吵)/u.test(note))return false
  if(!disagreement.test(note))return null
  const topic=clean(expected.slice(actors[0].length)).replace(/(?:以及|是否|她们|他们|参与|产生|发生|出现|引发|意见|的|与)/gu,'').replace(disagreement,'')
  const {matched,total}=coverage(topic,clean(note))
  return total>0&&matched>=Math.min(3,total)&&matched>=total*0.45?true:null
}

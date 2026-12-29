import {localPoint,readPage} from './manuscript.js'

// Supplemental evidence for continuation planning, never a replacement for
// a requested chapter. Names select index entries; an index hit proves nothing.
// Only lines from active, in-scope versions can enter the frozen receipt.
const names=/^[\p{Script=Han}·]{2,8}$/u
const action=/(?:责怪|斥责|责骂|责罚|驱逐|拒绝|指责|禁止|命令|要求|告诫|警告|警示|教导|照顾|收养|收留|救下|带走|杀害|杀死|打伤|重伤|斩首|受伤|失踪|失联|遇害|去世|战死|阵亡|身亡|丧生|牺牲|下落不明|倒下|死亡|病故|身负|身受|说|问|答道|喊|走|带着|亲自|宣布|坚持|现身|翻开|匆匆|连夜|率先|发言|出现|赶到|登场|提议|决定|阻止|出手|站在|抵达|反对|留下|拿起|来到|率领|回到|主持|率队|带领)/u
const past=new RegExp('(?:曾经|过去|从前|当年|以往|常常|平时|一直|当时|经常|仍记得|想起|记得|被|以至于|原先|来自)([\\p{Script=Han}·]{2,6}?)(?=(?:曾经|曾|常|的)?'+action.source+')','gu')
const subject=new RegExp('(?:^|[，；。！？：“”、\\n]|随后|后来|然而)([\\p{Script=Han}·]{2,6}?)(?=(?:当年|过去|曾经|仍然|突然|已经|当众|终于|却|就|又|才|曾|仍|已|被|的)?'+action.source+')','gu')

function mentions(chapters,records,extra){
  const scores=new Map()
  function add(name,score){
    if(typeof name==='string'&&names.test(name)&&!/^(?:他们|她们|大家|这时|原来|如果|我们|有人|对方|他|她|自己|因为|虽然|于是|当年|曾经|当时|后来|只有|这个|那个|为了|似乎|再也|只是|还有|没有)/u.test(name))
      scores.set(name,(scores.get(name)??0)+score)
  }
  for(const r of records)if(r.name&&r.validity!=='superseded')add(r.name,1)
  for(const c of chapters)for(const text of c.paragraphs){
    for(const m of text.matchAll(past))add(m[1].replace(/^(?:曾经|曾|常|当年|一直|经常|平时)?被/u,''),15)
    for(const m of text.matchAll(subject))add(m[1],3)
  }
  for(const text of extra)if(typeof text==='string')for(const m of text.matchAll(subject))add(m[1],5)
  return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([name])=>name)
}

function earlierPassages(db,rows,chapters,people){
  if(!people.length||!db.prepare("SELECT 1 FROM sqlite_master WHERE name='document_fts' AND sql LIKE '%fts5%'").get())return []
  const cutoff=chapters[0]?.number??1
  const position=new Map()
  for(const [i,r] of rows.slice(0,cutoff-1).entries()){
    for(const part of r.scenes??[r])if(part.bytes)position.set(part.id,i+1)
  }
  if(!position.size)return []
  // FTS5 unicode61 tokenizes a contiguous run of Han characters together.
  // Include common clause starts, then bound both documents and bytes before
  // materializing any manuscript. Never fetch future versions, even as snippets.
  const allowed=JSON.stringify([...position.keys()])
  const hits=db.prepare('SELECT document_fts.rowid AS id FROM document_fts JOIN json_each(?) h ON h.value=document_fts.rowid WHERE document_fts MATCH ? ORDER BY h.key DESC LIMIT 6')
  const selected=new Map()
  for(const name of people){
    const query=['','如果','假如','若','但','而','当','然而','至于','随后','此时','听说','据说','自从'].map(p=>'"'+p+name+'"*').join(' OR ')
    const matches=hits.all(allowed,'content : ('+query+')').map(r=>position.get(r.id))
    for(const n of matches)if(!selected.has(n))selected.set(n,rows[n-1])
  }
  const out=[]
  let bytes=0
  for(const [number,row] of selected){
    if(out.length>=18)break
    if(!row.bytes||bytes+row.bytes>128000)continue
    bytes+=row.bytes
    out.push({number,document_id:row.id,version_id:row.version_id,...readPage(db,row)})
  }
  return out.sort((a,b)=>a.number-b.number)
}

const death=/^(?:当场|已经|已|不幸|最终|就此|因伤|伤重|在[^，。]{1,10}){0,3}(?:死了|死去|死亡|病故|身亡|丧生|战死|阵亡|牺牲|遇害|去世|身死|断了气|咽下最后一口气|被[^，。]{0,10}(?:杀死|处死|斩首|杀害))/u
const injury=/^(?:当场|已经|已|不幸|身负|身受|受了|受到|遭受|遭到|伤势|被[^，。]{0,10}){0,3}(?:重伤|致命伤|奄奄一息|昏迷不醒|生死未卜|病危|濒死|命悬一线|危在旦夕)/u
const lost=/^(?:已经|自此|仍然|依旧|再次|从此|至今|已|仍|突然|下落|一直){0,3}(?:失踪|失联|下落不明|去向不明|音讯全无|杳无音讯|生死不明|没有回来|再也没有回来|未归|未能生还)/u
const healed=/^(?:(?:原来|其实|实际上)(?:只是|是)?|果然|已经|此前|早已|终于|仍然|意外|已|竟然|竟|并){0,3}(?:没死|没有死|假死|诈死|还活着|平安归来|死里逃生|幸存|获救|伤愈|康复|脱险|被[^，。]{0,8}救(?:回|出|下|活)|苏醒|复活|回来了|安然无恙|重获自由)/u
const rumor=/(?:据说|听说|据传|传闻|谣传|传言|声称|坚称|误以为|以为|猜测|怀疑|梦见|假扮|伪造|诈死|谎称|据报|供称|转述|写着|宣称|说过|说道|说[，,：:]?$|称|相信|[“「『"])/u
const hypothesis=/(?:假如|假使|如果|只要|一旦|假设|唯恐|担心|万一|要是|倘若|即使|害怕|是否|若|以防|不让|希望|要让)/u
// Negating a report negates the assertion, not the established state.
// Keep this local to the named clause: a separate unknown (e.g. a route)
// must not invalidate an observed rescue in the same sentence.
function disputed(left,tail,stop){
  const frame=left.split(/[，,：:]/u).at(-1)
  if(/(?:无人|没人|尚无|没有|缺乏|未能|未|无法|不能|不可|不敢|不足以|难以|难说|不曾|并非|不代表|否认|排除|未必|并不)(?:任何|人|证据|消息|能(?:够)?|可靠|可信|可|据此|就|已经|已|直接|确切|足以|表明|显示|断定|确认|证明|判定|证实|确定|说明|肯定|意味着|相信|知道|说|认定|断言|排除|否认|了|过)*$/u.test(frame))return true
  const claim=tail.split(/[，,]/u)[0]
  return /[?？]/u.test(stop)||/(?:吗|么|存疑|尚待|待核|未证实|待查证|不属实|被证伪|被否认|的可能|的希望|的证据|传闻|传言|谣言|消息|说法)/u.test(claim)||
    /^(?:[^，,]*[，,])(?:这|但|仍|却|至今|一事|尚|还|并|一直|也|都)*(?:未(?:能)?(?:证实|确认|核实)|待(?:核|查证)|只是传闻|不属实)/u.test(tail)
}

// The correction must negate this claim, not a later statement by the survivor.
const retracted=/^(?:了|一事|的说法|的消息)?[，,]?(?:这|但|却|后来|随后|事后|其实|最终|已|又|才|被)*(?:查明|证实|证明|澄清|发现)?(?:是|为|系|属于|只是|实为)?(?:假的|假话|假消息|假(?=$|[，,])|误传|误报|谣言|捏造|虚构|编造|不实|不属实|伪造|被证伪)/u
// A narrator may witness a return, deny seeing it or report someone else's
// account. Bind the assertion to the observation immediately before the name.
const observation=/(?:亲[眼耳身自]|当[场面]){0,2}(?:[看听]不?[到见]|见到?|目睹|目击|见证|亲见)(?:了|过)?$/u
const deniedObserver=/(?:(?:未曾?|没[能有]?|无)(?:有人|一个?人|谁)?|否认[\p{Script=Han}·]{0,8})$/u
const retold=/(?:讲述|复述|转告|听闻|说(?!话|完|罢|着|明|笑))[\p{Script=Han}·]{0,8}$/u
function classify(line,at,name){
  const left=line.slice(0,at).split(/[。！？；]/u).at(-1)
  const rest=line.slice(at+name.length)
  const tail=rest.split(/[。！？?；]/u)[0]
  const hypothetical=hypothesis.test(left)||/(?:盼着|盼望|期待|但愿|祈求|期盼)$/u.test(left)
  if(/(?:并非|不是|绝非|并不意味着|以免|阻止|防止|不愿)$/u.test(left))return
  const seen=observation.exec(left)
  const lead=seen?left.slice(0,seen.index):left
  if(seen&&(seen[0].includes('不')||deniedObserver.test(lead)))return
  if(!hypothetical&&disputed(lead,tail,rest[tail.length]??''))return
  const reported=rumor.test(left)||seen&&retold.test(lead)
  // Interrogatives and disputed reports cannot cancel an earlier event.
  const recovery=tail.match(healed)
  if(!hypothetical&&!reported&&recovery)
    return retracted.test(tail.slice(recovery[0].length))?undefined:'recovered'
  let kind=death.test(tail)?'death':injury.test(tail)?'injury':lost.test(tail)?'missing':undefined
  // In “X 和 Y … 前者 …”, only the first named party is the subject.
  if(!kind&&/^(?:与|和|及|、)/u.test(tail)){
    const linked=line.slice(at+name.length).match(/^(?:与|和|及|、)[^，。]{1,24}。前者([^。]{1,75})/u)
    if(linked&&/(?:重伤|溃烂|奄奄一息|断气|不省人事|昏迷|血肉模糊)/u.test(linked[1]))kind='injury'
  }
  if(!kind)return
  if(hypothetical)return kind==='missing'?'conditional':undefined
  return reported?'reported':kind
}

function quote(c,i,kind,at){
  const line=c.paragraphs[i]
  // A short preceding clause can identify the object that was hit or the
  // intervening event. Keep it verbatim, never infer a cause from a label.
  const before=line.slice(0,at)
  const lead=kind==='injury'?before.split(/(?<=[。！？])/u).slice(-2).join('').length:0
  const begin=Math.max(0,at-Math.max(50,Math.min(104,lead)))
  const paragraph=i+1,point=localPoint(c,paragraph)
  return {kind,chapter:c.number,paragraph,document_id:point.document_id,version_id:point.version_id,
    ...c.scenes&&{scene:c.scenes.findIndex(p=>p.document_id===point.document_id)+1,sceneParagraph:point.paragraph},
    quote:line.slice(begin,begin+216)}
}

function historyFor(name,chapters){
  const events=[]
  for(const c of chapters)for(let i=0;i<c.paragraphs.length;i++){
    const text=c.paragraphs[i]
    for(let at=text.indexOf(name);at>=0;at=text.indexOf(name,at+name.length)){
      const kind=classify(text,at,name)
      if(!kind)continue
      if(kind==='recovered'){events.length=0;continue}
      if(kind==='conditional'){
        // A nearby survivor's words can support uncertainty, never a death
        // certificate. Require the question to name the person or the office
        // explicitly being reassigned in this same conditional sentence.
        const role=text.slice(at+name.length).match(/(?:接过|接任|接替|担任|继任)([\p{Script=Han}]{2,6}?)一职/u)?.[1]
        for(let j=Math.max(1,i-4);j<i;j++){
          const question=c.paragraphs[j-1],reply=c.paragraphs[j]
          if(!question.includes(name)&&!(role&&question.includes(role)))continue
          if(!/只有我(?:一个人|一人)?(?:活|逃|幸存|回来|生还)|只剩(?:我|下我)(?:一个人|一人)/u.test(reply))continue
          events.push(quote(c,j-1,'question',question.indexOf(name)>=0?question.indexOf(name):question.indexOf(role)),quote(c,j,'witness',0))
        }
      }
      events.push(quote(c,i,kind,at))
    }
  }
  const core=events.findLast(e=>['injury','death','missing'].includes(e.kind))
  if(!core&&!events.some(e=>e.kind==='witness'||e.kind==='reported'))return
  // One paragraph can record an injury and then quote a rumor of death.
  // Preserve the original event for downstream appearance checks.
  const evidence=[...new Map([core,...events.slice(-3)].filter(Boolean).map(e=>[e.chapter+':'+e.paragraph+':'+e.kind,e])).values()]
  if(evidence.length)return {name,status:core?.kind??'reported',evidence}
}

export function characterHistory(db,rows,chapters,records=[],extra=[],people=mentions(chapters,records,extra)){
  if(!chapters.length)return []
  const earlier=earlierPassages(db,rows,chapters,people)
  const scope=[...earlier,...chapters],risks=[]
  let bytes=2
  for(const name of people){
    const risk=historyFor(name,scope)
    if(!risk)continue
    const cost=Buffer.byteLength(JSON.stringify(risk))+1
    if(bytes+cost>6500)continue
    bytes+=cost
    risks.push(risk)
    if(risks.length>=6)break
  }
  return risks
}

// A character can first reappear in the member's outline or a newly drafted
// scene. This secondary lookup is only for continuation tasks. Recheck each
// pinned risk before resuming; never promote extra snippets into citation slots.
export function draftHistory(db,rows,source,notes,prior=[]){
  if(!source.continuationFingerprint||!source.chapters.length)return []
  const current=source.characterHistory??[]
  const known=new Set([...current,...prior].map(e=>e.name))
  const names=mentions([],[],notes).filter(n=>!known.has(n))
  const extra=prior.slice()
  if(!names.length||extra.length>=6)return extra
  const found=characterHistory(db,rows,source.chapters,[],[],names)
  for(const risk of found){
    if(extra.length>=6||Buffer.byteLength(JSON.stringify([...extra,risk]))>6500)break
    extra.push(risk)
  }
  return extra
}

export function verifyHistory(db,rows,chapters,prior){
  for(const risk of prior){
    const [now]=characterHistory(db,rows,chapters,[],[],[risk.name])
    if(JSON.stringify(now)!==JSON.stringify(risk))throw Error('人物出场依据已变化，请重新核对原文。')
  }
}

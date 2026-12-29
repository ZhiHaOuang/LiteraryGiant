import {selectBelief} from './belief-scope.js'
import {targetEvidence} from './outline-prior.js'
import {readScenes} from './manuscript.js'
import {hash,objectSchema} from './contracts.js'
import {chapterIndex,locateOutline} from './outline-locator.js'
import {lookupIntent,dossierNumber,authorRequest,checkRequest,pairBinding,pairPermission,readingCutoff,checkReadingLimit,skillTopic,skillPermission} from './outline-request.js'

const name={type:'string',minLength:1,maxLength:48}
export const lookupSchema=objectSchema({
  name:{...name,description:'持有认知的人物。按作者用词填写名字或别名。'},
  subject:{...name,description:'被认识的对象，按作者原话填写。'}
})
lookupSchema.properties.through_chapter={type:'integer',minimum:1,description:'仅在作者明确限定截至某章时填写，未指定时省略。'}
export const selectionSchema='lg.team-outline-selection.v1'

// Pin the edition before the first member reads it. Check even the chapters
// with no hits: an edit there could add a new mention and invalidate coverage.
function edition(books,path,limit){
  return books.readState(path,db=>{
    const book_id=db.prepare("SELECT value FROM project_meta WHERE key='project_id'").get()?.value
    if(!book_id)throw Error('作品标识缺失')
    const index=chapterIndex(db,limit)
    const chapters=Array.from(index.chapters,([id,{version,scenes}])=>({id,version,...scenes&&{scenes}}))
    return {book_id,chapters,documents:index.documents}
  })
}

// An alias restating the main pair can refer back to the unique canonical
// holder in the outer clause. Never use a comparison as its own grant.
function repeatedAlias(text,subject,pair,match){
  if(!match.unique_title||pair.subjectAlias)return false
  let main
  try{main=pairBinding(text,match.title,subject)}catch{return false}
  return !main.alias&&!main.subjectAlias&&main.end<pair.end&&pairPermission(text,match.title,subject,match.title)
}

export function locateBelief(books,path,agent,{name,subject,through_chapter},getOutline){
  const {brief,text,binding,belief}=authorRequest(agent)
  const pair=pairBinding(text,name,subject)
  const limit=readingCutoff(brief,through_chapter)
  const input={name,subject,...limit&&{through_chapter:limit}}
  const {book_id,chapters}=edition(books,path,limit)
  const match=locateOutline(books,path,input,undefined,pair)
  if(match.status!=='resolved')return unresolved(match)
  if(belief&&(belief.name!==name||belief.subject!==subject))throw Error('按作者指定的两个人物和判断题名核对')
  if(belief&&(!limit||belief.archive||belief.write)){
    const module='core@2.state'
    const item=getOutline?.().history(path,{id:match.id,module,limit:1})[0]?.item
    if(limit)priorChapters(books,{path,through_chapter:limit},item)
    const only=selectBelief(item,match,subject,belief.topic)
    if(!only)return {status:'needs_review',can_commit:false,
      message:'没有唯一在用且题名完全相同的判断。请核对原题名，不改选相近项或扩大到整组。'}
    binding.belief_item=only
    binding.allowed=belief.write
  }else binding.allowed&&=pairPermission(text,name,subject,match.title,pair.alias)||repeatedAlias(text,subject,pair,match)
  return located({book_id,chapters,path,brief,text,binding,input,match},{subject,module:'core@2.state'})
}

function unresolved(match){
  if(match.status==='needs_review')return {...match,can_commit:false,
    message:(match.review_role==='subject'?'认知对象':'档案所属人物')+'的称呼涉及已修订的原文。请先复核所列章节的人物辨识依据，勿自动选择其余同名档案或另建档案。'+
      (match.review_positions?'请列出旧版章段。sameText 为真仅表示该段原位未改，matchingParagraph 指新版唯一对应段号，repeatedText 表示无法唯一定位。场景内按场景段号。文字相同仍需复核。'+
        (match.review_position_count>match.review_positions.length?'仅列前 12 处。':''):'')}
  return {status:match.status,can_commit:false,matches:(match.matches??[]).map(({title,chapters,aliases})=>({title,chapters,aliases})),
    through_chapter:match.through_chapter,
    message:match.status==='ambiguous'?'找到多份同名资料。告诉作者可见称呼和依据章节，请作者指定档案，不得猜选或另建同名事项。':'可读范围内没有唯一有效的人物档案，请核对称呼。'}
}

export function locateSkill(books,path,agent,{name,subject,skill:provided,through_chapter}){
  if(subject!==undefined)throw Error('能力与人物认知请分别定位')
  const {brief,text,binding,field}=authorRequest(agent)
  const topic=skillTopic(text,name,provided),{skill,alias}=topic
  const limit=readingCutoff(brief,through_chapter)
  const input={name,skill,...limit&&{through_chapter:limit}}
  const {book_id,chapters}=edition(books,path,limit)
  // Match the object of a control verb to order reading, never to exclude
  // chapters: a scene may show a capability without naming it.
  const term=skill.replace(/^(?:控制|操控|掌控|操纵|控)(?=.)/u,'')
  const match=locateOutline(books,path,{name,subject:term,through_chapter:limit,alias},topic.phrase)
  if(match.status!=='resolved')return unresolved(match)
  if(field&&field.phrase===topic.phrase&&skillPermission(field.order,name,match.title,topic)){
    binding.allowed=true
    binding.skill_member=field.member
  }else binding.allowed&&=skillPermission(text,name,match.title,topic,alias)
  // End the baseline window on a close mention instead of spending a full
  // round on an incidental word far from the holder. Do not drop earlier hits.
  const first=match.hits.find(h=>h.paragraph_gap!=null&&h.paragraph_gap<=2)
  if(first)match.first_close=first.chapter
  return located({book_id,chapters,path,brief,text,binding,input,match},{skill,module:'core@2.ability'})
}

const objectEdition=(chapters,object)=>hash({chapters,object})

function located({book_id,chapters,path,brief,text,binding,input,match},focus){
  const number=dossierNumber(text)
  if(number!==undefined&&number!==match.id)binding.allowed=false
  const positions=[...new Set([...match.chapters,...match.evidence_chapters])].sort((a,b)=>a-b)
  if(!positions.length||match.through_chapter!==chapters.length)throw Error('未找到有效原文，或定位期间章节已变化')
  // A retrospective question is answered from the bounded manuscript.
  // A dossier lookup or a preview of requested edits still needs the real head.
  if(input.through_chapter&&binding.allowed===false&&!/(?:档案|已登记|在档|人物资料|\bMain\b)/iu.test(brief))
    binding.reading_basis='chapter_text'
  const selection={
    schema:selectionSchema,path,book_id,brief,author_request:binding,input,
    outline_target:{id:match.id,title:match.title,...focus},
    ...match.holder_scope&&{holder_scope:match.holder_scope},
    through_chapter:match.through_chapter,positions,co_chapters:match.co_chapters,...match.first_close&&{first_close:match.first_close},
    // A reassigned object alias invalidates both this selection and a
    // later continuation, without making the object another write target.
    unavailable:match.unavailable_chapters,...match.subject_conflict&&{subject_ambiguous:true},
    edition:match.subject_id?objectEdition(chapters,match.subject_id):
      hash(match.subject_conflict?{chapters,conflict:match.subject_conflict}:chapters)
  }
  return {status:'located',selection:{...selection,fingerprint:hash(selection)}}
}

export function checkSelection(books,path,agent,selection,commit,getOutline){
  checkRequest(agent,selection.author_request,commit)
  if(path!==selection.path||selection.schema!==selectionSchema)throw Error('定位结果不属于当前作品')
  const locate=selection.input.skill?locateSkill:locateBelief
  const current=locate(books,path,agent,selection.input,getOutline).selection
  const {fingerprint,...frozen}=selection
  if(!current||current.fingerprint!==fingerprint||hash(frozen)!==fingerprint)
    throw Error('正文版本、章节位置、指定事项或人物索引已变化，请重新定位')
}

export function lookupReceipt(store,agent,result){
  if(!result.selection)return result
  const {selection:s}=result
  return {status:'located',source_id:store.source(agent.id,s),holder:s.outline_target.title,
    ...s.outline_target.skill?{skill:s.outline_target.skill}:{subject:s.outline_target.subject},through_chapter:s.through_chapter,
    ...s.subject_ambiguous&&{subject_ambiguous:true},...s.holder_scope&&{holder_qualified:true},
    chapter_count:s.positions.length,first_matches:s.positions.slice(0,16),
    missing_text:s.unavailable.slice(0,32),missing_text_count:s.unavailable.length,
    ...s.author_request.reading_basis&&{reading_basis:s.author_request.reading_basis},
    ...s.author_request.belief_item&&{belief_topic:s.author_request.belief_item.topic},
    ...s.author_request.skill_member&&{skill_member:s.author_request.skill_member},
    ...lookupIntent(s.author_request,(s.author_request.belief_item?'只核对指定题名，不新建、撤下或改动其他判断。':'')+(s.author_request.skill_member?
      '仅能修订已有技能的指定属性，不会创建整项或修改其余属性。':'')+
      (s.author_request.reading_basis?'按截止章内的原文核对，不读当前档案。':'')+(s.subject_ambiguous?
      '同名对象仅按原文称呼核对，不绑定或合并人物档案。已定位的是持有人，不需另选对象档案。':'')+
      (s.holder_scope?'有同名人物，已按作者的独有别称定位。共名仅从该档案首处身份依据起补查，须逐条核实归属。':'')+
      '仅是姓名命中位置。missing_text 为书中无正文的章位，不属于已知命中。')}
}

// A name is sufficient to discuss an unlinked belief, not to assume it
// refers to someone else's previously linked item. The directory proof
// stays local. Neither an ID nor another character's aliases go to a model.
function checkBoundSubject(item,subject,matches){
  if(subject&&item?.entries?.some(e=>e.structured?.target===subject&&e.target_id&&!matches(e.target_id)))
    throw Error('认知对象与已绑定人物无法唯一对应，请先核对人物称呼，再更新档案')
}

export function wholeBookFocus(selection){
  if(selection.schema===selectionSchema&&selection.input&&!selection.input.through_chapter)
    return selection.outline_target
}

// The caller receives a sorted list of chapter numbers only. Reject a stale
// or future prior rather than expand the user's reading horizon to include it.
export function priorChapters(books,selection,item){
  if(!item)return []
  if(!Array.isArray(item.evidence)||!item.evidence.length)throw Error('现有档案缺少原文依据，不能覆盖')
  const {documents,chapters}=edition(books,selection.path,selection.through_chapter)
  checkBoundSubject(item,selection.outline_target?.subject,id=>objectEdition(chapters,id)===selection.edition)
  const required=targetEvidence(item,wholeBookFocus(selection)).map(e=>{
    const row=documents.get(e.document_id)
    if(!row?.version||row.version!==e.version_id)throw Error('现有档案含过期或超出阅读范围的依据，不能覆盖')
    return row.chapter
  })
  return [...new Set(required)].sort((a,b)=>a-b)
}

// Reuse the same continuous, reviewed keys as the character page. Expose
// only verified locators in this reading, never quotes, other characters or
// proposal history. A changed or out-of-scope source ends that key's trail.
export function previousJudgments(books,outline,selection,revision,current,checked){
  if(!outline.registeredCharacter||!outline.entrySources)return []
  const {path,outline_target:{id,module,subject}}=selection
  const dossier=outline.registeredCharacter(path,{id})
  const state=dossier.items.find(row=>row.module===module)
  const {book_id,documents,chapters}=edition(books,path,selection.through_chapter)
  if(dossier.book_id!==selection.book_id||book_id!==selection.book_id||dossier.id!==id||
     state?.revision!==revision||state.id!==id||state.section!=='people')
    throw Error('读取上次判断时人物档案已变化，请重查')
  const versions=new Map([...documents.values()].filter(d=>d.version&&checked.includes(d.chapter)).map(d=>[d.version,d.chapter]))
  const offsets=new Map()
  function previousPosition(s){
    const chapter=versions.get(s.version_id),parts=chapters[chapter-1].scenes
    if(parts&&!offsets.has(s.version_id)){
      const scenes=books.readState(path,db=>readScenes(db,parts).scenes)
      for(const part of scenes)offsets.set(part.version_id,part.offset)
    }
    return {chapter,paragraph:s.paragraph+(offsets.get(s.version_id)??0)}
  }
  const previous=[]
  let budget=12
  for(const {key,target,topic} of current){
    const row=state.entries.find(e=>e.key===key)
    const proof=state.entryProof?.[key]
    if(target!==subject||row?.facet!=='knowledge'||row.suspended||row.structured?.target!==subject||
       row.structured.topic!==topic||proof?.freshness!=='current'||!proof.previousBelief)continue
    const trail=[]
    for(const old of [proof.previousBelief,...proof.earlierBeliefs??[]]){
      if(!old.chapters?.length||!old.chapters.every(n=>checked.includes(n))||budget--<=0)break
      const sources=outline.entrySources(path,{id,module,key,revision:old.revision,member:'conclusion',limit:8})
      if(!sources.total||sources.items.length!==sources.total||
        !sources.items.every(s=>s.current&&old.chapters.includes(versions.get(s.version_id))))break
      const {conclusion,method,stance}=old
      trail.unshift({key,revision:old.revision,conclusion,method,stance,
        evidence:sources.items.map(previousPosition)})
    }
    previous.push(...trail)
  }
  return previous
}

// Legacy explicit-chapter requests are still supported. A model cannot turn
// a preview into a write by inventing a new briefing, person or target.
export function checkManualBelief(books,agent,source,outline){
  if(source.author_request?.selection_id||source.schema===selectionSchema)return
  const {text,brief,binding}=authorRequest(agent)
  const target=source.outline_target
  if(!target?.subject){
    if(/(?:眼中|眼里|看待|认为|(?:对|关于)[^，。；\n]{1,60}(?:认知|看法|判断|误解|认识|态度))/u.test(text))
      throw Error('单一人物的认知核对不能另行写入其他档案，请先按作者称呼定位')
    return
  }
  const {id,title,subject}=target
  const pair=pairBinding(text,title,subject)
  if(!binding.allowed||source.brief!==brief)
    throw Error('人工选章须保留本轮作者原话，并且只更新作者指定的档案')
  checkReadingLimit(brief,source.through_chapter,source.chapters)
  const match=locateOutline(books,source.path,{name:title,subject,through_chapter:source.through_chapter},undefined,pair)
  // An explicit reference can bind a new dossier when no directory exists.
  // Never let it override an ambiguous or conflicting directory entry.
  const number=dossierNumber(text)
  const legacy=!pair.alias&&!pair.subjectAlias&&match.status==='unmatched'&&number===id&&
    !books.readState(source.path,db=>db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get())
  if(!legacy&&(match.status!=='resolved'||match.id!==id||match.title!==title||number!==undefined&&number!==id))
    throw Error('无法确认该档案与作者指定人物一致，请按作者称呼定位，勿猜测内部编号')
  if(!pairPermission(text,title,subject,title,pair.alias))
    throw Error('人工选章须保留本轮作者原话，并且只更新作者指定的档案')
  if(outline){
    const current=outline.history(source.path,{id,module:target.module,limit:1})[0]
    checkBoundSubject(current?.item,subject,bound=>match.subject_id===bound)
  }
  const scope=match.holder_scope,old=source.author_request
  const selected=new Set(source.chapters.map(c=>c.number))
  const conflicts=scope?.conflicts?.filter(p=>selected.has(p.chapter))??[]
  if(old?.holder_group&&(old.holder_group!==scope?.group||old.holder_alias!==scope.alias||
    hash(old.holder_conflicts)!==hash(conflicts)))throw Error('同名人物或原文归属已变化，请重新选章')
  if(scope)return {holder_alias:scope.alias,holder_group:scope.group,holder_conflicts:conflicts}
}

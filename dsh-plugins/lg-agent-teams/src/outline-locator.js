// Author-side index only. A name match locates an entity and possible chapters;
// neither a co-mention nor an extraction is evidence of a character's beliefs.
const label=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&
  value===value.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(value)

import {chapterIndex,matchingPages,lines} from './manuscript.js'
import {hash} from './contracts.js'
export {chapterIndex}

// A change in manuscript version must not make a shared name unique. Keep
// stale rows as blockers only. Even an exact match cannot grant a dossier ID.
function review(people,review_role='holder'){
  const changed=people.flatMap(p=>p.changed??[])
  if(changed.length)return {changed,target:{status:'needs_review',review_role,
    review_chapters:[...new Set(changed.map(e=>e.chapter))].sort((a,b)=>a-b)}}
}

// An author can inspect the old position, but matching text is not an
// identity decision. Only open versions of the named, in-range documents.
// The caller receives no source keys, quotes or contents.
function reviewPositions(db,chapters,changed){
  if(!changed.length||changed.some(e=>!Number.isSafeInteger(e.paragraph)||e.paragraph<1))return
  const scenes=new Map(),unique=new Map()
  for(const row of chapters.values())row.scenes?.forEach(({id},i)=>scenes.set(id,i+1))
  for(const e of changed){
    const scene=scenes.get(e.document_id)??0
    if(!scene&&!chapters.has(e.document_id))return
    const key=[e.chapter,scene,e.paragraph].join(':')
    if(unique.has(key)&&unique.get(key).version_id!==e.version_id)return
    unique.set(key,{...e,scene})
  }
  const ordered=[...unique.values()].sort((a,b)=>a.chapter-b.chapter||a.scene-b.scene||a.paragraph-b.paragraph)
  const query=db.prepare("SELECT content FROM document_versions WHERE document_id=? AND id=? AND state IN ('draft','accepted','final')")
  const cache=new Map()
  function read(id,version){
    const key=id+':'+version
    if(!cache.has(key)){
      const body=query.get(id,version)?.content
      cache.set(key,typeof body==='string'?lines(body):[])
    }
    return cache.get(key)
  }
  const review_positions=[]
  for(const {document_id:id,version_id,version,chapter,scene,paragraph} of ordered.slice(0,12)){
    const old=read(id,version_id),current=read(id,version),text=old[paragraph-1]
    if(!text||!current.length)return
    const point=scene?{chapter,scene,sceneParagraph:paragraph}:{chapter,paragraph}
    point.sameText=current[paragraph-1]===text
    if(!point.sameText){
      const i=current.indexOf(text)
      if(i>=0){
        if(i!==current.lastIndexOf(text)||old.indexOf(text)!==old.lastIndexOf(text))point.repeatedText=true
        else point.matchingParagraph=i+1
      }
    }
    review_positions.push(point)
  }
  return {review_positions,review_position_count:unique.size}
}

function peopleAt(records,chapters,name,alias,phrase,pair){
  // Compare names like the author panels, but still require the literal
  // spelling for a grant or a text search. Normalization can only veto one.
  const byName=new Map(),forms=new Map()
  const form=term=>term.normalize('NFKC').trim()
  const owners=term=>byName.has(term)?forms.get(form(term)):undefined
  for(const r of records){
    if(r.type!=='entity'||r.payload?.entity_kind!=='character'||!label(r.payload.name,80)||
      !['confirmed','candidate'].includes(r.approval)||r.related_changed?.length||
      !r.evidence?.length||!r.evidence.every(e=>e.version_id!=null&&chapters.get(e.document_id)?.version!=null))continue
    const changed=r.evidence.filter(e=>chapters.get(e.document_id).version!==e.version_id)
      .map(({document_id,version_id,paragraph})=>({document_id,version_id,paragraph,...chapters.get(document_id)}))
    if(changed.length?r.freshness!=='stale':r.freshness!=='current')continue
    const positions=r.evidence.map(e=>chapters.get(e.document_id).chapter)
    const person={id:r.id,title:r.payload.name,chapters:[...new Set(positions)].sort((a,b)=>a-b),
      ...changed.length&&{changed}}
    // As in Dashboard's relation graph, a shared alias never identifies one ID.
    for(const term of [r.payload.name,...r.payload.aliases??[]]){
      if(!label(term,80))continue
      if(!byName.has(term))byName.set(term,new Set())
      byName.get(term).add(r.id)
      const key=form(term)
      if(!forms.has(key))forms.set(key,new Map())
      forms.get(key).set(r.id,person)
    }
  }
  const prefix=phrase&&form(phrase),length=form(name).length
  // A literal name and its qualifier may also be the full directory
  // spelling. Both parts must still resolve and the combined name cannot
  // belong to a different person (checked below for skills and beliefs).
  const combined=alias&&form(name+'('+alias+')')
  if(prefix&&([...byName.keys()].some(term=>term.length>name.length&&phrase.startsWith(term)&&form(term)!==combined)||
    [...forms.keys()].some(term=>term.length>length&&prefix.startsWith(term)&&term!==combined)))
    throw Error('可能截短了人物称呼。请使用作者完整称呼，必要时在人物与技能间加“的”')
  let matches=[...owners(name)?.values()??[]]
  if(alias){
    const ids=owners(alias)
    matches=matches.filter(m=>byName.get(name).has(m.id)&&byName.get(alias)?.has(m.id))
    if(matches.length&&ids.size!==1)return review([...ids.values()])??{terms:[name],target:{status:'unmatched'}}
  }
  const pending=review(matches)
  if(pending)return pending
  if(matches.length!==1){
    // Only a unique, visible name may distinguish two directory records.
    // Ambiguity is not resolved by recency or by the number of references.
    const candidates=matches.map(m=>({...m,aliases:[]}))
    const distinct=new Map(candidates.map(m=>[m.id,m]))
    for(const [term,ids] of byName){
      if(owners(term).size!==1)continue
      const m=distinct.get(ids.values().next().value)
      if(m&&m.aliases.length<4&&form(term)!==form(m.title))m.aliases.push(term)
    }
    return {terms:[name],target:candidates.length?{status:'ambiguous',matches:candidates}:{status:'unmatched'}}
  }
  const [{id,title,chapters:evidence_chapters}]=matches
  if(combined&&forms.has(combined)&&[...forms.get(combined).keys()].some(owner=>owner!==id))
    throw Error('括注与另一位人物的完整称呼冲突，请用唯一称呼分别核对')
  // Only the holder owns a dossier. A qualified object must still have a
  // unique text key: never merge two different people under one shared name.
  const subjects=pair&&owners(pair.subject)
  const object=subjects?.size===1?subjects.values().next().value:undefined
  if(subjects?.size&&[...subjects.values()].every(m=>m.changed))return review([...subjects.values()],'subject')
  if(object?.id===id)throw Error('请区分认知持有人与对象，两个称呼指向同一人物')
  if(pair?.subjectAlias){
    const aliases=owners(pair.subjectAlias)
    if(!object||aliases?.size!==1||!aliases.has(object.id))
      throw Error('无法唯一确认认知对象及其括注，请使用该对象的唯一称呼')
  }
  const terms=[]
  for(const [term,ids] of byName)if(ids.has(id)&&owners(term).size===1)terms.push(term)
  // With an explicit unique alias, a shared name is a search hint only.
  // The independent reader still has to attribute each quoted passage.
  if(alias&&!terms.includes(name))terms.push(name)
  // An author can use an exclusive alias alone or qualify the shared
  // primary name with it. Search the same leads in both cases. A shared
  // alias, variant spelling or stale record must not expand this search.
  const peers=owners(title)
  const qualifier=alias?name===title&&alias:name!==title&&name
  let holder_scope,guard
  if(qualifier&&peers.size>1&&[...peers.values()].every(m=>m.title===title&&!m.changed)){
    if(!terms.includes(title))terms.push(title)
    const others=new Set()
    for(const [term,ids] of byName){
      const owner=ids.values().next().value
      if(owner!==id&&peers.has(owner)&&owners(term).size===1)others.add(term)
    }
    if(others.size)guard=nameConflict(title,qualifier,others)
    holder_scope={alias:qualifier,group:hash([...peers.keys()].sort())}
  }
  const shared=subjects?.size>1?hash([...subjects.keys()].sort()):undefined
  return {terms,object,shared,guard,target:{status:'resolved',id,title,evidence_chapters,...holder_scope&&{holder_scope}}}
}

// Keep a parenthetical attribution to another namesake visible for context.
// A mixed paragraph can support a separate, explicitly qualified sentence.
// Only coordinates and fingerprints leave the name index.
function nameConflict(title,qualifier,others){
  const labels=text=>{
    const names=[]
    for(let pos=text.indexOf(title);pos>=0;pos=text.indexOf(title,pos+title.length)){
      const note=/^\s*(?:（([^（）]{1,80})）|\(([^()]{1,80})\))/u.exec(text.slice(pos+title.length))
      if(note)names.push((note[1]??note[2]).trim())
      // A title immediately preceded by a known epithet ("船工林澈").
      for(let i=Math.max(0,pos-80);i<pos;i++){
        const prefix=text.slice(i,pos)
        if(prefix===qualifier||others.has(prefix)){
          names.push(prefix)
          break
        }
      }
    }
    return names
  }
  const rival=term=>others.has(term)
  return (line,chapter,paragraph)=>{
    if(!line.includes(title)||!labels(line).some(rival))return
    const allow=[]
    for(const sentence of line.match(/[^。！？!?；;]+[。！？!?；;]?/gu)??[]){
      const names=labels(sentence)
      if(names.includes(qualifier)&&!names.some(rival))allow.push(hash(sentence.trim()))
    }
    return {chapter,paragraph,allow}
  }
}

function signals(chapter,body,pattern,subject,guard,conflicts){
  let count=0,subject_count=0,same_paragraphs=0,gap=Infinity
  let number=0,lastHolder=0,lastSubject=0
  for(const line of body.split(/\r?\n/u)){
    if(!line.trim())continue
    number++
    const conflict=guard?.(line,chapter,number)
    if(conflict)conflicts.push(conflict)
    const mentions=line.match(pattern)?.length??0
    const others=subject?line.split(subject).length-1:0
    count+=mentions
    subject_count+=others
    if(mentions)lastHolder=number
    if(others)lastSubject=number
    if(mentions&&others)same_paragraphs++
    if(lastHolder&&lastSubject)gap=Math.min(gap,Math.abs(lastHolder-lastSubject))
  }
  return {chapter,count,subject_count,same_paragraphs,paragraph_gap:gap===Infinity?null:gap}
}

const charactersAt=(books,path,cutoff)=>books.characterIndexAt?.(path,cutoff,{reviewPositions:true})??
  books.narrativeRecordsAt?.(path,cutoff)??books.storyRecordsAt?.(path,cutoff)??[]

// Resolve the author's qualifier separately from the competing person's
// ID. Inspect only the selected manuscript paragraphs for attributions.
export function relationshipHolder(books,source){
  const target=source.outline_target
  if(target?.module!=='core@2.relation'||!target.title)return
  const called=/^(?:请(?:帮我|你)?|帮我)?(?:登记|更新)([\p{L}\p{N}·]{1,48})(（([^（）]+)）|\(([^()]+)\))(?=[与和对][^，。；\n]+关系[。.!！]?$)/u.exec(source.brief)
  if(!called||called[1]!==target.title&&called[1]+called[2]!==target.title)return
  const alias=called[3]??called[4]
  if(!label(alias,48)||alias===called[1])return
  return books.readState(source.path,db=>{
    const {documents,cutoff}=chapterIndex(db,source.through_chapter)
    const records=charactersAt(books,source.path,cutoff)
    const {target:match,guard}=peopleAt(records,documents,called[1],alias)
    if(match.status!=='resolved'||match.title!==target.title||match.id!==target.id)return
    if(!match.holder_scope&&peopleAt(records,documents,target.title).target.id!==target.id)return
    const conflicts=[]
    if(guard)for(const {number,paragraphs} of source.chapters)paragraphs.forEach((line,i)=>{
      const conflict=guard(line,number,i+1)
      if(conflict)conflicts.push(conflict)
    })
    return {bond_holder:called[1]+called[2],holder_alias:alias,
      holder_group:match.holder_scope?.group??null,holder_conflicts:conflicts}
  })
}

export function locateOutline(books,path,input,skillPhrase,pair){
  if(!input||Object.keys(input).some(k=>!['name','subject','alias','through_chapter'].includes(k))||
    !label(input.name,80)||input.alias!==undefined&&!label(input.alias,48)||input.subject!==undefined&&!label(input.subject,48))throw Error('需要单个人物名称和可选的认知对象')
  const {name,subject,through_chapter:through}=input
  if(through!==undefined&&(!Number.isSafeInteger(through)||through<1))throw Error('阅读截止章无效')
  return books.readState(path,db=>{
    const {chapters,documents,cutoff}=chapterIndex(db,through)
    const records=chapters.size?charactersAt(books,path,cutoff):[]
    const {terms,object,shared,target,changed,guard}=peopleAt(records,documents,name,pair?.alias??input.alias,skillPhrase,pair)
    if(target.status==='needs_review')return {...target,through_chapter:chapters.size,...reviewPositions(db,chapters,changed)}
    // Longest match wins when one alias is part of another. User-supplied
    // punctuation is literal in both the SQL prefilter and the paragraph scan.
    const pattern=new RegExp(terms.sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('|'),'gu')
    const hits=[],unavailable_chapters=[],conflicts=[]
    // A later namesake must not inherit earlier chapters from a shared
    // title alone. An actual unique alias remains a lead even before then.
    const early=target.holder_scope&&terms.filter(term=>term!==target.title)
    for(const page of matchingPages(db,chapters,terms)){
      if(page.missing)unavailable_chapters.push(page.chapter)
      else{
        // An earlier namesake is not a lead, but manual chapter selection
        // can still cite that paragraph. Retain its attribution guard.
        const lead=!early||page.chapter>=target.evidence_chapters[0]||early.some(term=>page.body.includes(term))
        if(!lead&&!guard)continue
        const score=signals(page.chapter,page.body,pattern,subject,guard,conflicts)
        if(lead)hits.push(score)
      }
    }
    if(conflicts.length)target.holder_scope.conflicts=conflicts
    if(target.status==='resolved'&&unavailable_chapters.length){
      target.evidence_chapters=target.evidence_chapters.filter(n=>!unavailable_chapters.includes(n))
      if(!target.evidence_chapters.length)throw Error('人物档案依据章缺少正文，无法核实人物身份')
    }
    if(object&&object.chapters.every(n=>unavailable_chapters.includes(n)))throw Error('认知对象依据章缺少正文，无法确认称呼')
    const uniqueTitle=pair&&!pair.alias&&!target.holder_scope&&name!==target.title&&terms.includes(target.title)
    return {evidence_chapters:[],...target,...uniqueTitle&&{unique_title:true},...subject&&{subject},...object&&{subject_id:object.id},
      ...shared&&{subject_conflict:shared},through_chapter:chapters.size,
      chapters:hits.map(h=>h.chapter),co_chapters:hits.filter(h=>h.subject_count).map(h=>h.chapter),unavailable_chapters,hits}
  })
}

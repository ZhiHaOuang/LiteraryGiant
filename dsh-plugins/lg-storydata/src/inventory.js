import {heads, initialized, packList, reviewedPersonHistory, sourceCheck} from './storage.js'
import {characterProtocol} from './character-core.js'
import {skillMemberSources} from './skill-use-history.js'
import {orderedPayoff} from './narrative-items.js'
import {addBookProofs,chapterOrder,chapterProof,sourcePositions} from './service.js'
import {chapterDocuments,chapterRecordCounts,collectChapterLinks,sectionRecordCounts,extractedHeads,hasExtraction,verifyMainMatch,bookNameLabels,matchingLabels,recordTerms} from './extraction-index.js'

// A structured module contributes one row per entry. All other modules hold one summary.
// An empty entries array is a reviewed module with zero entries.
const entryList = `json_each(COALESCE(json_extract(r.item,'$.entries'),
  json_array(json_object('value',json_extract(r.item,'$.text'))))) e `
const entries = heads + 'JOIN '+entryList
const facet = "json_extract(e.value,'$.facet')"
const count = rows => rows.reduce((n,row)=>n+row.count,0)

// Summaries own all citations. Each structured item owns only its one-based
// source references. A chapter link describes provenance, not source validity.
const mainSources=`json_each(r.item,'$.evidence') proof
  LEFT JOIN chapter_docs cd ON cd.id=json_extract(proof.value,'$.document_id')
  WHERE (json_type(e.value,'$.sources') IS NULL OR EXISTS (
    SELECT 1 FROM json_each(e.value,'$.sources') s WHERE s.value=proof.key+1)) `

function chapterMainCounts(db,bySection) {
  if(!initialized(db))return new Map()
  const rows=db.prepare(chapterDocuments+'SELECT chapter,count(*) AS n'+(bySection?',section':'')+' FROM ('+
    'SELECT DISTINCT h.id,h.module,e.key,cd.chapter,r.section'+entries+'JOIN '+mainSources+
    ') WHERE chapter IS NOT NULL GROUP BY chapter'+(bySection?',section':'')).all()
  return collectChapterLinks(rows,bySection,'mainEntries')
}

function sectionTotals(db,groups){
  const extracted=sectionRecordCounts(db)
  // Count entries once per book, even if several chapters cite the same one.
  return Object.fromEntries(['people','plot','world'].map(section=>[section,{
    mainEntries:count(groups.filter(g=>g.section===section)),
    records:extracted.find(g=>g.section===section)?.count??0
  }]))
}

function usage(db) {
  const groups=initialized(db) ? db.prepare('SELECT r.section,h.module,'+facet+' AS facet,count(*) AS count'+entries+
    'GROUP BY r.section,h.module,facet ORDER BY r.section,h.module,facet').all() : []
  const subjects=groups.length?db.prepare('SELECT r.section,count(DISTINCT h.id) AS count'+entries+
    'GROUP BY r.section ORDER BY r.section').all():[]
  const extracted=hasExtraction(db) ? db.prepare('SELECT r.type,v.approval,count(*) AS count'+extractedHeads+
    'GROUP BY r.type,v.approval ORDER BY r.type,v.approval').all() : []
  return {groups,subjects,main:count(groups),extracted,records:count(extracted)}
}

export function overview(books,{locale,includeArchived=false}={}) {
  const shelf=books.list({includeArchived:includeArchived===true}).map(({path,name,archived,error})=>{
    const book={path,name,archived:Boolean(archived)}
    if(error) return {...book,error}
    try { return {...book,...books.readState(path,usage)} }
    catch(err) { return {...book,error:err.message} }
  })
  const totals=shelf.reduce((total,b)=>{
    if(!b.error){total.main+=b.main;total.records+=b.records}
    return total
  },{main:0,records:0})
  return {version:'lg.storydata.inventory.v1',protocol:characterProtocol(locale),books:shelf,totals}
}

// A newer candidate can sit above an earlier confirmation. Only check for
// confirmation pointers here. The full perspective selection is opt-in.
function studyAvailability(db){
  return hasExtraction(db)&&db.prepare("SELECT 1 FROM lg_story_data_records WHERE type IN ('entity','event') AND confirmed_head IS NOT NULL LIMIT 1").get()
    ?'unchecked':'empty'
}

export function studyInventory(books,path){
  const {people,events}=books.perspectiveMenu(path)
  return {version:'lg.storydata.study.v1',characters:people.length,events:events.length}
}

export function chapterInventory(books,path,{details=false,includeUsage=false,includeSections=false}={}) {
  const {chapters,words,acceptedWords,written,counts}=books.snapshot(path)
  if(details!==true)return {version:'lg.storydata.chapters.v1',words,chapters:chapters.map(({id,title,words})=>({id,title,words}))}
  const bySection=includeSections===true?new Map():null
  const {links,main,study,earlier,countsForBook,totals}=books.readState(path,db=>{
    const countsForBook=includeUsage===true||bySection?usage(db):undefined
    return {links:chapterRecordCounts(db,bySection),main:chapterMainCounts(db,bySection),countsForBook,
      totals:bySection&&sectionTotals(db,countsForBook.groups),
      study:typeof books.perspectiveMenu==='function'?studyAvailability(db):undefined,
      earlier:initialized(db)&&db.prepare("SELECT 1 FROM lg_outline_heads WHERE revision>1 AND module IN ('core@2.ability','core@2.state') LIMIT 1").get()}
  })
  return {version:'lg.storydata.chapters.v1',words,acceptedWords,written,counts,...includeUsage===true&&{usage:countsForBook},
    ...totals&&{sectionTotals:totals},...study&&{study},...earlier&&{earlier:true},
    chapters:chapters.map(({id,title,words,acceptedWords,source,state,version,pendingVersions})=>({
      id,title,words,acceptedWords,source,state,version,pendingVersions,records:links.get(id)??0,mainEntries:main.get(id)??0,
      ...bySection?.has(id)&&{bySection:bySection.get(id)}
    }))}
}

// Reverse lookup for the author console only. Old revisions supply candidate
// keys, never text. The same continuous, still-sourced comparisons shown in
// the current dossier decide what can be displayed. Page the keys before
// opening revisions, even when all of a page's references have expired.
export function earlierInventory(books,path,{chapter,number,offset=0,limit=8}={},reviewKeys) {
  if(![chapter,number,limit].every(n=>Number.isSafeInteger(n)&&n>0)||limit>8||!Number.isSafeInteger(offset)||offset<0)
    throw Error('Invalid chapter or page.')
  return books.readState(path,db=>{
    const order=chapterOrder(db),position=order.get(chapter)
    if(position?.chapter!==number||position.scene)throw Error('Chapter order changed. Refresh the book.')
    const result={version:'lg.storydata.earlier.v1',items:[],next:null}
    if(!initialized(db))return result
    const docs=Array.from(order).filter(([,p])=>p.chapter===number).map(([id])=>id)
    const sql=`WITH past AS MATERIALIZED (
      SELECT DISTINCT h.id,h.module,json_extract(e.value,'$.key') AS name
      FROM lg_outline_heads h JOIN lg_outline_revisions r
        ON r.id=h.id AND r.module=h.module AND r.revision<h.revision
      JOIN json_each(r.item,'$.evidence') proof
      JOIN json_each(r.item,'$.entries') e
      JOIN json_each(e.value,'$.sources') s ON s.value=proof.key+1
      WHERE h.module IN ('core@2.ability','core@2.state')
        AND json_extract(proof.value,'$.document_id') IN (SELECT value FROM json_each(?))
    )
    SELECT h.id,h.module,h.revision,r.section,json_extract(r.item,'$.title') AS title,
      p.name AS key,json_extract(e.value,'$.facet') AS facet,e.value -> '$.structured' AS structured`+entries+`
    JOIN past p ON p.id=h.id AND p.module=h.module AND p.name=json_extract(e.value,'$.key')
    WHERE r.section='people' AND json_extract(e.value,'$.suspended') IS NULL AND
      ((h.module='core@2.ability' AND `+facet+`='skill') OR (h.module='core@2.state' AND `+facet+`='knowledge'))
    ORDER BY h.id,h.module,e.key LIMIT ? OFFSET ?`
    const rows=db.prepare(sql).all(JSON.stringify(docs),limit+1,offset)
    if(rows.length>limit){rows.pop();result.next=offset+limit}
    for(const row of rows)row.structured=JSON.parse(row.structured)
    const check=sourceCheck(db,{manuscript:true})
    addBookProofs(db,rows,check,{sourceDetails:true,currentOnly:true},
      reviewKeys&&(scope=>reviewKeys({path,...scope})))
    const proof=chapterProof(db,check,order,true)
    for(const group of Map.groupBy(rows,r=>JSON.stringify([r.id,r.module])).values())
      chapterChanges(db,group,proof,number,result)
    return result
  })
}

// Page the active items first. Walk one continuous reviewed history for each
// holder and module on this page, checking the requested chapter *before*
// the per-field display limit. Nothing here changes the normal dossier preview.
function chapterChanges(db,rows,proof,chapter,result){
  const matches=old=>old?.sourcePositions?.some(p=>p.chapter===chapter)
  const tasks=[]
  for(const row of rows){
    const {title,facet,structured,skillProof,beliefProof,targetAmbiguous}=row
    if(skillProof?.fieldPositions?.name?.length){
      for(const member of ['limit','level','performance','condition','cost']){
        const sourcePositions=skillProof.fieldPositions[member]
        if(!sourcePositions?.length||!Object.hasOwn(structured,member))continue
        tasks.push({row,member,changes:[],base:{title,facet,member,name:structured.name,
          current:skillProof.reviewPending?{pending:true}:{value:structured[member],chapters:skillProof.fields[member],sourcePositions}}})
      }
    }else if(beliefProof?.sourcePositions?.length){
      const {target,topic,stance,method,conclusion}=structured
      const {chapters,sourcePositions,reviewPending,basisHistory,basisLead}=beliefProof
      tasks.push({row,changes:[],base:{title,facet,target,topic,...targetAmbiguous&&{targetAmbiguous},
        current:reviewPending?{pending:true}:{stance,method,conclusion,chapters,sourcePositions,...basisHistory&&{basisHistory},...basisLead&&{basisLead}}}})
    }
  }
  const {id,module,revision}=rows[0]
  let active=tasks,newer
  for(const item of reviewedPersonHistory(db,id,module,revision)){
    if(!active.length)break
    const entries=new Map(item.entries.map(e=>[e.key,e]))
    if(newer)active=active.filter(({row,member,changes})=>{
      const e=entries.get(row.key),after=newer.get(row.key)
      if(!after||!e||e.suspended||e.facet!==row.facet)return false
      const before=e.structured,next=after.structured,revision=item.expected_revision+1
      const meta=item.entryMeta?.find(m=>m.key===row.key)
      let previous
      if(member){
        if(before.name!==row.structured.name||!Object.hasOwn(before,member))return false
        const sources=skillMemberSources({item,entry:e,meta},member)
        if(!sources)return false
        const detail=proof(item.evidence,{sources,facet:'skill'},{fields:{[member]:sources}})
        const sourcePositions=detail.fieldPositions?.[member]
        if(!sourcePositions?.length)return false
        if(before[member]===next[member])return true
        if(typeof before[member]!=='string')return false
        previous={revision,value:before[member],chapters:detail.chapters,sourcePositions}
      }else{
        if(e.target_id!==after.target_id||before.target!==next.target||before.topic!==next.topic)return false
        const detail=proof(item.evidence,e,meta,id)
        if(!detail.sourcePositions?.length)return false
        const {conclusion,method,stance}=before
        if(conclusion===next.conclusion&&method===next.method&&stance===next.stance)return true
        const {chapters,sourcePositions,basisHistory}=detail
        previous={revision,conclusion,method,stance,chapters,sourcePositions,...basisHistory&&{basisHistory}}
      }
      if(!matches(previous))return true
      if(changes.length===6){
        result.limited=true
        return false
      }
      changes.push(previous)
      return true
    })
    newer=entries
  }
  for(const {base,changes} of tasks)for(const previous of changes)result.items.push({...base,previous})
}

export function bookInventory(books,path,{offset=0,id,module,facet:category,section,chapter,freshness,limit=30,query='',allTerms=false,pageOnly=false,skillProofs=false,sourceDetails=false,matchRevision}={},reviewKeys) {
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>30
      ||(id!==undefined&&(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)))
      ||typeof query!=='string'||query.length>100||[module,category].some(v=>v!==undefined&&(typeof v!=='string'||v.length>100))
      || (chapter!==undefined&&(!Number.isSafeInteger(chapter)||chapter<1))
      || (freshness!==undefined&&!['current','stale'].includes(freshness))
      || (section!==undefined&&!['people','plot','world'].includes(section))) throw Error('条目筛选或分页参数无效')
  const terms=recordTerms(query,allTerms)
  return books.readState(path,db=>{
    if(matchRevision!==undefined)verifyMainMatch(db,id,section,matchRevision)
    // The console already received counts and field groups with the shelf. Do
    // not scan unrelated extraction heads again for each search or page.
    const summary=pageOnly===true?{}:{...usage(db),packs:packList(db)}
    if(!initialized(db))return {version:'lg.storydata.inventory.v1',...summary,items:[],total:0,limit,offset}
    const check=sourceCheck(db,{manuscript:true})
    let display
    const filters=[],args=[]
    for(const [column,value] of [['h.id',id],['h.module',module],[facet,category],['r.section',section]]) {
      if(value){filters.push(column+'=?');args.push(value)}
    }
    if(chapter!==undefined){
      filters.push('EXISTS (SELECT 1 FROM '+mainSources+'AND cd.chapter=?)')
      args.push(chapter)
    }
    for(const term of terms){
      if(sourceDetails===true&&(!section||section==='people'))display??=bookNameLabels(books,path,db,'main',check)
      const found=display&&matchingLabels(display,term)
      const text=`instr(lower(json_extract(r.item,'$.title')),lower(?))>0 OR
        instr(lower(json_extract(e.value,'$.value')),lower(?))>0 OR
        EXISTS (SELECT 1 FROM json_tree(e.value,'$.structured') t WHERE instr(lower(t.atom),lower(?))>0) OR
        EXISTS (SELECT 1 FROM json_tree(r.item,'$.fact') t WHERE t.type='text' AND instr(lower(t.atom),lower(?))>0)`
      filters.push('('+text+(found?.length?" OR (r.section='people' AND h.id IN (SELECT value FROM json_each(?)))":'')+')')
      args.push(term,term,term,term)
      if(found?.length)args.push(JSON.stringify(found))
    }
    const where=filters.length?'WHERE '+filters.join(' AND ')+' ':''
    let total=freshness?0:db.prepare((chapter?chapterDocuments:'')+'SELECT count(*) AS n'+entries+where).get(...args).n
    // Rank before pagination. A person can be mentioned by many other
    // dossiers, but a hit on their own name belongs on the first page.
    const rank=query.trim()?`CASE WHEN lower(json_extract(r.item,'$.title'))=lower(?) THEN 0
      WHEN instr(lower(json_extract(r.item,'$.title')),lower(?))>0 THEN 1 ELSE 2 END,`:''
    const rankArgs=rank?[terms.join(' '),terms.join(' ')]:[]
    // Check each dossier once, then hydrate only the requested entries.
    // A single invalid field affects its own entry, not every sibling.
    const items=[]
    let readingOrder
    const validOrder=(item,refs)=>orderedPayoff(item,n=>sourcePositions(readingOrder??=chapterOrder(db),[refs[n-1]])?.[0])
    let selected=where,pageArgs=[...args,...rankArgs,limit,offset]
    if(freshness){
      const page=[]
      const dossiers=db.prepare((chapter?chapterDocuments:'')+
        'SELECT h.id,h.module,h.revision,r.item,(SELECT json_group_array(e.key ORDER BY e.key) FROM '+entryList+where+
        ') AS slots'+heads+'ORDER BY '+rank+'r.section,h.id,h.module')
      for(const row of dossiers.iterate(...args,...rankArgs)){
        if(row.slots==='[]')continue
        const item=JSON.parse(row.item)
        for(const slot of JSON.parse(row.slots)){
          const indices=item.entries?.[slot].sources
          const refs=indices?indices.map(n=>item.evidence[n-1]):item.evidence
          if((refs.length&&refs.every(e=>e&&check(e))&&validOrder(item,refs)?'current':'stale')!==freshness)continue
          if(total>=offset&&page.length<limit)page.push([row.id,row.module,row.revision,slot])
          total++
        }
      }
      if(!page.length)return {version:'lg.storydata.inventory.v1',...summary,items,total,limit,offset}
      selected='WHERE (h.id,h.module,h.revision,e.key) IN (VALUES '+page.map(()=>'(?,?,?,?)').join(',')+') '
      pageArgs=[...page.flat(),...rankArgs]
    }
    const queryRows=chapterDocuments+`SELECT h.id,h.module,h.revision,r.section,json_extract(r.item,'$.title') AS title,
      json_extract(e.value,'$.key') AS key,`+facet+` AS facet,coalesce(json_extract(e.value,'$.value'),json_extract(e.value,'$.structured')) AS value,
      CASE WHEN h.module='core@1.foreshadowing' THEN r.item -> '$.fact' END AS payoff,
      e.value -> '$.structured' AS structured,json_extract(e.value,'$.tags') AS tags,json_extract(e.value,'$.scope') AS scope,
      json_extract(e.value,'$.suspended') AS suspended,
      (SELECT json_group_array(json_object('ref',json(proof.value),'chapter',cd.chapter)) FROM `+mainSources+') AS refs'+entries+selected+
      'ORDER BY '+rank+'r.section,h.id,h.module,e.key'
    const statement=db.prepare(queryRows+(freshness?'':' LIMIT ? OFFSET ?'))
    for(const {structured,refs,payoff,...row} of statement.iterate(...pageArgs)){
      const citations=JSON.parse(refs)
      const status=citations.length&&citations.every(c=>check(c.ref))&&
        (!payoff||validOrder({module:row.module,fact:JSON.parse(payoff)},citations.map(c=>c.ref)))?'current':'stale'
      if(freshness&&status!==freshness)throw Error('来源发生变化，请刷新后重试')
      if(row.section==='people'&&sourceDetails===true){
        display??=bookNameLabels(books,path,db,'main',check)
        if(display.has(row.id))row.displayTitle=display.get(row.id)
      }
      items.push({...row,...(structured!=null&&{structured:JSON.parse(structured)}),tags:JSON.parse(row.tags??'[]'),
        chapters:[...new Set(citations.map(c=>c.chapter).filter(Boolean))],freshness:status})
    }
    if(freshness&&items.length!==Math.min(limit,total-offset))throw Error('档案发生变化，请刷新后重试')
    if(skillProofs===true||sourceDetails===true)addBookProofs(db,items,check,{skillProofs:skillProofs===true,sourceDetails:sourceDetails===true},
      reviewKeys&&((scope)=>reviewKeys({path,...scope})))
    return {version:'lg.storydata.inventory.v1',...summary,items,total,limit,offset}
  })
}

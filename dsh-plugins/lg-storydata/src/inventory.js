import {heads, initialized, packList} from './storage.js'
import {characterProtocol} from './character-core.js'
import {chapterRecordCounts,extractedHeads,hasExtraction} from './extraction-index.js'

// A structured module contributes one row per entry. All other modules hold one summary.
// An empty entries array is a reviewed module with zero entries.
const entries = heads + `JOIN json_each(COALESCE(json_extract(r.item,'$.entries'),
  json_array(json_object('value',json_extract(r.item,'$.text'))))) e `
const facet = "json_extract(e.value,'$.facet')"
const count = rows => rows.reduce((n,row)=>n+row.count,0)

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

export function chapterInventory(books,path,{details=false}={}) {
  const {chapters,words,acceptedWords,written,counts}=books.snapshot(path)
  if(details!==true)return {version:'lg.storydata.chapters.v1',words,chapters:chapters.map(({id,title,words})=>({id,title,words}))}
  const links=books.readState(path,chapterRecordCounts)
  return {version:'lg.storydata.chapters.v1',words,acceptedWords,written,counts,
    chapters:chapters.map(({id,title,words,acceptedWords,source,state,version,pendingVersions})=>({
      id,title,words,acceptedWords,source,state,version,pendingVersions,records:links.get(id)??0
    }))}
}

export function bookInventory(books,path,{offset=0,module,facet:category,section,limit=30,query='',pageOnly=false}={}) {
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>30
      ||typeof query!=='string'||query.length>100||[module,category].some(v=>v!==undefined&&(typeof v!=='string'||v.length>100))
      || (section!==undefined&&!['people','plot','world'].includes(section))) throw Error('条目筛选或分页参数无效')
  return books.readState(path,db=>{
    // The console already received counts and field groups with the shelf. Do
    // not scan unrelated extraction heads again for each search or page.
    const summary=pageOnly===true?{}:{...usage(db),packs:packList(db)}
    const filters=[],args=[]
    for(const [column,value] of [['h.module',module],[facet,category],['r.section',section]]) {
      if(value){filters.push(column+'=?');args.push(value)}
    }
    if(query.trim()){
      filters.push(`(instr(lower(json_extract(r.item,'$.title')),lower(?))>0 OR
        instr(lower(json_extract(e.value,'$.value')),lower(?))>0 OR
        EXISTS (SELECT 1 FROM json_tree(e.value,'$.structured') t WHERE instr(lower(t.atom),lower(?))>0))`)
      args.push(query.trim(),query.trim(),query.trim())
    }
    const where=filters.length?'WHERE '+filters.join(' AND ')+' ':''
    const total=initialized(db)?db.prepare('SELECT count(*) AS n'+entries+where).get(...args).n:0
    const items=total ? db.prepare(`SELECT h.id,h.module,h.revision,r.section,json_extract(r.item,'$.title') AS title,
      json_extract(e.value,'$.key') AS key,`+facet+` AS facet,coalesce(json_extract(e.value,'$.value'),json_extract(e.value,'$.structured')) AS value,
      e.value -> '$.structured' AS structured,json_extract(e.value,'$.tags') AS tags,json_extract(e.value,'$.scope') AS scope,
      json_extract(e.value,'$.suspended') AS suspended`+entries+where+
      'ORDER BY r.section,h.id,h.module,e.key LIMIT ? OFFSET ?').all(...args,limit,offset)
      .map(({structured,...row})=>({...row,...(structured!=null&&{structured:JSON.parse(structured)}),tags:JSON.parse(row.tags??'[]')})) : []
    return {version:'lg.storydata.inventory.v1',...summary,items,total,limit,offset}
  })
}

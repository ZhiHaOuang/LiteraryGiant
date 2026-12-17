import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import contract from '../../lg-books/src/story-data/contract.json' with {type:'json'}

export const hasExtraction=db=>Boolean(db.prepare(
  "SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_story_data_records'").get())
export const extractedHeads=' FROM lg_story_data_records r JOIN lg_story_data_revisions v ON v.id=r.head '

// Evidence may live in a scene. Count a head once per chapter, even if it cites
// several paragraphs or both the chapter and a scene. A link is not an approval.
const sources=`WITH RECURSIVE chapter_docs(id,chapter) AS (
  SELECT d.id,d.id FROM documents d LEFT JOIN document_versions dv ON dv.id=d.active_version_id
  WHERE d.kind='chapter' AND d.state NOT IN ('archived','rejected')
    AND coalesce(dv.state,'') NOT IN ('archived','candidate','rejected')
  UNION
  SELECT d.id,p.chapter FROM documents d JOIN chapter_docs p ON p.id=d.parent_id WHERE d.kind!='chapter'
) `
const evidence=`json_each(v.payload_json,'$.evidence') e
  JOIN chapter_docs cd ON cd.id=json_extract(e.value,'$.document_id') `

export function chapterRecordCounts(db){
  if(!hasExtraction(db))return new Map()
  const rows=db.prepare(sources+'SELECT cd.chapter,count(DISTINCT r.id) AS n'+extractedHeads+
    'JOIN '+evidence+'GROUP BY cd.chapter').all()
  return new Map(rows.map(row=>[row.chapter,row.n]))
}

// Project only declared payload fields for this page. Resolve references together,
// leaving plain text untouched even when it happens to match an ID.
function fieldsForPage(db,rows){
  const links=new Set()
  const projected=rows.map(({body,chapters,versionChanged,...row})=>{
    const data=JSON.parse(body),attributes=[]
    for(const [id,spec] of Object.entries(contract.$defs[row.type]?.properties??{})){
      const value=data[id]
      if(value==null||value===''||Array.isArray(value)&&!value.length)continue
      const item=spec.items??spec
      const linked=Boolean(item.$ref||item.anyOf?.some(branch=>branch.$ref))
      const values=Array.isArray(value)?value:[value]
      if(linked)for(const key of values)links.add(key)
      attributes.push({id,values,linked,choice:Boolean(item.enum)})
    }
    return {...row,chapters:JSON.parse(chapters),versionChanged:Boolean(versionChanged),attributes}
  })
  if(links.size){
    const titles=new Map(db.prepare("SELECT r.id,json_extract(v.payload_json,'$.title') AS title"+extractedHeads+
      'WHERE r.id IN (SELECT value FROM json_each(?))').all(JSON.stringify([...links])).map(r=>[r.id,r.title]))
    for(const row of projected)for(const field of row.attributes)if(field.linked)
      field.values=field.values.map(id=>titles.get(id)??id)
  }
  return projected
}

export function extractedInventory(books,path,{offset=0,type,approval,chapter,query=''}={}){
  if(!Number.isSafeInteger(offset)||offset<0||
     (type!==undefined&&(typeof type!=='string'||!Object.hasOwn(catalog,type)))||
     (approval!==undefined&&!['candidate','confirmed','rejected','withdrawn'].includes(approval))||
     (chapter!==undefined&&(!Number.isSafeInteger(chapter)||chapter<1))||
     typeof query!=='string'||query.length>100)throw Error('提取记录筛选或分页参数无效')
  const limit=8
  return books.readState(path,db=>{
    const result={version:'lg.storydata.extracted.v1',items:[],total:0,limit,offset}
    if(!hasExtraction(db))return result
    const filters=[],args=[]
    if(type){filters.push('r.type=?');args.push(type)}
    if(approval){filters.push('v.approval=?');args.push(approval)}
    if(chapter){filters.push('EXISTS (SELECT 1 FROM '+evidence+'WHERE cd.chapter=?)');args.push(chapter)}
    if(query.trim()){
      filters.push("instr(lower(json_extract(v.payload_json,'$.title')||' '||json_extract(v.payload_json,'$.summary')),lower(?))>0")
      args.push(query.trim())
    }
    const from=extractedHeads+(filters.length?'WHERE '+filters.join(' AND '):'')
    result.total=db.prepare(sources+'SELECT count(*) AS n'+from).get(...args).n
    if(!result.total)return result
    // Do not transmit raw evidence, author notes, prompt context or entire payloads.
    const rows=db.prepare(sources+`SELECT r.id,r.type,v.approval,v.id AS revision,
      json_extract(v.payload_json,'$.payload') AS body,
      json_extract(v.payload_json,'$.title') AS title,json_extract(v.payload_json,'$.summary') AS summary,
      (SELECT json_group_array(DISTINCT cd.chapter) FROM `+evidence+`) AS chapters,
      EXISTS (SELECT 1 FROM json_each(v.payload_json,'$.evidence') e
        LEFT JOIN documents d ON d.id=json_extract(e.value,'$.document_id')
        WHERE d.active_version_id IS NOT json_extract(e.value,'$.version_id')) AS versionChanged`+
      from+' ORDER BY r.type,r.id LIMIT ? OFFSET ?').all(...args,limit,offset)
    result.items=fieldsForPage(db,rows)
    return result
  })
}

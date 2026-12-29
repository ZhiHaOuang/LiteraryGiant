import {hash} from './contracts.js'

// Match the same whitespace as String.trim() in the reader.
const blankBody=`v.content IS NULL OR trim(v.content,char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,
        8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279))=''`

// Books, Story Data and planning use the same visible chapter number.
// A candidate document does not occupy a slot. An unavailable edition on a
// visible document does, and cannot be replaced by its child scenes.
export function chapterIndex(db,through,selection,{allowShort=false}={}){
  const chapters=new Map(),blocked=new Set()
  const rows=db.prepare(`SELECT d.id,d.active_version_id,v.id AS version FROM documents d
    LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
      AND v.state IN ('draft','accepted','final')
    WHERE d.kind='chapter' AND d.state NOT IN ('archived','rejected','candidate')
    ORDER BY d.sequence IS NULL,d.sequence,d.id`)
  for(const row of rows.iterate()){
    if(row.active_version_id!=null&&row.version==null)blocked.add(row.id)
    chapters.set(row.id,{chapter:chapters.size+1,version:row.version})
    if(chapters.size===through)break
  }
  const cutoff=chapters.size
  if(through>cutoff){
    if(allowShort)return {chapters,cutoff,documents:chapters}
    throw Error('阅读截止章超出作品')
  }
  if(!chapters.size||!db.prepare("SELECT 1 FROM documents WHERE kind='scene' AND state IN ('draft','accepted','final') LIMIT 1").get())
    return {chapters,cutoff,documents:chapters}
  const documents=new Map(chapters)
  const children=new Map()
  const scenes=db.prepare(`SELECT d.id,d.parent_id,v.id AS version FROM documents d
    JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
    WHERE d.kind='scene' AND d.state IN ('draft','accepted','final') AND v.state IN ('draft','accepted','final')
      AND d.parent_id IN (SELECT value FROM json_each(?))
    ORDER BY d.sequence IS NULL,d.sequence,d.id`)
  for(const {id,parent_id,version} of scenes.iterate(JSON.stringify([...chapters.keys()]))){
    if(blocked.has(parent_id))continue
    if(!children.has(parent_id))children.set(parent_id,[])
    children.get(parent_id).push({id,version})
  }
  // A targeted preparation must not open a different chapter merely to
  // discover whether it has prose. Unselected metadata is never sent.
  const eligible=[]
  for(const [id,parts] of children){
    const parent=chapters.get(id)
    if(selection&&!selection.numbers.has(parent.chapter)&&!selection.refs.has(id)&&
      !parts.some(p=>selection.refs.has(p.id)))continue
    eligible.push(id)
  }
  const blank=db.prepare(`SELECT d.id FROM json_each(?) p JOIN documents d ON d.id=p.value
    LEFT JOIN document_versions v ON v.id=d.active_version_id WHERE ${blankBody}`)
  for(const {id} of blank.iterate(JSON.stringify(eligible))){
    const parent=chapters.get(id),parts=children.get(id)
    parent.scenes=parts
    documents.delete(id)
    for(const part of parts)documents.set(part.id,{chapter:parent.chapter,version:part.version})
  }
  return {chapters,cutoff,documents}
}

// Return only chapters with at least one literal name match, but include
// neighbouring scenes so subjects and paragraph distances remain correct.
// Restrict both SQL passes to the catalogue frozen by chapterIndex.
export function* matchingPages(db,chapters,terms){
  const parts=[...chapters.values()].map(c=>c.scenes?.map(s=>s.version)??[c.version])
  const status=db.prepare(`SELECT p.key AS idx,
    max(CASE WHEN ${blankBody} THEN 0
      WHEN EXISTS(SELECT 1 FROM json_each(?) t WHERE instr(v.content,t.value)>0) THEN 2
      ELSE 1 END) AS state
    FROM json_each(?) p CROSS JOIN json_each(p.value) s
    LEFT JOIN document_versions v ON v.id=s.value GROUP BY p.key`)
  const selected=[]
  for(const {idx,state} of status.iterate(JSON.stringify(terms),JSON.stringify(parts))){
    if(!state)yield {chapter:idx+1,missing:true}
    else if(state===2)selected.push({chapter:idx+1,versions:parts[idx]})
  }
  if(!selected.length)return
  const bodies=db.prepare(`SELECT p.key AS idx,group_concat(v.content,char(10) ORDER BY s.key) AS body
    FROM json_each(?) p CROSS JOIN json_each(p.value) s
    JOIN document_versions v ON v.id=s.value GROUP BY p.key ORDER BY p.key`)
  for(const {idx,body} of bodies.iterate(JSON.stringify(selected.map(p=>p.versions))))
    yield {chapter:selected[idx].chapter,body}
}

export const lines=body=>body.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)

// Entries in parts point to the immutable local positions, while the reader
// sees one continuous list of non-empty paragraphs within the chapter.
export function readScenes(db,parts){
  const versions=db.prepare('SELECT content FROM document_versions WHERE id=? AND document_id=?')
  const paragraphs=[],scenes=[],raw=new Map()
  for(const {id,version} of parts){
    const text=versions.get(version,id)?.content
    if(typeof text!=='string')throw Error('场景版本不可用，请重新读取章节')
    const content=lines(text)
    scenes.push({document_id:id,version_id:version,offset:paragraphs.length,count:content.length,sha256:hash(text)})
    for(const line of content)paragraphs.push(line)
    raw.set(id,text)
  }
  return {paragraphs,scenes,sha256:hash(scenes),raw}
}

// The caller already checked the aggregate byte budget. Keep the same
// continuous chapter coordinates for the recent window and indexed lookbacks.
export function readPage(db,row){
  if(row.scenes){
    const {raw,...read}=readScenes(db,row.scenes)
    return read
  }
  const content=db.prepare('SELECT content FROM document_versions WHERE id=? AND document_id=?')
    .get(row.version_id,row.id)?.content??''
  return {sha256:hash(content),paragraphs:lines(content)}
}

// Models cite one-based chapter paragraphs. Continuation scene bindings
// remain on the host for quote validation, not in each model request.
export function numberedChapter(chapter,continuation){
  const {scenes,...body}=chapter
  return {...continuation?body:chapter,paragraphs:chapter.paragraphs.map((text,i)=>({paragraph:i+1,text}))}
}

export const documentsOf=chapter=>chapter.scenes??[chapter]

export function localPoint(chapter,paragraph){
  const part=chapter.scenes?.find(s=>s.offset<paragraph&&paragraph<=s.offset+s.count)??(!chapter.scenes&&chapter)
  if(!part||!Number.isSafeInteger(paragraph)||paragraph<1)throw Error('段号不在当前章节或场景内')
  return {document_id:part.document_id,version_id:part.version_id,paragraph:paragraph-(part.offset??0)}
}

// The model quotes chapter coordinates. Bind a scene quote to its own
// version and local line on disk, without mutating the submitted finding.
export function analysisBinding(chapter,citation){
  const point=localPoint(chapter,citation.paragraph)
  const part=documentsOf(chapter).find(d=>d.document_id===point.document_id)
  return {...citation,...point,...chapter.scenes&&{chapter_paragraph:citation.paragraph},sha256:part.sha256}
}

// Only a verified earlier edition of the same summary may compare an old
// location. Such a location is never used as evidence for the new version.
export function chapterPoint(source,e,historical=false){
  if(!e)return
  for(const c of source.chapters){
    const part=documentsOf(c).find(d=>d.document_id===e.document_id&&(historical||d.version_id===e.version_id))
    if(!part)continue
    if(c.scenes&&(!Number.isSafeInteger(e.paragraph)||e.paragraph<1||e.paragraph>part.count))return
    return {chapter:c.number,paragraph:e.paragraph+(part.offset??0)}
  }
}

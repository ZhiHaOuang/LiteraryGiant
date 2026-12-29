import {baseRegistration,moduleFor,checkRegistrationItem,checkItemIdentity} from './registration.js'
import {readFileSync} from 'node:fs'
import {core, digest, fingerprint} from './contracts.js'

const schema = readFileSync(new URL('./schema.sql', import.meta.url),'utf8')
export const ensureSchema = db => db.exec(schema)
export const initialized = db => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_heads'").get())
export const bookId = db => db.prepare("SELECT value FROM project_meta WHERE key='project_id'").get().value
export const heads = ' FROM lg_outline_heads h JOIN lg_outline_revisions r USING(id,module,revision) '
export function packList(db) {
  const extras = initialized(db) ? db.prepare('SELECT spec FROM lg_outline_packs ORDER BY id').all() : []
  return [core,...extras.map(row=>JSON.parse(row.spec))]
}

export function revision(db,id,module,number) {
  if (!number) return null
  const row = db.prepare('SELECT item FROM lg_outline_revisions WHERE id=? AND module=? AND revision=?').get(id,module,number)
  return row ? JSON.parse(row.item) : null
}

// A passage can follow only consecutive, independently reviewed editions
// of this person's own module. Stop at the first gap, even when there are
// still older rows with the requested item key.
export function* reviewedPersonHistory(db,id,module,number){
  const read=db.prepare(`SELECT r.revision,r.item FROM lg_outline_revisions r
    JOIN lg_outline_changes c ON r.token=c.token AND c.status='committed' AND c.actor<>c.reviewer
    WHERE r.id=? AND r.module=? AND r.section='people' AND r.revision<=? ORDER BY r.revision DESC`)
  let expected=number
  for(const row of read.iterate(id,module,number)){
    if(row.revision!==expected)break
    const item=JSON.parse(row.item)
    if(item.id!==id||item.expected_revision!==expected-1||item.module!==module||item.section!=='people')break
    yield item
    expected--
  }
}

// A still-readable scene is part of the current manuscript only while its
// live parent relies on scenes for prose (lg-books/projectSummary).
export function sceneParentCheck(db){
  const parents=new Map()
  const chapter=db.prepare(`SELECT v.content FROM documents d
    LEFT JOIN document_versions v ON v.id=d.active_version_id AND v.document_id=d.id
    WHERE d.id=? AND d.kind='chapter' AND d.state IN ('draft','accepted','final')
    AND (d.active_version_id IS NULL OR v.state IN ('draft','accepted','final'))`)
  return id=>{
    if(!parents.has(id)){
      const row=chapter.get(id)
      parents.set(id,Boolean(row&&!row.content?.trim()))
    }
    return parents.get(id)
  }
}

// Only current, active manuscript chapters/scenes can introduce new evidence.
// Cache each document version once per transaction, never between book requests.
export function sourceCheck(db,{manuscript=false}={}) {
  const cache = new Map()
  const query = db.prepare(`SELECT d.id, d.active_version_id, d.kind, d.parent_id, d.state, v.state AS version_state, v.content
    FROM document_versions v JOIN documents d ON v.document_id=d.id WHERE v.id=?`)
  const usesScenes=manuscript&&sceneParentCheck(db)
  function version(id){
    if (!cache.has(id)) {
      const row = query.get(id)
      cache.set(id, row && {
        document:row.id, active:row.active_version_id, eligible:['chapter','scene'].includes(row.kind)
          && ['draft','accepted','final'].includes(row.state) && ['draft','accepted','final'].includes(row.version_state)
          && (!manuscript||row.kind==='chapter'||usesScenes(row.parent_id)),
        hash:digest(row.content), lines:row.content.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
      })
    }
    return cache.get(id)
  }
  function cited(source){
    const ref=version(source.version_id)
    if(ref?.eligible&&ref.document===source.document_id&&ref.hash===source.sha256&&
      ref.lines[source.paragraph-1]?.includes(source.quote))return ref
  }
  const current=source=>source.version_id!=null&&cited(source)?.active===source.version_id
  if(manuscript)current.lineStamp=(source,paragraph)=>{
    const line=current(source)&&version(source.version_id).lines[paragraph-1]
    return line?fingerprint(line):undefined
  }
  // Index a version only on demand. Zero denotes a repeated full paragraph:
  // a surviving quotation alone cannot identify the new location.
  function position(ref,line){
    if(!ref.positions){
      ref.positions=new Map()
      ref.lines.forEach((text,i)=>ref.positions.set(text,ref.positions.has(text)?0:i+1))
    }
    return ref.positions.get(line)
  }
  // A comparison is a reading aid, never a citation in the new version.
  if(manuscript)current.reviewPosition=source=>{
    const old=cited(source)
    if(!old?.active||old.active===source.version_id)return
    const next=version(old.active)
    if(!next?.eligible||next.document!==source.document_id)return
    const line=old.lines[source.paragraph-1]
    if(next.lines[source.paragraph-1]===line)return {sameText:true}
    const match=position(next,line)
    if(match==null)return {sameText:false}
    if(!match||!position(old,line))return {sameText:false,repeatedText:true}
    return {sameText:false,matchingParagraph:match}
  }
  return current
}

// A resolved item patch carries other keys forward verbatim. An edit to
// their source should flag them for review, not prevent a different key
// from advancing. All submitted evidence and every touched key still have
// to pass, including support, retirement and attributes that kept a quote.
function currentEvidence(item,previous,check){
  const stale=new Set()
  item.evidence.forEach((e,i)=>{if(!check(e))stale.add(i+1)})
  if(!stale.size)return true
  if(!item.operations||!previous?.entries)return false
  const invalid=n=>stale.has(n)
  if(item.operations.some(op=>op.sources.some(invalid)))return false
  const touched=new Set(item.operations.map(op=>op.key))
  const retained=new Set()
  // Compaction can renumber sources. Compare the citations, not their slots.
  const signature=(entry,snapshot)=>fingerprint({...entry,sources:entry.sources.map(n=>snapshot.evidence[n-1])})
  for(const entry of item.entries){
    if(!entry.sources.some(invalid))continue
    const old=previous.entries.find(e=>e.key===entry.key)
    if(touched.has(entry.key)||!old||signature(old,previous)!==signature(entry,item))return false
    for(const n of entry.sources)retained.add(n)
  }
  return [...stale].every(n=>retained.has(n))
}

export function compareBatch(db, proposal, catalog=baseRegistration) {
  const allowed = new Map()
  for (const pack of packList(db)) for (const [name, sections] of Object.entries(pack.modules)) {
    allowed.set(pack.id+'@'+pack.version+'.'+name, sections)
  }
  for(const c of catalog.categories)allowed.set(moduleFor(c.id),['people'])
  const dossiers = new Map()
  const find = db.prepare('SELECT r.section, json_extract(r.item,\'$.title\') AS title' + heads + 'WHERE h.id=? LIMIT 1')
  for (const item of proposal.changes) {
    const known = dossiers.get(item.id) ?? find.get(item.id)
    if (known && (known.section !== item.section || known.title !== item.title)) throw Error('同一档案 ID 的板块或名称不一致')
    dossiers.set(item.id,item)
  }
  const seen = new Set(), changed = [], check = sourceCheck(db,{manuscript:true})
  const current = db.prepare('SELECT r.item,h.revision' + heads + 'WHERE h.id=? AND h.module=?')
  for (const item of proposal.changes) {
    if(item.module.startsWith('core@2.'))checkRegistrationItem(item,catalog)
    if (!allowed.get(item.module)?.includes(item.section)) throw Error('本书尚未为该板块启用此模块')
    const key = item.id + '/' + item.module
    if (seen.has(key)) throw Error('同一更新内重复的档案模块')
    seen.add(key)
    const prior = current.get(item.id,item.module)
    if ((prior?.revision ?? 0) !== item.expected_revision) throw Error('Main 版本已变化，请重新比较')
    const previous = prior && JSON.parse(prior.item)
    if (!currentEvidence(item,previous,check)) throw Error('条目原文依据无效或已过期')
    for (const target of item.links) {
      if (target === item.id || !(dossiers.has(target) || find.get(target))) throw Error('关联目标无效 ' + target)
    }
    for (const entry of item.entries??[]) {
      for (const event of [entry.event_id,entry.related_event_id].filter(Boolean)) {
        if ((dossiers.get(event)??find.get(event))?.section!=='plot') throw Error('event_id 必须指向情节板块')
      }
      if (entry.target_id && (dossiers.get(entry.target_id)??find.get(entry.target_id))?.section!=='people') {
        const hasRecords=db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get()
        const character=hasRecords && db.prepare(`SELECT 1 FROM lg_story_data_records r
          JOIN lg_story_data_revisions v ON v.id=r.head WHERE r.id=? AND r.type='entity'
          AND json_extract(v.payload_json,'$.payload.entity_kind')='character'`).get(entry.target_id)
        if (!character) throw Error('找不到本书对应的人物引用')
      }
    }
    // New citations alone do not cause Main to grow. The reviewer compares meaning.
    const meaning = value => fingerprint([value.text.trim(),value.basis,[...value.links].sort(),
      value.entries?.map(({sources,tags,...fields})=>({...fields,...(tags&&{tags:[...tags].sort()})})).sort((a,b)=>a.key.localeCompare(b.key))])
    if(item.operations){
      if(item.operations.length)changed.push(item)
      continue
    }
    if(previous&&item.module.startsWith('core@2.')){
      const group=catalog.categories.find(c=>moduleFor(c.id)===item.module)
      for(const old of previous.entries){
        const entry=item.entries.find(e=>e.key===old.key)
        if(!entry)throw Error('不能遗漏旧事项，结束事项请使用 retire')
        checkItemIdentity(old,entry,group.fields.find(f=>f.id===old.facet))
        if(old.suspended)throw Error('包含暂停事项，请使用按事项更新')
      }
    }
    if (!previous || meaning(previous) !== meaning(item) || !previous.evidence.every(check)) changed.push(item)
  }
  return changed
}


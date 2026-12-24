import {baseRegistration} from './registration.js'
import {characterGroups,characterProtocol} from './character-core.js'
import {validateChange,validatePack,identity,fingerprint,sections} from './contracts.js'
import {ensureSchema,initialized,bookId,heads,packList,revision,sourceCheck,compareBatch} from './storage.js'
import {resolveItems} from './item-changes.js'
import {reviewUnits,decide,readReviews,storeReviews,reviewSummary,approvedChanges} from './item-review.js'

const readVersion = 'lg.outline.read.v1'
const receipt = row => ({token:row.token,status:row.status})
function candidate(db,token) {
  if (!initialized(db)) throw Error('找不到这次更新')
  const row = db.prepare('SELECT * FROM lg_outline_changes WHERE token=?').get(token)
  if (!row) throw Error('找不到这次更新')
  return row
}
function page(options) {
  const {offset=0,limit=30} = options
  if (!Number.isSafeInteger(offset) || offset<0 || !Number.isInteger(limit) || limit<1 || limit>100) throw Error('分页无效')
  return {offset,limit}
}

function chapterProof(db,check){
  // Use the same manuscript ordering as lg_team_prepare. A citation is not
  // an effective date. Never infer a scene's chapter from its document ID.
  const order=new Map(db.prepare(`SELECT id FROM documents WHERE kind='chapter'
    AND state NOT IN ('archived','rejected','candidate') ORDER BY sequence,id`).all().map(({id},i)=>[id,i+1]))
  return (evidence,entry,meta)=>{
    const chapters=refs=>[...new Set(refs.map(n=>order.get(evidence[n-1].document_id)).filter(Boolean))].sort((a,b)=>a-b)
    const fields=Object.entries(meta?.fields??{}).filter(([key])=>!key.startsWith('@')&&key!=='$')
    return {chapters:chapters(entry.sources),fields:Object.fromEntries(fields.map(([key,refs])=>[key,chapters(refs)])),
      freshness:entry.sources.every(n=>check(evidence[n-1]))?'current':'stale'}
  }
}

function presentRows(db,rows,withProof=false) {
  const check=sourceCheck(db)
  const proof=withProof&&rows.length?chapterProof(db,check):null
  const target=db.prepare("SELECT r.section,json_extract(r.item,'$.title') AS title"+heads+'WHERE h.id=? LIMIT 1')
  return rows.map(row=>{
    const {id,section,module,title,text,basis,links,evidence,entries,entryMeta}=JSON.parse(row.item)
    const targets=links.map(id=>({id,...target.get(id)}))
    return {id,section,module,title,text,basis,links,related:targets.map(({id,title})=>({id,title})),
      related_sections:Object.fromEntries(targets.map(({id,section})=>[id,section])),
      ...proof&&entries&&{entryProof:Object.fromEntries(entries.map(entry=>[entry.key,
        proof(evidence,entry,entryMeta?.find(m=>m.key===entry.key))]))},
      ...(entries && {entries:entries.map(({sources,...entry})=>Object.hasOwn(entry,'structured')?{...entry,
        changedAtRevision:entryMeta?.find(m=>m.key===entry.key)?.revision??row.revision,
        value:typeof entry.structured==='string'?entry.structured:JSON.stringify(entry.structured),tags:[]}:entry)}),
      revision:row.revision,standing:'reviewed_summary',freshness:evidence.every(check)?'current':'stale'}
  })
}

// A text-only bond can point back to this character only if its name identifies one dossier.
function incomingCharacterRelations(db,id) {
  if(!db.prepare("SELECT 1 FROM lg_outline_heads WHERE id<>? AND module IN ('core@2.relation','core@1.relationships') LIMIT 1").get(id))return []
  let names=[]
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_story_data_records'").get()){
    names=db.prepare(`WITH characters AS (
      SELECT r.id,json_extract(v.payload_json,'$.payload.name') AS name,json_extract(v.payload_json,'$.payload.aliases') AS aliases
      FROM lg_story_data_records r JOIN lg_story_data_revisions v ON r.head=v.id
      WHERE r.type='entity' AND json_extract(v.payload_json,'$.payload.entity_kind')='character'
    ), names AS (SELECT id,name FROM characters UNION SELECT c.id,a.value FROM characters c,json_each(c.aliases) a)
    SELECT name FROM names GROUP BY name HAVING count(*)=1 AND min(id)=?`).all(id).map(row=>row.name)
  }
  const rows=db.prepare('SELECT r.item,h.revision'+heads+`WHERE h.id<>? AND r.section='people'
    AND (h.module='core@2.relation' OR (h.module='core@1.relationships' AND NOT EXISTS (
      SELECT 1 FROM lg_outline_heads newer WHERE newer.id=h.id AND newer.module='core@2.relation')))
    AND EXISTS (SELECT 1 FROM json_each(r.item,'$.entries') e WHERE json_extract(e.value,'$.target_id')=?
      OR (json_extract(e.value,'$.target_id') IS NULL AND
        coalesce(json_extract(e.value,'$.structured.target'),json_extract(e.value,'$.target')) IN (SELECT value FROM json_each(?))))
    ORDER BY h.id`).all(id,id,JSON.stringify(names))
  return presentRows(db,rows).map(item=>({...item,entries:item.entries.filter(e=>
    e.target_id ? e.target_id===id : names.includes(e.structured?.target??e.target))}))
}

export function createOutline(books,registration=()=>structuredClone(baseRegistration)) {
  return {
    characterProtocol,registration,
    character(path,options) {
      if (!options || Object.keys(options).join()!=='id' || typeof options.id!=='string'
          || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(options.id)) throw Error('需要单个人物档案 ID')
      const {id}=options
      return books.readState(path,db=>{
        const modules=characterGroups.map(g=>g.module)
        const rows=initialized(db) ? db.prepare('SELECT r.item,h.revision'+heads+
          "WHERE h.id=? AND r.section='people' AND h.module IN ("+modules.map(()=>'?').join(',')+")").all(id,...modules) : []
        const items=new Map((rows.length?presentRows(db,rows):[]).map(item=>[item.module,item]))
        return {api_version:'lg.outline.character.v1',book_id:bookId(db),id,groups:characterGroups.map(({module,label,facets})=>({
          module,label,facets:facets.map(({id,label})=>({id,label})),item:items.get(module)??null}))}
      })
    },
    registeredCharacter(path,options) {
      const id=options?.id
      if(!options||Object.keys(options).join()!=='id'||typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id))throw Error('需要人物档案 ID')
      return books.readState(path,db=>{
        const items=initialized(db)?presentRows(db,db.prepare('SELECT r.item,h.revision'+heads+"WHERE h.id=? AND r.section='people' AND h.module LIKE 'core@2.%' ORDER BY h.module").all(id),true):[]
        return {version:'lg.storydata.character.v2',id,book_id:bookId(db),items,incomingRelations:initialized(db)?incomingCharacterRelations(db,id):[]}
      })
    },
    entrySources(path,options={}) {
      const {id,module,revision:number,key,member}=options
      const paged=Object.hasOwn(options,'offset')||Object.hasOwn(options,'limit')
      const {offset,limit}=page(options)
      if (Object.keys(options).some(k=>!['id','module','revision','key','member','offset','limit'].includes(k)) || ![id,module,key].every(v=>typeof v==='string' && v.length>0 && v.length<=120) ||
          (member!==undefined&&(typeof member!=='string'||!/^[a-z][a-z0-9-]{0,39}$/.test(member)))||
          !Number.isSafeInteger(number) || number<1) throw Error('无效的人物登记引用')
      return books.readState(path,db=>{
        const item=initialized(db) && revision(db,id,module,number)
        const entry=item?.section==='people' && item.entries?.find(e=>e.key===key)
        if (!entry) throw Error('找不到此版本的人物登记条目')
        const documents=db.prepare('SELECT title FROM documents WHERE id=?'), current=sourceCheck(db)
        if(member!==undefined&&(!entry.structured||typeof entry.structured!=='object'||!Object.hasOwn(entry.structured,member)))throw Error('找不到此事项属性')
        const citations=member===undefined?entry.sources:item.entryMeta?.find(m=>m.key===key)?.fields?.[member]??entry.sources
        if(!paged&&citations.length>100)throw Error('引文超过 100 条，请指定 offset 和 limit 分页读取')
        const items=(paged?citations.slice(offset,offset+limit):citations).map(n=>{
          const source=item.evidence[n-1]
          return {title:documents.get(source.document_id)?.title??'正文',paragraph:source.paragraph,
            version_id:source.version_id,quote:source.quote,current:current(source)}
        })
        return paged?{items,offset,limit,total:citations.length}:items
      })
    },
    packs(path) { return books.readState(path,db=>structuredClone(packList(db))) },
    enablePack(path,pack) {
      validatePack(pack)
      return books.changeState(path,db=>{
        ensureSchema(db)
        const prior = db.prepare('SELECT spec FROM lg_outline_packs WHERE id=?').get(pack.id)
        if (prior && fingerprint(JSON.parse(prior.spec)) !== fingerprint(pack)) throw Error('本书已固定此包的版本和定义')
        db.prepare('INSERT OR IGNORE INTO lg_outline_packs(id,spec) VALUES(?,?)').run(pack.id,JSON.stringify(pack))
        return {id:pack.id,version:pack.version}
      })
    },
    propose(path,proposal,actor) {
      const catalog=registration()
      validateChange(proposal,catalog)
      actor = identity(actor)
      return books.changeState(path,db=>{
        if (bookId(db) !== proposal.book_id) throw Error('更新与作品标识不一致')
        ensureSchema(db)
        const token = fingerprint({actor,proposal})
        const prior = db.prepare('SELECT token,status FROM lg_outline_changes WHERE token=?').get(token)
        if (prior) return receipt(prior)
        // Freeze the exact revision the proposer read. Only reviewed operations
        // on independent keys may later be carried across other revisions.
        const validSource=sourceCheck(db)
        const expanded=proposal.changes.map(item=>{
          if(!item.module.startsWith('core@2.'))return item
          if(item.operations&&!item.evidence.every(validSource))throw Error('事项原文依据无效或已过期')
          const before=revision(db,item.id,item.module,item.expected_revision)
          if(item.expected_revision&&!before)throw Error('Main 版本已变化，请重新比较')
          return resolveItems(item,before,catalog)
        })
        const changes = compareBatch(db,{...proposal,changes:expanded},catalog)
        if (!changes.length) return {token:null,status:'no_change'}
        const payload = JSON.stringify({...proposal,changes,...changes.some(c=>c.operations)&&{item_review:1}})
        db.prepare("INSERT INTO lg_outline_changes(token,actor,payload,status) VALUES(?,?,?,'pending')").run(token,actor,payload)
        return {token,status:'pending'}
      })
    },
    inspect(path,token) {
      return books.readState(path,db=>{
        const row = candidate(db,token), proposal = JSON.parse(row.payload)
        const reviews=readReviews(db,token)
        const changes=proposal.changes.map(after=>({before:revision(db,after.id,after.module,after.expected_revision),after}))
        return {...receipt(row),actor:row.actor, reviewer:row.reviewer, reason:row.reason, book_id:proposal.book_id, beat:proposal.beat,
          review_items:reviewUnits(proposal,changes),reviews,...reviewSummary(reviews),changes}
      })
    },
    review(path,token,input,reviewer) {
      reviewer = identity(reviewer)
      return books.changeState(path,db=>{
        const row = candidate(db,token)
        if (row.actor === reviewer) throw Error('提议人与审查人须独立')
        const proposal=JSON.parse(row.payload)
        const {status,reason,reviews}=decide(reviewUnits(proposal),input)
        const summary=reviewSummary(reviews)
        if (row.status !== 'pending') {
          if ((row.status===status || (row.status==='committed' && status==='approved')) && row.reviewer===reviewer &&
              row.reason===reason && fingerprint(readReviews(db,token))===fingerprint(reviews))return {...receipt(row),...summary}
          throw Error('该版本已经审查')
        }
        if(status==='approved'){
          const catalog=registration()
          compareBatch(db,approvedChanges(db,proposal,reviews,catalog),catalog)
        }
        ensureSchema(db)
        storeReviews(db,token,reviews)
        db.prepare('UPDATE lg_outline_changes SET status=?,reviewer=?,reason=? WHERE token=?').run(status,reviewer,reason,token)
        return {token,status,...summary}
      })
    },
    commit(path,token) {
      return books.changeState(path,db=>{
        const row = candidate(db,token)
        const reviews=readReviews(db,token)
        if (row.status==='committed') return {...receipt(row),...reviewSummary(reviews)}
        if (row.status!=='approved') throw Error('此更新尚未通过审查')
        const catalog=registration()
        const changes = compareBatch(db,approvedChanges(db,JSON.parse(row.payload),reviews,catalog),catalog)
        const insert = db.prepare('INSERT INTO lg_outline_revisions(id,module,revision,section,token,item) VALUES(?,?,?,?,?,?)')
        const advance = db.prepare(`INSERT INTO lg_outline_heads(id,module,revision) VALUES(?,?,?)
          ON CONFLICT(id,module) DO UPDATE SET revision=excluded.revision`)
        for (const item of changes) {
          const number = item.expected_revision+1
          insert.run(item.id,item.module,number,item.section,token,JSON.stringify(item))
          advance.run(item.id,item.module,number)
        }
        db.prepare("UPDATE lg_outline_changes SET status='committed' WHERE token=?").run(token)
        return {token,status:'committed',...reviewSummary(reviews)}
      })
    },
    main(path,options={}) {
      if (!options || typeof options!=='object' || Array.isArray(options) ||
          Object.keys(options).some(key=>!['section','id','limit','offset','other_modules','relations_only'].includes(key))) {
        throw Error('Main 仅支持作者当前视图，请使用有效的查询条件')
      }
      const {section,id} = options, {limit,offset} = page(options)
      if (section!==undefined && !sections.includes(section)) throw Error('未知板块')
      if (id!==undefined && (typeof id!=='string' || !id.length || id.length>120)) throw Error('档案 ID 无效')
      if (options.other_modules!==undefined && (![true,'extensions'].includes(options.other_modules) || section!=='people' || !id)) throw Error('其他模块需指定人物档案')
      if (options.relations_only!==undefined && (options.relations_only!==true || section!=='people' || id || options.other_modules))
        throw Error('关系索引仅支持本书人物栏目')
      return books.readState(path,db=>{
        const result = {api_version:readVersion,book_id:bookId(db),offset,limit,total:0,items:[]}
        if (!initialized(db)) return result
        const filters = [], args = []
        if (section!==undefined) { filters.push('r.section=?'); args.push(section) }
        if (id!==undefined) { filters.push('h.id=?'); args.push(id) }
        if (options.relations_only) {
          // A v2 registration supersedes the legacy dossier even if its source
          // later becomes stale. Do not resurrect the older bond in that case.
          filters.push(`(h.module='core@2.relation' OR (h.module='core@1.relationships' AND NOT EXISTS (
            SELECT 1 FROM lg_outline_heads newer WHERE newer.id=h.id AND newer.module='core@2.relation')))`)
        }
        if (options.other_modules) {
          const modules=characterGroups.map(g=>g.module)
          filters.push('h.module NOT IN ('+modules.map(()=>'?').join(',')+')')
          if(options.other_modules==='extensions') filters.push("h.module NOT LIKE 'core@2.%'")
          args.push(...modules)
        }
        const from = heads + (filters.length ? ' WHERE '+filters.join(' AND ') : '')
        result.total = db.prepare('SELECT count(*) AS n'+from).get(...args).n
        const rows = db.prepare('SELECT r.item,h.revision'+from+' ORDER BY h.id,h.module LIMIT ? OFFSET ?').all(...args,limit,offset)
        result.items = presentRows(db,rows)
        return result
      })
    },
    history(path,{id,module,...options}) {
      const {offset,limit} = page(options)
      return books.readState(path,db=>{
        if (!initialized(db)) return []
        return db.prepare(`SELECT r.revision,r.item,c.token,c.actor,c.reviewer,c.reason,json_extract(c.payload,'$.beat') AS beat
          FROM lg_outline_revisions r JOIN lg_outline_changes c USING(token) WHERE id=? AND module=?
          ORDER BY revision DESC LIMIT ? OFFSET ?`).all(id,module,limit,offset).map(row=>{
            const reviews=readReviews(db,row.token)
            const accepted=reviews.filter(r=>r.id===id&&r.module===module&&r.decision==='approved')
            const beat=reviewSummary(reviews).partial?'分项审查通过 '+accepted.length+' 项':row.beat
            return {...row,beat,item:JSON.parse(row.item),...accepted.length&&{reviews:accepted}}
          })
      })
    }
  }
}


import {requestMetrics,summarizeRequests} from './telemetry.js'
import {usageWindow,requestTimeline} from './usage-timeline.js'
import {mergeSessionUsage} from './session-usage.js'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {hash,text} from './contracts.js'
import {methods,stances} from './outline-facts.js'
import {earlierStatements} from './outline-audit.js'
import {localPoint} from './manuscript.js'

const now=()=>new Date().toISOString()
const decode=row=>row?JSON.parse(row.json):null
const teamRoles=['coordinator','analysis','planning','writing']
const usageRoles=rows=>rows.some(r=>r.role==='character')?[...teamRoles,'character']:teamRoles
export const memberRequestLimit=6
export const memberLimitMessage='单个成员最多 '+memberRequestLimit+' 次请求，请查看失败原因后明确重派'
// Positions refer to the reading at the time of review. Group by
// paragraph, never by the model's text. No draft, reason or quote crosses
// this boundary, even for a rejected or malformed finding.
function checkpointDetails(db,row,coverage,counts){
  const {through,openNew}=counts
  const review=new Set(coverage.review_chapters)
  const read=new Set([...coverage.checked,...review])
  const valid=n=>Number.isSafeInteger(n)&&n>0&&n<=through
  const include=(ns,count)=>count>0&&Array.isArray(ns)&&ns.length>0&&ns.length<=count&&
    new Set(ns).size===ns.length&&ns.every(n=>valid(n)&&!read.has(n))
  const missing=coverage.missing_text,pending=coverage.pending
  const absent=include(missing,counts.missing),waiting=include(pending,counts.pending)
  const known=new Set(absent?missing:[])
  if(!waiting||!pending.some(n=>known.has(n))){
    if(absent)counts.missingChapters=missing.slice(0,8)
    if(waiting)counts.pendingChapters=pending.slice(0,8)
  }
  if(!openNew)return
  // Only compare a contested finding to one judgment actually written
  // in its own window. A shared paragraph is not proof of a shared quote.
  // Keep all prose in SQLite and return only counts, never a new verdict.
  const rows=db.prepare(`SELECT json_extract(f.value,'$.evidence.chapter') AS chapter,
      json_extract(f.value,'$.evidence.paragraph') AS paragraph,count(*) AS count,
      sum(CASE WHEN json_type(f.value,'$.unsupported')='true'
          AND json_type(w.value,'$.revision')='integer' AND json_extract(w.value,'$.revision') BETWEEN 1 AND ?
          AND json_type(w.value,'$.written')='array'
          AND json_type(f.value,'$.claim')='text' AND length(trim(json_extract(f.value,'$.claim')))>0
          AND json_extract(f.value,'$.stance') IN (SELECT value FROM json_each(?))
          AND json_extract(f.value,'$.method') IN (SELECT value FROM json_each(?))
        THEN (SELECT count(*)=1 AND min(json_extract(i.value,'$.value.method') IN (SELECT value FROM json_each(?))
              AND json_extract(i.value,'$.value.method')<>json_extract(f.value,'$.method'))
          FROM json_each(w.value,'$.written') i
          WHERE i.type='object' AND json_extract(i.value,'$.op') IN ('create','update')
            AND json_type(i.value,'$.key')='text' AND length(trim(json_extract(i.value,'$.key')))>0
            AND json_extract(i.value,'$.value.target')=?
            AND json_extract(i.value,'$.value.conclusion')=json_extract(f.value,'$.claim')
            AND json_extract(i.value,'$.value.stance')=json_extract(f.value,'$.stance')
            AND json_array_length(i.value,'$.evidence')=1
            AND json_type(i.value,'$.evidence[0].chapter')='integer'
            AND json_type(i.value,'$.evidence[0].paragraph')='integer'
            AND json_extract(i.value,'$.evidence[0].chapter')=json_extract(f.value,'$.evidence.chapter')
            AND json_extract(i.value,'$.evidence[0].paragraph')=json_extract(f.value,'$.evidence.paragraph'))
        ELSE 0 END) AS methodDifferences
    FROM tasks t,json_each(t.json,'$.series_receipt.windows') w,json_each(w.value,'$.gaps.findings') f
    WHERE t.rowid=? AND json_type(f.value,'$.evidence.chapter')='integer'
      AND json_type(f.value,'$.evidence.paragraph')='integer'
      AND json_extract(f.value,'$.evidence.chapter') IN
        (SELECT value FROM json_each(w.value,'$.read') WHERE type='integer')
    GROUP BY 1,2 ORDER BY 1,2 LIMIT 8`).all(row.revision,JSON.stringify(stances),
      JSON.stringify(methods),JSON.stringify(methods),coverage.subject,row.record)
  const total=rows.reduce((sum,r)=>sum+r.count,0)
  if(total>0&&total<=openNew&&rows.every(({chapter,paragraph})=>
    valid(chapter)&&review.has(chapter)&&!coverage.checked.includes(chapter)&&Number.isSafeInteger(paragraph)&&paragraph>0))
    counts.findingPositions=rows.map(({methodDifferences,...pos})=>methodDifferences?{...pos,methodDifferences}:pos)
}

// Only on an author's separate comparison request. Match the approved
// write in the same window as the finding, never the finding itself.
// The book reader must reconstruct each stamp from its own reviewed data.
function reviewIndex(db,row,lastCheck,subject){
  const positions=lastCheck?.findingPositions
  if(!positions?.length)return []
  const {windows,checks}=db.prepare(`SELECT json_extract(json,'$.series_receipt.windows') AS windows,
    CASE WHEN json_type(json,'$.series_scene_checks')='array'
      THEN json_extract(json,'$.series_scene_checks') END AS checks FROM tasks WHERE rowid=?`).get(row.record)
  const units=JSON.parse(windows),scenes=JSON.parse(checks??'[]')
  if(!Array.isArray(units))return []
  return positions.flatMap(({chapter,paragraph,count,methodDifferences})=>{
    const here=p=>p?.chapter===chapter&&p?.paragraph===paragraph
    const hits=w=>Array.isArray(w?.gaps?.findings)?w.gaps.findings.filter(f=>here(f?.evidence)).length:0
    const matches=units.filter(w=>hits(w)>0&&Array.isArray(w.read)&&w.read.includes(chapter))
    if(matches.length!==1||hits(matches[0])!==count)return []
    const {revision,written}=matches[0]
    if(!Number.isSafeInteger(revision)||revision<1||revision>row.revision||!Array.isArray(written))return []
    // Only bind the differing method when the same claim has a unique
    // write here. The book must match both the judgment and the exact quote.
    const members=written.filter(i=>['create','update'].includes(i?.op)&&typeof i.key==='string'&&i.key.trim()&&
      Array.isArray(i.evidence)&&i.evidence.length===1&&here(i.evidence[0])&&i.value?.target===subject)
    const methodCitations=[]
    const stamps=members.flatMap(item=>{
      const {target,topic,conclusion,stance,method}=item.value
      const values=[item.key,target,topic,conclusion,stance,method]
      if(!values.every(t=>typeof t==='string'&&t.trim())||!stances.includes(stance)||!methods.includes(method))return []
      const stamp=hash([revision,chapter,paragraph,...values])
      if(methodDifferences&&members.filter(i=>i.value.conclusion===conclusion&&i.value.stance===stance).length===1){
        for(const f of matches[0].gaps.findings){
          if(f?.unsupported===true&&here(f.evidence)&&f.claim===conclusion&&f.stance===stance&&
            methods.includes(f.method)&&f.method!==method&&typeof f.evidence.quote==='string'&&f.evidence.quote.trim())
            methodCitations.push(hash([stamp,f.evidence.quote]))
        }
      }
      return [stamp]
    })
    const frame=units.indexOf(matches[0])
    const bound=scenes.filter(p=>Array.isArray(p)&&p[0]===frame&&p[1]===chapter)
    const sceneStamp=bound.length===1&&bound[0][2]
    if(bound.length&&(typeof sceneStamp!=='string'||!/^[a-f0-9]{64}$/u.test(sceneStamp)))return []
    return stamps.length?[{chapter,paragraph,revision,stamps,...sceneStamp&&{sceneStamp},
      ...methodCitations.length>0&&methodCitations.length<=methodDifferences&&{methodCitations}}]:[]
  })
}

// Before interrupted repairs saved a final snapshot, only the confirmed
// writes were recorded. Recover a progress notice (never an item verdict)
// only for a still-current key written at this exact version and target.
function linkedInterruption(db,row,versions,subject){
  const keys=db.prepare(`SELECT json_extract(w.value,'$.key') AS key
    FROM tasks t,json_each(t.json,'$.series_receipt.windows[#-1].written') w
    WHERE t.rowid=? AND json_extract(t.json,'$.series_receipt.windows[#-1].revision')=?
      AND w.type='object' AND json_extract(w.value,'$.op') IN ('create','update')
      AND json_extract(w.value,'$.value.target')=?`).iterate(row.record,row.revision,subject)
  for(const {key} of keys)if(versions.get(key)===row.revision)return true
  return false
}

// A review can stop at an unresolved new finding with no contested Main
// key. Return counts and bounded numeric positions only.
function checkpointCounts(db,row,versions,subject){
  const interrupted=row.status==='partial'&&row.lastStatus==='interrupted'
  if(!['partial','written','no_change'].includes(row.status))return
  if(!row.verified&&!(interrupted&&linkedInterruption(db,row,versions,subject)))return
  const c=JSON.parse(row.coverage)
  if(!Array.isArray(c?.checked)||c.review_chapters!==undefined&&!Array.isArray(c.review_chapters))return
  const counts={through:c.through_chapter,matched:c.named_chapters,prior:c.previously_checked_count??0,
    checked:c.checked_count,review:c.review_chapters?.length??0,pending:c.pending_count,
    missing:c.missing_count,openNew:row.findings,contested:row.contested,openPrior:(c.unresolved_count??0)-row.findings}
  if(!Object.values(counts).every(n=>Number.isSafeInteger(n)&&n>=0))return
  const {through,matched,prior,checked,review,pending,missing,openNew,openPrior}=counts
  if(!through||checked!==c.checked.length||prior+checked+review+pending!==matched||
    counts.contested>openNew||(openNew+openPrior&&!review)||!(review||pending||missing))return
  if(interrupted)counts.interrupted=true
  checkpointDetails(db,row,c,counts)
  return counts
}

// A sibling edit can advance the dossier without changing any judgment
// about this subject. Return a dated summary only for the complete set of
// unchanged claims. A later narrow check or interrupted read rules it out.
function earlierReview(db,row,versions,subject,stamps){
  if(row.status!=='partial'||!row.findings||row.lastStatus==='interrupted'||
    !Array.isArray(stamps)||!stamps.length||versions.size!==stamps.length||
    [...versions.values()].some(v=>!Number.isSafeInteger(v)||v<1||v>row.revision))return
  const {items}=db.prepare(`SELECT json_extract(json,'$.series_receipt.current') AS items
    FROM tasks WHERE rowid=? AND json_type(json,'$.series_receipt.current')='array'`).get(row.record)??{}
  if(!items)return
  const actual=JSON.parse(items),expected=new Set(stamps)
  if(actual.length!==expected.size)return
  for(const item of actual){
    if(!item||item.target!==subject||!versions.has(item.key))return
    const {key,target,topic,conclusion,stance,method}=item
    if(!expected.delete(hash([key,target,topic,conclusion,stance,method])))return
  }
  const check=checkpointCounts(db,row,versions,subject)
  if(check)return {...check,atRevision:row.revision}
}

// The author can ask about an already approved statement. Bind the
// original reader to its own review task. Only a local position and a
// comparison stamp leave this store. The book must verify both passages.
function earlierIndex(store,{path,book_id,id,subject,revision,earlierBasis}){
  const {reviewer,token,key,ref}=earlierBasis
  if(![reviewer,token,key,ref].every(v=>typeof v==='string'&&v))return []
  const review=store.taskForChild(reviewer)
  const vote=review?.artifact
  if(review?.status!=='completed'||review.path!==path||review.outline_action!=='review'||!review.outline_blind||
      !review.belief_sync||review.child!==reviewer||vote?.token!==token||vote.status!=='approved'||!vote.commit_first||
      ![vote.approved,vote.reviews,vote.audit?.findings,vote.coverage].every(Array.isArray)||
      vote.audit.revision!==revision-1||!vote.approved.includes(ref)||!vote.reviews.some(v=>
        v.ref===ref&&v.id===id&&v.module==='core@2.state'&&v.key===key&&v.decision==='approved'))return []
  const scans=[review.audit_scan]
  // Only the actual writer's first input can supply a discovery. Do not
  // reuse another reading from the session, a repair or a failed attempt.
  if(review.outline_round===0&&review.inputs?.length===1){
    const first=decode(store.db.prepare(`SELECT d.json FROM tasks w JOIN tasks d ON d.id=json_extract(w.json,'$.inputs[0]')
      WHERE w.id=? AND w.owner=? AND d.owner=w.owner AND json_extract(w.json,'$.source_id')=?
        AND json_extract(w.json,'$.status')='completed' AND json_extract(w.json,'$.outline_action')='propose'
        AND json_array_length(w.json,'$.inputs')=1 AND json_type(d.json,'$.audit_scan.basis_history')='array'`)
      .get(review.inputs[0],review.owner,review.source_id))
    if(first?.outline_action==='discover'&&first.status==='completed'&&first.path===path&&first.source_id===review.source_id&&
        first.child!==reviewer)scans.push(first.audit_scan)
  }
  if(!scans.some(s=>s?.basis_history?.length))return []
  const source=decode(store.db.prepare('SELECT json FROM sources WHERE owner=? AND id=?').get(review.owner,review.source_id))
  const target=source?.outline_target
  if(!Array.isArray(source?.chapters)||source.path!==path||source.book_id!==book_id||target?.id!==id||target.module!=='core@2.state'||
      target.subject!==subject||!source.author_request?.allowed)return []
  const leads=new Map()
  for(const scan of scans)for(const {claim,earlier,later,ch} of earlierStatements(source,scan,revision-1)){
    const found=vote.audit.findings.filter(f=>f.claim===claim&&f.stance==='相信'&&f.method==='转述'&&
      f.evidence?.chapter===later.chapter&&f.evidence.paragraph===later.paragraph&&f.evidence.quote===later.quote)
    if(found.length!==1||!vote.coverage.some(c=>c.ref===found[0].ref&&c.key===key&&!c.unsupported))continue
    const a=localPoint(ch,earlier.paragraph),b=localPoint(ch,later.paragraph)
    const stamp=hash([subject,claim,b.document_id,b.version_id,b.paragraph,later.quote,
      a.paragraph,hash(ch.paragraphs[earlier.paragraph-1])])
    leads.set(stamp,{paragraph:a.paragraph,stamp})
  }
  return [...leads.values()]
}

export class TeamStore {
  constructor(directory,budgetId='default',requestLimit=100){
    // null means count-only interactive usage; bounded experiments retain strict defaults.
    if(requestLimit!==null&&(!Number.isSafeInteger(requestLimit)||requestLimit<1||requestLimit>100))throw Error('请求额度须为 1—100，或 null（仅计量）')
    text(budgetId,'预算标识',100)
    mkdirSync(directory,{recursive:true,mode:0o700})
    this.db=new DatabaseSync(join(directory,'teams.sqlite3'));this.budgetId=budgetId;this.requestLimit=requestLimit
    this.db.exec(`PRAGMA busy_timeout=2000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      INSERT OR IGNORE INTO meta VALUES('schema','lg.agent-teams.v1');
      CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,owner TEXT NOT NULL,json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,owner TEXT NOT NULL,operation TEXT NOT NULL,child TEXT UNIQUE NOT NULL,fingerprint TEXT NOT NULL,json TEXT NOT NULL,UNIQUE(owner,operation));
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,role TEXT NOT NULL,path TEXT NOT NULL,task TEXT);
      CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,budget TEXT NOT NULL,session TEXT NOT NULL,role TEXT NOT NULL,path TEXT NOT NULL,task TEXT,started TEXT NOT NULL,json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS dashboard_archives(request_id TEXT PRIMARY KEY REFERENCES requests(id),reason TEXT NOT NULL,archived_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS closures(id TEXT PRIMARY KEY,at TEXT NOT NULL);`)
    this.db.exec('CREATE TABLE IF NOT EXISTS runtime_claim(id INTEGER PRIMARY KEY CHECK(id=1),pid INTEGER NOT NULL,token TEXT NOT NULL)')
    if(this.db.prepare("SELECT value FROM meta WHERE key='schema'").get().value!=='lg.agent-teams.v1')throw Error('不支持的任务数据库版本')
    // Use existing tasks as the single source of truth. The partial index
    // orders completed candidates by rowid inside one owner/source pair.
    this.db.exec(`CREATE INDEX IF NOT EXISTS team_candidate_source
      ON tasks(owner,json_extract(json,'$.source_id'))
      WHERE json_extract(json,'$.status')='completed'`)
    this.db.exec(`CREATE INDEX IF NOT EXISTS belief_receipts
      ON tasks(json_extract(json,'$.path'),json_extract(json,'$.series_receipt.coverage.subject'),
        json_extract(json,'$.series_receipt.revision'))
      WHERE json_type(json,'$.series_receipt')='object' AND json_extract(json,'$.series_receipt.commit_approved')=1`)
  }
  claimRuntime(){
    this.transaction(()=>{
      const prior=this.db.prepare('SELECT * FROM runtime_claim WHERE id=1').get()
      if(prior){let live=true;try{process.kill(prior.pid,0)}catch(error){if(error.code==='ESRCH')live=false}if(live)throw Error('文学协作任务库已被另一个活跃宿主使用，请先退出原宿主')}
      this.runtimeToken=randomUUID();this.db.prepare('INSERT OR REPLACE INTO runtime_claim VALUES(1,?,?)').run(process.pid,this.runtimeToken)
    })
  }
  close(){
    if(this.closed)return
    if(this.runtimeToken)this.db.prepare('DELETE FROM runtime_claim WHERE id=1 AND token=?').run(this.runtimeToken)
    this.db.close();this.closed=true
  }
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const value=fn();this.db.exec('COMMIT');return value}catch(e){this.db.exec('ROLLBACK');throw e}}
  source(owner,value){
    const id='source-'+hash({owner,fingerprint:value.fingerprint}).slice(0,32)
    this.db.prepare('INSERT OR IGNORE INTO sources VALUES(?,?,?)').run(id,owner,JSON.stringify(value));return id
  }
  readSource(owner,id){const row=this.db.prepare('SELECT * FROM sources WHERE id=? AND owner=?').get(id,owner);if(!row)throw Error('来源不属于当前会话');return decode(row)}
  bind(session,role,path,task=null){
    const prior=this.session(session)
    if(prior&&(prior.role!==role||prior.path!==path||prior.task!==task))throw Error('会话身份不能改变')
    this.db.prepare('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?)').run(session,role,path,task)
  }
  // Projection for local readers only. Look up completed checkpoints by
  // exact identity, never by a display name or a shared chapter number.
  // Never return the raw reviewer, manuscript or conversation payload.
  // Newer checks settle only the chapters and fields they actually read.
  // A change to performance must not silently clear a dispute about cost.
  skillReview({path,book_id,id,revision,skill,entries}){
    const rows=this.db.prepare(`SELECT json_extract(t.json,'$.series_receipt.status') AS status,
      json_extract(t.json,'$.series_receipt.coverage') AS coverage,
      json_extract(t.json,'$.series_receipt.partial_head.review_fields') AS fields
      FROM tasks t JOIN sources s ON s.owner=t.owner AND s.id=json_extract(t.json,'$.source_id')
      WHERE json_type(t.json,'$.series_receipt')='object'
        AND json_extract(t.json,'$.series_receipt.commit_approved')=1
        AND json_extract(t.json,'$.path')=? AND json_extract(t.json,'$.series_receipt.coverage.skill')=?
        AND json_extract(t.json,'$.series_receipt.revision') BETWEEN 1 AND ?
        AND json_extract(t.json,'$.status')='completed' AND json_extract(t.json,'$.skill_sync')=1
        AND json_extract(s.json,'$.path')=? AND json_extract(s.json,'$.book_id')=?
        AND json_extract(s.json,'$.outline_target.id')=? AND json_extract(s.json,'$.outline_target.module')='core@2.ability'
        AND json_extract(s.json,'$.outline_target.skill')=?
      ORDER BY t.rowid DESC`).iterate(path,skill,revision,path,book_id,id,skill)
    const keys=new Set(),checked=new Map()
    for(const row of rows){
      const {skill_member:only,checked:done,review_chapters:open,pending_count}=JSON.parse(row.coverage)
      if(row.status==='partial'&&row.fields&&open?.length){
        for(const {key,member,stamp} of JSON.parse(row.fields)){
          if(only&&member!==only||!entries.some(e=>e.key===key&&e.stamps?.[member]===stamp))continue
          if(open.some(n=>!checked.get('*')?.has(n)&&!checked.get(member)?.has(n)))keys.add(key)
        }
      }else if(['written','no_change'].includes(row.status)&&pending_count===0&&done?.length){
        const field=only??'*',settled=checked.get(field)??new Set()
        for(const n of done)settled.add(n)
        checked.set(field,settled)
      }
    }
    return {keys:[...keys]}
  }
  beliefReviewKeys(scope){return this.beliefReview(scope).keys}
  beliefReview(scope){
    if(scope.earlierBasis)return {keys:[],leads:earlierIndex(this,scope)}
    const {path,book_id,id,revision,subject,entries,includeReviewIndex}=scope
    let {priorClaims}=scope
    // A sibling write increments the dossier revision but must not either
    // erase this warning or reattach it to a replaced/recreated item.
    const versions=new Map(entries?.map(({key,changed})=>[key,changed]))
    const first=Math.min(revision,...versions.values())
    const rows=this.db.prepare(`SELECT t.rowid AS record,json_extract(t.json,'$.series_receipt.revision') AS revision,
      json_extract(t.json,'$.series_receipt.status') AS status,
      json_extract(s.json,'$.author_request.belief_item.key') AS onlyKey,
      json_extract(t.json,'$.series_receipt.windows[#-1].status') AS lastStatus,
      json_extract(t.json,'$.series_receipt.coverage') AS coverage,
      (json_type(t.json,'$.series_receipt.current')='array' OR
        json_type(t.json,'$.series_receipt.partial_head.review_keys')='array') AS verified,
      (SELECT coalesce(sum(json_array_length(w.value,'$.gaps.findings')),0)
        FROM json_each(t.json,'$.series_receipt.windows') w) AS findings,
      (SELECT count(*) FROM json_each(t.json,'$.series_receipt.windows') w,
        json_each(w.value,'$.gaps.findings') f WHERE json_type(f.value,'$.unsupported')='true') AS contested,
      json_extract(t.json,'$.series_receipt.coverage.checked') AS checked,
      json_extract(t.json,'$.series_receipt.coverage.pending_count') AS pending,
      json_extract(t.json,'$.series_receipt.coverage.review_chapters') AS disputed,
      json_extract(t.json,'$.series_receipt.partial_head.review_keys') AS keys
      FROM tasks t JOIN sources s ON s.owner=t.owner AND s.id=json_extract(t.json,'$.source_id')
      WHERE json_type(t.json,'$.series_receipt')='object'
        AND json_extract(t.json,'$.series_receipt.commit_approved')=1
        AND json_extract(t.json,'$.path')=? AND json_extract(t.json,'$.series_receipt.coverage.subject')=?
        AND json_extract(t.json,'$.series_receipt.revision') BETWEEN ? AND ?
        AND json_extract(t.json,'$.status')='completed' AND json_extract(t.json,'$.belief_sync')=1
        AND json_extract(s.json,'$.path')=? AND json_extract(s.json,'$.book_id')=?
        AND json_extract(s.json,'$.outline_target.id')=? AND json_extract(s.json,'$.outline_target.module')='core@2.state'
        AND json_extract(s.json,'$.outline_target.subject')=?
      ORDER BY t.rowid DESC`).iterate(path,subject,first,revision,path,book_id,id,subject)
    const pending=new Set(),cleared=new Set(),byKey=new Map()
    let firstRow=true,lastCheck,earlierCheck,index
    for(const row of rows){
      if(row.onlyKey)priorClaims=undefined
      // The coverage is a snapshot of this exact revision. Older challenges
      // can still apply to unmodified entries after a sibling edit.
      // A narrow read can settle one judgment, not everyone cited in
      // that chapter. Only a pair-wide check supplies the group counters.
      if(!row.onlyKey&&firstRow){
        if(row.revision===revision){
          lastCheck=checkpointCounts(this.db,row,versions,subject)
        }else if(priorClaims)earlierCheck=earlierReview(this.db,row,versions,subject,priorClaims)
        if(includeReviewIndex===true)index=reviewIndex(this.db,row,lastCheck??earlierCheck,subject)
        firstRow=false
      }
      if(row.status==='partial'&&row.keys&&row.disputed){
        const disputed=JSON.parse(row.disputed)
        for(const key of JSON.parse(row.keys)){
          if(row.onlyKey&&row.onlyKey!==key)continue
          if(entries&&(!versions.has(key)||versions.get(key)>row.revision))continue
          if(disputed.some(n=>!cleared.has(n)&&!byKey.get(key)?.has(n)))pending.add(key)
        }
      }else if((row.status==='written'||row.status==='no_change')&&row.pending===0&&row.checked){
        const settled=row.onlyKey?(byKey.get(row.onlyKey)??new Set()):cleared
        for(const chapter of JSON.parse(row.checked))settled.add(chapter)
        if(row.onlyKey)byKey.set(row.onlyKey,settled)
      }
    }
    return {keys:[...pending],...lastCheck&&{lastCheck},...earlierCheck&&{earlierCheck},...index?.length&&{reviewIndex:index}}
  }
  session(id){return this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id)}
  sessionBindings(){return new Map(this.db.prepare('SELECT id,role,path,task FROM sessions').all().map(row=>[row.id,row]))}
  task(id){const value=decode(this.db.prepare('SELECT json FROM tasks WHERE id=?').get(id));if(!value)throw Error('任务不存在');return value}
  taskForChild(child){return decode(this.db.prepare('SELECT json FROM tasks WHERE child=?').get(child))}
  tasks(owner){return this.db.prepare('SELECT json FROM tasks'+(owner?' WHERE owner=?':'')+' ORDER BY rowid').all(...(owner?[owner]:[])).map(decode)}
  candidatePage(owner,sourceId,{role,query,before}={},size=4){
    const params=[owner,sourceId]
    const where=["owner=?","json_extract(json,'$.source_id')=?","json_extract(json,'$.status')='completed'",
      "json_extract(json,'$.role') IN ('analysis','planning','writing')",
      "json_type(json,'$.artifact')='object'","json_extract(json,'$.outline_action') IS NULL",
      "json_extract(json,'$.trial') IS NULL"]
    if(role!==undefined){
      if(!['analysis','planning','writing'].includes(role))throw Error('候选职责无效')
      where.push("json_extract(json,'$.role')=?")
      params.push(role)
    }
    if(query!==undefined){
      const words=text(query,'候选关键词',80).trim().toLowerCase().split(/\s+/u)
      if(words.length>6)throw Error('最多 6 个候选关键词')
      for(const word of words){
        where.push("instr(lower(json_extract(json,'$.objective')||' '||coalesce(json_extract(json,'$.artifact.summary'),'')),?)>0")
        params.push(word)
      }
    }
    if(before!==undefined){
      const cursor=this.db.prepare("SELECT rowid FROM tasks WHERE id=? AND owner=? AND json_extract(json,'$.source_id')=?")
        .get(text(before,'候选游标',100),owner,sourceId)
      if(!cursor)throw Error('请使用同一来源上页的 next')
      where.push('rowid<?')
      params.push(cursor.rowid)
    }
    const rows=this.db.prepare('SELECT json FROM tasks WHERE '+where.join(' AND ')+' ORDER BY rowid DESC LIMIT ?')
      .all(...params,size+1)
    const tasks=rows.slice(0,size).map(decode)
    return {tasks,...rows.length>size&&{next:tasks.at(-1).id}}
  }
  createTask(owner,input){
    text(input.operation,'操作标识',100);text(input.objective,'任务目标',8000)
    const fingerprint=hash(input)
    return this.transaction(()=>{
      const prior=this.db.prepare('SELECT * FROM tasks WHERE owner=? AND operation=?').get(owner,input.operation)
      if(prior){if(prior.fingerprint!==fingerprint)throw Error('操作标识已用于其他任务');return {task:decode(prior),created:false}}
      const source=this.readSource(owner,input.source_id)
      if(!Array.isArray(input.inputs)||input.inputs.length>6||new Set(input.inputs).size!==input.inputs.length)throw Error('上游任务列表无效')
      for(const id of input.inputs){const t=this.task(id);if(t.owner!==owner||t.source_id!==input.source_id||t.status!=='completed')throw Error('上游任务未完成或来源范围不同')}
      const active=this.db.prepare("SELECT count(*) AS n FROM tasks WHERE owner=? AND json_extract(json,'$.status') IN ('starting','running')").get(owner)
      if(active.n>=3)throw Error('当前最多并行 3 名文学成员')
      const task={id:'task-'+randomUUID(),child:'lg-member-'+randomUUID(),owner,...input,path:source.path,status:'starting',created_at:now(),updated_at:now(),artifact:null,error:null}
      this.db.prepare('INSERT INTO tasks VALUES(?,?,?,?,?,?)').run(task.id,owner,input.operation,task.child,fingerprint,JSON.stringify(task))
      this.bind(task.child,task.role,source.path,task.id)
      return {task,created:true}
    })
  }
  update(id,patch){const t=this.task(id);const next={...t,...patch,updated_at:now()};this.db.prepare('UPDATE tasks SET json=? WHERE id=?').run(JSON.stringify(next),id);return next}
  recover(isLive){
    for(const task of this.tasks())if(['starting','running'].includes(task.status)&&!isLive(task.child))this.update(task.id,{status:'interrupted',error:'宿主重新加载；未自动重试，可查看历史后重新委派'})
  }
  refinementCalls(task){
    return this.db.prepare('SELECT json FROM requests WHERE session=? AND task=? AND budget=? ORDER BY rowid DESC LIMIT 12')
      .all(task.child,task.id,this.budgetId).map(decode).filter(r=>r.purpose==='lg-team-refinement')
  }
  memberAtLimit(id){
    return this.requestLimit!==null&&this.db.prepare('SELECT count(*) AS n FROM requests WHERE task=? AND budget=?').get(id,this.budgetId).n>=memberRequestLimit
  }
  budgetBlocked(){
    return this.requestLimit!==null&&(!!this.db.prepare('SELECT 1 FROM closures WHERE id=?').get(this.budgetId)||
      this.db.prepare('SELECT count(*) AS n FROM requests WHERE budget=?').get(this.budgetId).n>=this.requestLimit)
  }
  reserve(options){
    return this.transaction(()=>{
      if(this.requestLimit!==null){
        if(this.db.prepare('SELECT 1 FROM closures WHERE id=?').get(this.budgetId))throw Error('本轮模型请求额度已关闭')
        const count=this.db.prepare('SELECT count(*) AS n FROM requests WHERE budget=?').get(this.budgetId).n
        if(count>=this.requestLimit)throw Error('本轮模型请求额度已耗尽')
      }
      const identity=this.session(options.sessionId);if(!identity)throw Error('文学请求没有会话身份')
      if(identity.task&&this.memberAtLimit(identity.task))throw Error(memberLimitMessage)
      const id=randomUUID(),started=now()
      const row={...identity,id,session:identity.id,budget:this.budgetId,provider:options.provider,model:options.model,purpose:options.purpose??'agent-step',started,status:'pending',usage:null}
      this.db.prepare('INSERT INTO requests VALUES(?,?,?,?,?,?,?,?)').run(id,this.budgetId,identity.id,identity.role,identity.path,identity.task,started,JSON.stringify(row))
      return row
    })
  }
  finish(id,value){const row=decode(this.db.prepare('SELECT json FROM requests WHERE id=?').get(id));if(!row||row.status!=='pending')throw Error('请求不存在或已结算');this.db.prepare('UPDATE requests SET json=? WHERE id=?').run(JSON.stringify({...row,...value,finished:now()}),id)}
  closeBudget(){
    if(this.requestLimit===null)throw Error('日常使用仅计量，没有可关闭的实验额度')
    this.db.prepare('INSERT OR IGNORE INTO closures VALUES(?,?)').run(this.budgetId,now())
  }
  requestSnapshot(owner){
    const counts=this.db.prepare(`SELECT r.role, count(*) AS n FROM requests r
      LEFT JOIN tasks t ON t.child=r.session
      WHERE r.budget=? AND (r.session=? OR t.owner=?) GROUP BY r.role`).all(this.budgetId,owner,owner)
    const by_role=Object.fromEntries(usageRoles(counts).map(role=>[role,0]))
    for(const {role,n} of counts)if(Object.hasOwn(by_role,role))by_role[role]=n
    const used=this.db.prepare('SELECT count(*) AS n FROM requests WHERE budget=?').get(this.budgetId).n
    return {as_of:now(),scope:'读取结果时当前计量分区的账本快照；不包含此后生成最终回答的请求',
      conversation:{requests:counts.reduce((total,row)=>total+row.n,0),by_role},
      budget:{id:this.budgetId,mode:this.requestLimit===null?'usage':'limited',limit:this.requestLimit,used,remaining:this.requestLimit===null?null:Math.max(0,this.requestLimit-used)},
      includes:'主 Agent、成员及同会话附带请求；失败也计数。最终用量以 Dashboard 账本为准。'}
  }
  chapterUsage(path,bookId){
    // A task pins its source at creation. Resolve it once per task without returning manuscript text.
    const rows=this.db.prepare(`WITH targets AS MATERIALIZED (
      SELECT t.id, json_extract(s.json,'$.book_id') AS book_id, json_array_length(s.json,'$.chapters') AS chapter_count,
        json_extract(s.json,'$.chapters[0].document_id') AS chapter
      FROM (SELECT DISTINCT task FROM requests WHERE path=? AND task IS NOT NULL) AS scope
      JOIN tasks t ON t.id=scope.task
      JOIN sources s ON s.id=json_extract(t.json,'$.source_id') AND s.owner=t.owner
      WHERE json_extract(s.json,'$.path')=?
    )
    SELECT targets.book_id,targets.chapter_count,targets.chapter,json_extract(r.json,'$.usage') AS usage
    FROM requests r LEFT JOIN targets ON r.task=targets.id
    WHERE r.path=? AND (targets.book_id IS NULL OR targets.book_id=?)
      AND NOT EXISTS (SELECT 1 FROM dashboard_archives a WHERE a.request_id=r.id)`)
    const bucket=()=>({requests:0,measured:0,tokens:0})
    const chapters={},multi=bucket(),unassigned=bucket()
    for(const row of rows.iterate(path,path,path,bookId)){
      let group=unassigned
      if(row.book_id&&row.chapter_count>1)group=multi
      else if(row.book_id&&row.chapter_count===1&&Number.isSafeInteger(row.chapter)&&row.chapter>0)group=chapters[row.chapter]??=bucket()
      const {input,output}=requestMetrics({usage:JSON.parse(row.usage)})
      group.requests++
      if(input!==null){group.measured++;group.tokens+=input+output}
    }
    return {chapters,multi,unassigned}
  }
  overview({from,to,path,period,buckets=24}={},native=[]){
    if(from!==undefined&&!/^\d{4}-\d{2}-\d{2}$/.test(from)||to!==undefined&&!/^\d{4}-\d{2}-\d{2}$/.test(to))throw Error('日期格式无效')
    const clock=Date.now(),window=period?usageWindow(period,clock):null
    if(period&&(!Number.isInteger(buckets)||buckets<2||buckets>96))throw Error('Invalid Agent bucket count')
    const start=window?(period==='all'?'':new Date(window.from).toISOString()):from?new Date(from+'T00:00:00').toISOString():'',end=window?new Date(window.to).toISOString():to?new Date(new Date(to+'T00:00:00').getTime()+86400000).toISOString():'9999'
    let rows
    if(path&&native.length){
      // Reconcile before the time filter, even for archived reservations and
      // requests that straddle the selected period's first millisecond.
      const stored=this.db.prepare(`SELECT r.json,a.request_id AS archived FROM requests r
        LEFT JOIN dashboard_archives a ON a.request_id=r.id WHERE r.path=? ORDER BY r.started,r.rowid`).all(path)
      rows=mergeSessionUsage(stored.map(s=>({row:decode(s),archived:!!s.archived})),native.filter(r=>r.path===path))
        .filter(r=>r.started>=start&&r.started<end)
    }else{
      const scope=path?' AND path=?':''
      rows=this.db.prepare('SELECT json FROM requests WHERE started>=? AND started<?'+scope+' AND NOT EXISTS (SELECT 1 FROM dashboard_archives a WHERE a.request_id=requests.id) ORDER BY started,rowid')
        .all(start,end,...(path?[path]:[])).map(decode)
    }
    const roles=usageRoles(rows).map(role=>{
      const own=rows.filter(r=>r.role===role),sum=key=>own.reduce((n,r)=>n+(Number.isFinite(r.usage?.[key])?r.usage[key]:0),0)
      const input=sum('inputTokens')+sum('cacheReadTokens')+sum('cacheWriteTokens'),output=sum('outputTokens')
      return {role,requests:own.length,inputTokens:input,outputTokens:output,tokens:input+output,knownUsage:own.filter(r=>r.usage).length,failed:own.filter(r=>r.status==='failed').length,pending:own.filter(r=>r.status==='pending').length}
    })
    const totalTokens=roles.reduce((n,r)=>n+r.tokens,0)
    for(const row of roles){row.requestShare=rows.length?row.requests/rows.length:0;row.tokenShare=totalTokens?row.tokens/totalTokens:0}
    return {monitoring:{...summarizeRequests(rows),...period?{timeline:requestTimeline(rows,period,buckets,clock)}:{}},roles,requests:rows.length,tokens:totalTokens,unknownUsage:rows.filter(r=>!r.usage).length,
      budget:{id:this.budgetId,mode:this.requestLimit===null?'usage':'limited',limit:this.requestLimit,used:this.db.prepare('SELECT count(*) AS n FROM requests WHERE budget=?').get(this.budgetId).n,closed:this.requestLimit!==null&&!!this.db.prepare('SELECT 1 FROM closures WHERE id=?').get(this.budgetId)},
      tasks:this.tasks().filter(t=>(!path||t.path===path)&&t.created_at>=start&&t.created_at<end).map(({id,role,status,created_at,updated_at,child,owner,objective,artifact,error})=>({id,role,status,created_at,updated_at,child,owner,objective,summary:artifact?.summary,error})).slice(-100)}
  }
}

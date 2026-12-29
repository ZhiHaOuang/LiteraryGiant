import {fingerprint} from './contracts.js'
import {bookId,initialized,sourceCheck} from './storage.js'
import {chapterOrder,characterNameIndex,sourcePositions} from './service.js'

const version='lg.storydata.retired-beliefs.v1',limit=3
const invalid=()=>{throw Error('请刷新后重新核对撤下记录')}

// An explicit, independently accepted retirement is not the same as an
// absent, edited or suspended value. Join the adjacent committed versions
// by holder and module, then find this exact key in the earlier snapshot.
// The closing proof uses the new citation numbering, never the old one.
const exits=`SELECT r.id,r.revision,r.item AS closed,p.item AS prior,op.key AS slot
 FROM lg_outline_revisions r
 JOIN lg_outline_heads h ON h.id=r.id AND h.module=r.module AND h.revision>=r.revision
 JOIN lg_outline_revisions p ON p.id=r.id AND p.module=r.module AND p.revision=r.revision-1
 JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer
 JOIN lg_outline_changes b ON b.token=p.token AND b.status='committed' AND b.actor<>b.reviewer
 JOIN json_each(r.item,'$.operations') op
 WHERE r.module='core@2.state' AND r.section='people' AND p.section='people'
   AND instr(r.item,'"retire"')>0 AND json_extract(op.value,'$.op')='retire'
   AND EXISTS(SELECT 1 FROM lg_outline_item_reviews a
     WHERE a.token=r.token AND a.id=r.id AND a.module=r.module AND a.decision='approved'
       AND a.item_key=json_extract(op.value,'$.key'))
   AND EXISTS(SELECT 1 FROM json_each(p.item,'$.entries') e
     WHERE json_extract(e.value,'$.key')=json_extract(op.value,'$.key')
       AND json_extract(e.value,'$.facet')='knowledge' AND json_extract(e.value,'$.suspended') IS NULL)`

// Author inspection only. No prompt, Main, chapter counts or active-item
// history receives these rows, review comments or rejected alternatives.
export function retiredBeliefs(books,path,options={}){
  const {id,revision,offset=0,edition}=options??{}
  if(!options||typeof options!=='object'||Array.isArray(options)||
    Object.keys(options).some(key=>!['id','revision','offset','edition'].includes(key))||
    !Number.isSafeInteger(offset)||offset<0||offset%limit!==0||offset&&!edition||
    (id===undefined?revision!==undefined:typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)||
      !Number.isSafeInteger(revision)||revision<1))invalid()
  return books.readState(path,db=>{
    if(!initialized(db)||!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_item_reviews'").get()){
      if(id||offset||edition!==undefined)invalid()
      return {version,offset,limit,more:false,items:[]}
    }
    const filter=id?' AND id=?':'',args=id?[id]:[]
    const heads=db.prepare("SELECT id,revision FROM lg_outline_heads WHERE module='core@2.state'"+filter+' ORDER BY id').all(...args)
    const stamp=fingerprint([bookId(db),id??null,heads])
    if(id&&heads[0]?.revision!==revision||edition!==undefined&&edition!==stamp)invalid()
    const rows=db.prepare(exits+(id?' AND r.id=?':'')+' ORDER BY r.rowid DESC,op.key LIMIT ? OFFSET ?')
      .all(...args,limit+1,offset)
    if(offset&&!rows.length)invalid()
    const check=sourceCheck(db,{manuscript:true})
    let order,conflicts
    function quotes(item,refs){
      if(!Array.isArray(refs)||!refs.length)return
      const evidence=refs.map(n=>Number.isSafeInteger(n)&&n>0&&item.evidence?.[n-1])
      order??=chapterOrder(db)
      if(!evidence.every(e=>e&&check(e)&&order.has(e.document_id)))return
      return evidence.map(e=>({...sourcePositions(order,[e])[0],quote:e.quote}))
    }
    const items=rows.slice(0,limit).map(row=>{
      const prior=JSON.parse(row.prior),closed=JSON.parse(row.closed),rev=row.revision
      if(![prior,closed].every((s,i)=>s.id===row.id&&s.module==='core@2.state'&&s.section==='people'&&
        s.expected_revision===rev-2+i&&s.title===closed.title))invalid()
      const op=closed.operations[row.slot],entry=prior.entries.find(e=>e.key===op.key)
      if(op.op!=='retire'||closed.entries.some(e=>e.key===op.key)||entry?.facet!=='knowledge'||entry.suspended)invalid()
      const result={title:closed.title,revision:rev}
      const original=quotes(prior,entry.sources),withdrawal=quotes(closed,op.sources)
      if(!original||!withdrawal)return {...result,status:'stale'}
      const {topic,target,conclusion,stance,method}=entry.structured
      if(!entry.target_id)conflicts??=characterNameIndex(db).conflicts
      const ambiguous=!entry.target_id&&conflicts.has(target.normalize('NFKC').trim())
      return {...result,status:'verified',value:{topic,target,conclusion,stance,method},
        ...ambiguous&&{targetAmbiguous:true},original,withdrawal}
    })
    return {version,offset,limit,more:rows.length>limit,edition:stamp,items}
  })
}

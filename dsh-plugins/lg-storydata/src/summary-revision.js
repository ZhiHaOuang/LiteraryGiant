import {orderedPayoff,domainFor} from './narrative-items.js'
import {fingerprint} from './contracts.js'
import {chapterOrder,summarySources,sourcePositions} from './service.js'
import {initialized,sourceCheck} from './storage.js'

// The author can compare a displayed summary with its immediate predecessor.
// Never let a page request select an older pair, a candidate or a different module.
const version='lg.storydata.summary-change.v1'
const unavailable=()=>{throw Error('当前档案或依据已变化，请刷新后再核对')}

function delta(before,after){
  const old=new Set(before.map(fingerprint)),now=new Set(after.map(fingerprint))
  const kept=[...old].filter(key=>now.has(key)).length
  return {kept,added:now.size-kept,removed:old.size-kept}
}

export function summaryChange(books,path,options){
  const {id,section,revision,module='core@1.summary'}=options??{}
  if(!['plot','world'].includes(section)||typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)||
    !Number.isSafeInteger(revision)||revision<2||Object.keys(options).some(k=>!['id','section','revision','module'].includes(k))||
    Object.hasOwn(options,'module')&&!domainFor(section,module))
    throw Error('摘要版本参数无效')
  return books.readState(path,db=>{
    if(!initialized(db))unavailable()
    const rows=db.prepare(`SELECT r.revision,r.item FROM lg_outline_heads h
      JOIN lg_outline_revisions r ON h.id=r.id AND h.module=r.module AND r.revision IN (h.revision,h.revision-1)
      JOIN lg_outline_changes c ON r.token=c.token AND c.status='committed' AND c.actor<>c.reviewer
      WHERE h.id=? AND h.module=? AND h.revision=? AND r.section=? ORDER BY r.revision DESC`)
      .all(id,module,revision,section)
    if(rows.length!==2)unavailable()
    const [now,old]=rows.map((row,i)=>{
      const item=JSON.parse(row.item)
      if(row.revision!==revision-i||item.expected_revision!==row.revision-1||
         item.section!==section||item.id!==id||item.module!==module||!item.evidence?.length)unavailable()
      return item
    })
    const check=sourceCheck(db,{manuscript:true}),order=chapterOrder(db)
    const valid=item=>item.evidence.every(e=>check(e)&&order.has(e.document_id))&&
      orderedPayoff(item,n=>sourcePositions(order,[item.evidence[n-1]])?.[0])
    if(!valid(now)||old.title!==now.title)unavailable()
    // A historical source can have been edited, withdrawn or superseded
    // by a chapter. In that case show neither the old text nor its numbers.
    if(!valid(old))return {version,revision,previousUnavailable:true}
    const sources={}
    const describe=(item,number)=>{
      const row={id,section,revision:number}
      summarySources(db,sources,row,order,item.evidence,item)
      const {sourceVoice,plotCheck,sourcePositions}=row
      return {text:item.text,basis:item.basis,sourcePositions,...row.fact&&{fact:row.fact},...sourceVoice&&{sourceVoice},...plotCheck&&{plotCheck}}
    }
    return {version,revision,current:describe(now,revision),previous:describe(old,revision-1),
      evidence:delta(old.evidence,now.evidence),links:delta(old.links,now.links)}
  })
}

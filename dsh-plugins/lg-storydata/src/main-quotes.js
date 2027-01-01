import {isNarrative,orderedPayoff} from './narrative-items.js'
import {skillUses} from './item-changes.js'
import {skillSnapshots,skillUseGroups} from './skill-use-history.js'
import {chapterOrder,sourcePositions,summarySources} from './service.js'
import {heads,initialized,sourceCheck} from './storage.js'

const limit=4
const stale=()=>{throw Error('当前事项或依据已变更，请刷新后核对')}
const byPosition=(a,b)=>a.chapter-b.chapter||(a.scene??0)-(b.scene??0)||
  (a.sceneParagraph??a.paragraph)-(b.sceneParagraph??b.paragraph)

// This opt-in is only for a partially stale skill in the author's two
// detail views. A surviving sentence cannot substantiate an incomplete
// field. Do not expose free-standing support or accept requested fields.
function verifiedMembers(db,item,entry,fields,uses,valid){
  const complete=ns=>ns.length&&ns.every(n=>valid.has(n))
  if(!complete(fields.name??[])||entry.sources.every(n=>valid.has(n)))stale()
  const selected=Object.fromEntries(Object.entries(fields).filter(([key,ns])=>
    Object.hasOwn(entry.structured,key)&&complete(ns)))
  if(fields.uses&&!selected.uses){
    const number=item.expected_revision+1
    const read=skillSnapshots(db,{id:item.id,module:item.module,revision:number},item)
    const groups=skillUseGroups(entry,number,read)??[]
    const refs=[...uses,...groups].flatMap(row=>complete(row.sources)?row.sources:[])
    if(refs.length)selected.uses=refs
  }
  return selected
}

// This author-only read does not accept a document, paragraph, or quoted text.
// Only the committed head chooses the excerpts. Never return neighboring prose.
export function mainQuotes(books,path,options){
  const {id,module,section,key,revision,offset=0}=options??{}
  const people=section==='people'
  const kind=module==='core@2.ability'?'skill':module==='core@2.state'?'knowledge':module==='core@2.relation'?'bond':null
  const supported=people?kind&&typeof key==='string'&&key.length>0&&key.length<=120:
    (section==='plot'||section==='world')&&isNarrative(section,module)&&key===undefined
  const partial=Object.hasOwn(options??{},'scope')
  if(!supported||partial&&(kind!=='skill'||options.scope!=='verified-members')||typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)||
    !Number.isSafeInteger(revision)||revision<1||!Number.isSafeInteger(offset)||offset<0||
    Object.keys(options).some(k=>!['id','section','module','revision','key','offset','scope'].includes(k)))
    throw Error('原引核对参数无效')
  return books.readState(path,db=>{
    const head=initialized(db)&&db.prepare('SELECT r.item'+heads+
      "JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer "+
      'WHERE h.id=? AND h.module=? AND h.revision=? AND r.section=?').get(id,module,revision,section)
    const item=head&&JSON.parse(head.item)
    if(!item||item.id!==id||item.module!==module||item.section!==section||item.expected_revision!==revision-1)stale()
    const entry=people&&item.entries?.find(e=>e.key===key&&e.facet===kind)
    if(people&&(!entry||entry.suspended))stale()
    const all=people?entry.sources:item.evidence.map((_,i)=>i+1)
    const check=sourceCheck(db,{manuscript:true}),order=chapterOrder(db)
    const valid=new Set(all.filter(n=>{
      const e=item.evidence[n-1]
      return e&&check(e)&&order.has(e.document_id)
    }))
    if(!partial&&!all.every(n=>valid.has(n))||!orderedPayoff(item,n=>sourcePositions(order,[item.evidence[n-1]])?.[0]))stale()
    const meta=entry&&item.entryMeta?.find(m=>m.key===key)
    const uses=skillUses(entry,meta).filter(row=>row.sources.every(n=>valid.has(n)))
    const fields=partial?verifiedMembers(db,item,entry,meta?.fields??{},uses,valid):meta?.fields??{}
    const refs=partial?[...new Set(Object.values(fields).flat())]:all
    if(offset>=refs.length)stale()
    const roles=people?undefined:summarySources(db,{},{id,section,revision},order,item.evidence,item)
    // Different quotes in one paragraph can have different roles. Locate
    // them separately even though the normal position summary merges them.
    const rows=refs.map(n=>{
      const e=item.evidence[n-1]
      const [point]=sourcePositions(order,[e],{roles})
      const members=kind==='skill'||kind==='bond'?Object.entries(fields).flatMap(([field,indexes])=>
        Object.hasOwn(entry.structured,field)&&indexes.includes(n)?[field]:[]):[]
      const labels=members.includes('uses')?uses.filter(row=>row.sources.includes(n)).map(row=>row.label):[]
      return {...point,quote:e.quote,...members.length&&{members},...labels.length&&{uses:labels}}
    }).sort(byPosition)
    return {version:'lg.storydata.main-quotes.v1',...partial&&{scope:options.scope},items:rows.slice(offset,offset+limit),offset,limit,total:rows.length}
  })
}

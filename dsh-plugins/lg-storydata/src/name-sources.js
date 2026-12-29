import {fingerprint} from './contracts.js'
import {characterNameIndex,chapterOrder,comparePosition,sourcePositions} from './service.js'
import {extractedHeads,hasExtraction} from './extraction-index.js'
import {bookId,heads,initialized,sourceCheck} from './storage.js'

// Resolve all matches from one reviewed belief. Never accept a client name
// or an extraction ID, and never expose aliases from the character index.
function readNames(books,path,options,present){
  const {id,key,revision}=options??{}
  if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(id)||
    typeof key!=='string'||!key||key.length>120||!Number.isSafeInteger(revision)||revision<1||
    Object.keys(options).length!==3)throw Error('同名核对参数无效')
  return books.readState(path,db=>{
    const row=initialized(db)&&db.prepare('SELECT r.item'+heads+
      "JOIN lg_outline_changes c ON c.token=r.token AND c.status='committed' AND c.actor<>c.reviewer "+
      "WHERE h.id=? AND h.module='core@2.state' AND h.revision=? AND r.section='people'").get(id,revision)
    const state=row&&JSON.parse(row.item)
    const entry=state&&state.entries.find(e=>e.key===key)
    const check=sourceCheck(db,{manuscript:true})
    if(!entry||entry.facet!=='knowledge'||entry.target_id||entry.suspended||
      typeof entry.structured?.target!=='string'||!entry.sources.length||
      !entry.sources.every(n=>state.evidence[n-1]&&check(state.evidence[n-1])))
      throw Error('认知事项已变化，请刷新后核对')
    const name=entry.structured.target.normalize('NFKC').trim()
    const {matches}=characterNameIndex(db,name)
    if(matches.size<2)throw Error('同名资料已变化，请刷新后核对')
    // Avoid turning a partial list into a false match. Profile-only names,
    // overlapping aliases and obsolete sources remain unresolved.
    if(!hasExtraction(db))return present([])
    const order=chapterOrder(db),items=[]
    const records=db.prepare('SELECT r.id,r.head,v.digest,v.payload_json'+extractedHeads+
      "WHERE r.branch='main' AND r.type='entity' AND v.record_id=r.id AND v.approval IN ('candidate','confirmed') "+
      'AND (r.confirmed_head IS NULL OR r.confirmed_head=r.head) '+
      'AND r.id IN (SELECT value FROM json_each(?)) ORDER BY r.id')
    for(const row of records.iterate(JSON.stringify([...matches]))){
      const record=JSON.parse(row.payload_json)
      if(record.id!==row.id||record.type!=='entity'||record.payload.entity_kind!=='character'||
        fingerprint(record)!==row.digest||!record.evidence?.length||
        record.payload.name.normalize('NFKC').trim()!==name||!record.evidence.every(e=>e?.quote?.trim()&&check(e)))return present([])
      const positions=sourcePositions(order,record.evidence)
      if(!positions)return present([])
      items.push({positions,evidence:record.evidence,revision:row.head})
    }
    if(items.length!==matches.size)return present([])
    items.sort((a,b)=>comparePosition(a.positions[0],b.positions[0]))
    return present(items,order,name,db)
  })
}

// Keep the original location-only response free of text and record IDs.
export function nameSources(books,path,options){
  return readNames(books,path,options,rows=>({
    version:'lg.storydata.name-sources.v1',items:rows.map(row=>row.positions)
  }))
}

// A separate, explicit author action. The first round gives each extraction
// a turn, preferring a quote containing the spelling before its context.
// Two excerpts from one paragraph are still distinct evidence.
export function nameQuotes(books,path,options){
  const {offset=0,edition:expected,...ref}=options??{}
  const limit=4
  if(!Number.isSafeInteger(offset)||offset<0||offset%limit||offset>0&&!expected)
    throw Error('同名原引页无效')
  return readNames(books,path,ref,(rows,order,name,db)=>{
    if(!rows.length)throw Error('同名依据不完整，请刷新后核对')
    const groups=rows.map(row=>row.positions)
    const edition=fingerprint([bookId(db),ref.id,ref.revision,ref.key,groups,rows.map(r=>r.revision)])
    if(expected!==undefined&&expected!==edition)throw Error('同名依据已变更，请重新打开')
    const ordered=rows.flatMap(({evidence},i)=>evidence.map(e=>({
      ...sourcePositions(order,[e])[0],group:i+1,quote:e.quote,mentioned:e.quote.normalize('NFKC').includes(name)
    })).sort((a,b)=>Number(b.mentioned)-Number(a.mentioned)||comparePosition(a,b))
      .map((item,rank)=>({item,rank}))).sort((a,b)=>a.rank-b.rank)
    const total=ordered.length
    if(offset>=total)throw Error('同名原引页无效')
    return {version:'lg.storydata.name-quotes.v1',edition,groups,total,limit,offset,
      mentions:ordered.filter(r=>r.item.mentioned).length,
      items:ordered.slice(offset,offset+limit).map(r=>r.item)}
  })
}

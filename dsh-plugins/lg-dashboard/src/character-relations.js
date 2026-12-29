import {requestStory} from './story-read.js'
import {characterLabeler,relationProof} from './story-fields.js'

export async function readCharacterRelations(path,id,signal,read=requestStory,through){
 if(through!==undefined&&(!Number.isSafeInteger(through)||through<1))throw Error('人物关系需要有效截止章')
 const records=[]
 let first
 do{
  const options={type:'relation',...through&&{through_chapter:through},...id&&{participant:id},active_only:true,limit:200,offset:records.length}
  const page=await read({action:'story-data',path,options},signal)
  signal.throwIfAborted()
  first??=page
  if(page.book_id!==first.book_id||page.data_revision!==first.data_revision||page.offset!==records.length)
   throw Error('人物关系已变动，请重新读取。')
  records.push(...page.records)
  if(records.length>=page.total)return {records,entities:first.entities,book_id:first.book_id,data_revision:first.data_revision}
  if(!page.records.length)throw Error('人物关系读取不完整。')
 }while(true)
}

// Current dossiers and reviewed bonds may use information from later
// chapters. Use only the identity and relationships from this one read.
export function relationsAtChapter(id,page){
 const who=page.entities.find(e=>e.kind==='character'&&e.id===id)
 if(!who)return null
 const person={id,payload:{name:who.name,aliases:who.aliases??[]}}
 const network=relationNetwork(person,page)
 return {person,network,name:network.identify(id,who.name)}
}

// Build both directions once. Display orientation is independent from the
// recorded direction, including the author of a one-sided reviewed attitude.
export function relationNetwork(person,page,registered,previous,archive=[],directory){
 const entities=new Map(),names=new Map(),edges=new Map()
 const characterRows=new Map()
 for(const r of page?.records??[])if(r.type==='entity'&&r.payload.entity_kind==='character')characterRows.set(r.id,r)
 for(const e of page?.entities??[]){
  const row=characterRows.get(e.id)
  // The paged fallback has IDs but no entity rows. A name alone cannot open a dossier.
  if(e.kind==='character'&&!row)characterRows.set(e.id,null)
  entities.set(e.id,{...e,aliases:row?.payload.aliases??e.aliases,description:row?.payload.description??e.description,
   importance:row?.display?.character_role?.prominence})
 }
 if(directory&&directory.book_id===page?.book_id&&directory.data_revision===page?.data_revision){
  for(const [id,row] of directory.rows){
   if(entities.has(id))continue
   entities.set(id,{id,name:row.payload.name,kind:'character'})
   characterRows.set(id,row)
  }
 }
 const own=person.id
 entities.set(own,{...entities.get(own),id:own,kind:'character',name:person.payload.name,description:person.payload.description,aliases:person.payload.aliases??[]})
 for(const entity of entities.values()){
  if(entity.kind!=='character')continue
  for(const name of new Set([entity.name,...entity.aliases??[]])){
   names.set(name,names.has(name)&&names.get(name)!==entity.id?null:entity.id)
  }
 }
 const identify=characterLabeler(entities.values())
 for(const e of entities.values())if(e.kind==='character')e.name=identify(e.id,e.name)
 function add(origin,target,note){
  if(origin.id===target.id||!origin.name||!target.name)return
  if(!edges.has(origin.id))edges.set(origin.id,new Map())
  const at=edges.get(origin.id)
  if(!at.has(target.id))at.set(target.id,{id:target.id,name:target.name,description:target.description,origin,indirect:origin.id!==own,importance:target.importance,
   key:JSON.stringify([origin.id,target.id]),notes:[]})
  at.get(target.id).notes.push(note)
 }
 function connect(a,b,note){
  if(a?.kind!=='character'||b?.kind!=='character')return
  add(a,b,note)
  const direction=({in:'out',out:'in'})[note.direction]??note.direction
  add(b,a,{...note,direction,incoming:true})
 }
 const legacy=previous?.groups.find(g=>g.module==='core@1.relationships')
 let ambiguous=0,stale=false,paused=false
 function reviewed(item,incoming=false){
  if(!item)return
  const ownItem=!incoming&&item.id===own
  const author=entities.get(item.id)??(incoming?{id:item.id,name:item.title,kind:'character'}:null)
  if(!author)return
  for(const entry of item.entries){
   const typed=entry.structured
   if(typed&&entry.facet!=='bond')continue
   if(entry.suspended){
    if(ownItem)paused=true
    continue
   }
   const status=item.entryProof?.[entry.key]?.freshness??entry.freshness??item.freshness
   if(status!=='current'){
    if(ownItem&&status==='stale')stale=true
    continue
   }
   const name=typed?.target??entry.target
   const matched=!entry.target_id&&entry.resolved_target_id
   if(!entry.target_id&&(entry.target_ambiguous||names.get(name)===null||matched&&names.has(name)&&names.get(name)!==matched)){
    // Only the owner has a known relationship. Neither possible recipient
    // should see a hint about a bond that may belong to somebody else.
    if(ownItem)ambiguous++
    continue
   }
   if(incoming&&!entry.target_id&&names.has(name)&&names.get(name)!==own)continue
   if(incoming&&matched&&matched!==own)continue
   const id=incoming?own:entry.target_id??entry.resolved_target_id??names.get(name)
   // An ambiguous name never joins two nodes. Unresolved text can be shown
   // on its own dossier but must not become a bridge to another person.
   if(!id&&(!name||names.has(name)||item.id!==own))continue
   if(!incoming&&id===own)continue
   const target=entities.get(id)??(item.id===own?{id:id??'name/'+name,name,kind:'character'}:null)
   // Use the registering dossier on both sides. Incoming links and the
   // reverse graph may have a different viewer and no local relation row.
   const main=typed&&item.module==='core@2.relation'&&Number.isSafeInteger(item.revision)&&item.revision>0?
    {id:item.id,title:author.name,section:'people',module:item.module,revision:item.revision,
     facet:'bond',key:entry.key,structured:typed,freshness:status}:undefined
   connect(author,target,{key:JSON.stringify([item.id,item.module,entry.key]),main,...matched&&{matchedName:name},
    kind:typed?.kind??legacy?.facets.find(f=>f.id===entry.facet)?.label??'关系',
    detail:typed?[typed.attitude,typed.scope].filter(Boolean).join(' · '):entry.value,
    scope:entry.scope,status:'已审查',direction:({incoming:'in',outgoing:'out',mutual:'mutual'})[entry.direction]??'',bond:typed})
  }
 }
 reviewed(registered?.items.find(i=>i.module==='core@2.relation')??legacy?.item)
 for(const item of registered?.incomingRelations??[])reviewed(item,true)
 for(const item of archive)if(item.id!==own)reviewed(item)
 // Keep reviewed bonds first. A later mention does not supersede an earlier
 // relationship. Within a chapter preserve the order of the source reader.
 const observations=(page?.records??[]).filter(r=>(!r.type||r.type==='relation')&&
  ['confirmed','candidate'].includes(r.approval)&&r.freshness==='current'&&!r.related_changed.length)
 const chapter=r=>r.display?.source?.chapter??Number.MAX_SAFE_INTEGER
 for(const r of observations.sort((a,b)=>chapter(a)-chapter(b))){
  const p=r.payload
  connect(entities.get(p.subject),entities.get(p.object),{key:JSON.stringify([r.id,r.revision]),kind:p.relation,
   detail:p.description,scope:r.display?.source?.chapter_title,proof:relationProof(r,page,directory),
   status:r.approval==='confirmed'?'已确认':'候选',direction:'out'})
 }
 const direct=edges.get(own)??new Map()
 const peers=[...direct.values()].sort((a,b)=>b.notes.length-a.notes.length||a.name.localeCompare(b.name,'zh-CN',{numeric:true})||a.id.localeCompare(b.id))
 const notice=[ambiguous&&`${ambiguous} 条已审关系涉及同名人物，待确认对象。`,
  stale&&'部分关系的来源已变更，待复核。',paused&&'已暂停的关系未显示。'].filter(Boolean).join('')
 return {own,edges,direct,peers,characters:characterRows,identify,notice}
}

export function characterNeighbors(...args){return relationNetwork(...args).peers}

// A new Main alias can invalidate links without changing the extracted records.
// Only combine responses from the same StoryPages context, including its directory.
export function relationView(pages,dossier,timeline,archive){
 const current=dossier.pages===pages
 const data=current&&timeline?.pages===pages?timeline?.value:null
 const bonds=archive?.pages===pages?archive?.value:null
 const graph=relationNetwork(dossier.person,data,current?dossier.registered:null,current?dossier.previous:null,
  data&&bonds?.book_id===data.book_id?bonds?.items:[],pages?.directory)
 return {...graph,loading:!data}
}

// A reviewed attitude belongs to the author of that dossier, even when viewed in reverse.
export function relationFields(own,peer,note=peer.notes[0]){
 const indirect=peer.indirect
 if(indirect)own=peer.origin.name
 const {kind,bond,incoming,direction,detail,scope,status}=note
 const pair=direction==='in'?[peer.name,own]:[own,peer.name]
 return [
  ...(indirect?[['人物',own]]:[]),['对象',peer.name],['关系',kind],
  ['方向',direction&&pair.join(direction==='mutual'?' ↔ ':' → ')],
  ...(bond?[[indirect?(incoming?peer.name:own)+'的态度':incoming?'对方的态度':'本人的态度',bond.attitude],['适用情境',bond.scope],['约束',bond.obligation]]:[['关系说明',detail]]),
  ['按称谓匹配',note.matchedName],['来源',[scope,status].filter(Boolean).join(' · ')],
 ].filter(([,value])=>value)
}

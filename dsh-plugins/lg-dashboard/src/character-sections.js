import { postJSON } from '../../shared/client-api.js'
import {baseRegistration,beliefTopic,moduleFor} from '../../lg-storydata/src/registration.js'
import legacyGroups from '../../lg-storydata/src/character-core.json' with {type:'json'}

const icons={profile:'person',ability:'tool',personality:'data',state:'gauge',experience:'clock',relation:'agent'}

export function characterAreas(catalog=baseRegistration){
 return ['inner','outer'].flatMap(band=>catalog.categories.filter(c=>c.band===band)).map((c,colorIndex)=>({
  ...c,colorIndex,icon:icons[c.id]??'data',description:c.fields.map(f=>f.label).join('、')
 }))
}

// Earlier books have reviewed prose per facet. Keep its scope and wording, including when
// an older facet covered more than one modern field (e.g. location and freedom of movement).
const previousSections={
 profile:{identity:{name:'names',background:'identity','identity-layer':'identity',appearance:'appearance'}},
 ability:{abilities:'skill'},personality:{personality:'trait'},
 state:{goals:'goal',situation:{condition:'condition',pressure:'pressure',resources:'resource'}},
 experience:{milestones:'event'},relation:{relationships:'bond'}
}

// A failed read is not proof that a newer module is absent. Only a known
// legacy-only category may supply active values while Main is unavailable.
export function dossierSources(id,directory,registered,previous){
 const modules=directory?.modules.get(id)
 const matches=v=>v.id===id&&(!directory||v.book_id===directory.book_id)
 const mismatch={error:'人物登记已变化，请重新读取。'}
 if(registered.value&&(!matches(registered.value)||modules?.some(m=>m.startsWith('core@2.')&&
  !registered.value.items.some(i=>i.module===m))))registered=mismatch
 if(previous.value&&!matches(previous.value))previous=mismatch
 if(!registered.value&&previous.value){
  const groups=previous.value.groups.filter(group=>{
   if(!group.item||group.module==='core@1.knowledge')return true
   const area=Object.keys(previousSections).find(key=>Object.hasOwn(previousSections[key],group.module.slice('core@1.'.length)))
   return area&&modules?.includes(group.module)&&!modules.includes(moduleFor(area))
  })
  previous={...previous,value:{...previous.value,groups}}
 }
 return {registered,previous}
}

export const hasCharacterSummary=modules=>modules?.some(m=>m==='core@1.summary'||!m.startsWith('core@'))

// An independently reviewed entry can remain current after a sibling's source changes.
export function entryView(item,entry){
 const proof=item.entryProof?.[entry.key]
 const stale=(proof?.freshness??item.freshness)==='stale'
 const warning=[entry.suspended&&'暂停 · '+entry.suspended,stale&&'来源已变化，待复核',
  !stale&&!entry.suspended&&proof?.reviewPending&&'独审待核'].filter(Boolean).join(' · ')
 return {warning,proof:stale?undefined:proof,current:warning?undefined:entry.structured}
}

// Persist the visible chapter's identity while reading. An archived or
// missing anchor must not silently switch the panel back to the whole book.
export function extractionThrough(chapterIds,selected){
 if(!selected)return ''
 const index=chapterIds?.findIndex(id=>String(id)===selected)??-1
 return index<0?null:String(index+1)
}

export function stateCaption(page){
 const item=page?.items?.find(i=>i.module==='core@2.state')
 if(!item)return 'Main'
 const pending=item.entries.filter(e=>!e.suspended&&entryView(item,e).warning).length
 if(pending)return 'Main · '+pending+' 项待核'
 return item.entries.some(e=>e.suspended)?'Main · 有暂停':'Main · 已审'
}

export function registeredName(registered){
 const item=registered?.items.find(i=>i.module==='core@2.profile')
 const entry=item?.entries.find(e=>e.facet==='names')
 return entry&&entryView(item,entry).current?.primary
}

export function profileView(person,modules,current){
 const summary=hasCharacterSummary(modules)
 const populated=current?.entries.length>0
 // A reviewed clearing still supersedes the older extraction.
 const extracted=!person.mainOnly&&(!current||populated&&current.freshness==='stale')
 const intro=populated&&current.freshness!=='stale'?current.text:null
 return {summary,extracted,intro,empty:!summary&&!extracted&&!populated}
}

export function characterLanding(modules){
 if(!modules||hasCharacterSummary(modules))return 'profile'
 return characterAreas().find(c=>modules.includes(moduleFor(c.id))||
  Object.keys(previousSections[c.id]??{}).some(m=>modules.includes('core@1.'+m)))?.id??
  (modules.includes('core@1.knowledge')?'state':'profile')
}

export function characterSection(category,registered,previous){
 const current=registered?.items.find(item=>item.module===moduleFor(category.id))
 const fields=new Map(category.fields.map(field=>[field.id,{...field,rows:[]}]))
 let reviewed=Boolean(current)
 if(current){
  for(const entry of current.entries)fields.get(entry.facet)?.rows.push({item:current,entry})
 }else{
  const modules=previousSections[category.id]??{}
  for(const group of previous?.groups??[]){
   const mapping=modules[group.module.replace('core@1.','')]
   if(!mapping||!group.item)continue
   reviewed=true
   for(const entry of group.item.entries){
    const facet=group.facets.find(f=>f.id===entry.facet)?.label??entry.facet
    const id=(typeof mapping==='string'?mapping:mapping[entry.facet])??group.module+'/'+entry.facet
    if(!fields.has(id))fields.set(id,{id,label:facet,rows:[]})
    fields.get(id).rows.push({item:group.item,entry,facet})
   }
  }
 }
 const visible=[...fields.values()].filter(f=>f.rows.length)
 // Adding a custom ability field must not merge the citations for a skill's
 // level, performance, uses and limits into one list of chapters.
 const primary=category.fields.length===1?visible[0]:visible.find(f=>category.id==='ability'&&f.id==='skill')
 return {current,reviewed,fields:visible,direct:current&&primary?.shape?.members?primary:null}
}

export function previousKnowledge(previous){
 const group=previous?.groups.find(g=>g.module==='core@1.knowledge')
 return (group?.item?.entries??[]).map(entry=>({item:group.item,entry,facet:group.facets.find(f=>f.id===entry.facet)?.label}))
}

// A shared alias can still collide after the directory has disambiguated real
// names. Number only the targets in this view, never pull in other aliases.
export function beliefLabels(rows,identify){
 const labels=new Map(),groups=new Map()
 for(const {entry} of rows){
  const target=entry.structured?.target
  if(!target)continue
  const text=identify?.(entry.target_id,target)??target
  const label=entry.target_ambiguous&&!entry.target_id&&text===target?target+'（同名待辨）':text
  const name=label.normalize('NFKC').trim()
  labels.set(entry,label)
  if(!groups.has(name))groups.set(name,[])
  groups.get(name).push(entry)
 }
 for(const entries of groups.values()){
  const ids=new Set(entries.map(e=>e.target_id??null))
  if(ids.size<2)continue
  const order=new Map([...ids].filter(Boolean).sort().map((id,i)=>[id,i+1]))
  for(const entry of entries){
   const hint=entry.target_id?'对象 '+order.get(entry.target_id):'同名待辨'
   labels.set(entry,entry.structured.target+'（'+hint+'）')
  }
 }
 return labels
}

// A module summary may predate an independently reviewed change to one of its entries.
function stateText(fields){
 const value=v=>Array.isArray(v)?v.join('、'):String(v??'未知')
 const labels=beliefLabels(fields.filter(f=>f.kind==='belief').flatMap(f=>f.rows))
 return fields.flatMap(field=>field.rows.map(({item,entry})=>{
  const v=entry.structured
  if(v&&field.kind==='belief'){
   const {warning}=entryView(item,entry)
   return [field.label,labels.get(entry),beliefTopic(v),warning||[v.method,v.stance,v.conclusion].join(' · ')].join(' · ')
  }
  const detail=v&&field.shape?.members?field.shape.members.filter(m=>Object.hasOwn(v,m.id))
   .map(m=>m.label+' '+value(v[m.id])).join(' · '):value(v)
  return [field.label,entry.suspended&&'已暂停',detail].filter(Boolean).join(' · ')
 })).join(' / ')
}

// This projection is local to the person reached from an outline link. Never compare
// revision numbers across modules, or treat the absence of a module on one page as a clear.
export async function linkedCharacterPage(page,path,id,signal,read=readDossier){
 if(page.items.some(i=>i.id!==id||i.section!=='people'))throw Error('关联档案与当前人物不匹配')
 const typed=i=>i.module?.startsWith('core@2.')
 const legacy=i=>legacyGroups.find(g=>g.module===i.module)
 const paged=page.total>page.items.length&&page.items.some(i=>legacy(i)&&i.module!=='core@1.knowledge')
 // A current summary does not contain per-entry proofs or unresolved
 // reviews. Hydrate only the person the author followed, once for all fields.
 const details=page.items.some(i=>typed(i)&&i.entries.length&&!i.entryProof)
 const needsDossier=paged||details
 const [catalog,registered]=await Promise.all([
  page.items.some(typed)?read('registration',undefined,undefined,signal):baseRegistration,
  needsDossier?read('registeredCharacter',path,details?{id,sourceDetails:true}:{id},signal):page
 ])
 if(needsDossier&&(registered.book_id!==page.book_id||registered.id!==id||page.items.some(i=>typed(i)&&
  !registered.items.some(r=>r.id===id&&r.section==='people'&&r.module===i.module&&r.revision===i.revision&&r.freshness===i.freshness))))throw Error('关联人物档案已变化，请重试')
 const areas=characterAreas(catalog)
 return {...page,items:page.items.map(item=>{
  const old=legacy(item)
  if(old){
   const category=areas.find(c=>Object.hasOwn(previousSections[c.id]??{},old.module.slice('core@1.'.length)))
   const label=old.module==='core@1.knowledge'?'旧版人物认知 · 历史参考':
    '旧版'+old.label+(category&&characterSection(category,registered).current?' · 已替代':'')
   return {...item,title:item.title+' · '+label}
  }
  const category=areas.find(c=>moduleFor(c.id)===item.module)
  if(!category)return item
  const {fields,direct}=characterSection(category,registered)
  const text=!item.entries.length?'尚无'+category.label+'登记。':!fields.length?'当前目录无法识别这组登记字段。':
   category.id==='state'?stateText(fields):item.text
  const detail=fields.length?{fields,direct,status:category.id==='state'?stateCaption(registered):null}:undefined
  return {...item,title:item.title+' · '+category.label,text,detail}
 })}
}

export async function readDossier(action,path,options,signal){
 const res=await postJSON('storydata', {action,path,options}, signal)
 if(res.status===404)throw Error('Story Data 插件未启用')
 const result=await res.json()
 if(!res.ok||!result.ok)throw Error(result.error||'人物资料读取失败')
 const v=result.value
 const entries=item=>Array.isArray(item?.entries)&&Array.isArray(item.related)&&item.entries.every(e=>typeof e?.key==='string'&&typeof e.facet==='string')
 const valid=action==='registration'?v?.version==='lg.storydata.registration.v2'&&Array.isArray(v.categories)&&v.categories.length>0&&v.categories.every(c=>Array.isArray(c.fields)&&['inner','outer'].includes(c.band)):
  action==='registeredCharacter'?v?.version==='lg.storydata.character.v2'&&v.id===options.id&&Array.isArray(v.items)&&v.items.every(i=>entries(i)&&i.id===v.id&&i.entries.every(e=>Object.hasOwn(e,'structured')))
   &&(v.incomingRelations===undefined||Array.isArray(v.incomingRelations)&&v.incomingRelations.every(i=>entries(i)&&i.id!==v.id)):
  action==='character'?v?.api_version==='lg.outline.character.v1'&&v.id===options.id&&Array.isArray(v.groups)&&v.groups.every(g=>Array.isArray(g.facets)&&(g.item===null||entries(g.item)&&g.item.id===v.id)):
  false
 if(!valid)throw Error('人物资料格式与当前版本不匹配')
 return v
}

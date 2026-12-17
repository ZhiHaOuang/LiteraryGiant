import { postJSON } from '../../shared/client-api.js'
import {baseRegistration,moduleFor} from '../../lg-storydata/src/registration.js'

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
 return {current,reviewed,fields:[...fields.values()].filter(f=>f.rows.length)}
}

export function previousKnowledge(previous){
 const group=previous?.groups.find(g=>g.module==='core@1.knowledge')
 return (group?.item?.entries??[]).map(entry=>({item:group.item,entry,facet:group.facets.find(f=>f.id===entry.facet)?.label}))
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

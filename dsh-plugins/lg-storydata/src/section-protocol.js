import catalog from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import {storyFieldLabels} from '../../lg-books/src/story-data/labels.js'
import {plotGroups,environmentGroups,progressGuide,ruleGuide,trackGuides} from './plot-environment-protocol.js'
import {recordGuide} from './protocol-guide.js'
import {recordExamples} from './record-examples.js'
import {checkShape,checkValue,exact,named} from './registration.js'

// Keep the actual record fields available alongside the literary guides.
function recordFields(id,label,types){
  return {id,label,facets:types.map(type=>({
    id:type,recordType:type,label:catalog[type].label,purpose:recordGuide[id][type][0],example:recordExamples[type],
    terms:catalog[type].fields.map(field=>storyFieldLabels[field]??field)
  }))}
}
export const sectionProtocol={
  plot:[...plotGroups,progressGuide,...trackGuides('plot'),recordFields('plot','情节资料字段',['event','thread','revelation','plan','analysis','requirement'])],
  world:[...environmentGroups,ruleGuide,...trackGuides('world'),recordFields('world','环境资料字段',['world_rule','entity','scene'])]
}

export const protocolDomains={people:'人物',plot:'情节',world:'环境'}

export function protocolGroups(catalog,section){
  if(section==='people'){
    const groups=catalog.categories
    return [...groups.filter(g=>g.band==='inner'),...groups.filter(g=>g.band==='outer')]
  }
  const additions=catalog.guideAdditions?.[section]
  if(!additions?.length)return sectionProtocol[section]
  const groups=structuredClone(sectionProtocol[section])
  for(const op of additions)appendGuide(groups,op)
  return groups
}

const guideTypes=['add_guide_group','add_guide_facet','add_guide_term']
export const isGuideOperation=op=>guideTypes.includes(op?.type)

function checkTopic(topic){
  // Saved additions from before structured guides have a plain text example.
  const typed=Object.hasOwn(topic,'shape')
  exact(topic,['id','label','purpose','terms','example',...typed?['shape']:[]])
  named(topic)
  checkValue('sentence',topic.purpose)
  checkValue('labels',topic.terms)
  if(typed)checkShape(topic.shape)
  checkValue(typed?topic.shape:'text',topic.example)
}

function appendGuide(groups,op){
  if(op.type==='add_guide_group'){
    exact(op,['type','section','group'])
    const {group}=op
    exact(group,['id','label','facets'])
    named(group)
    const id=op.section+'.'+group.id
    if(groups.length>=32||groups.some(g=>g.id===id||g.label===group.label))throw Error('类别已存在或已满')
    if(!Array.isArray(group.facets)||group.facets.length!==1)throw Error('新类别需要一个示例主题')
    checkTopic(group.facets[0])
    groups.push({...structuredClone(group),id})
    return
  }
  const group=groups.find(g=>g.id===op.group)
  if(group?.reviewed)throw Error('已审 Main 的事项和引文规则由登记协议维护，请另选创作类别')
  if(!group||group.id===op.section)throw Error('请选择可扩展的创作类别；作品资料字段由 Books 定义。')
  if(op.type==='add_guide_facet'){
    exact(op,['type','section','group','facet'])
    checkTopic(op.facet)
    if(group.facets.length>=32||group.facets.some(f=>f.id===op.facet.id||f.label===op.facet.label))throw Error('主题已存在或已满')
    group.facets.push(structuredClone(op.facet))
  }else{
    exact(op,['type','section','group','facet','term'])
    const facet=group.facets.find(f=>f.id===op.facet)
    if(!facet)throw Error('目标主题不存在')
    checkValue('labels',[...facet.terms,op.term])
    facet.terms.push(op.term)
  }
}

// Store only reviewed additions. Built-in examples and the Books field catalog stay at their source.
export function extendGuide(catalog,op){
  if(!isGuideOperation(op)||!['plot','world'].includes(op.section))throw Error('未知创作目录操作')
  appendGuide(structuredClone(protocolGroups(catalog,op.section)),op)
  const next=structuredClone(catalog)
  next.guideAdditions??={}
  const additions=next.guideAdditions[op.section]??=[]
  additions.push(structuredClone(op))
  next.revision++
  return next
}

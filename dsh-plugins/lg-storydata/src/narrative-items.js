import {timeView} from '../../lg-books/src/story-data/report-time.js'
import {tracks,trackFor,narrativeModules} from '../../lg-books/src/story-data/narrative-fields.js'
export {tracks,trackFor}
// Each subject already has a book-local ID. Its summary, milestone and
// attribution must never share a head, a vote or a revision number.
export const progressModule='core@1.event-progress'
export const ruleModule='core@1.rule-attribution'
export const domainModules={'event-progress':['plot'],'rule-attribution':['world'],
  ...Object.fromEntries(tracks.map(t=>[t.module.slice(7),[t.section]]))}
export const domainLabel=module=>module===progressModule?'事件进度':module===ruleModule?'规则归属':trackFor(module)?.label
export const domainFor=(section,module)=>section==='plot'&&module===progressModule||section==='world'&&module===ruleModule||!!section&&trackFor(module)?.section===section
export const isNarrative=(section,module)=>module==='core@1.summary'||domainFor(section,module)
export const narrativeSql=narrativeModules

// Claim and speaker are one-based addresses inside this exact revision.
// They are not chapter numbers, nor public identifiers for an Agent.
export function assessment(item){
  const {module,fact}=item
  if(!fact)return {}
  if(trackFor(module))return {transition:fact}
  if(module===progressModule)return {plotReview:fact}
  if(module===ruleModule){
    const {voice,claim,speaker}=fact
    return {worldOrigin:{voice,claim,...speaker&&{speaker}}}
  }
  return {}
}

export function publicFact(item){
  if(!item.fact)return
  const {claim,speaker,anchor,timing,...value}=item.fact
  return timing?{...value,timing:timeView(timing)}:value
}

// Direct chapter paragraphs and scene paragraphs have no common offset
// in that chapter. Return NaN rather than inventing an order between them.
export function comparePosition(a,b){
  if(a.chapter!==b.chapter)return a.chapter-b.chapter
  if(Boolean(a.scene)!==Boolean(b.scene))return NaN
  if(a.scene)return a.scene-b.scene||a.sceneParagraph-b.sceneParagraph
  return a.paragraph-b.paragraph
}

export function orderedPayoff({module,fact},point){
  if(module!=='core@1.foreshadowing'||!fact?.result)return true
  const start=point(fact.anchor),end=point(fact.claim)
  return !!start&&!!end&&comparePosition(start,end)<0
}

import {categories} from './space-categories.js'

// Keep a group's colour when the catalog is reordered or the view changes.
const palette=Object.fromEntries(categories.map(({key,color})=>[key,color]))
const groupColors=Object.fromEntries([
  ['manuscript','core@1.identity','profile','plot.causality','world.space'],
  ['main','core@1.goals','plot.time','world.material'],
  ['characters','core@1.personality','personality','plot.disclosure','world.society'],
  ['plot','core@1.abilities','ability','plot','world.rules'],
  ['setting','core@1.situation','state','world'],
  ['chats','core@1.knowledge','world.perception'],
  ['archives','core@1.relationships','relation','plot.arcs'],
  ['database','core@1.milestones','experience'],
].flatMap(([swatch,...ids])=>ids.map(id=>[id,palette[swatch]])))

export function colorFor(group,index=0){
  return groupColors[group.id]??categories[index%categories.length].color
}

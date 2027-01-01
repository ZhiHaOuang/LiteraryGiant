// Read definitions only. No book, plugin state, model or persisted catalog.
import {baseRegistration} from '../src/registration.js'
import {sectionProtocol} from '../src/section-protocol.js'
import bookTypes from '../../lg-books/src/story-data/catalog.json' with {type:'json'}
import contract from '../../lg-books/src/story-data/contract.json' with {type:'json'}

const fields=entry=>entry.shape?.members?.flatMap(fields)??[entry]
const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
const people=baseRegistration.categories.map(group=>{
  const slots=group.fields.flatMap(fields)
  return {group:group.label,items:group.fields.length,slots:slots.length,
    optional:slots.filter(s=>s.optional).length,text:slots.filter(s=>s.shape==='text').length}
})
const seen=new Set(),vocabulary=[]
function describe(section){
  const groups=sectionProtocol[section]
  const facets=groups.flatMap(g=>g.facets)
  const records=facets.filter(f=>f.recordType)
  for(const record of records)seen.add(record.recordType)
  const guides=facets.filter(f=>!f.recordType).map(f=>{
    const slots=fields(f),labels=slots.map(s=>s.label),choices=slots.flatMap(s=>s.shape?.choices??[])
    // Match within this example only. Never count a word twice.
    const repeatsLabel=f.terms.filter(t=>labels.includes(t))
    const rest=f.terms.filter(t=>!labels.includes(t))
    const repeatsChoice=rest.filter(t=>choices.includes(t))
    const keep=rest.filter(t=>!choices.includes(t))
    vocabulary.push(...f.terms)
    return {topic:f.label,slots:slots.length,terms:f.terms.length,
      labels:repeatsLabel.length,choices:repeatsChoice.length,keep}
  })
  return {groups:groups.length,topics:guides.length,exampleSlots:sum(guides,'slots'),
    recordTypes:records.length,recordFields:records.flatMap(r=>r.terms).length,
    terms:sum(guides,'terms'),labels:sum(guides,'labels'),choices:sum(guides,'choices'),
    keep:guides.flatMap(g=>g.keep).length,details:guides}
}
const plot=describe('plot'),world=describe('world')
const types=Object.keys(bookTypes),payload=types.flatMap(type=>bookTypes[type].fields)
const uncovered=types.filter(type=>!seen.has(type))
console.log(JSON.stringify({
  people:{groups:people.length,items:sum(people,'items'),slots:sum(people,'slots'),
    optional:sum(people,'optional'),text:sum(people,'text'),details:people},
  plot,world,
  vocabulary:{terms:vocabulary.length,distinct:new Set(vocabulary).size},
  books:{types:types.length,fields:payload.length,distinct:new Set(payload).size,
    required:types.flatMap(t=>contract.$defs[t].required).length,
    outsideGuideTables:uncovered,otherFields:uncovered.flatMap(t=>bookTypes[t].fields).length}
},null,2))

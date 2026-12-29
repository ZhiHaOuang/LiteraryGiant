import assert from 'node:assert/strict'
import test from 'node:test'
import {digest,validateChange} from '../../lg-storydata/src/contracts.js'
import {resolveItems} from '../../lg-storydata/src/item-changes.js'
import {baseRegistration} from '../../lg-storydata/src/registration.js'
import {checkSkillTarget,resolveSkill} from '../src/skill-scope.js'

const target={id:'living:lin',title:'林澈',module:'core@2.ability',skill:'控火'}
const {id,title,module}=target
const create=(key,name)=>({op:'create',key,facet:'skill',structured:{name,performance:'能点燃灯芯。'}})
const update=(key,structured)=>({op:'update',key,structured})
const fire=create('flame','控火'),water=create('rain','控水')

// Use the same revision shape as inspect().changes[0], including compacted
// source offsets and the operations attached to the previous revision.
function apply(before,...ops){
  const expected_revision=before?before.expected_revision+1:0
  const evidence=ops.map((_,i)=>{
    const quote='合成记录 '+expected_revision+'-'+i
    return {document_id:i+1,version_id:expected_revision*10+i+1,sha256:digest(quote),paragraph:1,quote}
  })
  const item={id,title,module,section:'people',text:'林澈的技能',basis:'text',expected_revision,links:[],evidence,
    operations:ops.map((op,i)=>({...op,sources:[i+1]}))}
  validateChange({schema:'lg.outline.change.v1',book_id:'test',beat:'核对能力',changes:[item]})
  return resolveItems(item,before,baseRegistration)
}

test('only one exact skill is reusable; a near name cannot choose or silently create a key',()=>{
  assert.equal(resolveSkill(null,'控火'),null)
  const other=apply(null,water)
  assert.equal(resolveSkill(other,'控火'),null)
  const current=apply(other,fire)
  assert.equal(resolveSkill(current,'控火'),'flame')
  assert.equal(resolveSkill(current,'控水'),'rain')
  for(const skill of ['控火术','火焰控制','控 火','操控火焰','火控','控火能力'])
    assert.throws(()=>resolveSkill(current,skill),/确认/)
  const duplicate=name=>({...current,entries:[...current.entries,{...current.entries[1],key:'torch',structured:{name}}]})
  assert.throws(()=>resolveSkill(duplicate('控火'),'控火'),/确认/)
  assert.throws(()=>resolveSkill(duplicate('控火术'),'控火'),/确认/)
  assert.throws(()=>resolveSkill(apply(null,create('ab','ＡＢ')),'ab'),/确认/)
  assert.throws(()=>resolveSkill(current,' '),/名称/)
})

test('a legitimate skill may be created beside another and changed only with its own stable key',()=>{
  let current=apply(null,water)
  const sequence=[fire,update('flame',{level:'熟练',limit:'需避开雨水。'}),
    update('flame',{limit:null}),{op:'extend',key:'flame',structured:{uses:['照明']}},
    {op:'suspend',key:'flame',reason:'手伤'}, {op:'update',key:'flame',resume:true},
    {op:'support',key:'flame'}, {op:'retire',key:'flame',reason:'失去能力'}]
  for(const op of sequence){
    const next=apply(current,op)
    assert.equal(checkSkillTarget(target,current,next),'flame')
    assert.equal(checkSkillTarget(target,current,next,new Set(['flame'])),'flame')
    current=next
  }
  assert.equal(resolveSkill(current,'控火'),null)
  assert.equal(resolveSkill(current,'控水'),'rain')
})

test('a previous operation is not replayed on a no-change assessment',()=>{
  const before=apply(null,water,fire)
  assert.equal(checkSkillTarget(target,null,null),null)
  assert.equal(checkSkillTarget(target,before,structuredClone(before)),null)
  assert.equal(checkSkillTarget(target,before,apply(before,update('flame',{performance:'能点燃灯芯。'}))),null)
  assert.throws(()=>checkSkillTarget(target,before,before,['rain']))
})

test('identity swaps, renames, unrelated changes and full-module replacements are refused',()=>{
  const before=apply(null,fire,water)
  const next=apply(before,update('flame',{level:'精通'}))
  for(const mismatch of [{id:'other'},{title:'同名异人'},{section:'world'},{module:'core@2.state'}]){
    assert.throws(()=>checkSkillTarget({...target,...mismatch},before,next))
    assert.throws(()=>checkSkillTarget(target,{...before,...mismatch},next))
    assert.throws(()=>checkSkillTarget(target,before,{...next,...mismatch}))
  }
  const unrelated=apply(before,update('rain',{level:'精通'}))
  const renamed=apply(before,update('flame',{name:'控风'}))
  const another=apply(null,water)
  assert.throws(()=>checkSkillTarget(target,another,apply(another,update('rain',{name:'控火'}))))
  assert.throws(()=>checkSkillTarget(target,before,renamed))
  assert.throws(()=>checkSkillTarget(target,before,unrelated))
  assert.throws(()=>checkSkillTarget(target,before,{...next,links:['unrelated']}))
  assert.throws(()=>checkSkillTarget(target,before,{...next,operations:undefined}))
  assert.throws(()=>checkSkillTarget(target,before,{...next,operations:[]}))
  assert.throws(()=>checkSkillTarget(target,before,{...next,entries:next.entries.slice(0,1)}))
  assert.throws(()=>checkSkillTarget(target,before,{...next,entries:[next.entries[0],unrelated.entries[1]]}))
  assert.throws(()=>checkSkillTarget(target,before,{...next,entries:[{...next.entries[0],target_id:'other'},next.entries[1]]}))
})

test('an explicit partial decision may omit rejected operations, never approve another ability',()=>{
  const before=apply(null,fire,water)
  const after=apply(before,update('flame',{level:'初学'}),update('rain',{level:'熟练'}))
  assert.throws(()=>checkSkillTarget(target,before,after))
  assert.throws(()=>checkSkillTarget(target,before,after,new Set(['rain'])))
  assert.throws(()=>checkSkillTarget(target,before,after,['flame','rain']))
  assert.throws(()=>checkSkillTarget(target,before,after,['unknown']))
  assert.equal(checkSkillTarget(target,before,after,['flame']),'flame')
  assert.equal(checkSkillTarget(target,before,after,new Set()),null)
})

test('citation renumbering on a sibling is harmless but substituted proof is not',()=>{
  const before=apply(null,fire,water)
  const after=apply(before,{op:'retire',key:'flame',reason:'失去能力'})
  assert.deepEqual(before.entries[1].sources,[2])
  assert.deepEqual(after.entries[0].sources,[1])
  assert.equal(checkSkillTarget(target,before,after),'flame')
  const forged=structuredClone(after)
  forged.evidence[0].quote='替换的引文'
  assert.throws(()=>checkSkillTarget(target,before,forged))
  const changed=structuredClone(after)
  changed.entryMeta[0].fields.performance=[2]
  assert.throws(()=>checkSkillTarget(target,before,changed))
})

test('reviewing fire cannot swap the sources of two uses of water',()=>{
  const start=apply(null,{...water,structured:{name:'控水',uses:['灌溉']},use_sources:[{label:'灌溉',sources:[1]}]})
  const prior=apply(start,{op:'extend',key:'rain',structured:{uses:['清洗']},use_sources:[{label:'清洗',sources:[1]}]})
  const after=apply(prior,fire)
  assert.equal(checkSkillTarget(target,prior,after),'flame')
  const [a,b]=after.entryMeta.find(m=>m.key==='rain').useSources
  const tmp=a.sources
  a.sources=b.sources
  b.sources=tmp
  assert.throws(()=>checkSkillTarget(target,prior,after))
})

test('a field grant compares the resolved values, sources and operations before commit',()=>{
  const before=apply(apply(null,fire),update('flame',{limit:'仅能点一盏灯。'}))
  const cleared=apply(before,update('flame',{limit:null}))
  const check=(a,b,field='limit')=>checkSkillTarget(target,a,b,['flame'],field)
  assert.equal(check(before,cleared),'flame')
  assert.throws(()=>check(before,cleared,'cost'))
  assert.throws(()=>check(null,apply(null,fire),'performance'))
  for(const op of [update('flame',{limit:null,cost:'耗费精力。'}),{op:'retire',key:'flame',reason:'丧失能力'}])
    assert.throws(()=>check(before,apply(before,op)))
  const changed=structuredClone(cleared)
  changed.entries[0].structured.performance='可以点燃一整排灯芯。'
  assert.throws(()=>check(before,changed))
  const recited=structuredClone(cleared)
  const n=recited.entryMeta[0].fields.performance[0]
  recited.evidence[n-1].quote='更换了未授权项目的引文。'
  assert.throws(()=>check(before,recited))
})

test('check the resolved evidence of a cleared field again at the write boundary',()=>{
  const prior=apply(apply(null,fire),update('flame',{limit:'只能点燃一支'}))
  const after=apply(prior,update('flame',{limit:null}))
  const ref=after.operations[0].sources[0]
  const original=prior.evidence[prior.entryMeta[0].fields.limit[0]-1]
  after.evidence[ref-1]={...original}
  assert.throws(()=>checkSkillTarget(target,prior,after),/旧依据/)
  assert.throws(()=>checkSkillTarget(target,prior,after,['flame'],'limit'),/旧依据/)
})

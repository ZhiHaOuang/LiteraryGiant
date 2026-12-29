import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createOutline} from '../../lg-storydata/src/service.js'
import {prepareSource} from '../src/context.js'
import {priorSummary,proposeSummary} from '../src/outline.js'
import {verifySkillWrite} from '../src/skill-proof.js'

const target={id:'lin',title:'林澈',module:'core@2.ability',skill:'控火'}
const lines=[
  ['林澈刚学会控火，能点亮灯芯。','林澈只能点亮一盏灯。','她须屏气施术。'],
  ['林澈已熟练掌握控火，同时点亮了三盏灯。','她还用火焰烘干了木柴。','每次施术都会过度消耗体力。'],
  ['她还用火焰烧制陶器。','她熟练地同时点亮三盏灯。'],
  ['伤势未愈，暂时无法用火。','痊愈后再度点亮了三盏灯。'],
  ['封印不可逆转，她永远失去了火焰。'],
  ['林澈懂得控水。','有人传言她能使河水倒流。']
]
const at=(chapter,paragraph)=>({chapter,paragraph})
const citation=(chapter,paragraph)=>({...at(chapter,paragraph),quote:lines[chapter-1][paragraph-1]})
const create={op:'create',key:'fire',facet:'skill',sources:[1,2,3],
  structured:{name:'控火',level:'初学',performance:'能点亮灯芯。',condition:'须屏气。',limit:'只能点亮一盏灯。'},
  field_sources:{name:[1],level:[1],performance:[1],condition:[3],limit:[2]}}
const change={op:'update',key:'fire',sources:[1,2,3],
  structured:{performance:'可同时点亮三盏灯。',level:'熟练',limit:null,uses:['烘干木柴'],cost:'消耗体力。'},
  field_sources:{performance:[1],level:[1],limit:[1],uses:[2],cost:[3]}}

function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE project_meta(key TEXT PRIMARY KEY,value TEXT); INSERT INTO project_meta VALUES('project_id','skill-book')")
  db.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,title TEXT,kind TEXT,state TEXT,active_version_id INTEGER,sequence INTEGER,parent_id INTEGER)")
  db.exec("CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT)")
  for(const [index,paragraphs] of lines.entries()){
    db.prepare("INSERT INTO documents VALUES(?,?,'chapter','draft',?,?,NULL)").run(index+1,'章'+index,101+index,index)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(101+index,1+index,paragraphs.join('\r\n\r\n'))
  }
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db)}
  const outline=createOutline(books)
  const {skill,...person}=target
  const source=prepareSource(books,'memory',{brief:'核对林澈的控火变化。',outline_target:person,
    chapters:[1,2,3,4,5,6],through_chapter:6})
  // Skill-aware source binding is owned by the host, outside this pure verifier.
  source.outline_target={...person,skill}
  const read=()=>priorSummary(outline,source,target.id,target.module)
  function approve(operations,evidence,reject=[]){
    const {revision}=read()
    const task={child:'proposer',outline_priors:{[target.id+'/'+target.module]:revision}}
    const {token}=proposeSummary(outline,books,source,task,{beat:'核对能力',changes:[{operations,evidence}]})
    const {review_items}=outline.inspect('memory',token)
    const items=review_items.map(({ref,key})=>({ref,decision:reject.includes(key)?'rejected':'approved',reason:'逐项核实。'}))
    const reviewed=outline.review('memory',token,{items},'reviewer')
    const review={...reviewed,audit:{revision}}
    const diff=outline.inspect('memory',token)
    const commit=()=>{
      const receipt=outline.commit('memory',token)
      const prior=read()
      const [result]=verifySkillWrite(prior,diff,review,source,receipt)
      return {result,prior,diff,review,receipt,source,post:outline.inspect('memory',token)}
    }
    return {commit,diff,review}
  }
  const byChapter=(op,c)=>approve([op],lines[c-1].map((_,i)=>citation(c,i+1)))
  const one=(action,c,p)=>approve([{key:'fire',sources:[1],...action}],[citation(c,p)]).commit().result
  const begin=()=>byChapter(create,1).commit()
  const progress=()=>byChapter(change,2)
  return {db,source,read,approve,one,begin,progress}
}

test('one skill: level, performance, uses, condition, cost, and the proof clearing a limit',t=>{
  const {begin,progress}=fixture(t)
  const initial=begin()
  assert.deepEqual(initial.result.fieldEvidence.limit,[at(1,2)])
  const {result,prior,post,source,review}=progress().commit()
  assert.equal(result.op,'update')
  assert.equal(result.state,'active')
  assert.deepEqual(result.value,{...create.structured,...change.structured})
  assert.deepEqual(result.members.kept,['name','condition'])
  assert.deepEqual(result.members.cleared,['limit'])
  assert.deepEqual(result.fieldEvidence,{
    name:[at(1,1)],level:[at(2,1)],performance:[at(2,1)],condition:[at(1,3)],
    limit:[at(2,1)],uses:[at(2,2)],cost:[at(2,3)]})
  assert.deepEqual(verifySkillWrite(prior,post,review,source),[result])
  assert.deepEqual(initial.result.fieldEvidence.limit,[at(1,2)])
})

test('extend retains both use citations, support retains all previous attributes',t=>{
  const {begin,progress,one}=fixture(t)
  begin()
  progress().commit()
  const extended=one({op:'extend',structured:{uses:['烧制陶器']}},3,1)
  assert.deepEqual(extended.value.uses,['烘干木柴','烧制陶器'])
  assert.deepEqual(extended.fieldEvidence.uses,[at(2,2),at(3,1)])
  const support=one({op:'support'},3,2)
  assert.deepEqual(support.value,extended.value)
  assert.deepEqual(support.fieldEvidence['@support'],[at(3,2)])
  assert.deepEqual(support.fieldEvidence.limit,[at(2,1)])
})

test('suspended keeps mastery, resumed clears suspension, retirement retains closing proof only',t=>{
  const {begin,one,read}=fixture(t)
  const first=begin().result
  const paused=one({op:'suspend',reason:'伤势未愈'},4,1)
  assert.equal(paused.state,'suspended')
  assert.deepEqual(paused.fieldEvidence['@suspended'],[at(4,1)])
  assert.deepEqual(paused.value,first.value)
  const supported=one({op:'support'},3,2)
  assert.equal(supported.state,'suspended')
  assert.equal(supported.suspended,'伤势未愈')
  assert.deepEqual(supported.fieldEvidence['@suspended'],[at(4,1)])
  const resumed=one({op:'update',resume:true},4,2)
  assert.equal(resumed.state,'active')
  assert.deepEqual(resumed.fieldEvidence['@resume'],[at(4,2)])
  assert.equal(resumed.fieldEvidence['@suspended'],undefined)
  const gone=one({op:'retire',reason:'封印不可逆转。'},5,1)
  assert.equal(gone.state,'retired')
  assert.equal(gone.value,undefined)
  assert.deepEqual(gone.evidence,[at(5,1)])
  assert.deepEqual(gone.fieldEvidence,{})
  assert.deepEqual(read().item.entries,[])
})

test('approval alone, wrong receipt, rejections and mismatched revision cannot count as written',t=>{
  const {read,source,begin,progress}=fixture(t)
  begin()
  const pending=progress()
  assert.throws(()=>verifySkillWrite(read(),pending.diff,pending.review,source),/提交回执/)
  const {prior,diff,review,receipt}=pending.commit()
  assert.throws(()=>verifySkillWrite(prior,diff,review,source),/提交回执/)
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,{...receipt,token:'elsewhere'}),/提交回执/)
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,{...receipt,approved:['r2']}),/提交回执/)
  assert.throws(()=>verifySkillWrite(prior,diff,{...review,status:'rejected'},source,receipt),/提交回执/)
  assert.throws(()=>verifySkillWrite(prior,diff,{...review,approved:[]},source,receipt),/提交回执/)
  assert.throws(()=>verifySkillWrite({...prior,revision:4},diff,review,source,receipt),/版本/)
  assert.throws(()=>verifySkillWrite(prior,{...diff,actor:diff.reviewer},review,source,receipt),/独立/)
  assert.throws(()=>verifySkillWrite(prior,diff,review,{...source,book_id:'other'},receipt),/提交回执/)
  assert.throws(()=>verifySkillWrite(prior,diff,review,{...source,outline_target:{...target,skill:'控水'}},receipt),/目标技能/)
})

test('unchanged condition cannot acquire new evidence even if review and Main both contain the bug',t=>{
  const {begin,progress}=fixture(t)
  begin()
  const {prior,diff,review,source,receipt}=progress().commit()
  for(const item of [prior.item,diff.changes[0].after]){
    const fields=item.entryMeta[0].fields
    fields.condition=fields.limit
  }
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,receipt),/沿用属性/)
})

test('clearing a limit must be supported by its own correction and the read-back must match',t=>{
  const {begin,progress}=fixture(t)
  begin()
  const {prior,diff,review,source,receipt}=progress().commit()
  prior.item.entryMeta[0].fields.limit=prior.item.entryMeta[0].fields.condition
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,receipt),/实际操作/)
  diff.changes[0].after.entryMeta[0].fields.limit=diff.changes[0].after.entryMeta[0].fields.condition
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,receipt),/本次修订/)
})

test('replacement versions, changed quotes and a shortened source all invalidate the read-back',t=>{
  const {begin,progress}=fixture(t)
  begin()
  const {prior,diff,review,source,receipt}=progress().commit()
  for(const corrupt of [s=>s.chapters[1].version_id++,s=>s.chapters[1].paragraphs[0]='相反情形。',
      s=>s.through_chapter=1,s=>s.chapters[0].version_id++]){
    const copy=structuredClone(source)
    corrupt(copy)
    assert.throws(()=>verifySkillWrite(prior,diff,review,copy,receipt),/原文版本/)
  }
})

test('live database version change after approval blocks commit even with identical text',t=>{
  const {db,begin,progress,read}=fixture(t)
  begin()
  const {commit}=progress()
  db.exec("INSERT INTO document_versions SELECT 222,document_id,state,content FROM document_versions WHERE id=102")
  db.exec("UPDATE documents SET active_version_id=222 WHERE id=2")
  assert.throws(commit,/过期|无效/)
  assert.equal(read().revision,1)
})

test('partial review compacts evidence: rejected sibling stays untouched and cannot be counted',t=>{
  const {approve,begin}=fixture(t)
  begin()
  const other={op:'create',key:'water',facet:'skill',sources:[1],structured:{name:'控水',performance:'能使河水倒流。'}}
  const upgrade={op:'update',key:'fire',sources:[2],structured:{level:'熟练'}}
  const {prior,result,source,diff,review,receipt}=approve([other,upgrade],[citation(6,2),citation(2,1)],['water']).commit()
  assert.equal(result.ref,'r2')
  assert.deepEqual(result.evidence,[at(2,1)])
  assert.equal(prior.item.entries.length,1)
  prior.item.entries.push(diff.changes[0].after.entries.find(e=>e.key==='water'))
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,receipt),/目标技能/)
})

test('a rejected operation is not a write, and retirement still needs the approved closing quotation',t=>{
  const {begin,approve,read,source}=fixture(t)
  begin()
  const end={op:'retire',key:'fire',reason:'封印不可逆转。',sources:[1]}
  const rejected=approve([end],[citation(5,1)],['fire'])
  assert.equal(rejected.diff.status,'rejected')
  assert.throws(()=>verifySkillWrite(read(),rejected.diff,rejected.review,source),/提交回执/)
  assert.equal(read().revision,1)
  assert.throws(()=>approve([end],[citation(5,1)]),/已.*审查/)
  const revised={...end,reason:'不可逆的封印导致永久失去火焰。'}
  const {prior,diff,review,receipt}=approve([revised],[citation(5,1)]).commit()
  prior.item.evidence[0].quote='不可逆转'
  assert.throws(()=>verifySkillWrite(prior,diff,review,source,receipt),/实际操作/)
})

test('two uses keep independent citations on partial commit and cannot exchange evidence on readback',t=>{
  const {approve,begin}=fixture(t)
  begin()
  const other={op:'create',key:'water',facet:'skill',sources:[1],structured:{name:'控水',performance:'能使河水倒流。'}}
  const upgrade={op:'update',key:'fire',sources:[2,3],structured:{uses:['烧陶','烘干木柴']},
    use_sources:[{label:'烘干木柴',sources:[2]},{label:'烧陶',sources:[3]}]}
  const {prior,result,source,diff,review,receipt}=approve([other,upgrade],
    [citation(6,2),citation(2,2),citation(3,1)],['water']).commit()
  assert.deepEqual(result.useEvidence,[{label:'烧陶',positions:[at(3,1)]},{label:'烘干木柴',positions:[at(2,2)]}])
  for(const part of ['metadata','operation']){
    const altered=structuredClone(prior)
    const [a,b]=part==='metadata'?altered.item.entryMeta[0].useSources:altered.item.operations[0].use_sources
    const tmp=a.sources
    a.sources=b.sources
    b.sources=tmp
    assert.throws(()=>verifySkillWrite(altered,diff,review,source,receipt),/实际操作、值或引文/)
  }
})

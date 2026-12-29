import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {createOutline} from '../../lg-storydata/src/service.js'
import {prepareSource} from '../src/context.js'
import {priorSummary} from '../src/outline.js'
import {summaryStep,submitSummary,assessSummary} from '../src/summary-sync.js'

const lines=['旧令规定，东港冬季禁航。','但救援船例外。','新令废止冬禁，改为夏季禁航。','当天旗子是红色的。','东港每年冬季都没有船只通行。']
const cite=n=>({at:'c'+n+'p1',quote:lines[n-1]})
const first={beat:'冬禁',decision:'create',comparison:'首次核实旧令。',basis:'text',
  text:'东港冬季禁航。',evidence:[{at:'c1p1',quote:'东港冬季禁航。'}]}
const revise={...first,decision:'update',comparison:'补记救援船例外。',text:'东港冬季禁航，救援船例外。',evidence:[cite(2)]}
const replacement={...revise,text:'新令改为夏季禁航。',comparison:'新令已废止旧禁令。',evidence:[cite(3)],
  omitted:[{prior:1,replacement:1,reason:'冬禁已废止，改据新令。'}]}

function fixture(t,section='world',chapters=lines,title='东港禁航'){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE project_meta(key TEXT PRIMARY KEY,value TEXT); INSERT INTO project_meta VALUES('project_id','book')")
  db.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,title TEXT,kind TEXT,state TEXT,active_version_id INTEGER,sequence INTEGER,parent_id INTEGER)")
  db.exec("CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT)")
  chapters.forEach((body,i)=>{
    db.prepare("INSERT INTO documents VALUES(?,?,'chapter','draft',?,?,NULL)").run(i+1,'章'+i,i+101,i)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(i+101,i+1,body)
  })
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db)}
  const outline=createOutline(books)
  const target={section,id:'port',title}
  const source=prepareSource(books,'book',{brief:'核实'+title+'。',chapters:chapters.map((_,i)=>i+1),through_chapter:chapters.length},undefined,target)
  const read=()=>priorSummary(outline,source,target.id)
  function submit(input,approve=true,inspect){
    const member=(outline_action,child,inputs=[])=>({owner:'a',source_id:'s',child,inputs,outline_action,summary_sync:true,
      context_read:true,outline_priors:{[target.id]:read().revision}})
    const task=member('propose','writer')
    const request=summaryStep({tools:[{name:'lg_outline_propose'}]},outline,{},task,source)
    assert.equal('omitted' in request.step.tools[0].parameters.properties,read().revision>0)
    task.artifact=submitSummary(outline,books,source,task,input)
    task.status='completed'
    const reviewer=member('review','reviewer',['writer'])
    const store={task:()=>task}
    const {step}=summaryStep({tools:[{name:'lg_outline_review'}]},outline,store,reviewer,source)
    const seen=JSON.parse(step.messages[0].content[0].text)
    const plot=section==='plot'&&seen.proposal.decision!=='unchanged'
    assert.equal('plot_scope' in step.tools[0].parameters.properties,plot)
    const scope=plot?{plot_scope:{focus:'东港禁航',stage:'已发生',scope:'切题',...seen.proposal.evidence[0]}}:{}
    const review=assessSummary(outline,store,source,reviewer,{decision:approve?'approved':'rejected',reason:'核对引文。',
      ...(inspect?.verdict??scope)})
    if(inspect)inspect.review=review
    if(review.status==='approved')outline.commit('book',review.token)
    return seen
  }
  return {db,submit,read,main:()=>outline.main('book',{section}).items[0]}
}

for(const section of ['plot','world'])test(section+' cannot silently drop prior proof when adding a later exception',t=>{
  const {db,submit,read,main}=fixture(t,section)
  submit(first)
  assert.throws(()=>submit(revise),/遗漏旧引文 1/)
  assert.equal(read().revision,1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM lg_outline_changes').get().n,1)
  // Expansion in the same paragraph and reordering are both allowed.
  submit({...revise,evidence:[cite(2),cite(1)]})
  const roles=section==='plot'?{roles:['milestone']}:{}
  // Citation 1 now points to chapter 2, even after the display sorts the chapters.
  assert.deepEqual(main().sourcePositions,[{chapter:1,paragraph:1},{chapter:2,paragraph:1,...roles}])
  db.exec("INSERT INTO document_versions VALUES(201,1,'draft','原令改为春季禁航。')")
  db.exec("UPDATE documents SET active_version_id=201 WHERE id=1")
  assert.equal(main().freshness,'stale')
})

test('supersession is sent to the independent reviewer, with no obsolete proof attached to the new rule',t=>{
  const {submit,read}=fixture(t)
  submit(first)
  const seen=submit(replacement)
  assert.deepEqual(seen.current.evidence,first.evidence)
  assert.deepEqual(seen.proposal.omitted,replacement.omitted)
  assert.deepEqual(seen.proposal.evidence,[cite(3)])
  assert.deepEqual(read().item.evidence.map(e=>e.document_id),[3])
  assert.equal('omitted' in read().item,false)
})

test('an inferred claim can be independently confirmed without pointless rewording',t=>{
  const {submit,read}=fixture(t)
  submit({...first,basis:'inference',evidence:[cite(5)]})
  submit({...first,decision:'update',evidence:[cite(1)],omitted:[{prior:1,replacement:1,reason:'现已找到明确旧令。'}]})
  assert.equal(read().item.basis,'text')
  assert.deepEqual(read().item.evidence.map(e=>e.document_id),[1])
})

test('removal without replacing a detail requires a separate reason and can be rejected',t=>{
  const {submit,read}=fixture(t)
  submit({...first,evidence:[cite(1),cite(4)],text:'东港冬季禁航。当天旗子是红色的。'})
  const drop={...revise,evidence:[cite(1),cite(2)],omitted:[{prior:2,reason:'旗色与禁航事项无关。'}]}
  const seen=submit(drop,false)
  assert.deepEqual(seen.proposal.omitted,drop.omitted)
  assert.equal(read().revision,1)
  assert.deepEqual(read().item.evidence.map(e=>e.document_id),[1,4])
  submit({...drop,text:'冬季东港禁航，救援船除外。'})
  assert.deepEqual(read().item.evidence.map(e=>e.document_id),[1,2])
})

test('omission references are exact, unique, grounded in this update, and never valid for create or unchanged',t=>{
  const {submit,read}=fixture(t)
  const [item]=replacement.omitted
  assert.throws(()=>submit({...first,omitted:[item]}))
  submit(first)
  assert.throws(()=>submit({beat:'核对',comparison:'不变。',decision:'unchanged',omitted:[item]}))
  for(const omitted of [[],null,[item,item],[null],[{...item,prior:2}],[{...item,prior:'1'}],
    [{...item,reason:' '}],[{...item,replacement:2}],[{...item,replacement:0}],[{...item,unknown:true}]]){
    assert.throws(()=>submit({...replacement,omitted}))
  }
  assert.throws(()=>submit({...replacement,evidence:[cite(1),cite(3)]}),/未沿用/)
  assert.throws(()=>submit({...replacement,text:first.text}),/仅撤下/)
  assert.equal(read().revision,1)
})

const departure=['港务长下令放行。','次日，商船终于驶出东港。','船长到镇上赴约。']
const proof={focus:'商船离港',stage:'已发生',scope:'切题',at:'c2p1',quote:'驶出东港'}
const order={...first,beat:'离港',text:'港务长下令后，商船离港。',evidence:[{at:'c1p1',quote:departure[0]}]}
for(const [name,verdict,pattern] of [
  ['no independent check',{},/独立核实/],
  ['a milestone proven only outside the proposal',{plot_scope:proof},/c2p1/],
  ['right paragraph but different words',{plot_scope:{...proof,at:'c1p1'}},/c1p1/],
  ['a side event despite nominal approval',{plot_scope:{...proof,scope:'夹有他事'}},/题名范围/]
])test('plot review cannot pass with '+name,t=>{
  const {submit,read}=fixture(t,'plot',departure,proof.focus)
  const check={verdict}
  submit(order,true,check)
  assert.equal(check.review.status,'rejected')
  assert.match(check.review.reason,pattern)
  assert.equal(read().revision,0)
  const retry={verdict:{plot_scope:proof}}
  submit({...order,evidence:[...order.evidence,{at:'c2p1',quote:departure[1]}]},true,retry)
  assert.equal(read().revision,1)
  assert.deepEqual(retry.review.plot_scope,{focus:proof.focus,stage:'已发生',at:'c2p1'})
  assert.deepEqual(read().plotReview,{focus:proof.focus,stage:'已发生',claim:2})
  assert.equal('plot_scope' in read().item,false)
})

test('an order can itself be the requested plot. A later result is not compulsory',t=>{
  const focus='港务长下令放行'
  const {submit,read}=fixture(t,'plot',[departure[0]],focus)
  const check={verdict:{plot_scope:{focus,stage:'意图或指令',scope:'切题',at:'c1p1',quote:'下令放行'}}}
  submit({...order,text:departure[0]},true,check)
  assert.equal(check.review.status,'approved')
  assert.deepEqual(read().plotReview,{focus,stage:'意图或指令',claim:1})
  assert.equal(read().item.text,departure[0])
})

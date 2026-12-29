import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {assessReview,reconcileScan} from '../src/outline-audit.js'
import {selectWindow} from '../src/outline-series.js'
import {runOutlineCase} from './outline-host.mjs'
import {skillScan,skillProposal,skillVerdict,checkSkillReading} from '../src/skill-sync.js'

function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-skill-'))),path=join(root,'book')
  createStoryFixture(path)
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'))
  const set=db.prepare('UPDATE document_versions SET content=? WHERE id=?')
  set.run('林澈能在掌心引火，只能点亮一支蜡烛。\n林澈靠它点灯。',3)
  set.run('林澈已经能够同时点燃三支蜡烛，旧限制已消失。\n她成功用这火烘干湿衣。',5)
  db.close()
  return {path,state:join(root,'session'),lookup:{name:'林澈',skill:'引火'},
    brief:'请梳理林澈引火能力的变化，把核实的变化更新到林澈的人物档案。'}
}
const initial=[
  {member:'performance',claim:'能引火点烛。',cite:'c2p1'},
  {member:'limit',claim:'只能点燃一支蜡烛。',cite:'c2p1'},
  {member:'uses',claim:'点灯',cite:'c2p2'}
]
const later=[
  {member:'performance',claim:'可同时点燃三支蜡烛。',cite:'c3p1'},
  {member:'limit',claim:'单支限制已被推翻。',clear:true,cite:'c3p1'},
  {member:'uses',claim:'烘干湿衣',cite:'c3p2'}
]
const each=(rows,fn)=>Object.fromEntries(rows.map((row,i)=>[row.ref,fn(row,i)]))
function performanceProof(row){
  const performance=row.fields.find(f=>f.member==='performance'&&f.proposed!=null)
  if(!performance)return {}
  return {performance_proof:{support:'逐项直接支持',required:performance.evidence.map(e=>'c'+e.chapter+'p'+e.paragraph)}}
}
function decide(step,data){
  if(step==='lg-team-skill-propose')return {changes:each(data.work.findings,()=>({op:'apply'}))}
  if(step==='lg-team-skill-verdict')return {
    items:each(data.candidates,row=>({...performanceProof(row),decision:'approved',reason:'表现和每项用途有独立依据',
      basis:Object.fromEntries(row.fields.filter(f=>f.proposed!=null&&['condition','limit'].includes(f.member))
        .map(f=>[f.member,f.member==='condition'?'必要前提':'明示上限']))})),
    coverage:each(data.findings,()=>({match:'r1',reason:'同一属性已写入'}))}
  if(step==='lg-team-skill-reading-check')return {checks:each(data.reading,()=>({op:'keep',reason:'现场有据'}))}
  const previous=data.current.map(({ref,member})=>({ref,action:member==='limit'?'remove':'change',reason:'后文突破'}))
  return {previous,findings:data.current.length?later:initial}
}

test('skill series merges uses, removes a disproved limit and reads back each proof without another write on replay',async()=>{
  const result=await runOutlineCase({...fixture(),replay:true,sync:decide})
  assert.equal(result.lookup?.can_commit,true)
  assert.equal(result.receipts[0]?.status,'written',JSON.stringify([result.errors.map(e=>e.content),result.receipts[0]?.issue]))
  assert.deepEqual(result.receipts[0],result.receipts[1])
  const {revision,windows,current:[skill],count}=result.receipts[0]
  assert.equal(revision,2)
  assert.equal(count,2)
  assert.equal(windows[0].written[0].key,windows[1].written[0].key)
  assert.deepEqual(windows[1].written[0].members.cleared,['limit'])
  assert.deepEqual(skill.uses,['点灯','烘干湿衣'])
  assert.equal(skill.limit,null)
  assert.deepEqual(skill.fieldEvidence.uses,[{chapter:2,paragraph:2},{chapter:3,paragraph:2}])
  assert.deepEqual(skill.useEvidence,[{label:'点灯',positions:[{chapter:2,paragraph:2}]},
    {label:'烘干湿衣',positions:[{chapter:3,paragraph:2}]}])
  assert.deepEqual(windows[1].written[0].useEvidence,skill.useEvidence)
  assert.deepEqual(skill.fieldEvidence.limit,[{chapter:3,paragraph:1}])
  assert.deepEqual(skill.fieldEvidence.name,[{chapter:2,paragraph:1}])
  assert.equal(result.main.total,1)
  assert.equal(new Set(result.tasks.map(t=>t.child)).size,6)
})

test('the account skill reviewer submits the same field proofs without nested tool arguments',async()=>{
  const votes=[]
  const result=await runOutlineCase({...fixture(),accountFixture:true,replay:true,
    sync(step,data,task,attempt,schema){
      const row=decide(step,data)
      if(step!=='lg-team-skill-verdict')return row
      const {decision,reason,performance_proof,basis}=row.items.r1
      const fields={r1_decision:decision,r1_reason:reason,r1_proof_support:performance_proof.support,
        r1_proof_required:performance_proof.required}
      for(const [k,v] of Object.entries(basis))fields['r1_basis_'+k]=v
      for(const [ref,match] of Object.entries(row.coverage)){
        fields[ref+'_match']=match.match
        fields[ref+'_reason']=match.reason
      }
      assert.deepEqual(Object.keys(fields).sort(),[...schema.required].sort())
      assert.equal(schema.properties.r1_proof_required.type,'array')
      votes.push(fields)
      return fields
    }})
  assert.equal(result.receipts[0]?.status,'written')
  assert.deepEqual(result.receipts[0],result.receipts[1])
  assert.deepEqual(votes.map(v=>v.r1_proof_required),[['c2p1'],['c3p1']])
  assert.equal(votes[0].r1_basis_limit,'明示上限')
  assert.equal(result.receipts[0].current[0].limit,null)
  assert.deepEqual(result.receipts[0].current[0].fieldEvidence.performance,[{chapter:3,paragraph:1}])
})

test('a missing, altered or extraneous account proof never becomes a decision',()=>{
  const source={chapters:[{number:2,document_id:34,version_id:79}]}
  const operation={key:'fire',structured:{performance:'引火'},field_sources:{performance:[1]}}
  const evidence=[{document_id:34,version_id:79,paragraph:1,quote:'掌心出现一团火。'}]
  const diff={review_items:[{ref:'r1',key:'fire'}],changes:[{after:{operations:[operation],evidence}}]}
  const fields={r1_decision:['approved','rejected'],r1_reason:null,r1_proof_support:['逐项直接支持'],r1_proof_required:'passages'}
  const vote={r1_decision:'approved',r1_reason:'已核查',r1_proof_support:'逐项直接支持',r1_proof_required:['c2p1']}
  const decideOne=input=>skillVerdict({checks:[]},diff,input,[],null,source,fields)
  for(const bad of [[],['c2p2'],['c2p1','c2p1'],'c2p1',['c2p1','c2p2'],[1],undefined])
    assert.throws(()=>decideOne({...vote,r1_proof_required:bad}),/审查表|表现/)
  assert.throws(()=>decideOne({...vote,r2_decision:'approved'}),/审查表/)
  assert.throws(()=>decideOne({...vote,r1_proof_support:'其他'}),/审查表/)
  assert.equal(decideOne(vote).items[0].decision,'approved')
})

test('a skill question checks discoveries independently and leaves Main empty',async()=>{
  const result=await runOutlineCase({...fixture(),brief:'请梳理截至第2章林澈的引火能力变化。',commit:false,sync:decide})
  assert.equal(result.lookup.can_commit,false)
  assert.equal(result.receipts[0]?.status,'read_only',JSON.stringify(result.errors))
  assert.equal(result.receipts[0].windows[0].findings.length,3)
  assert.equal(result.receipts[0].windows[0].findings[0].member,'performance')
  assert.equal(result.tasks.length,2)
  assert.equal(result.main.total,0)
})

test('a review cannot claim that changing performance covers a new limit or another use',()=>{
  const operation={key:'fire',structured:{performance:'成功'},field_sources:{performance:[1]}}
  const source={chapters:[{number:2,document_id:34,version_id:79}]}
  const evidence=[{document_id:34,version_id:79,paragraph:1,quote:'掌心出现一团火。'}]
  const diff={review_items:[{ref:'r1',key:'fire'}],changes:[{after:{operations:[operation],evidence}}]}
  const verdict=skillVerdict({checks:[]},diff,{items:{r1:{decision:'approved',reason:'成立',
    performance_proof:{support:'逐项直接支持',required:['c2p1']}}},
    coverage:{f1:{match:'r1',reason:'自称覆盖'}}},[{ref:'f1',member:'limit'}],undefined,source)
  assert.equal(verdict.coverage[0].key,'')
})

test('the necessary proof for a performance may not be borrowed from another attribute or paragraph',()=>{
  const fields={performance:[1],uses:[2]}
  const op={key:'light',structured:{performance:'点亮三支蜡烛，自身未受伤',uses:['照明']},field_sources:fields,sources:[1,2]}
  const source={chapters:[{document_id:40,version_id:81,number:3}]}
  const evidence=[{document_id:40,version_id:81,paragraph:1,quote:'她点亮三支蜡烛。'},
    {document_id:40,version_id:81,paragraph:2,quote:'三支蜡烛照亮了大厅。'}]
  const diff={review_items:[{ref:'r1',key:'light'}],changes:[{after:{operations:[op],evidence}}]}
  const check=(required,support='逐项直接支持',decision='approved')=>skillVerdict({checks:[]},diff,{items:{
    r1:{decision,reason:'逐项查明',performance_proof:{support,required}}
  },coverage:{}},[],undefined,source)
  for(const list of [['c3p1','c3p2'],['c3p2'],['c3p1','c3p1'],['c8p1'],['c3p3']])
    assert.throws(()=>check(list),/表现所需段落/)
  assert.throws(()=>check([]),/表现分句/)
  assert.throws(()=>check(['c3p1'],'过度推断'),/表现分句/)
  assert.equal(check(['c3p1','c3p3'],'依赖其他段落','rejected').items[0].decision,'rejected')
  op.structured.performance='点亮三支蜡烛'
  const row=check(['c3p1']).items[0]
  assert.equal(row.decision,'approved')
  assert.ok(!Object.hasOwn(row,'performance_proof'))
  evidence[0].version_id=80
  assert.throws(()=>check(['c3p1']),/本轮原文/)
})

test('the reviewer must classify each constraint and independently find it before it can be approved',()=>{
  const source={chapters:[{document_id:20,version_id:65,number:2}]}
  const evidence=['每次要消耗一粒灯砂','无法照亮第二盏灯'].map((quote,i)=>({quote,document_id:20,version_id:65,paragraph:i+1}))
  const diff={review_items:[{ref:'r1',key:'light'}],changes:[{after:{evidence,operations:[
    {key:'light',structured:{cost:evidence[0].quote,limit:evidence[1].quote},field_sources:{cost:[1],limit:[2]}}]}}]}
  const facts=['cost','limit'].map((member,i)=>({member,ref:'f'+(i+1),claim:evidence[i].quote,
    evidence:{chapter:2,paragraph:i+1,quote:evidence[i].quote}}))
  const decide=(basis,findings=facts,decision='approved')=>skillVerdict({checks:[]},diff,{
    items:{r1:{decision,basis,reason:'核实照明所需资源和失败边界'}},
    coverage:each(facts,()=>({match:decision==='approved'?'r1':'unsupported',reason:'核实了依据'}))
  },facts,{findings},source)
  const verified={cost:'必付消耗',limit:'实测受阻'}
  const result=decide(verified)
  assert.match(result.items[0].reason,/必付消耗/)
  assert.equal(result.coverage[0].key,'light')
  assert.throws(()=>decide({limit:'明示上限'}),/直接约束/)
  assert.throws(()=>decide({...verified,cost:'伴随现象'}),/直接约束/)
  assert.throws(()=>decide({...verified,limit:'外部安排'}),/直接约束/)
  assert.throws(()=>decide(verified,[facts[0]]),/独立初读/)
  assert.throws(()=>decide(verified,[facts[0],{...facts[1],evidence:facts[0].evidence}]),/独立初读/)
  assert.throws(()=>decide(verified,[facts[0],{...facts[1],evidence:{...facts[1].evidence,quote:'旧限制'}}]),/独立初读/)
  assert.throws(()=>decide(verified,[facts[0],{...facts[1],clear:true}]),/独立初读/)
  assert.equal(decide({limit:'外部安排',cost:'伴随现象'},[],'rejected').items[0].decision,'rejected')
})

test('a skill level is a short attested expression, not a made-up rank or an action',()=>{
  const src={outline_target:{skill:'织雾',id:'someone'},chapters:[{number:2,paragraphs:['林澈已能自如地织雾。']}]}
  const scan=claim=>skillScan({checks:[]},src,{previous:[],findings:[{member:'level',claim,cite:'c2p1'}]})
  assert.equal(scan('自如').findings[0].claim,'自如')
  assert.throws(()=>scan('精通'),/程度短词/)
  assert.throws(()=>scan('她已达到第三阶段，几近化境'),/程度短词/)
})

test('skills cannot clear for silence, substitute another property or skip a disposition',()=>{
  const source={outline_target:{skill:'引火',id:'person'},chapters:[{number:2,paragraphs:['林澈引火。']}]}
  const plan={checks:[{member:'limit',ref:'p1',key:'fire',current:'一支'}]}
  assert.throws(()=>skillScan(plan,source,{previous:[{ref:'p1',action:'remove',reason:'未提'}],findings:[]}),/新依据/)
  assert.throws(()=>skillScan(plan,source,{previous:[{ref:'p1',action:'keep',reason:'保留'}],findings:[{...initial[1],clear:true}]}),/清空/)
  const gap={previous:[],findings:[{member:'uses',claim:'取暖',evidence:{chapter:2,paragraph:1,quote:'引火'}}]}
  assert.throws(()=>skillProposal(source,{},plan,gap,{changes:{f1:{op:'covered',by:'p1'}}}),/同一属性/)
  assert.throws(()=>skillProposal(source,{},plan,gap,{changes:{}}),/遗漏/)
})

test('skill baseline passes incidental mentions without dropping chapters and uses short task labels',()=>{
  const source={outline_target:{skill:'引火',id:'person'},chapters:[{number:2,paragraphs:['林澈引火。']}]}
  const findings=[{member:'uses',claim:'引火，站起身。',cite:'c2p1'}]
  assert.throws(()=>skillScan({checks:[]},source,{previous:[],findings}),/短标签/)
  assert.throws(()=>skillScan({checks:[]},source,{previous:[],findings:[{...findings[0],claim:'甲'.repeat(17)}]}),/短标签/)
  assert.deepEqual(selectWindow({first_close:5,co_chapters:[1,4,5,9]},[],[1,2,4,5,9],true),[1,2,4,5])
})

for(const missed of [false,true])test('an empty discovery gets a second independent reader, with later finding = '+missed,async()=>{
  let readers=0
  const result=await runOutlineCase({...fixture(),brief:'截至第2章，更新林澈的引火能力档案。',sync(step,data){
    if(step==='lg-team-skill-discover'){
      assert.ok(!data.reading&&!data.candidates&&!data.work)
      if(!readers++||!missed)return {previous:[],findings:[]}
    }
    return decide(step,data)
  }})
  assert.equal(readers,2,JSON.stringify(result.errors))
  assert.equal(result.tasks.length,missed?4:2)
  assert.notEqual(result.tasks[0].child,result.tasks[1].child)
  assert.equal(result.receipts[0].windows[0].double_checked,true)
  assert.equal(result.receipts[0].status,missed?'written':'no_change')
  assert.equal(result.main.total,Number(missed))
  if(missed)assert.equal(result.tasks[2].inputs[0],result.tasks[1].id)
})

test('only a disputed correction explicitly rejected at blind and final review stops blocking another attribute',()=>{
  const old={key:'fire',facet:'skill',structured:{name:'引火',limit:'隔墙无效',level:'初学'}}
  const change={...old,structured:{...old.structured,level:'熟练'}}
  const diff={changes:[{before:{entries:[old]},after:{entries:[change]}}],review_items:[{ref:'r1',key:'fire'}]}
  const f={member:'limit',claim:'墙已拆除',clear:true,method:'原文',evidence:{chapter:2,paragraph:1,quote:'墙拆了。'}}
  const previous={key:'fire',member:'limit',action:'clear',reason:'现场无墙'}
  const carry={previous:[previous],findings:[f],disputed:[f]}
  const scan={skill:'引火',previous:[{...previous,action:'keep',reason:'场地改变不代表限制解除'}],findings:[]}
  const ok={items:[{ref:'r1',decision:'approved',reason:'程度有明确依据'}],
    coverage:[{ref:'f1',key:'',unsupported:true,reason:'换了场地未证明隔墙有效'}]}
  assert.deepEqual(reconcileScan(scan,diff,carry).contested,{limit:['f1']})
  assert.equal(assessReview(scan,diff,carry,ok).gaps,undefined)
  assert.throws(()=>assessReview(scan,diff,{...carry,disputed:[]},ok),/过时/)
  assert.throws(()=>assessReview(scan,diff,carry,{...ok,coverage:[{ref:'f1',key:'',reason:'遗漏'}]}),/争议/)
  assert.throws(()=>assessReview({...scan,previous:[]},diff,carry,ok),/过时/)
  assert.throws(()=>assessReview({...scan,findings:[f]},diff,carry,ok),/过时/)
  const different={...f,evidence:{...f.evidence,paragraph:2}}
  assert.deepEqual(reconcileScan(scan,diff,{...carry,findings:[f,different]}).blocked,['r1'])
  assert.deepEqual(reconcileScan({...scan,skill:undefined},diff,carry).blocked,['r1'])
})

test('a wrong clear is withdrawn independently, keeping its proof while the rest of the skill advances',async()=>{
  const config=fixture()
  const db=new DatabaseSync(join(config.path,'.literarygiant/story.sqlite3'))
  db.prepare('UPDATE document_versions SET content=content||? WHERE id=3').run('\n引火必须有灯芯。')
  db.close()
  const oldCondition={member:'condition',claim:'需要灯芯',cite:'c2p3'}
  const error={member:'condition',claim:'没有提到灯芯',clear:true,cite:'c3p1'}
  const run=await runOutlineCase({...config,sync(step,data,task){
    const reply=decide(step,data)
    if(step==='lg-team-skill-discover'||step==='lg-team-skill-review'){
      if(!data.current.length)return {...reply,findings:[...initial,oldCondition]}
      const bad=step==='lg-team-skill-discover'
      return {previous:reply.previous.map(p=>data.current.find(c=>c.ref===p.ref).member==='condition'?
        {...p,action:bad?'remove':'keep',reason:bad?'没有提到':'不能以沉默否定旧条件'}:p),findings:bad?[...later,error]:later}
    }
    if(step==='lg-team-skill-propose'&&task.outline_round)
      return {changes:each(data.work.findings,f=>f.member==='condition'?{op:'dispute',reason:'没有直接证据否定旧条件'}:{op:'apply'})}
    if(step==='lg-team-skill-verdict'&&data.current.length){
      const bad=!task.outline_round
      return {items:{r1:{...performanceProof(data.candidates[0]),decision:bad?'rejected':'approved',reason:bad?'不可清空必要条件':'保留旧条件后其余属实'}},
        coverage:each(data.findings,f=>({match:f.member==='condition'?'unsupported':bad?'missing':'r1',reason:'逐项核对原文'}))}
    }
    return reply
  }})
  const r=run.receipts[0]
  assert.equal(r?.status,'written',JSON.stringify([r?.issue,run.errors.map(e=>e.content)]))
  assert.equal(r.revision,2)
  assert.equal(r.current[0].condition,'需要灯芯')
  assert.deepEqual(r.current[0].fieldEvidence.condition,[{chapter:2,paragraph:3}])
  assert.equal(r.current[0].limit,null)
  assert.equal(r.current[0].performance,later[0].claim)
})

test('a measured skill does not narrow unspecified or approximate quantities to a precise count',()=>{
  const scan=(claim,quote)=>skillScan({checks:[]},
    {outline_target:{skill:'点灯',id:'light'},chapters:[{number:1,paragraphs:[quote,'她点亮了十盏灯。']}]},
    {previous:[],findings:[{member:'performance',claim,cite:'c1p1'}]})
  for(const quote of ['每盏灯都亮了。','她点亮数盏灯。','她点亮三十盏灯。','她点亮约十盏灯。','她点亮十盏以上。'])
    assert.throws(()=>scan('点亮十盏灯',quote),/引文没有直接给出/)
  for(const [claim,quote] of [['同时点亮每盏灯','屋里的灯每盏都亮了。'],['点亮两盏','她点亮了两盏灯。'],
    ['点亮10盏','她点亮１０ 盏灯。'],['照亮约三米','远达约三米。'],['点亮一盏灯','灯亮了。']])
    assert.equal(scan(claim,quote).findings[0].claim,claim)
})

test('effect proof and actor identification use different passages without borrowing effects across scenes',()=>{
  const paragraphs=['林澈进了花园。','少女点燃三盏灯。','林澈已走进书房。']
  const scenes=[{document_id:22,version_id:40,offset:0,count:2},{document_id:23,version_id:41,offset:2,count:1}]
  const source={outline_target:{title:'林澈',skill:'点灯'},chapters:[
    {number:1,paragraphs,scenes},{number:2,paragraphs:['林澈在家。']},
    {number:3,evidence_only:true,paragraphs:['林澈曾到过这里。']}]}
  const operation={key:'fire',structured:{performance:'点燃三盏灯'},field_sources:{performance:[1]}}
  const evidence=[{document_id:22,version_id:40,paragraph:2,quote:paragraphs[1]}]
  const diff={review_items:[{ref:'r1',key:'fire'}],changes:[{after:{operations:[operation],evidence}}]}
  const check=(actor,required=['c1p2'],decision='approved')=>skillVerdict({checks:[]},diff,{items:{
    r1:{decision,reason:'同一场景可确认施术者',performance_proof:{actor,required,support:'逐项直接支持'}}
  },coverage:{}},[],null,source).items[0]
  assert.match(check('c1p1').reason,/施术者 · c1p1/)
  assert.equal(check('本段可辨').decision,'approved')
  assert.equal(check('无法确认',[],'rejected').decision,'rejected')
  for(const actor of ['无法确认','c1p2','c1p3','c2p1','c3p1','c1p1：林澈',undefined])
    assert.throws(()=>check(actor),/施术者/)
  assert.throws(()=>check('c1p1',['c1p1','c1p2']),/与该属性引文不一致/)
  assert.throws(()=>check('c1p1',['c1p1']),/与该属性引文不一致/)
  assert.deepEqual(operation.field_sources.performance,[1])
  assert.equal(evidence.length,1)
})

test('the account reviewer receives a separate actor field only for an unnamed effect',async()=>{
  const f=fixture()
  const db=new DatabaseSync(join(f.path,'.literarygiant/story.sqlite3'))
  db.prepare('UPDATE document_versions SET content=? WHERE id=3').run('林澈伸出手。\n少女在掌心引火。')
  db.close()
  const votes=[]
  const result=await runOutlineCase({...f,brief:'截至第2章，把林澈的引火能力更新到人物档案。',accountFixture:true,
    sync(step,data,task,attempt,schema){
      if(step==='lg-team-skill-propose')return {changes:{f1:{op:'apply'}}}
      if(step==='lg-team-skill-verdict'){
        votes.push(schema.properties.r1_proof_actor?.enum)
        return {r1_decision:'approved',r1_reason:'段落前后指向同一人物',r1_proof_actor:'c2p1',
          r1_proof_required:['c2p2'],r1_proof_support:'逐项直接支持',f1_match:'r1',f1_reason:'表现一致'}
      }
      return {previous:[],findings:[{member:'performance',claim:'掌心引火',cite:'c2p2'}]}
    }})
  assert.deepEqual(votes,[['无法确认','本段可辨','c2p1']])
  assert.equal(result.receipts[0]?.status,'written')
  assert.deepEqual(result.receipts[0].current[0].fieldEvidence.performance,[{chapter:2,paragraph:2}])
})

test('successive events alone do not establish an exhaustive effect',()=>{
  const check=(quote,claim='灯笼尽数升起')=>skillScan({checks:[]},
    {outline_target:{skill:'升空'},chapters:[{number:1,paragraphs:[quote]}]},
    {previous:[],findings:[{member:'performance',claim,cite:'c1p1'}]})
  assert.throws(()=>check('灯笼纷纷升起。'),/全数/)
  assert.throws(()=>check('灯笼陆续升起。','灯笼全部升起'),/全数/)
  assert.throws(()=>check('灯笼几乎全部升起。','灯笼全都升起'),/全数/)
  assert.equal(check('灯笼陆续升起，几乎全部离地。','灯笼几乎全部离地').findings.length,1)
  for(const quote of ['灯笼相继升起，最后全部升空。','灯笼陆续升起，每盏都到达云端。','灯笼纷纷亮起，随后全都升空。'])
    assert.equal(check(quote).findings.length,1)
  assert.equal(check('灯笼纷纷升起。','灯笼纷纷升起').findings.length,1)
})

test('an interrupted blind reader can flag a missing skill limit without approving the replacement',async()=>{
  const observed=[]
  const run=await runOutlineCase({...fixture(),brief:'截至第2章，更新林澈的引火能力档案。',replay:true,
    sync(step,data,task){
      const next=task.outline_round>0
      if(step==='lg-team-skill-propose'){
        assert.deepEqual(data.work.findings.map(f=>f.member),[next?'limit':'performance'])
        return decide(step,data)
      }
      if(step==='lg-team-skill-verdict'){
        observed.push(data.findings.map(f=>f.member))
        if(!next&&!task.token_recovery)return 'max-tokens'
        const result=decide(step,data)
        for(const f of data.findings)if(!next&&f.member==='limit')
          result.coverage[f.ref]={match:'missing',reason:'目前只提议了点烛表现'}
        return result
      }
      assert.equal(data.candidates,undefined)
      assert.equal(data.work,undefined)
      assert.equal(data.findings,undefined)
      return {previous:data.current.map(p=>({ref:p.ref,action:'keep',reason:'保留表现'})),
        findings:next?[initial[1]]:task.outline_action==='review'&&!task.token_recovery?initial.slice(0,2):[initial[0]]}
    }})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(observed,[['performance','limit'],['performance','limit'],['limit']])
  assert.deepEqual(run.receipts[0],run.receipts[1])
  const receipt=run.receipts[0]
  assert.equal(receipt.status,'written')
  assert.equal(receipt.revision,2)
  assert.equal(receipt.current[0].performance,initial[0].claim)
  assert.equal(receipt.current[0].limit,initial[1].claim)
  assert.deepEqual(receipt.current[0].fieldEvidence.limit,[{chapter:2,paragraph:1}])
})

test('a pending skill interpretation cannot be silently dismissed by one reviewer',async()=>{
  const waiting='请保留到下一轮核实'
  const run=await runOutlineCase({...fixture(),sync(step,data){
    if(step==='lg-team-skill-discover')return {previous:[],findings:[data.passages.c3p1?later[0]:initial[0]]}
    if(step==='lg-team-skill-propose')return {changes:each(data.work.findings,()=>({op:'defer',reason:waiting}))}
    assert.equal(JSON.stringify(data).includes(waiting),false)
    if(step==='lg-team-skill-review')return {previous:[],findings:[]}
    return {items:{},coverage:each(data.findings,()=>({match:'unsupported',reason:'没有证明是这项能力'}))}
  }})
  const [r]=run.receipts
  assert.equal(r.status,'partial')
  assert.equal(r.count,0)
  assert.ok(r.windows.length)
  assert.ok(r.windows.every(w=>w.status==='author'&&w.gaps.findings.length===1))
  assert.deepEqual(r.coverage.checked,[])
  assert.ok(r.coverage.review_chapters.includes(2))
})

test('a skill objection cannot be empty or point at a sibling as its own resolution',()=>{
  const source={outline_target:{id:'lin',skill:'引火'}}
  const gaps={findings:[initial[0]],previous:[]}
  const propose=fields=>skillProposal(source,{item:null},{checks:[]},gaps,{changes:{f1:{op:'dispute',...fields}}})
  for(const reason of [undefined,' ','x'.repeat(301),false,'同义'])
    assert.throws(()=>propose({reason}),/具体 reason/)
  assert.throws(()=>propose({reason:'仅有猜测',by:'f1'}),/具体 reason/)
  assert.equal(propose({reason:'仅有猜测'}).dispositions[0].op,'dispute')
})

for(const synonym of [false,true])test('check each use through repair or explicit independent agreement, synonym = '+synonym,async()=>{
  const config=fixture()
  const db=new DatabaseSync(join(config.path,'.literarygiant/story.sqlite3'))
  db.prepare('UPDATE document_versions SET content=content||? WHERE id=3').run('\n她也以引火烘衣。')
  db.close()
  const extra={member:'uses',claim:synonym?'燃灯':'烘衣',cite:synonym?'c2p2':'c2p3'}
  const run=await runOutlineCase({...config,replay:true,accountFixture:synonym,
    brief:'请整理截至第2章林澈引火能力的变化，把核实的变化更新到林澈的人物档案。',sync(step,data,task,attempt,schema){
      if(step==='lg-team-skill-discover')return {previous:[],findings:[initial[0],initial[2],extra]}
      if(step==='lg-team-skill-propose')return {changes:each(data.work.findings,f=>
        f.claim!==extra.claim||task.outline_round?{op:'apply'}:
          synonym?{op:'covered',by:'f2'}:{op:'defer',reason:'需核对烘衣'})}
      assert.equal(JSON.stringify(data).includes('sameUse'),false)
      if(step==='lg-team-skill-review')return {previous:data.current.map(p=>({ref:p.ref,action:'keep',reason:'仍然成立'})),findings:[extra]}
      const proof=data.candidates[0].fields.find(f=>f.member==='uses').uses
      assert.deepEqual(proof.map(p=>[p.label,p.evidence.map(e=>e.paragraph)]),task.outline_round?[['烘衣',[3]]]:[['点灯',[2]]])
      if(!synonym){
        if(!task.outline_round)assert.deepEqual(schema.properties.coverage.properties.f3.properties.match.enum,
          ['missing','unsupported','r1:点灯'])
        // Simulate a member returning only the item ID, even though the new use is absent.
        return decide(step,data)
      }
      assert.deepEqual(schema.properties.f3_match.enum,['missing','unsupported','r1:点灯'])
      return {r1_decision:'approved',r1_reason:'点灯明确',r1_proof_support:'逐项直接支持',r1_proof_required:['c2p1'],
        f1_match:'r1',f1_reason:'掌心引火',f2_match:'r1',f2_reason:'点灯',f3_match:'r1:点灯',f3_reason:'同一处点灯'}
    }})
  const [r,replay]=run.receipts
  assert.deepEqual(r,replay)
  assert.equal(r.status,'written')
  assert.equal(r.revision,synonym?1:2)
  assert.deepEqual(r.current[0].uses,synonym?['点灯']:['点灯','烘衣'])
  assert.deepEqual(r.current[0].fieldEvidence.uses.map(p=>p.paragraph),synonym?[2]:[2,3])
  const citations=[{label:'点灯',positions:[{chapter:2,paragraph:2}]},{label:'烘衣',positions:[{chapter:2,paragraph:3}]}]
  assert.deepEqual(r.current[0].useEvidence,synonym?citations.slice(0,1):citations)
  const review=run.tasks.find(t=>t.outline_action==='review').artifact
  if(synonym)assert.equal(review.coverage[2].sameUse,'点灯')
  else assert.deepEqual(review.gaps.findings.map(f=>f.claim),['烘衣'])
})

test('neither a prior with several uses nor a unilateral alias can mask another purpose',()=>{
  const uses=['点灯','烘衣']
  const entry={key:'light',facet:'skill',structured:{name:'引火',uses}}
  const plan={checks:[{ref:'p1',key:'light',member:'uses',current:uses}]}
  const f={ref:'f1',claim:'燃灯',member:'uses',method:'原文',evidence:{chapter:2,paragraph:2,quote:'林澈靠它点灯。'}}
  const gaps={previous:[],findings:[f]},book={entries:[entry]}
  const diff={review_items:[],changes:[{before:book,after:book}]}
  const scan={skill:'引火',previous:[],findings:[]}
  const propose=by=>skillProposal({outline_target:{skill:'引火',id:'lin'}},{item:book},
    plan,gaps,{changes:{f1:{op:'covered',by}}}).dispositions[0].sameUse
  assert.throws(()=>propose('p1'),/指定/)
  assert.throws(()=>propose('p1:照明'),/指定/)
  const label=propose('p1:点灯')
  const check=(match,choice=label)=>{
    const input=skillVerdict(plan,diff,{items:{},coverage:{f1:{match,reason:'核实用途'}}},[f])
    return assessReview(scan,diff,{...gaps,sameUses:choice?[{finding:f,label:choice}]:[]},input)
  }
  assert.equal(check('p1:点灯').gaps,undefined)
  for(const r of [check('p1'),check('p1:点灯',null),check('p1:烘衣'),check('p1:不存在')])
    assert.equal(r.gaps.findings[0].claim,'燃灯')
})

// Rejecting an extra conclusion during final comparison is one judgment,
// even when the reader reported it independently earlier. A fresh writer
// must resolve it, or object explicitly before another blind review.
test('only a separate challenge can dismiss a use first noticed during skill review',async()=>{
  const privateNote='旧结论 r8 不能代替核实'
  for(const choice of ['apply','defer','dispute']){
    let checked=0
    const run=await runOutlineCase({...fixture(),brief:'请整理截至第2章林澈引火能力的变化，把核实的变化更新到林澈的人物档案。',sync(step,data,task){
      const repair=task.outline_round>0
      if(step==='lg-team-skill-discover')return {previous:[],findings:[initial[0]]}
      if(step==='lg-team-skill-propose'&&repair){
        assert.deepEqual(data.work.findings.map(f=>f.claim),['点灯'])
        const [f]=data.work.findings
        assert.equal(f.ref,'f1')
        assert.equal(f.key,undefined)
        assert.equal(f.unsupported,undefined)
        assert.doesNotMatch(JSON.stringify(data.work),/r8/)
        return {changes:{f1:choice==='apply'?{op:choice}:{op:choice,reason:'未明确说明用途'}}}
      }
      if(step==='lg-team-skill-review'){
        assert.ok(!data.work&&!data.findings&&!data.candidates)
        return {previous:data.current.map(({ref})=>({ref,action:'keep',reason:'保留原表现'})),findings:repair?[]:[initial[2]]}
      }
      if(step!=='lg-team-skill-verdict')return decide(step,data)
      checked++
      if(repair){
        assert.deepEqual(data.findings.map(f=>f.claim),['点灯'])
        assert.equal(data.findings[0].unsupported,undefined)
        assert.equal(data.findings[0].key,undefined)
        assert.doesNotMatch(JSON.stringify(data),/旧结论|未明确说明用途/)
      }
      const vote=decide(step,data)
      for(const f of data.findings)if(f.member==='uses'&&(!repair||choice!=='apply'))
        vote.coverage[f.ref]={match:'unsupported',reason:repair?'独立复核缺少依据':privateNote}
      return vote
    }})
    assert.deepEqual(run.errors,[])
    assert.ok(checked>=2)
    const [r]=run.receipts
    const {structured}=run.main.items[0].entries[0]
    assert.equal(structured.performance,initial[0].claim)
    assert.equal(r.windows[0].written[0].value.performance,structured.performance)
    assert.equal(r.revision,choice==='apply'?2:1)
    if(choice==='apply')assert.deepEqual(structured.uses,['点灯'])
    else assert.equal(structured.uses,undefined)
    if(choice==='defer'){
      assert.equal(r.current,undefined)
      assert.equal(r.coverage.unresolved_count,1)
    }else assert.equal(r.current[0].performance,structured.performance)
    assert.equal(r.coverage.checked.includes(2),choice!=='defer')
    assert.equal(r.status==='partial',choice==='defer')
  }
})

test('an explicit limit correction rechecks that field and preserves the other values and citations',async()=>{
  const book=fixture()
  const first=await runOutlineCase({...book,sync:decide,brief:'截至第2章，'+book.brief})
  const prior=first.receipts[0]?.current[0]
  assert.equal(prior?.limit,initial[1].claim,JSON.stringify(first.errors))
  const observations=[]
  const sync=(step,data,task,attempt,schema)=>{
    if(step==='lg-team-skill-propose'||step==='lg-team-skill-verdict')return decide(step,data)
    observations.push({fields:data.current.map(f=>f.member),allowed:schema.properties.findings.items.properties.member.enum})
    return {previous:data.current.map(({ref})=>({ref,action:'remove',reason:'后文已直接推翻旧限制'})),findings:[later[1]]}
  }
  const checked=await runOutlineCase({...book,state:book.state+'-narrow',brief:'请更新林澈的引火能力。只改限制。',replay:true,sync})
  const [receipt,replayed]=checked.receipts
  assert.equal(checked.lookup?.skill_member,'limit')
  assert.equal(receipt?.status,'written',JSON.stringify([checked.errors,receipt?.issue]))
  assert.deepEqual(replayed,receipt)
  assert.equal(receipt.coverage.skill_member,'limit')
  assert.equal(receipt.revision,first.receipts[0].revision+1)
  assert.equal(receipt.count,1)
  assert.equal(new Set(checked.tasks.map(t=>t.child)).size,3)
  assert.equal(observations.length,2)
  for(const row of observations)assert.deepEqual(row,{fields:['limit'],allowed:['limit']})
  const [skill]=receipt.current
  assert.equal(skill.limit,null)
  assert.deepEqual(skill.fieldEvidence.limit,[{chapter:3,paragraph:1}])
  for(const key of ['key','name','performance','uses','useEvidence'])assert.deepEqual(skill[key],prior[key],key)
  for(const key of ['name','performance','uses'])assert.deepEqual(skill.fieldEvidence[key],prior.fieldEvidence[key],key)
})

test('a request to update a single field cannot invent a skill or invoke a reviewer for a missing skill',async()=>{
  const book=fixture()
  const result=await runOutlineCase({...book,brief:'请只更新林澈的引火能力的限制。',sync:decide})
  assert.equal(result.tasks.length,0)
  assert.equal(result.main.total,0)
  assert.match(JSON.stringify(result.errors),/已有技能|尚未登记/)
})

test('a correction or proposal cannot move a finding into a different property',()=>{
  const source={outline_target:{skill:'引火',id:'holder'},author_request:{skill_member:'limit'},
    chapters:[{number:2,paragraphs:['林澈能引火。']}]}
  const plan={checks:[]},findings=[{member:'performance',claim:'能引火。',cite:'c2p1'}]
  assert.throws(()=>skillScan(plan,source,{previous:[],findings}),/limit/)
  assert.throws(()=>checkSkillReading(plan,source,{findings},{checks:{f1:{op:'correct',reason:'修正',replacement:findings[0]}}}),/limit/)
  assert.throws(()=>skillProposal(source,{item:null},plan,{previous:[],findings},{changes:{f1:{op:'apply'}}}),/limit/)
})

test('a repeated missing skill citation stops only the current window, preserving the first signed change',async()=>{
  let calls=0
  const run=await runOutlineCase({...fixture(),replay:true,sync(step,data){
    const payload=decide(step,data)
    if(step==='lg-team-skill-discover'&&data.current.length){
      calls++
      return {...payload,findings:[{...later[0],cite:'c3p99'}]}
    }
    return payload
  }})
  assert.equal(calls,2)
  assert.equal(run.receipts[0]?.status,'partial')
  assert.equal(run.receipts[0]?.revision,1)
  assert.equal(run.receipts[0]?.count,1)
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.equal(run.main.total,1)
  const failures=run.tasks.filter(t=>t.status==='failed')
  assert.equal(failures.length,1)
  assert.equal(failures[0].outline_action,'discover')
  assert.match(failures[0].error,/连续两次/)
})

test('a former boundary cannot be its own counterexample, including a narrower selection',()=>{
  const quote='林澈以前只能点燃一支，但训练后已打破限制。'
  const source={outline_target:{skill:'引火'},chapters:[{number:2,paragraphs:[quote]}]}
  const plan={checks:[{member:'limit',ref:'p1',key:'fire',current:'一支',proof:[
    {chapter:2,paragraph:1,quote:'林澈以前只能点燃一支'}]}]}
  const scan=cite=>skillScan(plan,source,{previous:[{ref:'p1',action:'remove',reason:'后文已突破'}],findings:[{...later[1],cite}]})
  assert.throws(()=>scan('c2p1:只能点燃一支'),/旧依据/)
  assert.equal(scan('c2p1:训练后已打破限制。').findings[0].clear,true)
})

test('clearing a skill member needs the independent reader to find that counterexample',async()=>{
  const book=fixture()
  const first=await runOutlineCase({...book,sync:decide,brief:'截至第2章，'+book.brief})
  assert.equal(first.receipts[0].revision,1)
  const blocks=[]
  const checked=await runOutlineCase({...book,state:book.state+'-disagree',brief:'请更新林澈的引火能力。只改限制。',
    sync(step,data){
      if(step==='lg-team-skill-verdict')blocks.push(data.blocked)
      if(step==='lg-team-skill-review')
        return {previous:data.current.map(({ref})=>({ref,action:'keep',reason:'没有查到新证据'})),findings:[]}
      if(step==='lg-team-skill-discover')
        return {previous:data.current.map(({ref})=>({ref,action:'remove',reason:'已突破'})),findings:[later[1]]}
      return decide(step,data)
    }})
  assert.ok(blocks.length)
  assert.equal(checked.receipts.some(r=>r.status==='written'),false)
  assert.deepEqual(blocks[0],['r1'])
})

test('a contested old skill limit leaves a scoped hold in the verified receipt',async()=>{
  const book=fixture()
  const first=await runOutlineCase({...book,sync:decide,brief:'截至第2章，'+book.brief})
  const old=first.receipts[0].current[0]
  const result=await runOutlineCase({...book,state:book.state+'-open',brief:'请更新林澈的引火能力。只改限制。',rounds:3,
    sync(step,data){
      if(step==='lg-team-skill-propose')return {changes:each(data.work.findings,()=>({op:'apply'}))}
      if(step==='lg-team-skill-verdict')return {
        items:each(data.candidates,()=>({decision:'rejected',reason:'应当核实新限制'})),
        coverage:each(data.findings,()=>({match:'missing',reason:'缺少进一步确认'}))}
      return {previous:data.current.map(({ref})=>({ref,action:'remove',reason:'原限制已打破'})),findings:[later[1]]}
    }})
  const [receipt]=result.receipts
  assert.equal(receipt?.status,'partial',JSON.stringify(result.errors))
  assert.equal(receipt.revision,1)
  assert.deepEqual(receipt.partial_head.review_keys,[old.key])
  assert.equal(receipt.partial_head.review_fields[0].member,'limit')
  assert.equal(receipt.partial_head.review_fields[0].key,old.key)
  assert.equal(receipt.current,undefined)
})

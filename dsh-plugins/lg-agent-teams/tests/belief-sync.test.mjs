import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {DatabaseSync} from 'node:sqlite'
import {createOutline} from '../../lg-storydata/src/service.js'
import {runOutlineCase} from './outline-host.mjs'
import {syncForms,syncProposal,syncRequest,syncScan,syncVerdict,verdictFields} from '../src/belief-sync.js'
import {assessReview,basisLeads} from '../src/outline-audit.js'
import {verifyWrite} from '../src/outline-sync.js'

const target={id:'shen',title:'沈枝',subject:'林澈',module:'core@2.state'}
const source={outline_target:target,chapters:[{number:1,paragraphs:['林澈关上灯。']}]}
const plan={checks:[],revision:0}
const fact={claim:'林澈关上灯',method:'亲见',cite:'c1p1'}
const found={previous:[],premise:fact}
const create={op:'create',topic:'灯的操作',stance:'相信'}
const correction={decision:'approved',correction:'原意误读',reason:'旧档把已经发生的动作误读为需要或准备，原文明写已经关灯。'}
const approve={items:{r1:{decision:'approved',reason:'直接见证'}},coverage:{f1:{match:'r1',reason:'同一判断'}}}
function fixture(content){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-sync-'))),path=join(root,'book')
  const {db}=createBook(path)
  if(content)db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(content)
  db.close()
  return {path,state:join(root,'team'),brief:'核对沈枝对林澈的当前认知，更新到人物档案。档案编号 shen。',outline_target:target}
}

test('the same passage or an earlier one cannot promote a paraphrase or override an unchallenged method',()=>{
  const current={target:'林澈',topic:'灯的操作',conclusion:'林澈已关灯',method:'未知',stance:'相信'}
  const slot={key:'lamp',ref:'p1',proof:[{chapter:2,paragraph:1}],current}
  const plan={checks:[slot]}
  const src={...source,chapters:[1,2,3].map(number=>({number,document_id:9-number,version_id:number,paragraphs:['林澈关上灯。']}))}
  const step=(chapter,action,method='亲见',seen='亲见',claim=fact.claim)=>{
    const prior={key:'lamp',structured:current}
    const value={...current,method,conclusion:claim}
    const diff={review_items:[{ref:'r1',key:'lamp',sources:[1],op:'update'},{ref:'r2',key:'next',sources:[1],op:'create'}],
      changes:[{before:{entries:[prior]},after:{entries:[{...prior,structured:value},{key:'next',structured:value}],
        evidence:[{document_id:9-chapter,version_id:chapter,paragraph:1,quote:'林澈关上灯。'}]}}]}
    const scan={previous:[{ref:'p1',key:'lamp',action}],findings:[{claim,method:seen,stance:'相信',evidence:{chapter,paragraph:1}}]}
    const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
    const request=syncRequest(options,{outline_action:'review',audit_scan:scan},src,plan,{snapshot:{diff}})
    const data=JSON.parse(request.messages[0].content[0].text)
    function verdict(r1){
      return syncVerdict(plan,diff,{items:{r1,r2:approve.items.r1},coverage:{}},[],scan,src)
    }
    const single=syncRequest({...options,provider:'deepseek-account'},{outline_action:'review',audit_scan:scan},
      {...src,author_request:{selection_id:'part'}},plan,{snapshot:{diff}})
    const fields=verdictFields(single)
    const check=row=>syncVerdict(plan,diff,{
      r1_decision:'approved',r1_reason:'已有证据表明旧值不符',r2_decision:'approved',r2_reason:'有依据',
      f1_match:'r2',f1_reason:'同一判断',...row
    },[{...scan.findings[0],ref:'f1'}],scan,src,fields)
    return {data,verdict,forms:request.tools[0].parameters.properties.items.properties,fields,check}
  }
  const corrected={...approve.items.r1,correction:'途径误判'}
  for(const chapter of [1,2]){
    for(const blocked of [step(chapter,'keep'),step(chapter,'change','亲见','听闻')]){
      assert.deepEqual(blocked.data.blocked,['r1'])
      assert.throws(()=>blocked.verdict(corrected),/独立初读/)
      assert.equal(blocked.verdict({decision:'rejected',reason:'途径旧值无误'}).items[1].decision,'approved')
    }
    const rewording=step(chapter,'change','未知','未知','林澈把灯关了')
    assert.throws(()=>rewording.verdict(approve.items.r1),/correction/)
    assert.throws(()=>rewording.verdict(corrected),/correction/)
    const change=step(chapter,'change','亲见','亲见',current.conclusion)
    assert.deepEqual(change.data.blocked,[])
    assert.ok(change.forms.r1.required.includes('correction'))
    assert.ok(!change.forms.r2.properties.correction)
    assert.deepEqual(change.fields.r1_correction,['途径误判','不成立'])
    assert.ok(!change.fields.r2_correction)
    assert.throws(()=>change.check({}),/遗漏/)
    assert.throws(()=>change.check({r2_correction:'途径误判'}),/审查表/)
    assert.throws(()=>change.check({r1_correction:'原意误读'}),/审查表/)
    assert.throws(()=>change.check({r1_correction:'不成立'}),/correction/)
    const {items}=change.check({r1_correction:'途径误判'})
    assert.match(items[0].reason,/途径误判/)
    assert.equal(items[1].reason,'有依据')
    assert.throws(()=>change.verdict({...corrected,reason:' '}),/理由/)
    const granted=change.verdict(corrected).items[0]
    assert.match(granted.reason,/途径误判/)
    assert.ok(!('correction' in granted))
  }
  const later=step(3,'keep')
  assert.equal(later.verdict(approve.items.r1).items[0].decision,'approved')
  assert.ok(!later.forms.r1.properties.correction)
})

test('repair references restart each round and a reviewer gets a clean set of compatible slots',()=>{
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const current={target:'林澈',topic:'灯的操作',conclusion:'林澈关上灯',method:'亲见',stance:'相信'}
  const prior={revision:1,checks:[{ref:'p1',key:'old',proof:[{chapter:1,paragraph:1}],current},
    {ref:'p2',key:'doubt',current:{...current,stance:'不确定'}},{ref:'p3',key:'rumor',current:{...current,method:'听闻'}}]}
  const point={chapter:1,paragraph:1,quote:'林澈关上灯。'}
  const carry={previous:[],findings:[{ref:'f12',key:'private',unsupported:true,reason:'旧审 r1 认为 c1p1 属 f12 所指 p3',
    claim:current.conclusion,method:'亲见',stance:'相信',evidence:point}]}
  const body=req=>JSON.parse(req.messages[0].content[0].text)
  const proposal=syncRequest(options,{outline_action:'propose'},source,prior,{gaps:carry})
  const [row]=body(proposal).work.findings
  assert.equal(row.ref,'f1')
  assert.match(row.feedback,/c1p1/)
  assert.doesNotMatch(row.feedback,/r1|f12|p3/)
  assert.deepEqual(row.evidence,point)
  const scan={previous:[],findings:[]}
  const diff={review_items:[],changes:[]}
  const verdict=syncRequest(options,{outline_action:'review',audit_scan:scan},source,prior,{snapshot:{diff,carry}})
  const judged=body(verdict)
  assert.deepEqual(judged.findings,[{ref:'f1',claim:current.conclusion,method:'亲见',stance:'相信',evidence:point}])
  assert.deepEqual(verdict.tools[0].parameters.properties.coverage.properties.f1.properties.match.enum,['missing','unsupported','p1'])
  assert.doesNotMatch(JSON.stringify(judged),/旧审|private|unsupported/)
  assert.equal(carry.findings[0].ref,'f12')
})

test('discovery references are mandatory, citations are selected from the frozen manuscript',()=>{
  assert.throws(()=>syncScan(plan,source,{...found,premise:{...fact,cite:'c2p1'}}),/cite/)
  const gaps=syncScan(plan,source,found)
  const submit=changes=>syncProposal(source,{},plan,gaps,{changes})
  assert.throws(()=>submit({}),/遗漏/)
  assert.throws(()=>submit({f2:create}),/编号/)
  assert.throws(()=>submit({f1:create,f2:create}),/多余/)
  const {proposal,dispositions}=submit({f1:create})
  assert.deepEqual(proposal.changes[0].evidence,[{chapter:1,paragraph:1,quote:'林澈关上灯。'}])
  assert.equal(dispositions[0].ref,'f1')
  assert.equal(proposal.changes[0].operations[0].key,dispositions[0].key)
})

test('independent judgments beyond three survive, including explicit uncertainty that a writer cannot erase',()=>{
  const manuscript={...source,chapters:[{number:1,paragraphs:['林澈关上灯。','沈枝仍不确定林澈是不是灯塔的主人。']}]}
  const fourth={claim:'林澈是灯塔的主人',method:'未知',stance:'不确定',cite:'c1p2'}
  const gaps=syncScan(plan,manuscript,{...found,
    inference:{...fact,claim:'林澈不需要灯光',method:'推断'},
    secondary:{...fact,claim:'林澈在灯旁'},additional:[fourth]})
  assert.equal(gaps.findings.length,4)
  assert.equal(gaps.findings[3].stance,'不确定')
  const changes={f1:create,f2:{...create,topic:'照明需要'},f3:{...create,topic:'位置'}}
  const submit=stance=>syncProposal(manuscript,{},plan,gaps,{changes:{...changes,f4:{op:'create',topic:'灯塔归属',stance}}})
  assert.throws(()=>submit('相信'),/态度/)
  const {proposal}=submit('不确定')
  const last=proposal.changes[0].operations[3]
  assert.equal(last.structured.stance,'不确定')
  assert.equal(proposal.changes[0].evidence[last.sources[0]-1].paragraph,2)
  const check=stance=>syncVerdict({checks:[{ref:'p1',key:'old',current:{method:'未知',stance}}]},
    {review_items:[]},{items:{},coverage:{f1:{match:'p1',reason:'同题'}}},[{...gaps.findings[3],ref:'f1'}])
  assert.equal(check('相信').coverage[0].key,'')
  assert.equal(check('不确定').coverage[0].key,'old')
})

test('scoped requests keep model settings, withhold proposals and bind only selected passages',()=>{
  const options={provider:'fixture',model:'daily',reasoningEffort:'high',maxTokens:4800,
    tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const ref={key:'old',ref:'p1'}
  const proposer=syncRequest(options,{outline_action:'propose'},source,{checks:[ref]},
    {gaps:{previous:[{...ref,action:'retire',reason:'旧前提不成立'}],findings:[]}})
  const retire=proposer.tools[0].parameters.properties.retire.items.properties
  assert.match(retire.cite.description,/编号/)
  assert.match(retire.cite.description,/c[0-9]+p[0-9]+/)
  assert.match(retire.prior.description,/旧/)
  const raw='字'.repeat(299)+'🌲'+'林澈关上灯'
  const manuscript={...source,chapters:[{number:3,paragraphs:[raw]}]}
  const request=syncRequest(options,{outline_action:'review'},manuscript,plan,{gaps:{reason:'private'},snapshot:{diff:'private'}})
  assert.equal(request.reasoningEffort,options.reasoningEffort)
  assert.equal(request.maxTokens,4800)
  assert.deepEqual(request.tools.map(t=>t.name),['lg_outline_scan'])
  assert.doesNotMatch(JSON.stringify(request.messages),/private/)
  const body=JSON.parse(request.messages[0].content[0].text)
  assert.equal(Object.values(body.passages).join(''),raw)
  assert.equal(body.passages['c3p1-1'][0]+body.passages['c3p1-1'][1],'🌲')
  const select=cite=>syncScan(plan,manuscript,{previous:[],premise:{...fact,cite}})
  assert.equal(select('c3p1-1：林澈关上灯').findings[0].evidence.quote,'林澈关上灯')
  assert.throws(()=>select('c3p1-1：改写过的引文'),/引文/)
  assert.throws(()=>select('第3章第1段'),/cite/)
  assert.throws(()=>select('ch3p1'),/cite/)
  assert.throws(()=>select('ch3p2'),/cite/)
  assert.throws(()=>select('3-1'),/cite/)
  const single=syncScan(plan,source,{previous:[],premise:{...fact,cite:'第1章第1段'}})
  assert.deepEqual(single,syncScan(plan,source,found))
  assert.deepEqual(single,syncScan(plan,source,{previous:[],premise:{...fact,cite:'ch1p1'}}))
})

test('blind reviewers receive the old premise and only the proposed counterevidence for a withdrawal',()=>{
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const prior={ref:'p1',key:'first',current:{target:'林澈',topic:'渡口失火的后果',conclusion:'林澈死于失火',stance:'相信',method:'听闻'}}
  const other={ref:'p2',key:'second',current:{...prior.current,topic:'渡口失火时的位置',conclusion:'林澈曾到渡口'}}
  const old={revision:2,checks:[prior,other]}
  const later={...source,chapters:[{number:3,document_id:34,version_id:83,paragraphs:['旧闻。','她亲眼看见林澈推门回来。']}]}
  const scan={previous:[{ref:'p1',key:'first',action:'retire'},{ref:'p2',key:'second',action:'keep'}],findings:[]}
  const diff={changes:[{before:{entries:[{key:'first',structured:prior.current},{key:'second',structured:other.current}]},
    after:{entries:[{key:'second',structured:other.current}],evidence:[
      {document_id:34,version_id:83,paragraph:1,quote:'旧闻。'},
      {document_id:34,version_id:83,paragraph:2,quote:'她亲眼看见林澈推门回来。'}]}}],
    review_items:[{ref:'r1',key:'first',op:'retire',sources:[2]}]}
  const blind=syncRequest(options,{outline_action:'review'},later,old,{snapshot:{diff}})
  const body=req=>JSON.parse(req.messages[0].content[0].text)
  assert.equal(body(blind).candidates,undefined)
  const verdict=syncRequest(options,{outline_action:'review',audit_scan:scan},later,old,{snapshot:{diff}})
  assert.deepEqual(body(verdict).candidates,[{ref:'r1',op:'retire',prior:'p1',withdraw:prior.current,
    counterevidence:[{chapter:3,paragraph:2,quote:'她亲眼看见林澈推门回来。'}]}])
  assert.match(verdict.system,/counterevidence/)
  const daily={...options,provider:'deepseek-account',reasoningEffort:'max',maxTokens:49152}
  const picked={...later,author_request:{selection_id:'part'}}
  const step=(t,o=daily)=>syncRequest(o,{outline_action:'review',...t},picked,old,{snapshot:{diff}})
  for(const token_recovery of [false,true]){
    const blind=step({token_recovery})
    assert.equal(blind.maxTokens,24576)
    assert.equal(blind.reasoningEffort,'high')
    assert.equal(body(blind).candidates,undefined)
    assert.equal(step({token_recovery},{...daily,maxTokens:9000}).maxTokens,9000)
  }
  assert.equal(step({outline_action:'discover'}).maxTokens,16384)
  assert.equal(step({outline_action:'discover',token_recovery:true}).reasoningEffort,'off')
  assert.equal(step({token_recovery:true},{...daily,reasoningEffort:'off'}).reasoningEffort,'off')
  assert.equal(step({audit_scan:scan}).maxTokens,24576)
  assert.equal(step({audit_scan:scan},{...daily,maxTokens:9000}).maxTokens,9000)
  assert.equal(step({audit_scan:scan,token_recovery:true}).maxTokens,16384)
  assert.equal(step({audit_scan:scan,token_recovery:true}).reasoningEffort,'off')
  assert.deepEqual(body(verdict).current.map(p=>p.ref),['p1','p2'])
  assert.deepEqual(Object.keys(verdict.tools[0].parameters.properties.items.properties),['r1'])
})

test('a quoted passage identifier inside an unsupported finding is not a prior-item reference',()=>{
  const gaps=syncScan(plan,source,{previous:[],premise:fact})
  const defer=reason=>syncProposal(source,{},plan,gaps,{changes:{f1:{op:'defer',reason}}})
  const reason='c13p13 只写认出故人，c13p11-2 的评价出自旁人，未说明本人知道。'
  assert.equal(defer(reason).dispositions[0].reason,reason)
  for(const hint of ['p13','f2','c13p13 见 p3','c13p13与f2','c13p13 是同义复述'])
    assert.throws(()=>defer(hint),/同义发现/)
})

test('a no-op repair cannot cover a newer method or a changed stance with the old judgment',()=>{
  const current={target:'林澈',topic:'灯的操作',conclusion:fact.claim,method:'推断',stance:'相信'}
  const p={ref:'p1',key:'old',current,proof:[{chapter:1,paragraph:1}]}
  const gaps={previous:[],findings:[{claim:fact.claim,method:'转述',stance:'相信',
    evidence:{chapter:1,paragraph:2,quote:'林澈说是他关的灯。'}}]}
  const covered={op:'covered',by:'p1'}
  const run=(f1,f=gaps.findings)=>syncProposal(source,{}, {checks:[p]},{previous:[],findings:f},{changes:{f1}})
  assert.throws(()=>run(covered),/f1 与 p1 获知方式或态度不同/)
  assert.throws(()=>run(covered,[{...gaps.findings[0],method:'推断',stance:'不确定'}]),/态度不同/)
  assert.equal(run({op:'defer',reason:'c1p2 未交代说话对象。'}).dispositions[0].op,'defer')
  assert.equal(run(covered,[{...gaps.findings[0],method:'推断'}]).dispositions[0].key,'old')
  const other={...gaps.findings[0],claim:'林澈找到了钥匙'}
  const mixed=syncProposal(source,{},{checks:[p]}, {...gaps,findings:[...gaps.findings,other]},
    {changes:{f1:covered,f2:{op:'create',topic:'钥匙的去向',stance:'相信'}}})
  assert.equal(mixed.dispositions[1].op,'create')
})

test('duplicates need a retained or proposed destination, not another deferral',()=>{
  const gaps=syncScan(plan,source,{...found,secondary:{...fact,claim:'林澈把灯关了'}})
  const duplicate={op:'covered',by:'f1'}
  const submit=f1=>syncProposal(source,{},plan,gaps,{changes:{f1,f2:duplicate}})
  assert.throws(()=>submit({op:'covered',by:'f2'}),/不能循环/)
  for(const by of ['f1、f2','p1 f2',['f2'],'p0','c2p3'])
    assert.throws(()=>submit({op:'covered',by}),/只能填一个编号/)
  assert.throws(()=>submit({op:'defer',reason:'证据不足'}),/没有实际承接/)
  assert.throws(()=>submit({op:'defer',reason:'和 f2 重复'}),/同义/)
  const {dispositions}=submit(create)
  assert.equal(dispositions[0].key,dispositions[1].key)
})

test('a rejected row cannot cover an observation and a receipt must match the actual head',()=>{
  const diff={review_items:[{ref:'r1',key:'lamp',op:'create'}],changes:[{after:{entries:[{key:'lamp',structured:fact}]}}]}
  const rejected={items:{r1:{decision:'rejected',reason:'拒绝'}},coverage:approve.coverage}
  assert.equal(syncVerdict(plan,diff,rejected,[{ref:'f1',method:'亲见'}]).coverage[0].key,'')
  assert.equal(syncVerdict(plan,diff,approve,[{ref:'f1',method:'推断'}]).coverage[0].key,'')
  assert.equal(syncVerdict(plan,diff,approve,[{ref:'f1',method:'亲见'}]).coverage[0].key,'lamp')
  assert.throws(()=>verifyWrite({revision:1,item:{entries:[]}},diff,{approved:['r1'],audit:{revision:0}}),/不符/)
})

test('one LG action drives discovery, correction, blind review and verified commit exactly once',async()=>{
  const run=await runOutlineCase({...fixture(),replay:true,sync(step,data,task,n){
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].claim,fact.claim)
      if(!n)return {changes:{}}
      assert.match(data.correction,/遗漏/)
      return {changes:{f1:create}}
    }
    if(step==='lg-team-belief-verdict'){
      assert.equal(data.candidates[0].value.conclusion,fact.claim)
      return approve
    }
    assert.ok(['lg-team-belief-discover','lg-team-belief-review'].includes(step))
    assert.equal(data.work,undefined)
    assert.equal(data.candidates,undefined)
    assert.equal(data.findings,undefined)
    return found
  }})
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,3)
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.equal(run.receipts[0].status,'written')
  assert.equal(run.receipts[0].revision,1)
  assert.equal(run.receipts[0].rounds[0].written[0].value.conclusion,fact.claim)
  assert.equal(run.errors.length,1)
})

function lastReading({late=true,after=false,repeat=false}={}){
  const lateFact={claim:'林澈拿走钥匙',method:'亲见',stance:'相信',cite:repeat?'c1p1':'c1p2'}
  const extra={claim:'林澈登船',method:'亲见',stance:'相信',cite:'c1p3'}
  const defer={op:'defer',reason:'关灯动作是否看清须独立核实'}
  const missed={match:'missing',reason:'确有独立信息，尚无对应记录'}
  const text='沈枝看见林澈关灯'+(repeat?'并拿走钥匙':'')+'。\n\n沈枝见林澈拿走钥匙。\n\n她又看见林澈登船。'
  const extraRound=late&&!repeat
  return runOutlineCase({...fixture(text),rounds:extraRound?4:3,replay:true,
    sync(step,data,task){
      const r=task.outline_round
      if(step==='lg-team-belief-discover')return found
      if(step==='lg-team-belief-propose'){
        if(r!==3)return {changes:{f1:defer}}
        assert.deepEqual(data.work.findings.map(x=>x.claim),[lateFact.claim])
        return {changes:{f1:{...create,topic:'钥匙去向'}}}
      }
      if(step==='lg-team-belief-review'){
        assert.equal(data.work,undefined)
        if(r===3)return {previous:[],premise:lateFact,...after&&{secondary:extra}}
        return {...found,...r===2&&late&&{secondary:lateFact}}
      }
      if(r===3)return {items:approve.items,coverage:{...approve.coverage,...after&&{f2:missed}}}
      return {items:{},coverage:{f1:missed,...r===2&&late&&{f2:missed}}}
    }})
}

test('a last blind discovery on new evidence gets its own proposal, without reopening older disputes',async()=>{
  const run=await lastReading()
  const [receipt,replayed]=run.receipts
  assert.deepEqual(receipt,replayed)
  assert.equal(receipt.revision,1)
  assert.equal(receipt.status,'author')
  assert.deepEqual(receipt.gaps.findings.map(x=>x.claim),[fact.claim])
  assert.deepEqual(receipt.rounds.map(r=>r.written.length),[0,0,0,1])
  assert.equal(receipt.rounds.at(-1).written[0].value.conclusion,'林澈拿走钥匙')
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,9)
})

test('a resolved last omission can finish, while a budget too small for a new review remains partial',async()=>{
  const late={claim:'林澈带走钥匙',method:'亲见',stance:'相信',cite:'c1p2'}
  const missed={match:'missing',reason:'仍缺该独立事项'}
  for(const limited of [false,true]){
    const run=await runOutlineCase({...fixture('沈枝亲眼看见林澈关灯。\n\n她还看到林澈带走了钥匙。'),
      rounds:limited?3:4,...limited&&{requestLimit:12},
      sync(step,data,task){
        const r=task.outline_round
        if(step==='lg-team-belief-discover')return found
        if(step==='lg-team-belief-propose')return {changes:{f1:r<2?
          {op:'defer',reason:'现场动作者需再次核实'}:r===2?create:{...create,topic:'钥匙去向'}}}
        if(step==='lg-team-belief-review')return r<2?found:r===2?
          {...found,secondary:late}:{previous:[{ref:'p1',action:'keep',reason:'关灯不变'}],premise:late}
        return r<2?{items:{},coverage:{f1:missed}}:r===2?
          {items:approve.items,coverage:{...approve.coverage,f2:missed}}:approve
      }})
    const [receipt]=run.receipts
    assert.equal(receipt.status,limited?'author':'written')
    assert.equal(receipt.revision,limited?1:2)
    assert.equal(receipt.count,receipt.revision)
    if(limited)assert.equal(receipt.gaps.findings[0].claim,late.claim)
    else{
      assert.equal(receipt.rounds.at(-1).supplement,true)
      assert.equal(receipt.gaps,undefined)
    }
  }
})

test('the bounded addendum cannot start another repair chain or hide new omissions',async()=>{
  const [receipt]=(await lastReading({after:true})).receipts
  assert.equal(receipt.status,'author')
  assert.equal(receipt.count,1)
  assert.deepEqual(new Set(receipt.gaps.findings.map(f=>f.claim)),new Set([fact.claim,'林澈登船']))
})

test('repeated gaps and other wordings at an already considered location stop at the normal limit',async()=>{
  for(const options of [{late:false},{repeat:true}]){
    const [receipt]=(await lastReading(options)).receipts
    assert.equal(receipt.status,'author')
    assert.equal(receipt.rounds.length,3)
    assert.equal(receipt.count,0)
    assert.equal(receipt.gaps.findings.length,options.repeat?2:1)
  }
})

test('independent discovery after an empty proposal spawns a new writer and a new blind reviewer',async()=>{
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[]}
    if(step==='lg-team-belief-propose')return {changes:task.outline_round?{f1:create}:{}}
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      return found
    }
    return task.outline_round?approve:{items:{},coverage:{f1:{match:'missing',reason:'未提议'}}}
  }})
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,5)
  assert.equal(run.receipts[0].rounds.length,2)
  assert.equal(run.receipts[0].count,1)
})

test('preview never advances the head even when an independent reviewer approves',async()=>{
  const run=await runOutlineCase({...fixture(),commit:false,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create}}
    if(step==='lg-team-belief-verdict')return approve
    return found
  }})
  assert.equal(run.receipts[0].status,'preview')
  assert.equal(run.receipts[0].revision,0)
  assert.equal(run.receipts[0].count,0)
})

test('a reversal reuses the old key, a new inference gets its own review and both survive readback',async()=>{
  const config=fixture()
  const first=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:[],premise:{...fact,claim:'林澈准备关灯',method:'推断'}}
  }})
  const old=first.receipts[0].rounds[0].written[0].key
  const second=await runOutlineCase({...config,state:join(config.state,'followup'),sync(step,data){
    assert.equal(data.current[0].current.conclusion,'林澈准备关灯')
    if(step==='lg-team-belief-propose')return {changes:{
      f1:{op:'update',prior:'p1',stance:'相信'},f2:{op:'create',topic:'照明需要',stance:'相信'}
    }}
    if(step==='lg-team-belief-verdict')return {
      items:{r1:correction,r2:{decision:'approved',reason:'独立推断'}},
      coverage:{...approve.coverage,f2:{match:'r2',reason:'另项登记'}}
    }
    assert.equal(data.candidates,undefined)
    return {previous:[{ref:'p1',action:'change',reason:'意图已经成为动作'}],premise:fact,
      inference:{claim:'林澈暂时不需要灯光',method:'推断',cite:'c1p1'}}
  }})
  const [a,b]=second.receipts[0].rounds[0].written
  assert.equal(a.key,old)
  assert.notEqual(b.key,a.key)
  assert.deepEqual([a.value.method,b.value.method],['亲见','推断'])
  assert.deepEqual(a.evidence,[{chapter:1,paragraph:1}])
  assert.deepEqual(b.evidence,[{chapter:1,paragraph:1}])
  assert.equal(second.receipts[0].revision,2)
})

for(const duplicate of [true,false])test('sharing a citation and method alone never closes a new finding, duplicate = '+duplicate,async()=>{
  const other={...fact,claim:duplicate?'林澈把灯关了':'林澈拿走钥匙'}
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      assert.equal(data.bindings,undefined)
      return task.outline_round?{previous:[{ref:'p1',action:'keep',reason:'关灯仍成立'}]}:
        {previous:[],secondary:other}
    }
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].claim,task.outline_round?other.claim:fact.claim)
      return {changes:{f1:!task.outline_round?create:duplicate?{op:'covered',by:'p1'}:{...create,topic:'钥匙去向'}}}
    }
    if(!task.outline_round)return {items:approve.items,coverage:{...approve.coverage,f2:{match:'r1',reason:'同一段看到'}}}
    return duplicate?{coverage:{f1:{match:'p1',reason:'两种说法都是关灯'}}}:approve
  }})
  const result=run.receipts[0]
  assert.equal(result.status,'written')
  assert.equal(result.rounds.length,2)
  assert.equal(result.revision,duplicate?1:2)
  assert.match(run.tasks[2].artifact.gaps.findings[0].reason,/同义确认/)
  if(!duplicate)assert.equal(result.rounds[1].written[0].value.conclusion,other.claim)
})

test('denying membership and affirming its exact negative need a blind repair agreeing on the same retained item',async()=>{
  const assertion={claim:'林澈是守灯人',method:'推断',stance:'否认',cite:'c1p1'}
  const negative={...assertion,claim:'林澈不是守灯人',stance:'相信'}
  const manuscript='沈枝核过值守簿，断定林澈不是守灯人。'
  const run=await runOutlineCase({...fixture(manuscript),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[],inference:assertion}
    if(step==='lg-team-belief-propose'){
      return {changes:{f1:task.outline_round?{op:'covered',by:'p1'}:{op:'create',topic:'是否守灯',stance:'否认'}}}
    }
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      return task.outline_round?{previous:[{ref:'p1',action:'keep',reason:'原判断仍适用'}]}:
        {previous:[],inference:negative}
    }
    return task.outline_round?{coverage:{f1:{match:'p1',reason:'否认是与相信不是两种方式表达同一判断'}}}:
      {items:approve.items,coverage:{...approve.coverage,f2:{match:'r1',reason:'否定形式不同，另行核实'}}}
  }})
  const receipt=run.receipts[0]
  assert.equal(receipt.status,'written')
  assert.equal(receipt.revision,1)
  assert.equal(receipt.rounds.length,2)
  assert.equal(receipt.rounds[0].written[0].value.stance,'否认')
  assert.equal(run.tasks.at(-1).artifact.coverage[0].restates,receipt.rounds[0].written[0].key)
})

test('same-citation descriptions need separate writer and reviewer agreement even with another live issue',async()=>{
  const assertion={claim:'林澈是怯懦者',method:'推断',stance:'否认',cite:'c1p1'}
  const negative={...assertion,claim:'林澈不是怯懦之人',stance:'相信'}
  const manuscript='沈枝心想，怯懦二字绝不属于林澈。\n\n沈枝看着林澈关上灯。'
  const other={...fact,cite:'c1p2',stance:'相信'}
  const run=await runOutlineCase({...fixture(manuscript),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[],inference:assertion}
    if(step==='lg-team-belief-propose')return {changes:task.outline_round?
      {f1:{op:'covered',by:'p1'},f2:create}:{f1:{op:'create',topic:'是否怯懦',stance:'否认'}}}
    if(step==='lg-team-belief-review')return task.outline_round?
      {previous:[{ref:'p1',action:'keep',reason:'性格判断未变'}],premise:other}:
      {previous:[],inference:negative,additional:[other]}
    return task.outline_round?{items:approve.items,coverage:{
      f1:{match:'p1',reason:'同一句的性格评价，只改了否定表达'},
      f2:{match:'r1',reason:'亲眼看到的另一个动作'}}}:
      {items:approve.items,coverage:{f1:{match:'r1',reason:'明确否定这种评价'},
        f2:{match:'missing',reason:'另核对否定表达'},f3:{match:'missing',reason:'遗漏动作'}}}
  }})
  const receipt=run.receipts[0]
  assert.equal(receipt.status,'written')
  assert.equal(receipt.revision,2)
  assert.deepEqual(receipt.rounds.map(r=>r.written.length),[1,1])
  assert.equal(run.tasks.at(-1).artifact.coverage[0].restates,receipt.rounds[0].written[0].key)
})

test('descriptive denial variants require the same literal stem, evidence and method',()=>{
  const proof={chapter:1,paragraph:1,quote:'沈枝说，怯懦二字不属于林澈。'}
  const value={target:'林澈',conclusion:'林澈不是怯懦之人',method:'听闻',stance:'相信'}
  const finding={ref:'f1',claim:'林澈是怯懦者',method:'听闻',stance:'否认',evidence:proof}
  function check(f={},p=proof){
    return syncVerdict({checks:[{ref:'p1',key:'trait',current:value,proof:[p]}]},
      {review_items:[]},{coverage:{f1:{match:'p1',reason:'核对'}}},[{...finding,...f}]).coverage[0]
  }
  assert.equal(check().restates,'trait')
  for(const p of [{...proof,chapter:2},{...proof,paragraph:2},{...proof,quote:proof.quote.slice(1)}])
    assert.equal(check({},p).restates,undefined)
  for(const f of [{stance:'不确定'},{method:'未知'},{claim:'林澈是怯战者'},{claim:'林澈是传闻中的怯懦者'},
    {claim:'林舟是怯懦者'},{claim:'林澈是怯懦'}])
    assert.equal(check(f).restates,undefined)
  const unrelated={...proof,quote:'沈枝有个想法。'}
  assert.equal(check({evidence:unrelated},unrelated).restates,undefined)
})

test('membership paraphrases cannot hide uncertainty, a different predicate, a new source or another chapter',()=>{
  const same={ref:'f1',claim:'林澈不是船主',method:'推断',stance:'相信',evidence:{chapter:1,paragraph:1}}
  const accepted={target:'林澈',conclusion:'林澈是船主',method:'推断',stance:'否认'}
  const check=(patch={},old={})=>syncVerdict({checks:[{ref:'p1',key:'old',current:{...accepted,...old},
    proof:[{chapter:1,paragraph:2}]}]},{review_items:[]},{coverage:{f1:{match:'p1',reason:'复述'}}},[{...same,...patch}]).coverage[0]
  assert.equal(check().restates,'old')
  assert.equal(check({stance:'否认',claim:'林澈是船主'},{stance:'相信',conclusion:'林澈不是船主'}).restates,'old')
  for(const patch of [{stance:'不确定'},{stance:'怀疑'},{method:'听闻'},{claim:'林澈不是舵手'},
    {claim:'林澈是船主'},{claim:'林澈并不是船主'},{evidence:{chapter:2,paragraph:1}}]){
    assert.equal(check(patch).restates,undefined)
  }
  assert.equal(check({claim:'林澈不是不是船主'},{conclusion:'林澈是不是船主'}).restates,undefined)
})

test('a repeat can be recorded during independent repair without rewriting a firsthand judgment',async()=>{
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-propose')return {changes:{f1:task.outline_round?{op:'covered',by:'p1'}:create}}
    if(step==='lg-team-belief-review'){
      assert.equal(data.candidates,undefined)
      assert.equal(data.work,undefined)
      return task.outline_round?{previous:[{ref:'p1',action:'keep',reason:'亲见判断未变'}]}:
        {previous:[],inference:{claim:'林澈把灯关了',method:'推断',stance:'相信',cite:'c1p1'}}
    }
    if(!task.outline_round)return {items:approve.items,coverage:{...approve.coverage,
      f2:{match:'r1',reason:'核实发现这不是原获知方式'}}}
    return {coverage:{f1:{match:'restates:p1',reason:'同一盏灯同一次熄灭，无新增过程'}}}
  }})
  const receipt=run.receipts[0]
  assert.equal(receipt.status,'written')
  assert.equal(receipt.count,1)
  assert.equal(receipt.revision,1)
  const [row]=run.tasks.at(-1).artifact.coverage
  assert.equal(row.key,'')
  assert.equal(row.restates,receipt.rounds[0].written[0].key)
  assert.equal(receipt.rounds[0].written[0].value.method,'亲见')
})

test('an uncorroborated restatement cannot cover a different place, method or independent inference',()=>{
  const prior={ref:'p1',key:'a',current:{...fact,method:'亲见',stance:'相信'},proof:[{chapter:1,paragraph:2}]}
  const input={coverage:{f1:{match:'restates:p1',reason:'同一件事'}}}
  const read=(chapter,paragraph)=>syncVerdict({checks:[prior]},{review_items:[]},input,
    [{ref:'f1',method:'推断',stance:'相信',evidence:{chapter,paragraph}}]).coverage[0]
  assert.equal(read(2,3).restates,undefined)
  assert.equal(read(1,1).restates,undefined)
  assert.equal(read(1,3).restates,'a')
  const point={claim:'林澈把灯关了',method:'推断',stance:'相信',evidence:{chapter:1,paragraph:3,quote:'灯灭了'}}
  const person={key:'a',facet:'knowledge',structured:{target:'林澈',method:'亲见',stance:'相信'}}
  const diff={review_items:[],changes:[{before:{entries:[person]},after:{entries:[person]}}]}
  const verdict={items:[],coverage:[read(1,3)]}
  const review=(key,finding=point,fresh=[])=>assessReview({subject:'林澈',findings:fresh,
    previous:[{key:'a',action:'keep'}]},diff,{findings:[finding],restatements:[{finding,key}]},verdict)
  assert.equal(review('a').gaps,undefined)
  assert.equal(review('b').gaps.findings.length,1)
  assert.equal(review('a',{...point,stance:'不确定'}).gaps.findings.length,1)
  assert.equal(review('a',{...point,method:'传闻'}).gaps.findings.length,1)
  assert.equal(review('a',point,[point]).gaps.findings.length,1)
  person.suspended=true
  assert.equal(review('a').gaps.findings.length,1)
})

test('declining a finding does not lose it when the independent reviewer still sees a gap',async()=>{
  const run=await runOutlineCase({...fixture(),rounds:3,sync(step,data){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-review')return {previous:[]}
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].claim,fact.claim)
      return {changes:{f1:{op:'defer',reason:'认为是背景'}}}
    }
    return {items:{},coverage:{f1:{match:'missing',reason:'原文直接给出'}}}
  }})
  assert.equal(run.receipts[0].status,'author')
  assert.equal(run.receipts[0].revision,0)
  assert.equal(run.receipts[0].gaps.findings[0].claim,fact.claim)
})

for(const witnessed of [true,false])test('an unsolicited blind finding needs an independent disposition before dismissal, supported = '+witnessed,async()=>{
  const source='沈枝看见林澈走出了密室。'+(witnessed?'舟师当面告诉她：“是我把林澈带出来的。”':'门口没人知道是谁带他出来的。')
  const first={claim:'林澈走出了密室',method:'亲见',stance:'相信',cite:'c1p1'}
  const agent={claim:'林澈由舟师带出密室',method:'转述',stance:'相信',cite:'c1p1'}
  const run=await runOutlineCase({...fixture(source),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[],premise:first}
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      return task.outline_round?{previous:[{ref:'p1',action:'keep',reason:'已经出来'}]}:
        {previous:[],premise:first,secondary:agent}
    }
    if(step==='lg-team-belief-propose'){
      if(!task.outline_round)return {changes:{f1:{op:'create',topic:'是否脱困'}}}
      assert.equal(data.work.findings[0].claim,agent.claim)
      return {changes:{f1:witnessed?{op:'create',topic:'脱困的帮助者'}:{op:'dispute',reason:'原文明示无人得知'}}}
    }
    if(task.outline_round)return witnessed?approve:{coverage:{f1:{match:'unsupported',reason:'看不到帮助者也未被告知'}}}
    return {items:approve.items,coverage:{...approve.coverage,f2:{match:'unsupported',reason:'认为脱困已能覆盖，尚待确认'}}}
  }})
  const result=run.receipts[0]
  assert.equal(result.status,'written')
  assert.equal(result.revision,witnessed?2:1)
  assert.equal(result.rounds.length,2)
  assert.equal(run.tasks[2].artifact.gaps.findings[0].claim,agent.claim)
  if(witnessed)assert.equal(result.rounds[1].written[0].value.conclusion,agent.claim)
  else assert.equal(run.tasks.at(-1).artifact.coverage[0].unsupported,true)
})

test('a double dissent is recorded, one missed item never implies consent to drop it',async()=>{
  const run=await runOutlineCase({...fixture(),sync(step){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-review')return {previous:[]}
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'dispute',reason:'一次性的动作'}}}
    return {items:{},coverage:{f1:{match:'unsupported',reason:'没有证据表明持有人知道此事'}}}
  }})
  assert.equal(run.receipts[0].status,'no_change')
  assert.equal(run.tasks[1].artifact.dispositions[0].reason,'一次性的动作')
  assert.equal(run.tasks[2].artifact.coverage[0].unsupported,true)
})

test('interrupted follow-up review reports only the earlier verified commit',async()=>{
  const other={claim:'林澈暂时不需要灯光',method:'推断',cite:'c1p1'}
  const run=await runOutlineCase({...fixture(),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return found
    if(step==='lg-team-belief-propose')return {changes:{f1:task.outline_round?{...create,topic:'照明需要'}:create}}
    if(step==='lg-team-belief-review')return task.outline_round?null:{...found,inference:other}
    return {...approve,coverage:{...approve.coverage,f2:{match:'missing',reason:'缺少一个判断'}}}
  }})
  const [result]=run.receipts
  assert.equal(result.status,'interrupted')
  assert.equal(result.count,1)
  assert.equal(result.revision,1)
  assert.equal(result.gaps.findings[0].claim,other.claim)
  assert.equal(result.rounds[0].written[0].value.conclusion,fact.claim)
  assert.equal(result.unreviewed,run.tasks.at(-2).id)
})

test('a disputed withdrawal stays pending while valid independent changes reach a fresh reviewer',async()=>{
  const config=fixture('沈枝亲眼看见林澈关灯。\n\n她看到林澈登船，知道他已离开灯塔。')
  await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create,f2:{...create,topic:'是否留在塔里'}}}
    if(step==='lg-team-belief-verdict')return {
      items:{...approve.items,r2:{decision:'approved',reason:'当时在塔里'}},
      coverage:{...approve.coverage,f2:{match:'r2',reason:'灯塔停留'}}}
    return {previous:[],premise:fact,secondary:{claim:'林澈还在灯塔里',method:'亲见',cite:'c1p1'}}
  }})
  const keep={ref:'p1',action:'keep',reason:'此前动作不变'}
  const sail={claim:'林澈已登船',method:'亲见',cite:'c1p2'}
  const withdraw={prior:'p2',cite:'c1p2',reason:'登船时旧停留状态已不适用'}
  const second=await runOutlineCase({...config,state:join(config.state,'crossed'),rounds:2,sync(step,data,task){
    if(step==='lg-team-belief-discover')return {previous:[keep,{ref:'p2',action:'change',reason:'离开灯塔'}],premise:sail}
    if(step==='lg-team-belief-propose')return {changes:task.outline_round?{}:{f1:{...create,topic:'乘船'}},retire:[withdraw]}
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      return {previous:[keep,{ref:'p2',action:'remove',reason:'前提消失'},...task.outline_round?[{...keep,ref:'p3'}]:[]],
        ...!task.outline_round&&{premise:sail}}
    }
    assert.equal(data.candidates.length,1)
    if(!task.outline_round)return approve
    return {items:{r1:{decision:'approved',reason:'只退出已失效的停留状态'}},coverage:{}}
  }})
  assert.equal(second.errors.length,0)
  assert.deepEqual(second.receipts[0].rounds.map(r=>r.written.map(w=>w.op)),[['create'],['retire']])
  assert.equal(second.tasks[1].artifact.dispositions.at(-1).op,'defer')
  assert.equal(second.tasks[2].artifact.gaps.previous[0].action,'retire')
  assert.equal(second.main.items[0].entries.length,2)
})

test('retirement options are only the enumerated retire slots, not every item being changed',()=>{
  const checks=[{ref:'p1',key:'one'},{ref:'p2',key:'two'},{ref:'p3',key:'three'}]
  const gaps={findings:[],previous:[{key:'one',action:'retire'},{key:'two',action:'change'}]}
  const options={provider:'fixture',model:'daily',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const request=syncRequest(options,{outline_action:'propose'},source,{checks},{gaps})
  assert.deepEqual(request.tools[0].parameters.properties.retire.items.properties.prior.enum,['p1'])
  const submit=(prior,cite='c1p1')=>syncProposal(source,{},{checks},gaps,{changes:{},retire:[{prior,cite,reason:'旧前提不成立'}]})
  assert.throws(()=>submit('p2','c1p9'),/cite|段落/)
  assert.throws(()=>submit('p3'),/退出/)
  assert.throws(()=>submit('p8'),/退出|编号/)
  assert.equal(submit('p2').proposal.changes.length,0)
  assert.equal(submit('p2').dispositions[0].prior,'p2')
})

test('when a premise fails its dependent judgment may leave Main without rewriting the old history',async()=>{
  const config=fixture()
  const first=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create,f2:{...create,topic:'照明依赖'}}}
    if(step==='lg-team-belief-verdict')return {
      items:{...approve.items,r2:{decision:'approved',reason:'独立推断'}},
      coverage:{...approve.coverage,f2:{match:'r2',reason:'另项登记'}}
    }
    return {previous:[],premise:{...fact,claim:'林澈需要开灯',method:'推断'},
      inference:{claim:'林澈需要留在灯旁',method:'推断',cite:'c1p1'}}
  }})
  const second=await runOutlineCase({...config,state:join(config.state,'change'),sync(step,data){
    if(step==='lg-team-belief-propose')return {
      changes:{f1:{op:'update',prior:'p1',stance:'相信'}},
      retire:[{prior:'p2',cite:'c1p1',reason:'照明依赖的前提不再成立'}]
    }
    if(step==='lg-team-belief-verdict')return {
      items:{r1:correction,r2:{decision:'approved',correction:'旧项误归',reason:'原文只有关灯动作，未说明须留在灯旁'}},coverage:approve.coverage
    }
    return {previous:[{ref:'p1',action:'change',reason:'意图反转'},{ref:'p2',action:'remove',reason:'依赖前提消失'}],premise:fact}
  }})
  assert.equal(first.main.items[0].entries.length,2)
  assert.equal(second.main.items[0].entries.length,1)
  assert.equal(second.main.items[0].entries[0].key,first.main.items[0].entries[0].key)
  assert.deepEqual(second.receipts[0].rounds[0].written.map(w=>w.op),['update','retire'])
})

test('a single-level verdict is exhaustive, pins coverage and cannot invent an approval on an empty diff',()=>{
  const options={provider:'deepseek-account',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const scan=syncScan(plan,source,found),src={...source,author_request:{selection_id:'part'}}
  const findings=scan.findings.map(f=>({...f,ref:'f1'}))
  const diff={review_items:[],changes:[]}
  const result=syncRequest(options,{outline_action:'review',audit_scan:scan},src,plan,{snapshot:{diff}})
  const fields=verdictFields(result)
  assert.deepEqual(fields,{f1_match:['missing','unsupported'],f1_reason:null})
  assert.ok(!result.system.includes('不要传 items'))
  assert.equal(verdictFields(syncRequest(options,{outline_action:'review'},src,plan)),undefined)
  assert.equal(verdictFields(syncRequest(options,{outline_action:'review',audit_scan:scan},source,plan,{snapshot:{diff}})),undefined)
  const check=input=>syncVerdict(plan,diff,input,findings,scan,src,fields)
  const answer={f1_match:'missing',f1_reason:'没有对应记录'}
  assert.deepEqual(check(answer),{items:[],coverage:[{ref:'f1',key:'',reason:'没有对应记录'}]})
  assert.throws(()=>check({...answer,rejected:[]}),/删除多余的 1 个字段（rejected）/)
  assert.throws(()=>check({f1_match:'missing',privateText:'privateBody'}),e=>
    /缺少 f1_reason/.test(e.message)&&/多余的 1 个字段/.test(e.message)&&!e.message.includes('private'))
  for(const input of [null,[],{},approve,{...answer,items:{}},{...answer,r1_decision:'approved'},
    {f1_match:'missing'},{f1_match:'missing',f2_reason:'漏填'},{...answer,f1_reason:' '},
    {...answer,f1_reason:'过'.repeat(301)},{...answer,f1_match:'r1'},{...answer,f1_match:'restates:p1'}])
    assert.throws(()=>check(input),/审查表/)
})

test('a real but incompatible reference remains an open gap without erasing the other verdicts',()=>{
  const checks=[{ref:'p1',key:'rumor',current:{method:'听闻',stance:'不确定'}}]
  const light={key:'lamp',structured:{method:'亲见',stance:'相信'}}
  const diff={review_items:[{ref:'r1',key:'lamp',op:'create'}],changes:[{after:{entries:[light]}}]}
  const fields={r1_decision:['approved','rejected'],r1_reason:null,
    f1_match:['missing','unsupported','r1'],f1_reason:null,f2_match:['missing','unsupported'],f2_reason:null}
  const findings=[{ref:'f1',method:'亲见',stance:'相信'},{ref:'f2',method:'未知',stance:'不确定'}]
  const run=match=>syncVerdict({checks},diff,{r1_decision:'approved',r1_reason:'看到关灯',
    f1_match:'r1',f1_reason:'正是此项',f2_match:match,f2_reason:'仅结论相似'},findings,{},source,fields)
  for(const ref of ['p1','r1']){
    const result=run(ref)
    assert.equal(result.items[0].decision,'approved')
    assert.equal(result.coverage[0].key,'lamp')
    assert.equal(result.coverage[1].key,'')
    assert.match(result.coverage[1].reason,/未核实覆盖/)
    assert.ok(!result.coverage[1].unsupported)
  }
  for(const ref of ['p2','r2','restates:p1','f2','approved'])assert.throws(()=>run(ref),/审查表/)
})

test('later testimony can change the source of one belief without upgrading an independent inference',()=>{
  const src={...source,chapters:[{number:1,paragraphs:[
    '沈枝猜想，林澈是受船主所托才来的，大概还带了钥匙。',
    '船主向沈枝点头：“林澈是我请来的。”',
    '另一项尚未证实。'
  ]}]}
  const statement={claim:'林澈受船主邀请',method:'转述',stance:'相信',cite:'c1p2',earlier:'c1p1'}
  const inference={claim:'林澈带着钥匙',method:'推断',cite:'c1p1',stance:'怀疑'}
  const result=syncScan(plan,src,{previous:[],inference,statement})
  assert.deepEqual(result.findings.map(f=>[f.claim,f.method,f.evidence.paragraph]),
    [[inference.claim,'推断',1],[statement.claim,'转述',2]])
  assert.deepEqual(result.basis_history,[{claim:statement.claim,earlier:{chapter:1,paragraph:1,quote:src.chapters[0].paragraphs[0]},
    later:result.findings[1].evidence}])
  for(const bad of [{earlier:'c1p3'},{earlier:'c1p2'},{earlier:'c3p1'},{method:'推断'}])
    assert.throws(()=>syncScan(plan,src,{previous:[],statement:{...statement,...bad}}))
  assert.equal(syncScan(plan,src,{previous:[],inference}).findings.length,1)
})

test('both readers see the same dialogue references, never a proposed answer or a prior-only quote',()=>{
  const options={provider:'deepseek-account',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const src={...source,chapters:[
    {number:1,evidence_only:true,paragraphs:['“林澈不来。”']},
    {number:2,paragraphs:['沈枝没看见林澈。','阿金说：“林澈在楼下。”','“他知道吗？”']}
  ]}
  for(const action of ['discover','review']){
    const req=syncRequest(options,{outline_action:action},src,plan)
    const data=JSON.parse(req.messages[0].content[0].text)
    assert.deepEqual(data.dialogue,['c2p2'])
    assert.ok(!('candidates' in data))
    assert.ok(!('c1p1' in data.passages))
    assert.ok(req.tools[0].parameters.properties.statement)
    assert.match(req.system,/听者/)
  }
})

test('no-change proposals ask for coverage only and never allow approval by a prior p number',()=>{
  const options={provider:'fixture',model:'daily',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const scan=syncScan(plan,source,found)
  const diff={review_items:[],changes:[]}
  const result=syncRequest(options,{outline_action:'review',audit_scan:scan},source,plan,{snapshot:{diff}})
  const form=result.tools[0].parameters
  assert.deepEqual(form.required,['coverage'])
  assert.ok(!Object.hasOwn(form.properties,'items'))
  assert.deepEqual(form.properties.coverage.required,['f1'])
  const findings=scan.findings.map(f=>({...f,ref:'f1'}))
  const input={coverage:{f1:{match:'missing',reason:'未登记'}}}
  assert.equal(syncVerdict(plan,diff,input,findings).coverage[0].key,'')
  assert.throws(()=>syncVerdict(plan,diff,{},findings),/遗漏/)
  assert.throws(()=>syncVerdict(plan,diff,{...input,items:{p1:approve.items.r1}},findings),/编号/)
  assert.throws(()=>syncVerdict(plan,{review_items:[{ref:'r1'}]},input,findings),/遗漏/)
  assert.ok(syncForms.lg_outline_review.properties.items)
})

test('the reviewer sees the scope conflict and cannot use an outcome to answer a command',()=>{
  const current={target:'林澈',topic:'林澈是否关灯',conclusion:'林澈关了灯',stance:'相信',method:'亲见'}
  const ordered={...current,topic:'林澈是否下令关灯'}
  const checks=[{ref:'p1',key:'old',current,proof:[{chapter:1,paragraph:1,quote:'林澈关上灯。'}]}]
  const options={provider:'fixture',model:'daily',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const scan={subject:'林澈',previous:[],findings:[{claim:'林澈下令关灯',method:'亲见',stance:'相信',
    evidence:{chapter:1,paragraph:1,quote:'林澈关上灯。'}}]}
  const after={entries:[{facet:'knowledge',key:'new',structured:ordered,sources:[1]}],evidence:[{document_id:1,paragraph:1,quote:'林澈关上灯。'}]}
  const diff={review_items:[{key:'new',ref:'r1',op:'create',sources:[1]}],changes:[{after}]}
  const result=syncRequest(options,{outline_action:'review',audit_scan:scan},source,{checks},{snapshot:{diff}})
  const data=JSON.parse(result.messages[0].content[0].text)
  assert.deepEqual(data.blocked,['r1'])
  assert.match(data.candidates[0].scope_issue,/下令|指令/)
  assert.deepEqual(result.tools[0].parameters.properties.coverage.properties.f1.properties.match.enum,['missing','unsupported'])
})

for(const mode of ['confirmed','rejected','limited','already-disputed','different-answer'])test('a first late retirement needs an independent correction, '+mode,async()=>{
  const inspect=mode==='confirmed'||mode==='rejected'
  const extra={claim:'林澈拿走了钥匙',method:'推断',stance:'相信',cite:'c1p2'}
  const keep={ref:'p1',action:'keep',reason:'此前认作林澈关灯'}
  const remove={ref:'p1',action:'remove',reason:'原文只有灯熄，没有看到关灯者'}
  const missing={match:'missing',reason:'未确认拿钥匙'}
  const defer={op:'defer',reason:'物品归属需核实'}
  const run=await runOutlineCase({...fixture('沈枝认定是林澈关的灯，后来才明白只看见灯熄。\n\n她又想，也许钥匙也被他拿走了。'),
    rounds:inspect?4:3,replay:mode!=='limited',...mode==='limited'&&{requestLimit:12},
    sync(step,data,task){
      const r=task.outline_round
      if(step==='lg-team-belief-discover')return {...found,secondary:extra}
      if(step==='lg-team-belief-propose'){
        if(!r)return {changes:{f1:create,f2:defer}}
        if(r<3)return {changes:{f1:defer}}
        assert.deepEqual(data.work.findings,[])
        assert.deepEqual(data.work.previous.map(p=>p.action),['retire'])
        return {changes:{},retire:[{prior:'p1',cite:'c1p1',reason:'旧项把灯熄归于林澈'}]}
      }
      if(step==='lg-team-belief-review'){
        assert.equal(data.work,undefined)
        if(!r)return found
        if(r===1)return {previous:[mode==='already-disputed'?remove:keep]}
        if(r===2&&mode==='different-answer')return {previous:[{...remove,action:'change'}]}
        return {previous:[r===3&&mode==='rejected'?keep:remove]}
      }
      if(!r)return {items:approve.items,coverage:{...approve.coverage,f2:missing}}
      if(r<3)return {items:{},coverage:{f1:missing}}
      assert.equal(data.candidates[0].op,'retire')
      const vote=mode==='confirmed'?{decision:'approved',correction:'旧项误归',reason:'原句确实没有看清关灯者'}:
        {decision:'rejected',reason:'不支持撤出已审判断'}
      return {items:{r1:vote},coverage:{}}
    }})
  const [receipt,replay]=run.receipts
  if(mode==='limited')assert.equal(run.receipts.length,1)
  else assert.deepEqual(receipt,replay)
  assert.equal(receipt.status,'author')
  assert.deepEqual(receipt.gaps.findings.map(f=>f.claim),[extra.claim])
  assert.equal(receipt.gaps.previous.length,mode==='confirmed'?0:1)
  assert.equal(receipt.revision,mode==='confirmed'?2:1)
  assert.equal(!!receipt.rounds.at(-1).supplement,inspect)
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,run.tasks.length)
})

test('the last reader can distinguish two omissions from a covered sibling in the same quote',async()=>{
  const key={claim:'林澈带走钥匙',method:'亲见',stance:'相信',cite:'c1p1'}
  const note={claim:'林澈留下字条',method:'亲见',stance:'相信',cite:'c1p1'}
  const missed={match:'missing',reason:'同一话段还有独立信息，没有对应的登记事项。'}
  const run=await runOutlineCase({...fixture('沈枝亲眼看见林澈关灯。他留下字条，带走钥匙。'),rounds:4,replay:true,
    sync(step,data,task){
      const r=task.outline_round
      if(step==='lg-team-belief-discover')return found
      if(step==='lg-team-belief-propose'){
        if(r===3){
          assert.deepEqual(data.work.findings.map(f=>f.claim),[key.claim,note.claim])
          return {changes:{f1:{...create,topic:'钥匙去向'},f2:{...create,topic:'留言'}}}
        }
        return {changes:{f1:r<2?{op:'defer',reason:'先确认是否亲见'}:create}}
      }
      if(step==='lg-team-belief-review'){
        if(r<2)return found
        if(r===2)return {...found,secondary:key,additional:[note]}
        assert.equal(data.work,undefined)
        return {previous:[{ref:'p1',action:'keep',reason:'关灯不变'}],premise:key,secondary:note}
      }
      if(r<2)return {items:{},coverage:{f1:missed}}
      if(r===2)return {items:approve.items,coverage:{...approve.coverage,f2:missed,f3:missed}}
      return {items:{r1:approve.items.r1,r2:approve.items.r1},coverage:{...approve.coverage,f2:{match:'r2',reason:'字条另列'}}}
    }})
  const [receipt,replayed]=run.receipts
  assert.deepEqual(receipt,replayed)
  assert.equal(receipt.status,'written')
  assert.equal(receipt.revision,2)
  assert.equal(receipt.count,3)
  assert.equal(receipt.rounds.at(-1).supplement,true)
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,9)
  assert.deepEqual(receipt.rounds.at(-1).written.map(w=>w.value.conclusion),[key.claim,note.claim])
})

test('adding punctuation to an accepted claim from the same quote does not start another writer',async()=>{
  const missed={match:'missing',reason:'请复核这一说法'}
  const run=await runOutlineCase({...fixture('沈枝看见林澈关上灯。'),rounds:3,
    sync(step,data,task){
      const r=task.outline_round
      if(step==='lg-team-belief-discover')return found
      if(step==='lg-team-belief-propose')return {changes:{f1:r<2?{op:'defer',reason:'先确认是否亲见'}:create}}
      if(step==='lg-team-belief-review')return r<2?found:{...found,secondary:{...fact,claim:fact.claim+'。'}}
      return r<2?{items:{},coverage:{f1:missed}}:{items:approve.items,coverage:{...approve.coverage,f2:missed}}
    }})
  assert.equal(run.receipts[0].rounds.length,3)
  assert.equal(run.receipts[0].count,1)
})

test('only a cited retention and a separate blind keep can resolve a withdrawal without changing Main',async()=>{
  const config=fixture('沈枝听到林澈下令熄灯。\n\n沈枝回头看，灯仍亮着。')
  const order={claim:'林澈下令熄灯',method:'亲见',stance:'相信',cite:'c1p1'}
  const initial=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:{...create,topic:'林澈是否下令熄灯'}}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:[],premise:order}
  }})
  const challenge={ref:'p1',action:'remove',reason:'灯没有熄灭'}
  const keep={ref:'p1',action:'keep',reason:'沈枝亲耳听见命令，灯亮着并不否认指令'}
  for(const mode of ['agreement','opposition','omission']){
    const n=mode==='agreement'?1:3
    const result=await runOutlineCase({...config,state:join(config.state,mode),rounds:n,replay:true,sync(step,data){
      if(step==='lg-team-belief-discover')return {previous:[challenge]}
      if(step==='lg-team-belief-propose'){
        assert.deepEqual(data.work.previous[0].retain_basis,['c1p1'])
        return {changes:{},...mode!=='omission'&&{retain:[{prior:'p1',basis:'c1p1',reason:'命令与执行是两个判断'}]}}
      }
      if(step==='lg-team-belief-review'){
        assert.ok(!JSON.stringify(data).includes('命令与执行是两个判断'))
        return {previous:[mode==='opposition'?challenge:keep]}
      }
      return {items:{},coverage:{}}
    }})
    const [one,two]=result.receipts
    assert.deepEqual(one,two)
    assert.deepEqual(result.main.items,initial.main.items)
    assert.equal(one.count,0)
    assert.equal(one.revision,1)
    if(mode==='agreement'){
      assert.equal(one.status,'no_change')
      assert.equal(one.gaps,undefined)
      const audit=result.tasks.at(-1).artifact.audit
      assert.deepEqual(audit.retained,[{ref:'p1',chapter:1,paragraph:1}])
      assert.notEqual(result.tasks.at(-1).child,result.tasks.at(-2).child)
    }else{
      assert.equal(one.status,'author')
      assert.equal(one.gaps.previous[0].action,'retire')
    }
  }
})

test('a retention has to identify the same old conclusion proof, once, without a conflicting operation',()=>{
  const entry={key:'door',facet:'knowledge',structured:{target:'林澈',topic:'开门',conclusion:'林澈开门'},sources:[1,2]}
  const prior={revision:1,item:{entries:[entry],entryMeta:[{key:'door',fields:{conclusion:[1],method:[2]}}],
    evidence:[{document_id:1,version_id:11,paragraph:1,quote:'林澈开门。'},{document_id:1,version_id:11,paragraph:2,quote:'亲眼见到。'}]}}
  const src={...source,chapters:[{number:1,document_id:1,version_id:11,paragraphs:['林澈开门。','亲眼见到。']}]}
  const plan={checks:[{ref:'p1',key:'door',current:entry.structured,proof:[
    {chapter:1,paragraph:1,quote:'林澈开门。'},{chapter:1,paragraph:2,quote:'亲眼见到。'}]}]}
  const hold={prior:'p1',basis:'c1p1',reason:'旧依据仍成立'}
  const send=(retain,action='retire',retire)=>syncProposal(src,prior,plan,{findings:[],previous:[{action,key:'door'}]},
    {changes:{},retain,...retire&&{retire}})
  assert.equal(send([hold]).proposal.changes.length,0)
  for(const bad of [{basis:'c1p2'},{basis:'c1p3'},{prior:'p2'},{reason:'   '}])
    assert.throws(()=>send([{...hold,...bad}]))
  assert.throws(()=>send([hold,hold]))
  assert.throws(()=>send([hold],'change'))
  assert.throws(()=>send([hold],'retire',[{prior:'p1',cite:'c1p2',reason:'不应同时退出'}]))
})

test('an exact-source rewording needs both the blind keep and the same reviewer coverage',async()=>{
  const config=fixture('沈枝看见林澈熄了渡口的灯。')
  const observed={...fact,claim:'林澈在渡口熄了灯',stance:'相信'}
  const other={...observed,claim:'林澈熄了渡口的灯'}
  const first=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:create}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:[],premise:observed}
  }})
  const request={ref:'p1',action:'change',reason:'请再核对灯所在的位置'}
  for(const mode of ['same','change','uncovered']){
    const trial=await runOutlineCase({...config,state:join(config.state,mode),rounds:mode==='same'?1:3,sync(step,data){
      if(step==='lg-team-belief-discover')return {previous:[request],premise:other}
      if(step==='lg-team-belief-propose'){
        if(data.work.findings.length===0)return {changes:{}}
        assert.deepEqual(data.work.previous[0].same_source,['f1'])
        return {changes:{f1:{op:'covered',by:'p1',reason:'同次亲见、灯的位置与动作都相同'}}}
      }
      if(step==='lg-team-belief-review'){
        assert.ok(!JSON.stringify(data).includes('同次亲见'))
        return {previous:[mode==='change'?request:{ref:'p1',action:'keep',reason:'没有新动作，已含渡口'}]}
      }
      return {items:{},coverage:data.findings.length?{f1:mode==='uncovered'?
        {match:'missing',reason:'新内容还没有登记'}:{match:'p1',reason:'现值已表达这一发现'}}:{}}
    }})
    const r=trial.receipts[0]
    assert.equal(r.count,0)
    assert.deepEqual(trial.main.items,first.main.items)
    assert.equal(r.status,mode==='same'?'no_change':'author')
    if(mode==='same')assert.deepEqual(trial.tasks.at(-1).artifact.audit.retained,[{ref:'p1',chapter:1,paragraph:1}])
    else assert.equal(r.gaps.previous[0].action,'change')
  }
})

test('challenge of a proposed update cannot borrow another proof, stance, method or subject',()=>{
  const src={...source,chapters:[{number:1,document_id:1,version_id:11,paragraphs:['林澈开门。','林澈开门。']}]}
  const proof={chapter:1,paragraph:1,quote:'林澈开门。'}
  const current={target:'林澈',topic:'开门',conclusion:'林澈开门',stance:'相信',method:'亲见'}
  const prior={revision:1,item:{entries:[{key:'door',facet:'knowledge',structured:current,sources:[1]}],
    evidence:[{document_id:1,version_id:11,paragraph:1,quote:proof.quote}]}}
  const plan={checks:[{ref:'p1',key:'door',current,proof:[proof]}]}
  const submit=(patch={},reason='同一证据，判断相同')=>syncProposal(src,prior,plan,{previous:[{key:'door',action:'change'}],
    findings:[{claim:current.conclusion,method:current.method,stance:current.stance,evidence:proof,...patch}]},
    {changes:{f1:{op:'covered',by:'p1',reason}}})
  assert.equal(submit().proposal.changes.length,0)
  for(const patch of [{method:'转述'},{stance:'否认'},{evidence:{...proof,paragraph:2}},
    {evidence:{...proof,quote:'开门'}},{claim:'林澈下令开门'},{unsupported:true}])
    assert.throws(()=>submit(patch))
  assert.throws(()=>submit({},' '))
  current.target='其他人'
  assert.throws(()=>submit())
})

test('cross-window order objections cite the directive or its source separately from the outcome',()=>{
  const query={...source,chapters:[
    {number:1,evidence_only:true,paragraphs:['传令官说，是林澈下令封港。']},
    {number:2,paragraphs:['船已出海，港口仍开放。','传令官坦白，封港的手令是他伪造的。']}
  ]}
  const current={target:'林澈',topic:'林澈是否下令封港',conclusion:'林澈下令封港',method:'听闻',stance:'相信'}
  const check={ref:'p1',key:'order',current,proof:[{chapter:1,paragraph:1,quote:query.chapters[0].paragraphs[0]}]}
  const old={checks:[check],revision:1}
  const options={provider:'fixture',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  for(const outline_action of ['discover','review']){
    const request=syncRequest(options,{outline_action},query,old)
    const data=JSON.parse(request.messages[0].content[0].text)
    assert.deepEqual(data.order_checks,['p1'])
    assert.ok(request.tools[0].parameters.properties.previous.items.properties.counter)
    assert.equal(data.passages.c1p1,undefined)
    assert.equal(data.candidates,undefined)
    const ordinary=syncRequest(options,{outline_action},source,plan)
    assert.equal('counter' in ordinary.tools[0].parameters.properties.previous.items.properties,false)
    assert.ok(syncForms.lg_outline_scan.properties.previous.items.properties.counter)
  }
  const scan=(action,counter,fields={})=>syncScan(old,query,{previous:[{ref:'p1',action,reason:'对照旧消息',counter}],...fields})
  assert.deepEqual(scan('keep').findings,[])
  assert.throws(()=>scan('keep','c2p2'),/不需要/)
  for(const action of ['change','remove']){
    assert.throws(()=>scan(action),/counter/)
    assert.throws(()=>scan(action,'c1p1'),/cite/)
    assert.throws(()=>scan(action,'c2p1'),/执行结果/)
    const result=scan(action,'c2p2')
    assert.equal(result.previous[0].counter.quote,query.chapters[1].paragraphs[1])
    assert.equal(result.findings.length,0)
  }
  const inference={claim:'林澈没有下令封港',cite:'c2p1',stance:'相信',method:'推断'}
  assert.throws(()=>scan('keep',undefined,{inference}),/反推/)
  assert.equal(scan('keep',undefined,{inference:{...inference,claim:'林澈的船已出海'}}).findings.length,1)
})

const invitation='林澈受船主邀请'
const invited={previous:[],inference:{claim:invitation,method:'推断',stance:'相信',cite:'c1p1'},
  statement:{claim:invitation,method:'转述',stance:'相信',cite:'c1p2'}}
const invitationText='看见渡票，沈枝断定林澈是受船主之邀来的。\n\n船主告诉沈枝：“是我请林澈来的。”'

test('an earlier lead needs the same version, scene, exact approved entry and report',()=>{
  const chapter={number:1,document_id:1,version_id:2,paragraphs:invitationText.split('\n\n')}
  const src={...source,chapters:[chapter]}
  const scan=syncScan(plan,src,{previous:[],statement:{...invited.statement,earlier:'c1p1'}})
  const [report]=scan.findings
  const quote={...report.evidence,document_id:1,version_id:2}
  const value={target:target.subject,conclusion:invitation,method:'转述',stance:'相信'}
  const entry={key:'call',facet:'knowledge',structured:value,sources:[1]}
  const other={...entry,key:'cause',structured:{...value,conclusion:'林澈受邀是为了开船'}}
  const item={entries:[entry,other],expected_revision:0,evidence:[quote]}
  const read=(target=item,source=src,blind=scan,keys=['call','cause'],history=[])=>
    basisLeads(source,target,keys,{review:blind},history)
  assert.deepEqual(read(),[{key:'call',reader:'review',chapter:1,earlier:1,reported:2}])
  assert.deepEqual(read(item,src,scan,['cause']),[])
  assert.deepEqual(read(item,src,scan,['call'],[{key:'call',chapter:1,inferred:1,reported:2}]),[])
  for(const patch of [
    {expected_revision:1},{evidence:[{...quote,version_id:3}]},{evidence:[{...quote,quote:'林澈'}]},
    {entries:[entry,{...entry,key:'another'}]}, {entries:[{...entry,suspended:true}]},
    {entryMeta:[{key:'call',fields:{conclusion:[1],method:[],stance:[1]}}]}
  ])assert.deepEqual(read({...item,...patch}),[])
  for(const patch of [{method:'推断'},{stance:'不确定'},{target:'旁人'}])
    assert.deepEqual(read({...item,entries:[{...entry,structured:{...value,...patch}}]}),[])
  for(const patch of [{subject:'旁人'},{revision:2},{findings:[]},
    {basis_history:[{...scan.basis_history[0],earlier:{chapter:1,paragraph:1,quote:'新句'}}]}])
    assert.deepEqual(read(item,src,{...scan,...patch}),[])
  const scenes=[{document_id:2,version_id:3,count:1,offset:0},{document_id:1,version_id:2,count:1,offset:1}]
  assert.deepEqual(read({...item,evidence:[{...quote,paragraph:1}]},{...src,chapters:[{...chapter,scenes}]}),[])
})

test('a prior mention on one statement survives the handoff as a lead, not an approved inference',async()=>{
  for(const reader of ['discover','review','both']){
    const book=fixture(invitationText)
    const run=await runOutlineCase({...book,replay:true,sync(step,data){
      if(step==='lg-team-belief-propose')return {changes:{f1:{...create,topic:'林澈是否受到船主邀请'}}}
      if(step==='lg-team-belief-verdict')return approve
      assert.doesNotMatch(JSON.stringify(data),/basis_leads|basis_history/)
      const saw=reader==='both'||step.endsWith('-'+reader)
      return {previous:[],statement:{...invited.statement,...saw&&{earlier:'c1p1'}}}
    }})
    assert.deepEqual(run.errors,[])
    const [receipt,replayed]=run.receipts
    assert.deepEqual(replayed,receipt)
    const [part]=receipt.rounds
    const [entry]=run.main.items[0].entries
    assert.equal(receipt.count,1)
    assert.deepEqual(part.basis_leads,[{key:entry.key,reader,chapter:1,earlier:1,reported:2}])
    assert.equal(part.basis_history,undefined)
    assert.deepEqual(part.written[0].evidence,[{chapter:1,paragraph:2}])
    assert.doesNotMatch(JSON.stringify(run.main),/渡票|basis_leads|basisHistory/)
  }
})

test('two independently linked stages produce one current statement and a trace, never a second write',async()=>{
  const book=fixture(invitationText)
  const result=await runOutlineCase({...book,replay:true,sync(step,data){
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].earlier_for,'f2')
      return {changes:{f1:{op:'earlier',by:'f2',reason:'推断先于同一判断的当面证实'},f2:{...create,topic:'林澈是否受到船主邀请'}}}
    }
    if(step==='lg-team-belief-verdict'){
      assert.doesNotMatch(JSON.stringify(data),/推断先于同一判断|earlier_for/)
      return {items:approve.items,coverage:{f1:{match:'earlier:r1',reason:'先见渡票而推断，后由船主说明同一事'},
        f2:{match:'r1',reason:'船主直接证实'}}}
    }
    return invited
  }})
  assert.deepEqual(result.errors,[])
  const [receipt,replay]=result.receipts
  assert.deepEqual(receipt,replay)
  assert.equal(receipt.status,'written')
  assert.equal(receipt.count,1)
  assert.deepEqual(receipt.rounds[0].basis_history,[{claim:invitation,chapter:1,inferred:1,reported:2}])
  const entries=result.main.items[0].entries
  assert.equal(entries.length,1)
  assert.equal(entries[0].structured.method,'转述')
  assert.doesNotMatch(JSON.stringify(entries),/渡票|earlier|basis_history/)
  // Reopen only the book. The independent teams' sessions are not available.
  const reopened=createOutline({readState(path,read){
    const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'),{readOnly:true})
    try{return read(db)}finally{db.close()}
  }})
  const read=sourceDetails=>reopened.registeredCharacter(book.path,{id:target.id,sourceDetails}).items[0]
  const current=read(true),proof=current.entryProof[entries[0].key]
  assert.equal(current.revision,1)
  assert.deepEqual(proof.basisHistory,{inferred:[{chapter:1,paragraph:1}],reported:{chapter:1,paragraph:2}})
  assert.equal(proof.previousBelief,undefined)
  assert.deepEqual(proof.sourcePositions,[{chapter:1,paragraph:2}])
  assert.doesNotMatch(JSON.stringify(proof),/渡票|quote|version_id/)
  assert.doesNotMatch(JSON.stringify([read(false),result.main]),/渡票|basisHistory/)
})

test('an inference cannot hide a condition, switch actors, borrow another scene or count a refused report',()=>{
  const src={...source,chapters:[{number:1,document_id:1,version_id:1,paragraphs:invitationText.split('\n\n')}]}
  const scan=syncScan(plan,src,invited)
  const [a,b]=scan.findings
  const evidence={...b.evidence,document_id:1,version_id:1}
  const entry={key:'call',facet:'knowledge',structured:{target:target.subject,conclusion:invitation,method:'转述',stance:'相信'},sources:[1]}
  const diff={review_items:[{ref:'r1',key:entry.key,op:'create',sources:[1]}],changes:[{after:{entries:[entry],evidence:[evidence]}}]}
  const opts={provider:'deepseek-account',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const fields=verdictFields(syncRequest(opts,{outline_action:'review',audit_scan:scan},
    {...src,author_request:{selection_id:'part'}},plan,{snapshot:{diff}}))
  assert.ok(fields.f1_match.includes('earlier:r1'))
  assert.ok(!fields.f2_match.includes('earlier:r1'))
  const audit=({finding=a,key='call',allow=true,source=src,bind=true}={})=>{
    const raw={items:[{ref:'r1',decision:allow?'approved':'rejected',reason:'核对转述'}],
      coverage:[{ref:'f1',key:'',earlier:'call',reason:'对照前文'}]}
    return assessReview({...scan,findings:[finding]},diff,{earlier:bind?[{key,finding}]:[]},raw,source)
  }
  assert.ok(audit().basis_history)
  for(const field of ['conclusion','method','stance']){
    diff.changes[0].after.entryMeta=[{key:entry.key,fields:{conclusion:[1],method:[1],stance:[1],[field]:[2]}}]
    assert.equal(audit().basis_history,undefined)
  }
  delete diff.changes[0].after.entryMeta
  for(const input of [{bind:false},{allow:false},{key:'other'},
    {finding:{...a,claim:'林澈受船主邀请是为了护送货船'}},{finding:{...a,claim:'林澈受水手邀请'}},
    {finding:{...a,stance:'怀疑'}},{finding:{...a,method:'亲见'}},
    {finding:{...a,evidence:{...a.evidence,quote:'编造'}}},{finding:{...a,evidence:b.evidence}},
    {source:{...src,chapters:[{...src.chapters[0],evidence_only:true}]}},
    {source:{...src,chapters:[{...src.chapters[0],scenes:[{document_id:1,version_id:1,offset:0,count:1},
      {document_id:2,version_id:2,offset:1,count:1}]}]}}]){
    const held=audit(input)
    assert.equal(held.basis_history,undefined)
    assert.equal(held.gaps.findings.length,1)
  }
})

test('earlier inference matched to an already registered report neither reopens nor rewrites it',async()=>{
  const config=fixture(invitationText)
  const first=await runOutlineCase({...config,sync(step){
    if(step==='lg-team-belief-propose')return {changes:{f1:{...create,topic:'林澈是否受邀'}}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:[],statement:invited.statement}
  }})
  assert.deepEqual(first.errors,[])
  const second=await runOutlineCase({...config,state:join(config.state,'again'),replay:true,sync(step,data){
    const previous=[{ref:'p1',action:'keep',reason:'船主已向沈枝说明'}]
    if(step==='lg-team-belief-discover')return {previous,inference:invited.inference}
    if(step==='lg-team-belief-propose'){
      assert.equal(data.work.findings[0].earlier_for,'p1')
      return {changes:{f1:{op:'earlier',by:'p1',reason:'渡票是当时推断的依据'}}}
    }
    if(step==='lg-team-belief-review'){
      assert.ok(!data.work&&!data.candidates)
      return {previous}
    }
    return {items:{},coverage:{f1:{match:'earlier:p1',reason:'先推知受邀，后亲耳听取船主说明'}}}
  }})
  assert.deepEqual(second.errors,[])
  assert.deepEqual(second.main.items,first.main.items)
  const [a,b]=second.receipts
  assert.deepEqual(a,b)
  assert.equal(a.status,'no_change')
  assert.equal(a.count,0)
  assert.deepEqual(a.rounds[0].basis_history,[{claim:invitation,chapter:1,inferred:1,reported:2}])
})

test('a negative assessment can be proposed for comparison but only a separate vote confirms it',async()=>{
  const first={claim:'林澈不可能是冷酷的人',method:'推断',stance:'相信',cite:'c1p1'}
  const later={...first,claim:'林澈是冷酷的',stance:'否认'}
  const text='沈枝想，冷酷二字绝不会落在林澈身上。'
  for(const accept of [true,false]){
    const run=await runOutlineCase({...fixture(text),rounds:accept?2:3,sync(step,data,task){
      if(step==='lg-team-belief-discover')return {previous:[],inference:first}
      if(step==='lg-team-belief-propose'){
        if(!task.outline_round)return {changes:{f1:{op:'create',topic:'性情如何',stance:'相信'}}}
        assert.deepEqual(data.work.findings[0].check_denial,['p1'])
        return {changes:{f1:{op:'covered',by:'p1',reason:'同一句同一判断的正反两面'}}}
      }
      if(step==='lg-team-belief-review'){
        assert.equal(JSON.stringify(data).includes('check_denial'),false)
        return task.outline_round?{previous:[{ref:'p1',action:'keep',reason:'旧项仍有效'}]}:
          {previous:[],inference:later}
      }
      return task.outline_round?{coverage:{f1:{match:accept?'p1':'missing',reason:accept?'同一评价':'否定程度有待核实'}}}:
        {items:approve.items,coverage:{...approve.coverage,f2:{match:'missing',reason:'须另行核对否定表达'}}}
    }})
    const receipt=run.receipts[0]
    assert.equal(receipt.revision,1)
    assert.equal(receipt.rounds[0].written[0].value.conclusion,first.claim)
    assert.equal(receipt.status,accept?'written':'author')
  }
})

test('a modal attribution cannot cover another act, uncertainty, a differently sourced claim or a revised passage',()=>{
  const e={chapter:1,paragraph:1,quote:'沈枝说冷酷二字绝不会落在林澈身上。'}
  const current={target:'林澈',conclusion:'林澈不可能是冷酷的人',method:'转述',stance:'相信'}
  const f={ref:'f1',claim:'林澈是冷酷的',method:'转述',stance:'否认',evidence:e}
  const check=(v={},change={})=>syncVerdict({checks:[{ref:'p1',key:'old',current:{...current,...v},proof:[e]}]},
    {review_items:[]},{coverage:{f1:{match:'p1',reason:'核实过的同一句'}}},[{...f,...change}]).coverage[0].restates
  assert.equal(check(),'old')
  for(const patch of [{evidence:{...e,paragraph:2}},{evidence:{...e,quote:e.quote.slice(0,-1)}},
    {method:'未知'},{claim:'林澈是冷酷无情的'},{claim:'林舟是冷酷的'},{stance:'怀疑'},{stance:'不确定'}])
    assert.equal(check({},patch),undefined)
  for(const conclusion of ['林澈不一定是冷酷的人','林澈也许不是冷酷的人','林澈不可能是冷酷的主使者'])
    assert.equal(check({conclusion}),undefined)
  assert.equal(check({conclusion:'林澈不可能是船主'},{claim:'林澈是船主'}),undefined)
})

test('an identical statement from the same quote with a disputed method is not a duplicate',()=>{
  const evidence={chapter:1,paragraph:1,quote:'林澈关上灯。'}
  const src={...source,chapters:[{...source.chapters[0],document_id:2,version_id:6}]}
  const current={target:'林澈',topic:'灯',conclusion:fact.claim,method:'未知',stance:'相信'}
  const prior={item:{entries:[{key:'lamp',facet:'knowledge',structured:current,sources:[1]}],
    evidence:[{...evidence,document_id:2,version_id:6}]}}
  const plan={checks:[{ref:'p1',key:'lamp',current,proof:[evidence]}]}
  const gaps={previous:[],findings:[{method:'推断',stance:'相信',claim:fact.claim,evidence}]}
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const body=()=>JSON.parse(syncRequest(options,{outline_action:'propose'},src,plan,{gaps,prior}).messages[0].content[0].text)
  assert.deepEqual(body().work.findings[0].check_method,['p1'])
  const defer=reason=>syncProposal(src,prior,plan,gaps,{changes:{f1:{op:'defer',reason}}})
  const reason='c1p1 的获知途径与 p1 不同，文中没有交代依据'
  const dispute=defer(reason)
  assert.deepEqual(dispute.dispositions,[{ref:'f1',op:'defer',reason}])
  assert.deepEqual(dispute.proposal.changes,[])
  for(const note of ['p1','途径不同，见 p11','途径同 p1，已覆盖','获知途径与 p1 不同，参照 f2','来源和 p1 重复'])
    assert.throws(()=>defer(note),/f1 同义发现/)
  assert.throws(()=>syncProposal(src,prior,plan,gaps,{changes:{f1:{op:'covered',by:'p1'}}}),/获知方式/)
  current.method='亲见'
  assert.equal(body().work.findings[0].check_method,undefined)
  current.method='未知'
  prior.item.evidence[0].version_id++
  assert.equal(body().work.findings[0].check_method,undefined)
  assert.throws(()=>defer(reason),/f1 同义发现/)
})

test('being the subject of an order must not be phrased as an accomplished result',()=>{
  const sentence='港主下令护送林澈。'
  const src={...source,chapters:[{number:1,paragraphs:[sentence]}]}
  const submit=claim=>syncScan(plan,src,{previous:[],premise:{...fact,claim}}).findings[0]
  assert.throws(()=>submit('林澈是被港主下令护送的'),/下令与执行/)
  assert.equal(submit('林澈是港主下令护送的对象').evidence.quote,sentence)
  assert.equal(submit('林澈是被他护送到港口的').claim,'林澈是被他护送到港口的')
  assert.doesNotThrow(()=>submit('林澈是被摘下令牌的人发现的'))
})

test('direct speech can yield separate reviewed reasons, conditions and acts sharing one passage',async()=>{
  const quote='船主告诉沈枝：“是我请林澈来的。我需要他领航。只要他出示渡票，我就准他登船。”'
  const say=claim=>({claim,method:'转述',stance:'相信',cite:'c1p1'})
  const reading={previous:[],statement:say('林澈受船主邀请'),statedReason:say('林澈受邀是因为船主需要他领航'),
    statedCondition:say('林澈出示渡票时可获船主准许登船')}
  const src={...source,chapters:[{number:1,paragraphs:[quote]}]}
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  for(const action of ['discover','review']){
    const fields=s=>syncRequest(options,{outline_action:action},s,plan).tools[0].parameters.properties
    assert.equal(fields(source).statedReason,undefined)
    for(const key of ['statedReason','statedCondition']){
      assert.deepEqual(fields(src)[key].properties.method.enum,['转述'])
      assert.throws(()=>syncScan(plan,src,{...reading,[key]:{...reading[key],method:'推断'}}),/实际听到/)
    }
  }
  const scan=syncScan(plan,src,reading)
  const proposal=syncRequest(options,{outline_action:'propose'},src,plan,{gaps:scan})
  const decision=syncRequest(options,{outline_action:'review',audit_scan:scan},src,plan,
    {snapshot:{diff:{review_items:[],changes:[]}}})
  for(const request of [proposal,decision])assert.match(request.system,/题名和原句的正反方向/)
  const result=await runOutlineCase({...fixture(quote),replay:true,sync(step,data){
    if(step==='lg-team-belief-propose'){
      assert.deepEqual(data.work.findings.map(f=>f.claim),[reading.statedReason.claim,reading.statedCondition.claim,reading.statement.claim])
      return {changes:{f1:{...create,topic:'受邀缘由'},f2:{...create,topic:'登船条件'},f3:{...create,topic:'是否受邀'}}}
    }
    if(step==='lg-team-belief-verdict')return {
      items:{r1:approve.items.r1,r2:approve.items.r1,r3:approve.items.r1},
      coverage:{f1:{match:'r1',reason:'领航'},f2:{match:'r2',reason:'需要出示渡票'},f3:{match:'r3',reason:'受邀'}}}
    return reading
  }})
  assert.deepEqual(result.errors,[])
  const [receipt,replay]=result.receipts
  assert.deepEqual(receipt,replay)
  assert.equal(receipt.count,3)
  const entries=result.main.items[0].entries
  assert.equal(new Set(entries.map(e=>e.key)).size,3)
  assert.deepEqual(entries.map(e=>e.structured.conclusion).sort(),[reading.statedReason.claim,reading.statedCondition.claim,reading.statement.claim].sort())
  assert.ok(entries.every(e=>e.structured.method==='转述'&&!Object.hasOwn(e,'sources')))
  const {after}=result.diff.changes[0]
  assert.equal(result.diff.review_items.length,3)
  assert.equal(after.entries.length,3)
  for(const e of after.entries){
    assert.equal(e.sources.length,1)
    assert.equal(after.evidence[e.sources[0]-1].quote,quote)
  }
})

test('compare same-quote method conflicts within one proposal without treating dissent as coverage',()=>{
  const evidence={chapter:1,paragraph:1,quote:source.chapters[0].paragraphs[0]}
  const first={claim:fact.claim,method:'听闻',stance:'相信',evidence}
  const second={...first,method:'未知'}
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const inspect=(a,b)=>{
    const gaps={previous:[],findings:[a,b]}
    const req=syncRequest(options,{outline_action:'propose'},source,plan,{gaps,prior:{}})
    return JSON.parse(req.messages[0].content[0].text).work.findings.map(f=>f.check_method)
  }
  assert.deepEqual(inspect(first,second),[['f2'],['f1']])
  for(const mismatch of [{claim:'林澈是否关灯'},{stance:'不确定'},{stance:undefined},{method:'听闻'},
    ...[{chapter:2},{paragraph:2},{quote:'林澈关上灯'}].map(p=>({evidence:{...evidence,...p}}))])
    assert.deepEqual(inspect(first,{...second,...mismatch}),[undefined,undefined])
  const seen={subject:'林澈',previous:[],findings:[]}
  const diff={review_items:[],changes:[]}
  const review=disputed=>assessReview(seen,diff,{findings:[first],bindings:[{finding:first,key:'lamp'}],disputed},
    {items:[],coverage:[{ref:'f1',key:'',unsupported:true,reason:'未知消息来源'}]})
  assert.equal(review([]).gaps.findings[0].method,'听闻')
  assert.equal(review([second]).gaps.findings[0].method,'听闻')
  assert.equal(review([first]).gaps,undefined)
  const gaps={previous:[],findings:[first,second]}
  const submit=(f1,f2)=>syncProposal(source,{},plan,gaps,{changes:{f2,f1}})
  const defer=reason=>({op:'defer',reason})
  const reason='c1p1 的获知途径没有交代，原文没有说明听谁说的，参照 f2'
  const result=submit(defer(reason),create)
  assert.deepEqual(result.dispositions[0],{ref:'f1',op:'defer',reason})
  assert.equal(result.proposal.changes.length,1)
  assert.equal(result.proposal.changes[0].operations[0].structured.method,'未知')
  assert.equal(submit(create,defer('获知途径需核对 f1，原文无依据')).dispositions[1].op,'defer')
  for(const note of ['f2','获知途径 f1','途径不同，见 f21','来源不同，见 f2、p1','来源同 f2，已登记'])
    assert.throws(()=>submit(defer(note),create),/f1 同义发现/)
  for(const other of [defer('来源与 f1 不同'),{op:'covered',by:'f1'}])
    assert.throws(()=>submit(defer(reason),other),/f1 同义发现/)
})

test('a second reader independently confirms the supported method and dismisses the other one',async()=>{
  const heard={...fact,method:'听闻',stance:'相信'}
  const uncertain={...heard,method:'未知'}
  const run=await runOutlineCase({...fixture('沈枝知道林澈关上灯了。'),sync(step,data){
    if(step==='lg-team-belief-discover')return {previous:[],premise:heard,secondary:uncertain}
    if(step==='lg-team-belief-propose'){
      assert.deepEqual(data.work.findings.map(f=>f.check_method),[['f2'],['f1']])
      return {changes:{f1:{op:'dispute',reason:'对照 f2，原文没有说明获知途径，无法确认有他人告知'},f2:create}}
    }
    assert.equal(data.work,undefined)
    assert.equal(JSON.stringify(data).includes('check_method'),false)
    if(step==='lg-team-belief-review')return {previous:[],premise:uncertain}
    assert.equal(JSON.stringify(data).includes('对照 f2'),false)
    return {items:{r1:{decision:'approved',reason:'结果明确，途径未交代'}},coverage:Object.fromEntries(data.findings.map(({ref,method})=>
      [ref,method==='未知'?{match:'r1',reason:'知道结果'}:{match:'unsupported',reason:'文中没有消息来源'}]))}
  }})
  assert.equal(run.receipts[0].status,'written')
  assert.equal(run.receipts[0].count,1)
  assert.equal(run.receipts[0].rounds[0].written[0].value.method,'未知')
  assert.equal(run.tasks.at(-1).artifact.coverage.filter(x=>x.unsupported).length,1)
})

test('a retained motive cannot stand in for the act even if both readers match one remaining finding',()=>{
  const old={target:'林澈',topic:'船主邀请的缘由',method:'转述',stance:'相信',conclusion:'林澈被船主请来是因为船主需要他领航'}
  const newClaim='林澈是被船主请来的'
  const evidence={chapter:1,paragraph:1,quote:'是我请林澈来的。'}
  function challenge(value,claim,focus){
    const slot={key:'old',facet:'knowledge',structured:value,sources:[1]}
    const before={entries:[slot],evidence:[evidence]}
    const scan={subject:'林澈',findings:[],previous:[{ref:'p1',key:slot.key,action:'keep'}]}
    const finding={method:'转述',stance:'相信',claim,evidence,...focus&&{focus}}
    const carry={previous:[],findings:[finding],bindings:[{finding,key:slot.key,prior:true}]}
    const diff={changes:[{before,after:before}],review_items:[]}
    return assessReview(scan,diff,carry,{items:[],coverage:[{ref:'f1',key:slot.key,reason:'两条来自同段话'}]})
  }
  assert.match(challenge(old,newClaim).gaps?.findings[0].reason??'',/行为.*缘由/)
  assert.ok(challenge(old,'林澈受邀', 'action').gaps)
  const act={...old,topic:'邀请人',conclusion:newClaim}
  assert.ok(challenge(act,old.conclusion).gaps)
  assert.equal(challenge(old,'林澈是船主为了领航而请来的').gaps,undefined)
  assert.equal(challenge(act,'林澈受船主邀请').gaps,undefined)
  assert.equal(challenge(old,old.conclusion).gaps,undefined)
  const separate=syncProposal.bind(null,source,{item:null},{checks:[{ref:'p1',current:old,key:'old',proof:[evidence]}]},
    {previous:[],findings:[{claim:newClaim,method:'转述',stance:'相信',evidence}]},
    {changes:{f1:{op:'covered',by:'p1'}}})
  assert.throws(separate,/行为.*缘由/)
  assert.equal(challenge({...act,topic:'船主接他去的目的地'},'林澈受船主邀请','action').gaps,undefined)
  assert.throws(()=>syncProposal(source,{item:{entries:[{key:'old',structured:old}]}},
    {checks:[{ref:'p1',current:old,key:'old',proof:[evidence]}]},
    {previous:[],findings:[{claim:'林澈受邀',focus:'action',method:'转述',stance:'相信',evidence}]},
    {changes:{f1:{op:'update',prior:'p1'}}}),/行为.*缘由/)
})

test('the same speech can confirm distinct inferences without lending a motive the wrong source',()=>{
  const passages=['沈枝从印记猜到林澈是船主请来的。','沈枝猜林澈也拿到了钥匙。','船主告诉沈枝：“是我请他来的，我需要他领航。”','船主说：“我把钥匙给了林澈。”']
  const src={...source,chapters:[{number:1,paragraphs:passages}]}
  const say=(claim,cite,earlier)=>({claim,method:'转述',stance:'相信',cite,...earlier&&{earlier}})
  const statedAction=say('林澈受船主邀请','c1p3','c1p1')
  const statedReason=say('林澈受邀是因为船主需要他领航','c1p3')
  const statement=say('林澈已拿到钥匙','c1p4','c1p2')
  const scan=syncScan(plan,src,{previous:[],statedAction,statedReason,statement})
  assert.deepEqual(scan.basis_history.map(b=>[b.claim,b.earlier.paragraph,b.later.paragraph]),
    [[statedAction.claim,1,3],[statement.claim,2,4]])
  assert.equal(scan.findings.length,3)
  assert.throws(()=>syncScan(plan,src,{previous:[],statedAction:{...statedAction,earlier:'c1p3'},statement}),/更早/)
})

test('the same speech supports two separately reviewed items, and only the motive changes later',async()=>{
  const first='船主告诉沈枝：“是我请林澈来的。我需要他领航。”'
  const second='船主又对沈枝说：“之前没有说实话。我请林澈来是为了解读旧航图。”'
  const config=fixture(first+'\n'+second)
  const say=(claim,cite='c1p1')=>({claim,stance:'相信',method:'转述',cite})
  const action=say('林澈是被船主请来的'),cause=say('林澈被船主请来是因为船主需要他领航')
  const options={tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const shape=s=>syncRequest(options,{outline_action:'discover'},s,plan).tools[0].parameters.properties
  const src={...source,chapters:[{number:1,paragraphs:[first]}]}
  assert.equal(shape(source).statedAction,undefined)
  assert.deepEqual(shape(src).statedAction.properties.method.enum,['转述'])
  assert.throws(()=>syncScan(plan,src,{previous:[],statedAction:{...action,method:'推断'}}),/转述/)
  assert.equal(syncScan(plan,src,{previous:[],statedReason:cause}).findings.length,1)
  assert.throws(()=>syncScan(plan,src,{previous:[],statedAction:cause}),/行为/)
  assert.throws(()=>syncScan(plan,src,{previous:[],statedAction:action,statedReason:action}),/行为/)
  assert.throws(()=>syncScan(plan,src,{previous:[],statedAction:action,statement:{...action}}),/重复/)
  assert.equal(shape(src).statedAction.properties.earlier.type,'string')
  const written=await runOutlineCase({...config,sync(step,data){
    if(step==='lg-team-belief-propose'){
      assert.deepEqual(data.work.findings.map(f=>f.focus),['action','reason'])
      return {changes:{f1:{...create,topic:'邀请人'},f2:{...create,topic:'受邀缘由'}}}
    }
    if(step==='lg-team-belief-verdict')return {items:{...approve.items,r2:approve.items.r1},
      coverage:{...approve.coverage,f2:{match:'r2',reason:'领航的需要'}}}
    return {previous:[],statedAction:action,statedReason:cause}
  }})
  assert.deepEqual(written.errors,[])
  const initial=written.main.items[0].entries
  assert.equal(initial.length,2)
  assert.equal(written.diff.review_items.length,2)
  const updated=say('林澈受邀是因为船主要他解读旧航图','c1p2')
  const changed=await runOutlineCase({...config,state:join(config.state,'second'),replay:true,sync(step,data){
    const why=data.current.find(p=>p.current.topic==='受邀缘由')
    if(step==='lg-team-belief-propose')return {changes:{f1:{op:'update',prior:why.ref}}}
    if(step==='lg-team-belief-verdict')return approve
    return {previous:data.current.map(p=>({ref:p.ref,action:p===why?'change':'keep',reason:'只改动缘由'})),statedReason:updated}
  }})
  assert.deepEqual(changed.errors,[])
  assert.deepEqual(changed.receipts[0],changed.receipts[1])
  assert.equal(changed.receipts[0].count,1)
  assert.equal(changed.diff.review_items.length,1)
  const {before,after}=changed.diff.changes[0]
  assert.deepEqual(before.entries.map(e=>e.key),after.entries.map(e=>e.key))
  const entry=(record,topic)=>record.entries.find(e=>e.structured.topic===topic)
  const origin=(record,topic)=>record.evidence[entry(record,topic).sources[0]-1]
  assert.deepEqual(entry(after,'邀请人').structured,entry(before,'邀请人').structured)
  assert.deepEqual(origin(after,'邀请人'),origin(before,'邀请人'))
  assert.equal(origin(after,'受邀缘由').paragraph,2)
  assert.equal(entry(after,'受邀缘由').structured.conclusion,updated.claim)
})

test('a directional conditional title sends only its own finding back for neutral naming',async()=>{
  const quote='船主对沈枝说：“是我请林澈来的。只要林澈未违约就不会受罚。”'
  const say=claim=>({claim,stance:'相信',method:'转述',cite:'c1p1'})
  const statedAction=say('林澈受船主邀请'),statedCondition=say('林澈只要未违约就不会受罚')
  const options=fixture(quote),title='林澈受罚的条件',correct='船主对林澈的奖惩标准'
  let warned=false,repair=false
  const result=await runOutlineCase({...options,replay:true,rounds:2,sync(step,data,task){
    const round=task.outline_round
    if(step==='lg-team-belief-propose'){
      if(!round)return {changes:{f1:{...create,topic:'邀请人'},f2:{...create,topic:title}}}
      assert.deepEqual(data.work.findings.map(f=>f.claim),[statedCondition.claim])
      assert.match(data.work.findings[0].feedback,/条件.*题名/)
      repair=true
      return {changes:{f1:{...create,topic:correct}}}
    }
    if(step==='lg-team-belief-verdict'){
      if(round)return approve
      assert.deepEqual(data.blocked,['r2'])
      assert.match(data.candidates[1].scope_issue,/条件.*题名/)
      warned=true
      return {items:{...approve.items,r2:{decision:'rejected',reason:'题名方向有歧义'}},
        coverage:{...approve.coverage,f2:{match:'missing',reason:'原文写的是不会受罚的前提'}}}
    }
    return round?{previous:data.current.map(p=>({ref:p.ref,action:'keep',reason:'邀请事实未变'})),statedCondition}:
      {previous:[],statedAction,statedCondition}
  }})
  assert.deepEqual(result.errors,[])
  assert.ok(warned&&repair)
  assert.equal(result.main.items[0].revision,2)
  const entries=result.main.items[0].entries
  assert.deepEqual(entries.map(e=>e.structured.topic),['邀请人',correct])
  assert.equal(entries[1].structured.conclusion,statedCondition.claim)
  assert.deepEqual(result.receipts[0],result.receipts[1])
})

test('postponement and one negative review cannot dismiss a belief or block an unrelated approved item',async()=>{
  const second={claim:'林澈准备离港',method:'推断',stance:'相信',cite:'c1p1'}
  const waiting='暂时来不及确认，留到下一轮'
  const run=await runOutlineCase({...fixture('沈枝看见林澈关了灯，猜他要离港。'),rounds:3,sync(step,data,task){
    const again=task.outline_round>0
    if(step==='lg-team-belief-discover')return {...found,secondary:second}
    if(step==='lg-team-belief-propose'){
      const hold={op:'defer',reason:waiting}
      if(again)assert.deepEqual(data.work.findings.map(f=>f.claim),[second.claim])
      return {changes:again?{f1:hold}:{f1:create,f2:hold}}
    }
    assert.ok(!JSON.stringify(data).includes(waiting))
    if(step==='lg-team-belief-review')return {previous:again?[{ref:'p1',action:'keep',reason:'直接目击'}]:[]}
    return {items:again?{}:approve.items,coverage:Object.fromEntries(data.findings.map(f=>[f.ref,
      f.claim===second.claim?{match:'unsupported',reason:'没有离港的直接证据'}:approve.coverage.f1]))}
  }})
  const [r]=run.receipts
  assert.equal(r.status,'author')
  assert.deepEqual(r.gaps.findings.map(f=>f.claim),[second.claim])
  assert.equal(r.count,1)
  assert.equal(r.rounds[0].written[0].value.conclusion,fact.claim)
  assert.equal(r.revision,1)
})

test('a belief objection must name its reason and cannot double as a duplicate binding',()=>{
  const gaps=syncScan(plan,source,{previous:[],premise:fact})
  const propose=fields=>syncProposal(source,{},plan,gaps,{changes:{f1:{op:'dispute',...fields}}})
  for(const reason of [undefined,' ','x'.repeat(301),false,'和 f2 重复'])
    assert.throws(()=>propose({reason}),/具体原因|同义发现/)
  assert.throws(()=>propose({reason:'原文没有说明谁亲见',by:'p1'}),/不能填写 by/)
  assert.equal(propose({reason:'原句只描述动作，没有说明他看见。'}).dispositions[0].op,'dispute')
})

test('proposers only see plausible destinations, keeping valid siblings and dissent available',()=>{
  const evidence={chapter:1,paragraph:1,quote:'林澈关上灯。'}
  const judgement=(method,claim=fact.claim,stance='相信')=>({method,claim,stance,evidence})
  const old=(row,ref)=>({ref,key:'private-'+ref,proof:[evidence],
    current:{target:'林澈',conclusion:row.claim,stance:row.stance,method:row.method,topic:'灯的操作'}})
  const heard=judgement('听闻'),seen=judgement('亲见'),unknown=judgement('未知')
  const options={provider:'deepseek-account',tools:Object.entries(syncForms).map(([name,parameters])=>({name,parameters}))}
  const fields=(findings,retained=[],previous=[])=>{
    const checks=retained.map((row,i)=>old(row,'p'+(i+1)))
    const request=syncRequest(options,{outline_action:'propose'},source,{checks},
      {gaps:{previous,findings},prior:{}})
    const form=request.tools[0].parameters.properties.changes.properties
    assert.doesNotMatch(JSON.stringify(form),/private-/u)
    return Object.values(form).map(row=>row.properties)
  }
  const [a,b]=fields([heard,unknown],[unknown])
  assert.equal(a.by,undefined)
  assert.deepEqual(a.op.enum,['create','update','dispute','defer'])
  assert.deepEqual(b.by.enum,['p1'])
  const mixed=fields([heard,judgement('听闻','林澈已关灯'),unknown,judgement('听闻',fact.claim,'怀疑')],[heard,seen])
  assert.deepEqual(mixed[0].by.enum,['p1','f2'])
  assert.deepEqual(mixed[1].by.enum,['p1','f1'])
  assert.equal(mixed[2].by,undefined)
  assert.equal(mixed[3].by,undefined)
  assert.deepEqual(fields([judgement('推断')],[seen])[0].by.enum,['p1'])
  assert.equal(fields([heard],[heard],[{key:'private-p1',action:'retire'}])[0].by,undefined)
  assert.equal(fields([seen,judgement('亲见','林澈是船主下令驱逐的对象')])[0].by,undefined)
  const motive={...judgement('转述','林澈受邀是因为他能领航'),focus:'reason'}
  const action={...judgement('转述','林澈受到邀请'),focus:'action'}
  assert.ok(fields([motive,action]).every(row=>!row.by))
  assert.deepEqual(fields([judgement('亲见','林澈不是哨兵')],[judgement('亲见','林澈是哨兵','否认')])[0].by.enum,['p1'])
  assert.equal(fields([heard])[0].by,undefined)
  assert.ok(syncForms.lg_outline_propose.properties.changes.additionalProperties.properties.by.pattern)
})

test('crossed references cannot pass as complete, valid approvals survive one independent repair',async()=>{
  const door={...fact,stance:'相信',claim:'林澈打开门'},key={...door,claim:'林澈拿走钥匙'}
  const pair={previous:[],premise:door,secondary:key}
  const run=await runOutlineCase({...fixture('沈枝看到林澈打开门，拿走钥匙。'),replay:true,rounds:2,sync(step,data,task){
    const repair=task.outline_round>0
    if(step==='lg-team-belief-discover')return pair
    if(step==='lg-team-belief-review'){
      assert.equal(data.work,undefined)
      assert.equal(data.bindings,undefined)
      return repair?{previous:data.current.map(({ref})=>({ref,action:'keep',reason:'仍然成立'}))}:pair
    }
    if(step==='lg-team-belief-propose'){
      if(!repair)return {changes:{f1:{...create,topic:'房门'},f2:{...create,topic:'钥匙去向'}}}
      assert.deepEqual(data.work.findings.map(f=>f.claim),[door.claim,key.claim])
      return {changes:{f1:{op:'covered',by:'p1'},f2:{op:'covered',by:'p2'}}}
    }
    return repair?{coverage:{f1:{match:'p1',reason:'开门'},f2:{match:'p2',reason:'拿钥匙'}}}:
      {items:{r1:approve.items.r1,r2:approve.items.r1},coverage:{f1:{match:'r2',reason:'同段亲见'},f2:{match:'r1',reason:'同段亲见'}}}
  }})
  const [result,replay]=run.receipts
  assert.equal(result.rounds.length,2)
  assert.equal(result.status,'written')
  assert.deepEqual(replay,result)
  assert.equal(result.revision,1)
  assert.equal(result.count,2)
  assert.deepEqual(result.rounds.map(r=>r.written.length),[2,0])
  assert.deepEqual(run.tasks[2].artifact.gaps.findings.map(f=>f.key),['',''])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,5)
})

test('a single nonliteral comparison needs attention when the writer named another destination',()=>{
  const base={target:'林澈',method:'亲见',stance:'相信'}
  const finding={claim:'林澈把灯关了',method:base.method,stance:base.stance,
    evidence:{chapter:1,paragraph:1,quote:'沈枝看到林澈把灯关了，并拿走钥匙。'}}
  const result=({binding,alternate,dispute=false,muted=false,selected='林澈关上灯'})=>{
    const entry=(key,conclusion)=>({key,facet:'knowledge',structured:{...base,conclusion}})
    const entries=[entry('selected',selected),{...entry('other',alternate??'林澈拿走钥匙'),suspended:muted}]
    const scan={subject:'林澈',previous:[],findings:[finding]}
    const carry={findings:[finding],disputed:dispute?[finding]:[],bindings:binding?[{finding,key:binding}]:[]}
    const diff={review_items:[],changes:[{before:{entries},after:{entries}}]}
    return assessReview(scan,diff,carry,{items:[],coverage:[{key:'selected',ref:'f1',reason:'同一处'}]})
  }
  assert.equal(result({}).gaps.findings[0].claim,finding.claim)
  assert.equal(result({binding:'selected'}).gaps,undefined)
  assert.equal(result({binding:'other'}).coverage[0].key,'')
  assert.equal(result({dispute:true}).coverage[0].key,'')
  assert.equal(result({alternate:finding.claim,selected:'林澈拿走钥匙',binding:'selected'}).coverage[0].key,'')
  assert.equal(result({alternate:finding.claim,muted:true,binding:'selected'}).gaps,undefined)
  assert.equal(result({alternate:finding.claim,selected:finding.claim}).gaps,undefined)
})

test('a lone deferred or independently discovered action cannot disappear behind a retained belief',()=>{
  const current={target:'林澈',topic:'灯的操作',conclusion:'林澈关上灯。',method:'亲见',stance:'相信'}
  const entry={key:'lamp',facet:'knowledge',structured:current}
  const diff={changes:[{before:{entries:[entry]},after:{entries:[entry]}}],review_items:[]}
  const finding={claim:'林澈拿走钥匙。',method:'亲见',stance:'相信',evidence:{chapter:3,paragraph:1,quote:'沈枝亲眼看到林澈拿走钥匙。'}}
  const old={ref:'p1',key:'lamp',current,proof:[{chapter:2,paragraph:1,quote:'沈枝看见林澈关上灯。'}]}
  const review=(claim,inherited,binding)=>{
    const f={...finding,claim}
    const scan={subject:'林澈',previous:[{ref:'p1',key:'lamp',action:'keep',reason:'早前判断仍成立'}],findings:[f]}
    const carry={previous:[],findings:inherited?[f]:[],bindings:binding?[{key:'lamp',finding:f}]:[]}
    const input=syncVerdict({checks:[old]},diff,{items:{},coverage:{f1:{match:'p1',reason:'都是亲见'}}},[{...f,ref:'f1'}],scan,source)
    return assessReview(scan,diff,carry,input,source)
  }
  for(const inherited of [true,false]){
    const result=review(finding.claim,inherited,false)
    assert.equal(result.coverage[0].key,'')
    assert.equal(result.gaps.findings[0].claim,finding.claim)
  }
  assert.equal(review('林澈关上灯',true,false).gaps,undefined)
  assert.equal(review('林澈把灯关了',true,true).gaps,undefined)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {auditPlan,captureScan,reconcileScan,assessReview} from '../src/outline-audit.js'
import {runOutlineCase} from './outline-host.mjs'
import {repairTarget} from '../src/outline.js'
import {beliefProposal} from '../src/outline-facts.js'

const quote=(text='林澈关上灯')=>({chapter:1,paragraph:1,quote:text})
const finding={claim:'林澈能关灯。',method:'原文',evidence:quote()}
const source={outline_target:{id:'lin',module:'core@2.ability'},chapters:[{number:1,paragraphs:['林澈关上灯。海风停了。']}]}
const skill={key:'lamp',facet:'skill',structured:{name:'关灯',level:'初学',limit:'动作缓慢'},sources:[1]}
const old={module:source.outline_target.module,entries:[skill]}
const current={...old,entries:[{...skill,structured:{...skill.structured,level:'熟练'}}]}
const prior={revision:1,item:old}
const diff={changes:[{before:old,after:current}],review_items:[{key:'lamp',ref:'r1'}]}
const previous=[{ref:'p1',action:'change',reason:'掌握程度变化'},{ref:'p2',action:'remove',reason:'过去的表现不能证明限制'}]
const coverage=[{ref:'f1',key:'lamp',reason:'已登记'}]
const items=[{ref:'r1',decision:'approved',reason:'有原文'}]
const plan=auditPlan(prior,source)
const scan=captureScan(plan,source,{previous,findings:[finding]})

test('independent assessment is exhaustive and quote-bound, invalid findings cannot unblind',()=>{
  assert.deepEqual(plan.checks.map(p=>p.member),['level','limit'])
  for(const invalid of [[],previous.slice(0,1),[previous[0],previous[0]]])
    assert.throws(()=>captureScan(plan,source,{previous:invalid,findings:[]}),/旧值复核/)
  for(const evidence of [quote('凭空描述'),{...quote(),paragraph:2},{...quote(),chapter:2}])
    assert.throws(()=>captureScan(plan,source,{previous,findings:[{...finding,evidence}]}),/逐字/)
  assert.throws(()=>assessReview({...scan,previous:[]},diff,null,{items,coverage:[]}),/查漏核对/)
})

test('current values stay beside their exact proof and optional details cannot veto independent corrections',()=>{
  const snapshot={...old,evidence:[{document_id:13,paragraph:2,quote:'最近已熟练'},{document_id:9,paragraph:1,quote:'很慢'}],
    entryMeta:[{key:'lamp',fields:{level:[1],limit:[2]}}]}
  const inScope={...source,chapters:[{number:4,document_id:13},{number:1,document_id:9}]}
  const checks=auditPlan({revision:1,item:snapshot},inScope)
  assert.equal(checks.checks[1].current,skill.structured.limit)
  assert.deepEqual(checks.checks[1].proof,[{chapter:1,paragraph:1,quote:'很慢'}])
  const advice=captureScan(checks,inScope,{previous:[{...previous[0],action:'suggest'},previous[1]],findings:[]})
  assert.deepEqual(reconcileScan(advice,diff).required.map(x=>x.member),['limit'])
})

test('an inherited stale member cannot be approved, and a second blind miss does not erase the outstanding issue',()=>{
  assert.deepEqual(reconcileScan(scan,diff).blocked,['r1'])
  assert.throws(()=>assessReview(scan,diff,null,{items,coverage}),/仍保留/)
  const rejected=assessReview(scan,diff,null,{items:[{...items[0],decision:'rejected'}],coverage:[{...coverage[0],key:''}]})
  assert.equal(rejected.gaps.previous.length,2)
  assert.equal(rejected.gaps.findings.length,1)
  const retry={findings:[],previous:[]}
  assert.throws(()=>assessReview(retry,diff,rejected.gaps,{items,coverage}),/仍保留/)
  const fixed=structuredClone(diff)
  fixed.changes[0].after.entries[0].structured.limit=null
  assert.equal(assessReview(retry,fixed,rejected.gaps,{items,coverage}).gaps,undefined)
  assert.throws(()=>assessReview(retry,fixed,rejected.gaps,{items,coverage:[{...coverage[0],key:'other'}]}),/准确事项/)
})

test('extra f opinions are never approvals of r items and never replace a missing audit row',()=>{
  const check={...scan,previous:[]}
  const note={ref:'f1',decision:'approved',reason:'需要补登记'}
  const absent=[{...coverage[0],key:''}]
  const rejected={...items[0],decision:'rejected'}
  const result=assessReview(check,diff,null,{items:[note,rejected],coverage:absent})
  assert.deepEqual(result.items,[rejected])
  assert.equal(result.gaps.findings[0].review_note,note.reason)
  for(const invalid of [[note],[note,note,rejected],[rejected,{...note,ref:'f9'}],[note,rejected,{...note,ref:'r9'}]])
    assert.throws(()=>assessReview(check,diff,null,{items:invalid,coverage:absent}))
  assert.throws(()=>assessReview(check,diff,null,{items:[rejected,note],coverage:[]}),/查漏核对/)
  const dismissed={...note,decision:'rejected',reason:'错用了另一人物的观察'}
  const review=assessReview(check,diff,null,{items:[rejected,dismissed],coverage:absent})
  assert.equal(review.coverage[0].unsupported,true)
  assert.equal(review.gaps,undefined)
  assert.throws(()=>assessReview(check,diff,null,{items:[rejected,dismissed],coverage}),/不能标记/)
  assert.throws(()=>assessReview(check,diff,null,{items:[rejected,note],coverage:[{...absent[0],unsupported:true}]}),/冲突/)
  const repeated=assessReview({previous:[],findings:[]},diff,result.gaps,{items:[rejected],coverage:[{...absent[0],unsupported:true}]})
  assert.equal(repeated.gaps.findings.length,1)
})

test('removing a field never asks for removal of an entire skill, reasons use the review contract limit',()=>{
  assert.equal(scan.previous[1].action,'clear')
  const fixed=structuredClone(diff)
  fixed.changes[0].after.entries[0].structured.limit=null
  const approved={...items[0],reason:'审'.repeat(1000)}
  assert.equal(assessReview(scan,fixed,null,{items:[approved],coverage}).gaps,undefined)
  assert.throws(()=>assessReview(scan,fixed,null,{items:[{...approved,reason:approved.reason+'多'}],coverage}),/1000/)
  fixed.changes[0].after.entries=[]
  assert.throws(()=>assessReview(scan,fixed,null,{items,coverage}),/仍保留/)
  const narrow=auditPlan({revision:1,item:{module:'core@2.state',entries:[{key:'one',facet:'condition',structured:'过去'}]}},source)
  assert.equal(captureScan(narrow,source,{previous:[{ref:'p1',action:'remove',reason:'已不适用'}],findings:[]}).previous[0].action,'retire')
})

test('a direct observation and a causal inference cannot both map to a firsthand belief',()=>{
  const entry={key:'lamp',structured:{method:'亲见',target:'林澈',topic:'灯灭'}}
  const record={changes:[{before:null,after:{entries:[entry]}}],review_items:diff.review_items}
  const independent={findings:[{...finding,method:'亲见'},{...finding,claim:'因有风而关灯',method:'推断'}],previous:[]}
  assert.throws(()=>assessReview(independent,record,null,{items,coverage:[...coverage,{...coverage[0],ref:'f2'}]}),/亲见与推断/)
  const audited=assessReview(independent,record,null,{items,coverage:[...coverage,{ref:'f2',key:'',reason:'需要独立登记'}]})
  assert.equal(audited.gaps.findings[0].method,'推断')
})

function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-blind-')))
  const path=join(root,'book')
  createBook(path).db.close()
  const target={...source.outline_target,title:'林澈'}
  return {path,state:join(root,'team'),outline_target:target,ids:[source.outline_target],brief:'核对林澈的技能，更新档案。'}
}

const observer={id:'shen',title:'沈枝',subject:'林澈',module:'core@2.state'}
const fact={key:'lamp',op:'create',topic:'林澈的动作',conclusion:'林澈关了灯。',method:'亲见',stance:'相信',evidence:quote()}
const witnessed={claim:fact.conclusion,method:fact.method,evidence:quote()}

test('focused belief rows bind only the selected object, preserve topic identity and separate observation from inference',()=>{
  const focused={...source,outline_target:observer}
  const priorItem={entries:[{key:'lamp',structured:{topic:'林澈在哪里'}}]}
  const submit=row=>beliefProposal({beat:'灯灭',changes:[row]},observer,priorItem)
  assert.throws(()=>submit({...fact,op:'update'}),/不能|不得换题/)
  assert.throws(()=>submit(fact),/占用/)
  assert.throws(()=>submit({...fact,key:'light',conclusion:'林澈关了灯，海风停了。'}),/分句/)
  assert.throws(()=>submit({...fact,key:'light',conclusion:'他关了灯'}),/主语/)
  const heard=submit({...fact,key:'news',method:'亲闻'}).changes[0]
  assert.equal(heard.operations[0].structured.method,'听闻')
  assert.deepEqual(heard.operations[0].sources,[1])
  assert.deepEqual(heard.evidence,[quote()])
  const blind=auditPlan({revision:0},focused)
  assert.throws(()=>captureScan(blind,focused,{previous:[],findings:[{...witnessed,claim:'沈枝关灯'}]}),/主语/)
  const scan=captureScan(blind,focused,{previous:[],findings:[witnessed]})
  const bad={changes:[{before:null,after:{entries:[{key:'lamp',structured:{target:'沈枝',method:'亲见'}}]}}],review_items:diff.review_items}
  assert.throws(()=>assessReview(scan,bad,null,{items,coverage}),/另一对象/)
})

test('an explicit independent withdrawal of an obsolete topic resolves its earlier request for replacement',()=>{
  const before={entries:[{key:'lamp',structured:{target:'林澈',topic:'林澈离开'}}]}
  const record={changes:[{before,after:{entries:[]}}],review_items:diff.review_items}
  const carry={previous:[{key:'lamp',action:'change'}],findings:[]}
  const withdrawn={previous:[{key:'lamp',action:'retire'}],findings:[]}
  assert.throws(()=>assessReview({previous:[],findings:[]},record,carry,{items,coverage:[]}),/仍保留/)
  assert.equal(assessReview(withdrawn,record,carry,{items,coverage:[]}).gaps,undefined)
})

test('an explicit clear resolves an earlier change request only for the same attribute',()=>{
  const first={previous:[{key:'lamp',action:'change',member:'limit'}],findings:[]}
  const second={previous:[{key:'lamp',action:'clear',member:'limit'}],findings:[]}
  const fixed=structuredClone(diff)
  fixed.changes[0].after.entries[0].structured.limit=null
  for(const [a,b] of [[first,second],[second,first]]){
    assert.deepEqual(reconcileScan(a,fixed,b).required,second.previous)
    assert.equal(assessReview(a,fixed,b,{items,coverage:[]}).gaps,undefined)
    assert.throws(()=>assessReview(a,diff,b,{items,coverage:[]}),/仍保留/)
  }
  fixed.changes[0].after.entries[0].structured.level='初学'
  assert.throws(()=>assessReview(second,fixed,{previous:scan.previous,findings:[]},{items,coverage:[]}),/仍保留/)
})

test('native scoped belief proposals receive the simple form and retain their original proof',async()=>{
  const run=await runOutlineCase({...fixture(),outline_target:observer,ids:[{id:observer.id,module:observer.module}],brief:'核对沈枝对林澈的认知，更新档案。档案编号 shen。',
    propose(input){
      assert.ok(input.belief_form)
      return {changes:[fact]}
    },
    scan(input){
      assert.ok(input.belief_scope)
      assert.equal(input.outline_diff,undefined)
      return {previous:[],findings:[witnessed]}
    },
    review:()=>({items,coverage})})
  const after=run.diff.changes[0].after
  assert.equal(run.tasks[0].artifact.summary,fact.conclusion)
  assert.equal(after.entries[0].structured.target,observer.subject)
  assert.equal(after.entries[0].structured.conclusion,fact.conclusion)
  assert.equal(after.evidence[0].quote,quote().quote)
  assert.equal(run.tasks[1].artifact.next,'finish')
  assert.equal(run.tasks[1].artifact.audit.findings[0].ref,'f1')
})

test('a rejected paraphrase does not conceal a missing direct observation, an inference or an obsolete premise',async()=>{
  const {path}=fixture(),ids=[{id:observer.id,module:observer.module}]
  const execute=(name,args)=>runOutlineCase({path,ids,state:join(path,'..',name),brief:'核对沈枝对林澈的认知，更新档案。档案编号 shen。',outline_target:observer,...args})
  const stale={...fact,key:'pending',topic:'任务进度',conclusion:'林澈尚未关灯。',method:'推断'}
  const evaluation={...fact,key:'view',topic:'做事风格',conclusion:'林澈办事谨慎。',method:'推断'}
  // Deliberately seed a bad snapshot. The fixture models mechanics only.
  const approve=({ref})=>({ref,decision:'approved',reason:'测试审查'})
  await execute('seed',{propose:()=>({changes:[stale,evaluation]}),scan:()=>({previous:[],findings:[]}),
    review:input=>({items:input.outline_diff.review_items.map(approve),coverage:[]})})
  const inference={...fact,key:'departure',topic:'去向',conclusion:'林澈准备出门。',method:'推断'}
  const shared=beliefProposal({changes:[fact,inference]},observer).changes[0]
  assert.deepEqual(shared.evidence,[quote()])
  assert.deepEqual(shared.operations.map(o=>o.sources),[[1],[1]])
  const checks=[{ref:'p1',action:'remove',reason:'旧前提错误'},{ref:'p2',action:'keep',reason:'评价不变'}]
  let round=0
  const run=await execute('revise',{rounds:2,propose(input){
    if(!input.outline_repair)return {changes:[{...evaluation,op:'update',conclusion:'林澈做事谨慎。'}]}
    assert.equal(input.outline_repair.gaps.previous[0].key,'pending')
    assert.deepEqual(input.outline_repair.gaps.findings.map(f=>f.method),['亲见','推断'])
    return {changes:[fact,inference,{op:'retire',key:'pending',topic:stale.topic,evidence:quote(),reason:'已完成'}]}
  },scan(input){
    assert.equal(input.outline_diff,undefined)
    assert.equal(input.outline_repair,undefined)
    assert.deepEqual(input.outline_audit.checks.map(p=>p.key),['pending','view'])
    return {previous:checks,findings:round?[]:[witnessed,{...witnessed,claim:inference.conclusion,method:'推断'}]}
  },review(input){
    const changes=input.outline_diff.review_items
    if(!round++)return {items:[{ref:'r1',decision:'rejected',reason:'仅改措辞'}],
      coverage:['f1','f2'].map(ref=>({ref,key:'',reason:'遗漏'}))}
    return {items:changes.map(approve),coverage:[coverage[0],{ref:'f2',key:'departure',reason:'推断另记'}]}
  }})
  assert.equal(run.tasks[1].artifact.status,'rejected')
  assert.equal(run.tasks[1].artifact.next,'repair')
  assert.equal(run.tasks[3].artifact.next,'finish')
  const entries=run.main.items[0].entries
  assert.deepEqual(entries.map(e=>e.key).sort(),['departure','lamp','view'])
  assert.equal(entries.find(e=>e.key==='view').structured.conclusion,evaluation.conclusion)
})

test('repeated omissions stop with the author and create no revision',async()=>{
  let attempts=0
  const run=await runOutlineCase({...fixture(),rounds:3,propose:()=>({beat:'无变化',changes:[]}),
    scan:()=>({previous:[],findings:attempts++?[]:[finding]}),
    review:()=>({items:[],coverage:[{ref:'f1',key:'',reason:'尚缺'}]})})
  assert.deepEqual(run.tasks.filter(t=>t.outline_action==='review').map(t=>t.artifact.next),['repair','repair','author'])
  assert.equal(run.main.total,0)
})

test('a partial approval commits before the new proposal, and the new blind check never sees prior gaps',async()=>{
  let reviews=0,scans=0
  const run=await runOutlineCase({...fixture(),rounds:2,
    propose(input,priors){
      const retry=!!input.outline_repair
      assert.equal(priors[0].revision,retry?1:0)
      if(retry)assert.deepEqual(priors[0].item.entries.map(e=>e.key),['other'])
      const op=key=>({op:'create',key,facet:'skill',structured:{name:key==='lamp'?'关灯':'观察',performance:'能关灯。'},sources:[1]})
      return {beat:'分项登记',changes:[{operations:retry?[op('lamp')]:[op('lamp'),op('other')],evidence:[quote()]}]}
    },
    scan(input){
      assert.equal(input.outline_repair,undefined)
      assert.equal(input.outline_check,undefined)
      if(!scans++)return {previous:[],findings:[finding]}
      assert.deepEqual(input.outline_audit.checks.map(e=>e.key),['other'])
      return {previous:[{ref:'p1',action:'keep',reason:'沿用'}],findings:[]}
    },
    review(input){
      if(reviews++)return {items,coverage}
      return {items:input.outline_diff.review_items.map(({key,ref})=>({ref,decision:key==='lamp'?'rejected':'approved',reason:'分项决定'})),
        coverage:[{ref:'f1',key:'',reason:'待重提'}]}
    }})
  assert.equal(run.tasks[1].artifact.commit_first,true)
  assert.equal(run.tasks[1].artifact.next,'repair')
  assert.equal(run.tasks[3].artifact.next,'finish')
  assert.deepEqual(run.main.items[0].entries.map(e=>e.key).sort(),['lamp','other'])
})

test('native no-change claims get a blind check, a separate repair and a separate review without revealing the first proposal',async()=>{
  let probes=0,assessed=0
  const run=await runOutlineCase({...fixture(),rounds:2,attemptForbidden:true,
    propose(input){
      if(!input.outline_repair)return {beat:'不应泄漏的提议',changes:[]}
      assert.equal(input.outline_repair.gaps.findings[0].claim,finding.claim)
      return {beat:'补登记',changes:[{operations:[{op:'create',key:'lamp',facet:'skill',structured:{name:'关灯',performance:'能关灯。'},sources:[1]}],evidence:[quote()]}]}
    },
    scan(input){
      assert.ok(input.outline_audit)
      assert.equal(input.outline_diff,undefined)
      assert.deepEqual(input.inputs,[])
      assert.doesNotMatch(JSON.stringify(input),/不应泄漏的提议|补登记|林澈能关灯|outline_repair/)
      return {previous:[],findings:probes++?[]:[finding]}
    },
    review(input){
      assert.equal(input.outline_check.findings.length,1)
      return assessed++?{items,coverage}:{items:[],coverage:[{ref:'f1',key:'',reason:'漏掉能力表现'}]}
    }})
  assert.equal(probes,2)
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,4)
  assert.equal(run.tasks[1].artifact.next,'repair')
  assert.equal(run.tasks[3].artifact.next,'finish')
  assert.ok(run.errors.some(e=>e.name==='lg_outline_review'))
  assert.equal(run.main.items[0].entries[0].key,'lamp')
})

test('no change with no independent findings never creates a Main revision',async()=>{
  const run=await runOutlineCase({...fixture(),propose:()=>({beat:'没有需要改变的事项。',changes:[]}),
    scan:()=>({previous:[],findings:[]}),review:()=>({items:[],coverage:[]})})
  assert.equal(run.tasks[1].artifact.status,'no_change')
  assert.equal(run.tasks[1].artifact.next,'finish')
  assert.equal(run.main.total,0)
})

test('a normal text stop cannot masquerade as submission, each scoped member may correct it once',async()=>{
  let calls=0,scans=0
  const run=await runOutlineCase({...fixture(),
    propose:()=>++calls===1?null:{beat:'无变化',changes:[]},
    scan:()=>++scans===1?null:{previous:[],findings:[]},review:()=>({items:[],coverage:[]})})
  assert.deepEqual([calls,scans],[2,2])
  assert.ok(run.tasks.every(t=>t.outline_reminded))
  assert.equal(run.main.total,0)
})

test('a second text stop ends incomplete without manufacturing an operation or an approval',async()=>{
  let calls=0
  await assert.rejects(runOutlineCase({...fixture(),propose(){calls++;return null}}),/成员结束但未提交有效候选/)
  assert.equal(calls,2)
})

test('repair is limited to the same owner, source and unresolved independent review',()=>{
  const review={owner:'a',child:'child',source_id:'s',status:'completed',outline_action:'review',audit_scan:{revision:1},outline_round:2,artifact:{gaps:{previous:[],findings:[finding]}}}
  const store={task:()=>review}
  const task={owner:'a',source_id:'s',inputs:['r']}
  for(const other of [{owner:'b'},{source_id:'z'},{child:'child'}])
    assert.throws(()=>repairTarget({},store,source,{...task,...other}),/同一来源/)
  assert.throws(()=>repairTarget({},store,source,task),/作者判断/)
})

// One paragraph can support a result without saying who issued the order.
const belief=(key,topic,conclusion,method='推断')=>({key,facet:'knowledge',sources:[1],
  structured:{target:'林澈',topic,conclusion,method,stance:'相信'}})
function judgeClaims(entries,line,prior=[],previous=[]){
  const evidence=[quote(line)]
  const changes=[{before:{entries:prior,evidence},after:{entries,evidence}}]
  const review_items=entries.map(({key},i)=>({key,ref:'r'+(i+1),sources:[1],op:prior.some(e=>e.key===key)?'update':'create'}))
  const findings=entries.map(({structured:v},i)=>({ref:'f'+(i+1),claim:v.conclusion,method:v.method,stance:v.stance,evidence:evidence[0]}))
  const data={subject:'林澈',previous,findings}
  const input={items:review_items.map(({ref})=>({ref,decision:'approved',reason:'原句可核对'})),
    coverage:entries.map(({key},i)=>({ref:findings[i].ref,key,reason:'原句可核对'}))}
  return {check:reconcileScan(data,{changes,review_items}),result:assessReview(data,{changes,review_items},null,input)}
}

test('the outcome cannot settle an order, other judgments from the same place still pass',()=>{
  const question='林澈是否下令封港'
  const old=belief('order',question,'林澈下令封港')
  const previous=[{key:'order',action:'change',reason:'港口仍然开放'}]
  for(const claim of ['林澈没有封港','林澈没有下令封港']){
    const {check,result}=judgeClaims([belief('order',question,claim),belief('presence','林澈在哪里','林澈在港口')],
      '林澈站在港口，码头仍然开放。',[old],previous)
    assert.deepEqual(check.blocked,['r1'])
    assert.deepEqual(result.items.map(x=>x.decision),['rejected','approved'])
    assert.match(result.items[0].reason,/下令|指令/)
    assert.deepEqual(result.gaps.previous,previous)
    assert.deepEqual(result.gaps.findings.map(x=>x.claim),[claim])
    assert.deepEqual(result.coverage.map(c=>c.key),['','presence'])
  }
  const {result}=judgeClaims([belief('order',question,'林澈没有下令封港','转述')],
    '林澈说：“我未曾下令封港。”',[old],previous)
  assert.equal(result.items[0].decision,'approved')
  assert.equal(result.gaps,undefined)
})

test('a conditional statement must not become unconditional, unrelated lines stay independent',()=>{
  const premise='林澈未违约时可登船'
  const claims=['林澈可登船',premise,'林澈已拿到船票'].map((x,i)=>belief('b'+i,'林澈的行程',x,'转述'))
  const {check,result}=judgeClaims(claims,'林澈已拿到船票。只要没有违约，他就可登船。')
  assert.deepEqual(check.blocked,['r1'])
  assert.deepEqual(judgeClaims([belief('b','林澈是否有责','林澈没有责任','转述')],
    '只要没有违约，他就不承担责任。').check.blocked,['r1'])
  assert.deepEqual(result.items.map(x=>x.decision),['rejected','approved','approved'])
  assert.match(result.gaps.findings[0].reason,/条件/)
  assert.equal(judgeClaims([claims[0]],'只有一张船票。林澈可登船。').result.gaps,undefined)
  assert.equal(judgeClaims([claims[0]],'林澈可登船。只要有票，孩子也可登船。').result.gaps,undefined)
})

test('a new finding about a directive cannot be covered by a retained result or labeled its restatement',()=>{
  const old=belief('b','林澈是否关灯','林澈已关灯','亲见')
  const item={entries:[old],evidence:[quote()]}
  const diff={changes:[{before:item,after:item}],review_items:[]}
  const f={ref:'f1',claim:'林澈下令关灯',stance:'相信',method:'亲见',evidence:quote('林澈下令关灯')}
  const previous=[{key:'b',action:'keep',reason:'独立成立'}]
  for(const restates of [false,true]){
    const finding={...f,...restates&&{method:'推断'}}
    const data={subject:'林澈',previous,findings:[]}
    const carry={findings:[finding],restatements:[{key:'b',finding}]}
    const r=assessReview(data,diff,carry,{items:[],coverage:[{ref:'f1',reason:'同段发生',...restates?{key:'',restates:'b'}:{key:'b'}}]})
    assert.equal(r.coverage[0].key,'')
    assert.equal(r.gaps.findings[0].claim,f.claim)
  }
})

test('names, objects, occupations and permission do not themselves assert an order or condition',()=>{
  for(const line of ['林澈放下令牌','林澈看见传令兵','林澈握着发令枪','林澈留在发令台','林澈拿到指令集','林澈奉命放行']){
    assert.equal(judgeClaims([belief('b','林澈的行动',line)],line).result.gaps,undefined,line)
  }
  for(const line of ['林澈暂时可过桥','林澈此时可过桥']){
    assert.deepEqual(judgeClaims([belief('b','林澈能否过桥',line,'转述')],'只有取得许可才可过桥。').check.blocked,['r1'])
  }
  assert.deepEqual(judgeClaims([belief('b','林澈能否过桥','林澈可过桥','转述')],'只有一人来了，林澈可过桥。').check.blocked,[])
  assert.deepEqual(judgeClaims([belief('b','林澈能否过桥','林澈获许可后可过桥','转述')],'只有取得许可才可过桥。').check.blocked,[])
})

test('literal belief variants share one comparison only with the same stance, source and method',()=>{
  const evidence=quote('林澈已经被放行。')
  const base={claim:'林澈已经被放行。',stance:'相信',method:'亲见',evidence}
  const compared=(delta,subject='林澈')=>reconcileScan({subject,previous:[],findings:[{...base,...delta}]},
    {changes:[],review_items:[]},{findings:[base]}).findings.length
  assert.equal(compared({claim:'林澈已被放行'}),1)
  assert.equal(compared({claim:'林澈已经被放行'}),1)
  for(const change of [{claim:'林澈已被放行？'},{claim:'林澈已被同伴放行'},{claim:'林澈已被放行',method:'推断'},
    {claim:'林澈已被放行',stance:'怀疑'},{claim:'林澈已被放行',evidence:{...evidence,paragraph:2}},
    {claim:'林澈已被放行',evidence:{...evidence,quote:'林澈已经被放行'}}])assert.equal(compared(change),2)
  assert.equal(compared({claim:'林澈已被放行'},null),2)
  assert.equal(base.claim,'林澈已经被放行。')
})

test('a known order cannot be retired solely because its intended effect was prevented',()=>{
  const previous=[{ref:'p1',key:'order',action:'retire',reason:'港口仍开着'}]
  const order=belief('order','林澈是否下令封港','林澈下令封港','未知')
  const arrival=belief('arrival','林澈在哪里','林澈在码头','亲见')
  const before={entries:[order],evidence:[quote('沈枝听港务官说，林澈下令封港。')]}
  const review_items=[{ref:'r1',op:'retire',key:'order',sources:[2]},{ref:'r2',op:'create',key:'arrival',sources:[1]}]
  const scan={subject:'林澈',previous,findings:[]}
  const judge=(challenge,old=before)=>{
    const after={entries:[arrival],evidence:[quote('林澈站在码头。'),quote(challenge)]}
    const diff={changes:[{before:old,after}],review_items}
    const input={items:review_items.map(({ref})=>({ref,decision:'approved',reason:'可核对'})),coverage:[]}
    return [reconcileScan(scan,diff),assessReview(scan,diff,null,input)]
  }
  const [compare,blocked]=judge('实际上港口仍开着，并未封闭。')
  assert.deepEqual(compare.blocked,['r1'])
  assert.match(compare.scope.r1,/指令/)
  assert.deepEqual(blocked.items.map(r=>r.decision),['rejected','approved'])
  assert.deepEqual(blocked.gaps.previous,previous)
  for(const line of ['林澈从来没有下令封港。','沈枝听见了澄清，先前的手令是伪造的。']){
    const [checked,allowed]=judge(line)
    assert.deepEqual(checked.blocked,[])
    assert.equal(allowed.items[0].decision,'approved')
    assert.equal(allowed.gaps,undefined)
  }
  const split={entries:[{...order,sources:[1,2]}],evidence:[...before.evidence,quote('他从码头听到消息。')],
    entryMeta:[{key:'order',fields:{conclusion:[1],method:[2]}}]}
  assert.deepEqual(judge('结果港口仍开着。',split)[0].blocked,['r1'])
  split.entryMeta[0].fields={conclusion:[2],method:[1]}
  assert.deepEqual(judge('结果港口仍开着。',split)[0].blocked,[])
  // No implied permission or blanket refusal on a different type of claim.
  const [other]=judge('他已平安上岸。',{entries:[belief('order','林澈是否遇难','林澈已经遇难')],evidence:[quote('林澈坠海。')]})
  assert.deepEqual(other.blocked,[])
})

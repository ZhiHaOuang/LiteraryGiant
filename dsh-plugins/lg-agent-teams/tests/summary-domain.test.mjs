import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {tmpdir} from 'node:os'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readSummaryIndex} from '../../lg-books/src/story-data/queries.js'
import {digest} from '../../lg-storydata/src/contracts.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {findSummary} from '../src/summary-lookup.js'
import {summaryDirectory} from '../src/summary-locator.js'
import {runOutlineCase} from './outline-host.mjs'
import {progress,attribution} from '../src/summary-domain.js'

const example=[
  {section:'plot',name:'林澈摔伤',field:'事件进度',module:progress,
    evidence:{at:'c2p1',quote:'当夜，林澈摔伤右臂。'},fact:{focus:'摔伤右臂',stage:'已发生',claim:1}},
  {section:'world',name:'涨潮时灯塔熄灭',field:'规则归属',module:attribution,
    evidence:{at:'c1p3',quote:'海岛的灯塔每逢涨潮便熄灭。'},
    fact:{action:'熄灭',holders:['海岛的灯塔'],qualification:'每逢涨潮',voice:'叙述明示',claim:1}}
]
function fixture({name,field,section}){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-domain-'))),path=join(root,'book')
  createStoryFixture(path)
  return {path,state:join(root,'session'),brief:'请核对'+name+'的'+field+'，登记到'+(section==='plot'?'情节':'环境')+'档案。',
    lookup:{section,name}}
}

for(const item of example)test('independent '+item.field+' is verified against the source, then deduplicated',async()=>{
  const {name,section,module,field,evidence,fact}=item
  const config=fixture(item)
  let reviews=0
  const run=await runOutlineCase({...config,rounds:2,sync(step,data,task,n,schema){
    assert.deepEqual(data.event_leads,section==='plot'?['c2p1']:undefined)
    if(step==='lg-team-summary-propose'){
      assert.ok(schema.properties.fact)
      return {beat:name,decision:'create',comparison:'首次核查',text:evidence.quote,basis:'text',evidence:[evidence],fact}
    }
    assert.deepEqual(data.proposal.fact,fact)
    const approved={decision:'approved',reason:'重新核对原文。'}
    const bad=++reviews===1
    if(section==='plot')return {...approved,plot_scope:{focus:name,stage:bad?'尚无定论':fact.stage,scope:'切题',...evidence}}
    const {claim,voice,...authority_check}=fact
    if(bad)delete authority_check.qualification
    return {...approved,world_scope:{voice,...evidence},authority_check}
  }})
  assert.equal(reviews,2)
  assert.deepEqual(run.errors,[])
  assert.equal(run.tasks.length,4)
  assert.equal(run.receipts[0].rounds[0].status,'rejected')
  assert.equal(run.receipts[0].status,'written')
  assert.deepEqual(run.receipts[0].written.fact,fact)
  assert.equal(run.receipts[0].module,module)
  assert.equal(run.main.total,1)
  assert.equal(run.main.items[0].module,module)
  const db=new DatabaseSync(join(config.path,'.literarygiant/story.sqlite3'),{readOnly:true})
  try{
    const votes=db.prepare('SELECT c.actor,c.reviewer,r.decision,r.item_key FROM lg_outline_changes c JOIN lg_outline_item_reviews r USING(token) ORDER BY c.rowid').all()
    assert.deepEqual(votes.map(v=>v.decision),['rejected','approved'])
    assert.ok(votes.every(v=>v.item_key===module.slice(7)&&v.actor!==v.reviewer))
  }finally{db.close()}
  const again=await runOutlineCase({...config,state:join(config.state,'again'),lookup:{section,name:name+'的'+field},sync(step,data){
    assert.deepEqual(data.current.fact,fact)
    assert.deepEqual(data.event_leads,section==='plot'?['c2p1']:undefined)
    if(step==='lg-team-summary-propose')return {decision:'unchanged',beat:name,comparison:'原文无新证据。'}
    return {decision:'approved',reason:'复查无误。'}
  }})
  assert.equal(again.receipts[0].status,'no_change')
  assert.equal(again.main.items[0].revision,1)
})

const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f),summaryIndexAt:readSummaryIndex}
const author=brief=>({id:'owner',session:{snapshotEvents:()=>[
  {type:'user/message',data:{source:{kind:'user'},id:'message',content:[{type:'text',text:brief}]}}
]}})

test('a short document title can request signing eligibility but grants no neighboring action or ambiguous rule',()=>{
  const {path}=fixture(example[1])
  const item=readSummaryIndex(path,2).find(x=>x.type==='world_rule')
  const lookup=(titles,field='签发资格',name='渡河通行证')=>{
    const brief='请核对渡河通行证'+(field?'的'+field:'')+'，登记到环境档案。'
    const service={...books,summaryIndexAt:()=>titles.map((title,i)=>({...item,title,id:'order'+i}))}
    return findSummary(service,path,author(brief),{section:'world',name},{source(){return 's'}})
  }
  const label='渡河须由渡头或巡检签发通行证'
  for(const name of ['渡河通行证','渡河通行证的签发资格']){
    const hit=lookup([label],'签发资格',name)
    assert.equal(hit.can_commit,true)
    assert.equal(hit.title,'渡河通行证')
    assert.equal(hit.item,'规则归属')
  }
  for(const title of ['渡河不须巡检签发通行证','渡河交还通行证','渡河取消签发通行证','渡河只查验通行证'])
    assert.ok(!lookup([title]).can_commit)
  assert.ok(!lookup([label],'').can_commit)
  assert.ok(!lookup([label,'渡河须由关长签发通行证']).can_commit)
})

test('an obsolete sibling does not block the progress slot or contribute a chapter to its authority',()=>{
  const {path}=fixture(example[0]),outline=createOutline(books)
  const row=books.readState(path,d=>d.prepare('SELECT content FROM document_versions WHERE id=1').get())
  const old={section:'plot',module:'core@1.summary',id:'event:injury',title:'林澈摔伤',
    basis:'text',text:'待核对',expected_revision:0,links:[],evidence:[{document_id:1,version_id:1,paragraph:1,
      quote:row.content.split('\n').filter(s=>s.trim())[0],sha256:digest(row.content)}]}
  const token=outline.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'旧资料',changes:[old]},'writer').token
  outline.review(path,token,{decision:'approved',reason:'独立核对。'},'checker')
  outline.commit(path,token)
  books.changeState(path,d=>d.prepare("UPDATE document_versions SET content='修订' WHERE id=1").run())
  const request={section:'plot',name:'林澈摔伤'}
  const inSlot=summaryDirectory(books,path,request,false,true,progress)
  assert.deepEqual(inSlot.matches.find(m=>m.id===old.id)?.chapters,[2])
  assert.equal(inSlot.reserved.some(m=>m.id===old.id),false)
  assert.ok(summaryDirectory(books,path,request).reserved.some(m=>m.id===old.id))
})

test('a scoped as-needed update requires an affirmative author request',()=>{
  for(const entry of example){
    const {path}=fixture(entry)
    const {name,field,section}=entry
    const book=section==='plot'?'情节档案':'环境档案'
    const ask=order=>findSummary(books,path,author('请核对'+name+'的'+field+'，'+order+book+'。'),
      {section,name},{source(){return 's'}})
    assert.equal(ask('按需更新').can_commit,true)
    for(const order of ['只核对','请勿更新','先别改，只核对','考虑是否按需更新','不要按需更新'])
      assert.ok(!ask(order).can_commit)
  }
})

test('only opted-in event lookup returns paragraph hints, never a claim or another event',()=>{
  const {path,lookup,brief}=fixture(example[0])
  const normal=readSummaryIndex(path,2),scoped=readSummaryIndex(path,2,true)
  for(const row of scoped){
    const original=normal.find(v=>v.id===row.id)
    if(row.type!=='event'){assert.deepEqual(row,original);continue}
    assert.ok(original.evidence.every(e=>!Object.hasOwn(e,'paragraph')))
    for(const ref of row.evidence)assert.deepEqual(Object.keys(ref).sort(),['document_id','paragraph','version_id'])
  }
  let frozen
  const view={...books,summaryIndexAt:()=>scoped.map(row=>({...row,
    evidence:row.evidence.map(e=>({...e,quote:'非正文',summary:'无关摘要'}))}))}
  const result=findSummary(view,path,author(brief),lookup,{source(_,s){frozen=s;return 's'}})
  assert.equal(result.can_commit,true)
  assert.equal(result.event_positions,undefined)
  assert.deepEqual(frozen.author_request.event_positions,scoped.find(x=>x.id==='event:injury').evidence)
  assert.equal(JSON.stringify(frozen).includes('非正文'),false)
})

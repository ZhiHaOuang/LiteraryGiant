import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../src/service.js'
import {mainQuotes} from '../src/main-quotes.js'
import {bookInventory} from '../src/inventory.js'
import {summaryChange} from '../src/summary-revision.js'
import {digest} from '../src/contracts.js'
import {progressModule,ruleModule} from '../src/narrative-items.js'

const lines=['总管命人去请船工。','船工已到码头。','通行令一般由渡头或巡检签发。','夜间改由巡检签发。']
const source=i=>({document_id:i+20,version_id:i+20,paragraph:1,quote:lines[i],sha256:digest(lines[i])})
const event=(i=0)=>({id:'dock',title:'请船工',section:'plot',module:progressModule,
  text:lines[i],basis:'text',links:[],evidence:[source(i)],expected_revision:i,
  fact:{focus:i?'到达码头':'派人请船工',stage:i?'已发生':'指令已下达',claim:1}})
const rule=(i=2)=>({id:'order',title:'通行令',section:'world',module:ruleModule,
  text:lines[i],basis:'text',links:[],evidence:[source(i)],expected_revision:i-2,
  fact:{action:'签发',holders:i===2?['渡头','巡检']:['巡检'],qualification:i===2?'一般':'夜间',voice:'叙述明示',claim:1}})
function setup(manuscript=lines){
  const path=mkdtempSync(join(tmpdir(),'lg-narrative-'))
  const {db,document}=createBook(path)
  manuscript.forEach((text,i)=>document(i+20,'chapter',String(i+1),text))
  db.close()
  const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)}
  const api=createOutline(books)
  const propose=(...changes)=>api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:'过渡口',changes},'reader')
  const review=(token,...items)=>api.review(path,token,{items},'checker')
  const commit=token=>api.commit(path,token)
  return {api,books,path,propose,review,commit}
}

function ok({fact},ref='r1'){
  const {focus,...checked}=fact
  return {ref,decision:'approved',reason:'已逐字核对实际动作和限定',checked}
}
const reject={ref:'r2',decision:'rejected',reason:'须再核实权限'}

test('separate votes, no implicit approval, no rejected rule or shared origin on Main',()=>{
  const {propose,review,commit,api,path}=setup()
  const {token}=propose(event(),rule())
  assert.deepEqual(api.inspect(path,token).review_items.map(r=>[r.key,r.op,r.sources]),
    [['event-progress','create',[1]],['rule-attribution','create',[1]]])
  assert.throws(()=>api.review(path,token,{items:[ok(event()),reject]},'reader'),/独立/)
  assert.throws(()=>api.review(path,token,{decision:'approved',reason:'好'},'checker'),/逐项|独立/)
  assert.throws(()=>review(token,ok(event())),/编号/)
  assert.throws(()=>review(token,ok(event(1)),reject),/不符/)
  assert.throws(()=>review(token,ok(event()),ok(rule(3),'r2')),/不符/)
  assert.deepEqual(review(token,ok(event()),reject).approved,['r1'])
  assert.equal(commit(token).partial,true)
  const main=api.main(path)
  assert.equal(main.total,1)
  assert.equal(main.items[0].plotCheck.stage,'指令已下达')
  assert.equal(api.history(path,rule()).length,0)
  assert.equal(api.history(path,event())[0].reviews[0].key,'event-progress')
  assert.equal(api.inspect(path,token).reviews[1].reason,reject.reason)
})

test('different subjects and a legacy summary advance independently, same head conflicts and old evidence survives',()=>{
  const {propose,review,commit,api,path}=setup()
  const {fact,...legacy}=event()
  const old=propose({...legacy,module:'core@1.summary'}).token
  api.review(path,old,{decision:'approved',reason:'核实'},'checker')
  commit(old)
  const first=propose(event(),rule()).token
  review(first,ok(event()),ok(rule(),'r2'))
  commit(first)
  const next=propose(rule(3)).token,other=propose(event(1)).token
  const competing=propose({...event(1),text:'船工到了码头。'}).token
  review(next,ok(rule(3)))
  review(other,ok(event(1)))
  review(competing,ok(event(1)))
  commit(next)
  commit(other)
  assert.throws(()=>commit(competing),/版本/)
  assert.equal(api.main(path).total,3)
  const items=api.history(path,event())
  assert.deepEqual(items.map(r=>[r.revision,r.item.evidence[0].quote,r.plotReview.stage]),
    [[2,lines[1],'已发生'],[1,lines[0],'指令已下达']])
  assert.equal(api.history(path,{id:'dock',module:'core@1.summary'})[0].item.text,lines[0])
  assert.equal(api.history(path,rule())[1].worldOrigin.voice,'叙述明示')
  assert.equal(propose({...event(1),expected_revision:2}).status,'no_change')
})

test('typed items cannot smuggle an ungrounded holder, lose a qualifier or change domain',()=>{
  const {propose}=setup()
  for(const fact of [{claim:2},{holders:['村民']},{qualification:undefined},{qualification:'由'},{voice:'人物说法'},{speaker:1}]){
    assert.throws(()=>propose({...rule(),fact:{...rule().fact,...fact}}))
  }
  assert.throws(()=>propose({...rule(),text:'通行令一般只有渡头或巡检能签发。'}),/排他/)
  assert.throws(()=>propose({...rule(),section:'plot'}))
  assert.throws(()=>propose({...event(),module:'core@1.summary'}))
  assert.throws(()=>propose({...rule(),fact:event().fact}))
  assert.throws(()=>propose({...event(),evidence:[{...source(0),quote:lines[2]}]}),/依据|主张/) // only a valid source address is admissible
})

test('a clipped rule cannot discard limits or borrow a repeated phrase from another clause',()=>{
  const short='渡头或巡检签发'
  const proposeShort=(line,text='通行令由渡头或巡检签发。')=>{
    const {propose}=setup([lines[0],lines[1],line])
    const {qualification,...fact}=rule().fact
    return propose({...rule(),fact,text,evidence:[{...source(2),sha256:digest(line),quote:short}]})
  }
  assert.throws(()=>proposeShort(lines[2],'通行令只能由渡头或巡检签发。'),/限定/)
  assert.throws(()=>proposeShort('通行令只有渡头或巡检签发才算有效。'),/限定/)
  assert.throws(()=>proposeShort('昨日由渡头或巡检签发。今日一般由渡头或巡检签发。'),/重复/)
  assert.equal(proposeShort('账目一般由管事核准，通行令由渡头或巡检签发。').status,'pending')
})

test('reordering the supporting passages alone does not advance the head',()=>{
  const {propose,review,commit}=setup()
  const item={...event(1),expected_revision:0,evidence:[source(1),source(0)]}
  const {token}=propose(item)
  review(token,ok(item))
  commit(token)
  const sorted={...item,expected_revision:1,evidence:[...item.evidence].reverse(),fact:{...item.fact,claim:2}}
  assert.equal(propose(sorted).status,'no_change')
})

test('history, inventory and display agree on the same field and withhold obsolete evidence',()=>{
  const {books,api,path,propose,review,commit}=setup()
  for(const pair of [[event(),rule()],[event(1),rule(3)]]){
    const {token}=propose(...pair)
    review(token,ok(pair[0]),ok(pair[1],'r2'))
    commit(token)
  }
  // createBook starts with three chapters. The four new passages follow.
  const scope={book_id:'test-book',through:7}
  for(const [item,facet,query,idx] of [[event(1),'事件进度','到达码头',1],[rule(3),'规则归属','巡检',3]]){
    const {section,id,module}=item,options={section,id,module,revision:2}
    const input={section,facet,query,history:true}
    const ask=(req=input,s=scope)=>api.searchReviewed(path,s,req).rows
    const [hit]=ask()
    assert.equal(hit.item.label,facet)
    assert.equal(hit.item.previous_reviewed.revision,1)
    assert.equal(hit.item.previous_reviewed.text,lines[idx-1])
    if(section==='plot'){
      assert.equal(hit.item.previous_reviewed.milestone.execution,'未核实')
      assert.equal(hit.item.milestone.execution,undefined)
    }else assert.deepEqual(hit.item.previous_reviewed.rule,{action:'签发',holders:['渡头','巡检'],qualification:'一般'})
    assert.equal(hit.item.text,item.text)
    assert.ok(!JSON.stringify(hit.item).includes('version_id'))
    assert.equal(ask({...input,history:false})[0].item.previous_reviewed,undefined)
    assert.equal(ask(input,{...scope,documents:[20,21,22,23]})[0].item.previous_reviewed,undefined)
    assert.deepEqual(ask(input,{...scope,through:3}),[])
    assert.deepEqual(ask(input,{...scope,documents:[19]}),[])
    assert.throws(()=>ask(input,{...scope,book_id:'another'}))
    const revision=summaryChange(books,path,options)
    assert.equal(revision.current.text,item.text)
    assert.equal(revision.previous.text,lines[idx-1])
    assert.equal(revision.current.fact.claim,undefined)
    const rows=bookInventory(books,path,{section,module,query,sourceDetails:true})
    assert.equal(rows.total,1)
    assert.equal(rows.items[0].value,item.text)
    assert.deepEqual(rows.items[0].fact,revision.current.fact)
    assert.deepEqual(mainQuotes(books,path,options).items.map(e=>e.quote),[lines[idx]])
    assert.throws(()=>mainQuotes(books,path,{...options,revision:1}))
    const replace=n=>books.changeState(path,db=>db.prepare("UPDATE document_versions SET content='旧文已修订' WHERE id=?").run(n+20))
    replace(idx-1)
    assert.equal(ask()[0].item.previous_reviewed,undefined)
    assert.equal(summaryChange(books,path,options).previousUnavailable,true)
    replace(idx)
    assert.deepEqual(ask(),[])
    assert.throws(()=>summaryChange(books,path,options))
    assert.throws(()=>mainQuotes(books,path,options))
    assert.equal(api.history(path,{id,module}).length,2)
  }
})

test('short and long document names locate the same reviewed rule, not unrelated source terms',()=>{
  for(const title of ['渡河通行证','渡河所需通行证']){
    const {api,propose,review,commit,path}=setup()
    const {token}=propose({...rule(),title})
    review(token,ok(rule()))
    commit(token)
    const find=query=>api.searchReviewed(path,{book_id:'test-book',through:7},{query,section:'world',facet:'规则归属'}).rows
    assert.deepEqual(find('渡河所需通行证').map(r=>r.item),find('渡河通行证').map(r=>r.item))
    assert.equal(find('渡河通行证')[0].item.title,title)
    assert.equal(find('渡河作废通行证').length,0)
    assert.equal(find('所需渡头').length,0)
    assert.equal(find('渡河通行证 巡检').length,1)
  }
})

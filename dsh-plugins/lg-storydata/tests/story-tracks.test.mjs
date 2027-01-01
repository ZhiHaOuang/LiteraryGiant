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
import {tracks} from '../src/narrative-items.js'

const lines=['窗台上留着半枚铜钱。','半枚铜钱原来是渡船信物。','汛期渡船停航。','今天唯独医船获准过河。','总管宣布本月暂停禁航。']
const source=i=>({document_id:i+20,version_id:i+20,paragraph:1,quote:lines[i],sha256:digest(lines[i])})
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

const [cause,thread,setupPayoff,condition,exception,expiry]=tracks
function sample(t,stage,start,end,rev=0){
  const world=t.section==='world'
  return {section:t.section,id:world?'ferry':'coin',module:t.module,title:world?'渡船禁航':'铜钱来历',
    text:lines[start]+(lines[end]??''),basis:t===setupPayoff?'inference':'text',links:[],
    evidence:[source(start),...end===undefined?[]:[source(end)]],expected_revision:rev,
    fact:{start:lines[start],stage,voice:'叙述明示',anchor:1,claim:end===undefined?1:2,
      ...world&&{scope:'汛期渡口'},...end!==undefined&&{result:lines[end]}}}
}
function vote(item,ref='r1'){
  const {anchor,claim,voice,stage}=item.fact
  return {ref,checked:{anchor,claim,voice,stage},decision:'approved',reason:'核对前文和结果。'}
}
function write(f,item){
  const {token}=f.propose(item)
  f.review(token,vote(item))
  f.commit(token)
}
const scope={book_id:'test-book',through:8}
test('one question and one setup share a topic, never an approval or an automatic resolution',()=>{
  const f=setup(),{path,api,books}=f
  const open=sample(thread,'待解',0),seed=sample(setupPayoff,'疑似铺垫',0)
  const {token}=f.propose(open,seed)
  assert.throws(()=>f.review(token,vote(open),vote(open,'r2')),/不符/)
  f.review(token,vote(open),{ref:'r2',decision:'rejected',reason:'需重审。'})
  f.commit(token)
  assert.equal(api.main(path).total,1)
  write(f,seed)
  const done=sample(setupPayoff,'已回收',0,1,1)
  write(f,done)
  const {id,module,section,title:query}=done,options={id,module,section,revision:2}
  const lookup=(s=scope)=>api.searchReviewed(path,s,{query,section,facet:setupPayoff.label,history:true}).rows
  const [hit]=lookup()
  assert.equal(hit.item.change.stage,'已回收')
  assert.deepEqual(hit.item.change.fields,{start:'前文线索',result:'后文呼应'})
  assert.deepEqual(hit.item.previous_reviewed.change.fields,{start:'前文线索'})
  assert.equal(hit.item.change.origin.chapter,4)
  assert.equal(hit.item.change.finding.chapter,5)
  assert.equal(hit.item.previous_reviewed.change.stage,'疑似铺垫')
  assert.equal(hit.item.change.claim,undefined)
  assert.equal(api.history(path,open).length,1)
  assert.deepEqual(lookup({...scope,through:4}),[])
  assert.deepEqual(lookup({...scope,documents:[21]}),[])
  const now=bookInventory(books,path,{section,module,query,sourceDetails:true}).items[0]
  assert.equal(now.fact.stage,'已回收')
  assert.deepEqual(now.sourcePositions.map(p=>p.roles),[['origin'],['finding']])
  assert.equal(summaryChange(books,path,options).previous.fact.result,undefined)
  assert.deepEqual(mainQuotes(books,path,options).items.map(e=>e.quote),lines.slice(0,2))
  const reordered={...done,expected_revision:2,fact:{...done.fact,anchor:2,claim:1},evidence:[source(1),source(0)]}
  assert.equal(f.propose(reordered).status,'no_change')
  books.changeState(path,db=>db.prepare('UPDATE documents SET sequence=-99 WHERE id=21').run())
  assert.deepEqual(lookup(),[])
  assert.equal(bookInventory(books,path,{module,freshness:'stale'}).total,1)
  assert.equal(api.main(path).items.find(i=>i.module===module).freshness,'stale')
  assert.throws(()=>mainQuotes(books,path,options))
  assert.throws(()=>summaryChange(books,path,options))
})

test('reject invalid endpoints, backwards payoffs, unscoped rules and attribution laundering',()=>{
  const f=setup(),seed=sample(setupPayoff,'疑似铺垫',0),rule=sample(expiry,'暂时中止',2,4)
  for(const item of [
    sample(setupPayoff,'已回收',1,0),sample(setupPayoff,'已回收',0,0),
    {...seed,basis:'text'},sample(thread,'待解',0,1),sample(thread,'已解决',0),
    {...seed,fact:{...seed.fact,anchor:6}},sample(cause,'推测关联',1,0),
    {...rule,fact:{...rule.fact,voice:'人物说法'}},
    {...rule,fact:{...rule.fact,stage:'明确废止',voice:'传闻'}},
    {...rule,fact:{...rule.fact,scope:''}}, {...rule,section:'plot'}
  ])assert.throws(()=>f.propose(item))
  // Flashbacks can describe a cause after the effect.
  write(f,sample(cause,'明示因果',1,0))
})

test('rule scope, departure and interruption persist and advance independently',()=>{
  const f=setup(),base=sample(condition,'有条件适用',2,2)
  base.fact.claim=1
  base.evidence.pop()
  base.text=lines[2]
  const cases=[base,sample(exception,'个案偏离',2,3),sample(expiry,'暂时中止',2,4)]
  for(const item of cases)write(f,item)
  assert.equal(f.api.main(f.path).total,3)
  for(const [i,t] of [condition,exception,expiry].entries()){
    const rows=f.api.searchReviewed(f.path,scope,{section:'world',query:'渡船禁航',facet:t.label}).rows
    assert.equal(rows.length,1)
    assert.equal(rows[0].item.change.stage,cases[i].fact.stage)
    assert.equal(rows[0].item.change.scope,'汛期渡口')
    assert.deepEqual(rows[0].item.change.fields,{start:t.first,result:t.last})
  }
})

test('a copied finding under another title is vetoed without collapsing two facts in the same passage',()=>{
  const f=setup(),a={...sample(thread,'待解',0),id:'lg:summary:first'}
  const duplicate={...a,title:'谁放了铜钱',id:'lg:summary:second'}
  assert.throws(()=>f.propose(a,duplicate),/已有登记/)
  write(f,a)
  assert.throws(()=>f.propose(duplicate),/已有登记/)
  const different={...duplicate,title:'另一半何在',fact:{...duplicate.fact,start:'另一半何在'}}
  write(f,different)
  assert.equal(f.api.main(f.path).total,2)
  const formatted={...a,expected_revision:1,text:'  '+a.text.replace(/。$/u,'')+'  '}
  assert.equal(f.propose(formatted).status,'no_change')
  assert.equal(f.propose({...formatted,text:'疑似'+a.text}).status,'pending')
})

function report(){
  const prose=['涨潮时禁止过河。','天亮后，信使抵达。','信使说：“我昨日才听说，三天前医船过了河。”']
  const f=setup(prose)
  const evidence=prose.map((quote,i)=>({...source(i),quote,sha256:digest(quote)}))
  const timing={subject:'医船过了河',report:3,event:{ref:3,cue:'三天前'},
    learned:{ref:3,cue:'昨日才听说'},spoken:{ref:2,cue:'天亮后'}}
  const item={...sample(exception,'个案偏离',0,2),title:'医船能否通行',text:'信使说医船过了河，是否获准仍待查。',
    evidence,fact:{start:'涨潮时禁止过河',result:'医船过河',scope:'汛期渡口',stage:'个案偏离',
      voice:'人物说法',by:'信使',speaker:3,anchor:1,claim:3,timing}}
  const approve=(token,t=timing)=>f.review(token,{...vote(item),checked:{...vote(item).checked,by:'信使',speaker:3,timing:t}})
  return {...f,item,timing,approve}
}

test('report time is separately checked and searchable, never inferred from chapter numbers',()=>{
  const {api,path,item,propose,approve,timing,commit,books}=report()
  const {token}=propose(item)
  assert.throws(()=>approve(token,{...timing,learned:timing.event}),/不符/)
  approve(token)
  commit(token)
  const {id,section,module}=item
  const options={section,module,sourceDetails:true}
  const row=bookInventory(books,path,options).items[0]
  assert.deepEqual(row.fact.timing,{subject:timing.subject,event:'三天前',learned:'昨日才听说',spoken:'天亮后'})
  assert.deepEqual(row.sourcePositions.map(x=>x.roles),[['origin'],['spoken'],['finding','speaker','reported','event','learned']])
  const search=(query,s={...scope,through:6})=>api.searchReviewed(path,s,{query,section,facet:'规则例外',history:true}).rows
  const [hit]=search('医船是否能通行')
  assert.equal(search('医船能不能通行')[0].item.title,item.title)
  assert.equal(search('医船不能通行').length,0)
  assert.equal(search('医船 昨日才听说')[0].item.revision,1)
  assert.equal(hit.item.change.timing.sources.spoken.chapter,5)
  assert.equal(hit.item.change.timing.sources.learned.chapter,6)
  assert.equal(hit.item.change.timing.sources.event.chapter,6)
  assert.equal(hit.item.change.timing.event,'三天前')
  assert.deepEqual(search('医船',{...scope,through:6,documents:[20,22]}),[])
  assert.deepEqual(search('医船',{...scope,through:5}),[])
  assert.deepEqual(mainQuotes(books,path,{id,section,module,revision:1}).items.map(e=>e.quote),item.evidence.map(e=>e.quote))
  const swapped={...item,expected_revision:1,evidence:[item.evidence[0],item.evidence[2],item.evidence[1]],
    fact:{...item.fact,speaker:2,claim:2,timing:{subject:timing.subject,report:2,
      event:{...timing.event,ref:2},learned:{...timing.learned,ref:2},spoken:{...timing.spoken,ref:3}}}}
  assert.equal(propose(swapped).status,'no_change')
  const shorter={...timing,subject:'医船过了河。',learned:{ref:3,cue:'昨日'}}
  assert.equal(propose({...item,expected_revision:1,fact:{...item.fact,timing:shorter}}).status,'no_change')
  assert.equal(search('医船')[0].item.change.timing.learned,'昨日才听说')
  const reduced={subject:timing.subject,report:3}
  const next=propose({...item,expected_revision:1,fact:{...item.fact,timing:reduced}})
  approve(next.token,reduced)
  commit(next.token)
  const {change,previous_reviewed:old}=search('医船')[0].item
  assert.equal(change.timing.learned,'未知')
  assert.equal(change.timing.event,'未知')
  assert.equal(change.timing.spoken,'未知')
  assert.equal(old.change.timing.learned,'昨日才听说')
  assert.equal(old.change.timing.event,'三天前')
})

test('a report cannot borrow the scene clock, a hearing date, a phantom cue or an invalid reference',()=>{
  const {item,timing,propose}=report()
  for(const bad of [{report:2},{subject:'全体过河'},{subject:' '},{learned:{ref:5,cue:'昨天'}},
    {event:{ref:3,cue:'昨日'}},{event:timing.spoken},{event:timing.learned},
    {spoken:{ref:2,cue:'清晨'}},{learned:timing.spoken},{event:{ref:2,cue:'天亮后'}},
    {event:{ref:3,cue:'三天前',extra:1}},{year:1}]){
    assert.throws(()=>propose({...item,fact:{...item.fact,timing:{...timing,...bad}}}),JSON.stringify(bad))
  }
  const {by,speaker,...unsigned}=item.fact
  assert.throws(()=>propose({...item,fact:{...unsigned,voice:'传闻'}}),/署名/)
})

test('the UI marks which citation names the speaker without attributing both ends to them',()=>{
  for(const start of [false,true]){
    const f=setup(),item=sample(expiry,start?'恢复适用':'暂时中止',start?4:2,start?2:4)
    const speaker=start?1:2
    Object.assign(item.fact,{voice:'人物说法',by:'总管',speaker})
    const {token}=f.propose(item)
    const review=vote(item)
    Object.assign(review.checked,{speaker,by:'总管'})
    f.review(token,review)
    f.commit(token)
    const row=bookInventory(f.books,f.path,{section:item.section,module:item.module,sourceDetails:true}).items[0]
    assert.equal(row.fact.signatureAt,start?'origin':'finding')
    assert.equal(row.fact.speaker,undefined)
    assert.equal(f.api.history(f.path,item)[0].item.fact.signatureAt,undefined)
  }
})

test('new conditions can narrow a standing rule but a temporary replacement cannot take its place',()=>{
  const f=setup()
  const first=sample(condition,'通常适用',2,2)
  first.fact.claim=1
  first.evidence.pop()
  first.text=lines[2]
  write(f,first)
  const unrelated=sample(condition,'有条件适用',4,3,1)
  unrelated.evidence.push(source(2))
  assert.throws(()=>f.propose(unrelated),/起点原引/)
  const updated=sample(condition,'有条件适用',2,3,1)
  updated.fact.result='汛期，另有准许的医船除外'
  write(f,updated)
  write(f,sample(expiry,'暂时中止',2,4))
  assert.equal(f.api.history(f.path,updated).length,2)
  assert.equal(f.api.main(f.path).total,2)
})

test('direct Main updates cannot silently exchange the original live question or setup',()=>{
  for(const t of [thread,setupPayoff]){
    const f=setup(),base=sample(t,t.stages[0],0)
    base.evidence[0]={...base.evidence[0],quote:'半枚铜钱'}
    write(f,base)
    const change=sample(t,t.stages[2],0,1,1)
    assert.throws(()=>f.propose({...change,evidence:[source(2),source(3)]}),/起点原引/)
    assert.throws(()=>f.propose({...change,evidence:[{...source(0),quote:'窗台'},source(1)]}),/起点原引/)
    write(f,change)
    assert.equal(f.api.history(f.path,change).length,2)
  }
})

test('an exact story facet is selected before the 64-row hydration limit',()=>{
  const f=setup()
  const rule=sample(condition,'通常适用',2,2)
  rule.evidence.pop()
  rule.fact.claim=1
  write(f,rule)
  for(let i=0;i<65;i++){
    const noise=sample(exception,'个案偏离',2,3)
    write(f,{...noise,id:'ferry-'+i,title:'渡船禁航第'+i+'例'})
  }
  const query={query:'渡船',section:'world',facet:'适用条件'}
  const page=f.api.searchReviewed(f.path,scope,query)
  assert.equal(page.limited,false)
  assert.equal(page.rows.length,1)
  assert.equal(page.rows[0].item.label,'适用条件')
  const many=f.api.searchReviewed(f.path,scope,{...query,facet:'规则例外'})
  assert.equal(many.limited,true)
  assert.equal(many.rows.length,64)
})

test('six independent histories survive reopening, denial, restoration and a changed causal explanation',()=>{
  const manuscript=[
    '渡牌上有三道刻痕，持牌人是谁尚未查明。',
    '刻痕标明三号船，档案认定持牌人是船主。',
    '船主名册造假，持牌人的身份重新成谜。',
    '夜渡须持牌。',
    '夜渡验牌只限汛期。',
    '一张告示称医院的船可免验。',
    '洪水期间暂停验牌。',
    '洪水退后恢复验牌。',
    '旧告示系伪造，医院的船也要验牌。',
    '灯灭了，疑似因为闸口漏风。',
    '检查发现灯芯烧断，排除了漏风。',
    '第三道刻痕的缺口与船梯暗锁吻合，渡牌正是开锁的钥匙。',
    '港务局明文废止夜渡验牌制度。'
  ]
  const f=setup(manuscript),current=new Map()
  const ref=i=>({document_id:20+i,version_id:20+i,paragraph:1,quote:manuscript[i],sha256:digest(manuscript[i])})
  const through=3+manuscript.length // createBook has three chapters before the scenario
  for(const [t,stage,a,b] of [
    [thread,'待解',0],[setupPayoff,'疑似铺垫',0],[condition,'通常适用',3,3],
    [exception,'特定例外',3,5],[thread,'已解决',0,1],[setupPayoff,'部分回收',0,1],
    [expiry,'暂时中止',3,6],[cause,'推测关联',9,9],[thread,'重新打开',0,2],
    [exception,'例外被否定',3,8],[expiry,'恢复适用',3,7],[cause,'原归因被推翻',9,10],
    [condition,'有条件适用',3,4],[setupPayoff,'已回收',0,11],[expiry,'明确废止',3,12]
  ]){
    const prior=current.get(t.module),rev=prior?.revision??0
    const world=t.section==='world'
    const id=world?'port':t===cause?'light':'badge'
    const title=world?'夜渡验牌':t===cause?'渡口灯灭':'三号渡牌'
    const evidence=a===b||b===undefined?[ref(a)]:[ref(a),ref(b)]
    const item={id,title,section:t.section,module:t.module,expected_revision:rev,links:[],evidence,
      text:evidence.map(e=>e.quote).join(''),basis:t===setupPayoff||stage==='推测关联'?'inference':'text',
      fact:{start:manuscript[a],stage,voice:'叙述明示',anchor:1,claim:evidence.length,
        ...world&&{scope:'港口夜渡'},...b!==undefined&&{result:manuscript[b]}}}
    write(f,item)
    current.set(t.module,{revision:rev+1,stage})
    const query={query:title,section:t.section,facet:t.label,history:true}
    const search=through=>f.api.searchReviewed(f.path,{...scope,through},query).rows
    const [hit]=search(through)
    assert.equal(hit.item.revision,rev+1)
    assert.equal(hit.item.change.stage,stage)
    assert.equal(hit.item.previous_reviewed?.change.stage,prior?.stage)
    assert.deepEqual(search(through-1),[])
    const opts={id,module:t.module,section:t.section,revision:rev+1}
    if(rev)assert.equal(summaryChange(f.books,f.path,opts).previous.fact.stage,prior.stage)
    assert.deepEqual(mainQuotes(f.books,f.path,opts).items.map(e=>e.quote),evidence.map(e=>e.quote))
    const main=f.api.main(f.path)
    assert.equal(main.total,current.size)
    for(const row of main.items)
      assert.deepEqual({revision:row.revision,stage:row.fact.stage},current.get(row.module))
  }
})

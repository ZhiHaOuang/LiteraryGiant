import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {checkTiming,sameCue,subjectKey} from '../../lg-books/src/story-data/report-time.js'
import {readSummaryIndex} from '../../lg-books/src/story-data/queries.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {checkManualSummary,checkSummarySource,findSummary} from '../src/summary-lookup.js'
import {coverageHints} from '../src/summary-member.js'
import {priorSummary} from '../src/outline.js'
import {checkClockLead,normalizeSummary,reportClockLead} from '../src/summary-record.js'
import {runOutlineCase} from './outline-host.mjs'
const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f),summaryIndexAt:readSummaryIndex}
const author=brief=>({id:'owner',session:{snapshotEvents:()=>[
  {type:'user/message',data:{source:{kind:'user'},id:'message',content:[{type:'text',text:brief}]}}
]}})

function example(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-windows-'))),path=join(root,'book')
  createStoryFixture(path)
  return {state:join(root,'first'),path}
}

test('topic and chapters come from the author and the lead can only pick a bound slot',()=>{
  const {path}=example(),saved=[]
  const outline=createOutline(books)
  const name='渡口灯号',lookup={name,section:'plot'}
  const brief='请结合第1章、第2章，梳理渡口灯号的变化，按需更新情节档案。'
  const find=(ask,args=lookup)=>findSummary(books,path,author(ask),args,{source(_,s){return String(saved.push(s))}},null,()=>outline)
  const found=find(brief)
  assert.equal(found.can_commit,true)
  assert.deepEqual(found.choices.map(c=>c.item),['因果关系','未决事项','伏笔'])
  assert.equal(new Set(found.choices.map(c=>c.source_id)).size,3)
  assert.deepEqual(found.passages.map(c=>c.chapter),[1,2])
  assert.equal(found.source_id,undefined)
  assert.ok(saved.every(s=>s.records.length===0&&!s.temporal))
  for(const s of saved){
    checkSummarySource(books,path,author(brief),s,true)
    assert.throws(()=>checkSummarySource(books,path,author(brief+'请勿修改。'),s,true))
  }
  assert.throws(()=>find(brief,{...lookup,name:'灯号'}))
  assert.throws(()=>find(brief,{...lookup,through_chapter:3}))
  assert.throws(()=>find(brief,{...lookup,section:'world'}))
  assert.throws(()=>find(brief.replace('第2','第1')))
  assert.throws(()=>checkManualSummary(author(brief)))
  const ro=brief.replace('按需更新','仅预览')
  assert.equal(find(ro).can_commit,false)
  assert.throws(()=>checkSummarySource(books,path,author(ro),saved.at(-1),true))
  const only=find(brief.replace('的变化','的伏笔'))
  assert.equal(only.item,'伏笔')
  assert.equal(only.choices,undefined)
  assert.equal(outline.main(path).total,0)
})

for(const world of [false,true])test('review re-locates '+(world?'a condition':'a question')+' and vetoes the wrong stage',async()=>{
  const cfg=example(),name=world?'海岛灯火':'林澈的伤势',section=world?'world':'plot'
  const field=world?'适用条件':'未决事项'
  const brief='请根据第1章、第2章，梳理'+name+'的'+field+'，按需更新'+(world?'环境':'情节')+'档案。'
  const point=world?{at:'c1p3',quote:'海岛的灯塔每逢涨潮便熄灭。'}:{at:'c2p1',quote:'当夜，林澈摔伤右臂。'}
  const stage=world?'有条件适用':'待解',voice='叙述明示'
  const fact={start:world?'灯塔熄灭':'林澈右臂伤势如何',stage,voice,anchor:1,claim:1,
    ...world&&{scope:'海岛',result:'每逢涨潮'}}
  let reviews=0
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},rounds:2,sync(step,data,task,n,schema){
    assert.equal(data.item,field)
    if(step==='lg-team-summary-propose'){
      assert.equal(data.current,null)
      assert.deepEqual(data.rejected_draft,reviews?{text:point.quote,basis:'text',fact,evidence:[point]}:undefined)
      if(reviews)assert.match(data.correction,/独审/)
      return {beat:name,decision:'create',comparison:'首次核对。',text:point.quote,basis:'text',fact,evidence:[point]}
    }
    assert.equal(data.rejected_draft,undefined)
    assert.equal(data.correction,undefined)
    assert.ok(schema.properties.finding)
    assert.equal(schema.properties.world_scope,undefined)
    assert.equal(schema.properties.plot_scope,undefined)
    const bad=++reviews===1
    return {decision:'approved',reason:'对照原文。',finding:{stage:bad?(world?'条件待核':'部分解决'):stage,voice,anchor:point,claim:point}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(reviews,2)
  assert.deepEqual(run.receipts[0].rounds.map(r=>r.status),['rejected','approved'])
  assert.equal(run.receipts[0].status,'written')
  assert.equal(run.main.total,1)
  assert.equal(run.main.items[0].fact.stage,stage)
})

test('a vetoed no-change has no rejected draft and cannot borrow a sibling proposal',async()=>{
  const cfg=example(),name='林澈的伤势',section='plot'
  const brief='请根据第2章，梳理林澈的伤势的未决事项，按需更新情节档案。'
  const point={at:'c2p1',quote:'当夜，林澈摔伤右臂。'}
  const stage='待解',voice='叙述明示'
  let reviews=0
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},rounds:2,sync(step,data,task){
    assert.equal(data.rejected_draft,undefined)
    assert.equal(task.revises_review,undefined)
    if(step==='lg-team-summary-propose'){
      if(!reviews)return {beat:name,decision:'unchanged',comparison:'尚未见到结局。'}
      assert.match(data.correction,/右臂/)
      return {beat:name,decision:'create',comparison:'核到起点。',text:point.quote,basis:'text',
        fact:{start:'右臂伤势如何',stage,voice,anchor:1,claim:1},evidence:[point]}
    }
    if(!reviews++)return {decision:'rejected',reason:'右臂受伤一事已明确，结局待解。'}
    return {decision:'approved',reason:'核对原引。',finding:{stage,voice,anchor:point,claim:point}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(reviews,2)
  assert.equal(run.main.total,1)
  assert.equal(run.receipts[0].status,'written')
})

test('literal topic needs an endpoint with its own direct source, not a passing reference',()=>{
  const {path}=example(),name='海岛的灯塔'
  const brief='请根据第1章，梳理海岛的灯塔的适用条件，按需更新环境档案。'
  let source
  findSummary(books,path,author(brief),{name,section:'world'},{source(_,s){source=s;return 's'}})
  const evidence=[{at:'c1p3',quote:'海岛的灯塔每逢涨潮便熄灭。'}]
  const fact={start:'潮水上涨',result:'不能航行',stage:'有条件适用',scope:'海岛',voice:'叙述明示',anchor:1,claim:1}
  const prior={revision:0,item:null},input={decision:'create',beat:name,text:'海岛的灯塔附近，涨潮不能航行。',basis:'text',comparison:'新建。',evidence,fact}
  assert.throws(()=>normalizeSummary(input,source,prior),/所问名称/)
  const good={...input,text:evidence[0].quote,fact:{...fact,start:'海岛的灯塔熄灭',result:'每逢涨潮'}}
  assert.equal(normalizeSummary(good,source,prior).changes.length,1)
  assert.throws(()=>normalizeSummary({...good,evidence:[{at:'c1p3',quote:'每逢涨潮便熄灭。'}]},source,prior),/所问名称/)
})

for(const recover of [true,false])test('one bounded replacement after interrupted independent review, success='+recover,async()=>{
  const cfg=example(),name='林澈的伤势',section='plot'
  const brief='请根据第2章，梳理林澈的伤势的未决事项，按需更新情节档案。'
  const point={at:'c2p1',quote:'当夜，林澈摔伤右臂。'}
  const stage='待解',voice='叙述明示'
  let attempts=0
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},accountFixture:true,sync(step,data,task){
    if(step==='lg-team-summary-propose')
      return {beat:name,decision:'create',comparison:'首次核对。',text:point.quote,basis:'text',fact:{start:'右臂伤势如何',stage,voice,anchor:1,claim:1},evidence:[point]}
    if(++attempts===1||!recover)return 'max-tokens'
    assert.equal(task.token_recovery,true)
    return {decision:'approved',reason:'独立核对原文。',finding:{stage,voice,anchor:point,claim:point}}
  }})
  assert.equal(attempts,2,JSON.stringify(run.errors))
  const [writer,failed,replacement]=run.tasks
  assert.equal(failed.status,'failed')
  assert.equal(replacement.recovered_review,failed.id)
  assert.notEqual(replacement.child,failed.child)
  assert.deepEqual(replacement.inputs,[writer.id])
  assert.equal(run.main.total,recover?1:0)
  assert.equal(run.receipts.length,recover?1:0)
})

test('unquoted origins are signalled without treating a matching phrase as proof',()=>{
  const passages={c2p6:'疑似猎人营地里拾到一枚铜扣。',c2p7:'铜扣印有红鸟。'}
  const proposal={text:'猎人营地拾到铜扣，印有红鸟。',fact:{start:'铜扣印有红鸟'},evidence:[{at:'c2p7',quote:passages.c2p7}]}
  const check=coverageHints(passages,proposal)
  assert.deepEqual(check.map(h=>h.at),['c2p6'])
  proposal.evidence.push({at:'c2p6',quote:passages.c2p6})
  assert.deepEqual(coverageHints(passages,proposal),[])
})

for(const rule of [false,true])test('an update cannot replace the original '+(rule?'rule':'question')+' with nearby context',()=>{
  const {path}=example(),name='灯塔之谜'
  let source
  const brief=rule?'请根据第1章，梳理灯塔之谜的适用条件，更新环境档案。':'请根据第1章，梳理灯塔之谜的未决事项，更新情节档案。'
  findSummary(books,path,author(brief),{name,section:rule?'world':'plot'},{source(_,s){source=s;return 's'}})
  const {id,section,title,module}=source.summary_target
  const point={at:'c1p3',quote:'涨潮便熄灭'}
  const fact={stage:rule?'有条件适用':'部分解决',start:rule?'灯塔熄灭':'何时熄灯',result:'涨潮时',anchor:1,claim:1,voice:'叙述明示',...rule&&{scope:'海岛'}}
  const old={id,section,title,module,text:'何时熄灯？',links:[],basis:'text',fact:{anchor:1},evidence:[
    {document_id:source.chapters[0].document_id,version_id:source.chapters[0].version_id,paragraph:3,quote:point.quote}]}
  const current={revision:1,item:old}
  const update={beat:name,decision:'update',comparison:'后文说明时间。',fact,basis:'text',text:'涨潮时。',evidence:[{...point,quote:'海岛的灯塔每逢涨潮便熄灭。'}]}
  assert.equal(normalizeSummary(update,source,current).changes.length,1)
  assert.throws(()=>normalizeSummary({...update,evidence:[{...point,quote:'海岛的灯塔'}]},source,current),/起点/)
})

test('a missing prior blocks only that option and never surfaces its text or grants a source',()=>{
  const {path}=example(),name='山路与白灯'
  const brief='请根据第2章，梳理山路与白灯的变化，按需更新情节档案。'
  const saved=[],store={source(_,s){return String(saved.push(s))}}
  const outline={history(_,q){return q.module==='core@1.open-thread'?
    [{revision:1,item:{module:q.module,text:'不可读取的旧判断',evidence:[{document_id:9999,version_id:888,paragraph:1}]}}]:[]}}
  const find=(ask,topic)=>findSummary(books,path,author(ask),{name:topic,section:'plot'},store,null,()=>outline)
  assert.throws(()=>find(brief,'白灯'),/山路与白灯/)
  assert.throws(()=>find(brief.replace('的变化','的未决事项'),name),/原依据/)
  const result=find(brief,name)
  assert.deepEqual(result.unavailable,['未决事项'])
  assert.match(result.notice,/补选原章节/)
  assert.match(result.notice,/无证据的跳过/)
  assert.ok(saved.every(s=>s.author_request.multiple_items))
  assert.deepEqual(result.choices.map(c=>c.item),['因果关系','伏笔'])
  assert.doesNotMatch(JSON.stringify(result),/不可读取的旧判断/)
  assert.equal(saved.length,2)
  assert.ok(saved.every(s=>s.summary_target.module!=='core@1.open-thread'))
  for(const s of saved)checkSummarySource(books,path,author(brief),s,true)
})

test('a quoted verdict is not narration, adjacent narrated changes remain admissible',()=>{
  const title='行船事故'
  const line='“船已无法修复，”管事说道。船底裂开大洞。'
  const source={summary_target:{id:'boat',section:'plot',title,module:'core@1.causality'},
    chapters:[{number:1,paragraphs:['船底触礁。',line]}],through_chapter:1}
  const args={decision:'create',beat:title,text:'触礁后船已无法修复。',comparison:'新建。',basis:'text',
    evidence:[{at:'c1p1',quote:'船底触礁。'},{at:'c1p2',quote:line}],
    fact:{start:'触礁',result:'船已无法修复',voice:'叙述明示',stage:'明示因果',anchor:1,claim:2}}
  const propose=values=>normalizeSummary({...args,...values},source,{revision:0,item:null})
  assert.throws(()=>propose({}),/发言或转述/)
  assert.equal(propose({text:'船底触礁，裂开大洞。',fact:{...args.fact,result:'船底裂开大洞'}}).changes.length,1)
  assert.equal(propose({text:'管事称船已无法修复。',fact:{...args.fact,voice:'人物说法',by:'管事',speaker:2}}).changes.length,1)
})

test('two-part world topics cannot file a different exception from the same season',()=>{
  const source={summary_target:{id:'gate',title:'汛期与夜船停航',section:'world',module:'core@1.rule-exception'},
    chapters:[{number:1,paragraphs:['汛期关闭北门。','信使仍可走北门。','汛期夜船停航。','唯有救援船仍准开行。']}],through_chapter:1}
  const ref=i=>({at:'c1p'+i,quote:source.chapters[0].paragraphs[i-1]})
  const testCase=(a,b)=>normalizeSummary({beat:'汛期例外',comparison:'第一次核实。',decision:'create',basis:'text',
    text:ref(a).quote+ref(b).quote,evidence:[ref(a),ref(b),...a===1?[ref(3)]:[]],
    fact:{start:ref(a).quote,result:ref(b).quote,scope:'汛期',voice:'叙述明示',stage:'特定例外',anchor:1,claim:2}},
    source,{revision:0,item:null})
  assert.throws(()=>testCase(1,2),/题名后半项/)
  // The finding can use a pronoun or paraphrase. One directly relevant end suffices.
  assert.equal(testCase(3,4).changes.length,1)
})

test('approval cannot claim to have removed a phrase still present in a draft',async()=>{
  const cfg=example(),name='林澈的伤势',section='plot'
  const brief='请根据第2章，梳理林澈的伤势的未决事项，按需更新情节档案。'
  const point={at:'c2p1',quote:'当夜，林澈摔伤右臂。'}
  const stage='待解',voice='叙述明示'
  let count=0
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},rounds:2,sync(step,data){
    if(step==='lg-team-summary-propose'){
      if(count)assert.match(data.correction,/独审不能修改/)
      return {beat:name,decision:'create',comparison:'核对伤势。',basis:'text',text:count?point.quote:'传闻他已痊愈。'+point.quote,
        fact:{start:'右臂伤势如何',stage,voice,anchor:1,claim:1},evidence:[point]}
    }
    return {decision:'approved',reason:count++?'前稿“痊愈”已删，符合原引。':'“痊愈”一词无依据，已删。',finding:{stage,voice,anchor:point,claim:point}}
  }})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(run.receipts[0].rounds.map(row=>row.status),['rejected','approved'])
  assert.equal(run.main.items[0].text,point.quote)
})

test('a question inside a bounded plot title is not a request to approve writing',async()=>{
  const cfg=example(),name='林澈能否康复',section='plot'
  const brief='请根据第2章，梳理'+name+'的未决事项，按需更新情节档案。'
  const point={at:'c2p1',quote:'当夜，林澈摔伤右臂。'}
  const stage='待解',voice='叙述明示'
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},sync(step){
    if(step==='lg-team-summary-propose')return {beat:name,decision:'create',comparison:'首次提出问题。',
      text:point.quote,basis:'text',fact:{start:'右臂能否恢复',stage,voice,anchor:1,claim:1},evidence:[point]}
    return {decision:'approved',reason:'原引相符。',finding:{stage,voice,anchor:point,claim:point}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(run.receipts[0].status,'written')
  const outline=createOutline(books)
  let saved
  const find=(ask,title)=>findSummary(books,cfg.path,author(ask),{name:title,section},{source(_,s){saved=s;return 'id'}},null,()=>outline)
  for(const term of ['是否能','能不能']){
    const variant=name.replace('能否',term),ask=brief.replace(name,variant)
    const found=find(ask,variant)
    assert.equal(found.title,name)
    assert.equal(found.current.stage,stage)
    assert.equal(saved.summary_target.id,run.main.items[0].id)
    checkSummarySource(books,cfg.path,author(ask),saved,true)
    assert.throws(()=>checkSummarySource(books,cfg.path,author(brief),saved,true))
  }
  const ro=brief.replace('按需更新','仅预览')
  assert.equal(find(ro,name).can_commit,false)
  assert.throws(()=>checkSummarySource(books,cfg.path,author(ro),saved,true))
  assert.throws(()=>find(brief.replace('按需更新','能否更新'),name))
  const gated=name.replace('康复','先让我确认')
  assert.equal(find(brief.replace(name,gated),gated).can_commit,false)
  for(const key of ['船长能否允许出航','船长能否同意开船','船长能否先给我看','船长能否提交证词']){
    assert.equal(find(brief.replace(name,key),key).can_commit,false)
  }
  const other='林澈能否渡海'
  assert.equal(find(brief.replace(name,other),other).current,undefined)
})

test('three clocks in one sentence stay bound to different actions even with overlapping excerpts',()=>{
  const quote='清晨，信使说：“我昨日才听说，三天前医船进港了。”'
  const point={quote,document_id:1,paragraph:2}
  const check=times=>checkTiming({voice:'人物说法',by:'信使',timing:{subject:'医船进港了',report:1,...times}},
    [point,{...point,quote:'三天前医船进港了'}])
  const event={cue:'三天前',ref:1},spoken={cue:'清晨',ref:1},learned={cue:'昨日',ref:1}
  check({event,spoken,learned})
  assert.throws(()=>check({learned:{cue:'昨日才听说，三天前',ref:1}}),/多个时间/)
  assert.throws(()=>check({event:spoken}),/发言背景/)
  assert.throws(()=>check({spoken:event}),/所述动作/)
  assert.throws(()=>check({learned:{cue:'听说',ref:1}}),/时间词/)
  assert.throws(()=>check({event,spoken:{cue:'三天前',ref:2}}),/同一处/)
})

test('different excerpt lengths agree only at the same unique clock in the same quotation',()=>{
  const line='我刚接到了信，北港于五天前开航！'
  assert.equal(sameCue('learned','我刚接到了信','刚',line),true)
  assert.equal(sameCue('learned','我刚接到了信，北港于五天前','刚',line),false)
  assert.equal(sameCue('learned','我刚接到了信','五天前',line),false)
  assert.equal(sameCue('learned','我刚接到了信','刚',line+'他刚走。'),false)
  assert.equal(sameCue('learned','刚','刚',line+'他刚走。'),false)
  assert.equal(sameCue('event','于五天前','五天前',line),true)
  assert.equal(sameCue('event','于五天前','五天前',line.replace('于','')),false)
  assert.equal(subjectKey('开航！'),subjectKey('开航'))
  assert.notEqual(subjectKey('开航？'),subjectKey('开航'))
  assert.notEqual(subjectKey('未开航'),subjectKey('开航'))
})

for(const prose of [true,false])test('review checks two times in one line · wrong '+(prose?'summary':'finding'),async()=>{
  const cfg=example(),name='北港能否通行',section='plot'
  const brief='请对照第1章、第3章，梳理'+name+'的未决事项，按需更新情节档案。'
  const opening={at:'c1p2',quote:'船夫问北港何时复航。'}
  const close={at:'c3p1',quote:'信使说：“昨日才听说三天前北港复航。”'}
  books.changeState(cfg.path,db=>{
    db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('港口。\n'+opening.quote)
    db.prepare('UPDATE document_versions SET content=? WHERE id=5').run(close.quote)
  })
  const stage='已解决',voice='人物说法',by='信使',subject='北港复航'
  const timing={subject,report:2,event:{ref:2,cue:'三天前'},learned:{ref:2,cue:'昨日才听说'}}
  let reviews=0
  const run=await runOutlineCase({...cfg,brief,lookup:{section,name},rounds:2,sync(step,data){
    if(step==='lg-team-summary-propose'){
      if(reviews)assert.match(data.correction,prose?/摘要.*时间/:/时间/)
      const text=prose&&!reviews?'信使称北港昨日复航。':'信使称北港复航。'
      return {beat:name,decision:'create',comparison:'有了回应。',text,basis:'text',
        fact:{start:'北港何时复航',result:'信使称北港复航',stage,voice,by,speaker:2,anchor:1,claim:2,timing},
        evidence:[opening,close]}
    }
    const wrong=reviews++===0
    return {decision:'approved',reason:'核对发言。',finding:{anchor:opening,claim:close,speaker:close,stage,voice,by,
      timing:{subject,report:close,event:{...close,cue:wrong&&!prose?'昨日':'三天前'},learned:{...close,cue:'昨日才听说'}}}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(reviews,2)
  assert.deepEqual(run.receipts[0].rounds.map(r=>r.status),['rejected','approved'])
  assert.equal(run.main.total,1)
  assert.deepEqual(run.main.items[0].fact.timing,{subject,event:'三天前',learned:'昨日才听说',spoken:'未知'})
})

test('a named report narrows the same topic, does not authorize a different person or a fabricated date',()=>{
  const cfg=example(),name='北港准入',section='world',person='阿远'
  const brief='请对照第1章、第3章，梳理北港准入的规则例外，重点看阿远的转述，按需更新环境档案。'
  const claim='阿远说：“医船已进北港。”'
  books.changeState(cfg.path,db=>{
    db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('北港封航。')
    db.prepare('UPDATE document_versions SET content=? WHERE id=5').run('天亮了。\n'+claim)
  })
  const find=ask=>{
    let saved
    const result=findSummary(books,cfg.path,author(ask),{section,name},{source(_,s){saved=s;return 'id'}})
    return {result,saved}
  }
  const {result,saved}=find(brief)
  assert.equal(result.reporter,person)
  assert.equal(result.can_commit,true)
  const plain=find(brief.replace('重点看阿远的转述，','')).saved
  assert.equal(plain.summary_target.id,saved.summary_target.id)
  assert.notEqual(plain.fingerprint,saved.fingerprint)
  assert.throws(()=>checkSummarySource(books,cfg.path,author(brief.replace('阿远','林澈')),saved,true))
  assert.equal(find(brief.replace('按需更新','仅预览')).result.can_commit,false)
  const prior={item:null,revision:0}
  const fact={start:'北港封航',result:'有医船进港',scope:'北港',voice:'人物说法',by:person,
    stage:'个案偏离',anchor:1,claim:2,speaker:2,timing:{subject:'医船已进北港',report:2,spoken:{ref:3,cue:'天亮了'}}}
  const data={decision:'create',beat:name,comparison:'有转述。',text:'阿远报告医船进港。',basis:'text',
    evidence:[{at:'c1p1',quote:'北港封航。'},{at:'c3p2',quote:claim},{at:'c3p1',quote:'天亮了。'}],fact}
  const submit=x=>normalizeSummary({...data,...x},saved,prior)
  assert.equal(submit({}).changes.length,1)
  assert.throws(()=>submit({fact:{...fact,by:'林澈'}}),/阿远/)
  const forecast='阿远说：“明天就要开船了。”'
  const otherwise=structuredClone(plain)
  otherwise.chapters[1].paragraphs[1]=forecast
  const proposed=structuredClone(data)
  delete proposed.fact.timing
  proposed.evidence=[data.evidence[0],{at:'c3p2',quote:forecast}]
  proposed.text='阿远说明天开船。'
  proposed.fact.result='阿远预告明天开船'
  assert.equal(normalizeSummary(proposed,otherwise,prior).changes.length,1)
  const past='阿远说：“医船离港了。”'
  proposed.evidence[1].quote=otherwise.chapters[1].paragraphs[1]=past
  proposed.text='阿远说医船离港。'
  proposed.fact.result='医船离港'
  assert.throws(()=>normalizeSummary(proposed,otherwise,prior),/timing/)
  const hearsay='传闻医船离港了。'
  proposed.evidence[1].quote=otherwise.chapters[1].paragraphs[1]=hearsay
  proposed.text='传闻有医船离港。'
  proposed.fact.voice='传闻'
  delete proposed.fact.by
  delete proposed.fact.speaker
  assert.equal(normalizeSummary(proposed,otherwise,prior).changes.length,1)
  assert.throws(()=>submit({fact:{...fact,timing:undefined}}),/timing/)
  assert.throws(()=>submit({fact:{...fact,timing:{...fact.timing,event:fact.timing.spoken}}}),/事发/)
  const wrong=structuredClone(data)
  wrong.evidence[1].at='c3p1'
  assert.throws(()=>submit(wrong),/仅 c3p2/)
  wrong.evidence[1].at='c1p1'
  assert.throws(()=>submit(wrong),e=>e.message.includes('不符')&&!e.message.includes('c3p2'))
  const repeated=structuredClone(saved)
  repeated.chapters[1].paragraphs.push(claim)
  wrong.evidence[1].at='c3p1'
  assert.throws(()=>normalizeSummary(wrong,repeated,prior),e=>e.message.includes('不符')&&!e.message.includes('仅 c3p'))
})

test('a new regime and mundane conduct do not support an exception while the directly named practice goes unquoted',()=>{
  const source={summary_target:{id:'port',section:'world',title:'雨季与夜船停航',module:'core@1.rule-exception'},
    through_chapter:3,chapters:[{number:1,paragraphs:['雨季夜船停航。']},{number:2,paragraphs:['本月夜船照开。']},
      {number:3,paragraphs:['船员正忙着卸货。','有船仍然停航。']}]}
  const fact={start:'雨季不得出航',result:'船员卸货',scope:'雨季',voice:'叙述明示',stage:'个案偏离',anchor:1,claim:2}
  const proposal={decision:'create',beat:'港口',comparison:'核对安排。',text:'船员卸货。',basis:'text',fact,
    evidence:[{at:'c1p1',quote:'雨季夜船停航。'},{at:'c3p1',quote:'船员正忙着卸货。'}]}
  const initial={revision:0,item:null}
  assert.throws(()=>normalizeSummary(proposal,source,initial),/补引/)
  assert.equal(normalizeSummary({...proposal,fact:{...fact,start:'夜船照开',result:'有船未开'},text:'夜船照开，仍有船停航。',
    evidence:[{at:'c2p1',quote:'本月夜船照开。'},{at:'c3p2',quote:'有船仍然停航。'}]},source,initial).changes.length,1)
})

test('keeping the quote does not silently erase a clock, while a reviewed correction can withdraw it',async()=>{
  const cfg=example(),name='北港能否通行',section='plot'
  const brief='请对照第1章、第3章，梳理'+name+'的未决事项，按需更新情节档案。'
  const open={at:'c1p2',quote:'船夫问北港何时复航。'}
  const day={at:'c3p1',quote:'昨日的雨一直下到清晨。'}
  const end={at:'c3p2',quote:'信使说：“三天前北港复航。”'}
  books.changeState(cfg.path,db=>{
    db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('港口。\n'+open.quote)
    db.prepare('UPDATE document_versions SET content=? WHERE id=5').run(day.quote+'\n'+end.quote)
  })
  const stage='已解决',voice='人物说法',by='信使',subject='北港复航',lookup={section,name}
  const proposal=first=>({beat:name,decision:first?'create':'update',comparison:first?'有了回应。':'清晨指雨停，说话时间无据。',
    text:first?'信使清晨称北港复航。':'信使称北港复航。',basis:'text',evidence:[open,end,day],
    fact:{start:'北港何时复航',result:'信使称北港复航',stage,voice,by,speaker:2,anchor:1,claim:2,
      timing:{subject,report:2,event:{ref:2,cue:'三天前'},...first&&{spoken:{ref:3,cue:'清晨'}}}}})
  const decision=(first,reason)=>({decision:'approved',reason,
    finding:{anchor:open,claim:end,speaker:end,stage,voice,by,
      timing:{subject,report:end,event:{...end,cue:'三天前'},...first&&{spoken:{...day,cue:'清晨'}}}}})
  const initial=await runOutlineCase({...cfg,brief,lookup,sync:step=>step==='lg-team-summary-propose'?
    proposal(true):decision(true,'以紧邻的清晨为时点。')})
  assert.deepEqual(initial.errors,[])
  assert.equal(initial.main.items[0].fact.timing.spoken,'清晨')
  const api=createOutline(books)
  let source
  findSummary(books,cfg.path,author(brief),lookup,{source(_,s){source=s;return 'id'}},null,()=>api)
  const {id,module}=source.summary_target
  const prior=priorSummary(api,source,id,module)
  assert.throws(()=>normalizeSummary({...proposal(false),comparison:'压缩旧档。'},source,prior),/comparison.*清晨/)
  let n=0
  const updated=await runOutlineCase({...cfg,state:join(cfg.state,'again'),brief,lookup,rounds:2,sync(step,data){
    if(step==='lg-team-summary-propose'){
      if(n)assert.match(data.correction,/未复核撤下的时间依据/)
      return proposal(false)
    }
    return decision(false,n++?'清晨指雨停，非发言时间。':'同意。')
  }})
  assert.deepEqual(updated.errors,[])
  assert.deepEqual(updated.receipts[0].rounds.map(x=>x.status),['rejected','approved'])
  assert.equal(updated.main.items[0].fact.timing.spoken,'未知')
  assert.equal(updated.main.items[0].fact.timing.event,'三天前')
})

test('a relative scene clock includes its starting action and cannot be lent to the later report',()=>{
  const evidence=[{quote:'总管问：“自北港封航已经三个月，船队怎样？”',document_id:6,paragraph:2},
    {quote:'信使回答：“运粮船已经靠岸。”',document_id:6,paragraph:3}]
  const clock={ref:1,cue:'自北港封航已经三个月'}
  const check=slots=>checkTiming({by:'信使',voice:'人物说法',timing:{subject:'运粮船已经靠岸',report:2,...slots}},evidence)
  check({spoken:clock})
  evidence.push({quote:'三月十七日，众人在船坞议事。',document_id:6,paragraph:1})
  for(const cue of ['三月','十七日','三月十七日'])check({spoken:{ref:3,cue}})
  assert.throws(()=>check({spoken:{ref:1,cue:'三个月'}}),/起算事件/)
  assert.throws(()=>check({event:clock}),/事发时间/)
  assert.throws(()=>check({learned:clock}),/得知时间/)
  check({})
})

test('a same-topic interval prompts both readers without assigning a time or widening the window',()=>{
  const a='渡船禁令即日生效。',q='渡船禁令已颁布两个月，河上情况如何？',r='信使回答：“医船已经进港了。”'
  const target={id:'port',module:'core@1.open-thread',section:'plot'}
  const source={summary_target:target,chapters:[
    {number:3,document_id:15,version_id:20,paragraphs:[a]},
    {number:8,document_id:21,version_id:39,paragraphs:[q,r]}]}
  const item={...target,fact:{anchor:1,timing:{report:2,subject:'医船已经进港了'}},
    evidence:[{document_id:15,version_id:20,paragraph:1,quote:a},{document_id:21,version_id:39,paragraph:2,quote:r}]}
  const snapshot=structuredClone(item)
  assert.deepEqual(reportClockLead(source,item),{at:'c8p1',cue:'两个月'})
  for(const field of ['comparison','reason']){
    assert.throws(()=>checkClockLead(source,item,'结论没变',field),new RegExp(field))
    checkClockLead(source,item,'两个月指禁令，并非医船到港所用时间。',field)
  }
  assert.deepEqual(item,snapshot)
  assert.equal(reportClockLead(source,{...item,id:'other'}),undefined)
  const otherBook=structuredClone(source)
  otherBook.chapters[0].paragraphs[0]='此处是南岸。'
  assert.equal(reportClockLead(otherBook,item),undefined)
  const prior=[source.chapters[0]]
  assert.equal(reportClockLead({...source,chapters:prior},item),undefined)
  const cue=line=>{source.chapters[1].paragraphs[0]=line;return reportClockLead(source,item)}
  assert.equal(cue('船长已经在南岸住了三十年。'),undefined)
  assert.equal(cue('渡船禁令还有效吗？'),undefined)
  assert.ok(cue(q))
  source.chapters[1].version_id++
  assert.equal(cue(q),undefined)
  source.chapters[1].version_id--
  item.fact.timing.spoken={ref:3,cue:'渡船禁令已颁布两个月'}
  assert.equal(cue(q),undefined)
})

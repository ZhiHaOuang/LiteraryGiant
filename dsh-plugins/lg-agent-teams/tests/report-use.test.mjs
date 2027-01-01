import test from 'node:test'
import assert from 'node:assert/strict'
import {validateArtifact} from '../src/contracts.js'
import {checkReportUse,checkReportSummary} from '../src/report-use.js'
import {compactReviewedInputs,verifyReads,readStory} from '../src/story-lookup.js'

const report=(fields={})=>({source:'reviewed_main',title:'北港封航',section:'world',label:'规则例外',revision:1,
  change:{by:'信使',timing:{subject:'医船进港了',event:'未知',learned:'未知',spoken:'到清晨时',
    sources:{reported:{chapter:9,paragraph:3},spoken:{chapter:9,paragraph:1}},...fields}}})
const analysis=(claim,reviewed=[report()])=>({role:'analysis',artifact:{summary:'核对报告',findings:[{claim}],reviewed}})
const plan=premise=>({summary:'争论',alternatives:[{title:'封港',premise,beats:['商议对策']}]})

test('an archive read cannot move the report scene into knowledge, action or paragraph numbers',()=>{
  const run=claim=>checkReportUse(analysis(claim).artifact,[report()])
  assert.throws(()=>run('信使在清晨三段称医船进港。'),/段号/)
  assert.throws(()=>run('信使在清晨听说有医船进港。'),/时间归属/)
  assert.throws(()=>run('信使称医船清晨进港了。'),/时间归属/)
  assert.throws(()=>run('信使称到清晨时仍有医船进港。'),/时间归属/)
  assert.throws(()=>run('信使既说到清晨仍有医船进港。'),/时间归属/)
  run('信使称到清晨时仍有大风。')
  run('信使清晨提到医船进港了。')
  run('到清晨时信使称此前医船已进港。')
  run('信使清晨感叹，船主清晨听说有医船进港。')
  run('信使是否清晨听说有医船进港？')
  run('不能据此断定信使清晨听说有船进港。')
  run('假设信使故意误传清晨听说了此事。')
  run('清晨听说别处闹了水灾。')
})

test('planning uses only its own reads and cited upstream items, including a non-summary beat',()=>{
  const wrong=plan('复述信使那句「清晨听说医船进港了」。')
  const inputs=[analysis('信使清晨说话。')]
  assert.throws(()=>checkReportUse(wrong,[],inputs),/时间归属/)
  checkReportUse(wrong,[])
  checkReportUse(wrong,[{...report(),source:'source_record'}])
  const a=plan('核实昨天听到的消息。')
  a.alternatives[0].beats.push('信使说医船昨天进港。')
  const item=report({learned:'昨天我听说',spoken:'未知'})
  assert.throws(()=>checkReportUse(a,[item]),/事发/)
  a.alternatives[0].beats=['信使昨天听说医船进港了。']
  checkReportUse(a,[item])
  checkReportUse(a,[report({learned:'昨天',spoken:'昨天'})])
  const dated=report({learned:'我刚接到信',event:'于五天前'})
  assert.throws(()=>checkReportUse(plan('信使五天前接到信。'),[dated]),/时间归属/)
  checkReportUse(plan('信使刚接到信，信使称医船五天前进港。'),[dated])
})

test('a report alone cannot make the subject a recipient of that report',()=>{
  const item=report()
  item.change.by='提尔.谢'
  const wrong='提尔·谢向船主禀报有医船进港。'
  assert.throws(()=>checkReportUse(plan(wrong),[item]),/听者/)
  assert.throws(()=>checkReportUse(analysis(wrong).artifact,[item]),/听者/)
  checkReportUse(plan('提尔·谢禀报船主进港。'),[item])
  checkReportUse(plan('提尔·谢向谁禀报？'),[item])
  checkReportUse(plan('拟写提尔·谢向船主禀报。'),[item])
  checkReportUse(plan(wrong),[{...item,value:wrong}])
})

test('only the planning copy of equal current packets is compacted, with full history and both handles',()=>{
  const current={...report(),reviewed_ref:'a',revision:2}
  const history={...current,reviewed_ref:'b',previous_reviewed:{revision:1,text:'较早的说法'}}
  const second={...current,reviewed_ref:'c',revision:3}
  for(const originals of [[current,history,second],[history,current,second]]){
    const task=analysis('核实消息',originals)
    const before=structuredClone(task)
    const [copy]=compactReviewedInputs([task])
    assert.deepEqual(copy.artifact.reviewed,[{...history,also_current_refs:['a']},second])
    assert.deepEqual(task,before)
  }
  const other=report({spoken:'未知'})
  const mixed=analysis('复核',[history,{...other,revision:2,reviewed_ref:'d'}])
  assert.equal(compactReviewedInputs([mixed])[0],mixed)
})

test('receipt recheck returns only the submitting reader’s own timing records without giving planning a citation',()=>{
  const source={path:'book',archive_domain:'world',chapters:[],brief:'核对当前已审环境档案。'}
  const store={readSource:()=>source,update(id,patch){Object.assign(tasks[id],patch)},task:id=>tasks[id]}
  const base={owner:'owner',context_read:true,source_id:'s',path:source.path,inputs:[],story_access:'archive'}
  const tasks={a:{...base,id:'a',role:'analysis',status:'completed'},p:{...base,id:'p',role:'planning',inputs:['a']}}
  const service={searchReviewed:()=>({available:true,rows:[{item:report(),stamp:'same'}]})}
  const refs=new Map(),read=t=>verifyReads(store,service,t,undefined,refs)
  readStory(store,service,tasks.a,source,{query:'北港'})
  assert.deepEqual(read(tasks.a),[report()])
  assert.deepEqual(read(tasks.p),[])
  readStory(store,service,tasks.p,source,{query:'北港'})
  assert.deepEqual(read(tasks.p),[report()])
  assert.equal(refs.size,0)
})

test('a correct timing field cannot disguise a shifted date in the prose or result',()=>{
  const fact={by:'信使',timing:{subject:'南岸运粮船已搁浅',report:2,learned:{cue:'我昨日听说',ref:2}}}
  const text='信使昨日听说南岸运粮船已搁浅。'
  checkReportSummary({text,fact})
  checkReportSummary({text:'信使说南岸运粮船是否昨日搁浅，尚未证实。',fact})
  checkReportSummary({text:'不能认定南岸运粮船昨日已搁浅。',fact})
  const wrong='信使称传来消息，南岸运粮船昨日已搁浅。'
  assert.throws(()=>checkReportSummary({text:wrong,fact}),/得知线索/)
  assert.throws(()=>checkReportSummary({text,fact:{...fact,result:wrong}}),/得知线索/)
  const item=report({subject:fact.timing.subject,learned:'我昨日听说',spoken:'未知'})
  assert.throws(()=>checkReportUse(plan(wrong),[item]),/得知线索/)
  checkReportUse(plan('南岸运粮船昨日已加固。'),[item])
  checkReportUse(plan('拟写一段误导，南岸运粮船昨日已搁浅。'),[item])
})


test('only whole repeat pages collapse and prior citations, negative reads and changes remain checkable',()=>{
  const source={path:'book',archive_domain:'world',chapters:[],plan:{contract:true}}
  const task={id:'one',owner:'owner',child:'child',role:'analysis',inputs:[],source_id:'s',path:source.path,
    story_access:'archive',context_read:true,reviewed_citations:true}
  const store={readSource:()=>source,update(id,patch){Object.assign(task,patch)}}
  const first=report(),second={...report(),title:'南港封航'}
  let a='north'
  const service={searchReviewed:(p,s,{query})=>({available:true,rows:query==='空港'?[]:[
    {item:first,stamp:a},...query==='两港'?[{item:second,stamp:'south'}]:[]]})}
  const read=query=>readStory(store,service,task,source,{query}).items
  const [item]=read('北港')
  assert.ok(item.change.timing)
  const [alias]=read('封航')
  assert.deepEqual(alias.repeat_of,{read:1,item:1})
  assert.equal(alias.reviewed_ref,item.reviewed_ref)
  assert.ok(!alias.change)
  assert.ok(task.story_reads[1].bytes<task.story_reads[0].bytes)
  assert.deepEqual(read('两港')[0],item)
  assert.deepEqual(read('空港'),[])
  const refs=new Map()
  verifyReads(store,service,task,undefined,refs)
  assert.deepEqual(refs.get(alias.reviewed_ref),item)
  const claim={summary:'核对通航',unknowns:[],findings:[{kind:'observation',category:'world',claim:'有医船进港。',
    evidence:[{reviewed_ref:alias.reviewed_ref}]}]}
  assert.deepEqual(validateArtifact('analysis',claim,source,1,false,new Map(),refs).reviewed,[item])
  claim.findings[0].evidence=[{chapter:1,paragraph:2,quote:'并无正文权限'}]
  assert.throws(()=>validateArtifact('analysis',claim,source),/只查已审档案.*reviewed_ref/)
  const another={...task,child:'other',story_reads:task.story_reads.slice(0,1)}
  assert.deepEqual(readStory(store,service,another,source,{query:'其他成员'}).items[0],item)
  a='different-proof'
  assert.throws(()=>verifyReads(store,service,task),/已变化/)
})

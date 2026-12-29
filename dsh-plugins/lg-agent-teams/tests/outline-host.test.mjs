import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {runOutlineCase} from './outline-host.mjs'

for (const decision of ['approved','rejected']) test('two real analysis sessions bind one Main proposal: '+decision,async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-outline-team-'))),path=join(root,'book')
  createBook(path).db.close()
  const result=await runOutlineCase({path,state:join(root,'team'),ids:['lin','lamp'],brief:'关灯后更新林澈的人物档案和熄灯的情节档案。',attemptForbidden:true,
    propose(input,priors){
      assert.ok(input.source.chapters[0].paragraphs[0].text.includes('林澈关上灯'))
      assert.deepEqual(priors.map(p=>p.revision),[0,0])
      const basic={basis:'text',evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'}]}
      return {beat:'关灯',changes:[{...basic,id:'lin',title:'林澈',section:'people',text:'他关上了灯。',links:['lamp']},
        {...basic,id:'lamp',title:'熄灯',section:'plot',text:'码头的灯熄灭。',links:[]}]}
    },review(input){assert.equal(input.outline_diff.changes.length,2);return {decision,reason:'已核对动作和情节位置。',
      ...decision==='approved'&&{plot_scope:{focus:'熄灯',stage:'已发生',scope:'切题',at:'c1p1',quote:'林澈关上灯'}}}}})
  assert.ok(result.errors.some(e=>e.name==='lg_outline_propose'))
  assert.equal(result.main.total,decision==='approved'?2:0)
  if(decision==='approved'){
    assert.equal(result.main.items.find(i=>i.id==='lin').related[0].id,'lamp')
    assert.deepEqual(result.diff.plotReview,{focus:'熄灯',stage:'已发生',claim:1})
  }
  else assert.ok(result.errors.some(e=>e.name==='lg_team_outline_commit'))
})


test('two character modules of one dossier are read and independently reviewed in the native tool loop',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-character-team-'))),path=join(root,'book')
  createBook(path).db.close()
  const ids=['core@1.identity','core@1.situation'].map(module=>({id:'lin',module}))
  const result=await runOutlineCase({path,state:join(root,'team'),ids,brief:'审查并更新林澈的身份与辨识、当前处境与资源两个模块。',
    propose(input,priors){
      assert.equal(input.character_protocol.groups.length,8)
      assert.deepEqual(priors.map(p=>p.revision),[0,0])
      return {beat:'关灯',changes:ids.map(({id,module},i)=>({id,module,section:'people',title:'林澈',text:i?'现场关灯。':'名为林澈。',
        basis:'text',links:[],evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'}],entries:[{
          key:i?'light':'name',facet:i?'resources':'name',value:i?'触及现场的灯。':'林澈',tags:[],nature:'observation',scope:'当场',sources:[1]
        }]}))}
    },review(input){
      assert.equal(input.outline_diff.changes[1].after.entries[0].facet,'resources')
      return {decision:'approved',reason:'测试来源与两个模块对应。'}
    }})
  assert.equal(result.diff.status,'committed')
  assert.deepEqual(result.main.items.map(i=>i.module),ids.map(k=>k.module))
})
test('analysis and independent review use the six-category registration protocol in the native tool loop',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-team-registration-'))),path=join(root,'book')
  createBook(path).db.close()
  const module='core@2.profile',names={primary:'林澈',aliases:[]}
  const result=await runOutlineCase({path,state:join(root,'team'),ids:[{id:'lin',module}],brief:'据原文登记林澈的主称谓。',
    propose(input,priors){
      assert.equal(input.registration_protocol.categories.length,6)
      assert.equal(priors[0].revision,0)
      return {beat:'关灯',changes:[{id:'lin',module,section:'people',title:'林澈',text:'主称谓为林澈。',basis:'text',links:[],
        evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'}],operations:[{op:'create',key:'name',facet:'names',structured:names,sources:[1]}]}]}
    },review(input){
      assert.deepEqual(input.outline_diff.changes[0].after.entries[0].structured,names)
      return {items:[{ref:'r1',decision:'approved',reason:'称谓与选定段落一致。'}]}
    }})
  assert.equal(result.diff.status,'committed')
  assert.deepEqual(result.main.items[0].entries[0].structured,names)
})

test('two successive native team runs send only the changed item and review the exact combined snapshot',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-team-items-'))),path=join(root,'book')
  createBook(path).db.close()
  const module='core@2.state'
  const run=stage=>runOutlineCase({path,state:join(root,'stage-'+stage),ids:[{id:'lin',module}],brief:'林澈的在场状态按事项更新。',
    propose(input,priors){
      assert.equal(input.registration_protocol.itemProtocol.actions.update,'更新')
      assert.equal(priors[0].revision,stage)
      const operations=stage?[{op:'update',key:'wind',structured:'海风停了。',sources:[1]}]:[
        {op:'create',key:'light',facet:'condition',structured:'已关灯。',sources:[1]},
        {op:'create',key:'wind',facet:'condition',structured:'能感到海风。',sources:[2]}]
      const source=quote=>({chapter:1,paragraph:1,quote})
      return {beat:'风停',changes:[{id:'lin',module,section:'people',title:'林澈',basis:'text',text:'灯已熄。',links:[],
        evidence:stage?[source('海风停了')]:[source('林澈关上灯'),source('海风')],operations}]}
    },review({outline_diff}){
      const {before,after}=outline_diff.changes[0]
      assert.equal(after.entries.length,2)
      if(stage){
        assert.equal(after.operations.length,1)
        assert.equal(after.operations[0].key,'wind')
        assert.equal(after.entries[0].structured,before.entries[0].structured)
        assert.equal(after.evidence[after.entries[0].sources[0]-1].quote,'林澈关上灯')
        assert.equal(after.evidence[after.entries[1].sources[0]-1].quote,'海风停了')
      }
      return {items:outline_diff.review_items.map(({ref})=>({ref,decision:'approved',reason:'仅验证事项变更和来源。'}))}
    }})
  await run(0)
  const result=await run(1)
  assert.equal(result.diff.status,'committed')
  assert.deepEqual(result.main.items[0].entries.map(e=>e.changedAtRevision),[1,2])
})

test('native targeted registration accepts one item, rejects another and never feeds UI examples',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-team-split-'))),path=join(root,'book')
  createBook(path).db.close()
  const target={id:'lin',module:'core@2.state',title:'林澈'}
  const result=await runOutlineCase({path,state:join(root,'split'),ids:[{id:target.id,module:target.module}],outline_target:target,brief:'只登记林澈的当前处境。',
    propose(input){
      assert.deepEqual(input.source.outline_target,target)
      assert.deepEqual(input.source.records,[])
      assert.equal(input.character_protocol,undefined)
      assert.deepEqual(input.registration_protocol.categories.map(c=>c.id),['state'])
      assert.doesNotMatch(JSON.stringify(input.registration_protocol),/example|安娜/)
      return {beat:'关灯和猜测',changes:[{basis:'text',
        evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'},{chapter:1,paragraph:1,quote:'海风停了'}],
        operations:[{op:'create',key:'rain',facet:'condition',structured:'下雨。',sources:[1]},
          {op:'create',key:'wind',facet:'condition',structured:'海风停了。',sources:[2]}]}]}
    },review({outline_diff}){
      return {items:outline_diff.review_items.map(({ref,key})=>key==='rain'?
        {ref,decision:'rejected',reason:'没有降雨依据。'}:{ref,decision:'approved',reason:'海风确实停了。'})}
    }})
  assert.equal(result.diff.partial,true)
  assert.equal(result.main.items[0].title,target.title)
  assert.deepEqual(result.tasks[1].artifact.rejected,['r1'])
  assert.deepEqual(result.tasks[1].artifact.reviews.map(r=>[r.key,r.decision]),[['rain','rejected'],['wind','approved']])
  assert.deepEqual(result.main.items[0].entries.map(e=>e.key),['wind'])
  assert.doesNotMatch(JSON.stringify(result.main),/下雨|关上灯/)
})

test('the manual agent cannot submit a whole six-category snapshot for a single batch vote',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-agent-items-'))),path=join(root,'book')
  const {db}=createBook(path)
  db.prepare('UPDATE document_versions SET content=? WHERE id=1').run('林澈十七岁。\n左眉有一道疤。')
  db.close()
  const module='core@2.profile'
  const result=await runOutlineCase({path,state:join(root,'team'),ids:[{id:'lin',module}],brief:'请登记林澈的年龄和外貌到档案。',
    propose(input,priors,error){
      const entries=[{key:'age',facet:'age',structured:17,sources:[1]},{key:'appearance',facet:'appearance',structured:'左眉有一道疤。',sources:[2]}]
      if(error)assert.match(JSON.stringify(error),/operations/)
      return {beat:'见面',changes:[{id:'lin',module,section:'people',title:'林澈',text:'年龄和外貌',basis:'text',links:[],
      evidence:[{chapter:1,paragraph:1,quote:'林澈十七岁。'},{chapter:1,paragraph:2,quote:'左眉有一道疤。'}],
      ...error?{operations:entries.map(e=>({op:'create',...e}))}:{entries}}]}},
    review({outline_diff}){
      if(!outline_diff.review_items.length)return {decision:'approved',reason:'笼统批准'}
      return {items:outline_diff.review_items.map(({ref,key})=>({ref,decision:key==='age'?'approved':'rejected',reason:'逐条核实'}))}
    }})
  assert.deepEqual(result.main.items[0].entries.map(e=>e.key),['age'])
  assert.equal(result.diff.reviews.length,2)
  assert.ok(result.errors.some(e=>e.name==='lg_outline_propose'&&/operations/.test(JSON.stringify(e.content))))
})

for(const section of ['plot','world'])for(const valid of [false,true])
test('manually selected chapters keep stage and speaker, '+section+' verified = '+valid,async()=>{
  const plot=section==='plot',title=plot?'关闭东港':'全城戒严'
  const quote=plot?'国王下令关闭东港。':'卫兵说：“全城戒严，今后谁也不能离开。”'
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-team-scope-'))),path=join(root,'book')
  const {db}=createBook(path)
  db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(quote)
  db.close()
  const text=plot?(valid?'国王下令关闭东港。':'东港已经关闭。'):(valid?'卫兵说全城戒严。':'全城戒严。')
  const result=await runOutlineCase({path,state:join(root,'team'),ids:['topic'],brief:'请登记'+title+'的'+(plot?'情节':'环境')+'档案。',
    propose(){return {beat:title,changes:[{id:'topic',title,section,text,basis:'text',links:[],evidence:[{chapter:1,paragraph:1,quote}]}]}},
    review(){return {decision:'approved',reason:'已独立核对',
      ...plot?{plot_scope:{focus:title,stage:valid?'意图或指令':'已发生',scope:'切题',at:'c1p1',quote}}:
        valid?{world_scope:{voice:'人物说法',speaker:'卫兵',marker:'卫兵说',at:'c1p1',quote:'全城戒严'}}:{}}}
  })
  assert.equal(result.diff.status,valid?'committed':'rejected',JSON.stringify(result.errors))
  assert.equal(result.main.total,Number(valid))
  if(valid)assert.deepEqual(plot?result.diff.plotReview:result.diff.worldOrigin,plot?
    {focus:title,stage:'意图或指令',claim:1}:{voice:'人物说法',speaker:1,claim:1})
})

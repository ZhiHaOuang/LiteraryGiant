import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createProtocolEditor,requestOperation} from '../src/protocol-editor.js'
import {baseRegistration,applyOperation,checkValue} from '../src/registration.js'

import {extendGuide,protocolGroups,sectionProtocol} from '../src/section-protocol.js'
import Ajv from 'ajv/dist/2020.js'
import contract from '../../lg-books/src/story-data/contract.json' with {type:'json'}
import {reviewedField,progressGuide,ruleGuide,trackGuides} from '../src/plot-environment-protocol.js'
import mainContract from '../src/contract.json' with {type:'json'}
import {checkShape,valueLimits} from '../src/registration.js'

test('guide examples use named, bounded values and Books examples match the actual payload schemas',()=>{
  const ajv=new Ajv({strict:false,allErrors:true})
  let guides=0,records=0,reviewed=0
  for(const [section,groups] of Object.entries(sectionProtocol))for(const group of groups)for(const field of group.facets){
    if(field.recordType){
      const validate=ajv.compile({$defs:contract.$defs,$ref:'#/$defs/'+field.recordType})
      assert.ok(validate(field.example),field.id+' '+ajv.errorsText(validate.errors))
      records++
    }else{
      checkShape(field.shape)
      checkValue(field.shape,field.example)
      assert.ok(field.shape.members.length>=2)
      assert.ok(field.shape.members.every(m=>m.shape!=='text'))
      if(group.reviewed){
        assert.throws(()=>extendGuide(baseRegistration,{type:'add_guide_term',section,group:group.id,facet:field.id,term:'新词'}),/登记协议/)
        reviewed++
      }else guides++
    }
  }
  assert.equal(reviewed,8)
  assert.equal(guides,28)
  assert.equal(records,9)
})

test('reviewed fields use the storage schema instead of generic tags or zero-based addresses',()=>{
  const validate=new Ajv({strict:false}).compile(mainContract.$defs.change.properties.fact)
  for(const group of [progressGuide,ruleGuide,...trackGuides('plot'),...trackGuides('world')]){
    const {text,...fact}=group.facets[0].example
    assert.ok(validate(fact))
    assert.equal(validate({...fact,claim:0}),false)
    assert.equal(reviewedField(group.id,'claim').hint,'1–8')
    assert.equal(reviewedField(group.id,'text').hint,'入库 ≤800')
    if(fact.start){
      assert.match(reviewedField(group.id,'text').rule,/120.*800/)
      assert.equal(reviewedField(group.id,'start').hint,'短句 ≤100')
    }
    for(const k of Object.keys(fact))assert.ok(reviewedField(group.id,k).hint)
  }
  assert.match(reviewedField(ruleGuide.id,'holders').rule,/64/)
  assert.equal(reviewedField(ruleGuide.id,'holders').hint,'1–12 项')
  assert.match(reviewedField(ruleGuide.id,'voice').rule,/署名/)
})

test('guide additions validate supplied shapes and still read existing local text examples',()=>{
  const facet={id:'tide',label:'潮次',purpose:'记录潮次。',terms:['高潮'],shape:{members:[{id:'count',label:'次数',shape:'integer'}]},example:{count:2}}
  const extend=f=>extendGuide(baseRegistration,{type:'add_guide_facet',section:'world',group:'world.space',facet:f})
  assert.deepEqual(protocolGroups(extend(facet),'world')[0].facets.at(-1).example,{count:2})
  for(const example of [{count:-1},{count:'两次'},{count:2,other:1}])assert.throws(()=>extend({...facet,example}))
  assert.throws(()=>extend({...facet,shape:'sql',example:'x'}))
  assert.throws(()=>extend({...facet,shape:'label',example:'潮'.repeat(valueLimits.label+1)}))
  const {shape,...legacy}=facet
  assert.equal(protocolGroups(extend({...legacy,example:'一日两潮。'}),'world')[0].facets.at(-1).example,'一日两潮。')
})

const extra={type:'add_category',category:{id:'learning',label:'修习',band:'inner',fields:[
  {id:'stage2',label:'境界',many:false,shape:{choices:['入门']},example:'入门'}]}}
const option={type:'add_option',category:'profile',field:'identity',path:['period'],option:'未来规划'}

test('registration examples match their structures; ambiguous fields and unsupported operations are rejected',()=>{
  assert.deepEqual(baseRegistration.categories.map(c=>c.label),['简介','能力','性格','状态','经历','关系'])
  for(const c of baseRegistration.categories)for(const f of c.fields){
    for(const v of [f.example,...f.additionalExamples??[]])checkValue(f.shape,v)
  }
  const next=applyOperation(baseRegistration,extra)
  assert.equal(next.categories.length,7)
  assert.equal(baseRegistration.categories.length,6)
  for(const op of [{type:'write_book'}, {...extra,sql:'invalid'}, {...extra,category:{...extra.category,id:'profile'}},
    {type:'add_field',category:'profile',field:{id:'public-age',label:'公开年龄',many:false,shape:'integer',example:'未知'}},
    {...option,path:['name']},{...option,option:'当前'}]) assert.throws(()=>applyOperation(baseRegistration,op))
  assert.throws(()=>checkValue('labels',['同名','同名']))
  assert.throws(()=>checkValue('label','两行\n称呼'))
})

test('previews are private until applied, persisted, revision-bound and idempotent across restarts',async()=>{
  const profile=mkdtempSync(join(tmpdir(),'lg-reg-'))
  const make=()=>createProtocolEditor(profile,async({message})=>message==='类别'?extra:option)
  const a=make(),b=make()
  const first=await a.propose({revision:0,message:'类别'}),stale=await b.propose({revision:0,message:'选项'})
  assert.deepEqual(a.read(),baseRegistration)
  assert.throws(()=>b.apply({token:first.token}))
  assert.throws(()=>a.apply({token:first.token,operation:option}))
  assert.equal(a.apply({token:first.token}).revision,1)
  assert.equal(make().apply({token:first.token}).revision,1)
  assert.throws(()=>b.apply({token:stale.token}),/已更新/)
  const p=await b.propose({revision:1,message:'选项'})
  assert.equal(b.apply({token:p.token}).revision,2)
  assert.equal(make().read().categories[0].fields.at(-1).shape.members[1].shape.choices.at(-1),'未来规划')
  assert.equal(createProtocolEditor(null,()=>{}).read().revision,0)
  await assert.rejects(()=>a.propose({revision:0,message:'过期'}),/已更新/)
})

test('model request has no tools; tool results, malformed text and incomplete generations cannot be proposals',async()=>{
  let received
  const ctx=chunks=>({get:id=>id==='agentDefaultModel'?{currentSelection:()=>({provider:'fixture',model:'local',reasoningEffort:'max'})}:
    {async *stream(input){received=input;yield*chunks}}})
  const text=JSON.stringify(option),finish={type:'finish',reason:{kind:'stop'}}
  assert.deepEqual(await requestOperation(ctx([{type:'text-delta',text},{type:'block-end',block:{type:'text',text}},finish]),{message:'新增选项'}),option)
  assert.deepEqual(received.tools,[])
  assert.equal(received.model,'local')
  assert.equal(received.reasoningEffort,'max')
  assert.deepEqual(JSON.parse(received.messages[0].content[0].text),{message:'新增选项'})
  for(const chunks of [[{type:'text-delta',text:'一段故事'},finish],[{type:'text-delta',text}],[{type:'tool-call-delta'},finish]]){
    await assert.rejects(()=>requestOperation(ctx(chunks),{message:'新增选项'}))
  }
})


test('Explain resolves the selected definition at the current revision and cannot issue an Apply token',async()=>{
  const profile=mkdtempSync(join(tmpdir(),'lg-explain-'))
  const selection={section:'world',group:'world.space',facet:'route'}
  const request={revision:0,message:'路线该填什么？',selection}
  let reply={type:'explanation',text:'路线记录可达条件和耗时。'},calls=0
  const editor=createProtocolEditor(profile,async(input,mode)=>{
    calls++
    assert.equal(mode,'explain')
    assert.deepEqual(input.selection,selection)
    assert.deepEqual(input.reference,sectionProtocol.world[0])
    return reply
  })
  assert.deepEqual(await editor.explain(request),{text:reply.text})
  for(reply of [extra,{type:'reject'},{type:'explanation',text:'',token:'fake'},{type:'explanation',text:'   '}]){
    await assert.rejects(()=>editor.explain(request))
  }
  for(const invalid of [{selection:undefined},{selection:{...selection,facet:'missing'}},{selection:{...selection,section:'people'}},{revision:8}]){
    await assert.rejects(()=>editor.explain({...request,...invalid}))
  }
  assert.equal(calls,5)
  assert.equal(existsSync(join(profile,'lg-storydata')),false)
})

test('guide models use the same review revision, survive restart, and stay in their own catalog',async()=>{
  const profile=mkdtempSync(join(tmpdir(),'lg-guide-'))
  const facet={id:'tide',label:'潮汐',terms:['满潮'],purpose:'记下什么时候能过河。',example:'晨潮过桥面，午后行人才能涉水。'}
  const group={type:'add_guide_group',section:'world',group:{id:'ferry',label:'渡口',facets:[facet]}}
  let reply=group
  const make=()=>createProtocolEditor(profile,async()=>reply)
  const editor=make(),select={section:'world',group:'world.space',facet:'route'}
  const propose=(selection=select)=>editor.propose({selection,revision:editor.read().revision,message:'新增渡口资料'})
  const first=await propose()
  assert.equal(protocolGroups(editor.read(),'world').length,sectionProtocol.world.length)
  editor.apply({token:first.token})
  assert.equal(protocolGroups(make().read(),'world').at(-1).id,'world.ferry')
  await assert.rejects(()=>propose(),/已存在/)
  await assert.rejects(()=>propose({section:'plot',group:'plot.time'}),/分类不符/)
  await assert.rejects(()=>propose({section:'people',group:'profile'}),/分类不符/)
  reply=extra
  await assert.rejects(()=>propose(),/分类不符/)
  await assert.rejects(()=>propose({section:'world',group:'missing'}),/失效/)
  reply={type:'add_guide_facet',section:'world',group:'world.ferry',facet:{...facet,id:'fee',label:'水脚'}}
  editor.apply({token:(await propose()).token})
  reply={type:'add_guide_term',section:'world',group:'world.ferry',facet:'fee',term:'减免'}
  editor.apply({token:(await propose()).token})
  const saved=make().read()
  assert.deepEqual(protocolGroups(saved,'world').at(-1).facets.at(-1).terms,['满潮','减免'])
  assert.deepEqual(saved.categories,baseRegistration.categories)
  assert.deepEqual(protocolGroups(saved,'plot'),sectionProtocol.plot)
  assert.equal(sectionProtocol.world.some(g=>g.id==='world.ferry'),false)
  for(const op of [{...reply,term:'减免'},{...reply,group:'world'},{...reply,term:'坏\n词'},
      {...group,group:{...group.group,id:'bad id'}},{...reply,path:'book'},{type:'write_story',section:'world'}]){
    assert.throws(()=>extendGuide(saved,op))
  }
})

test('one chat turn uses one scoped model call for an explanation, a follow-up or a reviewable addition',async()=>{
  const profile=mkdtempSync(join(tmpdir(),'lg-protocol-chat-'))
  const selection={section:'people',group:'profile'}
  const context=[],payloads=[]
  const operation={type:'add_field',category:'profile',field:{id:'languages',label:'语言',many:false,shape:'labels',example:['官话','吴语']}}
  let reply={type:'explanation',text:'并列的语言可登记为多个短标签。'}
  const editor=createProtocolEditor(profile,async(payload,mode)=>{
    assert.equal(mode,'chat')
    payloads.push(structuredClone(payload))
    return reply
  })
  const send=message=>editor.chat({revision:0,selection,message,context:[...context]})
  const question='如果想登记会说的语言，如何组织？'
  assert.deepEqual(await send(question),reply)
  context.push('作者：'+question,'助手：'+reply.text)
  reply={type:'clarification',text:'每种语言需要单独注明熟练程度吗？'}
  assert.deepEqual(await send('请把它加到简介'),reply)
  assert.equal(existsSync(join(profile,'lg-storydata')),false)
  context.push('作者：请把它加到简介','助手：'+reply.text)
  reply=operation
  const addition=await send('只登记会说的几种语言')
  assert.equal(addition.type,'proposal')
  assert.deepEqual(addition.proposal.operation,operation)
  assert.equal(existsSync(join(profile,'lg-storydata')),false)
  assert.equal(payloads.length,3)
  assert.deepEqual(payloads[2].context,context)
  assert.deepEqual(payloads[2].selection,selection)
  assert.ok(payloads[2].catalog.categories.some(c=>c.id==='profile'))
  assert.equal(editor.apply({token:addition.proposal.token}).revision,1)
  assert.equal(editor.read().categories[0].fields.at(-1).id,'languages')
})

test('chat text cannot contain operations, switch domains, bypass Apply or modify a book',async()=>{
  const profile=mkdtempSync(join(tmpdir(),'lg-chat-boundary-'))
  let reply={type:'reject'},calls=0
  const editor=createProtocolEditor(profile,async()=>{calls++;return reply})
  const input={revision:0,message:'帮我调整',selection:{section:'world',group:'world.space'}}
  assert.equal((await editor.chat(input)).type,'reject')
  for(reply of [extra,{type:'explanation',text:'好',token:'fake'},{type:'clarification',text:' ',operation:extra},
    {type:'apply',token:'fake'},{type:'reject',sql:'invalid'},{type:'write_story',text:'改正文'}]){
    await assert.rejects(()=>editor.chat(input))
  }
  const before=calls
  await assert.rejects(()=>editor.chat({revision:0,message:'缺少选择'}))
  await assert.rejects(()=>editor.chat({...input,path:'/book'}))
  assert.equal(calls,before)
  assert.equal(existsSync(join(profile,'lg-storydata')),false)
  reply={type:'add_guide_term',section:'world',group:'world.space',facet:'route',term:'最后一班渡船'}
  const {proposal}=await editor.chat(input)
  assert.deepEqual(proposal.operation,reply)
  assert.equal(editor.read().revision,0)
})

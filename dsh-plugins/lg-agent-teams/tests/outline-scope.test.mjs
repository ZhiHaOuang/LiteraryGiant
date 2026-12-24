import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {proposeSummary,priorSummary,reviewTarget,reviewInput} from '../src/outline.js'
import {prepareSource,verifySource} from '../src/context.js'

test('a redundant verdict cannot override a single item or a split decision',()=>{
  const one={ref:'r1',decision:'approved',reason:'有原文'}
  const two={ref:'r2',decision:'rejected',reason:'无原文'}
  assert.deepEqual(reviewInput({decision:'approved',items:[one]}),{items:[one]})
  assert.throws(()=>reviewInput({decision:'approved',items:[one,two]}),/保留每项/)
  assert.throws(()=>reviewInput({decision:'rejected',items:[one]}),/保留每项/)
  assert.throws(()=>reviewInput({decision:'approved',items:[],reason:'ok'}))
})

test('one target excludes old extractions, scopes reads and proposals, and requires specific proof',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-target-'))
  createBook(path).db.close()
  const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f),
    storyData(){throw Error('不得加载其他候选')}}
  const outline=createOutline(books)
  const target={id:'lin',module:'core@2.ability'}
  const input={chapters:[1],through_chapter:1,brief:'只看技能',outline_target:target}
  const source=prepareSource(books,path,input)
  assert.equal(verifySource(books,source),true)
  assert.throws(()=>verifySource(books,{...source,outline_target:{...target,id:'x'}}),/已变化/)
  assert.throws(()=>prepareSource(books,path,{...input,outline_target:{id:'x',module:'core@1.summary'}}),/登记模块/)
  assert.throws(()=>priorSummary(outline,source,'other',target.module),/登记范围/)
  const item={...target,section:'people',title:'林澈',text:'林澈关灯。',basis:'text',links:[],
    evidence:['关上灯','海风'].map(quote=>({chapter:1,paragraph:1,quote})),
    operations:[{op:'create',key:'lamp',facet:'skill',structured:{name:'关灯',performance:'能关灯。'},sources:[1,2]}]}
  const task={child:'a',outline_priors:{'lin/core@2.ability':0}}
  const submit=change=>proposeSummary(outline,books,source,task,{beat:'灯灭',changes:[change]})
  assert.throws(()=>submit({...item,id:'other'}),/登记范围/)
  assert.throws(()=>submit({...item,operations:undefined}),/分项/)
  assert.throws(()=>submit(item),/field_sources/)
  item.operations[0].field_sources={name:[1],performance:[1,2]}
  assert.equal(submit(item).status,'pending')
})

test('knowledge is limited to the named subject and seen titles are reused without changing the evidence',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-subject-'))
  createBook(path).db.close()
  const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)}
  const outline=createOutline(books)
  const target={id:'lin',module:'core@2.state',subject:'沈枝'}
  const source=prepareSource(books,path,{chapters:[1],through_chapter:1,brief:'对沈枝的判断',outline_target:target})
  const task={child:'a',outline_priors:{'lin/core@2.state':0}}
  const evidence=[{chapter:1,paragraph:1,quote:'关上灯'}]
  const create=target=>({op:'create',key:'lamp',facet:'knowledge',structured:{target,topic:'灯',conclusion:'灯已灭。',method:'推断',stance:'相信'},sources:[1]})
  const submit=change=>proposeSummary(outline,books,source,task,{beat:'灯灭',changes:[{...change,evidence}]})
  assert.throws(()=>submit({title:'林澈',operations:[create('其他人')]}),/其他对象/)
  assert.throws(()=>submit({title:'林澈',operations:[{op:'create',key:'lamp',facet:'location',structured:'海边',sources:[1]}]}),/其他对象/)
  const {token}=submit({title:'林澈',operations:[create('沈枝')]})
  outline.review(path,token,{decision:'approved',reason:'审核'},'b')
  outline.commit(path,token)
  const change={operations:[{op:'update',key:'lamp',structured:{stance:'怀疑'},sources:[1]}]}
  assert.throws(()=>submit(change),/版本/)
  task.outline_priors['lin/core@2.state']=1
  const invalid=[
    {op:'update',key:'lamp',structured:{topic:'另一命题',conclusion:'灯不见了。'},sources:[1,2]},
    {...create('其他人'),key:'door',sources:[1,2]}
  ]
  assert.throws(()=>proposeSummary(outline,books,source,task,{beat:'灯灭',changes:[{operations:invalid,
    evidence:[...evidence,{chapter:1,paragraph:1,quote:'海风'}]}]}),
    /lamp .*原主题「灯」.*field_sources.*\ndoor .*其他对象.*field_sources/)
  assert.equal(books.readState(path,db=>db.prepare('SELECT COUNT(*) AS n FROM lg_outline_changes').get().n),1)
  const other=prepareSource(books,path,{chapters:[1],through_chapter:1,brief:'对另一人的判断',outline_target:{...target,subject:'另一人'}})
  const reassign={op:'update',key:'lamp',structured:{topic:'灯',target:'另一人'},sources:[1]}
  assert.throws(()=>proposeSummary(outline,books,other,task,{beat:'灯灭',changes:[{operations:[reassign],evidence}]}),/其他对象/)
  const next=outline.inspect(path,submit(change).token).changes[0].after
  assert.equal(next.title,'林澈')
  assert.equal(next.entries[0].structured.stance,'怀疑')
  assert.deepEqual(next.evidence.map(e=>e.quote),['关上灯'])
  assert.throws(()=>submit({...change,title:'错误标题'}),/名称/)
})

test('Main writes bind the version actually seen and citations to the frozen source',()=>{
  const path=mkdtempSync(join(tmpdir(),'lg-scope-'))
  createBook(path).db.close()
  const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)}
  const outline=createOutline(books),source={path,book_id:'test-book',chapters:[{number:1,document_id:1,version_id:1,paragraphs:['林澈关上灯。海风停了。']}]}
  const item={id:'lin',section:'people',title:'林澈',text:'林澈关灯。',basis:'text',links:[],evidence:[{chapter:1,paragraph:1,quote:'林澈关上灯'}]}
  const input={beat:'灯灭',changes:[item]},task={child:'first',outline_priors:{lin:0}}
  const propose=(source,task,input)=>proposeSummary(outline,books,source,task,input)
  assert.throws(()=>propose(source,{child:'invalid'},input),/先用/)
  assert.throws(()=>propose(source,task,{...input,changes:[{...item,evidence:[{...item.evidence[0],chapter:2}]}]}),/引文/)
  const {token}=propose(source,task,input)
  outline.review(path,token,{decision:'approved',reason:'有原文支持'},'second');outline.commit(path,token)
  assert.throws(()=>propose(source,{...task,child:'stale'},input),/版本已变化/)
  assert.throws(()=>priorSummary(outline,{...source,chapters:[]},'lin'),/任务范围外/)
  const proposal={owner:'root',source_id:'s',child:'first',status:'completed',outline_action:'propose',artifact:{token}}
  const review={owner:'root',source_id:'s',inputs:['p'],child:'second'},store={task:()=>proposal}
  assert.throws(()=>reviewTarget(outline,store,source,{...review,child:'first'}),/独立提议/)
  assert.throws(()=>reviewTarget(outline,store,source,{...review,owner:'other'}),/独立提议/)
  assert.throws(()=>reviewTarget(outline,store,source,{...review,source_id:'other'}),/独立提议/)
})


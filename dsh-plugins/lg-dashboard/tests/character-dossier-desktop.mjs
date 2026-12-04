// Run after prepare-book-sections.mjs in a dedicated synthetic profile.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {Context} from '@deepseek-ai/cordis'
import * as books from '../../lg-books/index.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {createProtocolEditor} from '../../lg-storydata/src/protocol-editor.js'
import {digest} from '../../lg-storydata/src/contracts.js'
import {storyRecordHistory,importStoryData} from '../../lg-books/src/story-data/store.js'
import {contractHash} from '../../lg-books/src/story-data/validate.js'

const stage=process.env.LG_DASHBOARD_TEST_ROOT
assert.ok(stage?.includes('/LitIsLand/')&&existsSync(stage+'/.dashboard-test-profile'))
const path=stage+'/Books/潮汐来信',ctx=new Context()
try{
 await ctx.plugin(c=>{c.provide('configEditor',{edit(){throw Error('Unexpected profile write')}})})
 await ctx.plugin(books,{projects:[path]})
 const store=ctx.literaryBooks,protocol=createProtocolEditor(stage+'/home/profiles/desktop',async()=>({
  type:'add_field',category:'profile',field:{id:'beacon',label:'灯号',shape:'label',example:'协议示例红灯',many:false}
 }))
 const outline=createOutline(store,protocol.read)
 const previous=outline.registeredCharacter(path,{id:'person:lin'})
 assert.equal(previous.book_id,'test-book')
 assert.equal(previous.items.length,0,'需要新的合成书')
 const {token}=await protocol.propose({revision:0,message:'给简介增加灯号'})
 protocol.apply({token})
 const content='林澈现在是守灯学徒，使用蓝灯。她能凭水线辨潮位，需要站在岸边，在等待中会错过一班船。她信任摆渡的阿远。'
 const source=store.changeState(path,db=>{
  const document=db.prepare("SELECT id FROM documents WHERE sequence=37 AND kind='chapter'").get()
  const version=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES(?,2,'draft',?,'fixture','now')").run(document.id,content).lastInsertRowid)
  db.prepare('UPDATE documents SET active_version_id=? WHERE id=?').run(version,document.id)
  return {document_id:document.id,version_id:version,sha256:digest(content),paragraph:1,quote:content}
 })
 const row=(facet,structured)=>({key:facet,facet,structured,sources:[1],scope:'第 37 章'})
 const item=(category,entries)=>({id:'person:lin',module:'core@2.'+category,section:'people',expected_revision:0,title:'林澈',text:'守灯学徒的当章登记。',basis:'text',entries,links:[],evidence:[source]})
 const proposal=outline.propose(path,{schema:'lg.outline.change.v1',book_id:previous.book_id,beat:'合成测试',changes:[
  item('profile',[row('identity',{name:'守灯学徒',period:'当前'}),row('beacon','蓝灯')]),
  item('ability',[row('skill',{name:'辨潮位',level:'熟练',condition:'站在岸边看到水线。',cost:'错过一班船。'})]),
  item('relation',[row('bond',{target:'阿远',kind:'同伴',attitude:'信任',scope:'摆渡时'})])
 ]},'fixture-analyst')
 outline.review(path,proposal.token,{decision:'approved',reason:'已比对合成正文'},'fixture-reviewer')
 outline.commit(path,proposal.token)
 const base=storyRecordHistory(path,'portrait:letter')[0].record
 const records=['留心潮位','照料同伴','反复检查灯具','坚持等船'].map((title,i)=>({
  expected_revision:null,record:{...base,id:'portrait:alignment-'+i,title,summary:title,
   payload:{...base.payload,description:i%2?'发现灯芯松动时，她会停下来逐处检查，再决定何时发出信号。':'她仔细查看水线。'}}
 }))
 importStoryData(path,{schema:'lg.story-data.batch.v1',branch:'main',book_id:previous.book_id,contract_hash:contractHash,operation:'portrait-tiles',
  run:{id:'portrait-tiles',producer:'author',method:'不同长度的合成人物侧写'},records,
  coverage:base.evidence.map(({document_id,version_id,sha256})=>({document_id,version_id,sha256,status:'complete',note:'合成排版样本'}))})
}finally{await ctx.fiber.dispose()}

const {_electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
const app=await _electron.launch({executablePath:process.env.LG_APP_EXECUTABLE,args:['--user-data-dir='+stage+'/userData'],env:{...process.env,DSH_HOME:stage+'/home'},timeout:20000})
try{
 const win=await app.firstWindow(),errors=[];win.setDefaultTimeout(12000);win.on('pageerror',e=>errors.push(e.message))
 await win.getByRole('button',{name:'Global Dashboard',exact:true}).click()
 await win.locator('.lgg-book-link').first().click()
 const story=win.getByRole('region',{name:'故事资料',exact:true})
 await story.getByRole('button',{name:'Characters',exact:true}).click()
 await story.getByRole('button',{name:'林澈 · 打开人物资料',exact:true}).click()
 const card=story.getByRole('article',{name:'林澈的人物卡'}),nav=card.getByRole('navigation',{name:'人物资料栏目'})
 const choice=name=>nav.getByRole('radio',{name,exact:true})
 await card.getByRole('group',{name:'灯号',exact:true}).waitFor()
 assert.match(await card.innerText(),/蓝灯/);assert.match(await card.innerText(),/守灯学徒/);assert.match(await card.innerText(),/当前/)
 assert.doesNotMatch(await card.innerText(),/沈枝|渡口医师|协议示例红灯/)
 assert.equal(await card.locator('.lgd-data-entry').count(),0)
 const header=await card.locator('header').boundingBox(),avatar=await card.locator('header svg').boundingBox()
 assert.ok(avatar.width<=42&&avatar.height<=42&&header.height<100,'The avatar must stay compact outside the collection')
 assert.doesNotMatch(await card.innerText(),/原始记录|修订|原文依据|人物列表/)
 const bands=await choice('人物内在').boundingBox(),categories=await choice('简介').boundingBox(),body=await card.getByRole('region',{name:'简介资料'}).boundingBox()
 assert.ok(bands.y+bands.height<=categories.y+1&&categories.y+categories.height<=body.y+1)
 await choice('简介').focus();await choice('简介').press('ArrowRight')
 assert.ok(await choice('能力').isChecked())
 for(const label of ['辨潮位','掌握程度','条件','代价'])await card.getByText(label,{exact:true}).waitFor()
 await choice('人物外在').check();await choice('关系').check()
 assert.match(await card.innerText(),/本人的态度/);assert.match(await card.innerText(),/阿远/)
 await choice('人物内在').check();await choice('性格').check()
 const grid=card.locator('.lgd-dossier-excerpts')
 await grid.locator(':scope>details').nth(4).waitFor()
 for(const width of [840,375]){
  await win.locator('.lgd-page').evaluate((el,w)=>el.style.width=w+'px',width)
  const boxes=await grid.locator(':scope>details').evaluateAll(nodes=>nodes.map(el=>{
   const box=el.getBoundingClientRect(),title=el.querySelector('strong').getBoundingClientRect(),meta=el.querySelector('small').getBoundingClientRect()
   return [box.width,box.height,title.top-box.top,meta.bottom-box.bottom]
  }))
  for(let k=0;k<4;k++)assert.ok(Math.max(...boxes.map(b=>b[k]))-Math.min(...boxes.map(b=>b[k]))<=1,JSON.stringify(boxes))
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 await grid.locator('summary').first().click()
 assert.doesNotMatch(await grid.innerText(),/原始记录|修订|原文依据/)
 await story.locator('.lgd-module-trigger[data-section=people]').click()
 await story.getByRole('button',{name:'阿远 · 打开人物资料',exact:true}).click()
 const yuan=story.getByRole('article',{name:'阿远的人物卡'})
 await yuan.getByRole('region',{name:'简介资料'}).waitFor()
 assert.doesNotMatch(await yuan.innerText(),/蓝灯|守灯学徒/)
 assert.deepEqual(errors,[])
 console.log('PASS: shared protocol, custom fields, aligned excerpts, keyboard, Characters return and narrow layout')
}finally{await app.close()}

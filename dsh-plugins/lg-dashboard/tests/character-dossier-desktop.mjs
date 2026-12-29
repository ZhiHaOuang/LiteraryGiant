// Run after prepare-book-sections.mjs in a dedicated synthetic profile.
import assert from 'node:assert/strict'
import {settleStory,turnDossierPage} from './check-story-switch.mjs'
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
 const cast=[['季青','师徒','季青教林澈识别雾号。'],['江禾','同窗','江禾与林澈一起读过航海志。'],['乔安','委托','乔安托林澈保管船契。'],
  ['许舟','邻居','许舟与林澈比邻而居。'],['宋岚','协作','宋岚和林澈一起校准潮钟。'],['陈伯·守灯人','社会与职责关系','陈伯将夜班移交给林澈。'+('他交给她灯室的钥匙，请她按顺序核对航标与记录。'.repeat(14))+'两人约好清晨再见。']]
 const content='林澈现在是守灯学徒，使用蓝灯。她能凭水线辨潮位，需要站在岸边，在等待中会错过一班船。她信任摆渡的阿远。'+cast.map(row=>row[2]).join('')+'季青和阿远共同领航。季青曾向周遥（渡口）请教测绘。林澈终于亲眼见到了活着的父亲。'
 const source=store.changeState(path,db=>{
  const document=db.prepare("SELECT id FROM documents WHERE sequence=37 AND kind='chapter'").get()
  const version=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES(?,2,'draft',?,'fixture','now')").run(document.id,content).lastInsertRowid)
  db.prepare('UPDATE documents SET active_version_id=? WHERE id=?').run(version,document.id)
  return {document_id:document.id,version_id:version,sha256:digest(content),paragraph:1,quote:content}
 })
 const row=(facet,structured)=>({key:facet,facet,structured,sources:[1],scope:'第 37 章'})
 const item=(category,entries)=>({id:'person:lin',module:'core@2.'+category,section:'people',expected_revision:0,title:'林澈',text:'守灯学徒的当章登记。',basis:'text',entries,links:[],evidence:[source]})
 const judgment=(conclusion,method,chapter,evidence)=>({...item('state',[{
  ...row('knowledge',{topic:'生死',target:'父亲',method,stance:'相信',conclusion}),scope:'第 '+chapter+' 章'
 }]),text:conclusion,evidence})
 const proposal=outline.propose(path,{schema:'lg.outline.change.v1',book_id:previous.book_id,beat:'合成测试',changes:[
  judgment('父亲已经去世。','未知',1,storyRecordHistory(path,'knowledge:death')[0].record.evidence),
  item('profile',[row('identity',{name:'守灯学徒',period:'当前'}),row('beacon','蓝灯')]),
  item('ability',[row('skill',{name:'辨潮位',level:'熟练',condition:'站在岸边看到水线。',cost:'错过一班船。'})]),
  item('relation',[row('bond',{target:'阿远',kind:'同伴',attitude:'信任',scope:'摆渡时'})]),
  {...item('relation',[row('bond',{target:'周遥（渡口）',kind:'请教',attitude:'敬重',scope:'测绘时'})]),id:'person:cast-0',title:'季青',text:'季青曾向周遥（渡口）请教测绘。'}
 ]},'fixture-analyst')
 outline.review(path,proposal.token,{decision:'approved',reason:'已比对合成正文'},'fixture-reviewer')
 outline.commit(path,proposal.token)
 const updated=judgment('父亲还活着。','亲见',37,[source])
 for(const [key,target,topic,conclusion] of [['mentor','季青','雾号','季青教过她识别雾号。'],
  ['contract','乔安','船契','乔安托她保管船契。'],['shift','陈伯','交班','陈伯已将夜班移交给她。']]){
  updated.entries.push({...row('knowledge',{target,topic,conclusion,method:'亲历',stance:'相信'}),key})
 }
 const next=outline.propose(path,{schema:'lg.outline.change.v1',book_id:previous.book_id,beat:'重逢',changes:[
  {...updated,expected_revision:1}
 ]},'fixture-analyst')
 outline.review(path,next.token,{decision:'approved',reason:'重逢后改变判断。'},'fixture-reviewer')
 outline.commit(path,next.token)
 const index=outline.main(path,{section:'people',relations_only:true})
 assert.deepEqual(index.items.map(i=>[i.id,i.module]),[['person:cast-0','core@2.relation'],['person:lin','core@2.relation']])
 assert.throws(()=>outline.main(path,{section:'world',relations_only:true}),/仅支持/)
 const base=storyRecordHistory(path,'portrait:letter')[0].record
 const records=['留心潮位','照料同伴','反复检查灯具','坚持等船'].map((title,i)=>({
  expected_revision:null,record:{...base,id:'portrait:alignment-'+i,title,summary:title,
   payload:{...base.payload,description:i===3?'她认真核对了灯号。'+('她逐条比对两岸标记，等雾中的摆渡船靠岸。'.repeat(26))+'最后一次雾号响起。':i%2?'发现灯芯松动时，她会停下来逐处检查，再决定何时发出信号。':'她仔细查看水线。'}}
 }))
 const character=storyRecordHistory(path,'person:lin')[0].record,relation=storyRecordHistory(path,'relation:key')[0].record
 for(const [i,[name,kind,description]] of cast.entries()){
  const id='person:cast-'+i
  records.push({expected_revision:null,record:{...character,id,title:name,summary:description,evidence:[source],payload:{entity_kind:'character',name,aliases:[],description:i===0?'季青留着浅灰色卷发，身着白袍。':description}}})
  records.push({expected_revision:null,record:{...relation,id:'relation:cast-'+i,title:name+'与林澈',summary:description,evidence:[source],
   payload:{subject:i%2?id:'person:lin',object:i%2?'person:lin':id,relation:kind,description,trigger_event:null}}})
 }
 const yuanId=relation.payload.subject==='person:lin'?relation.payload.object:relation.payload.subject
 records.push({expected_revision:null,record:{...character,id:'person:cartographer',title:'周遥（渡口）',summary:'测绘师',evidence:[source],payload:{entity_kind:'character',name:'周遥（渡口）',aliases:[],description:'测绘师'}}})
 records.push({expected_revision:null,record:{...relation,id:'relation:pilot',title:'共同领航',summary:'季青和阿远共同领航。',evidence:[source],
  payload:{subject:'person:cast-0',object:yuanId,relation:'共同领航',description:'季青和阿远共同领航。',trigger_event:null}}})
 importStoryData(path,{schema:'lg.story-data.batch.v1',branch:'main',book_id:previous.book_id,contract_hash:contractHash,operation:'portrait-tiles',
  run:{id:'portrait-tiles',producer:'author',method:'不同长度的合成人物侧写'},records,
  coverage:[...base.evidence,source].map(({document_id,version_id,sha256})=>({document_id,version_id,sha256,status:'complete',note:'合成排版样本'}))})
}finally{await ctx.fiber.dispose()}

const {_electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
const app=await _electron.launch({executablePath:process.env.LG_APP_EXECUTABLE,args:['--user-data-dir='+stage+'/userData'],env:{...process.env,DSH_HOME:stage+'/home'},timeout:20000})
try{
 const win=await app.firstWindow(),errors=[];win.setDefaultTimeout(12000);win.on('pageerror',e=>errors.push(e.message))
 const requests=[],dossierReads=[]
 win.on('request',request=>{
  if(request.method()==='POST'&&request.url().includes('/api/lg/storydata')){
   const {action,options}=request.postDataJSON()??{}
   if(['registeredCharacter','character'].includes(action))dossierReads.push(options.id)
  }
  if(request.method()!=='POST'||!['/api/lg/books','/api/lg/outline'].some(route=>request.url().includes(route)))return
  const {action,options}=request.postDataJSON()??{}
  if(action==='main'&&options?.relations_only)requests.push('index')
  if(action==='story-time'||action==='story-data'&&options?.type==='relation')requests.push('bonds')
 })
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1450,980))
 await win.getByRole('button',{name:'Global Dashboard',exact:true}).click()
 await win.locator('.lgg-book-link').first().click()
 const story=win.getByRole('region',{name:'故事资料',exact:true})
 await story.getByRole('button',{name:'Characters',exact:true}).click()
 const pixels=el=>el.locator('svg.lgd-person-avatar').evaluate(svg=>svg.innerHTML)
 const yuanPixels=await pixels(story.getByRole('button',{name:'阿远 · 打开人物资料',exact:true}))
 await story.getByRole('button',{name:'林澈 · 打开人物资料',exact:true}).click()
 const card=story.getByRole('article',{name:'林澈的人物卡'}),nav=card.getByRole('navigation',{name:'人物资料栏目'})
 const choice=name=>nav.getByRole('radio',{name,exact:true})
 await card.getByRole('group',{name:'灯号',exact:true}).waitFor()
 await settleStory(win)
 assert.match(await card.innerText(),/蓝灯/);assert.match(await card.innerText(),/守灯学徒/);assert.match(await card.innerText(),/当前/)
 assert.doesNotMatch(await card.innerText(),/沈枝|渡口医师|协议示例红灯/)
 assert.equal(await card.locator('.lgd-data-entry').count(),0)
 const header=await card.locator('header').boundingBox(),avatar=await card.locator('header .lgd-person-avatar').boundingBox()
 assert.ok(avatar.width<=42&&avatar.height<=42&&header.height<100,'The avatar must stay compact outside the collection')
 const firstVisit=async article=>{
  const head=article.locator('header.lgd-dossier-head')
  assert.equal(await head.locator('.lgd-dossier-back').count(),0)
  assert.ok(await head.evaluate(h=>Math.abs(h.querySelector('.lgd-person-avatar').getBoundingClientRect().left-h.getBoundingClientRect().left)<1),'no gap at the start of the header')
 }
 const checkBack=async (article,name,expected)=>{
  const button=article.getByRole('button',{name:'返回'+name,exact:true})
  assert.equal(await button.innerText(),name)
  assert.equal(await pixels(button),expected)
  const box=await button.boundingBox(),mini=await button.locator('.lgd-person-avatar').boundingBox()
  const current=await article.locator('.lgd-dossier-title .lgd-person-avatar').boundingBox()
  assert.ok(mini.width>=20&&mini.width<current.width&&mini.height===mini.width)
  assert.ok(Math.abs(box.y-current.y)<1&&Math.abs(box.height-current.height)<1,'back and current portrait align')
  assert.ok(box.x+box.width<current.x)
  assert.ok(await button.evaluate(el=>el.parentElement.scrollWidth<=el.parentElement.clientWidth+1))
  return button
 }
 const linPixels=await pixels(card.locator('.lgd-dossier-title'))
 await firstVisit(card)
 assert.doesNotMatch(await card.innerText(),/原始记录|修订|原文依据|人物列表/)
 const graph=card.getByRole('complementary',{name:'人物关系图'}),peer=graph.getByRole('button',{name:'查看与阿远的关系'})
 await peer.waitFor()
 await graph.locator('.lgd-relation-node[data-outer]').waitFor()
 assert.deepEqual([...requests].sort(),['bonds','index'])
 const initialReads=requests.length
 assert.equal(await graph.locator('.lgd-relation-node:not([data-outer])').count(),6)
 assert.equal(await graph.locator('g[data-kind=direct]').count(),6)
 assert.equal(await graph.locator('g[data-kind=peer]').count(),1)
 assert.equal(await graph.locator('g[data-kind=outer]').count(),1)
 assert.ok(await graph.locator('.lgd-relation-portrait path').evaluateAll(nodes=>nodes.some(el=>getComputedStyle(el).fill!=='none')))
 const portrait=(within,name)=>within.getByRole('button',{name:name+' · 打开人物资料',exact:true})
 assert.equal(await pixels(portrait(graph,'阿远')),yuanPixels,'card and graph show the same character')
 const mentor=graph.getByRole('button',{name:'查看与季青的关系'})
 const teacherPixels=await pixels(portrait(graph,'季青'))
 assert.match(teacherPixels,/#e5dfd2/,'portrait uses the registered white robe')
 await peer.click()
 assert.equal(await graph.locator('.lgd-relation-note').count(),1)
  assert.match(await graph.locator('.lgd-relation-note').innerText(),/林澈的态度/)
 assert.equal(await graph.locator('details').count(),0)
 assert.doesNotMatch(await graph.innerText(),/另外.*条关系记录|物品交接/)
 const forwardNote=card.getByRole('button',{name:'下一条关系记录'})
 const backNote=card.getByRole('button',{name:'上一条关系记录'})
 await forwardNote.press('Enter')
 assert.match(await graph.locator('.lgd-relation-note').innerText(),/物品交接/)
 assert.equal(await forwardNote.isDisabled(),true)
 await mentor.dispatchEvent('pointermove',{bubbles:true,pointerType:'mouse',movementX:0,movementY:0})
 assert.equal(await peer.getAttribute('aria-pressed'),'true','layout-induced stationary events preserve the current comparison')
 await backNote.press('Space')
 assert.match(await graph.locator('.lgd-relation-note').innerText(),/林澈的态度/)
 const longPeer=graph.getByRole('button',{name:'查看与陈伯·守灯人的关系'})
 await longPeer.click()
 await graph.locator('.lgd-relation-note').getByText('社会与职责关系',{exact:true}).waitFor()
 const notePages=graph.getByRole('navigation',{name:'关系说明翻页'})
 await notePages.waitFor()
  const relationLabel=await graph.locator('.lgd-note-pair strong').boundingBox(),frame=await graph.boundingBox()
  assert.ok(Math.abs(relationLabel.x+relationLabel.width/2-frame.x-frame.width/2)<1,'asymmetric names must not displace the relationship type')
 await graph.screenshot({path:stage+'/long-note.png'})
 // A sentence can straddle two columns, even when every glyph is readable.
 const ending='两人约好清晨再见。',seen=new Set()
 const visibleTail=()=>graph.locator('.lgd-relation-note .lgd-dossier-window').evaluate((box,ending)=>{
  const s=box.querySelector('p').firstChild,range=document.createRange(),r=box.getBoundingClientRect()
  if(!s.textContent.endsWith(ending))return []
  return Array.from(ending,(_,i)=>i).filter(i=>{
   range.setStart(s,s.length-ending.length+i);range.setEnd(s,s.length-ending.length+i+1)
   const glyph=range.getBoundingClientRect()
   return glyph.left>=r.left-1&&glyph.right<=r.right+1&&glyph.top>=r.top-1&&glyph.bottom<=r.bottom+1
  })
 },ending)
 for(let i=0;i<20;i++){
  for(const index of await visibleTail())seen.add(index)
  if(await notePages.getByRole('button',{name:'下一页'}).isDisabled())break
  await turnDossierPage(notePages)
 }
 assert.equal(seen.size,ending.length,'long relation text must be readable to the final sentence')
 await peer.click()
 await graph.getByRole('button',{name:'下一页'}).click()
 assert.equal(await graph.locator('.lgd-relation-node:not([data-outer])').count(),1)
 await checkGraphLabels(graph)
 await graph.screenshot({path:stage+'/one-person.png'})
 const boat=story.getByRole('article',{name:'许舟的人物卡'})
 await portrait(graph,'许舟').click()
 await focused(boat,'许舟')
 const backToLin=await checkBack(boat,'林澈',linPixels)
 await backToLin.press('Enter')
 await focused(card,'林澈')
 await firstVisit(card)
 assert.ok(await graph.locator('.lgd-relation-portrait').evaluate(el=>el===document.activeElement))
 assert.equal(await graph.getByRole('button',{name:'查看与许舟的关系'}).getAttribute('aria-pressed'),'true','back restores page two and its selection')
 await graph.getByRole('button',{name:'上一页'}).click()
 await graph.getByRole('button',{name:'查看与季青的关系'}).focus()
 await graph.getByRole('button',{name:'查看与季青的关系'}).press('Enter')
 await graph.getByText('季青教林澈识别雾号。',{exact:true}).waitFor()
 const row=await nav.boundingBox(),map=await graph.boundingBox()
 assert.ok(map.x>=row.x+row.width-1&&Math.abs(row.y-map.y)<3)
 await card.screenshot({path:stage+'/character-relations.png'})

 const diagonal=graph.getByRole('button',{name:'林澈与乔安 · 委托'})
 const curve=await edgeMidpoint(diagonal)
 await win.mouse.move(...curve)
 await graph.locator('.lgd-relation-portrait').hover()
 assert.equal(await diagonal.getAttribute('aria-pressed'),'true','crossing blank space keeps the hovered edge')
 await graph.locator('h4').hover()
 assert.match(await graph.locator('.lgd-relation-note').innerText(),/乔安托林澈保管船契/)
 await win.mouse.click(...curve)
 assert.equal(await diagonal.evaluate(el=>el.matches(':focus')&&getComputedStyle(el).outlineStyle==='none'),true,'clicking a path must not outline its bounding box')
 await graph.screenshot({path:stage+'/relation-selected.png',animations:'disabled'})
 await win.keyboard.press('Tab')
 await win.keyboard.press('Shift+Tab')
 assert.equal(await diagonal.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle==='none'),true)
 await graph.locator('h4').click()
 assert.equal(await diagonal.getAttribute('aria-pressed'),'true','blur keeps the current relationship')

 await checkEdgeTargets(win,graph)
 const theme=await win.evaluate(()=>document.body.getAttribute('data-ds-dark-theme'))
 await win.evaluate(()=>document.body.setAttribute('data-ds-dark-theme','dark'))
 await checkGraphLabels(graph)
 await graph.screenshot({path:stage+'/relationship-dark.png'})
 await win.evaluate(theme=>theme===null?document.body.removeAttribute('data-ds-dark-theme'):document.body.setAttribute('data-ds-dark-theme',theme),theme)
 await win.locator('.lgd-page').evaluate(el=>el.style.width='375px')
 await checkEdgeTargets(win,graph)
 await graph.screenshot({path:stage+'/narrow-note.png'})
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1250,760))
 await checkEdgeTargets(win,graph)
 await graph.screenshot({path:stage+'/short-note.png'})
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1450,980))
 await win.locator('.lgd-page').evaluate(el=>el.style.width='')
 await portrait(graph,'季青').hover()
 await graph.locator('h4').hover()
 assert.equal(await mentor.getAttribute('aria-pressed'),'true','hovering an avatar replaces the clicked edge')
 const bands=await choice('人物内在').boundingBox(),categories=await choice('简介').boundingBox(),body=await card.getByRole('region',{name:'简介资料'}).boundingBox()
 assert.ok(bands.y+bands.height<=categories.y+1&&categories.y+categories.height<=body.y+1)
 await choice('简介').focus();await choice('简介').press('ArrowRight')
 assert.ok(await choice('能力').isChecked())
 for(const label of ['辨潮位','掌握程度','条件','代价'])await card.getByText(label,{exact:true}).waitFor()
 await choice('人物外在').check()
 await choice('状态').check()
 await settleStory(win)
 const state=card.getByRole('region',{name:'已审状态档案'})
 const current=state.locator('.lgd-current-belief').filter({hasText:'父亲'}),prior=state.locator('.lgd-prior-belief')
 await current.getByText('父亲还活着。',{exact:true}).waitFor()
 assert.match(await current.innerText(),/亲见/)
 assert.equal(await current.locator('.lgd-proof-chapters').innerText(),'第 37 章 · 第 1 段')
 assert.equal(await current.locator('.lg-belief-statement').textContent(),'相信「父亲还活着。」')
 assert.doesNotMatch(await current.innerText(),/已经去世|候选/)
 assert.equal(await prior.evaluate(el=>el.open),false)
 await prior.locator('summary').press('Enter')
 await prior.getByText('父亲已经去世。',{exact:true}).waitFor()
 assert.match(await prior.innerText(),/已审档案 v1[\s\S]*未知/)
 assert.equal(await prior.locator('.lgd-proof-chapters').innerText(),'第 1 章 · 第 2 段')
 assert.equal(await prior.locator('.lg-belief-statement').textContent(),'相信「父亲已经去世。」')
 assert.equal(await state.locator('.lgd-current-belief').count(),4)
 assert.equal(await card.locator('.lg-protocol-example :is(.lgd-pager,.lgd-reader-pages)').count(),0)
 const finalBelief=state.getByText('陈伯已将夜班移交给她。',{exact:true})
 await finalBelief.scrollIntoViewIfNeeded()
 assert.ok(await state.evaluate(box=>{
  const rect=box.getBoundingClientRect()
  return box.scrollWidth<=box.clientWidth+1&&[...box.querySelectorAll('.lgd-current-belief')].some(row=>{
   const r=row.getBoundingClientRect()
   return row.innerText.includes('陈伯已将夜班')&&r.top>=rect.top-1&&r.bottom<=rect.bottom+1
  })
 }))
 await prior.locator('summary').click()
 assert.equal(await prior.evaluate(el=>el.open),false)
 await choice('关系').check()
 const details=card.getByRole('region',{name:'关系资料'}),target=details.getByRole('group',{name:'对象'})
 assert.equal(await graph.locator('.lgd-relation-reading,.lgd-relation-note').count(),0)
 assert.match(await target.innerText(),/季青/)
 assert.match(await details.innerText(),/季青教林澈识别雾号/)
 assert.doesNotMatch(await details.innerText(),/阿远|摆渡时/)
 await portrait(graph,'阿远').hover()
 assert.match(await target.innerText(),/阿远/)
 const outer=graph.locator('.lgd-relation-node[data-outer]')
 await outer.hover()
 assert.match(await details.innerText(),/周遥/)
 assert.match(await details.innerText(),/季青的态度/)
 assert.match(await details.innerText(),/敬重/)
 await graph.locator('h4').hover()
 assert.equal(await outer.locator('.lgd-node-label').getAttribute('aria-pressed'),'true')
 assert.match(await target.innerText(),/周遥/)
 const cross=graph.locator('g[data-kind=peer] .lgd-relation-hit')
 const point=await edgeMidpoint(cross)
 await win.mouse.move(...point)
 await details.getByText('季青和阿远共同领航。',{exact:true}).waitFor()
 assert.match(await details.innerText(),/季青 → 阿远/)
 await card.screenshot({path:stage+'/character-peer-line.png'})
 await win.mouse.click(...point)
 await graph.locator('h4').hover()
 assert.match(await details.innerText(),/共同领航/)
 await graph.locator('g[data-kind=outer] .lgd-relation-hit').press('Enter')
 assert.match(await details.innerText(),/敬重/)
 await peer.click()
 assert.match(await target.innerText(),/阿远/)
 assert.match(await details.innerText(),/本人的态度/)
 assert.match(await details.innerText(),/摆渡时/)
 assert.doesNotMatch(await details.innerText(),/季青|物品交接/)
 const reviewed=details.locator('summary').filter({hasText:'查看原句 · 林澈的档案'})
 await reviewed.click()
 // Original whole-module registrations have item support only. Never invent per-field labels.
 const excerpt=details.locator('blockquote').filter({hasText:'她信任摆渡的阿远。'})
 await excerpt.waitFor()
 assert.doesNotMatch(await excerpt.locator('cite').innerText(),/态度/)
 const registeredQuote=await excerpt.innerText()
 await forwardNote.click()
 assert.match(await details.innerText(),/物品交接/)
 assert.equal(await details.locator('blockquote').count(),0)
 assert.doesNotMatch(await details.innerText(),/摆渡时/)
 await details.locator('summary').filter({hasText:'原引'}).click()
 await details.locator('blockquote').getByText(/她把铜钥匙交给船夫阿远。/).first().waitFor()
 await backNote.click()
 assert.equal(await details.locator('blockquote').count(),0)
 assert.match(await details.innerText(),/摆渡时/)
 assert.equal(await card.locator('details.lgd-dossier-fold,.lgd-story-search,.lgd-data-entry').count(),0)
 await card.screenshot({path:stage+'/character-bond.png'})
 await win.locator('.lgd-page').evaluate(el=>el.style.width='375px')
 await graph.scrollIntoViewIfNeeded()
 const positions=await graph.locator('.lgd-relation-node b,.lgd-relation-node small,.lgd-relation-hub strong').evaluateAll(nodes=>{
  const box=nodes[0].closest('.lgd-relation-plot').getBoundingClientRect()
  const texts=nodes.map(n=>n.getBoundingClientRect())
  return texts.every((a,i)=>a.left>=box.left-1&&a.right<=box.right+1&&a.top>=box.top-1&&a.bottom<=box.bottom+1&&
   !texts.slice(i+1).some(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1))
 })
 assert.ok(positions,'graph names and relationship labels must not overlap')
 await checkEdgeTargets(win,graph)
 const touchPoint=await outer.locator('.lgd-node-label').boundingBox()
 const session=await win.context().newCDPSession(win)
 const tap=async(x,y)=>{
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 }
 const vertical=await edgeMidpoint(cross)
 await tap(vertical[0]+16,vertical[1])
 await details.getByText('季青和阿远共同领航。',{exact:true}).waitFor()
 await tap(touchPoint.x+touchPoint.width/2,touchPoint.y+touchPoint.height/2)
 await details.getByText('敬重',{exact:true}).waitFor()
 assert.equal(requests.length,initialReads,'paging, hovering, clicking and tapping must use the loaded graph')
 await graph.screenshot({path:stage+'/narrow-relationship.png'})
 const cartographerPixels=await pixels(portrait(graph,'周遥（渡口）'))
 const travel=await portrait(graph,'周遥（渡口）').boundingBox()
 await tap(travel.x+travel.width/2,travel.y+travel.height/2)
 await session.detach()
 const cartographer=story.getByRole('article',{name:'周遥（渡口）的人物卡'})
 await focused(cartographer,'周遥（渡口）')
 assert.match(await cartographer.getByRole('region',{name:'简介资料'}).innerText(),/测绘师/)
 await checkGraphLabels(cartographer)
 await checkBack(cartographer,'林澈',linPixels)
 await cartographer.screenshot({path:stage+'/indirect-portrait.png'})
 await portrait(cartographer,'季青').press('Enter')
 const teacher=story.getByRole('article',{name:'季青的人物卡'})
 await focused(teacher,'季青')
 assert.ok(await teacher.locator('.lgd-relation-portrait').evaluate(el=>el===document.activeElement))
 const longBack=await checkBack(teacher,'周遥（渡口）',cartographerPixels)
 assert.ok(await longBack.locator('span').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'the six-character name fits at 375px')
 await win.locator('.lgd-page').evaluate(el=>el.style.width='')
 await portrait(teacher,'林澈').click()
 await focused(card,'林澈')
 await choice('人物外在').check();await choice('关系').check()
 await peer.click()
 await graph.getByRole('button',{name:'下一页'}).click()
 const selected=graph.locator('.lgd-node-label[aria-pressed=true] b')
 assert.equal(await target.locator('dd').innerText(),await selected.innerText())
 await graph.getByRole('button',{name:'上一页'}).click()
 assert.equal(await target.locator('dd').innerText(),await selected.innerText())
 await graph.getByRole('button',{name:'查看与季青的关系'}).press('Enter')
 await details.getByText('季青教林澈识别雾号。',{exact:true}).waitFor()
 await card.screenshot({path:stage+'/character-mentor.png'})
 await choice('人物内在').check();await choice('性格').check()
 assert.match(await graph.locator('.lgd-relation-note').innerText(),/季青教林澈识别雾号/)
 const grid=card.locator('.lgd-dossier-excerpts')
 await settleStory(win)
 await grid.locator(':scope>article').nth(4).waitFor()
 assert.equal(await grid.locator('details,summary').count(),0)
 for(const width of [840,375]){
  await win.locator('.lgd-page').evaluate((el,w)=>el.style.width=w+'px',width)
  assert.equal(await grid.locator('article h4').count(),5)
  assert.ok(await grid.evaluate(el=>[...el.querySelectorAll('article')].every(a=>a.querySelector('dt')&&a.querySelector('dd')&&a.querySelector('small'))))
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  if(width===375){
   const left=await card.locator('.lg-protocol-browser').boundingBox(),right=await graph.boundingBox()
   assert.ok(right.y>=left.y+left.height)
  }
 }
 const reader=card.locator('.lg-protocol-example'),windowBox=reader.locator('.lgd-dossier-window')
 const dimensions=()=>card.locator('.lgd-dossier-body').evaluate(el=>[...el.children].map(c=>c.offsetHeight))
 const fixed=await dimensions()
 const inWindow=target=>target.evaluate(e=>{
  const box=e.closest('.lgd-dossier-window').getBoundingClientRect()
  return [...e.getClientRects()].some(r=>r.left>=box.left-1&&r.left<box.right-1&&r.top<box.bottom)
 })
 const last=grid.locator('h4').filter({hasText:'坚持等船'})
 const pageNav=reader.getByRole('navigation',{name:'性格翻页'})
 for(let i=0;i<20&&!await inWindow(last);i++)await turnDossierPage(pageNav)
 assert.ok(await inWindow(last))
 await pageNav.waitFor()
 const endVisible=()=>windowBox.evaluate(box=>{
  const target=[...box.querySelectorAll('dd span')].find(s=>s.childNodes.length===1&&s.textContent.endsWith('最后一次雾号响起。'))
  if(!target)return false
  const text=target.firstChild,r=document.createRange();r.setStart(text,text.length-6);r.setEnd(text,text.length)
  const tail=r.getClientRects()[0],b=box.getBoundingClientRect()
  return tail&&tail.left>=b.left-1&&tail.right<=b.right+1&&tail.bottom<=b.bottom+1
 })
 let intermediate=0
 for(let i=0;i<40&&!await endVisible();i++){
  const next=pageNav.getByRole('button',{name:'下一页'})
  if(await next.isDisabled())break
  intermediate+=await turnDossierPage(pageNav)
 }
 if(!await windowBox.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.dataset.dshClaudeMotion==='reduced'))assert.ok(intermediate>0,'long entries turn across intermediate positions')
 assert.ok(await endVisible(),'the last sentence of a long record must be readable without a nested scroll')
 assert.deepEqual(await dimensions(),fixed)
 await choice('能力').check()
 assert.deepEqual(await dimensions(),fixed,'short and long categories have the same height')
 await choice('性格').check()
 await settleStory(win)
 assert.doesNotMatch(await grid.innerText(),/原始记录|修订|原文依据/)
 // The loop back to 林澈 is a new visit. Characters abandons the entire path.
 await checkBack(card,'季青',teacherPixels)
 await story.getByRole('button',{name:'Characters',exact:true}).click()
 await portrait(story,'林澈').click()
 await focused(card,'林澈')
 await firstVisit(card)
 await story.getByRole('button',{name:'Characters',exact:true}).click()
 await settleStory(win)
 await story.getByRole('button',{name:'阿远 · 打开人物资料',exact:true}).click()
 const yuan=story.getByRole('article',{name:'阿远的人物卡'})
 await yuan.getByRole('region',{name:'简介资料'}).waitFor()
 await settleStory(win)
 const back=yuan.getByRole('complementary',{name:'人物关系图'})
 await back.getByRole('button',{name:'查看与林澈的关系'}).waitFor()
 assert.equal(await back.locator('.lgd-relation-note').count(),1)
 await checkGraphLabels(back)
 assert.equal(await back.locator('details').count(),0)
 assert.doesNotMatch(await yuan.innerText(),/蓝灯|守灯学徒/)
 await yuan.getByRole('radio',{name:'人物外在',exact:true}).check()
 await yuan.getByRole('radio',{name:'关系',exact:true}).check()
 const reverse=yuan.getByRole('region',{name:'关系资料'})
 assert.match(await reverse.innerText(),/对方的态度/)
 assert.match(await reverse.getByRole('group',{name:'对象'}).innerText(),/林澈/)
 assert.doesNotMatch(await reverse.innerText(),/本人的态度/)
 await reverse.locator('summary').filter({hasText:'查看原句 · 林澈的档案'}).click()
 assert.equal(await reverse.locator('blockquote').innerText(),registeredQuote)
 await followPortrait(portrait(back,'林澈'),card,'林澈')
 assert.match(await card.getByRole('region',{name:'简介资料'}).innerText(),/蓝灯/)
 assert.equal(await peer.getAttribute('aria-pressed'),'true','the reverse link is selected on arrival')
 await card.screenshot({path:stage+'/focused-person.png'})
 const preference=await win.evaluate(()=>document.body.dataset.dshClaudeMotion)
 await win.evaluate(()=>document.body.dataset.dshClaudeMotion='reduced')
 await followPortrait(portrait(graph,'阿远'),yuan,'阿远')
 await win.evaluate(value=>value===undefined?delete document.body.dataset.dshClaudeMotion:document.body.dataset.dshClaudeMotion=value,preference)
 assert.doesNotMatch(await yuan.innerText(),/蓝灯|守灯学徒/)
 assert.equal(requests.length,initialReads,'changing the focal character reuses the book graph')
 // 阿远 → 林澈 → 阿远 must unwind by visit, not by unique person.
 const reads=dossierReads.length
 assert.ok(reads>0)
 await checkBack(yuan,'林澈',linPixels)
 await win.keyboard.press('Escape')
 await focused(card,'林澈')
 const previousPerson=await checkBack(card,'阿远',yuanPixels)
 assert.ok(await previousPerson.evaluate(el=>el===document.activeElement))
 assert.equal(await peer.getAttribute('aria-pressed'),'true')
 await followPortrait(portrait(graph,'阿远'),yuan,'阿远',{trigger:previousPerson,section:'关系'})
 assert.match(await reverse.getByRole('group',{name:'对象'}).innerText(),/林澈/)
 assert.equal(await back.locator('.lgd-relation-note').count(),0)
 assert.equal(dossierReads.length,reads,'unchanged dossiers return without another read')
 await firstVisit(yuan)
 await win.keyboard.press('Escape')
 await settleStory(win)
 await story.getByRole('button',{name:'阿远 · 打开人物资料',exact:true}).waitFor()
 await story.getByRole('button',{name:'查找人物',exact:true}).click()
 const search=story.getByRole('searchbox',{name:'搜索所有人物的姓名或别名'})
 const searched=story.locator('.lgd-person-hits button').filter({hasText:'林澈'})
 const beforeSearch=dossierReads.length
 await search.fill('林澈')
 await searched.waitFor()
 assert.equal(dossierReads.length,beforeSearch,'filtering must not load a dossier')
 await search.press('Enter')
 await card.waitFor()
 await settleStory(win)
 await win.keyboard.press('Escape')
 await searched.waitFor()
 await settleStory(win)
 assert.equal(await search.inputValue(),'林澈')
 assert.ok(await searched.evaluate(el=>el===document.activeElement))
 await searched.press('Escape')
 assert.equal(await search.inputValue(),'')
 await search.press('Escape')
 const findToggle=story.getByRole('button',{name:'查找人物',exact:true})
 assert.ok(await findToggle.evaluate(el=>el===document.activeElement))
 await findToggle.click()
 assert.ok(await search.evaluate(el=>el===document.activeElement))
 await search.press('Escape')
 await story.getByRole('button',{name:'林澈 · 打开人物资料',exact:true}).waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS: name search and return, shared protocol, custom fields, aligned excerpts, named portrait back button, animated history, keyboard, Characters reset and narrow layout')
}finally{await app.close()}

// Observe the actual painted portrait, including when a peer becomes the hub.
async function followPortrait(button,character,name,{trigger=button,section='简介'}={}){
 await trigger.scrollIntoViewIfNeeded()
 const start=await button.boundingBox()
 const host=button.locator('xpath=ancestor::article[1]')
 const reduced=await host.evaluate(el=>{
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.dataset.dshClaudeMotion==='reduced'
  const frames=el.frames=[]
  const until=performance.now()+3000
  function sample(){
   const plot=el.querySelector('.lgd-relation-plot'),hub=plot?.querySelector('.lgd-relation-portrait')
   const box=hub?.getBoundingClientRect()
   const moving=plot?.hasAttribute('data-moving')
   const links=moving?[...plot.querySelectorAll('.lgd-relation-line')]:[]
   const attached=links.every(line=>{
    const {from,to}=line.parentElement.dataset
    const inside=(id,len)=>{
     const frame=plot.querySelector('[data-portrait-id="'+id+'"]').getBoundingClientRect()
     const point=line.getPointAtLength(len).matrixTransform(line.getScreenCTM())
     return Math.hypot(point.x-frame.x-frame.width/2,point.y-frame.y-frame.height/2)<frame.width/2+1
    }
    return inside(from,0)&&inside(to,line.getTotalLength())
   })
   const header=el.querySelector('.lgd-dossier-head')
   frames.push([hub?.dataset.portraitId,box?.left+box?.width/2,box?.top+box?.height/2,moving,attached,
    header.scrollWidth-header.clientWidth])
   if(el.frames===frames&&el.isConnected&&performance.now()<until)requestAnimationFrame(sample)
  }
  sample()
  return reduce
 })
 await trigger.click()
 await focused(character,name,section)
 const [frames,hub,plot]=await character.evaluate(el=>{
  const frames=el.frames
  delete el.frames
  const center=s=>{const b=el.querySelector(s).getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]}
  return [frames,center('.lgd-relation-portrait'),center('.lgd-relation-plot')]
 })
 assert.ok(Math.hypot(hub[0]-plot[0],hub[1]-plot[1])<1,'new character is centered')
 assert.ok(frames.every(f=>f[0]),'the graph never disappears between people')
 assert.ok(frames.every(f=>f[5]<=1),'the title must stay inside the dossier during a return')
 const moving=frames.filter(f=>f[3])
 if(reduced)assert.equal(moving.length,0)
 else{
  assert.ok(moving.length>3,'the portrait travels across intermediate frames')
  assert.ok(moving.every(f=>f[4]),'lines stay attached while portraits change places')
  assert.ok(Math.hypot(moving[0][1]-start.x-start.width/2,moving[0][2]-start.y-start.height/2)<6,'starts at the visible portrait')
  assert.ok(moving.some(([,x,y])=>Math.hypot(x-hub[0],y-hub[1])>12&&Math.hypot(x-start.x-start.width/2,y-start.y-start.height/2)>12))
 }
}

async function focused(character,name,section='简介'){
 await character.getByRole('region',{name:section+'资料'}).waitFor()
 await character.locator('.lgd-relation-plot[data-moving]').waitFor({state:'detached'})
 assert.equal(await character.locator('.lgd-relation-hub strong').textContent(),name)
 assert.equal(await character.locator('.lgd-relation-plot').count(),1,'outgoing layer released')
}

async function checkGraphLabels(graph){
 const errors=await graph.locator('.lgd-relation-plot').evaluate(plot=>{
  const problems=[],labels=[...plot.querySelectorAll('.lgd-relation-hub strong,.lgd-node-label b,.lgd-node-label small')]
  const boxes=labels.map(label=>{
   const css=getComputedStyle(label)
   if(css.backgroundColor!=='rgba(0, 0, 0, 0)'||css.backgroundImage!=='none')problems.push('name background: '+label.textContent)
   if(label.matches('strong,b')&&parseFloat(css.fontSize)<13)problems.push('small name: '+label.textContent)
   const box=label.getBoundingClientRect()
   // Allow for longer names that fill the entire width beneath the portrait.
   const width=label.matches('strong')?label.parentElement.getBoundingClientRect():box
   return {left:width.left,right:width.right,top:box.top,bottom:box.bottom}
  })
  const mainSize=plot.querySelector('.lgd-relation-portrait svg').getBoundingClientRect().width
  const hits=[...plot.querySelectorAll('.lgd-relation-hit')]
  for(const node of plot.querySelectorAll('.lgd-relation-node')){
   const frame=node.querySelector('.lgd-peer-portrait').getBoundingClientRect()
   const name=node.querySelector('b')
   if(name.scrollWidth>name.clientWidth+1||name.scrollHeight>name.clientHeight+1)
    problems.push(`clipped name: ${name.textContent} (${node.dataset.side}, graph ${plot.clientWidth}, ${name.scrollWidth}×${name.scrollHeight} in ${name.clientWidth}×${name.clientHeight})`)
   const avatar=node.querySelector('svg.lgd-person-avatar').getBoundingClientRect()
   if(avatar.width<24||avatar.width>=mainSize||avatar.height!==avatar.width)problems.push('avatar size: '+node.innerText)
   if(boxes.some(b=>frame.left<b.right+3&&frame.right>b.left-3&&frame.top<b.bottom+3&&frame.bottom>b.top-3))problems.push('avatar touches text: '+node.innerText)
   const line=hits.find(l=>l.dataset.choice===node.dataset.choice)
   const end=line.getPointAtLength(line.getTotalLength()).matrixTransform(line.getScreenCTM())
   if(Math.hypot(end.x-avatar.left-avatar.width/2,end.y-avatar.top-avatar.height/2)>1)problems.push('detached line: '+node.innerText)
  }
  for(const line of plot.querySelectorAll('.lgd-relation-line')){
   const length=line.getTotalLength(),matrix=line.getScreenCTM()
   if(line.getAttribute('d')!==line.nextElementSibling.getAttribute('d'))problems.push('hit path differs')
   for(let i=0;i<=100;i++){
    const {x,y}=line.getPointAtLength(length*i/100).matrixTransform(matrix)
    const index=boxes.findIndex(b=>x>=b.left-2&&x<=b.right+2&&y>=b.top-2&&y<=b.bottom+2)
    if(index!==-1){problems.push('line crosses '+labels[index].textContent);break}
   }
  }
  return problems
 })
 assert.deepEqual(errors,[])
}

function edgeMidpoint(line){
 return line.evaluate(el=>{
  const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM())
  return [p.x,p.y]
 })
}

// Follow actual screen coordinates, including overlap near the avatar and
// points off the visible stroke. A synthetic enter event would miss occlusion.
async function checkEdgeTargets(win,graph){
 await graph.scrollIntoViewIfNeeded()
 await checkGraphLabels(graph)
 const plot=graph.locator('.lgd-relation-plot')
 const paths=await plot.locator('.lgd-relation-hit').evaluateAll(lines=>lines.map(line=>{
  const length=line.getTotalLength(),matrix=line.getScreenCTM()
  const point=t=>line.getPointAtLength(length*t).matrixTransform(matrix)
  const start=point(0),end=point(1),span=Math.hypot(end.x-start.x,end.y-start.y)
  const samples=[[.5,0],[.5,9],[.5,-9],[.7,0],[Math.max(.25,26/span),0]].map(([t,normal])=>{
   const p=point(t),a=point(t-.01),b=point(t+.01)
   const dx=b.x-a.x,dy=b.y-a.y,size=Math.hypot(dx,dy)
   return {t,normal,px:p.x-normal*dy/size,py:p.y+normal*dx/size}
  })
  return {key:line.dataset.choice,samples}
 }))
 const misses=[]
 for(const {key,samples} of paths){
  for(const {t,normal,px,py} of samples){
   await win.mouse.move(px,py)
   const seen=await plot.evaluate(async el=>{
    await new Promise(requestAnimationFrame)
    return el.querySelector('g[data-selected=true] .lgd-relation-hit')?.dataset.choice
   })
   if(seen!==key)misses.push({key,seen,t,normal,element:await win.evaluate(([x,y])=>document.elementFromPoint(x,y)?.outerHTML.slice(0,115),[px,py])})
  }
 }
 await graph.locator('h4').hover()
 assert.deepEqual(misses,[])
 assert.deepEqual(await plot.locator('.lgd-relation-hit[aria-pressed=true]').evaluateAll(nodes=>nodes.map(n=>n.dataset.choice)),[paths.at(-1).key])
}

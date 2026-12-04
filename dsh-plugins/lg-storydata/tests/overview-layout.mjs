import assert from 'node:assert/strict'
import {checkProtocolHover} from './protocol-pointer.mjs'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
// Build lg-storydata first. LG_PLAYWRIGHT_MODULE selects the existing Playwright installation.
const {chromium,_electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
import {emptyParts} from '../src/space-categories.js'
import {characterProtocol} from '../src/character-core.js'
import {baseRegistration,applyOperation} from '../src/registration.js'
import {extendGuide,protocolDomains,protocolGroups} from '../src/section-protocol.js'
const plugins=new URL('../../',import.meta.url)
const req=createRequire(new URL('package.json',plugins))
const host=createRequire(new URL('../dsh/packages/client/ui-layout/package.json',plugins))
const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
const {outputFiles}=await req('esbuild').build({stdin:{contents:`import React from 'react';import * as jsxRuntime from 'react/jsx-runtime';import {createRoot} from 'react-dom/client';import {createPortal} from 'react-dom';
function Pane({component:Component}){
  const [page,updatePage]=React.useState({title:'lg-storydata'})
  const [actions,setActions]=React.useState(null)
  if(location.search==='?standalone')return <Component/>
  return <><header data-lg-pane-header><span data-lg-page-title>{page.title}</span><div data-lg-header-actions ref={setActions}/></header>
    <Component page={page} updatePage={updatePage} pageChrome={{actions:node=>actions&&createPortal(node,actions)}}/></>
}
window.__ModuleLoader__={load:({factory})=>factory(id=>id==='react/jsx-runtime'?jsxRuntime:React).apply({slots:{inject:(n,fn)=>fn(),register:(opts,Component)=>{if(opts.name==='main')createRoot(document.querySelector('#root')).render(<Pane component={Component}/>)}}})}`,loader:'jsx',resolveDir:fileURLToPath(plugins)},
 bundle:true,write:false,alias:{react:req.resolve('react'),'react/jsx-runtime':req.resolve('react/jsx-runtime'),'react-dom':host.resolve('react-dom'),'react-dom/client':host.resolve('react-dom/client')}})
const version='lg.storydata.inventory.v1'
const books=['放开那个女巫 · 前100章续写实验','湖线之外','遗忘账单','潮汐来信 · 验证书稿'].map((name,i)=>({name,archived:!!i,path:'/book/'+i,main:i?0:11,records:i?0:411,
 groups:i?[]:[{module:'core@1.identity',facet:'name',section:'people',count:10},{module:'core@1.summary',facet:null,section:'plot',count:1}],
 extracted:i?[]:[{type:'event',approval:'candidate',count:411}]}))
let shelf=books,scans=0,chapterReads=0,recordReads=0,plotAvailable=false,unmeasuredPath=null
const sampleChapters=Array.from({length:25},(_,i)=>({id:i+50,title:'第'+(i+1)+'章 潮声',words:i===0?0:121*i}))
let registration=structuredClone(baseRegistration)
const addition={type:'add_field',category:'profile',field:{id:'languages',label:'语言',shape:'labels',many:false,example:['官话','吴语']}}
const guideAddition={type:'add_guide_facet',section:'plot',group:'plot.causality',facet:{id:'ferry',label:'渡口抉择',terms:['取舍'],purpose:'记下过渡口时的取舍。',example:'沈枝决定放走小船，留下药箱等天亮。'}}
const protocolRequests=[]
function storageFixture(){
 const readable=shelf.filter(b=>!b.error&&b.path!==unmeasuredPath),bookCount=readable.length
 const parts={...emptyParts(),manuscript:1024,main:1024},previous={...parts,main:1536,other:128}
 const unavailable=shelf.filter(b=>b.error||b.path===unmeasuredPath).map(b=>b.name),complete=bookCount>0&&!unavailable.length
 scans++
 const byBook=readable.map((b,i)=>({path:b.path,files:10,parts:{...emptyParts(),
   manuscript:Math.floor(1024/bookCount)+(i<1024%bookCount?1:0),main:i===0?1024:0}}))
 return {version:'lg.storydata.space.v1',parts:bookCount?parts:emptyParts(),byBook,chapters:bookCount,bookCount,files:bookCount*10,unavailable,
   historyStatus:complete?'saved':'incomplete',plotAvailable,history:{
     chapter:complete?Array.from({length:100},(_,i)=>({position:i+1,parts,previous})):[],plot:plotAvailable?[{position:2,parts,previous}]:[]}}
}
const desktop=process.env.LG_APP_EXECUTABLE,stage=process.env.LG_DASHBOARD_TEST_ROOT
if(desktop)assert.ok(stage&&existsSync(stage+'/.dashboard-test-profile'),'Electron requires the isolated test profile')
const browser=desktop?await _electron.launch({executablePath:desktop,args:['--user-data-dir='+stage+'/userData'],env:{...process.env,DSH_HOME:stage+'/home'}})
 :await chromium.launch({executablePath:process.env.LG_CHROMIUM})
try{
 const page=desktop?await browser.firstWindow():await browser.newPage(),errors=[]
 await page.setViewportSize({width:1000,height:800})
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('http://storydata.test/**',async r=>{
   const u=new URL(r.request().url())
   if(u.pathname==='/host.js')return r.fulfill({contentType:'application/javascript',body:outputFiles[0].text})
   if(u.pathname==='/client.js')return r.fulfill({contentType:'application/javascript',body:client})
   if(u.pathname==='/api/lg/storydata'){
     const {action,path,options}=r.request().postDataJSON(),b=shelf.find(b=>b.path===path)
     if(action==='storage')return r.fulfill({json:{ok:true,value:storageFixture()}})
     if(action==='chapters'){
       chapterReads++
       if(path===books[3].path)return r.fulfill({status:400,json:{ok:false,error:'Chapter data unavailable.'}})
       const chapters=path===books[0].path?sampleChapters:path===books[1].path?[sampleChapters[0]]:[]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.chapters.v1',chapters,words:chapters.reduce((n,c)=>n+c.words,0)}}})
     }
     if(action==='protocolChat'){
       protocolRequests.push({action,options})
       let value={type:'explanation',text:'这是'+protocolDomains[options.selection.section]+'的只读解释。'}
       if(options.message==='写一段正文')value={type:'reject',text:'请求超出协议范围'}
       else if(options.message==='那就加进去吧'||options.message.includes('渡船')){
         const section=options.selection.section
         value={type:'proposal',proposal:{token:section,revision:registration.revision,operation:section==='plot'?guideAddition:addition}}
       }else if(options.message==='想调整一下')value={type:'clarification',text:'想新增哪个字段？'}
       return r.fulfill({json:{ok:true,value}})
     }
     if(action==='protocolApply'){
       registration=options.token==='plot'?extendGuide(registration,guideAddition):applyOperation(registration,addition)
       return r.fulfill({json:{ok:true,value:registration}})
     }
     if(action==='book')recordReads++
     if(action==='overview')assert.equal(options.includeArchived,true)
     const value=action==='overview'?{version,registration,protocol:characterProtocol(options.locale),books:shelf,totals:{main:shelf.reduce((n,b)=>n+(b.main||0),0),records:shelf.reduce((n,b)=>n+(b.records||0),0)}}:{version,...b,items:options.module?[]:[{id:'fixture',module:'core@1.summary',section:'world',title:'Fixture',value:'Example',tags:[]},{id:'plot-fixture',module:'core@1.summary',section:'plot',title:'Fixture Plot',value:'Example',tags:[]}],packs:[{id:'core',version:1,modules:{relationships:['people']}}],total:options.module?0:2,limit:30,offset:0}
     return r.fulfill({json:{ok:true,value}})
   }
   return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>body{margin:0;--dsw-alias-bg-base:#f5f6f8;--dsw-alias-bg-layer-1:white;--dsw-alias-bg-layer-2:#edf0f3;--dsw-alias-label-primary:#222;--dsw-alias-label-secondary:#666;--dsw-alias-border-l2:#ddd}#root{height:100vh}</style><div id="root"></div><script src="/host.js"></script><script src="/client.js"></script>'})
 })
 await page.goto('http://storydata.test')
 const metrics=page.locator('.lg-data-kpis'),space=page.locator('.lg-space')
 const header=page.locator('[data-lg-pane-header]'),refreshButton=header.getByRole('button',{name:'Refresh',exact:true})
 const chart=space.getByRole('region',{name:'Storage Growth'}),legend=space.getByRole('group',{name:'Shared Storage Legend'})
 await chart.waitFor()
 const records=page.getByRole('region',{name:'Book Records',exact:true})
 const picker=records.getByLabel('Book',{exact:true})
 const chapterPlot=page.getByRole('region',{name:'Words per Chapter',exact:true}),folder=page.getByRole('region',{name:'Book Storage',exact:true})
 const bars=chapterPlot.getByRole('group',{name:'Chapter word counts'}).getByRole('button')
 await bars.first().waitFor()
 assert.equal(await bars.count(),12)
 assert.equal(chapterReads,1)
 assert.equal(recordReads,0)
 assert.equal(await records.locator('details[open]').count(),0)

 assert.equal(await header.locator('[data-lg-page-title]').textContent(),'Story Data')
 assert.equal(await page.locator('main h1').count(),0)
 assert.equal(await page.getByRole('button',{name:/^(Overview|Book Usage)$/}).count(),0)
 assert.equal(await legend.count(),1)
 assert.deepEqual(await metrics.locator('dt').allTextContents(),
   ['Books','Chapters','Active Books','Archived Books','Book Files','Main Entries','Characters','Plots','Environment','Extracted Records'])
 const metricValue=label=>metrics.locator(':scope > div').filter({has:page.getByText(label,{exact:true})}).locator('dd')
 assert.equal(await metricValue('Active Books').textContent(),'1')
 assert.equal(await metricValue('Archived Books').textContent(),'3')
 for(const name of ['Characters','Plots','Environment']) {
   assert.equal(await metrics.locator('dt').getByText(name,{exact:true}).count(),1)
   assert.equal(await legend.getByLabel(new RegExp('^'+name+' ·')).count(),1)
 }
 assert.doesNotMatch(await page.locator('main').innerText(),/\bSetting\b|\bPlot\b(?! Thread)/)
 for(const name of ['Main Dossiers','Story Archives','Other Files'])assert.equal(await legend.getByLabel(new RegExp('^'+name+' ·')).count(),1)
 assert.equal(await space.locator('.lg-space-headline strong').textContent(),'2 KiB')
 await page.setViewportSize({width:1800,height:880})
 async function resize(width){
   await page.locator('#root').evaluate(async(e,w)=>{
     e.style.width=w+'px'
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   },width)
 }
 for(const width of [1680,1200,830,675,620,390,280,210,830]){
   await resize(width)
   const refreshSize=await refreshButton.boundingBox()
   assert.equal(refreshSize.height,24)
   assert.ok(refreshSize.width>=40 && refreshSize.width<=65)
   const [m,c]=await Promise.all([metrics.boundingBox(),space.boundingBox()])
   if(width>=675){assert.ok(Math.abs(c.width/m.width-2)<.02);assert.equal(c.y,m.y)}
   else assert.ok(c.y>=m.y+m.height)
   const grid=await metrics.evaluate(e=>[getComputedStyle(e).gridTemplateColumns,getComputedStyle(e).gridTemplateRows].map(s=>s.split(' ').length))
   assert.deepEqual(grid,[2,5], 'metric grid at '+width)
   if(width===830){
     const cards=await metrics.locator(':scope > div').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()))
     assert.ok(cards.every(card=>card.height>=74 && card.height<=80),'Dashboard card height at '+width)
     assert.ok(Math.abs(cards[2].top-cards[0].bottom-9)<1,'Dashboard row gap')
   }
   for(const selector of ['main','.lg-data-kpis','.lg-space','.lg-space-legend','.lg-space-controls']){
     assert.ok(await page.locator(selector).evaluateAll(elements=>elements.every(e=>e.scrollWidth<=e.clientWidth+1)),selector+' overflows at '+width)
   }
   if(process.env.LG_PREVIEW_DIR && [830,390].includes(width))await page.locator('.lg-data-overview-top').screenshot({path:join(process.env.LG_PREVIEW_DIR,'preview-'+width+'.png')})
 }
 const usage=space.getByRole('region',{name:'Storage Usage'}),readout=usage.locator('.lg-space-headline')
 const getSize=async()=>[await usage.boundingBox(),await chart.boundingBox(),await legend.boundingBox()]
 await usage.locator('.lc-stacked-seg').first().hover()
 await readout.getByRole('img',{name:'50.0%'}).waitFor()
 assert.match(await readout.innerText(),/Manuscript · 1 KiB/)
 assert.equal(await space.getByRole('tooltip').count(),0)
 await header.hover()
 assert.equal(await readout.locator('strong').isVisible(),true)
 const before=await getSize()
 await usage.getByRole('button',{name:'Field'}).click()
 const after=await getSize()
 assert.equal(after[0].height-before[0].height,52)
 assert.equal(before[1].height-after[1].height,52)
 assert.equal(after[2].y,before[2].y)
 const dots=usage.locator('.lg-space-field [data-kind="main"] i')
 assert.equal(await dots.count()*2,await usage.locator('.lg-space-field i').count())
 await dots.first().hover()
 await readout.getByRole('img',{name:'50.0%'}).waitFor()
 assert.match(await readout.innerText(),/Main Dossiers · 1 KiB/)
 if(process.env.LG_PREVIEW_DIR)await page.locator('.lg-data-overview-top').screenshot({path:join(process.env.LG_PREVIEW_DIR,'preview-field.png'),animations:'disabled'})
 await header.hover()
 await legend.getByLabel(/^Characters ·/).focus()
 await readout.getByRole('img',{name:'0.0%'}).waitFor()
 await page.emulateMedia({reducedMotion:'reduce'})
 assert.equal(await usage.locator('.lg-meter-reel').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s')
 for(const width of [390,280,210,830]){
   await resize(width)
   const square=await usage.locator('.lg-space-field').evaluate(field=>{
     const cell=field.querySelector('i')
     const {width,height}=cell.getBoundingClientRect()
     return [width,height,getComputedStyle(cell).backgroundImage]
   })
   assert.deepEqual(square,[6,6,'none'],'Field square at '+width)
   assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 }
 await usage.getByRole('button',{name:'Bar'}).click()
 await chart.getByRole('button',{name:'Delta'}).click()
 assert.ok(await chart.locator('.lg-space-stack.down i').count()>0)
 await chart.locator('.lg-space-stack.down i').last().hover()
 await chart.locator('.lg-space-caption').getByRole('img',{name:'20.0%'}).waitFor()
 await chart.getByRole('button',{name:'Plots'}).click()
 await chart.getByText('Waiting for plot segmentation.').waitFor()
 assert.equal(await chart.getByRole('img').count(),0)
 plotAvailable=true
 const prior=scans
 await refreshButton.click()
 await chart.getByRole('img',{name:/Plots · 2/}).waitFor()
 assert.ok(scans>prior)
 const catalog=page.getByRole('region',{name:'Information Protocol',exact:true})
 const chat=page.getByRole('complementary',{name:'Protocol Assistant'})
 const domains=catalog.getByRole('radiogroup',{name:'资料分类'})
 const nav=section=>catalog.getByRole('radiogroup',{name:protocolDomains[section]+'分类',exact:true})
 const choice=(column,name)=>column.getByRole('radio',{name,exact:true})
 const showDomain=section=>choice(domains,protocolDomains[section]).check()
 const example=label=>catalog.getByRole('region',{name:label+'填写示例',exact:true})
 const apply=chat.getByRole('button',{name:'Apply',exact:true}),message=chat.getByRole('textbox')
 async function checkHeaderRules(count){
   const panels=page.locator('.lg-panel-header:visible')
   assert.equal(await panels.count(),count)
   const metrics=await panels.evaluateAll(headers=>headers.map(h=>{
     const box=h.getBoundingClientRect(),rule=getComputedStyle(h,'::after')
     const y=box.top+parseFloat(rule.top)
     return {title:h.querySelector('h2').innerText,titleHeight:h.querySelector('h2').getBoundingClientRect().height,
       card:h.parentElement.matches('.lg-space-card,.lg-reg-chat'),offset:y-h.parentElement.getBoundingClientRect().top,thickness:parseFloat(rule.height),
       crossesControl:[...h.querySelectorAll('button,select')].some(b=>{const r=b.getBoundingClientRect();return r.top<y+1&&r.bottom>y})}
   }))
   for(const {title,titleHeight,card,offset,thickness,crossesControl} of metrics){
     assert.deepEqual([titleHeight,offset,thickness,crossesControl],[32,card?40:31,1,false],title+' divider')
   }
 }
 await checkHeaderRules(7)
 assert.equal(await catalog.locator('.lg-protocol-option[title]').count(),0)
 assert.equal(await catalog.getByText('填写示例',{exact:true}).count(),0)
 assert.equal(await chat.locator('form button').count(),0)
 assert.equal(await message.getAttribute('enterkeyhint'),'send')
 const singleLineHeight=(await chat.locator('form').boundingBox()).height
 assert.equal(singleLineHeight,34)
 assert.deepEqual(await domains.locator('label span').allTextContents(),['人物','情节','环境'])
 assert.equal(await catalog.getByRole('button',{name:/Compact|Extend|Menu/}).count(),0)
 assert.equal(await catalog.getByText('登记结构',{exact:true}).count(),0)
 assert.deepEqual(await nav('people').locator('.lg-protocol-band').allTextContents(),['人物内在','人物外在'])
 const colors=await nav('people').locator('i').evaluateAll(dots=>dots.map(d=>getComputedStyle(d).backgroundColor))
 assert.equal(new Set(colors).size,6)
 for(const width of [375,1280]){
   await resize(width)
   await checkProtocolHover(page,catalog)
 }
 assert.equal(protocolRequests.length,0,'hover alone never contacts the assistant')
 const marker=nav('people').locator('.lg-protocol-marker')
 await page.emulateMedia({reducedMotion:'no-preference'})
 const domainMarker=domains.locator('.lg-protocol-marker')
 await choice(domains,'人物').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(domains,'情节').isChecked(),true)
 assert.ok(await domainMarker.evaluate(e=>e.hasAttribute('data-slide')&&getComputedStyle(e).transitionDuration!=='0s'))
 await page.emulateMedia({reducedMotion:'reduce'})
 await choice(domains,'环境').check()
 assert.ok(await domainMarker.evaluate(e=>getComputedStyle(e).transitionDuration==='0s'&&Math.abs(e.getBoundingClientRect().top-e.parentElement.querySelector('[data-selected]').getBoundingClientRect().top)<1))
 await showDomain('people')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await choice(nav('people'),'简介').check()
 await choice(nav('people'),'简介').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(nav('people'),'能力').isChecked(),true)
 assert.ok(await marker.evaluate(e=>e.hasAttribute('data-slide')&&getComputedStyle(e).transitionDuration!=='0s'))
 // Switch from an in-flight inner selection to an outer one.
 await choice(nav('people'),'状态').evaluate(input=>input.click())
 const atSelection=e=>Math.abs(e.getBoundingClientRect().top-e.parentElement.querySelector('[data-selected]').getBoundingClientRect().top)<1
 assert.ok(await marker.evaluate(atSelection))
 assert.equal(await marker.evaluate(e=>e.getAnimations().length),0)
 await page.emulateMedia({reducedMotion:'reduce'})
 await choice(nav('people'),'经历').check()
 assert.ok(await marker.evaluate(atSelection))
 assert.equal(await marker.evaluate(e=>getComputedStyle(e).transitionDuration),'0s')


 for(const group of registration.categories){
   await choice(nav('people'),group.label).check()
   for(const field of group.fields)await example(group.label).getByRole('group',{name:field.label+'示例',exact:true}).waitFor()
 }
 await choice(nav('people'),'能力').check()
 const skill=example('能力')
 assert.deepEqual(await skill.locator('dt').allTextContents(),['能力','掌握程度','条件','代价'])
 assert.deepEqual(await skill.locator('dd').allTextContents(),['辨认水痕','熟练','需要看清岸壁上的旧水线。','观察期间必须停船。'])
 const columnXs=await skill.locator('dd').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left))
 assert.ok(columnXs.every(x=>x===columnXs[0]),'sample values have one shared left edge')
 for(const section of ['plot','world']){
   await showDomain(section)
   for(const group of protocolGroups(registration,section)){
     await choice(nav(section),group.label).check()
     const sheet=example(group.label),topic=sheet.getByRole('combobox',{name:'示例主题',exact:true})
     for(const facet of group.facets){
       await topic.selectOption(facet.id)
       await sheet.getByText(facet.example,{exact:true}).waitFor()
     }
   }
   await message.fill('当前分类如何填写？')
   await message.press('Enter')
   await chat.getByText('这是'+protocolDomains[section]+'的只读解释。',{exact:true}).waitFor()
   assert.equal(protocolRequests.at(-1).options.selection.section,section)
   assert.equal(await apply.count(),0)
 }
 await showDomain('people')
 assert.equal(await choice(nav('people'),'能力').isChecked(),true)
 await choice(nav('people'),'能力').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(nav('people'),'性格').isChecked(),true)
 await choice(nav('people'),'简介').check()
 assert.equal(await chat.getByRole('group',{name:'Assistant mode'}).count(),0)
 assert.equal(await chat.getByRole('button',{name:/^(Explain|Add)$/}).count(),0)
 const question='如何在简介里登记多种语言？'
 await message.fill(question)
 await message.press('Shift+Enter')
 assert.equal(await message.inputValue(),question+'\n')
 assert.ok((await chat.locator('form').boundingBox()).height>singleLineHeight,'multiline input grows')
 const beforeIme=protocolRequests.length
 await message.dispatchEvent('keydown',{key:'Enter',keyCode:229,isComposing:true})
 assert.equal(protocolRequests.length,beforeIme)
 await choice(domains,'环境').hover()
 assert.ok(await choice(domains,'环境').isChecked())
 assert.equal(await message.getAttribute('aria-label'),'人物协议 · 简介')
 assert.equal(await message.inputValue(),question+'\n','browsing does not discard the draft')
 await message.press('Enter')
 await chat.getByText('这是人物的只读解释。',{exact:true}).waitFor()
 assert.equal(await apply.count(),0)
 const explainRequest=protocolRequests.at(-1)
 assert.equal(explainRequest.action,'protocolChat')
 assert.deepEqual(explainRequest.options.selection,{section:'people',group:'profile'})
 assert.deepEqual(explainRequest.options.context,[])
 assert.equal(registration.revision,0)
 await showDomain('people')
 await message.fill('想调整一下')
 await message.press('Enter')
 await chat.getByText('想新增哪个字段？',{exact:true}).waitFor()
 assert.equal(await apply.count(),0)
 await message.fill('那就加进去吧')
 await message.press('Enter')
 await apply.waitFor()
 assert.equal(protocolRequests.at(-1).action,'protocolChat')
 const conversation=protocolRequests.at(-1).options.context.join('\n')
 assert.ok(conversation.includes(question)&&conversation.includes('只读解释')&&conversation.includes('想新增哪个字段'))
 assert.equal(registration.revision,0)
 await page.reload()
 await apply.waitFor()
 await showDomain('world')
 assert.equal(await apply.count(),0)
 await chat.getByRole('button',{name:'查看待确认提议'}).click()
 assert.equal(await choice(domains,'人物').isChecked(),true)
 await apply.click()
 await chat.getByText('已应用，协议版本 1。').waitFor()
 await example('简介').getByRole('group',{name:'语言示例'}).waitFor()
 await refreshButton.click()
 await page.reload()
 await chat.getByText('已应用，协议版本 1。').waitFor()
 assert.equal(await apply.count(),0)
 await showDomain('plot')
 await message.fill('给情节加一个有关渡船的主题')
 await message.press('Enter')
 await chat.getByText(guideAddition.facet.purpose,{exact:true}).waitFor()
 await apply.click()
 const topic=example('行动与因果').getByRole('combobox')
 await topic.selectOption(guideAddition.facet.id)
 await example('行动与因果').getByText(guideAddition.facet.example,{exact:true}).waitFor()
 await showDomain('people')
 await choice(nav('people'),'能力').check()
 async function checkPanes(width){
   await page.waitForFunction(()=>{
     const height=selector=>document.querySelector(selector).getBoundingClientRect().height
     return Math.abs(height('.lg-data-kpis')-height('.lg-protocol'))<1
   },null,{timeout:2500})
   const [m,l,r,d,g,x]=await Promise.all([metrics.boundingBox(),catalog.boundingBox(),chat.boundingBox(),domains.boundingBox(),nav('people').boundingBox(),example('能力').boundingBox()])
   assert.ok(Math.abs(l.height-r.height)<1 && Math.abs(l.height-m.height)<1,'same height as overview at '+width+' '+JSON.stringify({metrics:m.height,protocol:l.height,chat:r.height}))
   if(width>=830){
     assert.ok(Math.abs(l.width/r.width-2)<.04 && r.x>=l.x+l.width && Math.abs(l.y-r.y)<1,'two sibling panels at '+width)
   }else if(width<=768)assert.ok(r.y>=l.y+l.height,'stacked panels at '+width)
   assert.ok(g.x>=d.x+d.width-1 && x.x>=g.x+g.width-1 && Math.abs(g.y-d.y)<1 && d.width<g.width && g.width<x.width,'three ordered columns at '+width)
   assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'window overflow at '+width)
   assert.ok(await chat.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'chat overflow at '+width)
   assert.ok(await example('能力').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'example overflow at '+width)
 }
 for(const width of [1440,960,830,768,520,375,210]){
   await resize(width)
   await checkPanes(width)
   await checkHeaderRules(7)
 }
 await resize(1280)
 await page.emulateMedia({reducedMotion:'reduce'})
 await message.fill('写一段正文')
 await message.focus()
 const composer=chat.locator('form')
 assert.equal(await composer.evaluate(e=>getComputedStyle(e).borderRadius),'13px')
 assert.ok(await composer.locator('.lg-input-caption').evaluate(e=>e.getBoundingClientRect().top<e.closest('form').getBoundingClientRect().top))
 assert.equal(await composer.locator('.lg-input-notch').evaluate(e=>getComputedStyle(e).transform),'matrix(1, 0, 0, 1, 0, 0)')
 const rejection=chat.getByText('请求超出协议范围',{exact:true})
 for(let i=0;i<5;i++){
   const previous=await rejection.count()
   await message.fill('写一段正文')
   await message.press('Enter')
   await rejection.nth(previous).waitFor()
   assert.equal(await apply.count(),0)
 }
 assert.equal(registration.revision,2)
 assert.ok(await chat.getByRole('log').evaluate(el=>el.scrollHeight>el.clientHeight))
 const bubbleColors=await Promise.all([chat.locator('.lg-reg-request').last(),chat.locator('.lg-reg-answer').last()].map(node=>node.evaluate(e=>getComputedStyle(e).backgroundColor)))
 assert.notEqual(...bubbleColors)
 for(const selector of ['.lg-reg-request','.lg-reg-answer']){
   const bubble=chat.locator(selector).last()
   assert.deepEqual(await bubble.evaluate(e=>[e.getBoundingClientRect().height,getComputedStyle(e).borderWidth]),[27,'0px'])
 }
 await checkPanes(1280)
 if(process.env.LG_PREVIEW_DIR){
   await resize(1440)
   await message.fill('这里的条件与代价有什么区别？')
   await message.focus()
   await page.locator('.lg-protocol-workspace').screenshot({path:join(process.env.LG_PREVIEW_DIR,'protocol-workspace.png'),animations:'disabled'})
   await resize(375)
   await catalog.screenshot({path:join(process.env.LG_PREVIEW_DIR,'protocol-narrow.png'),animations:'disabled'})
 }

 await resize(830)
 const scanCount=scans
 await folder.getByText('10 files',{exact:true}).waitFor()
 assert.equal(await folder.locator('li').count(),2)
 const axis=await chapterPlot.locator('.lg-book-y').innerText()
 await bars.nth(1).hover()
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第2章 潮声\s+121 words/)
 await bars.first().focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('End')
 assert.equal(await bars.last().getAttribute('aria-pressed'),'true')
 await chapterPlot.getByRole('button',{name:'Next chapters'}).click()
 await bars.first().getByText('13',{exact:true}).waitFor()
 assert.equal(await chapterPlot.locator('.lg-book-y').innerText(),axis)
 await chapterPlot.getByRole('button',{name:'Next chapters'}).click()
 assert.equal(await bars.count(),1)
 assert.equal(await chapterPlot.getByRole('button',{name:'Next chapters'}).isDisabled(),true)
 await chapterPlot.getByRole('button',{name:'Previous chapters'}).click()
 const range=chapterPlot.getByRole('combobox',{name:'Chapter range'})
 await range.selectOption('0')
 await range.selectOption('24')
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第25章 潮声/)
 await range.selectOption('12')
 for(const width of [1440,830,768,375,210]){
   await resize(width)
   const trendRect=await chapterPlot.boundingBox(),storageRect=await folder.boundingBox()
   const [protocolRect,chatRect]=await Promise.all([catalog.boundingBox(),chat.boundingBox()])
   assert.deepEqual([trendRect.x,trendRect.width,storageRect.x,storageRect.width],[protocolRect.x,protocolRect.width,chatRect.x,chatRect.width])
   if(width>=830)assert.deepEqual([trendRect.y,trendRect.height],[storageRect.y,storageRect.height])
   else assert.ok(storageRect.y>=trendRect.y+trendRect.height)
   if(process.env.LG_PREVIEW_DIR&&[1440,375].includes(width))await records.screenshot({path:join(process.env.LG_PREVIEW_DIR,'book-records-'+width+'.png')})
   assert.ok(await page.locator('.lg-data-book-records').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'book panel overflow at '+width)
 }
 const beforeSwitch=chapterReads
 await picker.selectOption(books[3].path)
 await chapterPlot.getByRole('alert').getByText('Chapter data unavailable.').waitFor()
 await folder.getByText('256 B',{exact:true}).first().waitFor()
 await picker.selectOption(books[2].path)
 await chapterPlot.getByText('No chapters in this book yet.').waitFor()
 await picker.selectOption(books[1].path)
 await bars.first().waitFor()
 assert.equal(await bars.count(),1)
 assert.equal(await chapterPlot.locator('.lg-book-y').innerText(),'0')
 assert.equal(await picker.locator('option:checked').innerText(),books[1].name+' (archived)')
 assert.equal(await folder.locator('li').count(),1)
 assert.equal(chapterReads,beforeSwitch+3)
 const readsBeforeFilter=chapterReads
 await page.locator('.lg-book-record-details>summary').click()
 await page.getByText('Environment / Summary',{exact:true}).waitFor()
 await page.getByText('Plots / Summary',{exact:true}).waitFor()
 await checkHeaderRules(10)
 await resize(280)
 await page.getByLabel('Module',{exact:true}).selectOption('core@1.relationships')
 await page.getByLabel('Category',{exact:true}).selectOption('obligation')
 await page.getByText('No reviewed entries match these filters.').waitFor()
 assert.equal(chapterReads,readsBeforeFilter)
 assert.equal(scans,scanCount)
 assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 plotAvailable=false
 shelf=[books[1],{path:'/bad',name:'暂时无法读取的作品',error:'文件不可读'}]
 await refreshButton.click()
 await space.getByText('Incomplete measurement · 暂时无法读取的作品').waitFor()
 await metricValue('Active Books').filter({hasText:/^0$/}).waitFor()
 assert.equal(await metricValue('Archived Books').textContent(),'1')
 unmeasuredPath=books[1].path
 await refreshButton.click()
 await folder.getByText('Storage measurement unavailable for this book.').waitFor()
 assert.equal(await folder.locator('.lg-book-size').count(),0)
 assert.equal(await bars.count(),1)
 shelf=[];await refreshButton.click();await space.getByText('No registered books to measure.').waitFor()
 await records.getByText('No readable books on the bookshelf.').waitFor()
 assert.equal(await picker.count(),0)
 assert.equal(await chapterPlot.count(),0)
 await page.goto('http://storydata.test/?standalone')
 const fallback=page.locator('main header').filter({has:page.getByRole('heading',{name:'Story Data',exact:true})})
 await fallback.getByRole('button',{name:'Refresh',exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Refresh',exact:true}).count(),1)
 assert.deepEqual(errors,[]);console.log('PASS')
}finally{await browser.close()}

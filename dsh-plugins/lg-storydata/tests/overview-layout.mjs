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
const override=process.env.LG_REACT_TEST_PACKAGE&&createRequire(process.env.LG_REACT_TEST_PACKAGE)
const host=override??createRequire(new URL('../dsh/packages/client/ui-layout/package.json',plugins))
const react=override??req
const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
const {outputFiles}=await req('esbuild').build({stdin:{contents:`import React from 'react';import * as jsxRuntime from 'react/jsx-runtime';import {createRoot} from 'react-dom/client';import * as ReactDOM from 'react-dom';import {createPortal} from 'react-dom';
function Pane({component:Component}){
  const [page,updatePage]=React.useState({title:'lg-storydata'})
  const [actions,setActions]=React.useState(null)
  if(location.search==='?standalone')return <Component/>
  return <><header data-lg-pane-header><span data-lg-page-title>{page.title}</span><div data-lg-header-actions ref={setActions}/></header>
    <Component page={page} updatePage={updatePage} pageChrome={{actions:node=>actions&&createPortal(node,actions)}}/></>
}
window.__ModuleLoader__={load:({factory})=>factory(id=>id==='react/jsx-runtime'?jsxRuntime:id==='react-dom'?ReactDOM:React).apply({slots:{inject:(n,fn)=>fn(),register:(opts,Component)=>{if(opts.name==='main')createRoot(document.querySelector('#root')).render(<Pane component={Component}/>)}}})}`,loader:'jsx',resolveDir:fileURLToPath(plugins)},
 bundle:true,write:false,alias:{react:react.resolve('react'),'react/jsx-runtime':react.resolve('react/jsx-runtime'),'react-dom':host.resolve('react-dom'),'react-dom/client':host.resolve('react-dom/client')}})
const version='lg.storydata.inventory.v1'
const books=['放开那个女巫 · 前100章续写实验','湖线之外','遗忘账单','潮汐来信 · 验证书稿'].map((name,i)=>({name,archived:!!i,path:'/book/'+i,main:i?0:11,records:i?0:411,
 subjects:i?[]:[{section:'people',count:2},{section:'plot',count:1}],
 groups:i?[]:[{module:'core@1.relationships',facet:'obligation',section:'people',count:9},{module:'core@2.profile',facet:'names',section:'people',count:1},{module:'core@1.summary',facet:null,section:'plot',count:1}],
 extracted:i?[]:[{type:'event',approval:'candidate',count:411}]}))
let shelf=books,scans=0,chapterReads=0,recordReads=0,plotAvailable=false,unmeasuredPath=null
const sampleChapters=Array.from({length:25},(_,i)=>({id:i+50,title:'第'+(i+1)+'章 潮声',words:121*i,
  state:i<15?'accepted':'draft',source:i?'chapter':'scenes',pendingVersions:i===12?1:0,version:2,records:i===0?0:i===1?388:1}))
const sampleMain=[
 {id:'lin',title:'林澈',section:'people',module:'core@2.profile',facet:'names',structured:{primary:'林澈',aliases:['阿澈','守灯人']},tags:[]},
 {id:'letter',title:'渡口的来信',section:'plot',module:'core@1.summary',value:'林澈在停航前收到来信，决定留在岛上。',tags:[]},
 ...Array.from({length:9},(_,i)=>({id:'chen',key:'debt-'+i,title:'陈舟',section:'people',module:'core@1.relationships',facet:'obligation',
    value:'交还第'+(i+1)+'盏航灯。',scope:'返航前',tags:['约定']}))
]
const sampleRecords=Array.from({length:411},(_,i)=>({id:'event-'+i,type:'event',approval:'candidate',title:'渡口事件 '+i,
 summary:'林澈回到渡口。',attributes:[{id:'actors',values:['林澈']},{id:'action',values:['推开门。']}],chapters:[i<23?i+52:51],versionChanged:i===0}))
let registration=structuredClone(baseRegistration)
const addition={type:'add_field',category:'profile',field:{id:'languages',label:'语言',shape:'labels',many:false,example:['官话','吴语']}}
const guideAddition={type:'add_guide_facet',section:'plot',group:'plot.causality',facet:{id:'ferry',label:'渡口抉择',terms:['取舍'],purpose:'记下过渡口时的取舍。',example:'沈枝决定放走小船，留下药箱等天亮。'}}
let holdReply=null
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
       assert.equal(options.details,true)
       if(path===books[3].path)return r.fulfill({status:400,json:{ok:false,error:'Chapter data unavailable.'}})
       const chapters=path===books[0].path?sampleChapters:path===books[1].path?[sampleChapters[0]]:[]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.chapters.v1',chapters,words:chapters.reduce((n,c)=>n+c.words,0),
         acceptedWords:chapters.filter(c=>c.state==='accepted').reduce((n,c)=>n+c.words,0),written:chapters.filter(c=>c.words).length,
         counts:{candidates:1,facts:4,proposals:1,foreshadowing:2,issues:0}}}})
     }
     if(action==='protocolChat'){
       protocolRequests.push({action,options})
       if(holdReply)await holdReply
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
     if(action==='book'||action==='extracted'){
       recordReads++
       const extracted=action==='extracted',all=path!==books[0].path?[]:extracted?sampleRecords:sampleMain
       const matches=all.filter(row=>['module','facet','section','type','approval'].every(k=>!options[k]||row[k]===options[k])&&
         (!options.chapter||row.chapters.includes(options.chapter))&&(!options.query||row.title.includes(options.query)))
       const {offset}=options,limit=8
       const value={version:extracted?'lg.storydata.extracted.v1':version,items:matches.slice(offset,offset+limit),total:matches.length,limit,offset}
       return r.fulfill({json:{ok:true,value}})
     }
     assert.equal(action,'overview')
     assert.equal(options.includeArchived,true)
     const value={version,registration,protocol:characterProtocol(options.locale),books:shelf,totals:{main:shelf.reduce((n,b)=>n+(b.main||0),0),records:shelf.reduce((n,b)=>n+(b.records||0),0)}}
     return r.fulfill({json:{ok:true,value}})
   }
   return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>body{margin:0;--dsw-alias-bg-base:#f5f6f8;--dsw-alias-bg-layer-1:white;--dsw-alias-bg-layer-2:#edf0f3;--dsw-alias-label-primary:#222;--dsw-alias-label-secondary:#666;--dsw-alias-border-l2:#ddd}#root{height:100vh}</style><div id="root"></div><script src="/host.js"></script><script src="/client.js"></script>'})
 })
 await page.addInitScript(()=>{
   window.audioContextsOpened=0
   window.AudioContext=class extends AudioContext {
     constructor(...args){super(...args);window.audioContextsOpened++}
   }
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
 const list=records.getByRole('region',{name:'Story Records'})
 await list.getByText('阿澈',{exact:true}).waitFor()
 const coverage=list.locator('.lg-character-fields')
 assert.equal(await coverage.count(),2)
 assert.match(await coverage.first().locator('summary').innerText(),/1 \/ \d+ used/)
 assert.match(await coverage.last().locator('summary').innerText(),/Legacy character fields\s*1 \/ 40 used/)
 await coverage.first().locator('summary').click()
 assert.ok(await coverage.first().getByRole('button',{name:'年龄',exact:true}).isDisabled())
 assert.equal(recordReads,1,'opening field usage reuses bookshelf counts')
 await coverage.first().getByRole('button',{name:'称谓 · 1'}).click()
 await list.getByText('1–1 of 1').waitFor()
 assert.equal(await list.getByLabel('Category',{exact:true}).inputValue(),'names')
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 11').waitFor()
 assert.equal(await list.getByText('陈舟',{exact:true}).count(),1,'group repeated Main entries under one dossier')
 assert.equal(await list.locator('.lg-main-fields > div').count(),8)
 assert.equal(recordReads,3,'one filtered page and one reset')
 assert.equal(await records.locator('details[open]').count(),0)

 assert.equal(await header.locator('[data-lg-page-title]').textContent(),'Story Data')
 assert.equal(await page.locator('main h1').count(),0)
 assert.equal(await page.getByRole('button',{name:/^(Overview|Book Usage)$/}).count(),0)
 assert.equal(await legend.count(),1)
 assert.deepEqual(await metrics.locator('dt').allTextContents(),
   ['Books','Chapters','Active Books','Archived Books','Book Files','Main Entries','Characters','Plots','Environment','Extracted Records'])
 const metricValue=label=>metrics.locator(':scope > div').filter({has:page.getByText(label,{exact:true})}).locator('dd')
 assert.equal(await metricValue('Active Books').textContent(),'1')
 assert.equal(await metricValue('Characters').textContent(),'2','distinct dossiers, not their ten entries')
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
 await chart.getByRole('button',{name:'Total'}).click()
 const shares=chart.getByRole('group',{name:'Storage by book'})
 assert.equal(await shares.getByRole('button').count(),4)
 for(const width of [1440,830,520,375,280,210,830]){
   await resize(width)
   assert.ok(await space.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'single point storage at '+width)
 }
 await shares.getByRole('button',{name:/湖线之外/}).click()
 await list.getByText('No reviewed entries yet.').waitFor()
 await list.getByRole('button',{name:'Extracted · 0'}).click()
 await list.getByText('No extracted records yet.').waitFor()
 assert.equal(await picker.inputValue(),books[1].path)
 await shares.getByRole('button',{name:/放开那个女巫/}).click()
 await list.getByText('阿澈',{exact:true}).waitFor()
 assert.equal(await picker.inputValue(),books[0].path)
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
 await checkHeaderRules(10)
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
 // A wheel in the examples reads on. A boundary, short navigation rail or short log passes it to the page.
 await resize(1280)
 await choice(nav('people'),'简介').check()
 const reader=catalog.locator('.lg-protocol-example')
 const center=e=>e.scrollIntoView({block:'center'})
 await catalog.evaluate(center)
 const wheel=async(locator,delta)=>{
   const b=await locator.boundingBox()
   await page.mouse.move(b.x+b.width/2,b.y+b.height/2)
   await page.mouse.wheel(0,delta)
 }
 const scrollY=element=>element.scrollTop
 const main=page.locator('.lg-data')
 const y=await main.evaluate(scrollY)
 await wheel(reader,300)
 await page.waitForFunction(()=>document.querySelector('.lg-protocol-example').scrollTop>200)
 assert.equal(await main.evaluate(scrollY),y)
 await wheel(reader,5000)
 await page.waitForFunction(()=>document.querySelector('[data-option="relation"] input').checked)
 assert.ok(await reader.evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop<2))
 await wheel(reader,100)
 await page.waitForFunction(y=>document.querySelector('.lg-data').scrollTop>y,y)
 for(const target of [domains,nav('people'),chat.locator('.lg-reg-log')]){
   await catalog.evaluate(center)
   const start=await main.evaluate(scrollY)
   await wheel(target,80)
   await page.waitForFunction(y=>document.querySelector('.lg-data').scrollTop>y,start)
 }
 await catalog.evaluate(center)
 await choice(nav('people'),'简介').check()
 assert.equal(await reader.evaluate(scrollY),0)
 await reader.focus()
 await page.keyboard.press('End')
 await page.waitForFunction(()=>document.querySelector('[data-option="relation"] input').checked)
 await page.keyboard.press('Home')
 await page.waitForFunction(()=>document.querySelector('[data-option="profile"] input').checked)
 assert.equal(protocolRequests.length,0,'hover or scrolling alone never contacts the assistant')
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
 // A cross-band reversal should retarget the moving highlight, not teleport.
 const cross=await choice(nav('people'),'状态').evaluate(async input=>{
   const marker=input.closest('[role=radiogroup]').querySelector('.lg-protocol-marker')
   const top=()=>marker.getBoundingClientRect().top
   const before=top()
   input.click()
   await Promise.resolve()
   const after=top()
   const animations=marker.getAnimations()
   await Promise.all(animations.map(a=>a.finished))
   return {before,after,end:top(),count:animations.length}
 })
 assert.ok(cross.count>0&&Math.abs(cross.before-cross.after)<Math.abs(cross.end-cross.before)/2)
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
 await choice(nav('people'),'简介').check()
 const rule=example('简介').getByRole('button',{name:'时间状态 · 单选 · 2 项',exact:true}).first()
 await rule.click()
 await example('简介').getByText('过去 / 当前',{exact:true}).first().waitFor()
 await rule.press('Enter')
 assert.equal(await rule.getAttribute('aria-expanded'),'false')
 await choice(nav('people'),'能力').check()
 const skill=example('能力')
 assert.deepEqual(await skill.locator('dt').allTextContents(),['能力','掌握程度','具体表现','已验证用途','条件','限制','代价'])
 assert.deepEqual(await skill.locator('dd:first-of-type').allTextContents(),['控火','熟练','训练时能同时控制多指火苗，不再误燃衣物。','持续供热水泥煅烧','未知','未知','未知'])
 const evolution=skill.getByRole('button',{name:'能力变化示例'})
 assert.equal(await evolution.getAttribute('aria-expanded'),'false')
 await evolution.focus()
 await evolution.press('Enter')
 await skill.getByText('第 12 章',{exact:true}).waitFor()
 const milestones=skill.getByRole('radio')
 assert.equal(await milestones.count(),4)
 await milestones.nth(1).check()
 assert.doesNotMatch(await skill.locator('.lg-protocol-sheet').innerText(),/水泥|多指/)
 await milestones.nth(1).press('ArrowDown')
 assert.match(await skill.locator('.lg-protocol-sheet').innerText(),/水泥煅烧/)
 assert.doesNotMatch(await skill.locator('.lg-protocol-sheet').innerText(),/多指/)
 await evolution.press('Space')
 assert.equal(await evolution.getAttribute('aria-expanded'),'false')
 await choice(nav('people'),'状态').check()
 const knowledge=example('状态')
 await knowledge.getByRole('button',{name:'状态变化示例'}).click()
 await knowledge.getByText(/卡尔推断死者是替身/).waitFor()
 assert.equal(await knowledge.locator('.lg-field-values').count(),2)
 await knowledge.getByRole('radio').first().check()
 assert.match(await knowledge.locator('.lg-protocol-sheet').innerText(),/已被绞死/)
 assert.doesNotMatch(await knowledge.locator('.lg-protocol-sheet').innerText(),/还活着|替身/)
 await knowledge.getByRole('button',{name:'状态变化示例'}).click()
 for(const width of [375,768,1440]){
   await resize(width)
   for(const group of registration.categories){
     await choice(nav('people'),group.label).check()
     const section=example(group.label),toggle=section.getByRole('button',{name:group.label+'变化示例'})
     await toggle.click()
     const at=section.getByRole('radio')
     await at.first().check()
     if(group.id==='personality')await section.getByText('本次只留观察记录，主档未更新。').waitFor()
     await at.last().check()
     assert.ok(await section.locator('.lg-protocol-changes,.lg-protocol-sheet,.lg-item-snapshot').evaluateAll(elements=>
       elements.length>=3&&elements.every(e=>e.scrollWidth<=e.clientWidth+1)),group.label+' 时点预览 '+width)
     await toggle.click()
   }
 }
 await resize(1280)
 assert.equal(protocolRequests.length,0,'previewing item changes is local and read-only')
 await choice(nav('people'),'能力').check()
 const columnXs=await skill.locator('dd:first-of-type').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left))
 assert.ok(columnXs.every(x=>x===columnXs[0]),'sample values have one shared left edge')
 for(const section of ['plot','world']){
   await showDomain(section)
   for(const group of protocolGroups(registration,section)){
     await choice(nav(section),group.label).check()
     const sheet=example(group.label)
     assert.equal(await sheet.getByRole('combobox').count(),0)
     assert.deepEqual(await sheet.locator('.lg-protocol-field').evaluateAll(fields=>fields.map(e=>e.getAttribute('aria-label'))),group.facets.map(f=>f.label+'示例'))
     for(const facet of group.facets){
       const field=sheet.getByRole('group',{name:facet.label+'示例',exact:true})
       const labels=facet.recordType?facet.terms:facet.shape.members.map(m=>m.label)
       assert.deepEqual(await field.locator('dt').allTextContents(),labels)
       assert.equal(await field.locator('.lg-field-hint').count(),labels.length)
       if(!facet.recordType){
         const compact=v=>Array.isArray(v)?v.join(''):String(v)
         assert.deepEqual(await field.locator('dd:first-of-type').allTextContents(),Object.values(facet.example).map(compact))
       }
     }
   }
   await message.fill('当前分类如何填写？')
   await message.press('Enter')
   await chat.getByText('这是'+protocolDomains[section]+'的只读解释。',{exact:true}).waitFor()
   assert.deepEqual(protocolRequests.at(-1).options.selection,{section,group:protocolGroups(registration,section).at(-1).id})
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
 let release
 holdReply=new Promise(resolve=>{release=resolve})
 await message.press('Enter')
 try{
   const dots=chat.locator('[data-slot=conversation-thinking]')
   await dots.waitFor()
   assert.equal(await dots.locator('.t-msg-dot').count(),3)
   assert.equal(await dots.locator('.t-msg-dot').first().evaluate(e=>getComputedStyle(e).animationName),'none')
 }finally{release();holdReply=null}
 await chat.getByText('这是人物的只读解释。',{exact:true}).waitFor()
 assert.equal(await apply.count(),0)
 const explainRequest=protocolRequests.at(-1)
 assert.equal(explainRequest.action,'protocolChat')
 assert.deepEqual(explainRequest.options.selection,{section:'people',group:'profile'})
 assert.deepEqual(explainRequest.options.context,[])
 assert.equal(registration.revision,0)
 await showDomain('people')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await message.fill('想调整一下')
 const checkEntrance=chat.locator('.lg-reg-request').filter({hasText:'想调整一下'}).evaluate(async bubble=>{
   const samples=[]
   for(let frame=0;frame<6;frame++){
     await new Promise(requestAnimationFrame)
     const style=getComputedStyle(bubble)
     samples.push([style.backgroundColor,style.opacity,style.filter])
   }
   return samples
 })
 await message.press('Enter')
 for(const sample of await checkEntrance)assert.deepEqual(sample,['rgb(217, 119, 87)','1','none'])
 await page.emulateMedia({reducedMotion:'reduce'})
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
 const plotSheet=example('行动与因果')
 await plotSheet.getByRole('group',{name:guideAddition.facet.label+'示例'}).getByText(guideAddition.facet.example,{exact:true}).waitFor()
 await plotSheet.getByRole('button',{name:'行动与因果词项'}).click()
 await plotSheet.getByRole('group',{name:guideAddition.facet.label+'示例'}).locator('.lg-guide-terms').getByText(guideAddition.facet.terms[0],{exact:true}).waitFor()
 assert.equal(await plotSheet.locator('.lg-protocol-field').count(),protocolGroups(registration,'plot')[0].facets.length)
 await showDomain('people')
 await choice(nav('people'),'能力').check()
 async function checkPanes(width){
   await page.waitForFunction(()=>{
     const height=selector=>document.querySelector(selector).getBoundingClientRect().height
     return Math.abs(height('.lg-data-kpis')-height('.lg-protocol'))<1
   },null,{timeout:2500})
   const [m,l,r,d,g,x]=await Promise.all([metrics.boundingBox(),catalog.boundingBox(),chat.boundingBox(),domains.boundingBox(),nav('people').boundingBox(),example('能力').boundingBox()])
   assert.ok(await choice(nav('people'),'能力').isChecked(),'keep selected group after resize to '+width)
   assert.ok(Math.abs(x.y-(await reader.boundingBox()).y)<2,'anchor selected group to the reader at '+width)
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
   await checkHeaderRules(10)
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
 const authorBubble=chat.locator('.lg-reg-request').last()
 const replyBubble=chat.locator('.lg-reg-answer').last()
 const fill=node=>node.evaluate(e=>getComputedStyle(e).backgroundColor)
 const orange='rgb(217, 119, 87)'
 assert.equal(await fill(authorBubble),orange)
 assert.equal(await fill(replyBubble),'rgb(233, 233, 235)')
 await authorBubble.hover()
 assert.equal(await fill(authorBubble),orange)
 await page.mouse.down()
 assert.equal(await fill(authorBubble),orange)
 await message.hover()
 await page.mouse.up()
 await page.evaluate(()=>document.body.setAttribute('data-ds-dark-theme',''))
 assert.equal(await fill(authorBubble),orange)
 assert.equal(await fill(replyBubble),'rgb(59, 59, 61)')
 await chat.evaluate(e=>e.style.setProperty('--dsw-alias-brand-primary','#333333'))
 assert.equal(await fill(authorBubble),orange,'host control colors must not tint sent messages')
 await chat.evaluate(e=>e.style.removeProperty('--dsw-alias-brand-primary'))
 await page.evaluate(()=>document.body.removeAttribute('data-ds-dark-theme'))
 const sent=chat.locator('[data-slot=conversation-bubble][data-align=end]').last()
 const sentTime=sent.getByRole('button',{name:'消息时间'})
 await sentTime.focus()
 await sentTime.press('Enter')
 assert.equal(await sentTime.getAttribute('aria-expanded'),'true')
 await sentTime.press('Space')
 assert.equal(await sentTime.getAttribute('aria-expanded'),'false')
 assert.equal(await chat.getByRole('button',{name:/sound|音效/i}).count(),0)
 assert.equal(await page.evaluate(()=>window.audioContextsOpened),0)
 for(const item of [authorBubble,replyBubble,message,chat.locator('.lg-input-caption')]){
   assert.equal(await item.evaluate(el=>getComputedStyle(el).fontSize),'12px')
 }
 assert.equal(await sent.locator('time').evaluate(el=>getComputedStyle(el).fontSize),'11px')
 for(const selector of ['.lg-reg-request','.lg-reg-answer']){
   const bubble=chat.locator(selector).last()
   assert.deepEqual(await bubble.evaluate(e=>[getComputedStyle(e).paddingTop,getComputedStyle(e).borderTopLeftRadius,e.dataset.slot]),['8px','18px','conversation-content'])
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
   if(width>=830){
     assert.equal(trendRect.y,storageRect.y)
     const status=await records.getByRole('region',{name:'Book Status'}).boundingBox()
     assert.ok(Math.abs(status.y-storageRect.y-storageRect.height-10)<1,'storage and book status have a consistent gap')
     assert.ok(storageRect.height<trendRect.height,'a short storage list is not stretched')
   }
   else assert.ok(storageRect.y>=trendRect.y+trendRect.height)
   if(process.env.LG_PREVIEW_DIR&&[1440,375].includes(width)){
     await page.setViewportSize({width:1800,height:Math.ceil((await records.boundingBox()).height)+100})
     await records.screenshot({path:join(process.env.LG_PREVIEW_DIR,'book-records-'+width+'.png')})
     await page.setViewportSize({width:1800,height:880})
   }
   assert.ok(await page.locator('.lg-data-book-records').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'book panel overflow at '+width)
 }
 const readBeforeFilters=chapterReads
 await chapterPlot.getByRole('button',{name:'Records',exact:true}).click()
 const byRecord=records.getByRole('region',{name:'Records per Chapter',exact:true})
 await byRecord.getByText('Without links').waitFor()
 assert.equal(await byRecord.locator('.lg-book-stats dd').allTextContents().then(t=>t.join('/')),'411/24/1')
 const linkedBars=byRecord.getByRole('group',{name:'Linked records by chapter'}).getByRole('button')
 assert.equal(await linkedBars.first().getAttribute('aria-pressed'),'true')
 assert.match(await linkedBars.first().getAttribute('aria-label'),/Chapter 13, .+, 1 linked record/)
 await byRecord.getByRole('button',{name:'Words',exact:true}).click()
 assert.equal(await range.inputValue(),'12')
 assert.equal(chapterReads,readBeforeFilters)
 await resize(940)
 const nextRecords=list.getByRole('button',{name:'Next records'})
 await nextRecords.click()
 await list.getByText('9–11 of 11').waitFor()
 await list.getByLabel('Section',{exact:true}).selectOption('people')
 await list.getByLabel('Module',{exact:true}).selectOption('core@1.relationships')
 await list.getByLabel('Category',{exact:true}).selectOption('obligation')
 await list.getByText('1–8 of 9').waitFor()
 await chapterPlot.getByRole('button',{name:/1 linked record/}).click()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 await list.getByText('渡口事件 10',{exact:true}).click()
 await list.getByText('推开门。',{exact:true}).waitFor()
 assert.equal(await list.locator('dt').first().innerText(),'行动者')
 for(const width of [830,375,210,940]){
   await resize(width)
   assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'extracted records overflow at '+width)
 }
 await list.getByLabel('Source chapter').selectOption('')
 await list.getByText(/Source version changed/).waitFor()
 assert.equal(await list.getByLabel('Record type').locator('option[value=event]').textContent(),'Event · 411')
 await list.getByLabel('Record type').selectOption('event')
 await list.getByLabel('Approval').selectOption('confirmed')
 await list.getByText('No extracted records match these filters.').waitFor()
 const clearFilters=list.getByRole('button',{name:'Clear filters'})
 assert.ok(await clearFilters.evaluate(e=>getComputedStyle(e).fontSize===getComputedStyle(e.parentElement).fontSize))
 await clearFilters.click()
 await list.getByText('1–8 of 411').waitFor()
 assert.equal(await list.getByLabel('Approval').inputValue(),'')
 assert.equal(await list.getByLabel('Record type').inputValue(),'')
 assert.equal(await clearFilters.count(),0)
 await records.getByRole('button',{name:'Candidate 411'}).click()
 await list.getByText('1–8 of 411').waitFor()
 await list.getByRole('searchbox').fill('渡口事件 410')
 await list.getByText('1–1 of 1').waitFor()
 await list.getByText('渡口事件 410',{exact:true}).waitFor()
 assert.equal(chapterReads,readBeforeFilters)
 assert.equal(scans,scanCount)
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
 await list.getByText('No reviewed entries yet.').waitFor()
 assert.equal(await list.getByRole('searchbox').count(),0)
 assert.equal(await list.getByText('渡口事件 410',{exact:true}).count(),0)
 await checkHeaderRules(10)
 await resize(280)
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

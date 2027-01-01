// Run prepare-book-sections.mjs first: 37 chapters and 13 synthetic characters.
import assert from 'node:assert/strict'
import {checkStorySwitch,openStoryPage,settleStory} from './check-story-switch.mjs'
import {existsSync,writeFileSync} from 'node:fs'
import {peopleLayout} from '../src/story-sections-data.js'
import {checkCollectionGestures} from './check-collection-gestures.mjs'
import {checkMaterialViews} from './check-material-views.mjs'
import {checkPeopleReflow} from './people-reflow-desktop.mjs'
import {checkChapterChart} from './check-chapter-chart.mjs'
import {checkBookStatistics} from './check-book-statistics.mjs'
const stage=process.env.LG_DASHBOARD_TEST_ROOT
assert.ok(stage&&existsSync(stage+'/.dashboard-test-profile'))
const {_electron:electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
const app=await electron.launch({executablePath:process.env.LG_APP_EXECUTABLE,args:['--user-data-dir='+stage+'/userData'],
 env:{...process.env,DSH_HOME:stage+'/home'},timeout:20000})
let win
const errors=[],geometry=[]
try{
 win=await app.firstWindow();win.setDefaultTimeout(12000);win.on('pageerror',e=>errors.push(e.message))
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1420,1080))
 await win.getByRole('button',{name:'Global Dashboard',exact:true}).click()
 const appearance=el=>['backgroundColor','color','borderRadius','fontSize','fontWeight'].map(key=>getComputedStyle(el)[key])
 const segmentStyle=await win.locator('.lgg-page .lgd-segment button[aria-pressed=true]').first().evaluate(appearance)
 // The host can render the title in pageChrome or in the plugin's own topbar.
 const headerTitle=name=>win.locator('header').getByText(name,{exact:true})
 const globalFont=await headerTitle('Global Dashboard').evaluate(e=>getComputedStyle(e).fontSize)
 await win.locator('.lgg-book-link').first().click()
 const dashboardTitle=headerTitle('Novel Dashboard')
 await dashboardTitle.waitFor()
 const global=win.getByRole('button',{name:'Global Dashboard',exact:true}),bookLink=win.locator('[data-lg-book-link]').first()
 await win.locator('[data-lg-book-link][aria-current=page]').waitFor()
 assert.equal(await global.getAttribute('aria-current'),null)
 await bookLink.hover()
 await win.waitForTimeout(1000)
 assert.equal(await win.locator('body > span:visible [role=button][aria-label*="潮汐来信"]').count(),0)
 await win.screenshot({path:stage+'/workspace-book.png'})
 await global.click()
 await win.locator('.lgg-page').waitFor()
 assert.equal(await global.getAttribute('aria-current'),'page')
 assert.equal(await bookLink.getAttribute('aria-current'),null)
 await bookLink.press('Enter')
 await dashboardTitle.waitFor()
 assert.equal(await bookLink.getAttribute('aria-current'),'page')
 assert.equal(await global.getAttribute('aria-current'),null)
 assert.equal(await dashboardTitle.evaluate(e=>getComputedStyle(e).fontSize),globalFont)
 assert.equal(await win.locator('.lgd-book-page .lgd-header select,.lgd-book-page .lgd-manage,.lgd-book-workspace').count(),0)
 assert.equal(await win.locator('.lgd-book-page').getByRole('button',{name:'管理作品',exact:true}).count(),0)
 const bookPage=win.locator('.lgd-book-page'),info=bookPage.locator('.lgd-book-info')
 assert.equal(await bookPage.getByRole('button',{name:/Global Dashboard|全局 Dashboard/}).count(),0)
 const rename=info.getByRole('button',{name:'更改书名'}),title=info.getByRole('textbox',{name:'书名'})
 const originalTitle=await info.locator('h3').innerText(),newTitle=originalTitle+' · 改名'
 await rename.click()
 await title.fill('   ');assert.ok(await info.getByRole('button',{name:'保存'}).isDisabled())
 await title.press('Escape');assert.equal(await info.locator('h3').innerText(),originalTitle)
 await rename.click();await title.fill(newTitle);await title.press('Enter')
 await info.getByRole('heading',{name:newTitle,exact:true}).waitFor()
 assert.equal(await dashboardTitle.count(),1)
 await win.getByRole('button',{name:'Global Dashboard',exact:true}).click()
 await win.getByRole('button',{name:newTitle,exact:true}).and(win.locator('.lgg-book-link')).click()
 await info.getByRole('heading',{name:newTitle,exact:true}).waitFor()
 assert.equal(await dashboardTitle.count(),1)
 const browser=win.locator('.lgd-browser'),rows=browser.locator('.lgd-chapter'),pager=browser.locator('.lgd-chapter-pager')
 await rows.first().waitFor();assert.equal(await rows.count(),10)
 async function aligned(){
  const value=await win.locator('.lgd-main-columns').evaluate(e=>{
   const left=e.querySelector('.lgd-progress-reference'),a=left.firstElementChild.getBoundingClientRect(),b=left.lastElementChild.getBoundingClientRect(),right=e.querySelector('.lgd-browser').getBoundingClientRect()
   return {top:a.top-right.top,bottom:b.bottom-right.bottom,height:right.height}
  })
  assert.ok(Math.abs(value.top)<1&&Math.abs(value.bottom)<1,JSON.stringify(value));geometry.push(value)
 }
 await aligned()
 await checkBookStatistics(win)
 for(let page=2;page<=4;page++){
  await pager.getByRole('button',{name:'下一页',exact:true}).click()
  assert.equal(await rows.count(),page===4?7:10)
  assert.match(await pager.innerText(),new RegExp(`${page} / 4`))
 }
 assert.equal(await pager.getByRole('button',{name:'下一页',exact:true}).isDisabled(),true)
 await browser.getByRole('searchbox').fill('第37章');assert.equal(await rows.count(),1);assert.match(await pager.innerText(),/1 \/ 1/)
 await browser.getByRole('searchbox').fill('')
 await checkChapterChart(win)
 await win.locator('.lgd-bar-column').nth(15).click()
 assert.match(await pager.innerText(),/2 \/ 4/)
 assert.match(await browser.locator('.lgd-chapter-open').innerText(),/第16章/)
 await aligned()
 await pager.getByRole('button',{name:'上一页',exact:true}).click()
 await rows.first().locator('.lgd-chapter-head').click()
 await browser.getByText('第一章 旧码头 · v2',{exact:true}).waitFor()
 await aligned()
 await rows.first().locator('.lgd-chapter-head').click()
 const material=win.locator('.lgd-author-docs')
 assert.doesNotMatch(await material.innerText(),/正文提取|手工创建|旧资料区/)
 assert.equal(await material.locator('details').count(),0)
 await material.getByRole('button',{name:/大纲/}).click();await aligned()
 assert.equal(await material.getByRole('listitem').count(),1)
 await material.getByRole('button',{name:/人物/}).click();await aligned()
 assert.match(await material.getByRole('listitem').innerText(),/林澈/)
 const colors=await win.locator('.lgd-page').evaluate(page=>{
  const probe=document.createElement('span');probe.style.color='var(--dsw-alias-brand-primary, #d97757)';page.append(probe)
  const theme=getComputedStyle(probe).color;probe.remove()
  return {theme,bar:getComputedStyle(page.querySelector('.lgd-bar-space i')).backgroundColor,
   composition:getComputedStyle(page.querySelector('.lgd-composition .lgd-progress-track i:nth-child(2)')).backgroundColor}
 })
 assert.equal(colors.bar,colors.theme);assert.equal(colors.composition,colors.theme);assert.notEqual(colors.bar,'rgb(255, 156, 0)')
 await win.locator('.lgd-main-columns').screenshot({path:stage+'/book-layout-light.png'})
 const story=win.getByRole('region',{name:'故事资料',exact:true}),card=story.locator('.lgd-story-detail')
 const deck=story.getByRole('navigation',{name:'故事资料导航'}),controls=story.locator('.lgd-story-tools')
 async function stationaryEntrances(){
  const buttons=deck.getByRole('button')
  const heading=story.locator('.lgd-story-section-head')
  const consistent=async action=>{
   const initial=await deck.evaluate(el=>[...el.children].map(node=>{
    const r=node.getBoundingClientRect();return [r.x,r.width]
   }))
   await action()
   assert.ok(await deck.evaluate(async(el,initial)=>{
    const end=performance.now()+220
    do{
     await new Promise(requestAnimationFrame)
     if([...el.children].some((node,i)=>{
      const r=node.getBoundingClientRect()
      return Math.abs(r.x-initial[i][0])>.5||Math.abs(r.width-initial[i][1])>.5
     }))return false
    }while(performance.now()<end)
    return true
   },initial),'story entrances moved on hover or keyboard focus')
  }
  await consistent(()=>buttons.first().hover())
  await consistent(()=>heading.hover())
  await buttons.first().focus()
  await consistent(()=>buttons.first().press('Tab'))
  assert.ok(await buttons.nth(1).evaluate(el=>el===el.ownerDocument.activeElement))
 }
 await card.locator('.lgd-person-row').first().waitFor()
 await stationaryEntrances()
 assert.equal(await story.locator('.lgd-story-module').count(),1)
 assert.equal(await story.locator('.lgd-module-chevron,.lgd-module-description,.lgd-story-crumb').count(),0)
 assert.equal(await story.locator('.lgd-module-stats dd').count(),3)
 assert.equal(await story.locator('.lgd-data-entry').count(),0)
 const icons=deck.locator('svg')
 assert.equal(new Set(await icons.evaluateAll(nodes=>nodes.map(e=>e.innerHTML))).size,3)
 assert.deepEqual(await deck.getByRole('button').allTextContents(),['Characters','Plots','Environment'])
 const active=deck.locator('[aria-pressed=true]')
 assert.equal(await active.innerText(),'Characters')
 assert.deepEqual((await active.evaluate(appearance)).slice(1),segmentStyle.slice(1))
 assert.equal(await deck.evaluate(el=>getComputedStyle(el,'::before').backgroundColor),segmentStyle[0])
 assert.equal(await active.locator('svg').evaluate(e=>getComputedStyle(e).color),segmentStyle[1])
 assert.equal(await win.locator('.lgd-metric b').first().evaluate(e=>getComputedStyle(e).color),'rgb(107, 138, 111)')
 await story.screenshot({path:stage+'/story-sections-overview.png'})
 await dashboardTitle.scrollIntoViewIfNeeded()
 await win.locator('.lgd-book-page').screenshot({path:stage+'/book-dashboard-overview.png'})
 async function change(action,api='story-data'){
  const response=win.waitForResponse(r=>r.url().includes('api/lg/books')&&r.request().postDataJSON()?.action===api)
  await action();await response;await settleStory(win)
  if(api==='story-data')await card.locator('.lgd-story-browser[aria-busy="false"]').waitFor()
  else await card.locator('.lgd-time-panel [role="status"]').waitFor({state:'hidden'})
 }
 await checkStorySwitch(win,story)
 await openStoryPage(win,()=>active.press('ArrowRight'))
 assert.equal(await active.innerText(),'Plots')
 assert.deepEqual(await story.locator('.lgd-module-stats dt').allTextContents(),['事件','线索','分析'])
 await openStoryPage(win,()=>active.press('Home'))
 assert.equal(await active.innerText(),'Characters')
 assert.ok(await active.evaluate(el=>el===document.activeElement))
 await stationaryEntrances()
 assert.match(await card.locator('.lgd-person-row').first().innerText(),/阿远/)
 assert.match(await card.locator('.lgd-person-row').first().innerText(),/核心人物/)
 const collection=card.locator('.lgd-people-collection'),peopleCards=collection.locator('.lgd-people-grid .lgd-person-row')
 const sorting=controls.getByRole('group',{name:'人物排序'}),rating=sorting.getByRole('button',{name:'评级排序'}),alphabetical=sorting.getByRole('button',{name:'A-Z'})
 assert.deepEqual(await story.locator('.lgd-module-stats dt').allTextContents(),['人物','提取侧写','提取关系'])
 assert.equal(await card.getByRole('searchbox').count(),0)
 const finder=controls.getByRole('button',{name:'查找人物',exact:true})
 await finder.click()
 const query=card.getByRole('searchbox',{name:'搜索所有人物的姓名或别名'})
 await query.waitFor()
 assert.ok(await query.evaluate(el=>el===document.activeElement))
 await query.fill('合成人物')
 const matches=card.locator('.lgd-person-hits button')
 assert.equal(await matches.count(),8)
 const namePager=card.getByRole('navigation',{name:'匹配人物分页'})
 await namePager.getByRole('button',{name:'下一页'}).click()
 assert.equal(await matches.count(),3)
 await query.fill('守灯人')
 await matches.filter({hasText:'仅 Main · 已审'}).first().waitFor()
 await query.press('Escape')
 assert.equal(await query.inputValue(),'')
 await query.press('Escape')
 assert.ok(await finder.evaluate(el=>el===document.activeElement))
 await peopleCards.first().waitFor()
 await settleStory(win)
 assert.equal(await card.getByRole('searchbox').count(),0)
 assert.equal(await card.getByLabel('当前资料排序').count(),0)
 assert.equal(await sorting.getByRole('button').count(),2)
 assert.deepEqual(await rating.evaluate(appearance),segmentStyle)
 assert.equal(await controls.getByRole('tab',{name:'Card View'}).getAttribute('aria-selected'),'true')
 assert.deepEqual(await controls.getByRole('tab',{selected:true}).evaluate(appearance),segmentStyle)
 const borders=await story.locator('.lgd-story-module').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).borderColor))
 assert.equal(new Set(borders).size,1)
 assert.equal(await peopleCards.count(),await collection.locator('.lgd-person-avatar').count())
 const desktopCount=await peopleCards.count()
 assert.ok(desktopCount>6&&desktopCount<13)
 const initialWidth=await card.locator('.lgd-person-browser').evaluate(el=>el.clientWidth)
 const direction=peopleLayout(initialWidth+8,'card').columns===peopleLayout(initialWidth,'card').columns?1:-1
 const heightReads=await collection.evaluate(async(el,direction)=>{
  const browser=el.closest('.lgd-person-browser'),grid=el.querySelector('.lgd-people-grid')
  const before=browser.style.width,initial=browser.clientWidth
  const columns=()=>getComputedStyle(grid).gridTemplateColumns
  const tracks=columns().split(' ').length
  const descriptor=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetHeight')
  let reads=0
  Object.defineProperty(grid,'offsetHeight',{configurable:true,get(){reads++;return descriptor.get.call(this)}})
  try{
   for(let step=1;step<=8;step++){
    browser.style.width=initial+direction*step+'px'
    await new Promise(requestAnimationFrame)
   }
   if(columns().split(' ').length!==tracks)throw Error('Resize should stay inside one column interval')
   return reads
  }finally{delete grid.offsetHeight;browser.style.width=before}
 },direction)
 assert.equal(heightReads,0,'fluid width changes should not force a grid height read')
 await checkCollectionGestures(win,card)
 await checkPeopleReflow(win,collection)
 const linCard=peopleCards.filter({hasText:'负责海岛灯塔'})
 assert.doesNotMatch(await linCard.innerText(),/保留来信|仅一处表现/)
 assert.equal(await peopleCards.filter({hasText:'合成人物'}).first().locator('.lgd-person-rating').count(),0)
 assert.equal(await collection.locator('.lgd-person-open').count(),0)
 for(const width of [1440,768,375]){
  await win.locator('.lgd-book-page').evaluate((el,width)=>el.style.width=width+'px',width)
  const grid=collection.locator('.lgd-people-grid')
  await grid.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const fit=await grid.evaluate(el=>{
   const tracks=getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat),gap=parseFloat(getComputedStyle(el).columnGap)
   return Math.abs(tracks.reduce((a,b)=>a+b,0)+gap*(tracks.length-1)-el.clientWidth)<1
  })
  assert.ok(fit)
  const sameRow=await controls.locator('.lgd-people-toolbar').evaluate(el=>{
   const [views,sort]=[...el.children].map(group=>group.getBoundingClientRect())
   return Math.abs(views.top-sort.top)<1&&sort.left>=views.right&&Math.abs(views.height-sort.height)<1
  })
  assert.ok(sameRow,'view and sort should share a row at '+width)
  const rows=await grid.evaluate(el=>{
   const columns=getComputedStyle(el).gridTemplateColumns.split(' ').length
   const layoutTop=node=>node?node.offsetTop+layoutTop(node.offsetParent):0
   const rows=[]
   for(const [i,card] of [...el.children].entries()){
    const labels=card.querySelector('.lgd-person-labels')
    if(i%columns===0)rows.push([])
    rows.at(-1).push({bottom:layoutTop(card)+card.offsetHeight,
     labels:labels&&layoutTop(labels)+labels.offsetHeight})
   }
   return rows
  })
  for(const row of rows)for(const edge of ['bottom','labels']){
   const values=row.map(card=>card[edge]).filter(value=>value!=null)
   if(values.length>1)assert.ok(Math.max(...values)-Math.min(...values)<=1,`${width}px: ${edge} misaligned (${values})`)
  }
  assert.ok(await collection.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 await win.locator('.lgd-book-page').evaluate(el=>el.style.width='')
 await win.waitForFunction(n=>document.querySelectorAll('.lgd-person-row').length===n,desktopCount)
 const peoplePager=card.getByRole('navigation',{name:'资料分页'})
 const next=peoplePager.getByRole('button',{name:'下一页'}),previous=peoplePager.getByRole('button',{name:'上一页'})
 const ids=()=>peopleCards.evaluateAll(cards=>cards.map(el=>el.dataset.personId))
 const firstIds=await ids()
 const footprint=()=>story.evaluate(el=>el.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().top)
 const firstHeight=await footprint()
 const release=await win.evaluateHandle(()=>{
  const original=window.fetch,gate=Promise.withResolvers()
  window.fetch=async(input,init)=>{
   const response=await original(input,init)
   if(String(input).includes('api/lg/books')&&typeof init?.body==='string'){
    const request=JSON.parse(init.body)
    if(request.action==='story-data'&&request.options.offset>0)await gate.promise
   }
   return response
  }
  return ()=>{window.fetch=original;gate.resolve()}
 })
 try{
  await next.click()
  await card.locator('.lgd-story-browser[aria-busy="true"]').waitFor()
  assert.deepEqual(await ids(),firstIds,'waiting should keep the current page visible')
  assert.match(await peoplePager.innerText(),/1 \/ 2/)
  assert.equal(await footprint(),firstHeight,'the next module must stay in place')
 }finally{await release.evaluate(unblock=>unblock());await release.dispose()}
 await card.locator('.lgd-story-browser[aria-busy="false"]').waitFor()
 assert.match(await peoplePager.innerText(),/2 \/ 2/)
 assert.equal((await ids()).some(id=>firstIds.includes(id)),false)
 assert.equal(await peopleCards.count(),13-desktopCount)
 assert.ok(Math.abs(await footprint()-firstHeight)<=1,'the short last page should keep the pager in place')
 const lastPageIds=await ids()
 await peopleCards.first().click()
 await card.getByRole('region',{name:'简介资料'}).waitFor()
 await settleStory(win)
 assert.equal(await card.locator('.lgd-dossier-head .lgd-dossier-back').count(),0)
 await openStoryPage(win,()=>deck.getByRole('button',{name:'Characters',exact:true}).click())
 assert.deepEqual(await ids(),lastPageIds)
 await alphabetical.focus()
 await change(()=>alphabetical.press('Enter'))
 assert.equal(await alphabetical.getAttribute('aria-pressed'),'true')
 assert.match(await peoplePager.innerText(),/1 \/ 2/)
 const names=()=>collection.locator('.lgd-people-grid .lgd-person-name strong').allTextContents()
 const byName=await names()
 await change(()=>next.click())
 byName.push(...await names())
 assert.equal(new Set(byName).size,13)
 assert.deepEqual(byName,[...byName].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})))
 await change(()=>rating.click())
 assert.deepEqual(await ids(),firstIds)
 async function assertNoInnerScroll(){
  const inner=await card.evaluate(panel=>[panel,...panel.querySelectorAll('div,section,aside,article,nav,pre,ul')].
   filter(el=>el.getClientRects().length&&['auto','scroll'].includes(getComputedStyle(el).overflowY)).
   map(el=>el.className||el.tagName))
  assert.deepEqual(inner,[],'character content should scroll with the dashboard')
 }
 async function checkWheel(target){
  const canvas=win.locator('.lgd-book-page>.lgd-canvas')
  await target.evaluate(el=>el.scrollIntoView({block:'center'}))
  await target.hover()
  const before=await canvas.evaluate(el=>el.scrollTop)
  const delta=await canvas.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop>100?80:-80)
  await win.mouse.wheel(0,delta)
  await canvas.evaluate((el,{before,delta})=>new Promise((resolve,reject)=>{
   const deadline=performance.now()+2000
   function check(){
    if((el.scrollTop-before)*Math.sign(delta)>1)return resolve()
    if(performance.now()>=deadline)return reject(new Error('Wheel over character content did not move the dashboard'))
    requestAnimationFrame(check)
   }
   check()
  }),{before,delta})
 }
 await assertNoInnerScroll()
 await checkWheel(peopleCards.first())
 const firstNode=await peopleCards.first().elementHandle()
 assert.deepEqual(await controls.getByRole('tab').allTextContents(),['List View','Card View'])
 for(const view of ['List View','Card View']){
  await change(()=>controls.getByRole('tab',{name:view,exact:true}).click())
  assert.equal(await controls.getByRole('tab',{name:view,exact:true}).getAttribute('aria-selected'),'true')
  await assertNoInnerScroll()
  assert.equal(await firstNode.evaluate(el=>el.isConnected),true,'the same character keeps its button')
  if(view==='List View'){
   assert.equal(await peopleCards.count(),13)
   assert.ok(await collection.locator('.lgd-people-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length>=4))
   assert.equal(await controls.getByRole('tab',{selected:true}).evaluate(el=>getComputedStyle(el).boxShadow),'none')
   assert.equal(await collection.locator('.lgd-person-bio:visible').count(),0)
  }
 }
 await win.locator('.lgd-page').evaluate(el=>el.style.width='390px')
 assert.ok(await collection.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await checkWheel(peopleCards.first())
 for(const view of ['List View','Card View']){
  await controls.getByRole('tab',{name:view,exact:true}).click()
  await assertNoInnerScroll()
 }
 await win.locator('.lgd-page').evaluate(el=>el.style.width='')
 await controls.getByRole('tab',{name:'List View',exact:true}).click()
 await controls.getByRole('tab',{name:'List View',exact:true}).press('ArrowRight')
 assert.equal(await controls.getByRole('tab',{name:'Card View'}).getAttribute('aria-selected'),'true')
 await firstNode.dispose()
 await card.screenshot({path:stage+'/people-list.png'})
 await card.locator('.lgd-person-row').first().click()
 await card.getByRole('region',{name:'简介资料'}).waitFor()
 await settleStory(win)
 const nav=card.getByRole('navigation',{name:'人物资料栏目'}),radio=name=>nav.getByRole('radio',{name,exact:true})
 assert.deepEqual(await nav.locator('input').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['人物内在','人物外在','简介','能力','性格'])
 await card.screenshot({path:stage+'/person-detail.png'})
 assert.equal(await card.locator('.lgd-data-entry,.lgd-data-history,.lgd-data-evidence').count(),0)
 assert.doesNotMatch(await card.innerText(),/当前档案 Main|原始记录|修订|人物列表/)
 await assertNoInnerScroll()
 await checkWheel(card.getByRole('group',{name:'一句话简介'}))
 await openStoryPage(win,()=>story.locator('.lgd-module-trigger[data-section=people]').click())
 await change(()=>alphabetical.click())
 await change(()=>controls.getByRole('tab',{name:'List View'}).click())
 assert.equal(await alphabetical.getAttribute('aria-pressed'),'true')
 await collection.getByRole('button',{name:'林澈 · 打开人物资料',exact:true}).click()
 await card.getByRole('region',{name:'简介资料'}).waitFor()
 await settleStory(win)
 for(const label of ['性格','人物外在']){
  await change(()=>radio(label).check())
  assert.ok(await card.locator('.lgd-data-entry').count()>0,label)
 }
 await radio('关系').check()
 assert.match(await card.getByRole('region',{name:'关系资料'}).innerText(),/物品交接/)
 assert.equal(await card.locator('.lgd-relation-note').count(),0)
 assert.equal(await card.locator('.lgd-story-search').count(),0)
 await change(()=>radio('经历').check(),'story-time')
 const events=card.getByRole('region',{name:'相关经历事件'}),entries=events.locator('.lgd-data-entry')
 assert.equal(await entries.count(),1)
 const firstEvent=await entries.innerText()
 const stable=async()=>card.locator('.lgd-dossier-body').evaluate(el=>[...el.children].map(c=>c.getBoundingClientRect().height))
 const heights=await stable()
 assert.ok(Math.abs(heights[0]-heights[1])<1)
 await events.getByRole('button',{name:'下一件'}).click()
 assert.notEqual(await entries.innerText(),firstEvent)
 await events.getByRole('button',{name:'上一件'}).click()
 assert.equal(await entries.innerText(),firstEvent)
 const chapters=events.getByRole('combobox')
 await chapters.selectOption({index:1})
 assert.equal(await entries.count(),1)
 assert.equal(await entries.locator('details,summary').count(),0)
 assert.ok(await entries.locator('.lg-example-fields dt').count()>0)
 assert.deepEqual(await stable(),heights,'full event must not change either panel height')
 await assertNoInnerScroll()
 await chapters.selectOption('all')
 await card.screenshot({path:stage+'/character-experience.png'})
 await change(()=>card.getByRole('button',{name:'事件前后状态',exact:true}).click(),'story-time')
 await change(()=>card.getByLabel('经历参照事件').selectOption('event:injury'),'story-time')
 assert.match(await card.innerText(),/时间条件确定适用/)
 await openStoryPage(win,()=>story.getByRole('button',{name:'Plots',exact:true}).click())
 assert.equal(await card.getByRole('button',{name:'刷新事件'}).count(),0)
 await checkCollectionGestures(win,card)
 await checkMaterialViews(win,card,'plot')
 const eventGrid=card.locator('.lgd-time-panel .lgd-people-grid')
 await card.locator('.lgd-time-panel').evaluate(el=>el.style.maxWidth='810px')
 await win.waitForFunction(()=>document.querySelector('.lgd-time-panel .lgd-people-grid')?.children.length===8)
 assert.equal(await eventGrid.locator('[data-record-id]').count(),8)
 await card.getByRole('navigation',{name:'情节事件分页'}).getByRole('button',{name:'下一页'}).click()
 assert.equal(await eventGrid.locator('[data-record-id]').count(),3)
 await card.screenshot({path:stage+'/plot-events.png'})
 await change(()=>card.getByRole('button',{name:'章节梗概',exact:true}).click())
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),1)
 assert.match(await card.innerText(),/概括/)
 await openStoryPage(win,()=>card.getByRole('button',{name:'具体情节',exact:true}).click())
 await eventGrid.locator('[data-record-id]').first().waitFor()
 await change(()=>card.getByRole('button',{name:'伏笔与线索',exact:true}).click())
 assert.match(await card.innerText(),/父亲真实处境/)
 await change(()=>card.getByRole('button',{name:'节奏与情绪',exact:true}).click())
 assert.doesNotMatch(await card.innerText(),/尚未单独标注/)
 await change(()=>card.getByRole('button',{name:'情绪变化',exact:true}).click())
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),1)
 await openStoryPage(win,()=>story.getByRole('button',{name:'Environment',exact:true}).click())
 assert.deepEqual(await story.locator('.lgd-module-stats dt').allTextContents(),['设定','地点','场景'])
 await checkMaterialViews(win,card,'world')
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),2)
 await change(()=>card.getByRole('button',{name:'揭晓',exact:true}).click())
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),1)
 assert.equal(await story.getByLabel('资料阅读范围').count(),0)
 assert.equal(await story.getByRole('button',{name:'刷新故事资料'}).count(),0)
 await openStoryPage(win,()=>card.locator('.lgd-people-grid [data-record-id]').first().click())
 assert.equal(await card.locator('.lgd-data-entry details').count(),0)
 await card.getByRole('radio',{name:'关联与时序'}).check()
 await card.getByRole('radio',{name:'关联资料'}).check()
 await settleStory(win)
 await openStoryPage(win,()=>card.getByRole('button',{name:'揭晓依据 · 候选',exact:true}).click())
 await card.getByRole('radio',{name:'来源与对象'}).check()
 await settleStory(win)
 assert.match(await card.locator('.lgd-data-entry').innerText(),/相关记录/)
 await openStoryPage(win,()=>card.getByRole('button',{name:'返回上一级',exact:true}).click())
 assert.ok(await card.getByRole('radio',{name:'关联资料'}).isChecked())
 await card.getByRole('radio',{name:'环境概览'}).check()
 await settleStory(win)
 await card.screenshot({path:stage+'/world-detail.png'})
 await change(()=>card.getByRole('button',{name:'未关联',exact:true}).click())
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),1)
 await change(()=>card.getByRole('button',{name:'暗示',exact:true}).click())
 assert.equal(await card.locator('.lgd-people-grid [data-record-id]').count(),0)
 assert.match(await card.innerText(),/没有关联这类揭示记录的设定/)
 await change(()=>card.getByRole('button',{name:'地点',exact:true}).click())
 assert.match(await card.innerText(),/旧码头/)
 await checkCollectionGestures(win,card)
 await change(()=>card.getByRole('button',{name:'情节场景',exact:true}).click())
 assert.match(await card.innerText(),/守灯人收到来信/)
 await card.screenshot({path:stage+'/environment-scenes.png'})
 await win.locator('.lgd-page').evaluate(e=>{e.style.width='390px'})
 assert.ok(await win.locator('.lgd-page').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 assert.ok((await browser.boundingBox()).height<=600)
 await browser.screenshot({path:stage+'/chapter-progress-narrow.png'})
 await win.locator('.lgd-page').evaluate(e=>{e.style.width=''})
 await win.evaluate(()=>document.body.setAttribute('data-ds-dark-theme','dark'))
 await aligned()
 await win.locator('.lgd-main-columns').screenshot({path:stage+'/book-layout-dark.png'})
 assert.deepEqual(errors,[])
 writeFileSync(stage+'/layout-verification.json',JSON.stringify({synthetic:true,entry:'LiteraryGiant App',chapters:37,pageSizes:[10,10,10,7],geometry,colors,
  checks:['single story panel','book navigation','author documents','person drilldown','analysis filters','revelation evidence and unknowns','event pagination','native icons','sage accent','heading size','pagination','search reset','chart navigation','expanded details alignment','left height changes','theme accent','importance sorting','role evidence','reference sorting','existing timeline','390px','dark'],pageErrors:errors,modelCalls:0},null,2))
 console.log('PASS: book sections, scoped drilldown, evidence, native icons/sage color, 37-chapter pagination, aligned columns, narrow/dark')
}catch(error){if(win)await win.screenshot({path:stage+'/layout-failure.png'}).catch(()=>{});throw error}
finally{await app.close()}

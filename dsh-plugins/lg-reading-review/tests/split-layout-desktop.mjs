import assert from 'node:assert/strict'
import {resolve} from 'node:path'

const {_electron} = await import(process.env.LG_PLAYWRIGHT_MODULE)
const root = resolve(process.env.LG_PAGES_TEST_ROOT)
assert.ok(root.includes('/LitIsLand/lg-pages-'), 'Requires an isolated two-book workspace with Literary References')
const app = await _electron.launch({executablePath:'/Applications/LiteraryGiant.app/Contents/MacOS/LiteraryGiant',
  args:['--user-data-dir='+root+'/userData'],env:{...process.env,DSH_HOME:root+'/home'}})
const page = await app.firstWindow()
page.setDefaultTimeout(12000)
const button = name => page.getByRole('button',{name,exact:true})
const menu = name => page.getByRole('menuitem',{name,exact:true})
const reader = page.locator('.lgrv:visible'), library = page.locator('.lgl-reference:visible')
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
async function split(target) {
  await button(target).click({button:'right'})
  await menu('打开方式').hover()
  await menu('分栏打开').click()
}
async function readerBounds() {
  return reader.evaluate(el=>{
    const rect=node=>{
      const {left,right,top,bottom,width,height}=node.getBoundingClientRect()
      return {left,right,top,bottom,width,height}
    }
    return {pane:rect(el),paper:rect(el.querySelector('.lgrv-paper')),review:rect(el.querySelector('.lgrv-notes')),
      grid:rect(el.querySelector('.lgrv-grid')),contents:rect(el.querySelector('.lgrv-contents'))}
  })
}
async function moveDivider(dx) {
  const d=await page.locator('[data-lg-pages] [data-dockkit-divider]').evaluate(el=>el.getBoundingClientRect().toJSON())
  const x=d.x+d.width/2,y=d.y+d.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  try {await page.mouse.move(x+dx,y,{steps:12})} finally {await page.mouse.up()}
}
async function noOverflow() {
  for (const panel of [reader,library]) {
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.parentElement.scrollWidth<=el.parentElement.clientWidth+1))
  }
}
try {
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1614,996))
  await button('Reading Review').click()
  await reader.locator('.lgrv-prose p').first().waitFor()
  const refs='Literary References'
  if(!await button(refs).isVisible()){
    await button('更多').click()
    await menu(refs).hover()
    await menu('将'+refs+'固定到侧边栏').click()
  }
  await split(refs)
  await library.getByRole('heading',{name:'文学参考库',exact:true}).waitFor()
  await noOverflow()
  await library.getByRole('button',{name:'作品检索与分析卡',exact:true}).click()
  await library.getByRole('heading',{name:'作品资料检索',exact:true}).waitFor()
  await page.waitForFunction(()=>document.querySelector('.lgrv').clientWidth<760)
  let b=await readerBounds()
  console.log('Equal split',JSON.stringify(b))
  assert.ok(b.pane.width>600 && b.pane.width<700)
  assert.ok(b.review.left>=b.paper.right && Math.abs(b.paper.top-b.review.top)<=1)
  assert.ok(b.pane.bottom-b.review.bottom<=16 && b.paper.height>b.grid.height*.6)
  const divider=reader.getByRole('separator',{name:'Review width'})
  const handle=await divider.boundingBox()
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2)
  await page.waitForFunction(()=>{
    const el=document.querySelector('.lg-elastic-handle'),svg=el.querySelector('svg')
    const stroke=Number(svg.querySelector('path:last-child').getAttribute('stroke-width'))
    const paintedWidth=new DOMMatrix(getComputedStyle(svg).transform).a*stroke
    return paintedWidth>2 && paintedWidth<=3 && el.getBoundingClientRect().width>=16
  })
  await page.mouse.down()
  await page.mouse.move(handle.x-65,handle.y+30,{steps:6})
  await page.mouse.up()
  const resized=await readerBounds()
  assert.ok(resized.review.width>b.review.width+50)
  assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('lg.reading.split'))<.66))
  await divider.press('Escape')
  await page.waitForFunction(()=>document.querySelector('.lg-elastic-handle').getAttribute('aria-valuenow')==='34.0')
  await noOverflow()
  const scroll=reader.locator('.lgrv-scroll-paper')
  await scroll.evaluate(e=>{e.scrollTop=140})
  assert.ok(await scroll.evaluate(e=>e.scrollTop>0))
  await page.waitForFunction(()=>parseInt(document.querySelector('[aria-label="Chapter progress"]').textContent)>0)
  await reader.getByRole('button',{name:'Find in manuscript'}).click()
  await reader.getByRole('searchbox',{name:'Search manuscript text'}).fill('守灯人')
  await reader.locator('.lgrv-find-results button').last().click()
  assert.ok(await scroll.evaluate(e=>e.scrollTop>250))
  await reader.getByRole('button',{name:'Return to reading position'}).click()
  assert.ok(await scroll.evaluate(e=>Math.abs(e.scrollTop-140)<2))

  await reader.getByRole('button',{name:'Expand',exact:true}).click()
  assert.ok(await reader.getByLabel('Filter chapters').isVisible())
  assert.ok((await readerBounds()).paper.height>180)
  await reader.getByRole('button',{name:'Collapse',exact:true}).click()
  await button('Hide review').click()
  assert.ok(await reader.locator('.lgrv-paper').evaluate(p=>p.clientWidth>=p.parentElement.clientWidth-2))
  await button('Show review').click()
  await scroll.evaluate(e=>{e.scrollTop=0})

  await reader.getByRole('button',{name:'Expand notes',exact:true}).click()
  const messages=['保留钟声与“一刻钟”的呼应。','蓝布邮袋可以在返航时再出现。','开头的煤油灯与结尾点灯呼应。','留意结尾的停顿。']
  for (const [index,note] of messages.entries()) {
    await reader.getByRole('button',{name:'Annotate chapter'}).click()
    await reader.getByRole('textbox',{name:'Note',exact:true}).fill(note)
    await reader.getByRole('button',{name:'Save note',exact:true}).click()
    await reader.locator('.lgrv-card p').filter({hasText:note}).waitFor()
    await reader.getByRole('button',{name:'Collapse notes',exact:true}).click()
    const preview=reader.getByRole('button',{name:'Expand notes',exact:true})
    await preview.waitFor()
    const layers=await reader.locator('[data-group=notes] .lgrv-stack-back').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().bottom))
    assert.equal(layers.length,Math.min(index,2))
    assert.ok(layers.every((edge,i)=>i===0 || layers[i-1]-edge===8))
    if(index+1<messages.length)await preview.click()
  }
  const fold=reader.getByRole('button',{name:'Collapse notes',exact:true})
  if(await fold.isVisible())await fold.click()
  await reader.getByRole('button',{name:'Expand notes',exact:true}).waitFor()
  const suggestionCover=reader.getByRole('button',{name:'Expand suggestions',exact:true})
  const front=reader.locator('[data-group=notes] > [data-front]')
  const firstNode=await front.elementHandle()
  const firstBox=await front.boundingBox()
  const coverPosition=await suggestionCover.boundingBox()
  assert.equal(await reader.locator('[data-group=notes] .lgrv-stack-back').count(),2)
  await page.screenshot({path:root+'/reading-and-references.png',animations:'disabled'})
  await reader.getByRole('button',{name:'Expand notes',exact:true}).click()
  assert.ok(await reader.getByRole('button',{name:'Expand suggestions',exact:true}).isVisible())
  await reader.locator('.lgrv-card:visible').last().waitFor()
  assert.equal(await reader.locator('.lgrv-card:visible').count(),messages.length)
  await reader.locator('.lgrv-notes-body[data-phase=idle]').waitFor()
  assert.equal(await front.evaluate((el,original)=>el===original,firstNode),true)
  assert.ok(Math.abs((await front.boundingBox()).y-firstBox.y)<1)
  assert.ok((await suggestionCover.boundingBox()).y>coverPosition.y+60)
  const gaps=await reader.locator('.lgrv-stacks').evaluate(el=>{
    const boxes=[...el.querySelectorAll('[data-group=notes] > .lgrv-card,[data-group=suggestions]')].map(n=>n.getBoundingClientRect())
    return boxes.slice(1).map((b,i)=>b.top-boxes[i].bottom)
  })
  assert.ok(gaps.every(gap=>gap===8),JSON.stringify(gaps))

  await moveDivider(270)
  await page.waitForFunction(()=>document.querySelector('.lgrv').clientWidth>850)
  await noOverflow()
  b=await readerBounds()
  assert.ok(b.review.left>=b.paper.right)
  assert.ok(b.pane.bottom-b.paper.bottom<=18)
  const longBook=library.getByRole('combobox',{name:'作品'})
  await longBook.selectOption({label:await longBook.locator('option').filter({hasText:'北境港口'}).textContent()})
  await noOverflow()
  await library.getByRole('searchbox',{name:'检索词'}).fill('海港')
  await library.getByRole('button',{name:'检索资料',exact:true}).click()
  await library.getByText(/没有找到匹配资料/).waitFor()
  await page.locator('[data-dockkit-column="1"]:visible').getByRole('button',{name:'关闭当前栏',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('[data-lg-page]').length===1)
  b=await readerBounds()
  assert.ok(b.contents.right<=b.paper.left && b.paper.right<=b.review.left)
  await reader.getByRole('button',{name:'Collapse Table of Contents',exact:true}).click()
  assert.ok(!await reader.getByLabel('Filter chapters').isVisible())
  assert.ok((await readerBounds()).paper.width>b.paper.width)
  await reader.getByRole('button',{name:'Expand Table of Contents',exact:true}).click()
  await reader.getByLabel('Filter chapters').waitFor()
  await button(refs).click()
  await library.getByRole('heading',{name:'文学参考库',exact:true}).waitFor()
  await split('Reading Review')
  await reader.locator('.lgrv-prose p').first().waitFor()
  await moveDivider(265)
  await page.waitForFunction(()=>document.querySelector('.lgrv').clientWidth<460)
  b=await readerBounds()
  assert.ok(b.pane.left>(await library.boundingBox()).x)
  assert.ok(b.review.top>=b.paper.bottom && Math.abs(b.grid.width-b.paper.width)<1)
  await noOverflow()
  const summaries=reader.getByRole('button',{name:'Expand notes',exact:true})
  const narrowCoverPosition=await suggestionCover.boundingBox()
  await summaries.click()
  assert.equal(await reader.locator('.lgrv-card:visible').count(),messages.length)
  await reader.locator('.lgrv-notes-body[data-phase=idle]').waitFor()
  assert.ok((await suggestionCover.boundingBox()).y>narrowCoverPosition.y+60)
  await reader.getByRole('button',{name:'Collapse notes',exact:true}).click()
  assert.deepEqual(errors,[])
  console.log('PASS native reader and references split, selection controls, note stacks, resize and return to one pane')
} catch(error) {
  await page.screenshot({path:root+'/split-failure.png'}).catch(()=>{})
  throw error
} finally {await app.close()}

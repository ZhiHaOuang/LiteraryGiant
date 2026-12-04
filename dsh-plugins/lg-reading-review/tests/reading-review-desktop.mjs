import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {checkNavigation, checkStickers, openSavedNote, saveNewNote, selectBook, selectEdition, selectPassage} from './reading-interactions.mjs'
import {checkReadingTools} from './reading-tools-desktop.mjs'
import {checkPassageHighlights} from './passage-highlights-desktop.mjs'
const {_electron} = await import(process.env.LG_PLAYWRIGHT_MODULE)
const root = process.env.LG_READING_REVIEW_ROOT
assert.ok(root && resolve(root).includes('/LitIsLand/lg-reading-review-'), 'Requires an isolated home and synthetic book')
const app = await _electron.launch({executablePath:'/Applications/LiteraryGiant.app/Contents/MacOS/LiteraryGiant',
  args:['--user-data-dir='+root+'/userData'],env:{...process.env,DSH_HOME:root+'/home'}})
const page = await app.firstWindow()
page.setDefaultTimeout(12000)
const button = name => page.getByRole('button',{name,exact:true})
const ui = page.locator('.lgrv:visible')
const group = name => ui.getByRole('group',{name,exact:true})
async function setting(name,label) {
  if(name==='Book') return selectBook(page,ui,label)
  if(name==='Version') {
    await selectEdition(page,ui,label)
    await group(name).locator('[aria-pressed=true]').and(group(name).getByTitle(label,{exact:true})).waitFor()
    return
  }
  if(!await group(name).isVisible())await ui.getByRole('button',{name:'More reading settings'}).click()
  const spin=group(name).getByRole('spinbutton')
  const value=({Kai:2,Relaxed:1.2,None:0})[label] ?? parseFloat(label)
  const step=name==='Line height' || name==='Paragraph spacing' ? .05 : 1
  const change=Math.round((value-Number(await spin.getAttribute('aria-valuenow')))/step)
  for(let i=0;i<Math.abs(change);i++) await spin.press(change>0?'ArrowUp':'ArrowDown')
  assert.equal(Number(await spin.getAttribute('aria-valuenow')),value)
}
async function paneWidth(width) {
  await ui.evaluate(async (e,width) => {
    e.style.maxWidth = width ? width + 'px' : ''
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  },width)
}
async function checkLayout(width) {
  // A split pane can be far narrower than its desktop window.
  await paneWidth(width)
  const bounds = await ui.evaluate(e => {
    const rect = node => {
      const {top,bottom,left,right} = node.getBoundingClientRect()
      return {top,bottom,left,right}
    }
    return {
      paneWidth:e.clientWidth, overflows:[e,...e.querySelectorAll('.lgrv-setting, .lgrv-options, .lgrv-panel')]
        .filter(node=>node.scrollWidth > node.clientWidth + 1).map(n=>[n.getAttribute('aria-label') || n.className,n.clientWidth,n.scrollWidth]),
      settings:rect(e.querySelector(".lgrv-tool-settings")), row:rect(e.querySelector(".lgrv-typography")),
      controls:[...e.querySelectorAll('.lgrv-typography > .lgrv-setting')].map(rect),
      sources:[...e.querySelectorAll('.lgrv-sources > .lgrv-setting')].filter(n=>n.offsetWidth).map(rect),
      shelf:rect(e.querySelector('.lgrv-sources')),
      chapter:(()=>{
        const group=e.querySelector('.lgrv-chapter-nav')
        if(!group.offsetWidth)return null
        const track=group.querySelector('.lgrv-options'),title=group.querySelector('.lgrv-current-title')
        const range=document.createRange();range.selectNodeContents(title)
        const prev=rect(track.querySelector("button")),next=rect(track.lastElementChild)
        return {leadingGap:rect(title).left-prev.right,titleGap:next.left-Math.min(rect(range).right,rect(title).right),titleWidth:title.offsetWidth,
          fits:prev.left>=rect(track).left && next.right<=rect(track).right && prev.right<=rect(title).left}
      })(),
      positionInToolbar:!!e.querySelector('.lgrv-position-toolbar').offsetWidth,
      insets:[...e.querySelectorAll('.lgrv-sources > .lgrv-setting, .lgrv-typography .lgrv-setting, .lgrv-tool-settings')]
        .map(n=>{const s=getComputedStyle(n);return [s.paddingBlock,s.paddingInline]}),
      visibleUnits:e.querySelectorAll('.lgrv-typography .lgrv-setting-label small').length,
      groups:[...e.querySelectorAll('.lgrv-counter')].map(track=>{
        const children=[...track.children].map(rect)
        const label=rect(track.previousElementSibling)
        if(Math.abs((label.top+label.bottom)-(rect(track).top+rect(track).bottom))>2 || label.right>rect(track).left+1 || children[1].right-children[1].left<35)return false
        return children.every(child=>child.top===children[0].top && child.left>=rect(track).left && child.right<=rect(track).right+.5)
      }),
      panels:[...e.querySelectorAll('.lgrv-grid .lgrv-panel')].map(rect),
    }
  })
  assert.equal(bounds.paneWidth,width)
  assert.deepEqual(bounds.overflows,[],'Overflow at '+width+': '+JSON.stringify(bounds.overflows))
  const [contents,prose,review] = bounds.panels
  assert.ok(bounds.controls.every((c,i,a)=>c.top===a[0].top && (!i || c.left>=a[i-1].right)))
  const expectedGap=width>540?6:4
  assert.ok(Math.abs(bounds.row.top-bounds.sources[0].bottom-expectedGap)<1)
  assert.ok(bounds.controls.every((c,i,a)=>!i || Math.abs(c.left-a[i-1].right-expectedGap)<1))
  if (width>540) {
    const gap=bounds.settings.left-bounds.row.right
    assert.ok(Math.abs(gap-expectedGap)<1 && bounds.controls.every(c=>c.right<=bounds.row.right+.5),'Typography overlaps review at '+width)
    assert.ok(Math.abs((bounds.row.top-bounds.sources[0].bottom)-gap)<1,'Source row gap at '+width)
    assert.ok(Math.abs((contents.top-bounds.row.bottom)-gap)<1,'Paper row gap at '+width)
    assert.ok(Math.abs(bounds.settings.left-review.left)<1 && Math.abs(bounds.settings.right-review.right)<1)
  }
  if([320,541,966].includes(width)){
    const whole=ui.getByRole('button',{name:'Whole book',exact:true})
    const trigger=width<=400?ui.getByRole('button',{name:'Find in manuscript',exact:true}):whole
    if(width<=400)await trigger.click()
    await whole.click()
    const search=ui.getByRole('search',{name:'Manuscript search'})
    const popup=await search.boundingBox()
    assert.ok(popup.x>=bounds.shelf.left-1 && popup.x+popup.width<=bounds.shelf.right+1,'Search popover at '+width)
    await search.getByRole('searchbox').press('Escape')
    assert.equal(await trigger.evaluate(button=>button===document.activeElement),true)
  }
  assert.equal(bounds.visibleUnits,0)
  assert.ok(bounds.insets.every(([block,inline])=>block==='7px' && inline==='9px'),'Card padding at '+width)
  assert.ok(bounds.sources.every((card,i,a)=>card.top===a[0].top && card.bottom===a[0].bottom && (!i || Math.abs(card.left-a[i-1].right-expectedGap)<1)),'Top row at '+width)
  if(bounds.chapter) assert.ok(bounds.chapter.fits && bounds.chapter.leadingGap>=0 && bounds.chapter.leadingGap<=4 && bounds.chapter.titleGap>=0 && bounds.chapter.titleGap<=4,
    'Chapter arrows at '+width+': '+JSON.stringify(bounds.chapter))
  assert.equal(bounds.positionInToolbar,width>780)
  assert.equal(await ui.getByRole('slider',{name:'Position in chapter'}).count(),1)
  if(bounds.positionInToolbar || width<=540) assert.ok(Math.abs(bounds.shelf.right-bounds.sources.at(-1).right)<1,'Unused space at '+width)
  assert.ok(bounds.groups.length>=1 && bounds.groups.every(Boolean),'Inline controls must fit at '+width)
  if (width > 940) assert.ok(contents.right <= prose.left && prose.right <= review.left && contents.top === review.top)
  else if (width > 540) assert.ok(contents.bottom <= prose.top && prose.right <= review.left && prose.top === review.top)
  else assert.ok(contents.bottom <= prose.top && prose.bottom <= review.top && Math.abs(prose.right-review.right)<1)

}
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
try {
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1614,940))
  await page.locator('body').waitFor()
  await page.getByRole('button',{name:/^(Continue|继续|Reading Review|Open sidebar)$/}).first().waitFor()
  const intro=page.getByRole('button',{name:/^(Continue|继续)$/})
  if(await intro.isVisible()) await intro.click()
  const dialog=page.getByRole('dialog')
  if(await dialog.getByRole('button',{name:/^(Close|关闭)$/}).first().isVisible()) await dialog.getByRole('button',{name:/^(Close|关闭)$/}).first().click()
  if(!await button('Reading Review').first().isVisible() && await button('Open sidebar').isVisible()) await button('Open sidebar').click()
  await button('Reading Review').first().click()
  await ui.locator('.lgrv-prose p').first().waitFor()
  await ui.getByRole('region',{name:'Table of Contents',exact:true}).getByRole('heading',{name:/^Table of Contents/}).waitFor()
  const title = page.locator('[data-lg-page-title]:visible')
  assert.equal(await title.textContent(),'Reading Review')
  const book = group('Book').getByRole('button',{name:/潮汐来信/,pressed:true})
  await book.waitFor()
  const originalName = await book.textContent()
  await checkReadingTools(page,ui,root)
  async function renameFixture(name) {
    await page.evaluate(async ({root,name}) => {
      const send = async input => {
        const response = await fetch('api/lg/books',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})
        const result = await response.json()
        if (!result.ok) throw Error(result.error)
        return result.value
      }
      const path = JSON.parse(localStorage.getItem('lg.reading.book'))
      if (!path.startsWith(root + '/')) throw Error('Only the isolated book may be renamed')
      const current = (await send({action:'list'})).find(item=>item.path===path)
      await send({action:'rename',path,projectId:current.id,expectedName:current.name,name})
      window.dispatchEvent(new Event('lg-books-changed'))
    },{root:resolve(root),name})
    await group('Book').getByRole('button',{name,exact:true,pressed:true}).waitFor()
  }
  try {
    await renameFixture('灯塔来信')
    assert.equal(await title.textContent(),'Reading Review')
  } finally { await renameFixture(originalName) }
  const settings = ui.getByRole('region',{name:'Reading settings'})
  assert.equal(await settings.getByRole('group').count(),5)
  assert.equal(await settings.getByRole('spinbutton').count(),5)
  assert.equal(await button('Annotate selection').count(),0)
  assert.equal(await button('Next ›').count(),0)
  assert.equal(await group('Version').locator('[aria-pressed]').count(),2)
  await checkLayout(1272)
  const topRow=await ui.locator('.lgrv-sources').boundingBox(), typeRow=await ui.locator('.lgrv-typography').boundingBox()
  await page.screenshot({path:root+'/reading-toolbar.png',clip:{x:topRow.x,y:topRow.y,width:topRow.width,height:typeRow.y+typeRow.height-topRow.y}})
  await checkLayout(1160)
  const compactBook=await group('Book').boundingBox()
  assert.ok(compactBook.width<230)
  await checkLayout(966)
  await settings.screenshot({path:root+'/toolbar-966.png',animations:'disabled'})
  for(const width of [1201,1121,1041,1025,941,921,841,781,780,730,680,601,590,541,530,390,360,320]) await checkLayout(width)
  const titleInToolbar=ui.locator('.lgrv-current-title')
  const shortTitle=await titleInToolbar.textContent()
  try {
    // Exercise text truncation independently of the descriptions in the synthetic book.
    await titleInToolbar.evaluate(el=>el.textContent='沿着海岸向北行进的旅人'.repeat(8))
    for(const width of [1272,941,781,541]){
      await checkLayout(width)
      assert.ok(await titleInToolbar.evaluate(el=>el.scrollWidth>el.clientWidth))
    }
  } finally {
    await titleInToolbar.evaluate((el,title)=>el.textContent=title,shortTitle)
    await paneWidth(320)
  }
  const moreReading=settings.getByRole('button',{name:'More reading settings'})
  await moreReading.click()
  assert.equal(await settings.getByRole('spinbutton').count(),5)
  await settings.getByRole('spinbutton',{name:'Text width'}).press('Escape')
  assert.equal(await moreReading.getAttribute('aria-expanded'),'false')
  const spin=group('Font size').getByRole('spinbutton')
  const plus=group('Font size').getByRole('button',{name:'Increase font size'})
  await plus.click()
  assert.equal(await spin.getAttribute('aria-valuenow'),'19')
  await plus.hover()
  await page.mouse.down()
  try { await page.waitForFunction(()=>Number(document.querySelector('[role=spinbutton][aria-label="Font size"]').getAttribute('aria-valuenow'))>=22) }
  finally { await page.mouse.up() }
  await setting('Font size','18 px')
  await page.emulateMedia({reducedMotion:'reduce'})
  const box=await spin.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2-28,{steps:6})
  await page.mouse.up()
  assert.equal(await spin.getAttribute('aria-valuenow'),'21')
  await spin.press('Home')
  assert.equal(await spin.getAttribute('aria-valuenow'),'10')
  await spin.press('End')
  assert.equal(await spin.getAttribute('aria-valuenow'),'64')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await setting('Font size','18 px')
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('lg.reading.type')).size),18)
  await button('Hide review').click()
  await paneWidth(1160)
  await button('Show review').click()
  await checkLayout(360)
  const longTitle='灯塔来信 · 冬季观测站写给远方船只的来信合集'
  try {
    await renameFixture(longTitle)
    await checkLayout(360)
    const currentBook=group('Book').getByRole('button',{name:longTitle,pressed:true})
    assert.ok(await currentBook.locator('span').evaluate(b=>b.scrollWidth>b.clientWidth))
    await setting('Book','雪落山庄')
    await setting('Book',longTitle)
    await setting('Version','Candidate')
    await setting('Version','Current manuscript')
    assert.equal(await group('Version').getByRole('button',{name:'History',pressed:true}).innerText(),'History')
  } finally { await renameFixture(originalName) }
  await settings.screenshot({path:root+'/toolbar-360.png',animations:'disabled'})
  await checkLayout(1160)
  await paneWidth(null)
  await checkNavigation(page,ui)
  await setting('Line height','2.2×')
  await setting('Paragraph spacing','Relaxed')
  await setting('Font size','22 px')
  await setting('Font','Kai')
  const metrics=await ui.locator('.lgrv-prose p').first().evaluate(e=>[getComputedStyle(e).fontSize,parseFloat(getComputedStyle(e).lineHeight),parseFloat(getComputedStyle(e).marginBottom)])
  assert.equal(metrics[0],'22px');assert.ok(metrics[1]>48 && metrics[2]>26)
  assert.match(await ui.locator('.lgrv-prose').evaluate(e=>getComputedStyle(e).fontFamily),/Kaiti/i)
  assert.equal(await group('Font').getByRole('spinbutton').evaluate(e=>getComputedStyle(e).borderRadius),'3px')
  assert.equal(await ui.locator('.lgrv-panel').first().evaluate(e=>getComputedStyle(e).borderRadius),'6px')
  assert.equal(await button('Edit text').evaluate(e=>getComputedStyle(e).borderRadius),'4px')
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('lg.reading.type'))),{font:'kai',size:22,line:2.2,gap:1.2,width:38})
  const original = await ui.locator('.lgrv-prose p').allTextContents()
  await selectPassage(ui,0,2,1,3)
  const note=ui.getByRole('textbox',{name:'Note'})
  const message='两段之间的停顿很好。可以保留钟声，再交代她为何推窗。'
  await note.fill(message)
  await page.evaluate(()=>getSelection().removeAllRanges())
  await ui.locator('.lgrv-highlights [data-tone=selection]').first().waitFor()
  await selectPassage(ui,0,3,1,4)
  const expected=original[0].slice(3)+'\n\n'+original[1].slice(0,4)
  await page.waitForFunction(q=>document.querySelector('.lgrv-draft blockquote')?.textContent===q,expected)
  assert.equal(await note.inputValue(),message)
  assert.ok(await book.isEnabled())
  assert.ok(await group('Version').getByRole('button').first().isEnabled())
  assert.ok(await group('Font').getByRole('button').first().isEnabled())
  assert.equal(await ui.locator('.lgrv-list button').nth(1).isEnabled(),true)
  await ui.locator('.lgrv-list button').nth(1).click()
  await ui.getByRole('heading',{name:'第二章 潮汐来信'}).waitFor()
  await ui.locator('.lgrv-list button').first().click()
  await note.waitFor()
  assert.equal(await note.inputValue(),message)
  const card=await saveNewNote(page,ui)
  assert.match(await card.locator('blockquote').textContent(),/\n\n/)
  await ui.locator('.lgrv-highlights [data-tone=active]').first().waitFor()
  const savedColor=await ui.locator('.lgrv-highlights [data-tone=active]').first().evaluate(e=>getComputedStyle(e).backgroundColor)
  const channels=savedColor.match(/\d+/g)
  assert.ok(channels?.length===3 && channels.every(channel=>channel===channels[0]),savedColor)
  await checkStickers(page,ui,card,original)
  await checkPassageHighlights(page,ui,setting,root)
  await checkLayout(360)
  await paneWidth(null)
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal(await ui.locator('mark').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await card.getByRole('button',{name:'Edit'}).click()
  await note.fill(message+'（已复看）')
  await button('Save note').click()
  await card.getByRole('button',{name:'Resolve'}).click()
  await card.getByText('Resolved',{exact:true}).waitFor()
  const filter=group('Show notes')
  await filter.getByRole('button',{name:'Open',exact:true}).click()
  assert.equal(await card.isVisible(),false)
  await filter.getByRole('button',{name:'Resolved',exact:true}).click()
  await card.waitFor()
  assert.equal(await ui.locator('[data-note]:visible').count(),1)
  await filter.getByRole('button',{name:'All notes',exact:true}).click()
  await setting('Version','Candidate')
  assert.equal(await title.textContent(),'Reading Review')
  await ui.getByRole('button',{name:'Expand notes',exact:true}).click()
  await ui.getByRole('region',{name:'Notes settings'}).waitFor()
  assert.equal(await ui.locator('mark').count(),0)
  await setting('Version','Current manuscript')
  await openSavedNote(ui,card)
  await ui.locator('.lgrv-list button').nth(1).click()
  await ui.getByRole('heading',{name:'第二章 潮汐来信'}).waitFor()
  await ui.locator('.lgrv-list button').first().click()
  await openSavedNote(ui,card)
  await card.getByRole('button',{name:'Locate',exact:true}).click()
  assert.ok(await ui.locator('mark.active').count()>=2)
  await page.screenshot({path:root+'/desktop-wide.png',animations:'disabled'})
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(660,840))
  await ui.getByRole('button',{name:'Expand',exact:true}).click()
  await ui.getByLabel('Filter chapters').fill('第二章')
  assert.equal(await ui.locator('.lgrv-list button').count(),1)
  assert.ok(await ui.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  await page.screenshot({path:root+'/desktop-narrow.png',animations:'disabled'})
  await setting('Version','Candidate')
  await ui.getByText('候选文本不能计入正式正文',{exact:true}).waitFor()
  await button('Edit text').click()
  const middle=ui.getByLabel('Edit manuscript',{exact:true})
  await middle.fill(['只保存为Candidate的合成修订。',...original.slice(1,-1),'返航钟声再一次响起。'].join('\n\n'))
  await ui.getByLabel('Reason for this edit').fill('验证中栏改稿与原文版本隔离')
  await button('Preview candidate').click()
  assert.equal(await middle.getAttribute('readonly'),'')
  await button('Confirm save').click()
  await ui.locator('.lgrv-prose').getByText('只保存为Candidate的合成修订。',{exact:true}).waitFor()
  await setting('Version','Current manuscript')
  await openSavedNote(ui,card)
  assert.match(await ui.locator('.lgrv-prose').textContent(),/守灯人合上信/)
  assert.equal(await ui.getByRole('region',{name:'Version comparison'}).count(),0)
  // The smallest pane can show both the history menu and a search-return action.
  await paneWidth(320)
  await ui.getByRole('button',{name:'Find in manuscript',exact:true}).click()
  await ui.getByRole('searchbox',{name:'Search manuscript text'}).fill('煤油灯')
  await ui.locator('.lgrv-find-results button').first().click()
  await ui.getByRole('button',{name:'Return to reading position'}).waitFor()
  await checkLayout(320)
  await ui.getByRole('button',{name:'Return to reading position'}).click()
  await paneWidth(null)
  await setting('Version','Candidate')
  await ui.getByText('候选文本不能计入正式正文',{exact:true}).waitFor()
  await button('Edit text').click()
  await button('Back to reading').click()
  await ui.getByText('候选文本不能计入正式正文',{exact:true}).waitFor()
  await setting('Version','Current manuscript')
  await openSavedNote(ui,card)
  const lightPaper = await ui.locator('.lgrv-paper').evaluate(e=>getComputedStyle(e).backgroundColor)
  await app.evaluate(({nativeTheme})=>{nativeTheme.themeSource='dark'})
  await page.emulateMedia({colorScheme:'dark'})
  await page.waitForFunction(light => getComputedStyle(document.querySelector('.lgrv-paper')).backgroundColor !== light,lightPaper)
  const selectedFont=group('Font').getByRole('spinbutton')
  const [chipColor,trackColor]=await selectedFont.evaluate(b=>[b,b.parentElement].map(e=>getComputedStyle(e).backgroundColor))
  assert.notEqual(chipColor,trackColor)
  await page.screenshot({path:root+'/desktop-dark.png'})
  assert.deepEqual(errors,[])
  console.log('PASS desktop • stable navigation, response races and retry, paired stickers, overlapping selections, keyboard links, three layouts, dark theme and candidate editing')
} catch(error) {
  await page.screenshot({path:root+'/desktop-failure.png'}).catch(()=>{})
  console.error((await page.locator('body').innerText()).slice(0,1300))
  throw error
} finally {await app.close()}

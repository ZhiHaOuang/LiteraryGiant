import assert from 'node:assert/strict'
import {peopleLayout} from '../src/story-sections-data.js'

// Exercise the Electron input path: macOS trackpad wheel bursts, touch drag and mouse click.
export async function checkCollectionGestures(win,card){
 const page=win.locator('.lgd-book-page'),grid=card.locator('.lgd-people-grid:visible')
 const pager=card.locator('.lgd-pager:visible').first()
 const before=await page.evaluate(el=>el.style.width)
 const cdp=await win.context().newCDPSession(win)
 try{
  await page.evaluate(el=>el.style.width='370px')
  await pager.getByRole('button',{name:'下一页'}).waitFor()
  const width=await grid.evaluate(el=>el.clientWidth),size=peopleLayout(width,'card').pageSize
  // Resizing first moves the existing cards, then commits the new page size after it settles.
  await win.waitForFunction(expected=>{
   const section=document.querySelector('.lgd-story-detail'),grid=section?.querySelector('.lgd-people-grid'),pager=section?.querySelector('.lgd-pager')
   const numbers=pager?.querySelector('span')?.textContent.match(/\d+/g)?.map(Number)
   return numbers?.[0]===1&&numbers[1]===Math.ceil(numbers[2]/expected)&&grid?.childElementCount===expected
    &&!section.querySelector('[aria-busy=true]')&&!pager.lastElementChild.disabled
  },size)
  await grid.locator('button').first().click({trial:true})
  const first=()=>grid.locator('button').first().getAttribute('data-record-id')
  const id=await first(),box=await grid.locator('button').first().boundingBox()
  const point={x:box.x+box.width/2,y:box.y+box.height/2}
  assert.ok(await grid.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),point),'pointer is inside the settled card grid')
  const track=card.locator('.lgd-swipe-track:visible')
  const atRest=()=>track.evaluate(el=>new Promise(resolve=>{
   const done=()=>getComputedStyle(el).transform==='none'?resolve():requestAnimationFrame(done);done()
  }))
  const reduced=await win.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.dataset.dshClaudeMotion==='reduced')
  await win.mouse.move(point.x,point.y)
  await win.mouse.down()
  await win.mouse.move(point.x-22,point.y,{steps:3})
  if(!reduced)assert.ok(await track.evaluate(async el=>{
   await new Promise(requestAnimationFrame)
   return new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 < -5
  }),'cards must follow the pointer before release')
  await win.mouse.up()
  await atRest()
  assert.equal(await first(),id,'short drag returns to the same page')
  // Keep the request pending beyond the old 150 ms rollback. The released
  // track should hold its displacement until the new page can replace it.
  const gate=await grid.evaluate(el=>Boolean(el.closest('.lgd-story-browser')))&&await win.evaluateHandle(()=>{
   const fetch=window.fetch,hold=Promise.withResolvers()
   window.fetch=async(url,init)=>{
    const response=await fetch(url,init)
    if(String(url).includes('api/lg/books')&&typeof init?.body==='string'){
     const request=JSON.parse(init.body)
     if(request.action==='story-data'&&request.options.offset>0)await hold.promise
    }
    return response
   }
   return ()=>{window.fetch=fetch;hold.resolve()}
  })
  try{
   for(const dx of [22,32,44,64,30,10])await win.mouse.wheel(dx,0)
   if(gate){
    await card.locator('.lgd-story-browser[aria-busy=true]').waitFor()
    const sample=()=>track.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41)
    const released=await sample()
    await win.waitForTimeout(360)
    if(!reduced)assert.ok(released<-5&&Math.abs(await sample()-released)<1,'slow reads must not reverse a swipe')
    assert.equal(await first(),id)
   }
  }finally{if(gate){await gate.evaluate(open=>open());await gate.dispose()}}
  await pager.getByText(/^2 \/ /).waitFor()
  assert.notEqual(await first(),id)
  await atRest()
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3})
  const target=grid.locator('button').first()
  await target.scrollIntoViewIfNeeded()
  const b=await target.boundingBox(),x=b.x+18,y=b.y+b.height/2
  const touch=(type,dx)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y}]})
  await touch('touchStart',0)
  for(const dx of [12,25,44,68,88])await touch('touchMove',dx)
  await touch('touchEnd',88)
  await pager.getByText(/^1 \/ /).waitFor()
  assert.equal(await first(),id,'swiping a card keeps the gallery open')
  await atRest()
  const edge=await grid.locator('button').first().boundingBox()
  await win.mouse.move(edge.x+14,edge.y+12);await win.mouse.down()
  await win.mouse.move(edge.x+100,edge.y+12,{steps:5});await win.mouse.up()
  assert.equal(await first(),id,'dragging past the first page must not open a record')
 }finally{
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false})
  await cdp.detach()
  await page.evaluate((el,width)=>el.style.width=width,before)
 }
}

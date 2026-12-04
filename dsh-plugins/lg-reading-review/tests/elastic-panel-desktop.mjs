import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { _electron }=await import(process.env.LG_PLAYWRIGHT_MODULE || 'playwright')
const directory=new URL('../src/elastic-panel/',import.meta.url)
const files=new Set(['index.html','entries/vanilla.js','ElasticPanelResizeEngine.js'])
const server=createServer(async (req,res)=>{
  const file=req.url.slice(1) || 'index.html'
  if (file==='fixture') {res.setHeader('Content-Type','text/html');res.end('<main></main>');return}
  if (!files.has(file)) {res.writeHead(404).end();return}
  res.setHeader('Content-Type',file.endsWith('.html')?'text/html':'text/javascript')
  res.end(await readFile(new URL(file,directory)))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const sandbox=await mkdtemp(join(tmpdir(),'lg-elastic-test-'))
const main=join(sandbox,'main.cjs')
await writeFile(main,"const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{global.win=new BrowserWindow({width:1100,height:800});global.win.loadURL('about:blank')})")
let app
try {
  app=await _electron.launch({executablePath:process.env.LG_ELECTRON_EXECUTABLE,args:[main,'--user-data-dir='+sandbox]})
  const page=await app.firstWindow()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.getByRole('separator').waitFor()
  await page.goto('http://127.0.0.1:'+server.address().port+'/fixture')
  await page.evaluate(async()=>{
    const {mountElasticPanel}=await import('./ElasticPanelResizeEngine.js')
    const main=document.querySelector('main')
    const first=document.createElement('div'),second=document.createElement('div')
    first.style.width='1000px';first.style.display='none'
    main.style.maxWidth='none';main.append(first,second)
    const options={height:330}
    const one=mountElasticPanel(first,options),two=mountElasticPanel(second,{height:200})
    window.fixture={first,second,one,two,mountElasticPanel}
  })
  const handle=page.getByRole('separator').first(),other=page.getByRole('separator').last()
  const panel=page.locator('.lg-elastic-panel').first()
  await page.evaluate(()=>fixture.first.style.display='block')
  const now=async()=>Number(await handle.getAttribute('aria-valuenow'))
  const near=(a,b,tolerance=.15)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} vs ${b}`)
  async function origin() {
    const rect=await page.locator('.lg-elastic-scene').first().boundingBox()
    const box=await handle.boundingBox()
    return {left:rect.x,width:rect.width,x:box.x+box.width/2,y:box.y+box.height/2}
  }
  async function rest() {
    await page.waitForFunction(()=>{
      const [outer,inner]=fixture.first.querySelectorAll('path')
      return inner.getAttribute('stroke-width')==='15' && outer.getAttribute('stroke-width')==='17'
    })
  }
  const initial=await now()
  near(initial,61.35)
  const otherInitial=await other.getAttribute('aria-valuenow')
  assert.equal(await handle.locator('svg').evaluate(n=>n.style.opacity),'0')
  let g=await origin()
  await page.mouse.move(g.x,g.y);await rest()
  assert.equal(await handle.locator('path').last().getAttribute('d'),'M40 50 Q40 80 40 110')
  await page.mouse.down()
  await page.mouse.move(g.x+38,g.y,{steps:4})
  await page.waitForFunction(()=>Number(fixture.first.querySelector('path').getAttribute('d').match(/^M([\d.]+)/)[1])>40.1)
  await page.mouse.move(g.x-40,g.y+30,{steps:5})
  await page.waitForFunction(()=>Number(fixture.first.querySelector('path').getAttribute('d').match(/^M([\d.]+)/)[1])<39.9)
  near(await now(),initial+4)
  await page.mouse.move(g.left+20,g.y)
  let p=await panel.boundingBox()
  near(p.x-g.left,276-15,.2)
  await page.waitForFunction(()=>Math.abs(Number(fixture.first.querySelectorAll('path')[1].getAttribute('stroke-width'))-3)<.1)
  await page.mouse.move(g.left+825,g.y,{steps:4})
  p=await panel.boundingBox();near(p.x-g.left,515,.2)
  await page.mouse.up()
  // Re-grab the moving edge before it settles. No jump back to its nominal target.
  g=await origin()
  const before=(await panel.boundingBox()).x
  await page.mouse.move(g.x,g.y);await page.mouse.down()
  assert.ok(Math.abs((await panel.boundingBox()).x-before)<15)
  await page.mouse.move(g.x-55,g.y)
  await page.keyboard.press('Escape');await page.mouse.up()
  near(await now(),50)
  await page.mouse.move(5,5)
  await page.waitForFunction(()=>fixture.first.querySelector('svg').style.opacity==='0')
  await handle.focus();await rest()
  await handle.press('Home');near(await now(),72.4)
  await handle.press('ArrowRight');near(await now(),70.4)
  await handle.press('Shift+ArrowRight');near(await now(),64.4)
  await handle.press('Shift+ArrowLeft');near(await now(),70.4)
  await handle.press('ArrowLeft');near(await now(),72.4)
  await handle.press('End');near(await now(),50)
  await handle.press('Escape');near(await now(),initial)
  assert.ok(await page.locator('.lg-elastic-live').first().textContent())
  await page.evaluate(()=>fixture.one.update({height:350,reducedMotion:true}))
  g=await origin()
  await page.mouse.move(g.x,g.y);await page.mouse.down()
  await page.mouse.move(g.left+950,g.y);p=await panel.boundingBox();near(p.x-g.left,500)
  await page.mouse.up()
  await handle.dblclick();near(await now(),initial)
  assert.equal(await other.getAttribute('aria-valuenow'),otherInitial)
  const touch=await page.context().newCDPSession(page)
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true})
  try {
    g=await origin()
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:g.x,y:g.y}]})
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:g.x+70,y:g.y}]})
    near(await now(),initial-7)
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
    near(await now(),initial)
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:g.x,y:g.y}]})
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:g.x-33,y:g.y+25}]})
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    near(await now(),initial+3.3)
  } finally {await touch.detach()}
  const expectedEdge=await page.evaluate(()=>fixture.first.querySelector('.lg-elastic-scene').style.getPropertyValue('--lg-elastic-edge'))
  await page.evaluate(()=>{document.body.style.margin='0';fixture.first.style.width='100%'})
  for(const width of [375,768,1440]) {
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setContentSize(size,650),width)
    await page.waitForFunction(width=>fixture.first.clientWidth===width,width)
    near(parseFloat(await page.evaluate(()=>fixture.first.firstElementChild.style.getPropertyValue('--lg-elastic-edge'))),parseFloat(expectedEdge),.001)
    const bounds=await page.evaluate(()=>{
      const scene=fixture.first.firstElementChild,panel=scene.querySelector('.lg-elastic-panel')
      return {width:scene.clientWidth,overflow:scene.scrollWidth-scene.clientWidth,right:scene.getBoundingClientRect().right-panel.getBoundingClientRect().right,height:scene.clientHeight}
    })
    assert.equal(bounds.width,width);assert.equal(bounds.overflow,0);near(bounds.right,17);assert.equal(bounds.height,350)
  }
  // Keep the same physical grab point when a parent resizes mid-gesture.
  g=await origin()
  await page.mouse.move(g.x,g.y);await page.mouse.down()
  await page.mouse.move(g.x+40,g.y)
  const beforeResize=await now()
  await page.evaluate(()=>fixture.first.style.width='720px')
  await page.waitForFunction(()=>fixture.first.firstElementChild.clientWidth===720)
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  near(await now(),beforeResize)
  await page.mouse.move(g.x+55,g.y)
  near(await now(),beforeResize-15/720*100)
  // A browser or host can release pointer capture without delivering pointerup here.
  await handle.evaluate(el=>el.releasePointerCapture(1))
  await page.mouse.move(g.x+65,g.y)
  const released=await now()
  await page.mouse.move(g.x+100,g.y);await page.mouse.up()
  near(await now(),released)
  await page.evaluate(()=>{
    const mock={writeText:async value=>{window.copied=value}}
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:mock})
  })
  await handle.press('Control+c')
  await page.waitForFunction(()=>fixture.first.querySelector('.lg-elastic-live').textContent.startsWith('Copied panel width') && !!window.copied)
  await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied')}})
  await handle.press('Control+c')
  await page.waitForFunction(()=>fixture.first.querySelector('.lg-elastic-live').textContent==='Could not copy panel width.')
  await page.evaluate(()=>{
    fixture.one.destroy();fixture.two.destroy()
    if(fixture.first.childElementCount || fixture.second.childElementCount) throw Error('Instance DOM survived destruction')
    fixture.one=fixture.mountElasticPanel(fixture.first,{height:220})
  })
  await handle.waitFor();near(await now(),initial);assert.equal(await page.getByRole('separator').count(),1)
  assert.deepEqual(errors,[])
  console.log('PASS elastic handle, reversal, both overshoots, capture cancel, interrupted spring, keyboard, touch, resize, reduced motion and independent lifecycles')
} finally {await app?.close();server.close()}


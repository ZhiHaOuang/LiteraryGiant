// Run against the actual desktop host with a fresh credential-free profile.
// LG_CHAT_UI_TEST_ROOT must be a LitIsLand directory; no existing profile is used.
import assert from 'node:assert/strict'
import {copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const tests = dirname(fileURLToPath(import.meta.url))
const brand = resolve(tests, '..')
const source = resolve(process.env.LG_SOURCE_ROOT ?? join(brand, '../..'))
assert.ok(process.env.LG_PLAYWRIGHT_MODULE, 'Set LG_PLAYWRIGHT_MODULE to an installed Playwright module')
assert.ok(process.env.LG_CHAT_UI_TEST_ROOT, 'Set LG_CHAT_UI_TEST_ROOT to an isolated LitIsLand directory')
const parent = resolve(process.env.LG_CHAT_UI_TEST_ROOT)
assert.ok(parent.split('/').includes('LitIsLand'), 'Use LitIsLand, never the daily app profile')
mkdirSync(parent, {recursive:true})
const root = mkdtempSync(join(parent, 'desktop-'))
const profile = join(root, 'home/profiles/desktop')
const fixture = join(root, 'fixture')
mkdirSync(profile, {recursive:true})
mkdirSync(fixture)
copyFileSync(join(tests, 'chat-session-fixture.mjs'), join(fixture, 'index.js'))
writeFileSync(join(fixture, 'chapter.md'), '# The bridge at dawn\n\n她把钥匙放在窗沿，没有告诉来访者。\n')
writeFileSync(join(fixture, 'package.json'), JSON.stringify({name:'lg-chat-ui-fixture',version:'0.0.0',type:'module',exports:'./index.js',dsh:{bundle:{patch:'./cordis.patch.yml'}}}))
writeFileSync(join(fixture, 'cordis.patch.yml'), '- insert:\n    - id: lg-chat-ui-fixture\n      name: lg-chat-ui-fixture\n')
const dependencies = {
  'dsh-claude-style':'link:'+join(source,'dsh-plugins/dsh-claude-style'),
  'dsh-better-sidebar':'link:'+join(source,'dsh-plugins/dsh-better-sidebar'),
  'lg-brand':'link:'+brand,
  'lg-chat-ui-fixture':'link:'+fixture,
}
for (const pkg of ['ui-layout','ui-conversation','ui-sidebar','ui-workspace']) {
  dependencies['@deepseek-ai/dsh-client-'+pkg]='link:'+join(source,'dsh/packages/client',pkg)
}
// Resolve only already-built local packages; never install or fetch dependencies.
for(const [name,target] of Object.entries(dependencies)){
  const link=join(profile,'node_modules',name)
  mkdirSync(dirname(link),{recursive:true})
  symlinkSync(target.slice('link:'.length),link,'dir')
}
writeFileSync(join(profile,'package.json'),JSON.stringify({name:'dsh-profile-desktop',private:true,dependencies,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','dsh-claude-style','dsh-better-sidebar','lg-brand','lg-chat-ui-fixture']}}},null,2))
writeFileSync(join(profile,'cordis.patch.yml'), '- id: locale\n  name: "@deepseek-ai/dsh-client-locale"\n  config:\n    preference: en\n- id: ui-skin-claude-style\n  name: dsh-claude-style\n  config:\n    brandName: LiteraryGiant\n    sodium: on\n')

const {_electron} = await import(process.env.LG_PLAYWRIGHT_MODULE)
const app = await _electron.launch({executablePath:process.env.LG_DESKTOP_EXECUTABLE ?? '/Applications/LiteraryGiant.app/Contents/MacOS/LiteraryGiant',args:['--user-data-dir='+join(root,'userData')],env:{...process.env,DSH_HOME:join(root,'home')},timeout:30000})
const result = {brand, root, errors:[]}
let page
try {
  page=await app.firstWindow()
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>result.errors.push(error.message))
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,950))
  await page.locator('[data-lg-pages]').waitFor()
  const session=page.locator('[data-row-key^="session:lg-chat-ui-"]').first()
  const workspace=page.locator('[data-row-key^="workspace:"]').filter({hasText:'Chat UI fixture'})
  await workspace.waitFor()
  if(await workspace.getAttribute('aria-expanded')==='false')await workspace.press('ArrowRight')
  await session.click()
  const flow=page.locator('[data-chat-flow]')
  const row=page.locator('[data-clock="end"]').last()
  const copy=row.getByRole('button',{name:'Copy',exact:true})
  await row.scrollIntoViewIfNeeded()
  const hidden=['[data-rightbar-col]','[data-dsh-bottom-panel]','[data-dsh-bottom-toggle]','[data-sidebar-right-expand]','[data-slot="conversation.session.header.actions"]>span[title]','[data-slot="conversation.session.header"] [class*="_viewsMoreAnchor"]']
  for(const selector of hidden)assert.equal(await page.locator(selector).isVisible(),false,selector)
  const geometry=()=>flow.evaluate(el=>{
    const actions=el.querySelector('[data-clock="end"]'),button=actions.querySelector('button')
    const md=el.querySelector('[data-dsh-claude-part~="markdown"]'),link=el.querySelector('[data-dsh-claude-part~="file-link"]')
    return {pageWidth:el.closest('[data-lg-page]').getBoundingClientRect().width,marginBottom:getComputedStyle(el.closest('[data-lg-page]')).marginBottom,
      gap:getComputedStyle(actions).gap,buttonWidth:button.getBoundingClientRect().width,iconWidth:button.querySelector('svg').getBoundingClientRect().width,
      font:getComputedStyle(md).fontFamily,link:getComputedStyle(link).color,paragraphMargin:getComputedStyle(md.querySelector('p')).marginTop,
      overflow:document.documentElement.scrollWidth>innerWidth,
      rows:[...el.querySelectorAll('[data-chat-flow-kind]')].map(n=>({kind:n.dataset.chatFlowKind,margin:getComputedStyle(n).marginTop,padding:getComputedStyle(n).padding,height:n.getBoundingClientRect().height}))}
  })
  result.light=await geometry()
  assert.equal(result.light.marginBottom,'0px')
  assert.ok(result.light.font.includes('Claude Style Noto Serif'))
  assert.equal(result.light.paragraphMargin,'6px')
  assert.equal(result.light.link,'rgb(166, 79, 50)')
  assert.equal(result.light.gap,'2px')
  assert.equal(result.light.buttonWidth,30)
  assert.equal(result.light.iconWidth,13)
  await copy.hover()
  result.hover=await copy.evaluate(el=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(el)
    return {background:style.backgroundColor,corners:[[r.x+2,r.y+2],[r.right-2,r.bottom-2]].every(([x,y])=>el.contains(document.elementFromPoint(x,y)))}
  })
  assert.ok(result.hover.corners)
  assert.equal(result.hover.background,'rgba(166, 79, 50, 0.1)')
  await copy.click()
  await row.getByRole('button',{name:'Copied',exact:true}).waitFor()
  assert.ok((await app.evaluate(({clipboard})=>clipboard.readText())).includes('Revision notes'))
  const like=row.getByRole('button',{name:'Good response',exact:true})
  await like.click()
  await page.getByText('Submit feedback',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  await page.getByText('Submit feedback',{exact:true}).waitFor({state:'hidden'})
  await copy.focus()
  await page.keyboard.press('Tab')
  result.focus=await like.evaluate(el=>({focused:document.activeElement===el,outline:getComputedStyle(el).outlineStyle,offset:getComputedStyle(el).outlineOffset}))
  assert.deepEqual(result.focus,{focused:true,outline:'solid',offset:'-2px'})
  await page.screenshot({path:join(root,'chat-light.png')})
  for(const theme of ['dark','light']){
    await app.evaluate(({nativeTheme},value)=>{nativeTheme.themeSource=value},theme)
    await page.emulateMedia({colorScheme:theme})
    await page.waitForFunction(value=>document.documentElement.style.colorScheme===value,theme)
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(820,900))
    await row.scrollIntoViewIfNeeded()
    await copy.hover()
    result[theme+'Narrow']=await geometry()
    assert.equal(result[theme+'Narrow'].overflow,false)
    assert.equal(result[theme+'Narrow'].link,theme==='dark'?'rgb(223, 155, 123)':'rgb(166, 79, 50)')
    await page.screenshot({path:join(root,'chat-'+theme+'-narrow.png')})
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,950))
  await flow.locator('[data-dsh-claude-part~="file-link"]').first().click()
  const preview=page.locator('[data-rightbar-col]')
  await preview.waitFor({state:'visible'})
  await preview.getByText('她把钥匙放在窗沿，没有告诉来访者。',{exact:false}).waitFor()
  result.filePreview=true
  await page.screenshot({path:join(root,'file-preview.png')})
  const start=preview.getByRole('tab').filter({hasText:'Start'}).first()
  if(await start.isVisible())await start.click()
  else await preview.getByRole('button',{name:'New tab',exact:true}).click()
  await preview.waitFor({state:'hidden'})
  assert.equal((await geometry()).marginBottom,'0px')
  assert.deepEqual(result.errors,[])
  writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result,null,2))
} catch(error) {
  if(page){
    await page.screenshot({path:join(root,'failure.png')})
    writeFileSync(join(root,'failure-dom.html'),await page.locator('body').innerHTML())
  }
  console.error('Isolated profile and diagnostics:',root)
  throw error
} finally {
  await app.close()
}

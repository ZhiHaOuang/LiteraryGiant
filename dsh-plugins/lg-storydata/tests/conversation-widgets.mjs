import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const react=createRequire(process.env.LG_REACT_TEST_PACKAGE??new URL('../../package.json',import.meta.url))
const {chromium}=await import(process.env.LG_PLAYWRIGHT_MODULE)
const {outputFiles}=await build({bundle:true,write:false,jsx:'automatic',
  alias:Object.fromEntries(['react','react/jsx-runtime','react-dom','react-dom/client'].map(id=>[id,react.resolve(id)])),
  stdin:{resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx',contents:`
    import * as React from 'react'
    import {createRoot} from 'react-dom/client'
    import {Conversation,ConversationBubble,ConversationContent,ConversationReactions,ConversationReply,ConversationThinking,ConversationTool} from './components/ui/conversation'
    function Panel(){
      return <aside className="lg-reg-chat"><Conversation>
        <ConversationBubble align="end" sentAt="10:35"><ConversationContent render={<button type="button"/>} className="rounded-lg">Select</ConversationContent><ConversationReactions>✓</ConversationReactions></ConversationBubble>
        <ConversationBubble variant="muted"><ConversationReply>正在检查人物经历与关系。</ConversationReply></ConversationBubble>
        <ConversationThinking label="等待中"/><ConversationTool icon="✓" pending>正在登记</ConversationTool>
      </Conversation></aside>
    }
    window.roots=[...document.querySelectorAll('main')].map(el=>{const root=createRoot(el);root.render(<Panel/>);return root})
  `}})
const browser=await chromium.launch({executablePath:process.env.LG_CHROMIUM})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('http://widgets.test/**',route=>route.request().url().endsWith('.js')
    ?route.fulfill({contentType:'application/javascript',body:outputFiles[0].text})
    :route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><main></main><main></main><script src="/fixture.js"></script>'}))
  await page.goto('http://widgets.test/')
  const first=page.locator('main').first(),action=first.getByRole('button',{name:'Select',exact:true})
  await action.waitFor()
  assert.equal(await action.getAttribute('data-slot'),'conversation-content')
  assert.ok(await action.evaluate(e=>e.classList.contains('rounded-lg')&&!e.classList.contains('rounded-[18px]')))
  await first.getByText('正在检查人物经历与关系。',{exact:true}).waitFor()
  assert.equal(await first.locator('[data-slot=conversation-reactions]').count(),1)
  await first.getByText('等待中',{exact:true}).waitFor({state:'attached'})
  await first.getByText('正在登记',{exact:true}).waitFor()
  await action.click()
  assert.equal(await first.locator('[data-revealed]').count(),0,'a nested action must not open the time')
  const time=first.getByRole('button',{name:'消息时间'})
  await time.press('Enter')
  assert.equal(await time.getAttribute('aria-expanded'),'true')
  assert.equal(await page.locator('main').last().locator('[data-revealed]').count(),0)
  await page.evaluate(()=>window.roots.forEach(root=>root.unmount()))
  assert.deepEqual(errors,[])
  console.log('PASS conversation exports, custom render, Chinese reply and independent timestamps across panes')
}finally{await browser.close()}

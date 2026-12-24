import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {startDesktop} from './desktop-host.mjs'

const preset=process.env.LG_TEST_PRESET??'standard'
const {app,root,chat}=await startDesktop(preset,'character')
const result={root,chat,preset,errors:[]}
let page
try{
 page=await app.firstWindow();page.setDefaultTimeout(14000);page.on('pageerror',e=>result.errors.push(e.message))
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1450,1060))
 const workspace=page.locator('[data-row-key^="workspace:"]').filter({hasText:'潮汐来信 · 验证书稿'})
 await workspace.waitFor();if(await workspace.getAttribute('aria-expanded')==='false')await workspace.press('ArrowRight')
 await page.locator('[data-row-key="session:lg-dialogue-acceptance"]').click()
 const panel=page.locator('[data-lg-chat]'),editor=panel.locator('[contenteditable=true]').last()
 await panel.getByRole('heading',{name:preset==='lg'?'与 LG 主 Agent 协作':'Standard 对话',exact:true}).waitFor()
 const trace=()=>existsSync(join(root,'trace.jsonl'))?readFileSync(join(root,'trace.jsonl'),'utf8').trim().split('\n').map(JSON.parse):[]
 const open=panel.getByRole('button',{name:'人物推演',exact:true})
 await open.click()
 const modal=panel.getByRole('dialog',{name:'人物推演'})
 const button=name=>modal.getByRole('button',{name,exact:true})
 const field=name=>modal.getByRole(/^(故事事件|人物 )/.test(name)?'combobox':'textbox',{name,exact:true})
 await field('故事事件').selectOption('event:injury')
 await field('共同可见的情境').fill('渡船即将开航，桌上有一封信。')
 await field('互斥选项 1').fill('现在拆信')
 await field('互斥选项 2').fill('原封交还')
 await field('人物 1').selectOption('person:lin')
 await button('＋ 加入第二人').click()
 await field('人物 2').selectOption('person:yuan')
 await field('性格与处境').first().fill('守灯人，行事谨慎')
 await field('当前动机').first().fill('避开旧事')
 await field('性格与处境').last().fill('船夫，急于出航')
 await field('当前动机').last().fill('查清去向')
 await modal.screenshot({path:join(root,'settings.png')})
 await button('预览人物视角').click()
 await button('独立推演 · 2 个模型任务').waitFor()
 const before=await modal.innerText()
 assert.match(before,/父亲已经死亡/)
 assert.match(before,/铜钥匙/)
 assert.doesNotMatch(before,/医馆|严守秘密/)
 result.before=trace().filter(e=>e.request).length
 assert.equal(result.before,0)
 await modal.screenshot({path:join(root,'preview.png')})
 await button('独立推演 · 2 个模型任务').click()
 await modal.getByText('选择分歧',{exact:true}).waitFor()
 const results=await modal.innerText()
 assert.match(results,/信封压进衣襟/)
 assert.match(results,/他停下解缆/)
 await modal.screenshot({path:join(root,'result.png')})
 const calls=trace().filter(e=>e.request)
 assert.equal(calls.length,2)
 assert.equal(new Set(calls.map(c=>c.agent)).size,2)
 assert.deepEqual(trace().filter(e=>e.isolated).map(e=>e.persona),[1,2])
 assert.deepEqual(calls.map(e=>e.role),['character','character'])
 result.isolated=2
 const snapshot=()=>page.evaluate(()=>fetch('/api/lg/chat',{method:'POST',body:JSON.stringify({action:'read',sessionId:'lg-dialogue-acceptance'})}).then(r=>r.json()).then(r=>r.value))
 const unchanged=await snapshot()
 assert.equal(unchanged.revision,0)
 assert.equal(unchanged.members.length,0)
 const usage=await page.evaluate(()=>fetch('/api/lg/teams',{method:'POST',body:JSON.stringify({action:'overview'})}).then(r=>r.json()).then(r=>r.value))
 result.meter=usage.roles.find(r=>r.role==='character')?.requests
 assert.equal(result.meter,2)
 assert.doesNotMatch(await editor.innerText(),/压进衣襟/)
 await button('放入对话框').click()
 const draft=await editor.innerText()
 assert.match(draft,/压进衣襟/)
 assert.doesNotMatch(draft,/父亲|医馆|铜钥匙|严守秘密/)
 result.draftOnly=trace().filter(e=>e.request).length===2
 assert.ok(result.draftOnly)
 assert.deepEqual(result.errors,[])
 writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2))
 console.log(JSON.stringify(result))
}catch(err){
 if(page){
  console.error(root,await page.locator('[data-lg-chat]').innerText({timeout:1500}).catch(()=>'no chat'))
  await page.screenshot({path:join(root,'failure.png')}).catch(()=>{})
 }
 throw err
}finally{await app.close()}

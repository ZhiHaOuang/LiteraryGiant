// Exercise the real review stack without writing notes or opening an author's book.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const stage=process.env.LG_DASHBOARD_TEST_ROOT
assert.ok(stage?.includes('/LitIsLand/')&&existsSync(stage+'/.dashboard-test-profile'))
const {_electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
const {outputFiles}=await build({bundle:true,write:false,loader:{'.css':'text'},stdin:{
  loader:'jsx',resolveDir:fileURLToPath(new URL('../src/',import.meta.url)),contents:`
    import React,{useRef} from 'react'
    import {createRoot} from 'react-dom/client'
    import {ReviewStack} from './ToastStack.jsx'
    import {useReviewDeck} from './review-deck.js'
    import css from './reading-review.css'
    const items=Array.from({length:30},(_,id)=>({id,preview:'Note',body:<p>Note {id}</p>}))
    function Fixture(){
      const body=useRef()
      const {group,select,requested}=useReviewDeck(body,null,true)
      return <main className="lgrv"><style>{css}</style>
        <div style={{width:400,height:370,flex:'none'}} ref={body} className="lgrv-notes-body lgrv-stacks">
          <ReviewStack id="notes" label="Notes" name="notes" items={items} target={requested} expanded={group==='notes'} onSelect={select}/>
        </div>
      </main>
    }
    createRoot(document.querySelector('#test')).render(<Fixture/>)
  `
}})
const app=await _electron.launch({executablePath:process.env.LG_APP_EXECUTABLE,args:['--user-data-dir='+stage+'/userData'],env:{...process.env,DSH_HOME:stage+'/home'}})
try{
 await app.firstWindow()
 const next=app.waitForEvent('window')
 await app.evaluate(({BrowserWindow})=>{const win=new BrowserWindow({webPreferences:{backgroundThrottling:false}});void win.loadURL('about:blank')})
 const page=await next
 page.setDefaultTimeout(6000)
 await page.setContent('<div id="test"></div>')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await page.addScriptTag({content:outputFiles[0].text})
 const stack=page.locator('.lgrv-stack-panel')
 const sample=await stack.evaluate(async el=>{
  const button=el.querySelector('button')
  const height=()=>el.getBoundingClientRect().height
  button.click()
  await Promise.resolve()
  const moves=el.getAnimations({subtree:true})
  for(const move of moves){move.currentTime=move.effect.getTiming().duration*.35}
  const before=height()
  button.click()
  await Promise.resolve()
  const after=height(),phase=el.parentNode.dataset.phase
  button.click()
  await Promise.resolve()
  document.body.dataset.dshClaudeMotion='reduced'
  return {before,after,phase,moves:moves.length}
 })
 assert.ok(sample.moves>=3&&sample.moves<30,'animate only the visible cards')
 assert.equal(sample.phase,'collecting')
 assert.ok(Math.abs(sample.after-sample.before)<1,JSON.stringify(sample))
 await page.locator('[data-phase=idle] [aria-expanded=true]').waitFor()
 assert.equal(await stack.evaluate(el=>el.getAnimations({subtree:true}).length),0)
 await stack.locator('button').click()
 await page.locator('[data-phase=idle] [aria-expanded=false]').waitFor()
 assert.equal(await stack.locator('.lgrv-card:visible').count(),1)
 console.log('PASS: interrupted review stack, visible cards and reduced motion')
}finally{await app.close()}

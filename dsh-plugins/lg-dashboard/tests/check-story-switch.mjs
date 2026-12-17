import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readStoryData,importStoryData} from '../../lg-books/src/story-data/store.js'
import {contractHash} from '../../lg-books/src/story-data/validate.js'

// Write from the test runner, outside the App. The production watch must notice it.
export function reviseFixture(id,edit){
 const stage=process.env.LG_DASHBOARD_TEST_ROOT
 assert.ok(stage?.includes('/LitIsLand/')&&existsSync(stage+'/.dashboard-test-profile'))
 const root=stage+'/Books/潮汐来信',page=readStoryData(root,{id})
 const {revision,confirmed_revision,approval,freshness,related_changed,created_at,run_id,display,...record}=page.records[0]
 edit(record)
 const operation='watch-'+Date.now()
 const coverage=record.evidence.map(({document_id,version_id,sha256})=>({document_id,version_id,sha256,status:'complete',note:'Synthetic dashboard test'}))
 importStoryData(root,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:page.book_id,branch:'main',operation,run:{id:operation,producer:'author',method:'Synthetic live revision'},coverage,records:[{record,expected_revision:revision}]})
 return root
}

export const settleStory=win=>win.waitForFunction(()=>!document.querySelector('.lgd-story-stage[data-phase]'))

export async function turnDossierPage(nav){
 await nav.getByRole('button',{name:'下一页'}).click()
 return nav.evaluate(async el=>{
  const box=el.previousElementSibling
  const target=(parseInt(el.querySelector('small').textContent)-1)*box.getBoundingClientRect().width
  const start=box.scrollLeft,positions=new Set()
  for(let i=0;i<120&&Math.abs(box.scrollLeft-target)>1;i++){
   await new Promise(requestAnimationFrame)
   if(box.scrollLeft>start&&box.scrollLeft<target-1)positions.add(box.scrollLeft)
  }
  if(Math.abs(box.scrollLeft-target)>1)throw Error('dossier did not settle on the requested column')
  return positions.size
 })
}

// A switch may have no network response at all when its landing page is warm.
export async function openStoryPage(win,action){
 await action()
 await settleStory(win)
 await win.locator('.lgd-story-detail .lgd-entry-loading').waitFor({state:'hidden'})
}

export async function checkStorySwitch(win,story){
 const stage=story.locator('.lgd-story-detail>.lgd-story-stage'),tools=story.locator('.lgd-people-toolbar')
 const selector=id=>story.locator('.lgd-module-trigger[data-section='+id+']')
 const gate=await win.evaluateHandle(()=>{
  const original=window.fetch,reads=[]
  let delay=Promise.withResolvers()
  window.fetch=async(input,init)=>{
   const response=await original(input,init)
   if(String(input).includes('api/lg/')&&typeof init?.body==='string'){
    const {action,options}=JSON.parse(init.body)
    if(action==='story-data'&&options.entity_kind==='character')reads.push('people')
    if(action==='story-data'&&options.type==='world_rule')reads.push('world')
    if(action==='main'&&options.section==='world')reads.push('outline')
    if(action==='story-time'){reads.push('plot');await delay.promise}
   }
   return response
  }
  return {reads,release:()=>delay.resolve(),hold:()=>{delay=Promise.withResolvers();reads.length=0},restore:()=>{window.fetch=original;delay.resolve()}}
 })
 try{
  // Shelf activity is not a Story Data edit. Hold only the new timeline.
  await win.evaluate(()=>window.dispatchEvent(new Event('lg-books-changed')))
  await win.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.deepEqual(await gate.evaluate(g=>g.reads),[])
  reviseFixture('rule:unmarked',r=>{r.summary='合成书的第一次外部修订。'})
  await win.waitForFunction(g=>new Set(g.reads).size===4,gate)
  const before=await stage.boundingBox()
  const reduced=await win.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.dataset.dshClaudeMotion==='reduced')
  await selector('plot').click()
  if(!reduced)await win.waitForFunction(()=>{
   const stage=document.querySelector('.lgd-story-stage[data-phase=sliding]')
   if(!stage||!stage.firstElementChild.inert)return false
   const [a,b]=[...stage.children].map(node=>node.getBoundingClientRect()),r=stage.getBoundingClientRect()
   return a.x<r.x&&b.x>r.x&&Math.abs(a.right-b.left)<1&&r.height>=Math.min(a.height,b.height)-1
  })
  await settleStory(win)
  assert.equal(await stage.locator('.lgd-entry-loading').count(),1)
  if(!reduced)assert.ok(Math.abs((await stage.boundingBox()).height-before.height)<1)
  assert.equal(await tools.count(),1)
  await gate.evaluate(g=>g.release())
  await stage.locator('.lgd-time-panel .lgd-person-row').first().waitFor()
  assert.deepEqual(await gate.evaluate(g=>g.reads.slice().sort()),['outline','people','plot','world'])
  // When Plots is already visible, a later update must keep it on screen.
  await gate.evaluate(g=>g.hold())
  const title='外部修订的海岛规则'
  reviseFixture('rule:unmarked',r=>{r.title=title})
  await win.waitForFunction(g=>new Set(g.reads).size===4,gate)
  assert.equal(await stage.locator('.lgd-entry-loading').count(),0)
  assert.ok(await stage.locator('.lgd-time-panel .lgd-person-row').count()>0)
  await gate.evaluate(g=>g.release())
  assert.equal(await stage.locator(':scope>.lgd-story-pane').count(),1)
  assert.ok(await tools.evaluate(el=>{
   const deck=el.closest('.lgd-story-commands').querySelector('.lgd-story-switch').getBoundingClientRect()
   const box=el.getBoundingClientRect()
   return Math.abs(box.y-deck.y)<1&&box.x>=deck.right
  }))
  await selector('world').click()
  const gap=await story.evaluate(async el=>{
   const panels=el.querySelector('.lgd-world-panels')
   let gap=0
   for(let frame=0;frame<90&&el.querySelector('.lgd-story-stage[data-phase]');frame++){
    if(panels.firstElementChild)gap=Math.max(gap,panels.clientHeight-panels.firstElementChild.clientHeight)
    await new Promise(requestAnimationFrame)
   }
   return gap
  })
  assert.ok(gap<=1,'the Environment panels must fill the height revealed by the transition')
  await settleStory(win)
  await story.locator('.lgd-outline-main').waitFor()
  await story.getByText(title,{exact:true}).first().waitFor()
  for(const [id,noun] of [['people','人物'],['plot','情节'],['world','环境']]){
   await openStoryPage(win,()=>selector(id).click())
   assert.ok(await stage.locator('[data-collection='+noun+'] .lgd-person-row').count()>0)
  }
  if(!reduced)await checkRetarget(win,stage)
  assert.deepEqual(await gate.evaluate(g=>g.reads.slice().sort()),['outline','people','plot','world'])
 }finally{await gate.evaluate(g=>g.restore());await gate.dispose()}
 const narrow=await stage.evaluate(async el=>{
  const page=el.closest('.lgd-book-page'),panel=el.closest('.lgd-story-module')
  const width=page.style.width,frame=()=>new Promise(requestAnimationFrame)
  try{
   page.style.width='480px'
   await frame();await frame()
   const nav=panel.querySelector('.lgd-story-switch')
   for(const transition of nav.getAnimations())transition.finish()
   page.style.width='375px'
   await frame();await frame()
   return panel.scrollWidth-panel.clientWidth
  }finally{page.style.width=width}
 })
 assert.ok(narrow<=1,'the moving Environment indicator overflowed on resize')
 await win.emulateMedia({reducedMotion:'reduce'})
 try{
  await selector('people').click()
  await stage.locator('.lgd-person-row').first().waitFor()
  assert.equal(await stage.getAttribute('data-phase'),null)
  assert.equal(await stage.evaluate(el=>el.getAnimations().length),0)
 }finally{await win.emulateMedia({reducedMotion:null})}
}

// Pause at known points rather than relying on wall time or the host refresh rate.
async function checkRetarget(win,stage){
 const samples=await stage.evaluate(async box=>{
  const root=box.closest('.lgd-story-module'),samples=[]
  const left=el=>el.getBoundingClientRect().left-box.getBoundingClientRect().left
  const width=box.getBoundingClientRect().width
  for(const [id,expected] of [['people','人物'],['plot','情节'],['world','环境']]){
   const previous=[...box.children].filter(el=>Math.abs(left(el))<width-1).map(el=>[el,left(el)])
   root.querySelector('[data-section='+id+'].lgd-module-trigger').click()
   await Promise.resolve()
   const active=box.querySelector(':scope>[data-anchor]')
   const moves=[...box.children].flatMap(el=>el.getAnimations())
   const sample={expected,actual:active?.querySelector('[data-collection]')?.dataset.collection,
    tools:root.querySelectorAll('.lgd-people-toolbar').length,moves:moves.length,
    jump:Math.max(...previous.map(([el,x])=>el.isConnected?Math.abs(left(el)-x):width))}
   for(const move of moves){move.pause();move.currentTime=move.effect.getTiming().duration*.28}
   await new Promise(requestAnimationFrame)
   const x=[...box.children].map(left).filter(x=>Math.abs(x)<width-1).sort((a,b)=>a-b)
   sample.gap=x.length===2?Math.abs(x[1]-x[0]-width):width
   samples.push(sample)
  }
  return samples
 })
 // A preference change must also finish an interrupted transition.
 await win.emulateMedia({reducedMotion:'reduce'})
 try{
  await settleStory(win)
  assert.equal(await stage.locator(':scope>.lgd-story-pane').count(),1)
  assert.equal(await stage.locator('.lgd-story-pane[inert]').count(),0)
 }finally{await win.emulateMedia({reducedMotion:null})}
 for(const sample of samples){
  assert.equal(sample.actual,sample.expected)
  assert.equal(sample.tools,1)
  assert.ok(sample.moves>=2&&sample.jump<2&&sample.gap<2,JSON.stringify(sample))
 }
}

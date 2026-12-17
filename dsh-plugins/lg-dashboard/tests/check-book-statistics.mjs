import assert from 'node:assert/strict'
import {short} from '../src/team-data.js'

export async function checkBookStatistics(win){
 const page=win.locator('.lgd-book-page'),grid=page.locator('.lgd-book-analytics')
 const agent=page.locator('.lgd-book-agents'),weekly=grid.locator('.lgg-usage')
 const path=await page.locator('.lgd-location small').textContent()
 const composition=grid.locator('.lgd-composition-card')
 assert.equal(await composition.count(),2)
 for(const card of await composition.all()){
  assert.equal(await card.locator('.lgd-legend dt').count(),2)
  const total=Number((await card.locator('.lgd-composition-total b').textContent()).replaceAll(',',''))
  const sum=await card.locator('dd').evaluateAll(items=>items.reduce((n,el)=>n+Number(el.firstChild.textContent.trim().replaceAll(',','')),0))
  assert.equal(sum,total)
 }
 for(const width of [1120,768,375]){
  await page.evaluate((el,w)=>el.style.width=w+'px',width)
  await win.waitForFunction(()=>[...document.querySelectorAll('.lgd-book-analytics,.lgd-book-analytics>.lgd-card')].every(el=>el.scrollWidth<=el.clientWidth+1),null,{timeout:3000})
  const layout=await grid.evaluate(el=>{
   const rect=node=>{const r=node.getBoundingClientRect();return {width:r.width,top:r.top,bottom:r.bottom,height:r.height}}
   const cards=[...el.querySelectorAll(':scope > .lgd-card')]
   return {grid:rect(el),gap:parseFloat(getComputedStyle(el).columnGap),
    fits:cards.every(c=>c.scrollWidth<=c.clientWidth+1)&&el.scrollWidth<=el.clientWidth+1,
    pair:[...el.querySelectorAll('.lgd-composition-card')].map(rect),agent:rect(el.querySelector('.lgd-book-agents')),week:rect(el.querySelector('.lgg-usage'))}
  })
  assert.ok(layout.fits,'book statistics overflow at '+width)
  await win.waitForFunction(()=>{const el=document.querySelector('.lgd-book-agents');return el.scrollWidth<=el.clientWidth+1},null,{timeout:3000})
  const [a,b]=layout.pair
  if(width===1120){
   assert.ok(Math.abs(a.width-(layout.grid.width-3*layout.gap)/4)<=1)
   assert.ok(Math.abs(a.width-b.width)<=1&&Math.abs(a.top-b.top)<=1&&Math.abs(layout.agent.top-layout.week.top)<=1)
   assert.ok(Math.abs(layout.agent.width-(layout.grid.width-layout.gap)/2)<=1,'agent and daily statistics share the row')
   assert.ok(a.height<150,'two-category cards should stay compact: '+JSON.stringify(layout))
  }
  if(width===375)assert.ok(Math.abs(a.width-layout.grid.width)<=1&&b.top>=a.bottom)
 }
 await page.evaluate(el=>el.style.removeProperty('width'))
 const periods=agent.locator('.lgd-book-agent-period button'),daily=weekly.locator('.lgg-usage-col')
 const days=()=>daily.evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label')))
 // Wait for Context to settle before checking that the rolling Agent period cannot move this window.
 await win.waitForFunction(()=>!document.querySelector('.lgd-book-analytics .lgg-empty')?.textContent.match(/加载|Loading/))
 const firstWeek=await days()
 let allRoles
 assert.ok(firstWeek.length===0||firstWeek.length===7)
 for(const [i,period] of ['7d','30d','all'].entries()){
  await periods.nth(i).click()
  const rows=await page.evaluate(async(el,{path,period})=>{
   const res=await fetch('api/lg/teams',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'overview',period,buckets:12,path})})
   if(!res.ok)return null
   return (await res.json()).value?.monitoring?.roles??null
  },{path,period})
  if(!rows){await agent.getByRole('status').filter({hasText:/无法读取|unavailable/i}).waitFor();continue}
  if(period==='all')allRoles=rows
  await agent.locator('[data-group="all"][data-period="'+period+'"]').waitFor()
  const kpis=agent.locator('.lgt-kpis b'),sum=keys=>rows.reduce((n,r)=>n+keys.reduce((v,k)=>v+r[k],0),0)
  assert.equal(await kpis.nth(0).textContent(),short(sum(['requests'])))
  assert.equal(await kpis.nth(1).textContent(),sum(['requests'])&&!sum(['known'])?'—':short(sum(['input','output'])))
  assert.deepEqual(await days(),firstWeek)
 }
 if(await agent.locator('.lgt-kpis').count()){
  const views=agent.locator('.lgt-mode-tabs'),scope=agent.getByRole('group',{name:'Agent 统计范围'})
  assert.equal(await agent.locator('.stb-group').count(),1)
  assert.equal(await agent.getByRole('combobox').count(),0)
  assert.equal(await scope.getByRole('button',{name:'Summarizer'}).getAttribute('aria-pressed'),'true')
  await scope.getByRole('button',{name:'Agents',exact:true}).click()
  const members=agent.getByRole('group',{name:'Agent usage by role'}),charts=members.locator('.stb-group')
  assert.equal(await agent.getByRole('combobox').count(),0)
  assert.equal(await agent.locator('[data-group="all"]').count(),0)
  assert.deepEqual(await charts.locator('.lgt-heading-text').allTextContents(),['Lead','Analysis','Planning','Writing'])
  if(allRoles)assert.equal(await agent.locator('.lgt-kpis b').first().textContent(),short(allRoles.reduce((n,r)=>n+r.requests,0)))
  for(const width of [1120,375]){
   await page.evaluate((el,w)=>el.style.width=w+'px',width)
   const bounds=await charts.evaluateAll(nodes=>nodes.map(el=>{
    const r=el.getBoundingClientRect(),head=el.querySelector('.lgt-heading-text'),line=el.querySelector('.stb-base').getBoundingClientRect()
    return {x:r.left,width:r.width,y:r.top,baseline:line.top,labelWidth:head.clientWidth,textWidth:head.scrollWidth}
   }))
   assert.ok(bounds.every((box,i)=>box.width>0&&box.labelWidth>0&&box.textWidth<=box.labelWidth+1&&box.y===bounds[0].y&&Math.abs(box.baseline-bounds[0].baseline)<1&&(!i||box.x>=bounds[i-1].x+bounds[i-1].width-1)),'four labeled charts must fit on the same baseline at '+width)
  }
  await page.evaluate(el=>el.style.removeProperty('width'))
  for(const [label,mode] of [['Context','context'],['Requests','requests'],['Duration','time'],['Tokens','tokens']]){
   await views.getByRole('button',{name:label,exact:true}).click()
   assert.deepEqual(await charts.evaluateAll(nodes=>nodes.map(n=>n.dataset.mode)),Array(4).fill(mode))
   if(allRoles&&(mode==='requests'||mode==='tokens')){
    const totals=await charts.evaluateAll(nodes=>nodes.map(el=>{
     const sum=side=>[...el.querySelectorAll('.stb-col[data-side="'+side+'"]')].reduce((n,c)=>n+(Number(c.dataset.total)||0),0)
     return [el.dataset.group,sum('input'),sum('output')]
    }))
    for(const [id,input,output] of totals){
     const row=allRoles.find(r=>r.role===id)
     assert.equal(input,(mode==='tokens'?row?.input:row?.requests)??0,id+' '+mode)
     assert.equal(output,mode==='tokens'?(row?.output??0):0,id+' output')
    }
   }
  }
  assert.equal(await agent.locator('.lgt-token-breakdown').count(),2)
  await periods.first().click()
  await members.locator('[data-period="7d"]').nth(3).waitFor()
  await scope.getByRole('button',{name:'Summarizer'}).click()
  assert.equal(await members.count(),0)
  await agent.locator('[data-group="all"]').waitFor()
  await grid.screenshot({path:process.env.LG_DASHBOARD_TEST_ROOT+'/book-analytics.png'})
 }
 await periods.first().click()
}

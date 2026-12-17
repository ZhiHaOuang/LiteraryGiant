import assert from 'node:assert/strict'

export async function checkChapterChart(win) {
  const card=win.locator('.lgd-card').filter({has:win.locator('.lgd-chart-foot')})
  const columns=card.locator('.lgd-bar-column'), pager=card.locator('.lgd-chart-foot nav')
  const [previous,next]=await pager.getByRole('button').all()
  const [words,accepted,tokens]=await card.locator('.lgd-segment button').all()
  const checkWidth=async width=>{
    await card.evaluate((el,w)=>{el.style.width=w+'px'},width)
    const stats=await card.evaluate(async el=>{
      // Give the ResizeObserver and its React update a frame before measuring text.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const plot=el.querySelector('.lgd-bars').getBoundingClientRect()
      const baseline=el.querySelector('.lgd-bar-space').getBoundingClientRect().bottom
      const footer=el.querySelector('.lgd-chart-foot').getBoundingClientRect()
      const pager=el.querySelector('.lgd-chart-foot nav').getBoundingClientRect()
      const ticks=[...el.querySelectorAll('.lgd-bar-column small')]
      const visible=ticks.filter(tick=>getComputedStyle(tick).visibility==='visible')
      let previousRight=plot.left-1
      for(const tick of visible){
        const range=document.createRange()
        range.selectNodeContents(tick)
        const rect=range.getBoundingClientRect()
        if(range.getClientRects().length!==1||rect.left<previousRight-.5||rect.right>plot.right+1||
           rect.top<baseline||rect.bottom>footer.top)return {collision:tick.textContent}
        previousRight=rect.right+2
      }
      return {first:visible[0]?.textContent,last:visible.at(-1)?.textContent,
        count:visible.length,total:ticks.length,footerFits:pager.right<=footer.right+1&&pager.top>=footer.top}
    })
    assert.ok(!stats.collision,'Wrapped, overlapping or misplaced tick '+stats.collision+' at '+width+'px')
    assert.equal(stats.first,await columns.first().locator('small').textContent())
    assert.equal(stats.last,await columns.last().locator('small').textContent())
    assert.ok(stats.footerFits)
    return stats
  }
  const wide=await checkWidth(540)
  assert.equal(wide.count,wide.total)
  await checkWidth(340)
  await next.click()
  const narrow=await checkWidth(240)
  assert.ok(narrow.count<narrow.total)
  await accepted.click()
  await checkWidth(300)
  while(await next.isEnabled())await next.click()
  await checkWidth(240)
  await checkWidth(540)
  // A constrained desktop can offer less than 540px per column. Return the
  // pager to its real track before clicking beside the chapter browser.
  await card.evaluate(el=>el.style.removeProperty('width'))
  while(await previous.isEnabled())await previous.click()
  // The desktop host uses a custom URL scheme. Exercise the UI with a fixed ledger response.
  await win.evaluate(()=>{
    const original=window.fetch
    window.restoreChapterUsageFetch=()=>{window.fetch=original;delete window.restoreChapterUsageFetch}
    window.fetch=function(input,options){
      if(String(input).endsWith('api/lg/teams')&&JSON.parse(options?.body??'{}').action==='chapter-usage'){
        const measured={requests:1,measured:1,tokens:125},empty={requests:0,measured:0,tokens:0}
        return Promise.resolve(Response.json({ok:true,value:{chapters:{1:measured,5:{...measured,tokens:0}},multi:measured,unassigned:empty}}))
      }
      return original.apply(this,arguments)
    }
  })
  try{
    await tokens.click()
    await columns.first().getByText('1',{exact:true}).waitFor()
    assert.match(await columns.first().getAttribute('aria-label'),/Tokens 125$/)
    assert.match(await columns.nth(1).getAttribute('aria-label'),/无 Token 记录|No token record/)
    assert.match(await columns.nth(2).getAttribute('aria-label'),/Tokens 0$/)
    await card.getByText(/跨章任务|Cross-chapter tasks/).waitFor()
    await checkWidth(240)
    await next.click()
    assert.match(await columns.first().getAttribute('aria-label'),/无 Token 记录|No token record/)
    await previous.click()
  }finally{await win.evaluate(()=>window.restoreChapterUsageFetch())}
  await words.click()
  await card.evaluate(el=>el.style.removeProperty('width'))
}

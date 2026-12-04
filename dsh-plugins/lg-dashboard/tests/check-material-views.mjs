import assert from 'node:assert/strict'

// Shared by the real book-layout test. Caller opens a synthetic book with 11 events and two rules.
export async function checkMaterialViews(win,card,section){
 const gallery=card.locator('.lgd-people-collection:visible'),cards=gallery.locator('[data-record-id]')
 const tab=name=>gallery.getByRole('tab',{name,exact:true})
 const first=cards.first()
 await first.waitFor()
 assert.equal(await tab('Card View').getAttribute('aria-selected'),'true')
 assert.ok(await first.locator('.lgd-story-pixel path').count()>0)
 assert.match(await first.innerText(),/候选/)
 const id=await first.getAttribute('data-record-id')
 await tab('List View').click()
 assert.equal(await gallery.locator('.lgd-person-bio:visible').count(),0)
 await tab('List View').press('ArrowRight')
 await tab('Card View').press('ArrowRight')
 assert.equal(await tab('Pack View').getAttribute('aria-selected'),'true')
 const next=gallery.getByRole('button',{name:section==='plot'?'下一个情节':'下一个环境'})
 await next.click()
 assert.notEqual(await gallery.locator('[data-record-id]:enabled').getAttribute('data-record-id'),id)
 assert.equal(await gallery.locator('[data-record-id]:enabled').count(),1)
 await win.locator('.lgd-book-page').evaluate(el=>el.style.width='375px')
 assert.ok(await gallery.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await tab('Card View').click()
 await win.locator('.lgd-book-page').evaluate(el=>el.style.width='')
 const vocabulary=card.locator('.lgd-material-vocabulary')
 await vocabulary.locator('summary').click()
 await vocabulary.getByRole('combobox').selectOption(section==='plot'?'plot.disclosure':'world.material')
 const expected=section==='plot'?'计划回收':'水文'
 assert.ok(await vocabulary.getByText(expected,{exact:true}).isVisible())
 assert.ok(await vocabulary.locator('.lgd-pixel-small[data-mark]').count()>5)
 await vocabulary.locator('summary').click()
}

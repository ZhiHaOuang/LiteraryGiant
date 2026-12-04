import assert from 'node:assert/strict'
import {selectPassage} from './reading-interactions.mjs'

async function glyphStart(paragraph, offset) {
  return paragraph.evaluate((p, index) => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    for (let text=walker.nextNode(); text; text=walker.nextNode()) {
      if (index < text.length) {
        const range = document.createRange()
        range.setStart(text,index); range.setEnd(text,index+1)
        const r = range.getBoundingClientRect()
        return {x:r.left + r.width*.12, y:r.top + r.height/2}
      }
      index -= text.length
    }
    throw Error('Glyph is outside fixture paragraph')
  },offset)
}

async function checkBands(ui) {
  const bands = await ui.locator('.lgrv-highlights > span').evaluateAll(nodes=>nodes.map(node=>{
    const r=node.getBoundingClientRect(), style=getComputedStyle(node)
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,tone:node.dataset.tone,
      radius:style.borderRadius, border:style.borderWidth, shadow:style.boxShadow, pointer:style.pointerEvents}
  }))
  assert.ok(bands.length)
  for (const [i,a] of bands.entries()) {
    assert.deepEqual([a.radius,a.border,a.shadow,a.pointer],['3px','0px','none','none'])
    assert.ok(a.right>a.left && a.bottom>a.top)
    for (const b of bands.slice(i+1)) {
      assert.ok(a.right<=b.left+.01 || b.right<=a.left+.01 || a.bottom+1.99<=b.top || b.bottom+1.99<=a.top,
        'No two highlight backgrounds may intersect or touch on consecutive lines')
    }
  }
  return bands.filter(b=>b.tone==='selection')
}

export async function checkPassageHighlights(page,ui,setting,root) {
  const prose=ui.locator('.lgrv-prose'), paragraphs=prose.locator('p')
  const text=await paragraphs.allTextContents()
  await setting('Line height','1.4×')
  await setting('Paragraph spacing','None')
  await ui.locator('.lgrv-scroll-paper').evaluate(el=>{el.scrollTop=0})
  await checkBands(ui)
  const marks=await prose.locator('mark').evaluateAll(es=>es.map(e=>{
    const s=getComputedStyle(e)
    return [s.borderWidth,s.boxShadow,s.backgroundColor,getComputedStyle(e,'::selection').backgroundColor]
  }))
  assert.ok(marks.length && marks.every(s=>s[0]==='0px' && s[1]==='none' && s.slice(2).every(c=>c==='rgba(0, 0, 0, 0)')))
  const quoteStyle=await ui.locator('.lgrv-card blockquote').first().evaluate(e=>[getComputedStyle(e).borderWidth,getComputedStyle(e).borderRadius])
  assert.deepEqual(quoteStyle,['0px','3px'])

  await selectPassage(ui,0,text[0].length,1,0)
  await page.waitForFunction(()=>document.querySelector('.lgrv-draft blockquote')?.textContent==='\n\n')
  await page.waitForFunction(()=>document.querySelector('.lgrv-highlights [data-tone=selection]')?.style.width==='3px')

  const start=await glyphStart(paragraphs.nth(0),1), end=await glyphStart(paragraphs.nth(1),16)
  const expected=text[0].slice(1)+'\n\n'+text[1].slice(0,16)
  let wideLines
  for (const [from,to] of [[start,end],[end,start]]) {
    await page.evaluate(()=>getSelection().removeAllRanges())
    await page.mouse.move(from.x,from.y)
    await page.mouse.down()
    try {
      await page.mouse.move(to.x,to.y,{steps:12})
      await ui.locator('.lgrv-highlights [data-tone=selection]').first().waitFor()
      const selected=await checkBands(ui)
      wideLines=new Set(selected.map(b=>b.top)).size
      assert.ok(wideLines>=2,'The rounded bands must already be visible while the button is down')
      assert.equal(selected.length,wideLines,'A continuous selected line must also include the spacing around its stickers')
      assert.equal((await page.evaluate(()=>getSelection().toString())).replaceAll('\n',''),expected.replaceAll('\n',''))
    } finally { await page.mouse.up() }
    await page.waitForFunction(quote=>document.querySelector('.lgrv-draft blockquote')?.textContent===quote,expected)
  }
  await ui.locator('.lgrv-text-surface').screenshot({path:root+'/drag-highlights.png',animations:'disabled'})
  await page.emulateMedia({forcedColors:'active'})
  assert.equal((await checkBands(ui)).length,wideLines)
  const forcedColors=await prose.evaluate(e=>[
    getComputedStyle(e,'::selection').backgroundColor,
    getComputedStyle(e.previousElementSibling.querySelector('[data-tone=selection]')).backgroundColor,
  ])
  assert.equal(forcedColors[0],'rgba(0, 0, 0, 0)')
  assert.notEqual(forcedColors[1],forcedColors[0])
  await page.emulateMedia({forcedColors:'none'})
  await ui.evaluate(e=>{e.style.maxWidth='360px'})
  await page.waitForFunction(count=>new Set([...document.querySelectorAll('.lgrv-highlights [data-tone=selection]')].map(n=>n.style.top)).size>count,wideLines)
  assert.ok((await checkBands(ui)).length>wideLines)
  const scroll=await ui.locator('.lgrv-scroll-paper').evaluate(el=>{
    el.style.maxHeight='180px'
    const band=el.querySelector('[data-tone=selection]'), paragraph=el.querySelector('.lgrv-prose p')
    const before=[band,paragraph].map(node=>node.getBoundingClientRect().top)
    el.scrollTop=50
    const delta=[band,paragraph].map((node,i)=>before[i]-node.getBoundingClientRect().top)
    el.scrollTop=0
    el.style.removeProperty('max-height')
    return delta
  })
  assert.deepEqual(scroll,[50,50])
  assert.deepEqual(await paragraphs.allTextContents(),text)
  await ui.evaluate(e=>e.style.removeProperty('max-width'))
  await ui.locator('.lgrv-draft').getByRole('button',{name:'Cancel',exact:true}).click()
  await page.waitForFunction(()=>!document.querySelector('.lgrv-highlights [data-tone=selection]'))
  assert.ok(await ui.locator('.lgrv-highlights > span').count()>0)
  await setting('Line height','2.2×')
  await setting('Paragraph spacing','Relaxed')
}

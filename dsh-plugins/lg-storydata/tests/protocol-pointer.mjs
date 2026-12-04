import assert from 'node:assert/strict'

// Drive actual hit testing through both rails, including the rows crossed on the way.
export async function checkProtocolHover(page,pane){
  const radio=name=>pane.getByRole('radio',{name,exact:true})
  const people=radio('人物'),profile=radio('简介'),ability=radio('能力'),relation=radio('关系')
  const boxPoint=async(locator,dx=6,dy=.5)=>{
    const box=await locator.boundingBox()
    return {x:box.x+dx,y:box.y+box.height*dy}
  }
  const move=point=>page.mouse.move(point.x,point.y)
  const settle=()=>new Promise(resolve=>setTimeout(resolve,310))
  async function diagonal(source,destination){
    const start=await boxPoint(source)
    const sourceRail=await source.evaluate(e=>e.closest('[role=radiogroup]').getAttribute('aria-label'))
    const id=await source.evaluate(e=>e.closest('label').dataset.option)
    await move(start)
    let crossed=false
    for(let i=1;i<=12;i++){
      const point={x:start.x+(destination.x-start.x)*i/12,y:start.y+(destination.y-start.y)*i/12}
      await move(point)
      const hit=await page.evaluate(({x,y})=>{
        const row=document.elementFromPoint(x,y)?.closest('[data-option]')
        return row&&[row.closest('[role=radiogroup]').getAttribute('aria-label'),row.dataset.option]
      },point)
      crossed ||= hit?.[0]===sourceRail&&hit[1]!==id
      assert.ok(await source.isChecked(),'a diagonal crossing must keep '+id)
    }
    assert.ok(crossed,'the path must actually cross a sibling of '+id)
    await settle()
    assert.ok(await source.isChecked(),'entering the next column cancels the deferred selection')
  }
  await pane.scrollIntoViewIfNeeded()
  await people.check()
  await diagonal(people,await boxPoint(relation))
  assert.ok(await relation.isChecked(),'hover selects the intended category without a click')
  const sheet=pane.locator('.lg-protocol-example')
  await diagonal(relation,await boxPoint(sheet,8,.05))
  await profile.check()
  await diagonal(profile,await boxPoint(sheet,8,.90))

  const start=await boxPoint(profile)
  const sibling=await boxPoint(ability)
  const width=(await ability.boundingBox()).width
  const pause={x:sibling.x+width*.52,y:sibling.y}
  async function enterGuard(){
    await profile.check()
    await move(start)
    await move(pause)
    assert.ok(await profile.isChecked(),'the crossed row should initially be guarded')
  }
  await enterGuard()
  await page.waitForFunction(()=>document.querySelector('[data-option="ability"] input').checked,null,{timeout:1200})
  await enterGuard()
  await move({...pause,x:pause.x-12})
  assert.ok(await ability.isChecked(),'turning away releases the crossed row immediately')
  await enterGuard()
  await page.mouse.down();await page.mouse.up()
  assert.ok(await ability.isChecked(),'click overrides the triangle')
  await enterGuard()
  await move(await boxPoint(sheet,10,.6))
  await settle()
  assert.ok(await profile.isChecked(),'an abandoned timer cannot switch the example')
  await move(start)
  await move({...sibling,x:start.x})
  assert.ok(await ability.isChecked(),'straight down selects immediately')

  await ability.focus()
  await page.keyboard.press('ArrowDown')
  assert.ok(await radio('性格').isChecked(),'native arrow navigation is retained')
  await profile.dispatchEvent('pointermove',{pointerType:'touch',buttons:0,clientX:start.x,clientY:start.y})
  assert.ok(await radio('性格').isChecked(),'touch movement is not mouse hover')
  const touch=await page.context().newCDPSession(page)
  try{
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]})
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await page.waitForFunction(()=>document.querySelector('[data-option="profile"] input').checked,null,{timeout:1500})
  }finally{
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false})
    await touch.detach()
  }
}


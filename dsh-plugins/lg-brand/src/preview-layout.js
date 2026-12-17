// In the bundled DSH preview, NavigatorSeat is the last content child.
// The old parent :has(> .navigator.fill) rule makes Blink reconsider
// every container on unrelated insertions. Match only the siblings it covers.
// Leave other versions and other style sheets alone.
const covered=/^:has\(> (\.([\w-]+)_navigator)(\.\2_fill|:not\(\.\2_wholePage\))\) > :not\(\1\)$/

export function scopePreviewLayout(doc){
  if(!doc.defaultView?.MutationObserver)return ()=>{}
  const restore=[]
  function visit(rules){
    for(const rule of rules){
      if(!rule.selectorText){
        if(rule.cssRules)visit(rule.cssRules)
        continue
      }
      const original=rule.selectorText,match=covered.exec(original)
      if(!match||rule.style.length!==1||rule.style.visibility!=='hidden')continue
      const [,navigator,,mode]=match
      const local=':not('+navigator+'):has(~ '+navigator+mode+')'
      rule.selectorText=local
      restore.push(()=>{if(rule.selectorText===local)rule.selectorText=original})
    }
  }
  function check(element){
    if(element.localName!=='style'||!element.textContent.includes('_navigator')||!element.sheet)return
    visit(element.sheet.cssRules)
  }
  // Client slots can load either before or after this plugin.
  const pending=new doc.defaultView.MutationObserver(changes=>{
    for(const change of changes)change.addedNodes.forEach(check)
    if(restore.length)pending.disconnect()
  })
  doc.head.querySelectorAll('style').forEach(check)
  if(!restore.length)pending.observe(doc.head,{childList:true})
  return ()=>{pending.disconnect();restore.forEach(undo=>undo())}
}

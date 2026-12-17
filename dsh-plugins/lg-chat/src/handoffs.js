// Better Sidebar opens Tasks on the first native child. LG already shows that
// handoff in the mounted workspace. Park only that newly created tab, leaving
// existing panels, user navigation and non-literary children to the host.
export function watchHandoffs(sessionId,list,sidebar,refresh,events=window){
 if(!sessionId||!list?.subscribe)return
 let previous=list.getSnapshot().byId
 let stop
 function disarm(){
  stop?.()
  stop=undefined
 }
 function preserveLayout(){
  const here=()=>sidebar?.mounted?.getSnapshot()===sessionId
  const taskTab=()=>sidebar.openTabs.getSnapshot().find(t=>t.sessionId===sessionId&&t.kind==='subagent')
  if(!here()||!sidebar.openTabs||sidebar.isExpanded()||taskTab()||stop)return
  const off=sidebar.openTabs.subscribe(()=>{
   const tab=taskTab()
   if(!tab)return
   disarm()
   queueMicrotask(()=>{
    if(here()&&sidebar.isExpanded()&&sidebar.active()?.kind==='subagent')sidebar.hide(tab.tabId)
   })
  })
  // Explicit host navigation wins. Typing, dragging and reading progress
  // inside LG aren't navigation to the host's Tasks tab.
  const navigate=event=>{
   if(!event.metaKey&&!event.ctrlKey&&!event.altKey&&event.target?.closest?.('.lgc-current,.lgc-side,.lgc-divider,.lgc-chat>header,[data-lg-chat] [contenteditable]'))return
   disarm()
  }
  const timer=setTimeout(disarm,1800)
  events.addEventListener('pointerdown',navigate,true)
  events.addEventListener('keydown',navigate,true)
  stop=()=>{
   clearTimeout(timer)
   off()
   events.removeEventListener('pointerdown',navigate,true)
   events.removeEventListener('keydown',navigate,true)
  }
 }
 const offList=list.subscribe(()=>{
  const rows=list.getSnapshot().byId
  const before=previous
  previous=rows
  if(rows===before)return
  for(const child of Object.values(rows)){
   if(child.parentId!==sessionId||child.origin!=='subagent')continue
   if(!child.id.startsWith('lg-member-')){
    if(!before[child.id])disarm()
    continue
   }
   if(!before[child.id])preserveLayout()
   if(!before[child.id]||child.running!==before[child.id].running)void refresh()
  }
 })
 return ()=>{disarm();offList()}
}

export function matchedBook(workspaceId,workspaces,books) {
  const workspace=workspaces.find(item=>item.workspaceId===workspaceId)
  return workspace&&books.find(book=>!book.error&&book.path===workspace.path)
}
export function bindWorkspaceBooks({workspaces,readBooks,openBook,subscribeBook,document,window}) {
  let books=[],disposed=false,revision='',timer,controller,currentPath
  const originals=new Map()
  const find=row=>matchedBook(row.getAttribute('data-row-key').slice('workspace:'.length),workspaces.list.getSnapshot().items??[],books)
  const restore=element=>{
    const original=originals.get(element)
    if(!original)return
    const {attributes,row}=original
    row.removeAttribute('data-lg-book-row')
    for(const [key,value] of attributes)value===null?element.removeAttribute(key):element.setAttribute(key,value)
    element.removeAttribute('data-lg-book-link');originals.delete(element)
  }
  const rowSelector='[data-row-key^="workspace:"]'
  const mark=(rows=document.querySelectorAll(rowSelector))=>{
    if(disposed)return
    for(const element of originals.keys())if(!element.isConnected)restore(element)
    for(const row of rows) {
      const label=row.querySelector('[data-dsh-claude-part~="row-project-text"]')??row.children[2]
      if(!label)continue
      const book=find(row)
      if(!book){restore(label);continue}
      if(!originals.has(label)){
        originals.set(label,{row,attributes:['role','tabindex','aria-current'].map(key=>[key,label.getAttribute(key)])})
        row.setAttribute('data-lg-book-row','')
        label.setAttribute('role','link');label.setAttribute('tabindex','0');label.setAttribute('data-lg-book-link','')
      }
      if(currentPath!==book.path)label.removeAttribute('aria-current')
      else if(label.getAttribute('aria-current')!=='page')label.setAttribute('aria-current','page')
    }
  }
  const refresh=async()=>{
    controller?.abort();controller=new AbortController()
    const current=controller
    try {const value=await readBooks(current.signal);if(!disposed&&!current.signal.aborted){books=value;mark()}}
    catch { /* Keep native workspace behavior when book discovery is unavailable. */ }
  }
  const changed=()=>{
    const next=JSON.stringify((workspaces.list.getSnapshot().items??[]).map(w=>[w.workspaceId,w.path,w.title]))
    if(next===revision)return
    revision=next;clearTimeout(timer);timer=setTimeout(refresh,100)
  }
  const activate=event=>{
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return
    if(event.type==='click'&&event.button!==0)return
    if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return
    const label=event.target.closest?.('[data-lg-book-link]')
    if(!label)return
    const row=label.closest('[data-row-key^="workspace:"]'),book=row&&find(row)
    if(!book)return
    event.preventDefault();event.stopPropagation()
    if(row.getAttribute('aria-expanded')==='false') {
      const chevron=row.querySelector('[data-dsh-claude-part~="row-chevron"]')??row.children[1]
      chevron?.click()
    }
    openBook(book.path)
  }
  // The sidebar virtualizes its rows. Reconcile just the inserted/reused rows,
  // never rescan the window on every streamed token, card or chart mutation.
  const observer=new window.MutationObserver(changes=>{
    const rows=new Set()
    for(const {target,addedNodes} of changes){
      const owner=target.closest?.(rowSelector)
      if(owner){rows.add(owner);continue}
      for(const node of addedNodes){
        if(node.nodeType!==1)continue
        // A native copyable HoverCard adds its portal beside #root and a live
        // region next to its anchor. Only check that pair on portal insertion.
        if(target===document.body&&node.matches('span')&&node.querySelector(':scope > div[role="button"][aria-label]')){
          for(const {row} of originals.values())if(row.nextElementSibling?.matches('span[role="status"]')){
            node.setAttribute('data-lg-book-preview','')
            break
          }
        }
        if(node.matches(rowSelector))rows.add(node)
        else if(node.childElementCount)for(const row of node.querySelectorAll(rowSelector))rows.add(row)
      }
    }
    for(const [label,{row}] of originals){
      if(!label.isConnected||!row.matches(rowSelector))restore(label)
    }
    if(rows.size)mark(rows)
  })
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-row-key']})
  document.addEventListener('click',activate,true);document.addEventListener('keydown',activate,true)
  window.addEventListener('focus',refresh)
  const unsubscribe=workspaces.list.subscribe(changed)
  const stopFollowing=subscribeBook?.(path=>{if(path!==currentPath){currentPath=path;mark()}})
  changed()
  return ()=>{
    disposed=true;clearTimeout(timer);controller?.abort();observer.disconnect();unsubscribe();stopFollowing?.()
    document.removeEventListener('click',activate,true);document.removeEventListener('keydown',activate,true);window.removeEventListener('focus',refresh)
    for(const element of originals.keys())restore(element)
    for(const child of document.body.children??[])if(child.hasAttribute('data-lg-book-preview'))child.removeAttribute('data-lg-book-preview')
  }
}

// Keep native dialogs, but route registered books through their authoritative service.
export function bindBookActions(ctx,requestBooks,onChanged) {
  const find=async workspaceId=>matchedBook(workspaceId,ctx.workspaces.list.getSnapshot().items,await requestBooks({action:'list'}))
  ctx.on('uiWorkspace/rename',async(workspaceId,name,next)=>{
    const book=await find(workspaceId)
    if(!book)return next()
    await requestBooks({action:'rename',path:book.path,projectId:book.id,expectedName:book.name,name})
    onChanged()
  })
  ctx.on('uiWorkspace/delete',async(workspaceId,next)=>{
    const book=await find(workspaceId)
    if(!book)return next()
    const shelf=await requestBooks({action:'remove',path:book.path,id:book.id,confirmed:true})
    onChanged()
    if(shelf.workspaceErrors?.length)throw Error(shelf.workspaceErrors.map(item=>item.error).join(' · '))
  })
}

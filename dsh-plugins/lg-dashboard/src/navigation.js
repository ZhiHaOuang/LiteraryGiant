export const GLOBAL_PANEL='lg-dashboard'
export const NOVEL_PANEL='lg-novel-dashboard'

// Pane hosts keep inactive pages mounted. Older desktop hosts mount a single panel.
export function bookSelection(layout){
 const pages=layout.pages
 const listeners=new Set()
 let mountedPath
 return {
  subscribe(listener){
   if(pages?.source){
    const notify=()=>{const page=pages.active;listener(page?.panelId===NOVEL_PANEL?page.target.path:undefined)}
    notify()
    return pages.source.subscribe(notify)
   }
   listeners.add(listener)
   listener(mountedPath)
   return ()=>listeners.delete(listener)
  },
  mount(path){
   const set=value=>{mountedPath=value;for(const listener of listeners)listener(value)}
   set(path)
   return ()=>set(undefined)
  },
 }
}

export function bindBookshelfEntry(document,showGlobal){
 const activate=event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return
  const button=event.target.closest?.('button')
  if(button?.querySelector('[data-lg-bookshelf-entry]'))showGlobal()
 }
 document.addEventListener('click',activate,true)
 return()=>document.removeEventListener('click',activate,true)
}

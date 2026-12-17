// Explicit navigation can move the selected module into view.
export function focusStoryCard(deck,section){
 const button=[...deck.querySelectorAll('.lgd-module-trigger')].find(el=>el.dataset.section===section)
 if(!button)return
 button.focus({preventScroll:true})
 const viewport=deck.closest('.lgd-canvas')?.getBoundingClientRect()
 if(!viewport)return
 const bounds=button.getBoundingClientRect()
 if(bounds.top<viewport.top||bounds.bottom>viewport.bottom)button.scrollIntoView({block:'nearest',inline:'nearest'})
}

// View, sort and column changes share one transform owner. Sample the actual
// positions before canceling interrupted moves, keyed by the surviving buttons.
export function createPeopleReflow(grid){
 const active=new Set()
 let previousColumns=0,previousWidth=0
 function stop(){
  for(const animation of active)animation.cancel()
  active.clear()
 }
 const snapshot=()=>new Map(Array.from(grid.children,card=>[card,card.getBoundingClientRect()]))
 function resize(width,columns,before){
  if(width<=0)return
  const crossing=previousColumns&&previousColumns!==columns
  if(crossing&&!before)before=snapshot()
  if(before)stop()
  if(previousWidth!==width)grid.style.width=width+'px'
  previousWidth=width
  if(previousColumns!==columns)grid.style.setProperty('--people-columns',String(columns))
  previousColumns=columns
  if(!before)return
  const after=snapshot()
  after.forEach((to,card)=>{
   const from=before.get(card)
   if(!from?.width||!to.width||!from.height||!to.height)return
   const dx=from.left-to.left,dy=from.top-to.top
   if(Math.max(Math.abs(dx),Math.abs(dy),Math.abs(from.width-to.width),Math.abs(from.height-to.height))<.5)return
   const animation=card.animate([
    {translate:dx+'px '+dy+'px',scale:(from.width/to.width)+' '+(from.height/to.height),transformOrigin:'0 0'},
    {translate:'0px 0px',scale:'1 1',transformOrigin:'0 0'},
   ],{duration:240,easing:'cubic-bezier(.25,.72,.22,1)'})
   active.add(animation)
   animation.onfinish=()=>active.delete(animation)
  })
 }
 function destroy(){
  stop()
  grid.style.removeProperty('--people-columns')
  grid.style.removeProperty('width')
 }
 return {resize,destroy,snapshot}
}

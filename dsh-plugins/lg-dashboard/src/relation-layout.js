const prominence={core:5,major:3,supporting:1}
function strength(edge,network){
 const reviewed=edge.notes.some(n=>n.status!=='候选')
 return (reviewed?16:0)+Math.min(4,edge.notes.length)*3+(prominence[edge.importance]??0)+Math.min(5,network.edges.get(edge.id)?.size??0)
}
const at=(x,y)=>({x,y})

// Display at most six direct contacts. A small maximum-weight path cover along
// the two margins gives cross-links their own lanes, away from hub spokes/text.
// The arrangement search is bounded by 6! and never runs on pointer movement.
export function relationLayout(network,page=0){
 const direct=network.peers.slice(page*6,page*6+6),count=direct.length
 const center=at(50,50)
 const local=new Map(direct.map((peer,index)=>[peer.id,index]))
 const weights=direct.map(()=>[]),pairs=direct.map(()=>[])
 let branch,best=0
 for(const [i,peer] of direct.entries()){
  for(const edge of network.edges.get(peer.id)?.values()??[]){
   if(edge.id===network.own)continue
   const j=local.get(edge.id),weight=strength(edge,network)
   if(j!==undefined){
    weights[i][j]=weight
    pairs[i][j]=edge
   }else if(!network.direct.has(edge.id)&&(weight>best||weight===best&&edge.key<branch.key)){
    branch=edge;best=weight
   }
  }
 }
 // Labels live outside the two columns. Adjacent peers can connect along
 // their column, and a two-person cross-link uses the base of a triangle.
 const triangle=count===2&&Boolean(pairs[0][1])
 const top=branch?21:16
 if(triangle)center.y=branch?70:65
 else if(count===2&&branch)center.y=59
 const slots=direct.map((_,i)=>{
  const side=i%2,rows=side?Math.floor(count/2):Math.ceil(count/2)
  const y=triangle?(branch?43:26):rows===1?center.y:top+Math.floor(i/2)*(100-2*top)/(rows-1)
  return at(side?76:24,y)
 })
 if(count===1){center.x=branch?16:29;slots[0].x=branch?50:71}
 const bridge=branch&&at(count===1?84:50,count===1?center.y:top)
 let order=direct.map((_,i)=>i),score=-1
 const visit=(path,used,total)=>{
  const n=path.length
  if(n===count){if(total>score){score=total;order=[...path]}return}
  for(let i=0;i<count;i++){
   if(used&(1<<i))continue
   if(!n&&branch&&direct[i].id!==branch.origin.id)continue
   const prior=n>=2?path[n-2]:undefined
   const benefit=prior===undefined?0:weights[prior][i]??0
   path.push(i);visit(path,used|(1<<i),total+benefit);path.pop()
  }
 }
 if(count>2&&weights.some(row=>row.length))visit([],0,0)
 else if(branch){const i=local.get(branch.origin.id);order[0]=i;order[i]=0}
 const nodes=order.map((index,i)=>({
  peer:direct[index],point:slots[i],side:count===1?'below':i%2?'right':'left',
 }))
 const lines=nodes.map(({peer,point})=>({edge:peer,kind:'direct',from:center,to:point}))
 const sides=[]
 for(let i=2;i<count;i++){
  const edge=pairs[order[i-2]][order[i]]
  if(edge)sides.push({edge,kind:'peer',from:slots[i-2],to:slots[i]})
 }
 if(triangle)sides.push({edge:pairs[order[0]][order[1]],kind:'peer',from:slots[0],to:slots[1]})
 sides.sort((a,b)=>strength(b.edge,network)-strength(a.edge,network)||a.edge.key.localeCompare(b.edge.key))
 lines.push(...sides.slice(0,3))
 if(branch){
  lines.push({edge:branch,kind:'outer',from:slots[0],to:bridge})
  nodes.push({peer:branch,point:bridge,outer:true,side:count===1?'below':'above'})
 }
 return {nodes,lines,center,first:direct[0]}
}

// The diagram stretches, but the portrait and name keep their pixel sizes.
// Start diagonal links inside the portrait and fan out above the caption.
// Cache short chords of that same cubic for nearest-line pointer detection.
export function relationPaths(layout,width,height){
 const segments=[]
 const xy=p=>p.x+' '+p.y
 const lines=layout.lines.map(line=>{
  const {from,to,kind,edge}=line
  const dx=to.x-from.x,dy=to.y-from.y
  let a=from,b,c
  if(kind==='direct'&&dy&&height){
   const unit=Math.sign(dy)*100/height
   a=at(from.x,from.y+11*unit)
   b=at(from.x+.58*dx,from.y+20*unit)
   c=at(from.x+.54*dx,from.y+16*unit)
  }else if(kind==='peer'&&!dx&&width&&height){
   // A shallow outside arc keeps this link clear of the two hub spokes.
   const bend=Math.min(18,Math.abs(dy)*height/100*.24)
   const x=from.x+Math.sign(from.x-layout.center.x)*bend*100/width
   b=at(x,from.y+dy/3)
   c=at(x,to.y-dy/3)
  }else{
   segments.push(line)
   return {...line,d:'M '+xy(from)+' L '+xy(to)}
  }
  let prev=a
  for(let i=1;i<=24;i++){
   const t=i/24,u=1-t
   const coord=k=>u**3*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t**3*to[k]
   const p=at(coord('x'),coord('y'))
   segments.push({from:prev,to:p,edge})
   prev=p
  }
  return {...line,d:'M '+xy(a)+' C '+xy(b)+' '+xy(c)+' '+xy(to)}
 })
 return {...layout,lines,segments}
}

// ViewBox units stretch independently in each direction. Compare distances in
// screen pixels, otherwise the hit area changes when resizing the sidebar.
export function relationAt({lines,segments=lines,nodes,center},x,y,width,height,touch=false){
 if(!(width>0&&height>0))return ''
 const dx=p=>x-p.x*width/100,dy=p=>y-p.y*height/100
 const distance=p=>dx(p)**2+dy(p)**2
 if(distance(center)<16**2)return ''
 const node=nodes.find(n=>distance(n.point)<=(touch?18:15)**2)
 if(node)return node.peer.key
 let key='',best=(touch?19:12)**2
 for(const {from,to,edge} of segments){
  const px=dx(from),py=dy(from),vx=px-dx(to),vy=py-dy(to)
  const length=vx*vx+vy*vy
  if(!length)continue
  const t=Math.max(0,Math.min(1,(px*vx+py*vy)/length))
  const d=(px-t*vx)**2+(py-t*vy)**2
  if(d<=best){best=d;key=edge.key}
 }
 return key
}

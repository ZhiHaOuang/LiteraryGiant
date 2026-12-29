// Keep the chosen chapter in sight. Other chapters can explain a change,
// but opening a scene should not expand a later outcome by default.
export function groupPassageRows(rows,chapter){
  if(!chapter)return {selected:rows,other:[]}
  const selected=[],other=[]
  for(const row of rows){
    const group=row.position.chapter===chapter?selected:other
    group.push(row)
  }
  return {selected,other}
}

// The extraction index has replaced reference IDs with labels. Keep the
// participant order established before that replacement, even for namesakes.
export function bookPassageRows(item,chapters,value){
  const participants=item.type==='event'||item.type==='scene'
  const fieldKey=item.type==='event'?'actors':item.type==='scene'?'participants':
    item.type==='knowledge'?'holder':['state','portrait','role_assignment','relation'].includes(item.type)?'subject':null
  const field=item.type==='entity'?{values:[item.title],linkStates:[item.approval]}:
    fieldKey&&item.attributes?.find(f=>f.linked&&f.id===fieldKey)
  const slots=participants?item.participantSlots:[0]
  if(!field||!Array.isArray(field.values))return
  if(participants?value?.scope!==undefined:value?.scope!=='holder'||field.values.length!==1)return
  if(!Array.isArray(slots)||!slots.length||
     !slots.every((i,j)=>Number.isSafeInteger(i)&&i>=0&&i<field.values.length&&(!j||i>slots[j-1]))||
     value?.count!==item.citationCount||!Number.isSafeInteger(value?.paragraphs)||value.paragraphs<1||
     value.paragraphs>value.count||!Array.isArray(value.matches)||value.matches.length>value.paragraphs)return
  const names=slots.map(i=>['candidate','confirmed'].includes(field.linkStates?.[i])?field.values[i]:null)
  const used=new Set(),rows=[]
  for(const match of value.matches){
    const {position,offsets,groups}=match??{}
    if(!chapters.includes(position?.chapter)||!Array.isArray(offsets)||!offsets.length||
       !Array.isArray(groups)||!groups.length)return
    // Offsets refer to extraction order. Cited text is paged in reading
    // order and may have several quotations from the same paragraph.
    for(const i of offsets){
      if(!Number.isSafeInteger(i)||i<0||i>=value.count||used.has(i))return
      used.add(i)
    }
    if(!participants&&groups.length!==1)return
    const actors=[]
    for(const group of groups){
      const slot=group?.slot
      if(!Number.isSafeInteger(slot)||!names[slot]||!Array.isArray(group.beliefs)||!Array.isArray(group.skills))return
      const name=names[slot]
      const title=names.indexOf(name)===names.lastIndexOf(name)?name:name+' · Participant '+(slots[slot]+1)
      actors.push({...group,title})
    }
    rows.push({position,actors})
  }
  return rows
}

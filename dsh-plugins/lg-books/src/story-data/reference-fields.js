// Keep the field contract usable by both the validator and readers without
// pulling the database or the validation runtime into the client bundle.
// A null target type means any record. Free text is never a reference.
const fields={
 scene:{pov:'entity',location:'entity',participants:'entity'},
 event:{actors:'entity',location:'entity',scene:'scene'},
 state:{subject:'entity',previous_record:'state',trigger_event:'event'},
 relation:{subject:'entity',object:'entity',trigger_event:'event',previous_record:'relation'},
 knowledge:{holder:'entity',trigger_event:'event',previous_record:'knowledge'},
 role_assignment:{subject:'entity'},
 revelation:{speaker:'entity',about_record:null},
 thread:{setup_records:null,actual_payoff:null},
 plan:{parent:'plan',realized_events:'event'},
 portrait:{subject:'entity'},
 analysis:{about:null},
 requirement:{targets:null}
}

export const referenceFields=type=>fields[type]??{}

// An author's archive title can be a hindsight judgment. A bounded
// reading uses the holder's stance, never guesses whether it is true.
export function beliefHeading(payload,name){
 const stance=({believes:'相信',doubts:'怀疑',denies:'否认',uncertain:'尚未确定'})[payload.stance]??'认为'
 const text=Array.from(payload.proposition.trim().replace(/。$/u,''))
 const claim=text.length>24?text.slice(0,23).join('')+'…':text.join('')
 return (name?name+' · ':'')+stance+'「'+claim+'」'
}

// Search only the references that can be followed in this projection.
// Keep the original graph intact for validation and later chapter selections.
export function searchablePayload(record,directory){
 const refs=referenceFields(record.type)
 const payload={...record.payload}
 if(record.type==='knowledge')delete payload.topic
 for(const key of Object.keys(refs)){
  const value=payload[key]
  if(Array.isArray(value))payload[key]=value.filter(id=>Object.hasOwn(directory,id))
  else if(value&&!Object.hasOwn(directory,value))delete payload[key]
 }
 return payload
}

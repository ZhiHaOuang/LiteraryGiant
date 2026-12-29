import {objectSchema} from './contracts.js'

// Flatten only the provider-facing form. The host still checks the original
// per-item decisions, constraint grounds, passage IDs and finding coverage.
export function singleLevel(parameters){
  const fields={}
  for(const group of Object.values(parameters.properties))
    for(const [ref,row] of Object.entries(group.properties))
      for(const [name,field] of Object.entries(row.properties)){
        if(field.type!=='object')fields[ref+'_'+name]=field
        else{
          const prefix=name==='performance_proof'?'proof':name
          for(const [member,value] of Object.entries(field.properties))
            fields[ref+'_'+prefix+'_'+member]=value
        }
      }
  return objectSchema(fields)
}

// Pin only field names and their allowed references before dispatch. The
// response cannot choose a different schema or supply its own set of rows.
export function verdictFields(request){
  if(!['lg-team-belief-verdict','lg-team-skill-verdict'].includes(request.purpose))return
  const {properties}=request.tools[0].parameters
  if(properties.items||properties.coverage)return
  return Object.fromEntries(Object.entries(properties).map(([key,field])=>[key,field.type==='array'?'passages':field.enum??null]))
}

export function readFields(input,fields,plan,diff){
  const rows={items:{},coverage:{}}
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('审查表须按给定编号逐项填写单层表单')
  const missing=Object.keys(fields).filter(k=>!Object.hasOwn(input,k))
  const extra=Object.keys(input).filter(k=>!Object.hasOwn(fields,k))
  if(missing.length||extra.length){
    // Echo expected fields and known wrapper names only. An arbitrary key
    // is model output and may itself contain manuscript text.
    const wrappers=extra.filter(k=>['items','coverage','approved','rejected','summary','decision'].includes(k))
    throw Error('审查表有遗漏或多余字段，须按给定编号逐项填写单层表单。'+
      (missing.length?'缺少 '+missing.slice(0,5).join('、')+(missing.length>5?' 等 '+missing.length+' 项':'')+'。':'')+
      (extra.length?'删除多余的 '+extra.length+' 个字段'+(wrappers.length?'（'+wrappers.join('、')+'）':'')+'，不要另交总评。':''))
  }
  for(const [key,choices] of Object.entries(fields)){
    const value=input[key]
    // A reviewer can point to a real record that is not eligible for this
    // finding. Keep the mismatch open below instead of losing other votes.
    const known=key.endsWith('_match')&&(plan.checks.some(p=>p.ref===value)||diff.review_items.some(r=>r.ref===value))
    const valid=choices==='passages'
      ?Array.isArray(value)&&value.length<=8&&value.every(v=>typeof v==='string'&&/^c[1-9]\d*p[1-9]\d*$/u.test(v))
      :typeof value==='string'&&value.trim()&&value.length<=300&&(!choices||choices.includes(value)||known)
    if(!Object.hasOwn(input,key)||!valid)throw Error('请按审查表填写 '+key+'，不得留空或引用其他编号')
    const [ref,name,member]=key.split('_')
    const group=ref.startsWith('r')?rows.items:rows.coverage
    const row=group[ref]??={}
    if(member){
      const part=row[name==='proof'?'performance_proof':name]??={}
      part[member]=value
    }else row[name]=value
  }
  return rows
}

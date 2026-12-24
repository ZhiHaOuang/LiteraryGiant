import React from 'react'

export function RegistrationField({label,name=label,children}){
  return <div role="group" aria-label={name}><dt>{label}</dt><dd>{children}</dd></div>
}

export function RegistrationValue({shape,value,compact=false}){
  if(value==null)return <span className="lg-reg-unknown">未知</span>
  if(shape.members)return <dl className="lg-reg-members">{shape.members.filter(m=>Object.hasOwn(value,m.id)&&(!compact||!Array.isArray(value[m.id])||value[m.id].length>0)).map(m=><div key={m.id}><dt>{m.label}</dt>
    <dd><RegistrationValue shape={m.shape} value={value[m.id]} compact={compact}/></dd></div>)}</dl>
  if(Array.isArray(value))return <span className="lg-reg-labels">{value.length?value.map(v=><b key={v}>{v}</b>):'空列表'}</span>
  if(shape.choices)return <span className="lg-reg-labels"><b>{value}</b></span>
  if(shape==='integer')return <span className="lg-reg-number">{value}</span>
  if(compact&&typeof value==='string'&&value.length>120)return <details className="lgd-dossier-passage"><summary>{Array.from(value).slice(0,64).join('')}…</summary><p>{value}</p></details>
  return <span>{value}</span>
}

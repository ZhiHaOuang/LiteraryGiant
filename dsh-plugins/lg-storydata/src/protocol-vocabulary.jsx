import React,{useId,useRef,useLayoutEffect} from 'react'
import {RegistrationField,RegistrationValue as Sample} from './registration-value.jsx'
import {protocolDomains} from './section-protocol.js'
import {ProtocolRail} from './protocol-rail.jsx'

const domainItems=Object.entries(protocolDomains).map(([id,label])=>({id,label}))

function CharacterExample({group}){
  const fields=group.fields
  if(fields.length===1&&fields[0].shape.members){
    const f=fields[0]
    return <div className="lg-example-record" role="group" aria-label={f.label+'示例'}>
      {[f.example,...f.additionalExamples??[]].map((value,i)=><Sample key={i} shape={f.shape} value={value}/>)}
    </div>
  }
  return <dl className="lg-example-record lg-example-fields">
    {fields.map(f=><RegistrationField key={f.id} label={f.label} name={f.label+'示例'}>
      {[f.example,...f.additionalExamples??[]].map((value,i)=><div className="lg-example-value" key={i}><Sample shape={f.shape} value={value}/></div>)}
    </RegistrationField>)}
  </dl>
}

export function ProtocolVocabulary({section,groups,group,facet,onSection,onGroup,onFacet}){
  const groupId=useId(),exampleId=useId(),detail=useRef(null)
  useLayoutEffect(()=>{if(detail.current)detail.current.scrollTop=0},[section,group?.id,facet?.id])
  return <div className="lg-protocol-browser" lang="zh-CN">
    <ProtocolRail domains label="资料分类" items={domainItems} selected={section} controls={groupId} onSelect={onSection}/>
    <div className="lg-protocol-group-column" id={groupId}>
      <ProtocolRail key={section} label={protocolDomains[section]+'分类'} items={groups} selected={group?.id} controls={exampleId} onSelect={onGroup}/>
    </div>
    <div className="lg-protocol-example" id={exampleId} role="region" aria-label={(group?.label??'')+'填写示例'} tabIndex={0} ref={detail}>
      {group&&(group.fields?<CharacterExample group={group}/>:facet&&<dl className="lg-example-record lg-example-fields">
          <div><dt><label htmlFor={exampleId+'-topic'}>示例主题</label></dt><dd>
            <select id={exampleId+'-topic'} value={facet.id} onChange={e=>onFacet(e.target.value)}>
              {group.facets.map(f=><option value={f.id} key={f.id}>{f.label}</option>)}
            </select></dd></div>
          <div><dt>填写内容</dt><dd>{facet.example}</dd></div>
        </dl>)}
    </div>
  </div>
}

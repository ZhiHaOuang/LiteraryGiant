import React,{useId,useRef,useLayoutEffect,useState} from 'react'
import contract from '../../lg-books/src/story-data/contract.json' with {type:'json'}
import {storyFieldLabels} from '../../lg-books/src/story-data/labels.js'
import {term} from './record-examples.js'
import {itemActions,valueLimits} from './registration.js'
import {itemExample} from './item-examples.js'
import {RegistrationValue as Sample} from './registration-value.jsx'
import {reviewedField} from './plot-environment-protocol.js'
import {protocolDomains} from './section-protocol.js'
import {ProtocolRail} from './protocol-rail.jsx'
import {colorFor} from './protocol-colors.js'

const domainItems=Object.entries(protocolDomains).map(([id,label])=>({id,label}))
const hints={label:'短词 ≤'+valueLimits.label,labels:'标签 ≤'+valueLimits.labels+' 项',integer:'非负整数',
  sentence:'单行 ≤'+valueLimits.sentence,text:'文本 ≤'+valueLimits.text}

function bookHint(property){
  if(property.anyOf)return '关联 ID · 可空'
  if(property.enum)return '单选 · '+property.enum.length+' 项'
  if(property.items)return (property.items.$ref?'关联 ID':'文本')+' ≤'+property.maxItems+' 项'
  return '文本 ≤'+property.maxLength
}

function ValueRow({label,hint,rule,children}){
  const [shown,setShown]=useState(false)
  const ruleId=useId()
  return <div className="lg-field-row" role="group" aria-label={label}>
    <dt>{label}</dt><dd>{children}</dd>
    <dd className="lg-field-hint">{rule?<button type="button" aria-label={label+' · '+hint}
      aria-expanded={shown} aria-controls={ruleId} onClick={()=>setShown(open=>!open)}>{hint}</button>:hint}</dd>
    {rule&&<dd id={ruleId} hidden={!shown} className="lg-field-options">{rule}</dd>}
  </div>
}

function ExampleRows({shape,value,label,quantity,optional,depth=0}){
  if(shape.members)return shape.members.map(member=>
    <ExampleRows key={member.id} shape={member.shape} value={value?.[member.id]} depth={depth+1} optional={optional||member.optional}
      label={depth?label+' · '+member.label:member.label}/>)
  const hint=shape.choices?'单选 · '+shape.choices.length+' 项':hints[shape]
  const rule=shape.choices?.join(' / ')??(shape==='labels'?'每项最多 '+valueLimits.label+' 个字符，不能重复。':null)
  return <ValueRow label={label} hint={[quantity,optional&&'选填',hint].filter(Boolean).join(' · ')} rule={rule}>
    <Sample shape={shape} value={value}/>
  </ValueRow>
}

function ItemSnapshot({field,point}){
  const values=point.values??[field.example]
  if(!values.length)return <div className="lg-protocol-sheet lg-protocol-field lg-reg-unknown">本次只留观察记录，主档未更新。</div>
  return <div className="lg-protocol-sheet lg-protocol-field" role="group" aria-label={point.at+' · '+field.label}>
    {values.map((value,i)=><dl key={i} className="lg-field-values lg-item-snapshot">
      {field.id==='knowledge'?<div>
        <dt>{value.target} · {value.topic}</dt>
        <dd>{value.conclusion}<span className="lg-reg-labels"><b>{value.method}</b><b>{value.stance}</b></span></dd>
      </div>:field.shape.members.filter(m=>Object.hasOwn(value,m.id)).map(m=><div key={m.id}>
        <dt>{m.label}</dt><dd><Sample shape={m.shape} value={value[m.id]}/></dd>
      </div>)}
    </dl>)}
  </div>
}

function BookRows({field}){
  const {properties}=contract.$defs[field.recordType]
  return Object.entries(properties).map(([id,property])=>{
    const value=field.example[id]
    const rule=property.enum?.map(term).join(' / ')??(property.items?.maxLength?'每项最多 '+property.items.maxLength+' 个字符。':null)
    return <ValueRow key={id} label={storyFieldLabels[id]??id} hint={bookHint(property)} rule={rule}>
      {value===null?'未指定':property.enum?term(value):<Sample shape="text" value={value}/>}
    </ValueRow>
  })
}

function GroupExample({group,showTerms}){
  const fields=group.fields??group.facets
  return <div className="lg-protocol-sheet">
    {fields.map(field=>{
      const shape=field.shape??'text',compound=field.recordType||shape.members
      const quantity=group.fields?(field.many?'可多条':'单条'):null
      return <div className="lg-protocol-field" key={field.id} role="group" aria-label={field.label+'示例'}>
        {compound&&fields.length>1&&<div className="lg-field-name">{field.label}{quantity&&<small>{quantity}</small>}</div>}
        {showTerms&&field.terms?.length>0&&<div className="lg-guide-terms">
          {field.terms.map(t=><span key={t}>{t}</span>)}
        </div>}
        {[field.example,...field.additionalExamples??[]].map((value,i)=><dl className="lg-field-values" key={i}>
          {group.reviewed?shape.members.map(m=>
            <ValueRow key={m.id} label={m.label} {...reviewedField(group.id,m.id)}>
              <Sample shape={m.shape} value={value[m.id]}/>
            </ValueRow>
          ):field.recordType?<BookRows field={field}/>:<ExampleRows shape={shape} value={value} label={field.label} quantity={quantity}/>}
        </dl>)}
      </div>
    })}
  </div>
}

function ProtocolBlock({item,index,current,section}){
  const [showTerms,setShowTerms]=useState(false),[showChanges,setShowChanges]=useState(false)
  const sheet=useId(),example=useId(),single=item.fields?.length===1?item.fields[0]:null
  const sample=itemExample(item),steps=sample?.points
  const [position,setPosition]=useState(-1)
  const point=showChanges&&steps?.at(position)
  return <div className="lg-protocol-block" data-group={item.id} role="region"
    aria-label={item.label+'填写示例'} data-current={current||undefined}>
    <div className="lg-protocol-heading"><i style={{background:colorFor(item,index)}}/>{item.label}
      {single?.shape.members&&<span>{single.label!==item.label&&single.label+' · '}{single.many?'可多条':'单条'}</span>}
      <small>{item.fields?'人物登记':item.reviewed?'已审 Main':item.id===section?'Books 记录':'创作参考'}</small>
      {steps&&<button type="button" aria-label={item.label+'变化示例'} aria-expanded={showChanges}
        aria-controls={example} onClick={()=>setShowChanges(v=>!v)}>{showChanges?'收起变化':'变化示例'}</button>}
      {item.facets&&item.id!==section&&<button type="button" aria-label={item.label+'词项'} aria-expanded={showTerms}
        aria-controls={sheet} onClick={()=>setShowTerms(v=>!v)}>{showTerms?'隐藏词项':'词项'}</button>}
    </div>
    {item.main&&<p className="lg-protocol-rule">{item.main}</p>}
    {steps&&<div id={example} hidden={!showChanges} className="lg-protocol-changes" role="radiogroup" aria-label={item.label+'示例时点'}>
      {steps.map(({at,op,summary},i)=><label key={at}>
        <input type="radio" name={example} checked={point===steps[i]} onChange={()=>setPosition(i)} aria-controls={sheet}/>
        <small>{at}</small><b>{op?itemActions[op]:'观察'}</b><span>{summary}</span>
      </label>)}
      <p>{item.history}</p>
    </div>}
    <div id={sheet} aria-live={point?'polite':undefined}>
      {point?<ItemSnapshot field={sample.field} point={point}/>:<GroupExample group={item} showTerms={showTerms}/>}
    </div>
  </div>
}

export function ProtocolVocabulary({section,groups,group,onSection,onGroup}){
  const groupId=useId(),exampleId=useId(),detail=useRef(null)
  // Rail changes position the reader. Scrolling updates the rail without snapping the reader back.
  const fromScroll=useRef(null),position=useRef(null),width=useRef(0)
  useLayoutEffect(()=>{
    const pane=detail.current
    if(!pane||!group)return
    const index=groups.indexOf(group),block=pane.children[index]
    function align(){
      if(!block)return
      pane.scrollTop=block.offsetTop-pane.firstElementChild.offsetTop
      position.current=pane.scrollTop
    }
    if(fromScroll.current!==group.id)align()
    fromScroll.current=null
    const rail=pane.previousElementSibling.firstElementChild
    const row=rail.querySelector('label[data-selected]')
    if(row){
      if(row.offsetTop<rail.scrollTop)rail.scrollTop=row.offsetTop
      else if(row.offsetTop+row.offsetHeight>rail.scrollTop+rail.clientHeight)
        rail.scrollTop=row.offsetTop+row.offsetHeight-rail.clientHeight
    }
    // Wrapping on a pane resize changes every preceding item's height.
    width.current=pane.clientWidth
    const observer=new ResizeObserver(()=>{
      if(width.current===pane.clientWidth)return
      width.current=pane.clientWidth
      align()
    })
    observer.observe(pane)
    return ()=>observer.disconnect()
  },[section,group?.id,groups])
  function follow({currentTarget:pane}){
    if(width.current!==pane.clientWidth||pane.scrollTop===position.current||!pane.children.length)return
    position.current=pane.scrollTop
    const line=pane.scrollTop+pane.clientHeight*.22
    const blocks=Array.from(pane.children)
    const block=pane.scrollTop+pane.clientHeight>=pane.scrollHeight-1?blocks.at(-1):
      blocks.findLast(node=>node.offsetTop<=line)??blocks[0]
    if(block.dataset.group!==group?.id){
      fromScroll.current=block.dataset.group
      onGroup(block.dataset.group)
    }
  }
  function jump(event){
    if(event.target!==event.currentTarget||event.altKey||event.ctrlKey||event.metaKey)return
    if(event.key!=='Home'&&event.key!=='End')return
    event.preventDefault()
    const pane=event.currentTarget
    pane.scrollTop=event.key==='Home'?0:pane.scrollHeight
    position.current=null
    follow(event)
  }
  return <div className="lg-protocol-browser" lang="zh-CN">
    <ProtocolRail domains label="资料分类" items={domainItems} selected={section} controls={groupId} onSelect={onSection}/>
    <div className="lg-protocol-group-column" id={groupId}>
      <ProtocolRail key={section} label={protocolDomains[section]+'分类'} items={groups} selected={group?.id} controls={exampleId} onSelect={onGroup}/>
    </div>
    <div className="lg-protocol-example" id={exampleId} role="region" aria-label={protocolDomains[section]+'协议内容'}
      tabIndex={0} ref={detail} onScroll={follow} onKeyDown={jump}>
      {groups.map((item,i)=><ProtocolBlock key={item.id} item={item} index={i} section={section} current={group?.id===item.id}/>)}
    </div>
  </div>
}

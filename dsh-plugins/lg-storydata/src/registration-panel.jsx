import { postJSON } from '../../shared/client-api.js'
import React,{useEffect,useId,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {getChatHistory,saveChatTurn,subscribeChatHistory} from './protocol-chat-history.js'
import {MessagesSquare} from 'lucide-react'
import {Conversation,ConversationBubble,ConversationContent,ConversationReply} from './components/ui/conversation'
import {PanelHeader} from './usage-card.jsx'
import {primitiveNames} from './registration.js'
import {isGuideOperation,protocolDomains,protocolGroups} from './section-protocol.js'

import {RegistrationValue as Sample} from './registration-value.jsx'
export {Sample}

function leaves(shape,path=[],labels=[],optional=false){
  if(shape.members)return shape.members.flatMap(m=>leaves(m.shape,[...path,m.id],[...labels,m.label],optional||m.optional))
  return [{id:path.join('.'),path,label:labels.join(' · '),shape,optional}]
}
function shapeName(shape){
  return shape.choices?'单选 · '+shape.choices.join(' / '):primitiveNames[shape]
}
async function editorRequest(action,options){
  const response=await postJSON('storydata', {action,options})
  const result=await response.json()
  if(!response.ok||!result.ok)throw Error(result.error||'协议请求失败')
  return result.value
}
function operationLabel(op){
  if(op.type==='add_guide_group')return op.group.label
  if(op.type==='add_guide_facet')return op.facet.label
  if(op.type==='add_guide_term')return op.term
  return op.type==='add_category'?op.category.label:op.type==='add_field'?op.field.label:op.option
}
function GuidePreview({op,catalog}){
  const group=op.type==='add_guide_group'?op.group:protocolGroups(catalog,op.section).find(g=>g.id===op.group)
  if(op.type==='add_guide_term'){
    const facet=group?.facets.find(f=>f.id===op.facet)
    return <p>{protocolDomains[op.section]} / {group?.label} / {facet?.label} · 新增词项「{op.term}」</p>
  }
  const facet=op.type==='add_guide_group'?group.facets[0]:op.facet
  return <div><strong>{protocolDomains[op.section]} / {group?.label} / {facet.label}</strong>
    <p>{facet.purpose}</p><p>{facet.terms.join(' · ')}</p>
    <div className="lg-reg-preview-sample"><small>示例</small><Sample shape={facet.shape??'text'} value={facet.example}/></div></div>
}
function Preview({op,catalog}){
  if(isGuideOperation(op))return <GuidePreview op={op} catalog={catalog}/>
  const target=catalog.categories.find(c=>c.id===op.category)
  if(op.type==='add_option'){
    const field=target?.fields.find(f=>f.id===op.field)
    const labels=[target?.label??op.category,field?.label??op.field]
    let shape=field?.shape
    for(const id of op.path){
      const member=shape?.members?.find(m=>m.id===id)
      labels.push(member?.label??id)
      shape=member?.shape
    }
    return <p>新增选项「{op.option}」 · {labels.join(' / ')}</p>
  }
  const category=op.type==='add_category'?op.category:null
  return <div><strong>{category?'新增类别 · '+category.label+'（'+(category.band==='inner'?'人物内在':'人物外在')+'）':'新增字段 · '+(target?.label??op.category)}</strong>
    {(category?category.fields:[op.field]).map(f=><div key={f.id} className="lg-reg-proposed-field">
      <strong>{f.label}</strong> <small>{f.many?'可登记多条':'单项'}</small>
      {leaves(f.shape).map(line=><div key={line.id}>{line.label&&line.label+' · '}{line.optional&&'可选 · '}{shapeName(line.shape)}</div>)}
      <div className="lg-reg-preview-sample"><small>示例</small><Sample shape={f.shape} value={f.example}/></div>
    </div>)}</div>
}
// The top gap uses the width of the floating caption, including after a font or pane resize.
function LabelInput({label,draft,setDraft,busy,onSend}){
  const id=useId()
  return <form className="lg-reg-composer" data-filled={draft.length>0||undefined} onSubmit={onSend}>
    <span aria-hidden="true" className="lg-input-notch">{label}</span>
    <label htmlFor={id} className="lg-input-caption">{Array.from(label,(letter,i)=>
      <span key={i} style={{'--letter':i}}>{letter}</span>)}</label>
    <textarea id={id} aria-label={label} rows={1} enterKeyHint="send" maxLength={1800} value={draft}
      onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{
        if(e.key!=='Enter'||e.shiftKey||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
        e.preventDefault()
        if(draft.trim()&&!busy)e.currentTarget.form.requestSubmit()
      }}/>
  </form>
}

function recentConversation(turns,section){
  return turns.filter(t=>(t.section??'people')===section).slice(-3).flatMap(turn=>{
    const location=[turn.selection?.group,turn.selection?.facet].filter(Boolean).join('/')
    const lines=[(location?'作者（'+location+'）':'作者')+'：'+turn.request]
    if(turn.reply){
      const operation=turn.proposal?.operation
      lines.push(['助手：'+turn.reply,turn.outcome,operation&&JSON.stringify(operation)].filter(Boolean).join('\n'))
    }
    return lines
  }).map(line=>line.slice(0,1800))
}

export function ProtocolChat({catalog,onApplied,selection,onReviewSelection}){
  const {turns,storageWarning}=useSyncExternalStore(subscribeChatHistory,getChatHistory)
  const [draft,setDraft]=useState({text:'',selection:null}),[active,setActive]=useState(null)
  const [latest,setLatest]=useState(null)
  // Hover can change the browser while the author is composing. Bind the draft at its first input.
  const scope=draft.selection??selection
  const groups=useMemo(()=>protocolGroups(catalog,scope.section),[catalog,scope.section])
  const group=groups.find(g=>g.id===scope.group)
  const caption=protocolDomains[scope.section]+'协议'+(group?' · '+group.label:'')
  const changeDraft=text=>setDraft(old=>({text,selection:text.trim()?old.selection??selection:null}))
  const lock=useRef(false),log=useRef(null),follow=useRef(true)
  useEffect(()=>{
    if(follow.current&&log.current)log.current.scrollTop=log.current.scrollHeight
  },[turns,active])
  useEffect(()=>{
    const el=log.current
    const observer=new ResizeObserver(()=>{if(follow.current)el.scrollTop=el.scrollHeight})
    observer.observe(el.firstElementChild)
    return ()=>observer.disconnect()
  },[])
  async function send(event){
    event.preventDefault()
    const message=draft.text.trim()
    if(lock.current||!message)return
    const turn={id:crypto.getRandomValues(new Uint32Array(4)).join('-'),created:Date.now(),section:scope.section,selection:scope,request:message}
    const context=recentConversation(turns,scope.section)
    lock.current=true;setActive(turn.id);setLatest(turn.id);follow.current=true
    setDraft({text:'',selection:null});saveChatTurn(turn)
    try{
      const answer=await editorRequest('protocolChat',{revision:catalog.revision,message,context,selection:scope})
      if(answer.type==='proposal'){
        const proposal=answer.proposal
        saveChatTurn({...turn,reply:'修改提议 · '+operationLabel(proposal.operation),proposal})
      }else saveChatTurn({...turn,reply:answer.text})
    }catch(error){saveChatTurn({...turn,reply:error.message})}
    finally{lock.current=false;setActive(null)}
  }
  async function apply(turn){
    if(lock.current||(turn.section??'people')!==selection.section||turn.outcome||turn.proposal.revision!==catalog.revision)return
    lock.current=true;setActive(turn.id)
    try{
      const next=await editorRequest('protocolApply',{token:turn.proposal.token})
      saveChatTurn({...turn,error:'',outcome:'已应用，协议版本 '+next.revision+'。'})
      onApplied(next)
    }catch(e){
      if(/已过期|已更新/.test(e.message))saveChatTurn({...turn,error:'',outcome:e.message})
      else saveChatTurn({...turn,error:e.message})
    }finally{lock.current=false;setActive(null)}
  }
  return <aside className="lg-reg-chat" aria-label="Protocol Assistant">
    <PanelHeader title="Protocol Assistant" icon={<MessagesSquare size={15} strokeWidth={1.6} aria-hidden="true"/>}/>
    <div className="lg-reg-log" ref={log} role="log" aria-label="Protocol conversation" aria-live="polite" lang="zh-CN"
      onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.clientHeight-el.scrollTop<28}}>
      <Conversation>
        {!turns.length&&<ConversationBubble variant="muted"><ConversationContent>可以问我当前分类怎么填，也可以告诉我想增加什么。</ConversationContent></ConversationBubble>}
        {turns.map(turn=><React.Fragment key={turn.id}>
          <ConversationBubble align="end" sentAt={new Date(turn.created).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}>
            <ConversationContent className="lg-reg-request" animated={turn.id===latest} aria-label="Your request" dir="auto">{turn.request}</ConversationContent>
          </ConversationBubble>
          <ConversationBubble variant="muted">
            {turn.id===latest&&!turn.proposal
              ? <ConversationReply className="lg-reg-answer" aria-label="Assistant response" thinking={!turn.reply&&active===turn.id}>{turn.reply??'尚未收到回复。'}</ConversationReply>
              : <ConversationContent className="lg-reg-answer" aria-label="Assistant response" dir="auto">
                <p>{turn.reply??'尚未收到回复。'}</p>
                {turn.proposal&&<div className="lg-reg-preview"><Preview op={turn.proposal.operation} catalog={catalog}/>
                  {turn.outcome?<p className="lg-reg-outcome">{turn.outcome}</p>:
                    turn.proposal.revision!==catalog.revision?<p className="lg-reg-outcome">协议已更新，请重新提议。</p>:
                    (turn.section??'people')!==selection.section?<div className="lg-reg-actions">
                      <button data-slot="button" type="button" onClick={()=>onReviewSelection(turn.selection??{section:turn.section??'people'})}>查看待确认提议</button>
                    </div>:<div className="lg-reg-actions">
                      <button type="button" data-slot="button" disabled={active!==null} onClick={()=>apply(turn)}>Apply</button>
                      <button type="button" data-slot="button" disabled={active!==null} onClick={()=>saveChatTurn({...turn,error:'',outcome:'已取消提议。'})}>Discard</button>
                    </div>}
                  {turn.error&&<p role="alert">{turn.error}</p>}
                </div>}
              </ConversationContent>}
          </ConversationBubble>
        </React.Fragment>)}
      </Conversation>
    </div>
    <footer>{storageWarning&&<p role="alert">{storageWarning}</p>}
      <LabelInput label={caption} draft={draft.text} setDraft={changeDraft} onSend={send} busy={active!==null}/>
    </footer>
  </aside>
}

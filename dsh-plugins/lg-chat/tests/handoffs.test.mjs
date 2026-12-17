import test from 'node:test'
import assert from 'node:assert/strict'
import {watchHandoffs} from '../src/handoffs.js'

function snapshot(value){
 const listeners=new Set()
 return {getSnapshot:()=>value,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
  update(next){value=next;for(const listener of listeners)listener()},size:()=>listeners.size}
}
const tab={sessionId:'parent',kind:'subagent',tabId:'tasks'}
const member={id:'lg-member-test',parentId:tab.sessionId,origin:'subagent',running:true}
function host({expanded=false,existing=false}={}){
 const events=new EventTarget(),list=snapshot({byId:{}}),hidden=[]
 let readings=0
 const side={mounted:snapshot(tab.sessionId),openTabs:snapshot(existing?[tab]:[]),
  active:()=>tab,isExpanded:()=>expanded,hide:id=>hidden.push(id)}
 const dispose=watchHandoffs(tab.sessionId,list,side,()=>{readings++},events)
 return {hidden,events,list,side,dispose,readings:()=>readings,
  spawn:(child=member)=>list.update({byId:{[child.id]:child}}),
  open:async()=>{expanded=true;side.openTabs.update([tab]);await Promise.resolve()}}
}

test('the first LG handoff refreshes promptly and only parks the newly auto-opened task tab once',async()=>{
 const h=host()
 h.spawn()
 await h.open()
 assert.deepEqual(h.hidden,['tasks'])
 h.spawn({...member,running:false})
 assert.equal(h.readings(),2)
 await h.open()
 assert.equal(h.hidden.length,1)
 h.dispose()
 assert.equal(h.list.size(),0)
 assert.equal(h.side.openTabs.size(),0)
})

test('resizing the workspace or opening execution details does not request the Tasks sidebar',async()=>{
 const h=host()
 h.spawn()
 h.events.closest=selector=>selector.includes('.lgc-divider')
 h.events.dispatchEvent(new Event('pointerdown'))
 await h.open()
 assert.deepEqual(h.hidden,['tasks'])
 h.dispose()
})

test('existing tabs, manual navigation, session switches, unrelated spawns and teardown are never hidden',async()=>{
 for(const which of ['expanded','existing','pointerdown','keydown','another','switch','ordinary','disposed']){
  const h=host({[which]:true})
  h.spawn(which==='ordinary'?{...member,id:'native-child'}:which==='another'?{...member,parentId:'other'}:member)
  if(which==='pointerdown'||which==='keydown')h.events.dispatchEvent(new Event(which))
  if(which==='switch')h.side.mounted.update('other')
  if(which==='disposed')h.dispose()
  await h.open()
  assert.deepEqual(h.hidden,[],which)
  h.dispose()
 }
})

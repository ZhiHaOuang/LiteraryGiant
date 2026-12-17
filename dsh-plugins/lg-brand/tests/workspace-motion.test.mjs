import test from 'node:test'
import assert from 'node:assert/strict'
import {bindWorkspaceBooks} from '../src/workspace-navigation.js'
import {scopePreviewLayout} from '../src/preview-layout.js'

test('only bundled preview hiding rules change, including delayed and narrow styles',()=>{
 const nav='._host_navigator',narrow=':not(._host_wholePage)'
 const full=mode=>':has(> '+nav+mode+') > :not('+nav+')'
 const rule=mode=>({selectorText:full(mode),style:{length:1,visibility:'hidden'}})
 const fill=rule('._host_fill'),small=rule(narrow),unrelated=rule('._other_fill'),changed=rule('._host_fill')
 changed.style.length=2
 let deliver,active=false
 class Observer{
  constructor(fn){deliver=fn}
  observe(){active=true}
  disconnect(){active=false}
 }
 const style={localName:'style',textContent:fill.selectorText,sheet:{cssRules:[fill,{cssRules:[small]},unrelated,changed]}}
 const doc={head:{querySelectorAll:()=>[]},defaultView:{MutationObserver:Observer}}
 const stop=scopePreviewLayout(doc)
 assert.ok(active)
 deliver([{addedNodes:[{localName:'link'},style]}])
 assert.ok(!active)
 assert.equal(fill.selectorText,':not('+nav+'):has(~ '+nav+'._host_fill)')
 assert.equal(small.selectorText,':not('+nav+'):has(~ '+nav+narrow+')')
 assert.equal(unrelated.selectorText,full('._other_fill'))
 assert.equal(changed.selectorText,full('._host_fill'))
 doc.head.querySelectorAll=()=>[style]
 const other=scopePreviewLayout(doc)
 other()
 assert.ok(fill.selectorText.includes('~'))
 small.selectorText='.new-version'
 stop()
 assert.equal(fill.selectorText,full('._host_fill'))
 assert.equal(small.selectorText,'.new-version')
})

test('content changes leave sidebar rows alone and recycled workspace links stay correct',async t=>{
 let observer,scans=0,reads=0
  const window=new EventTarget(),document=Object.assign(new EventTarget(),{body:{children:[]}})
 window.MutationObserver=class{
  constructor(fn){observer=fn}
  observe(){}
  disconnect(){observer=null}
 }
 const attrs=new Map()
 const label={isConnected:true,getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)}
 let key='workspace:a'
 const row={matches:()=>key.startsWith('workspace:'),closest:()=>row,querySelector:()=>label,getAttribute:()=>key,
  setAttribute(){},removeAttribute(){}}
 document.querySelectorAll=()=>{scans++;return [row]}
 const workspaces={list:{subscribe:()=>()=>{},getSnapshot:()=>{reads++;return {items:[{workspaceId:'a',path:'/book'}]}}}}
 const stop=bindWorkspaceBooks({window,document,workspaces,readBooks:async()=>[{path:'/book'}]})
 t.after(stop)
 window.dispatchEvent(new Event('focus'))
 await new Promise(setImmediate)
 assert.ok(attrs.has('data-lg-book-link'))
 const baseline=reads
 for(let i=0;i<100;i++)observer([{target:{},addedNodes:[{nodeType:3}]}])
 assert.equal(scans,1)
 assert.equal(reads,baseline)
  const card={nodeType:1,matches:s=>s==='span',querySelector:s=>s.includes('[role="button"]'),setAttribute:k=>{card.hiddenBy=k}}
  observer([{target:document.body,addedNodes:[card]}])
  assert.equal(card.hiddenBy,undefined,'ordinary hover previews stay visible')
  row.nextElementSibling={matches:s=>s==='span[role="status"]'}
  observer([{target:document.body,addedNodes:[card]}])
  assert.equal(card.hiddenBy,'data-lg-book-preview')
  assert.equal(scans,1,'mounting a portal must not rescan all workspace rows')
 key='workspace:other'
 observer([{target:row,addedNodes:[]}])
 assert.ok(!attrs.has('data-lg-book-link'))
 key='workspace:a'
 observer([{target:row,addedNodes:[]}])
 assert.ok(attrs.has('data-lg-book-link'))
 key='session:b'
 observer([{target:row,addedNodes:[]}])
 assert.ok(!attrs.has('data-lg-book-link'))
})

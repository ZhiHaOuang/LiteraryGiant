import assert from 'node:assert/strict'
import {test} from 'node:test'

test('protocol conversations survive reload, merge concurrent turns and preserve unanswered requests',async t=>{
  const entries=new Map()
  const key='lg.storydata.protocol.turn.v1.'
  const browser=new EventTarget()
  const disk={get length(){return entries.size},key:i=>[...entries.keys()][i],getItem:k=>entries.get(k)??null,
    setItem:(k,v)=>entries.set(k,v)}
  for(const [name,value] of Object.entries({localStorage:disk,window:browser})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>{
      if(previous)Object.defineProperty(globalThis,name,previous)
      else Reflect.deleteProperty(globalThis,name)
    })
  }
  const first=await import('../src/protocol-chat-history.js?first')
  const other=await import('../src/protocol-chat-history.js?other')
  const turn={id:'turn-a',request:'新增字段',created:1}
  const second={id:'turn-b',request:'扩充选项',created:2}
  first.saveChatTurn(turn)
  other.saveChatTurn(second)
  let notified=0
  const stop=first.subscribeChatHistory(()=>notified++)
  assert.deepEqual(first.getChatHistory().turns,[turn,second])
  const proposed={...turn,reply:'修改提议',proposal:{token:'preview',revision:0,operation:{type:'add_option',path:[],option:'新选项'}}}
  first.saveChatTurn(proposed)
  assert.equal(notified,1)
  const resolved={...proposed,outcome:'已取消提议。'}
  other.saveChatTurn(resolved)
  const update=Object.assign(new Event('storage'),{key:key+turn.id,newValue:disk.getItem(key+turn.id)})
  browser.dispatchEvent(update)
  assert.equal(notified,2)
  assert.deepEqual(first.getChatHistory().turns,[resolved,second])
  stop()
  entries.set(key+'broken','{')
  const restored=await import('../src/protocol-chat-history.js?reload')
  assert.deepEqual(restored.getChatHistory().turns,[resolved,second])
  t.mock.method(disk,'setItem',()=>{throw Error('Quota exceeded')})
  const transient={...second,reply:'保存空间不足'}
  restored.saveChatTurn(transient)
  assert.deepEqual(restored.getChatHistory().turns,[resolved,transient])
  assert.match(restored.getChatHistory().storageWarning,/本机存储/)
})

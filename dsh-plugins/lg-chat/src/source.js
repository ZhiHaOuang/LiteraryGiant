import {emptyBoard} from './board.js'
export function createBoardSource(sessionId,{request=fetch,interval=1000,visible=()=>typeof document==="undefined"||!document.hidden}={}){
  let value={revision:0,board:emptyBoard(),history:[],activity:[],members:[],teamsAvailable:false,loading:!!sessionId,error:null}
  let timer,controller,serial=0,disposed=false,saving=false
  const listeners=new Set()
  const publish=next=>{if(disposed||JSON.stringify(next)===JSON.stringify(value))return;value=next;for(const fn of listeners)fn()}
  const schedule=()=>{clearTimeout(timer);if(listeners.size&&sessionId&&!disposed)timer=setTimeout(()=>{if(visible())void refresh();else schedule()},interval)}
  async function call(action,extra={}){
    clearTimeout(timer)
    const ticket=++serial
    controller?.abort();controller=new AbortController()
    try{
      const response=await request('/api/lg/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,sessionId,...extra}),signal:controller.signal})
      const payload=await response.json()
      if(!response.ok||!payload.ok)throw Error(payload.error||'无法读取工作面板')
      if(ticket===serial)publish({...payload.value,loading:false,error:null})
      return payload.value
    }catch(error){if(ticket===serial&&!disposed&&error.name!=='AbortError')publish({...value,loading:false,error:error.message});throw error}
  }
  async function refresh(){
    if(!sessionId||disposed||saving)return
    try{await call('read',{visible:visible()});schedule()}catch{schedule()} // Retain last good data; resume automatically after transient disconnects.
  }
  return {getSnapshot:()=>value,subscribe(fn){listeners.add(fn);if(listeners.size===1)void refresh();return()=>{listeners.delete(fn);if(!listeners.size){clearTimeout(timer);++serial;controller?.abort()}}},
    refresh,async painted(reportKey){
      if(!sessionId || disposed || !visible())return
      // A render receipt must not abort a save or invalidate a pending board read.
      await request('/api/lg/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'plan-painted',sessionId,reportKey})}).catch(()=>{})
    },async save(revision,board){
      if(saving)throw Error('已有计划正在保存，请稍后重试')
      saving=true
      try{return await call('update',{revision,board})}finally{saving=false;schedule()}
    },
    dispose(){disposed=true;++serial;clearTimeout(timer);controller?.abort();listeners.clear()}}
}

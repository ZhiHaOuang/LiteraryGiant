// A visible work panel can acknowledge the committed plan after paint. Headless runs have no dependency on UI.
export function createPlanPresentation({now=Date.now,visibleFor=5000,timeout=6000}={}){
  const viewers=new Map(),waiting=new Map()
  function visible(id){
    const time=now()
    for(const [key,last] of viewers)if(time-last>=visibleFor)viewers.delete(key)
    viewers.set(id,time)
  }
  function wait(id,key,signal){
    signal?.throwIfAborted()
    const last=viewers.get(id)
    if(last===undefined || now()-last>=visibleFor)return Promise.resolve({status:'no-view'})
    return new Promise((resolve,reject)=>{
      function done(status){
        clearTimeout(timer);signal?.removeEventListener('abort',abort);waiting.delete(key)
        if(status==='aborted')reject(signal.reason)
        else resolve(status==='painted'?{status,at:now()}:{status})
      }
      const abort=()=>done('aborted')
      const timer=setTimeout(()=>done('unobserved'),timeout)
      waiting.set(key,{id,done})
      signal?.addEventListener('abort',abort,{once:true})
    })
  }
  function painted(id,key){
    const attempt=waiting.get(key)
    if(attempt && attempt.id===id)attempt.done('painted')
  }
  function close(){
    for(const attempt of waiting.values())attempt.done('unobserved')
    viewers.clear()
  }
  return {visible,wait,painted,close}
}

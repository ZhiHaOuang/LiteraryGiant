import {emptyBoard} from './board.js'
export function createBoardSource(sessionId,{request=fetch,interval=1000,visible=()=>typeof document==="undefined"||!document.hidden}={}){
  let value={revision:0,board:emptyBoard(),history:[],activity:[],members:[],teamsAvailable:false,loading:!!sessionId,error:null}
  let timer,controller,serial=0,disposed=false,saving=false
  const listeners=new Set()
  async function bookAction(input){
    const response=await request('/api/lg/books',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})
    const payload=await response.json()
    if(!response.ok||!payload.ok)throw Error(payload.error||'未能核对章节候选')
    return payload.value
  }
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
    },async characterStudy(action,revision,extra,signal){
      if(action!=='cancel'&&(disposed||saving||value.error||!value.characterStudies||value.revision!==revision))throw Error('请重新读取当前会话')
      const response=await request('/api/lg/chat',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({...extra,sessionId,revision,action:'character-'+action}),signal})
      const payload=await response.json()
      if(!response.ok||!payload.ok)throw Error(payload.error||'未能完成人物推演')
      return payload.value
    },async compareTrial(reviewId,revision,response){
      if(disposed||saving||value.error||value.revision!==revision||value.trial?.id!==reviewId)throw Error('请重新核对试稿')
      const r=await request('/api/lg/chat',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({action:'trial-compare',reviewId,sessionId,revision,response})})
      const payload=await r.json()
      if(!r.ok||!payload.ok)throw Error(payload.error||'未能打开两稿对照')
      if(response)await refresh()
      return payload.value
    },async trialAcceptance(id,confirmation){
      const {trial,bookPath:path}=value
      if(disposed||saving||value.error||value.review||!path||trial?.id!==id||!trial.saved||
        trial.publication!=='candidate'||trial.revision!==value.revision)throw Error('请重新核对当前试稿版本')
      const {document,saved:version}=trial
      if(!confirmation){
        const snapshot=await bookAction({path,document,version,action:'manuscript'})
        if(snapshot.selected.content!==trial.text||snapshot.selected.state!=='candidate'||snapshot.document.id!==document||
          snapshot.document.kind!=='chapter')throw Error('候选或目标正文已变化')
        const input={path,document,version,token:snapshot.token,operation:crypto.randomUUID()}
        const review=await bookAction({...input,action:'acceptance-review'})
        if(!review?.reviewToken||!Object.hasOwn(review,'supervision'))throw Error('未收到采用预览')
        return {id,input:{...input,reviewToken:review.reviewToken},original:snapshot.document.content,
          title:snapshot.document.title,supervision:review.supervision}
      }
      const {input}=confirmation
      if(confirmation.id!==id||input.path!==path||input.document!==document||input.version!==version||
        !input.reviewToken||confirmation.supervision?.reports.some(r=>r.conflicts.length))
        throw Error('采用范围已变化或存在未处理冲突')
      saving=true
      try{return await bookAction({...input,action:'accept'})}
      finally{saving=false;await refresh()}
    },async saveTrial(reviewId,revision,retain=false){
      if(saving||disposed||value.error||value.revision!==revision||value.trial?.id!==reviewId)throw Error('请重新核对当前试稿版本')
      saving=true
      try{
        const response=await request('/api/lg/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:retain?'retain-trial':'save-trial',sessionId,reviewId,revision})})
        const payload=await response.json()
        if(!response.ok||!payload.ok)throw Error(payload.error||'未能保存试稿')
        return payload.value
      }finally{saving=false;await refresh()}
    },async save(revision,board){
      if(saving)throw Error('已有计划正在保存，请稍后重试')
      saving=true
      try{return await call('update',{revision,board})}finally{saving=false;schedule()}
    },
    dispose(){disposed=true;++serial;clearTimeout(timer);controller?.abort();listeners.clear()}}
}

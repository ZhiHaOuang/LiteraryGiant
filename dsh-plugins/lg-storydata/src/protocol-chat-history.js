// Each turn has its own key so replies from separate panes never replace another conversation turn.
const prefix='lg.storydata.protocol.turn.v1.'
const listeners=new Set()
let snapshot=null
let storageWarning=''

function readTurn(raw){
  try{
    const turn=JSON.parse(raw)
    return turn && typeof turn.id==='string' && Number.isFinite(turn.created) && typeof turn.request==='string'?turn:null
  }catch{return null}
}

export function getChatHistory(){
  if(snapshot)return snapshot
  const turns=[]
  try{
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i)
      if(!key?.startsWith(prefix))continue
      const turn=readTurn(localStorage.getItem(key))
      if(turn)turns.push(turn)
    }
  }catch{storageWarning='当前无法读取本机对话记录。'}
  turns.sort((a,b)=>a.created-b.created || a.id.localeCompare(b.id))
  snapshot={turns,storageWarning}
  return snapshot
}

function publish(turn){
  const turns=getChatHistory().turns.filter(previous=>previous.id!==turn.id)
  turns.push(turn)
  turns.sort((a,b)=>a.created-b.created || a.id.localeCompare(b.id))
  snapshot={turns,storageWarning}
  for(const listener of listeners)listener()
}

function sync(event){
  if(!event.key?.startsWith(prefix)||!event.newValue)return
  const turn=readTurn(event.newValue)
  if(turn)publish(turn)
}

export function subscribeChatHistory(listener){
  listeners.add(listener)
  if(listeners.size===1){
    window.addEventListener('storage',sync)
    // Another window may have written messages while this panel was closed.
    if(!storageWarning)snapshot=null
  }
  return ()=>{
    listeners.delete(listener)
    if(!listeners.size)window.removeEventListener('storage',sync)
  }
}

export function saveChatTurn(turn){
  try{localStorage.setItem(prefix+turn.id,JSON.stringify(turn))}
  catch{storageWarning='本机存储不可用，最新消息仅保留在本次窗口中。'}
  publish(turn)
}

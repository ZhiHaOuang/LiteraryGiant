import {postJSON} from '../../../shared/client-api.js'

// One stream per visible book. A reconnect always starts with the current
// revisions, so edits made while hidden or disconnected cannot be missed.
export function observeStory(path,onVersion,{post=postJSON,view=document,unavailable}={}){
 let active,retry,delay=1000
 function disconnect(){
  clearTimeout(retry)
  active?.abort()
 }
 async function connect(){
  disconnect()
  if(view.hidden)return
  active=new AbortController()
  const {signal}=active
  try{
   const response=await post('books',{action:'story-watch',path},signal)
   if(response.ok){
    let pending=''
    for await(const chunk of response.body.pipeThrough(new TextDecoderStream())){
     if(signal.aborted)return
     const lines=(pending+chunk).split('\n')
     pending=lines.pop()
     for(const line of lines){
      if(signal.aborted)return
      const stamp=JSON.parse(line)
      if(!stamp.book_id||!stamp.data_revision||!stamp.outline_revision)throw Error('缺少故事资料版本')
      delay=1000
      onVersion(stamp)
     }
    }
   }
  }catch{ /* An aborted stream is expected on hide or navigation. */ }
  if(signal.aborted)return
  unavailable?.()
  // Only reconnect on transport failure. Never expire or reload pages on a timer.
  retry=setTimeout(connect,delay)
  delay=Math.min(60000,delay*2)
 }
 view.addEventListener('visibilitychange',connect)
 connect()
 return ()=>{view.removeEventListener('visibilitychange',connect);disconnect()}
}

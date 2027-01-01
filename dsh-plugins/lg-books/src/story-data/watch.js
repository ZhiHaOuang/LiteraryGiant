import {watch} from 'node:fs'
import {dirname} from 'node:path'
import {containedFile,openBook} from '../read.js'
import {sourceRevision} from './read-model.js'
import {digest} from './validate.js'

// Main is a separate, reviewed projection. Its heads can advance without a
// change to the extracted records. Both versions must come from one snapshot.
function revisions(directory){
 const book=openBook(directory)
 try{
  const {db,project}=book
  const hasMain=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_heads'").get()
  const heads=hasMain?db.prepare('SELECT id,module,revision FROM lg_outline_heads ORDER BY id,module').all():[]
  return JSON.stringify({book_id:project.project_id,data_revision:sourceRevision(book),outline_revision:digest(heads)})
 }finally{book.close()}
}

// Watch the directory, not a database inode: SQLite commits can land in a
// WAL, and external writers do not necessarily run inside the Cordis host.
export function watchStory(directory,signal){
 signal.throwIfAborted()
 const file=containedFile(directory,'.literarygiant/story.sqlite3',2_000_000_000)
 const folder=dirname(file),handles=new Map()
 let pending,followup,previous,stream
 function close(){
  for(const handle of handles.values())handle.close()
  handles.clear()
  clearTimeout(pending)
  clearTimeout(followup)
  signal.removeEventListener('abort',close)
  stream?.close()
  stream=null
 }
 function observe(path){
  if(handles.has(path))return
  try{
   const handle=watch(path,{persistent:false},(type,name)=>{
    if(!stream||handles.get(path)!==handle||path===folder&&name&&!/^story\.sqlite3(?:-wal|-journal)?$/.test(name))return
    if(type==='rename'&&path!==folder){handle.close();handles.delete(path)}
    // Batch one transaction's file events. Nothing runs while the book is idle.
    if(!pending)pending=setTimeout(check,80)
   })
   handle.on('error',close)
   handles.set(path,handle)
   return true
  }catch(error){
   if(path!==file+'-wal'||error.code!=='ENOENT')throw error
  }
 }
 function check(){
  clearTimeout(followup)
  pending=null
  try{
   // macOS directory events alone can miss writes to an already-open WAL.
   const added=observe(file)
   if(observe(file+'-wal')||added){
    // Let the new watcher start before publishing a snapshot. A reader can
    // commit its next edit in the same microtask that receives this version.
    pending=setTimeout(check,0)
    return
   }
   const next=revisions(directory)
   if(next!==previous){
    previous=next
    stream.enqueue(new TextEncoder().encode(next+'\n'))
    // The client can commit immediately after a snapshot, before macOS
    // delivers WAL notifications. Recheck once, never poll an idle book.
    followup=setTimeout(()=>{if(stream&&!pending)check()},200)
   }
  }catch{close()} // reconnect and take a fresh snapshot after a busy/replaced file
 }
 const body=new ReadableStream({
  start(controller){
   stream=controller
   observe(folder)
   signal.addEventListener('abort',close,{once:true})
   check()
  },
  cancel(){stream=null;close()}
 })
 return new Response(body,{headers:{'content-type':'application/x-ndjson','cache-control':'no-store'}})
}

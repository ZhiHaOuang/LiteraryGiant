import {chapterNoteLimit} from './board.js'
import {constants,closeSync,fstatSync,openSync,readSync,readdirSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {open,realpath} from 'node:fs/promises'
import {join} from 'node:path'

const maxBytes=192*1024
const safeLink=/^plans\/[\p{L}\p{N} _-]{1,120}\.md$/u
export function linkedPlan(text){
  const refs=[...text.matchAll(/\[[^\]\n]{1,200}\]\((?:\.\/)?(plans\/[^)\n]+)\)/g)]
  return refs.map(m=>m[1]).filter(path=>safeLink.test(path)).at(-1)
}

export function parseChapterPlan(text,currentNumber){
  const arcs=[],assigned=new Set()
  let arc,columns,fenced=false
  for(const raw of text.split('\n')){
    const line=raw.trim().replace(/\*\*/g,'')
    if(/^```/.test(line)){fenced=!fenced;continue}
    if(fenced)continue
    const heading=line.match(/^#{1,6}\s+(第[一二三四五六七八九十\d]+幕)\s*[：:·—-]?\s*(.+?)[（(]\s*(?:第\s*)?(\d{1,6})\s*[—–~～至-]\s*(\d{1,6})\s*章?\s*[）)]\s*$/)
    if(heading){
      const [,label,title,start,end]=heading
      if(arcs.length>=24||+start<1||+start>+end||title.length>140)return []
      arc={id:'plan-arc-'+start,title:label+' '+title,note:'',status:'planned',chapters:[],start:+start,end:+end}
      arcs.push(arc);columns=null;continue
    }
    if(/^#/.test(line))arc=undefined
    if(arc&&/^(?:任务|梗概|核心事件)[：:]/.test(line))arc.note=line.replace(/^[^：:]+[：:]\s*/,'').slice(0,1000)
    if(!line.startsWith('|')||!line.endsWith('|')){columns=null;continue}
    const cells=line.slice(1,-1).split('|').map(v=>v.trim())
    if(!columns){
      const num=cells.findIndex(s=>/^(?:章|章节|章号)$/.test(s)),title=cells.findIndex(s=>/^(?:标题建议|标题|章名|章节标题)$/.test(s)),note=cells.findIndex(s=>/^(?:核心事件|本章内容|主要事件|章节内容)$/.test(s))
      if(Math.min(num,title,note)>=0)columns={num,title,note}
      continue
    }
    const match=cells[columns.num]?.match(/^(?:第\s*)?(\d{1,6})\s*章?$/)
    if(!match)continue
    const number=+match[1],parents=arcs.filter(a=>a.start<=number&&number<=a.end)
    if(parents.length!==1||assigned.has(number)||assigned.size>=120||parents[0].chapters.length>=40)return []
    const title=cells[columns.title],note=cells[columns.note]
    if(!title||!note)continue
    assigned.add(number)
    const parent=parents[0],status=number===currentNumber?'current':'planned'
    if(status==='current')parent.status='current'
    parent.chapters.push({id:'plan-ch-'+number,number,title:title.slice(0,160),note:note.slice(0,chapterNoteLimit),status})
  }
  return arcs.filter(a=>a.chapters.length).map(({start,end,...beat})=>beat)
}

// A continuation can consult one existing proposal covering the next chapter.
// Only an exact numeric plan filename is eligible. Never follow a link or
// install the proposal on the board. Recheck its content on each source check.
export function continuationOutline(root,after,books){
  if(!Number.isSafeInteger(after)||after<1||!books?.list().some(b=>!b.error&&!b.archived&&b.path===root))return null
  const dir=join(root,'plans'),next=after+1
  let fd
  try{
    if(realpathSync(dir)!==dir)return null
    const candidates=readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
      const m=entry.isFile()&&/^plan-(\d{1,6})-(\d{1,6})\.md$/u.exec(entry.name)
      return m&&+m[1]<=next&&next<=+m[2]?[{file:'plans/'+entry.name,from:+m[1],to:+m[2]}]:[]
    }).sort((a,b)=>b.from-a.from||a.to-b.to||a.file.localeCompare(b.file))
    if(!candidates.length)return null
    const candidate=candidates[0],file=join(root,candidate.file)
    fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.size>maxBytes||realpathSync(file)!==file)return null
    const bytes=Buffer.alloc(stat.size+1),size=readSync(fd,bytes,0,bytes.length,0)
    if(size!==stat.size)throw Error('已有规划正在变化，请重新准备')
    const data=bytes.subarray(0,size)
    const beats=parseChapterPlan(data.toString('utf8'),next)
    const arcs=beats.filter(b=>b.chapters.some(c=>c.number>=next)).slice(0,6).map(b=>({
      title:b.title,from:Math.min(...b.chapters.map(c=>c.number)),to:Math.max(...b.chapters.map(c=>c.number))
    }))
    const chapters=beats.flatMap(b=>b.chapters).filter(c=>c.number>=next).sort((a,b)=>a.number-b.number)
      .slice(0,6).map(({number,title,note})=>({number,title,note:note.slice(0,280)}))
    return {...candidate,approval:'candidate',sha256:createHash('sha256').update(data).digest('hex'),arcs,chapters}
  }catch(error){
    if(['ENOENT','ENOTDIR','ELOOP','EACCES','EPERM'].includes(error.code))return null
    throw error
  }finally{if(fd!==undefined)closeSync(fd)}
}

// Only a plan explicitly linked in this conversation, under the registered book.
export function createPlanReader(){
  const cache=new Map()
  return async (cwd,link,currentNumber,books)=>{
    if(!cwd||!safeLink.test(link)||!books)return []
    const key=JSON.stringify([cwd,link,currentNumber]),prior=cache.get(key)
    if(prior&&Date.now()-prior.at<3000)return prior.beats
    let handle,beats=[]
    try{
      const root=await realpath(cwd),directory=join(root,'plans')
      if(!books.list().some(b=>!b.error&&!b.archived&&b.path===root)||await realpath(directory)!==directory)return []
      const path=join(root,link)
      handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
      const stat=await handle.stat()
      if(!stat.isFile()||stat.size>maxBytes||await realpath(path)!==path)return []
      const tag=[stat.dev,stat.ino,stat.size,stat.mtimeMs].join(':')
      if(prior?.tag===tag)beats=prior.beats
      else{
        const bytes=Buffer.alloc(stat.size+1),{bytesRead}=await handle.read(bytes,0,bytes.length,0)
        if(bytesRead!==stat.size)return []
        beats=parseChapterPlan(bytes.toString('utf8',0,bytesRead),currentNumber)
      }
      if(cache.size>=32&&!prior)cache.delete(cache.keys().next().value)
      cache.set(key,{at:Date.now(),tag,beats})
    }catch(error){if(!['ENOENT','ENOTDIR','ELOOP','EACCES','EPERM'].includes(error.code))throw error}
    finally{await handle?.close()}
    return beats
  }
}

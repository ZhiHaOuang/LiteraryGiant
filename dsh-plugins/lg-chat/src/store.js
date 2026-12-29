import {DatabaseSync} from 'node:sqlite'
import {emptyBoard,validateBoard,sessionKey,protectGoals,withPlotFields,projectionVersion} from './board.js'
import {isProjected,refreshPlot} from './plot-synopsis.js'

// A serialized marker describes the last accepted projection. Only the
// host's verified batch can grant it. Editor / tool payloads cannot.
function reconcilePlots(previous,board,actor,operation){
  if(actor==='agent')for(const old of previous.beats){
    if(old.synopsisOrigin==='author'&&board.beats.find(b=>b.id===old.id)?.note!==old.note)
      throw Error('作者保留的情节梗概不能由 Agent 移除或重写')
  }
  for(const beat of board.beats){
    const old=previous.beats.find(b=>b.id===beat.id)
    if(operation==='batch'&&actor==='agent'&&!previous.beats.length&&isProjected(beat))continue
    const touched=actor==='author'&&(beat.synopsisOrigin==='author'||
      operation!=='focused'&&beat.note!==(old?.note??''))
    delete beat.synopsisOrigin
    delete beat.synopsisLines
    if(touched||old?.synopsisOrigin==='author'){
      beat.synopsisOrigin='author'
    }else if(isProjected(old)){
      const {note,synopsisLines}=refreshPlot(old,beat.chapters)
      if(beat.note===old.note||beat.note===note){
        beat.note=note
        beat.synopsisOrigin=projectionVersion
        if(synopsisLines)beat.synopsisLines=synopsisLines
      }
    }
  }
}

/** Session working plans only. This database never writes manuscripts or Canon. */
export function createBoardStore(file){
  const db=new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS boards (session TEXT PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL, history TEXT NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS activity (session TEXT NOT NULL, key TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(session,key))')
  db.exec('CREATE TABLE IF NOT EXISTS conversation_view (session TEXT PRIMARY KEY, cursor INTEGER NOT NULL, body TEXT NOT NULL)')
  // Private continuation data must not be projected into the panel or chat.
  db.exec('CREATE TABLE IF NOT EXISTS planning_state (session TEXT PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL)')
  function saveProgress(id,revision,state){
    db.prepare('INSERT INTO planning_state VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET revision=excluded.revision,body=excluded.body')
      .run(sessionKey(id),revision,JSON.stringify(state))
  }
  function progress(id,revision){
    const row=db.prepare('SELECT body FROM planning_state WHERE session=? AND revision=?').get(sessionKey(id),revision)
    return row&&JSON.parse(row.body)
  }
  function conversation(id){
    const row=db.prepare('SELECT cursor,body FROM conversation_view WHERE session=?').get(sessionKey(id))
    return row && {cursor:row.cursor,view:JSON.parse(row.body)}
  }
  function saveConversation(id,cursor,view){
    db.prepare('INSERT INTO conversation_view VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET cursor=excluded.cursor,body=excluded.body WHERE excluded.cursor>conversation_view.cursor').run(sessionKey(id),cursor,JSON.stringify(view))
  }
  function read(id){
    sessionKey(id)
    const row=db.prepare('SELECT * FROM boards WHERE session=?').get(id)
    return row?{revision:row.revision,board:validateBoard(JSON.parse(row.body)),history:JSON.parse(row.history)}:{revision:0,board:emptyBoard(),history:[]}
  }
  function update(id,revision,value,actor,state,operation){
    sessionKey(id)
    if(!Number.isSafeInteger(revision)||revision<0)throw Error('版本无效')
    if(!['author','agent'].includes(actor))throw Error('来源无效')
    db.exec('BEGIN IMMEDIATE')
    try{
      const previous=read(id)
      if(previous.revision!==revision)throw Error('计划已被更新，请重新读取后再修改')
      const board=validateBoard(withPlotFields(previous.board,value,actor==='author'||operation==='batch'))
      reconcilePlots(previous.board,board,actor,operation)
      protectGoals(previous.board,board,actor)
      if(actor==='agent')for(const task of previous.board.tasks.filter(t=>t.kind==='author_review')){
        const index=board.tasks.findIndex(t=>t.id===task.id&&t.kind==='author_review')
        if(index>=0&&task.status==='done')board.tasks[index]=task
        if(index<0)throw Error('作者审阅事项不能由 Agent 移除或改为自动任务')
      }
      if(actor==='agent')for(const task of board.tasks){
        if(task.kind==='author_review'&&task.status==='done'&&!previous.board.tasks.some(t=>t.id===task.id&&t.kind==='author_review'&&t.status==='done'))throw Error('作者审阅只能由作者标记完成')
      }
      const goalChanges=board.beats.flatMap(b=>{const old=previous.board.beats.find(p=>p.id===b.id)?.goal??'';return old===b.goal?[]:[{beatId:b.id,from:old,to:b.goal}]})
      const next={revision:revision+1,board,history:[...previous.history,{revision:revision+1,actor,at:new Date().toISOString(),...(goalChanges.length?{goalChanges}:{}),text:actor==='author'?'作者调整了工作计划':'Main Agent 更新了工作进度'}].slice(-40)}
      db.prepare('INSERT INTO boards VALUES(?,?,?,?) ON CONFLICT(session) DO UPDATE SET revision=excluded.revision, body=excluded.body, history=excluded.history').run(id,next.revision,JSON.stringify(board),JSON.stringify(next.history))
      if(state)saveProgress(id,next.revision,state)
      db.exec('COMMIT');return next
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  function activity(id){sessionKey(id);return db.prepare('SELECT body FROM activity WHERE session=? ORDER BY rowid').all(id).map(r=>JSON.parse(r.body))}
  function record(id,event){
    sessionKey(id)
    db.prepare('INSERT OR IGNORE INTO activity VALUES(?,?,?)').run(id,event.key,JSON.stringify(event))
    db.prepare('DELETE FROM activity WHERE session=? AND rowid NOT IN (SELECT rowid FROM activity WHERE session=? ORDER BY rowid DESC LIMIT 160)').run(id,id)
  }
  return {read,update,activity,record,conversation,saveConversation,progress,saveProgress,close:()=>db.close()}
}

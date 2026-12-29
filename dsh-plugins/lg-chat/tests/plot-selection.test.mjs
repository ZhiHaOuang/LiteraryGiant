import test from 'node:test'
import assert from 'node:assert/strict'
import {createBoardStore} from '../src/store.js'
import {emptyBoard,updateSchema,validateBoard} from '../src/board.js'
import {projectPlots,isProjected,refreshPlot,selectPlot} from '../src/plot-synopsis.js'
import {beginSelection,completeSelection} from '../src/plot-selection.js'
import {planningIntegration,savedWork,restoreWork,draftPreview} from '../src/planning-handoff.js'
import {renderChapterReply} from '../src/chapter-work.js'
const seq=i=>51+3*i
const input=n=>({revision:0,candidateId:'p0',selections:Array.from({length:n},(_,i)=>({from:seq(i),lines:[2,3,5]}))})
function setup(n=2){
  const board=projectPlots(validateBoard({...emptyBoard(),mode:'planning',
    beats:Array.from({length:n},(_,i)=>({
      id:'p'+i,title:'潮汐'+i,status:i?'planned':'current',note:'不可信的提纲',
      chapters:['商店关门。风暴切断了电缆。','船长决定点灯示警。鱼群游远了。','同伴看见信号，赶来救援。猫睡着了。写作提示：不要揭示原因。']
        .map((note,j)=>({id:'p'+i+'c'+j,title:'海'+j,status:i||j?'planned':'current',number:seq(i)+j,note}))
    }))
  }))
  const work={step:1,batchMode:true,pending:{id:'p0',step:1,revision:0,board},planning:{brief:'后续发展'}}
  beginSelection(work)
  work.step++
  return work
}
function request(w){
  const options={tools:[{name:'lg_chat_update',parameters:updateSchema},{name:'shell'}],
    toolHistory:[{name:'old'}],messages:[{content:'无关会话'}]}
  return planningIntegration(options,[],w,new Set(['lg_chat_update']))
}
test('only local sentence numbers are writable; the full selected text is still subject to verification',()=>{
  const w=setup(),snapshot=structuredClone(w.pending.board)
  const r=request(w),packet=JSON.parse(r.messages[0].content[0].text)
  assert.deepEqual(r.tools.map(t=>t.name),['lg_chat_update'])
  assert.equal(r.purpose,'lg-chat-plot-selection')
  assert.match(r.system,/末章.*转折/)
  assert.equal(r.toolHistory,undefined)
  assert.doesNotMatch(JSON.stringify(packet),/无关会话|写作提示|不可信/)
  assert.equal(packet.plots[0].sentences.length,6)
  assert.deepEqual(packet.plots[1].sentences[4],[5,56,'同伴看见信号，赶来救援。'])
  const out=completeSelection(w,input(2))
  assert.equal(out.saved,false)
  assert.notEqual(w.pending.id,'p0')
  for(const [i,b] of w.pending.board.beats.entries()){
    assert.equal(b.note,'风暴切断了电缆。船长决定点灯示警。同伴看见信号，赶来救援。')
    assert.deepEqual(b.chapters,snapshot.beats[i].chapters)
    assert.ok(isProjected(b))
  }
  assert.throws(()=>completeSelection(w,input(2)))
})
test('a malformed envelope or a wholly invalid selection leaves the entire candidate untouched',()=>{
  const w=setup(),before=structuredClone(w)
  for(const op of [
    p=>p.candidateId='stale',p=>p.revision++,p=>p.board={},p=>p.selections.pop(),
    p=>p.selections[1].from--,p=>p.selections[1].note='篡改',
    ...[[0,3,6],[2,3,7],[2,1,6],[1,1,6],[1,2],[3,'6'],[2,3.5,4]].map(x=>p=>p.selections.forEach(r=>r.lines=x))
  ]){
    const draft=input(2);op(draft)
    assert.throws(()=>completeSelection(w,draft))
    assert.deepEqual(w,before)
  }
  const restored=restoreWork({work:JSON.parse(JSON.stringify(savedWork(w)))},3,0,'resume')
  assert.equal(completeSelection(restored,input(2)).selected,2)
})
test('unchanged selections are reused across a repair while substantive edits reopen only their own group',()=>{
  const w=setup()
  completeSelection(w,input(2))
  const checkpoint=restoreWork({work:JSON.parse(JSON.stringify(savedWork(w)))},4,0,'resume')
  const board=projectPlots(checkpoint.pending.board)
  const original=board.beats[1].chapters[1]
  original.note='探照灯终于熄灭。'+original.note
  checkpoint.pending={id:'p1',revision:1,step:0,board}
  beginSelection(checkpoint)
  assert.deepEqual(board.beats[0].synopsisLines,[2,3,5])
  assert.equal(board.beats[1].synopsisLines,undefined)
  const req=request(checkpoint)
  const packet=JSON.parse(req.messages[0].content[0].text)
  assert.deepEqual(packet.plots.map(r=>r.from),[54])
  checkpoint.step=1
  const result=completeSelection(checkpoint,{revision:1,candidateId:'p1',selections:[{from:54,lines:[1,2,5]}]})
  assert.equal(result.selected,1)
})
test('do not redo a synopsis for writing guidance; never assign auto provenance to a manual note',t=>{
  const w=setup()
  completeSelection(w,input(2))
  const store=createBoardStore(':memory:')
  t.after(()=>store.close())
  const original=store.update('test',0,w.pending.board,'agent',null,'batch')
  const b=original.board.beats[0],rows=structuredClone(b.chapters)
  rows[1].note+='\n写作提醒：用一个动作收住。'
  const hint=refreshPlot(b,rows)
  const next=store.update('test',original.revision,{...original.board,beats:[hint,original.board.beats[1]]},'agent')
  assert.deepEqual(next.board.beats[0],hint)
  assert.equal(hint.note,b.note)
  assert.ok(renderChapterReply(original,emptyBoard()).includes(b.note))
  assert.ok(isProjected(store.read('test').board.beats[0]))
  assert.deepEqual(next.board.beats[1],original.board.beats[1])
  const authored=store.update('test',next.revision,{...next.board,beats:[{...hint,synopsisOrigin:'author'},next.board.beats[1]]},'author')
  const result=refreshPlot(authored.board.beats[0],rows.with(1,{...rows[1],note:'船长把灯扔进海里。'}))
  assert.equal(result.note,hint.note)
  assert.equal(result.synopsisLines,undefined)
  assert.ok(!isProjected(result))
  assert.throws(()=>selectPlot(b,[1,2,2]))
})
test('bounded requests resume at the next plot and short cards keep the offline projection',()=>{
  const w=setup(7)
  assert.equal(completeSelection(w,input(6)).selected,6)
  const p=JSON.parse(request(w).messages[0].content[0].text)
  assert.equal(p.plots.length,1)
  assert.equal(p.plots[0].from,seq(6))
  const small=setup(1)
  const b=small.pending.board.beats[0]
  b.chapters[0].note='天亮了。'
  small.pending={board:projectPlots(small.pending.board)}
  beginSelection(small)
  assert.ok(!small.pending.selecting)
})

test('a paused selection shows its actual phase and restores only the matching correction',()=>{
  const w=setup()
  w.contract={cards:{from:51,to:56,total:6}}
  w.pending.changed=w.pending.board.beats.flatMap(b=>b.chapters)
  w.validationError='按原句顺序提交。'
  w.correctingBatch=true
  const state={kind:'retry',id:'r',work:savedWork(w,{retry:true})}
  assert.equal(draftPreview(state).action,'提取情节梗概')
  const restored=restoreWork(state,10,1,'msg')
  assert.equal(restored.correctingBatch,true)
  assert.equal(JSON.parse(request(restored).messages[0].content[0].text).lastError,w.validationError)
  assert.equal(savedWork(w).validationError,undefined)
  assert.equal(savedWork(w).correctingBatch,undefined)
  w.validationError='错'.repeat(999)
  assert.equal(savedWork(w,{retry:true}).validationError.length,480)
})

test('a bad selection cannot discard other valid plots or save any cards before the remaining review',()=>{
  const w=setup(7)
  const before=structuredClone(w.pending.board),r=input(6)
  r.selections[4].lines=[1,2,3,4,5,6,7,8]
  const partial=completeSelection(w,r)
  assert.equal(partial.saved,false)
  assert.equal(partial.selected,5)
  assert.deepEqual(partial.retry,[seq(4)])
  assert.ok(w.pending.selecting)
  assert.deepEqual(w.pending.board.beats.map(b=>b.chapters),before.beats.map(b=>b.chapters))
  assert.equal(w.pending.board.beats[4].synopsisLines,undefined)
  assert.throws(()=>completeSelection(w,r))
  const next=restoreWork({work:JSON.parse(JSON.stringify(savedWork(w)))},3,1,'repair')
  const pending=JSON.parse(request(next).messages[0].content[0].text)
  assert.deepEqual(pending.plots.map(p=>p.from),[seq(4)])
  assert.match(pending.lastError,/2—7/u)
  const out=completeSelection(next,{candidateId:pending.candidateId,revision:0,selections:[{from:seq(4),lines:[2,3,5]}]})
  assert.equal(out.selected,1)
  const more=JSON.parse(request(next).messages[0].content[0].text)
  assert.equal(more.lastError,undefined)
  assert.deepEqual(more.plots.map(p=>p.from),[seq(6)])
  next.step++
  const final=completeSelection(next,{candidateId:more.candidateId,revision:0,selections:[{from:seq(6),lines:[2,3,5]}]})
  assert.equal(final.saved,false)
  assert.equal(next.pending.selecting,false)
  assert.ok(next.pending.board.beats.every(b=>isProjected(b)&&b.synopsisLines))
})

function withBridge(before,after,lines=[1,4,6]){
  const w=setup(1),b=w.pending.board.beats[0]
  b.chapters[1].note=before+after
  const r=input(1)
  r.selections[0].lines=lines
  completeSelection(w,r)
  const plot=w.pending.board.beats[0]
  assert.ok(isProjected(plot))
  assert.deepEqual(w.plotRead[0].ids,plot.synopsisLines)
  assert.deepEqual(plot.chapters,b.chapters)
  return plot
}
test('a transfer of news cannot disappear between a witness and their report',()=>{
  const news='工头返回码头，孟寻听说船票被调包，赶忙询问站长的处置计划。'
  const report='孟寻把船票失窃的事报给站长。'
  const b=withBridge(news,report)
  assert.deepEqual(b.synopsisLines,[1,3,4,6])
  assert.ok(b.note.includes(news+report))
  assert.deepEqual(withBridge(news,report,[1,3,4]).synopsisLines,[1,3,4])
  for(const before of ['孟寻明说没有听说船票的事。','另一人听说船票被调包。','孟寻听说值班室闹鬼。','孟寻听说船票被调包只是个梦。','来人说：“孟寻听说船票失窃。”','小孟寻听说船票失窃。','如果当晚没有暴雨，孟寻听说船票被调包后会立即上报。']){
    assert.deepEqual(withBridge(before,report).synopsisLines,[1,4,6],before)
  }
})
test('the reviewed plot keeps the actual handover before carrying out an instruction',()=>{
  const act='师傅照图纸让工人裁布。'
  const b=withBridge('次日，跑腿的把改好的图纸交到师傅手里。',act)
  assert.deepEqual(b.synopsisLines,[1,3,4,6])
  for(const before of ['有人把请柬交到师傅手上。','他准备将画好的图纸交给师傅。','他没有将画好的图纸交给师傅。','店员把图纸交给陌生人。','学徒想起一份图纸。']){
    assert.deepEqual(withBridge(before,act).synopsisLines,[1,4,6],before)
  }
})

test('a supplemental clause cannot displace seven selections, alter an old selection or skip an event',()=>{
  const w=setup(1),b=w.pending.board.beats[0]
  b.chapters[1].note='青禾听说烧坊失火。青禾将烧坊失火一事禀报掌柜。店内点了灯。青禾进了院子。'
  const old=selectPlot(b,[1,4,6])
  assert.ok(isProjected(old))
  assert.ok(!old.note.includes('听说'))
  const r=input(1)
  r.selections[0].lines=[1,2,4,5,6,7,8]
  completeSelection(w,r)
  assert.deepEqual(w.pending.board.beats[0].synopsisLines,r.selections[0].lines)
  assert.deepEqual(withBridge('学徒听见仓房失火。有人合上窗子。','学徒把仓房失火一事报给站长。',[1,5,7]).synopsisLines,[1,5,7])
})

test('the account of a pair must retain the immediately preceding speakers',()=>{
  const answer='方兰与许洛被问到哪天关了仓门：方兰说初五，许洛说初七。'
  const report='两人的讲述互有抵牾，巡官决定去查旧历。'
  assert.deepEqual(withBridge(answer,report).synopsisLines,[1,3,4,6])
  assert.deepEqual(withBridge('村医和船夫分别说起停航的日子。','二人的说法恰能对上。').synopsisLines,[1,3,4,6])
  for(const before of ['兄弟俩沿堤走了一段。','方兰与许洛原打算分别作证。','听说方兰与许洛分别作证。','方兰和许洛先后离开。','如果方兰与许洛分别作证，案情就清楚了。','方兰与许洛分别说话只是他的梦。','兄妹分别说起停航。','方兰与许洛被问到仓门。']){
    assert.deepEqual(withBridge(before,report).synopsisLines,[1,4,6],before)
  }
  for(const after of ['两人沿堤走去。','有两人互相抵牾。','两封信的日期不同。'])
    assert.deepEqual(withBridge(answer,after).synopsisLines,[1,4,6])
  assert.deepEqual(withBridge(answer+'风过窗扇。',report,[1,5,7]).synopsisLines,[1,5,7])
})

test('the selected author event guides the matching synopsis without contributing any writable text',()=>{
  const w=setup(),target='示警与救援：风暴中船长点灯，守夜人救出同伴。'
  const a={from:51,to:53,expected:target}
  w.candidate={basis:{previous:{authored:true,selected:'author'}}}
  w.anchors=[a,{from:54,to:57,expected:'不属于完整分段。'}]
  const read=()=>JSON.parse(request(w).messages[0].content[0].text).plots
  const plots=read()
  assert.equal(plots[0].priority,target)
  assert.equal(plots[1].priority,undefined)
  assert.doesNotMatch(JSON.stringify(plots[0].sentences),/守夜人/)
  const earlier=structuredClone(w)
  for(const change of [s=>{s.decisions=[{answer:'按此调整继续'}]},
    s=>{s.candidate.basis.previous.authored=false},s=>{s.anchors[0].to--},
    s=>{s.anchors.push({...a,expected:'另一份指示'})}]){
    Object.assign(w,structuredClone(earlier));change(w)
    assert.equal(read()[0].priority,undefined)
  }
  completeSelection(earlier,input(2))
  assert.doesNotMatch(earlier.pending.board.beats[0].note,/守夜人/)
  assert.ok(isProjected(earlier.pending.board.beats[0]))
})

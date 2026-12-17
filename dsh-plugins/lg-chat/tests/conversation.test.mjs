import test from 'node:test'
import assert from 'node:assert/strict'
import {initialView,foldEvent,extractOutline,extractQuestions} from '../src/conversation.js'
import {authorRuns,isWorkBeat} from '../src/activity.js'

const assistant=(text,seq=1)=>({type:'assistant/message',seq,data:{message:{role:'assistant',content:[{type:'reasoning',text:'请你确认不应显示的内容'},{type:'text',text}]}}})
test('public decisions survive a new turn and close only on the author’s matching answer',()=>{
 const v=initialView(),question='信件是否公开？建议保留匿名。'
 foldEvent(v,assistant('### 需要作者拍板的两件事\n1. '+question+'\n2. 船是否进港？'))
 foldEvent(v,assistant('普通的讨论',2))
 assert.equal(v.questions.length,2)
 const q=v.questions[0],content=[{type:'text',text:'【作者答复 '+q.id+'】\n'+q.title+'\n决定：暂不公开'}]
 foldEvent(v,{type:'user/message',data:{source:{kind:'subagent'},content}})
 assert.equal(authorRuns([],v)[0].needsReply,true)
 foldEvent(v,{type:'user/message',data:{source:{kind:'user'},content}})
 assert.equal(authorRuns([],v).find(t=>t.id===q.id).answer,'暂不公开')
 foldEvent(v,{type:'turn/start',data:{turn:2}})
 foldEvent(v,assistant('### 待作者确认\n- '+question,4))
 assert.equal(v.questions.length,3)
 assert.equal(authorRuns([],v).filter(q=>q.needsReply).length,2)
})
test('code, quoted fiction and unsupported reasoning do not create a question',()=>{
 assert.deepEqual(extractQuestions('> 请你确认信件？\n```\n请作者确认一件事\n```\n“请你确认信件？”她说。'),[])
})
test('native todo snapshots supply progress and reset per turn',()=>{
 const v=initialView()
 foldEvent(v,{type:'todo/write',data:{todos:[{content:'核对船上的证词',status:'completed'},{content:'安排误会',status:'in_progress'}]}})
 assert.deepEqual(v.steps.map(s=>s.status),['done','running'])
 foldEvent(v,{type:'turn/start',data:{turn:2}});assert.deepEqual(v.steps,[])
})
test('narrative headings and explicit tables retain real chapter parentage; ranges never invent chapters',()=>{
 const headings='## 情节一：拾信\n- 第 1 章：落潮\n- 第 2 章：封蜡\n## 情节二：暗访\n- 第 3 章：渔村'
 assert.deepEqual(extractOutline(headings).map(b=>b.chapters.map(c=>c.number)),[[1,2],[3]])
 assert.deepEqual(extractOutline('| 情节 | 章节 | 内容 |\n| --- | --- | --- |\n| 拾信 | 1 | 发现封蜡 |\n| 拾信 | 2 | 查验笔迹 |').map(b=>b.chapters.length),[2])
 const [arc]=extractOutline('| 幕 | 章节范围 | 核心事件 |\n|---|---|---|\n| 海上风暴 | 第 5—8 章 | 船队失散 |')
 assert.equal(arc.chapters.length,0);assert.match(arc.note,/船队失散/)
 assert.deepEqual(extractOutline('第1章：未归属任何情节'),[])
 for(const title of ['读细纲与近章','写第101章草案','自检连续性与风格','交作者试读'])assert.equal(isWorkBeat({title,chapters:[]}),true)
 assert.equal(isWorkBeat({title:'守灯人拆开信封',chapters:[]}),false)
})
test('linked book plan assigns individual chapters only to explicit non-overlapping ranges',async()=>{
 const {linkedPlan,parseChapterPlan,createPlanReader}=await import('../src/plan-file.js')
 const {mkdtemp,mkdir,writeFile,symlink,realpath}=await import('node:fs/promises')
 const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=await realpath(await mkdtemp(join(tmpdir(),'lg-chat-plan-'))),plans=join(dir,'plans');await mkdir(plans)
 const text='### 第一幕 失信（1–2）\n**任务**：找出寄信人\n### 第二幕 追潮（3–4）\n## 章级细纲\n| 章 | 标题建议 | 核心事件 |\n|---|---|---|\n| 1 | 退潮 | 在礁缝拾信 |\n| 2 | 封蜡 | 拆信查验 |\n| 3 | 灯影 | 反问船主 |'
 await writeFile(join(plans,'book.md'),text)
 assert.equal(linkedPlan('[规划](plans/book.md)'),'plans/book.md')
 assert.equal(linkedPlan('[规划](plans/../private.md)'),undefined)
 const read=createPlanReader(),books={list:()=>[{path:dir}]}
 const arcs=await read(dir,'plans/book.md',2,books)
 assert.deepEqual(arcs.map(b=>b.chapters.length),[2,1]);assert.equal(arcs[0].chapters[1].status,'current');assert.equal(arcs[0].note,'找出寄信人')
 assert.deepEqual(parseChapterPlan(text.replace('3–4','2–4'),2),[])
 await symlink(join(plans,'book.md'),join(plans,'other.md'))
 assert.deepEqual(await read(dir,'plans/other.md',2,books),[])
 assert.deepEqual(await createPlanReader()(dir,'plans/book.md',2,{list:()=>[]}),[])
})
test('Main can move to a specific chapter; an explicit different current arc stays a conflict',async()=>{
 const {locateCurrentBeat,validateBoard,emptyBoard}=await import('../src/board.js')
 const plan={...emptyBoard(),beats:[{id:'a',title:'拾信',status:'planned',chapters:[]},{id:'b',title:'暗访',status:'planned',chapters:[{id:'ch3',number:3,title:'渡口',status:'current'}]}]}
 assert.equal(validateBoard(locateCurrentBeat(plan)).beats[1].status,'current')
 plan.beats[0].status='current';assert.throws(()=>validateBoard(locateCurrentBeat(plan)),/当前/)
})
test('an agent updating a plan preserves the author’s settled decision',async()=>{
 const {createBoardStore}=await import('../src/store.js'),{emptyBoard}=await import('../src/board.js')
 const store=createBoardStore(':memory:')
 const t={id:'q',title:'是否公开信件',note:'由作者决定',kind:'author_review',status:'done'}
 store.update('s',0,{...emptyBoard(),tasks:[t]},'author')
 const saved=store.update('s',1,{...emptyBoard(),tasks:[{...t,status:'waiting',title:'是否烧毁信件'}]},'agent')
 assert.equal(saved.board.tasks[0].title,t.title);assert.equal(saved.board.tasks[0].status,'done');store.close()
})
test('an accepted board edit has a concrete work receipt when the model skips a progress report',async()=>{
 const {boardChanges}=await import('../src/activity.js')
 const old={beats:[],tasks:[]},next={beats:[{id:'a',title:'拾信',chapters:[{id:'c',number:2,title:'认出笔迹'}]}],tasks:[{id:'p',status:'waiting',title:'信件是否公开'}]}
 assert.deepEqual(boardChanges(old,next).map(c=>c.summary),['已更新「拾信」的第 2 章','提交作者决定：信件是否公开'])
 assert.deepEqual(boardChanges(next,next),[])
})
test('a stalled model leaves the author request visible without inventing progress',()=>{
 const v=initialView()
 foldEvent(v,{type:'turn/start',data:{turn:1}})
 foldEvent(v,{type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text:'守灯人该怎样试探送信人？'}]}})
 assert.equal(v.request,'守灯人该怎样试探送信人？');assert.deepEqual(v.steps,[])
 foldEvent(v,{type:'turn/start',data:{turn:2}});assert.equal(v.request,'')
})

test('only an admitted turn context supplies the initial execution brief',async()=>{
 const {buildBrief,briefSection}=await import('../src/brief.js')
 const v=initialView(),user=text=>({source:{kind:'user'},content:[{type:'text',text}]})
 const send=text=>foldEvent(v,{type:'user/message',data:{source:{kind:'runtime-context',sections:[{name:briefSection,text}]}}})
 const first=buildBrief([user('潮水落下。请比较两个结局。告诉我各自的代价。是否离开留给我决定。')],1)
 foldEvent(v,{type:'turn/start',data:{turn:1}});assert.deepEqual(v.brief,[])
 send(first);assert.deepEqual(v.brief,['分析核对｜请比较两个结局','准备交付｜告诉我各自的代价','保留作者决定｜是否离开留给我决定'])
 assert.deepEqual(v.steps,[])
 foldEvent(v,{type:'turn/start',data:{turn:2}});send(first);assert.deepEqual(v.brief,[])
 const reply=user('【作者答复 q】\n她会离开吗\n决定：暂不离开。第 6 章怎样试探来客，同时保住身份？')
 send(buildBrief([reply],2));assert.deepEqual(v.brief,['遵守约束｜暂不离开','设计第 6 章的内容｜第 6 章怎样试探来客','遵守约束｜同时保住身份'])
 for(const close of ['~~~','']){
  assert.equal(buildBrief([user(['~~~','请整理角色。','请列出结局。',close].join('\n'))],2),'')
 }
 assert.equal(buildBrief([user('“请保密。告诉我下落。”\n> 请保密。\n普通叙述。')],2),'')
})

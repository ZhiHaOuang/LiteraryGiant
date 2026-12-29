import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {recordPermission,authorRequest,readingCutoff,checkReadingLimit,namedPair} from '../src/outline-request.js'
import {checkManualBelief,checkSelection,locateBelief,locateSkill,priorChapters} from '../src/outline-lookup.js'
import {findSummary} from '../src/summary-lookup.js'

const agent=text=>({session:{snapshotEvents:()=>[{type:'user/message',data:{id:'a',source:{kind:'user'},content:[{type:'text',text}]}}]}})
const input={name:'沈枝',subject:'林澈'}
function fixture(t,registered=true){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE project_meta(key,value);
    INSERT INTO project_meta VALUES ('project_id','fixture');
    CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);`)
  for(let i=1;i<=4;i++){
    db.prepare("INSERT INTO documents VALUES (?,'chapter','accepted',?,?)").run(i,i,i)
    db.prepare("INSERT INTO document_versions VALUES (?,?,'accepted','沈枝与林澈在岸边相遇。')").run(i,i)
  }
  if(registered)db.exec('CREATE TABLE lg_story_data_records(id)')
  db.exec('PRAGMA query_only=ON')
  const people=[{id:'hero',type:'entity',payload:{name:'沈枝',entity_kind:'character',aliases:['阿枝']},
    approval:'candidate',freshness:'current',evidence:[{document_id:1,version_id:1}]}]
  if(!registered)people.length=0
  return {people,readState:(_,read)=>read(db),narrativeRecordsAt:()=>people}
}

test('a direct instruction allows normal verbs and a negative belief is not a negative instruction',()=>{
  for(const s of ['帮我将沈枝对林澈的认知变化归入档案。','替我把核实的结果写进人物档案。','请把角色别名登记到档案。',
    '不要改动正文，更新人物档案。','梳理沈枝对林澈的认知变化，不要改正文，更新人物档案。','沈枝不知道林澈还活着，把这项认知更新到人物档案。','请把沈枝对林澈的看法记到档案里。','核对认知，确认无误后更新档案。'])
    assert.equal(recordPermission(s),true,s)
})

test('questions, narration, quoted or conditional instructions and retractions grant no write',()=>{
  for(const s of ['请更新档案，先让我看看。','档案已更新。','帮我看看人物档案更新了什么。','人物登记完了吗！','需不需要登记到人物档案。','更新人物档案的意思是什么',
    '台词：请更新人物档案。','请阅读以下对白：\n请登记到人物档案。',"转述 '请登记人物档案'。",'她说：“登记档案。',
    '请勿将认知归入档案。','先把认知写进档案，等等，先算了。','若我同意，就更新档案。','更新人物档案等我批准。',
    '更新人物档案暂缓。','请登记到人物档案。不要执行。','请登记到人物档案。先等等。','档案更新等下再说。'])
    assert.equal(recordPermission(s),false,s)
})

test('retracted, manuscript-only and title text cannot become filing instructions',()=>{
  for(const end of ['先不用了。','先不要操作。','撤回上条指令。','先取消吧。']){
    assert.equal(recordPermission('请登记沈枝对林澈的认知。'+end),false,end)
  }
  assert.equal(recordPermission('小节标题是《登记沈枝对林澈的认知》。'),false)
})

test('scope restrictions are enforced for both automatic and manual sources',()=>{
  for(const s of ['现有资料就好','只查最近几章','只根据现有档案梳理','仅限已有记录','原文不用看','别再翻阅整本书','只看本章内容','人物资料即可，不看正文']){
    assert.throws(()=>readingCutoff(s),s)
    assert.throws(()=>checkReadingLimit(s,2),s)
  }
  assert.equal(readingCutoff('只查到第十二章'),12)
  assert.equal(readingCutoff('只看前１２章'),12)
  assert.throws(()=>checkReadingLimit('只看第2章',3))
  assert.throws(()=>checkReadingLimit('只看前2章',4))
  checkReadingLimit('只查阅第2章',2)
  checkReadingLimit('只读前2章，按第3章的章卡试写正文。',2,[{number:1}])
  assert.throws(()=>checkReadingLimit('只读前2章，按第3章的章卡试写正文。',3,[{number:3}]))
  assert.throws(()=>checkReadingLimit('只看第3章的正文。',3,[{number:2}]))
})

test('each locally complete pair is valid, including repeated names and aliases, never an arbitrary substring',()=>{
  const brief='梳理沈枝对林澈的认知（阿枝对林澈的看法）'
  namedPair(brief,'沈枝','林澈')
  namedPair(brief,'阿枝','林澈')
  namedPair('关于林澈，帮我理一理沈枝对林澈的看法。','沈枝','林澈')
  namedPair('帮我将沈枝眼里的林澈归入档案。','沈枝','林澈')
  for(const text of ['梳理沈枝叶对林澈的看法','梳理小沈枝对林澈的看法','介绍沈枝，另请梳理陆南对林澈的认知','请核对沈枝对林澈青的判断'])
    assert.throws(()=>namedPair(text,'沈枝','林澈'),text)
})

test('same-message aliases locate one person and quoted chapter limits cannot widen the read',t=>{
  const books=fixture(t)
  const a=agent('仅限“前２章”，梳理沈枝对林澈的认知（阿枝对林澈的看法），并登记到人物档案。')
  for(const name of ['沈枝','阿枝']){
    const {selection}=locateBelief(books,'book',a,{...input,name})
    assert.equal(selection.outline_target.id,'hero')
    assert.equal(selection.author_request.allowed,true)
    assert.deepEqual(selection.positions,[1,2])
    checkSelection(books,'book',a,selection,true)
  }
})

test('a request about one person cannot borrow the write verb for a different dossier',t=>{
  const books=fixture(t)
  for(const s of ['请把沈枝对林澈的认知登记到林澈的档案。','请把沈枝对林澈的认知登记给陆南。','梳理沈枝对林澈的认知。把陆南对梁羽的判断登记到档案。','梳理沈枝对林澈的认知，登记到林澈的人物档案。',
    '梳理沈枝对林澈的认知，更新环境设定。','请更新东港封锁情节并核对沈枝对林澈的认知。',
    '请更新东港封锁情节核对沈枝对林澈的认知。','登记沈枝对林澈的认知并核对林澈对沈枝的认知。',
    '核对沈枝对林澈的认知并登记林澈对沈枝的认知。','梳理沈枝对林澈的认知。再核实陆南对梁羽的认知，登记到人物档案。']){
    const a=agent(s)
    const {selection}=locateBelief(books,'book',a,input)
    assert.equal(selection.author_request.allowed,false,s)
    assert.throws(()=>checkSelection(books,'book',a,selection,true),s)
    checkSelection(books,'book',a,selection,false)
  }
})

test('a prior needs visible non-empty proof even when the active document ID stays unchanged',t=>{
  const books=fixture(t)
  const a=agent('请核对沈枝对林澈的认知，更新人物档案。')
  const {selection}=locateBelief(books,'book',a,input)
  const item={evidence:[{document_id:1,version_id:1}]}
  assert.deepEqual(priorChapters(books,selection,item),[1])
  assert.throws(()=>priorChapters(books,selection,{evidence:[]}),/缺少/)
  books.readState('book',db=>db.exec("PRAGMA query_only=OFF; UPDATE document_versions SET state='candidate' WHERE id=1; PRAGMA query_only=ON"))
  assert.throws(()=>priorChapters(books,selection,item),/过期/)
  assert.throws(()=>checkSelection(books,'book',a,selection,true),/变化/)
})

test('a named pair alone does not authorize a belief update',t=>{
  const books=fixture(t)
  for(const text of ['核对沈枝对林澈的认知后只把林澈的职业登记到人物档案。','请登记沈枝对林澈的债务到人物档案。',
    '在正文里更新沈枝对林澈的认知。','请把沈枝对林澈的认知写入故事里。']){
    const a=agent(text)
    const {selection}=locateBelief(books,'book',a,input)
    assert.equal(selection.author_request.allowed,false,text)
    assert.throws(()=>checkSelection(books,'book',a,selection,true),text)
  }
})

test('manual sources bind real identity, chapter list and original request, not an arbitrary model briefing',t=>{
  const books=fixture(t)
  const brief='只查阅第2章，帮我将沈枝对林澈的认知变化归入档案。'
  const a=agent(brief)
  const target={id:'hero',title:'沈枝',subject:'林澈',module:'core@2.state'}
  const source={path:'book',through_chapter:2,brief,author_request:authorRequest(a).binding,
    chapters:[{number:2}],outline_target:target}
  checkManualBelief(books,a,source)
  for(const patch of [{chapters:[{number:1}]},{brief:'扩大阅读范围。'},{outline_target:{...target,id:'other'}},
    {outline_target:{...target,subject:'其他'}},{outline_target:{...target,subject:undefined}}])
    assert.throws(()=>checkManualBelief(books,a,{...source,...patch}))

  const ambiguous='请更新沈枝对林澈的认知档案。档案编号 hero。'
  books.people.push({...books.people[0],id:'other'})
  assert.throws(()=>checkManualBelief(books,agent(ambiguous),{...source,brief:ambiguous,author_request:authorRequest(agent(ambiguous)).binding}))
})

test('new names cannot override the existing directory with a model-chosen or conflicting dossier number',t=>{
  const directory=fixture(t),empty=fixture(t,false)
  const brief='核对沈枝对林澈的认知，更新档案。'
  const explicit=brief+' 档案编号：hero'
  const source={path:'book',through_chapter:1,chapters:[{number:1}],
    outline_target:{id:'hero',title:'沈枝',subject:'林澈',module:'core@2.state'}}
  const check=(books,text)=>checkManualBelief(books,agent(text),{...source,brief:text})
  check(directory,brief)
  check(empty,explicit)
  assert.throws(()=>check(empty,brief))
  assert.throws(()=>check(directory,brief+'档案编号 other。'))
  directory.people.length=0
  assert.throws(()=>check(directory,explicit))
})

test('a negated, reversed or partial range never becomes an inclusive prefix or a manual grant',()=>{
  for(const text of [
    '不要读前十章','不要看到第十三章','只看到第十三章之前','截至第十章前','不要翻到第十三章',
    '只用前三章后的内容','从前十章开始','别查第12章','第10章起','只看第十章以前','前两章不要看','前两章都不读','第一章跳过',
    '跳过前十章','除了第2章','第十三章之后','不含第3章','请略过第 ３ 章','从第一章起',
    '只看第2章的前两段','截至第三章第二节','只读第2章中间的一段','只读前3章，跳过第1章',
  ]){
    assert.throws(()=>readingCutoff(text),text)
    assert.throws(()=>checkReadingLimit(text,1,[{number:1}]),text)
  }
  for(const text of ['读到第十章为止','截至第10章','不超过第10章','按前十章梳理，别看后续章节。']){
    assert.equal(readingCutoff(text),10,text)
    checkReadingLimit(text,10,[{number:1},{number:10}])
    assert.throws(()=>checkReadingLimit(text,11,[{number:11}]),text)
  }
  checkReadingLimit('仅查阅第2章和第3章',3,[{number:2},{number:3}])
})

test('relative or supplied material cannot silently turn into a scan of the manuscript',()=>{
  for(const text of [
    '只看第一节','只看开头两段','只按刚才贴的片段','仅据我给的这段','只读这段正文','不要查本书',
    '只用卷一','不往后读','只往前看','不要翻后面的章节','只看序章','只看终章','只看开篇','只参考前文',
    '既有提取记录就够了','只读取现有的资料','只参考开头那几段原文','仅依据已有的资料。',
    '只看我提供的节选。','仅凭已提取的记录','只用工作板','只用本次对话','只读我发给你的内容',
    '不要读别的部分','只用之前的笔记','仅限这段','只用现有的 Main','不用再翻全书',
  ]){
    assert.throws(()=>readingCutoff(text),text)
    assert.throws(()=>checkReadingLimit(text,1,[{number:1}]),text)
  }
})

test('all four lookup paths stop before opening a book for an unlocatable excerpt',()=>{
  let opened=0
  const books={readState(){opened++;throw Error('unexpected book read')}}
  const turn=task=>agent('只看我提供的节选。请梳理'+task+'。')
  const range=/范围/
  assert.throws(()=>locateBelief(books,'book',turn('沈枝对林澈的认知'),input),range)
  assert.throws(()=>locateSkill(books,'book',turn('沈枝的辨水能力'),{name:'沈枝',skill:'辨水'}),range)
  for(const [kind,section] of [['情节','plot'],['环境','world']])
    assert.throws(()=>findSummary(books,'book',turn('渡口封锁'+kind),{name:'渡口封锁',section}),range)
  assert.equal(opened,0)
})

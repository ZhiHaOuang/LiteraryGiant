import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {checkManualGrant} from '../src/outline-grant.js'
import {checkManualBelief,checkSelection,locateBelief,locateSkill,lookupReceipt} from '../src/outline-lookup.js'
import {authorRequest,checkRequest} from '../src/outline-request.js'

function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES('project_id','pier');"+
    "CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id);"+
    "CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);"+
    "INSERT INTO documents VALUES(1,'chapter','accepted',1,101);"+
    "INSERT INTO document_versions VALUES(101,1,'accepted','沈枝与柳舟在渡口，林澈独自登船。'); PRAGMA query_only=ON")
  const people=[['shen','沈枝'],['liu','柳舟'],['lin','林澈']]
  const books={readState:(_,read)=>read(db),narrativeRecordsAt:()=>people.map(([id,name])=>({
    id,type:'entity',payload:{entity_kind:'character',name},approval:'confirmed',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:101}]}))}
  const events=[],agent={session:{snapshotEvents:()=>events}}
  const say=text=>events.push({type:'user/message',data:{id:String(events.length+1),source:{kind:'user'},content:[{type:'text',text}]}})
  const current=()=>authorRequest(agent)
  const belief=through_chapter=>locateBelief(books,'book',agent,{name:'沈枝',subject:'林澈',through_chapter}).selection
  const skill=()=>locateSkill(books,'book',agent,{name:'沈枝',skill:'织雾'}).selection
  const check=(s,commit=true)=>checkSelection(books,'book',agent,s,commit)
  const source=()=>({brief:current().brief,path:'book',chapters:[{number:1}],through_chapter:1})
  const manual=s=>checkManualBelief(books,agent,{...source(),outline_target:s.outline_target})
  const outline={registration:()=>({categories:[{id:'profile',label:'简介',fields:[
    {id:'identity',label:'身份'},{id:'appearance',label:'外貌'}]}]})}
  const grant=(facet,title='沈枝')=>{
    const after={id:title,section:'people',title,module:'core@2.profile',entries:[{key:facet,facet}]}
    checkRequest(agent,current().binding,true)
    checkManualGrant(books,outline,agent,source(),{changes:[{after}]})
  }
  return {agent,books,say,current,belief,skill,check,manual,grant}
}

test('withheld or quoted instructions stay readable without authorizing a person or manual selection',t=>{
  const f=fixture(t)
  for(const frame of [
    '要求。先写给我过目。','要求，给我看看再定。','要求，暂时只做个预案。','要求。我再想一下。',
    '要求。先等等，我还没决定。','要求，先发给我看过再动手。','要求，这次只出草稿。',
    '要求。等一下，这次先放着。','要求。算了，这条先搁置。','要求，等我点头。','要求，仅作候选。',
    '请把下面这句话翻成英文：\n要求。','编辑的原话是：\n要求。','帮我润色这条指令：要求。',
    '要求。这句话有点生硬，帮我改得委婉一点。','要求。上面这句换个说法。',
    '要求。给我确认以后你再动手。','编辑说的是：\n要求。',
    '要求，给我预览就好。','要求。预览就行。','要求，给我一份预览。','要求，生成一份候选给我。',
    '要求，我先看看。','要求，我过目以后再写。','要求，暂且搁着。','要求，先放一边。','要求，稍后再弄。',
    '要求，待会再执行。','要求，先发来对比看看。','要求，确认之后再写入。','要求，先给一个差异对比。',
    '要求，我觉得合适再执行。','要求，发我确认。','要求，不要忙着做。','要求，先搁一搁。','要求，先写成提议。'
  ]){
    f.say(frame.replace('要求','请更新沈枝对林澈的认知'))
    assert.equal(f.current().binding.allowed,false,frame)
    const person=f.belief()
    assert.doesNotThrow(()=>f.check(person,false))
    assert.throws(()=>f.check(person))
    assert.throws(()=>f.manual(person))
    f.say(frame.replace('要求','请更新沈枝的织雾能力'))
    const skill=f.skill()
    assert.doesNotThrow(()=>f.check(skill,false))
    assert.throws(()=>f.check(skill))
    f.say(frame.replace('要求','请更新沈枝的职业到人物档案'))
    assert.throws(()=>f.grant('identity'))
  }
})

test('an author review or undecided follow-up keeps both the lookup and recheck read-only',t=>{
  const f=fixture(t)
  for(const [frame,allowed] of [
    ['先跟我确认，再要求。',false],['先把草案整理给我，再要求。',false],
    ['要求，须经我批准。',false],['要求。先给一版看看。',false],['要求。等批准再执行。',false],
    ['要求。上面是一个例子。',false],['要求，先把要改的地方告诉我。',false],
    ['要求。请先问过我再动手。',false],['要求。发给我审核。',false],['要求，先只列个对照。',false],
    ['要求。请先跟我确认。',false],['要求，下次再做。',false],['要求。我改主意了。',false],
    ['比如，要求。',false],['上面这句话是台词。要求。',false],['请问能要求',false],
    ['我确认才可以要求。',false],['计划明天要求。',false],['先列出想法，再要求。',false],
    ['仅限“前一章”，要求。',true],['仅限“外貌”，要求。',false],
    ['核对原文并要求。',true],['要求，完成后告诉我。',true],['要求，然后把结果发给我。',true],
    ['要求。完成后把改动给我看。',true],['要求。请附上依据和出处。',true],['要求，正文保持原样。',true]
  ]){
    for(const [subject,read] of [['沈枝对林澈的认知',f.belief],['沈枝的织雾能力',f.skill]]){
      const text=frame.replace('要求','更新'+subject)
      f.say(text)
      const selection=read()
      const receipt=lookupReceipt({source:()=> 'selected'},f.agent,{selection})
      assert.equal(receipt.can_commit,allowed,text)
      assert.doesNotThrow(()=>f.check(selection,false),text)
      if(allowed)assert.doesNotThrow(()=>f.check(selection),text)
      else {
        assert.throws(()=>f.check(selection),/未明确/,text)
        if(read===f.belief)assert.throws(()=>f.manual(selection),text)
      }
    }
    f.say(frame.replace('要求','更新沈枝的职业到人物档案'))
    if(allowed)assert.doesNotThrow(()=>f.grant('identity'),frame)
    else assert.throws(()=>f.grant('identity'),frame)
  }
})

test('a dossier number can confirm a named target but cannot override it',t=>{
  const f=fixture(t)
  for(const [note,allowed] of [
    ['档案编号 shen',true],['人物档案ID：shen',true],['档案编号 liu',false],['档案编号 Shen',false],
    ['档案编号 shen，档案编号 liu',false],['档案编号：',false],['档案编号 shen 等我审批',false]
  ]){
    for(const [subject,locate] of [['沈枝对林澈的认知',f.belief],['沈枝的织雾能力',f.skill]]){
      const update='请更新'+subject
      for(const text of [note+'，'+update+'。',update+'。'+note]){
        f.say(text)
        const entry=locate()
        assert.equal(entry.author_request.allowed,allowed,text)
        f.check(entry,false)
        if(allowed)f.check(entry)
        else assert.throws(()=>f.check(entry),/未明确/,text)
        if(locate===f.belief){
          if(allowed)f.manual(entry)
          else assert.throws(()=>f.manual(entry),text)
        }
      }
    }
    f.say(note+'，请更新沈枝的职业到人物档案。')
    // This fixture uses the display name as the ID for manual changes.
    assert.throws(()=>f.grant('identity'),note)
  }
})

test('a check of the same evidence preserves the requested holder and chapter limit',t=>{
  const f=fixture(t)
  for(const [topic,read] of [['沈枝对林澈的认知',f.belief],['沈枝的织雾能力',f.skill]]){
    for(const [bridge,allowed] of [
      ['核实后',true],['核对原文后',true],['经核实无误后',true],['先按原文核实再',true],
      ['独立审查通过后',true],['核实后再',true],['核实并',true],['查证之后',true],
      ['核对柳舟后',false],['核实是否还活着后',false],['核实沈枝的身份后',false],
      ['作者核实后',false],['等我核实后',false],['通过后',false],['确认后',false],['经我批准后',false],
      ['核实之前',false],['核实失败后',false],['核实；',false],['核实后暂缓',false]
    ]){
      const text='请梳理截至第1章'+topic+'，'+bridge+'更新到沈枝的人物档案里。'
      f.say(text)
      const s=read()
      assert.equal(s.through_chapter,1)
      assert.equal(s.author_request.allowed,allowed,text)
      f.check(s,false)
      if(allowed){
        f.check(s)
        if(read===f.belief)f.manual(s)
      }else assert.throws(()=>f.check(s),text)
      if(read===f.belief)assert.throws(()=>read(2),/截止章/)
    }
  }
})

test('a choice of sources or dossiers cannot authorize whichever one was selected manually',t=>{
  const f=fixture(t)
  for(const lead of ['第1章或第2章，','按第1章还是第2章都行，','沈枝和柳舟二选一，']){
    f.say(lead+'请更新沈枝的职业到人物档案。')
    assert.throws(()=>f.grant('identity'),lead)
  }
  f.say('按第1章，请更新沈枝的职业到人物档案，完成后告诉我。')
  assert.doesNotThrow(()=>f.grant('identity'))
  f.say('请更新沈枝对林澈的认知，完成后给我看。')
  assert.doesNotThrow(()=>f.check(f.belief()))
  f.say('不要改正文，请更新沈枝对林澈的认知，再给我看结果。')
  assert.doesNotThrow(()=>f.check(f.belief()))
  for(const text of ['暂停开船的规则，请登记到环境档案。','先查看草稿，再核对原文并登记到环境档案。']){
    f.say(text)
    assert.equal(f.current().binding.allowed,true,text)
  }
})

test('a fronted destination must match the person even when separated from the write by punctuation',t=>{
  const f=fixture(t)
  for(const lead of ['请在柳舟的人物档案里','请在柳舟的档案里，','请在柳舟的Main中，']){
    f.say(lead+'更新沈枝对林澈的认知。')
    const s=f.belief()
    assert.equal(s.author_request.allowed,false,lead)
    assert.throws(()=>f.check(s))
    assert.throws(()=>f.manual(s))
    f.say(lead+'更新沈枝的织雾能力。')
    assert.throws(()=>f.check(f.skill()))
    f.say(lead+'更新沈枝的职业到人物档案。')
    assert.throws(()=>f.grant('identity'))
  }
  f.say('请在沈枝的人物档案里更新沈枝对林澈的认知。')
  assert.doesNotThrow(()=>f.check(f.belief()))
  f.say('请在沈枝的档案里，更新沈枝的织雾能力。')
  assert.doesNotThrow(()=>f.check(f.skill()))
  for(const destination of ['到柳舟的档案','入柳舟的人物档案','，放在柳舟的人物档案里']){
    f.say('请更新沈枝的职业'+destination+'。')
    assert.throws(()=>f.grant('identity'))
  }
  f.say('请更新沈枝的职业到沈枝的人物档案。')
  assert.doesNotThrow(()=>f.grant('identity'))
})

test('a comparison can neither add an allowed field nor move the grant to the compared person',t=>{
  const f=fixture(t)
  for(const suffix of ['并对比柳舟的外貌','并比较柳舟的外貌','并对比她的外貌','，并对比柳舟的外貌',
    '并拿柳舟的外貌做对比','并参考柳舟的外貌','再看柳舟的外貌']){
    f.say('请更新沈枝的职业到人物档案'+suffix+'。')
    assert.doesNotThrow(()=>f.grant('identity'))
    assert.throws(()=>f.grant('appearance'),suffix)
    assert.throws(()=>f.grant('appearance','柳舟'))
  }
  f.say('请核对沈枝的外貌，登记柳舟的职业到人物档案。')
  assert.doesNotThrow(()=>f.grant('identity','柳舟'))
  assert.throws(()=>f.grant('appearance'))
  f.say('请在沈枝的档案里更新沈枝的职业并拿柳舟的外貌做对比。')
  assert.doesNotThrow(()=>f.grant('identity'))
  assert.throws(()=>f.grant('appearance'))
  for(const text of ['请将沈枝的职业和外貌登记到人物档案。','请更新沈枝的职业和外貌到档案。',
    '请在沈枝的人物档案里更新沈枝的职业和外貌。']){
    f.say(text)
    assert.doesNotThrow(()=>f.grant('identity'))
    assert.doesNotThrow(()=>f.grant('appearance'))
  }
})

test('one holder can still refer back within the original reading limit',t=>{
  const f=fixture(t)
  for(const pronoun of ['他','她','其','本人','该']){
    const dest='到'+pronoun+'的人物档案里。'
    f.say('截至第1章，梳理沈枝对林澈的认知，把核实的结果更新'+dest)
    const s=f.belief()
    assert.equal(s.through_chapter,1)
    assert.doesNotThrow(()=>f.check(s))
    assert.doesNotThrow(()=>f.manual(s))
    assert.throws(()=>f.belief(2),/截止章/)
    f.say('截至第1章，请更新沈枝的职业'+dest)
    assert.doesNotThrow(()=>f.grant('identity'))
  }
  f.say('梳理柳舟对林澈的认知和沈枝对林澈的看法，更新到他的人物档案。')
  assert.throws(()=>f.check(f.belief()))
})

test('an independently resolved parenthetical alias can name the destination but never choose a new holder',t=>{
  const f=fixture(t)
  const people=f.books.narrativeRecordsAt()
  people[0].payload.aliases=['女医']
  const other=structuredClone(people[0])
  other.id='other'
  other.payload.aliases=['木匠']
  people.push(other)
  f.books.narrativeRecordsAt=()=>people
  for(const [topic,find] of [['对林澈的认知变化',f.belief],['的织雾能力变化',f.skill]]){
    const first='请梳理截至第1章沈枝（女医）'+topic
    for(const owner of ['女医','沈枝（女医）','沈枝(女医)','沈枝']){
      f.say(first+'，核实后更新到'+owner+'的人物档案。')
      const s=find()
      assert.equal(s.outline_target.id,'shen')
      assert.equal(s.author_request.allowed,true,owner)
      f.check(s)
      if(s.outline_target.subject)assert.equal(f.manual(s).holder_alias,'女医')
    }
    for(const end of ['木匠的人物档案','沈枝（木匠）的档案','女医和木匠的档案','女医的档案和林澈的档案',
      '女医的档案，先给我确认','女医的档案，但只做候选','新女医的档案']){
      f.say(first+'，核实后更新到'+end+'。')
      const s=find()
      assert.equal(s.author_request.allowed,false,end)
      assert.throws(()=>f.check(s))
      if(s.outline_target.subject)assert.throws(()=>f.manual(s))
    }
    f.say(first+'，核实后更新到女医的人物档案。')
    const s=find()
    other.payload.aliases.push('女医')
    assert.throws(()=>f.check(s))
    assert.equal(find(),undefined)
    if(s.outline_target.subject)assert.throws(()=>f.manual(s))
    other.payload.aliases.pop()
  }
})

test('two literal aliases and a parenthesized directory name must agree on one dossier',t=>{
  const f=fixture(t)
  const people=f.books.narrativeRecordsAt()
  f.books.narrativeRecordsAt=()=>people
  people[0].payload.aliases=['沈枝','女医']
  for(const title of ['沈枝兰','沈枝（女医）']){
    people[0].payload.name=title
    for(const [topic,find] of [['对林澈的认知变化',f.belief],['的织雾能力变化',f.skill]]){
      for(const owner of ['沈枝','女医','沈枝（女医）']){
        f.say('请梳理沈枝（女医）'+topic+'，核实后更新到'+owner+'的人物档案。')
        const s=find()
        assert.equal(s.outline_target.id,'shen')
        assert.equal(s.outline_target.title,title)
        f.check(s)
        people[1].payload.aliases=['沈枝(女医)']
        assert.throws(()=>f.check(s))
        assert.throws(()=>find(),/完整称呼/)
        people[1].payload.aliases=[]
      }
    }
  }
})

test('a fresh request cannot reuse the last lookup or pending approval, even when identical',t=>{
  const f=fixture(t),write='请更新沈枝对林澈的认知。'
  for(const next of ['梳理沈枝对林澈的认知。','暂缓更新沈枝对林澈的认知。','请更新柳舟对林澈的认知。',write]){
    f.say(write)
    const s=f.belief(),binding=f.current().binding
    assert.doesNotThrow(()=>f.check(s))
    f.say(next)
    assert.throws(()=>f.check(s),/请求已变化/)
    assert.throws(()=>checkRequest(f.agent,binding,true),/请求已变化/)
    if(next!==write)assert.throws(()=>f.check(f.belief()))
  }
})

test('a cutoff adjacent to the named dossier is not a second topic or destination',t=>{
  const f=fixture(t)
  for(const [topic,locate] of [['沈枝对林澈的认知',f.belief],['沈枝的织雾能力',f.skill]]){
    for(const bound of ['截至第1章','截止到第一章','截至第１章','前 1 章']){
      for(const intro of [bound,bound+'的']){
        f.say('请更新'+intro+topic+'。')
        const item=locate()
        assert.equal(item.through_chapter,1)
        assert.equal(item.author_request.allowed,true,intro+topic)
        assert.doesNotThrow(()=>f.check(item))
        if(locate===f.belief)assert.doesNotThrow(()=>f.manual(item))
      }
    }
    f.say('请更新截至第1章柳舟和'+topic+'。')
    assert.throws(()=>locate())
    for(const brief of ['请更新截至第1章柳舟以及人物'+topic+'。','请更新截至第1章的'+topic+'到柳舟的档案。',
      '请更新截至第1章'+topic+'，先给我审核。','只梳理截至第1章'+topic+'。']){
      f.say(brief)
      const item=locate()
      assert.equal(item.author_request.allowed,false,brief)
      assert.throws(()=>f.check(item),brief)
      if(locate===f.belief)assert.throws(()=>f.manual(item),brief)
    }
  }
})

test('an intervening cutoff preserves the subject, never creates a grant',t=>{
  const f=fixture(t)
  for(const [topic,locate] of [['梳理沈枝对林澈的认知变化',f.belief],['梳理沈枝的织雾能力变化',f.skill]]){
    const save='请把核实的变化更新到沈枝的人物档案里'
    for(const cutoff of ['截至第1章','截止到第一章','截至第１章','前 1 章']){
      for(const brief of [cutoff+'，'+topic+'，'+save,topic+'，'+cutoff+'，'+save]){
        f.say(brief+'。')
        const s=locate()
        assert.equal(s.through_chapter,1,brief)
        assert.equal(s.author_request.allowed,true,brief)
        assert.doesNotThrow(()=>f.check(s))
        if(locate===f.belief)assert.doesNotThrow(()=>f.manual(s))
      }
    }
    for(const tail of [
      '截至第1章','截至第1章，不要'+save.slice(1),'截至第1章，'+save+'，等我确认',
      '截至第1章，“'+save+'”','截至第1章，'+save.replace('沈枝','柳舟'),
      '截至第1章，分析柳舟，'+save,'核对柳舟截至第1章，'+save,
      '截至第1章，'+save.replace('核实的变化','外貌'),'截至第1章，'+save+'，先给我看',
      '截至第1章，'+save+'，暂缓','截至第1章，'+save+'？'
    ]){
      const brief=topic+'，'+tail
      f.say(brief)
      const s=locate()
      assert.equal(s.author_request.allowed,false,brief)
      assert.throws(()=>f.check(s))
    }
  }
})

test('a request to leave the manuscript alone still permits the separately requested dossier change',t=>{
  const f=fixture(t)
  for(const note of ['正文无需改动','原文不用修改','正文别改','原文先不要动','请不要修改正文','正文先不动','正文不必改写']){
    for(const text of [note+'。请更新沈枝对林澈的认知。','请更新沈枝对林澈的认知，'+note+'。',
      '请梳理沈枝对林澈的认知变化，'+note+'，把核实的变化更新到沈枝的人物档案。']){
      f.say(text)
      const item=f.belief()
      assert.equal(item.author_request.allowed,true,text)
      assert.doesNotThrow(()=>f.check(item))
      assert.doesNotThrow(()=>f.manual(item))
    }
    f.say('请更新沈枝的织雾能力。'+note+'。')
    assert.doesNotThrow(()=>f.check(f.skill()))
    f.say('请更新沈枝对林澈的认知。'+note+'，先发我确认。')
    assert.equal(f.current().binding.allowed,false,note)
  }
  for(const note of ['原文不要看','正文无需翻阅','正文不用读','原文先不查']){
    f.say('请更新沈枝对林澈的认知，'+note+'。')
    assert.throws(()=>f.belief(),/范围/,note)
  }
  for(const note of ['正文和档案别改','原文不用改也不要登记','档案不许动','人物档案无需改动']){
    f.say('请更新沈枝对林澈的认知。'+note+'。')
    assert.equal(f.current().binding.allowed,false,note)
  }
})

test('a single claim cannot authorize editing the entire belief history or another manual field',t=>{
  const f=fixture(t)
  for(const brief of [
    '请更新沈枝对林澈的认知，只处理林澈还活着这一项。',
    '请把沈枝对林澈的认知中关于生死的部分更新到人物档案里。',
    '请更新沈枝对林澈的认知，仅限他是否还活着。',
    '请更新沈枝对林澈的认知。只动他是否识水这一条。',
    '请更新沈枝对林澈的认知，其他事项保持原样。',
    '请更新沈枝对林澈的判断里涉及水患的那一条。',
    '请更新沈枝对林澈的认知。只改「是否认识渡口」这一项。',
    '请更新沈枝对林澈的认知。只核实他活没活着。',
  ]){
    f.say(brief)
    const record=f.belief()
    assert.equal(record.author_request.allowed,false,brief)
    assert.doesNotThrow(()=>f.check(record,false))
    assert.throws(()=>f.check(record))
    assert.throws(()=>f.manual(record))
    const view=lookupReceipt({source:()=> 'here'},f.agent,{selection:record})
    assert.equal(view.can_commit,false)
    assert.match(view.notice,/范围|单独|整项/,brief)
  }
  for(const brief of ['请更新沈枝的织雾能力，只处理在水面上的表现。','请更新沈枝的织雾能力，只改雾气的颜色。',
    '请更新沈枝的织雾能力，其他字段保持原样。','请更新沈枝的织雾能力。只改「雾的浓度」。']){
    f.say(brief)
    const item=f.skill()
    assert.equal(item.author_request.allowed,false,brief)
    assert.doesNotThrow(()=>f.check(item,false))
    assert.throws(()=>f.check(item))
  }
  for(const brief of ['请更新沈枝对林澈的认知。只改限制。','请更新沈枝的职业到人物档案。只改时间。']){
    f.say(brief)
    assert.throws(()=>f.grant('identity'))
  }
  f.say('请更新沈枝对林澈的认知，只改档案，正文保持原样。')
  assert.doesNotThrow(()=>f.check(f.belief()))
  f.say('请只更新沈枝对林澈的认知。')
  assert.doesNotThrow(()=>f.check(f.belief()))
  f.say('只登记沈枝的织雾能力。')
  assert.doesNotThrow(()=>f.check(f.skill()))
})

test('a subtopic inside or after the belief label never grants a whole pair update',t=>{
  const f=fixture(t)
  const whole='请更新沈枝对林澈的认知'
  for(const text of [
    '只更新沈枝对林澈的认知里他还活着这件事。',
    '请更新沈枝认为林澈还活着的判断。','更新沈枝相信林澈是领航员的判断。',
    '请更新沈枝眼中林澈的身份到人物档案。','请更新沈枝对林澈的认知前两条。',
    '仅更新沈枝对林澈的认知，生死这点。','请更新沈枝对林澈的认知，关于他的身世。',
    '更新沈枝对林澈的认知。只收录营救身份。','请更新沈枝对林澈的认知——生死。',
    '请更新沈枝对林澈的认知，身份为主。',
    '把沈枝对林澈的看法中领航那件事登记到档案里。',
    '请梳理沈枝对林澈的印象中的身手，更新到人物档案。',
    ...['中的营救者','中领航员身份这条','（身份）','变化(生死)','：谁救的他','的来源',
      '，限生死','，限于救他的人','，仅考虑他还活着','，这次只看领航员身份',
      '。范围是他的生死','。范围：救他的人','。仅涉及领航身份'].map(s=>whole+s+'。')
  ]){
    f.say(text)
    const sel=f.belief()
    assert.equal(sel.author_request.allowed,false,text)
    assert.doesNotThrow(()=>f.check(sel,false),text)
    assert.throws(()=>f.check(sel),text)
    assert.throws(()=>f.manual(sel),text)
    assert.match(lookupReceipt({source:()=> 'here'},f.agent,{selection:sel}).notice,/范围|单独|整项/,text)
  }
  for(const text of [
    whole+'的变化。',whole+'（截至第一章）。','只更新沈枝对林澈的认知，其他人物不动。',
    whole+'到档案。','请将沈枝对林澈的看法归入人物档案。',
    '只登记沈枝对林澈的看法里有原文依据的变化。',
    '请帮我梳理沈枝对林澈的认知变化，并把核实的变化更新到沈枝的人物档案里。'
  ]){
    f.say(text)
    const sel=f.belief()
    assert.doesNotThrow(()=>f.check(sel),text)
    assert.doesNotThrow(()=>f.manual(sel),text)
  }
})

test('a literal belief title selects one existing record and never grants a write on a lookup',t=>{
  const f=fixture(t),view=result=>lookupReceipt({source:()=> 'ref'},f.agent,result)
  const entry=(key,topic)=>({key,facet:'knowledge',structured:{target:'林澈',topic}})
  const item={section:'people',id:'shen',title:'沈枝',module:'core@2.state',
    entries:[entry('first','领航资格'),entry('second','领航判定')],evidence:[{document_id:1,version_id:101}]}
  let opened=0
  const get=()=>({history:()=>{opened++;return [{revision:1,item}]}})
  const find=()=>locateBelief(f.books,'book',f.agent,{name:'沈枝',subject:'林澈'},get)
  const check=(s,commit=false)=>checkSelection(f.books,'book',f.agent,s,commit,get)
  for(const brief of ['请核对沈枝对林澈的认知「领航资格」。','请只核实沈枝对林澈的认知中的“领航资格”。',
    '请核对沈枝对林澈的认知，只看「领航资格」这一项。','截至第1章，请核对沈枝对林澈的认知档案中的「领航资格」。']){
    f.say(brief)
    const seen=find(),result=view(seen)
    assert.equal(result.belief_topic,'领航资格',brief)
    assert.doesNotMatch(JSON.stringify(result),/first"|领航判定/)
    assert.equal(result.can_commit,false)
    assert.deepEqual(seen.selection.author_request.belief_item,{key:'first',topic:'领航资格'})
    assert.doesNotThrow(()=>check(seen.selection))
    assert.throws(()=>check(seen.selection,true))
  }
  f.say('请核对沈枝对林澈的认知「领航资格」。')
  const old=find().selection
  item.entries[0].key='new'
  assert.throws(()=>check(old),/重新定位/)
  item.entries[0].suspended=true
  assert.equal(find().status,'needs_review')
  item.entries[0].suspended=false
  item.entries.push(entry('third','领航资格'))
  assert.equal(find().status,'needs_review')
  f.say('请核对沈枝对林澈的认知「领航」。')
  assert.equal(find().status,'needs_review')
  assert.equal(view(find()).source_id,undefined)
  // Earlier, manuscript-only questions must not probe today's dossier.
  const before=opened
  f.say('截至第1章，请核对沈枝对林澈的认知「领航资格」。')
  assert.equal(view(find()).reading_basis,'chapter_text')
  assert.equal(opened,before)
})

test('only a complete author request to update the literal existing heading can take the named write path',t=>{
  const f=fixture(t)
  const item={id:'shen',title:'沈枝',section:'people',module:'core@2.state',
    entries:[{key:'pilot',facet:'knowledge',structured:{target:'林澈',topic:'领航资格'}}],evidence:[{document_id:1,version_id:101}]}
  const get=()=>({history:()=>[{revision:1,item}]})
  const look=text=>{
    f.say(text)
    return locateBelief(f.books,'book',f.agent,{name:'沈枝',subject:'林澈'},get)
  }
  const check=s=>checkSelection(f.books,'book',f.agent,s,true,get)
  const task='请只更新沈枝对林澈的认知档案中的「领航资格」'
  const selected=look(task+'。').selection
  assert.equal(f.current().binding.allowed,false,'the raw turn alone does not grant a manual operation')
  assert.doesNotThrow(()=>check(selected))
  assert.throws(()=>f.manual(selected))
  for(const changed of [undefined,{key:'other',topic:'领航资格'},{key:'pilot',topic:'身份'}]){
    const other=structuredClone(selected)
    other.author_request.belief_item=changed
    assert.throws(()=>check(other))
  }
  for(const brief of [task+'，先发我确认。','等我同意再'+task,task+'，另外更新身份。',task+'？',
    '请核对沈枝对林澈的认知档案中的「领航资格」。','请更新沈枝对林澈的认知档案，只看「领航资格」。',
    '示例：'+task+'。','只改档案。'+task,task.replace('「领航资格」','“领航资格」'),task+'，别登记。']){
    const result=look(brief)
    assert.notEqual(result.selection?.author_request.allowed,true,brief)
    if(result.selection)assert.throws(()=>check(result.selection),brief)
  }
  assert.equal(look(task.replace('领航资格','领航')).can_commit,false)
  assert.throws(()=>check(selected))
})

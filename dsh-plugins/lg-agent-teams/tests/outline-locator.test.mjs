import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {locateSkill,lookupReceipt,checkSelection} from '../src/outline-lookup.js'
import {locateOutline} from '../src/outline-locator.js'

const proof=id=>({document_id:id,version_id:id+100,quote:'不可返回的证据'})
const person=(id,name,aliases=[],sources=[1])=>({
  id,type:'entity',payload:{entity_kind:'character',name,aliases,description:'不可返回的结论'},
  approval:'candidate',freshness:'current',related_changed:[],evidence:sources.map(proof)
})

// Any read of a forbidden body's content fails, even if the result is discarded.
function book(t,chapters,records=[]){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.function('checked',body=>{
    assert.ok(!body.startsWith('禁读'),body)
    return body
  })
  db.exec(`CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id,parent_id INTEGER);
    CREATE TABLE versions(id INTEGER PRIMARY KEY,document_id,state,body);
    CREATE VIEW document_versions AS SELECT id,document_id,state,checked(body) AS content FROM versions;`)
  for(const [i,chapter] of chapters.entries()){
    const {id=i+1,kind='chapter',state='accepted',versionState='accepted',body,owner=id}=typeof chapter==='string'?{body:chapter}:chapter
    db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,NULL)').run(id,kind,state,i,id+100)
    if(body!==undefined)db.prepare('INSERT INTO versions VALUES (?,?,?,?)').run(id+100,owner,versionState,body)
  }
  db.exec("CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES('project_id','test'); PRAGMA query_only=ON")
  return {
    cutoffs:[],
    readState(path,read){assert.equal(path,'book');return read(db)},
    narrativeRecordsAt(path,n){assert.equal(path,'book');this.cutoffs.push(n);return records}
  }
}

test('a unique alias selects the dashboard ID and counts passages without disclosing prose or conclusions',t=>{
  const books=book(t,[
    '雨里，沈枝·叶转身。\r\n　\n大雨。\n林大夫走了。',
    '阿枝问林大夫，林大夫点头。\n沈枝同林大夫说。\n阿枝离开。',
    '路人独行。','沈枝·叶与阿枝在一起。','林大夫回来。'
  ],[person('ch-1','沈枝·叶',['阿枝','沈枝','阿枝'],[2,1,2]),
    person('other','林大夫'),person('also-other','林大夫')])
  const result=locateOutline(books,'book',{name:'阿枝',subject:'林大夫'})
  assert.deepEqual(result,{
    status:'resolved',id:'ch-1',title:'沈枝·叶',subject:'林大夫',through_chapter:5,
    chapters:[1,2,4],co_chapters:[1,2],evidence_chapters:[1,2],unavailable_chapters:[],
    hits:[
      {chapter:1,count:1,subject_count:1,same_paragraphs:0,paragraph_gap:2},
      {chapter:2,count:3,subject_count:3,same_paragraphs:2,paragraph_gap:0},
      {chapter:4,count:2,subject_count:0,same_paragraphs:0,paragraph_gap:null}
    ]
  })
})

test('shared names never merge people, including an alias that is another primary name',t=>{
  const books=book(t,['沈枝走了。','阿枝走了。','林三走了。'],[
    person('first','沈枝',['阿枝','小枝']),person('second','林三',['小枝','阿枝'],[3]),
    person('third','阿枝',[],[2])])
  const result=locateOutline(books,'book',{name:'阿枝'})
  assert.equal(result.status,'ambiguous')
  assert.ok(!('id' in result))
  assert.deepEqual(result.matches,[{id:'first',title:'沈枝',chapters:[1],aliases:[]},
    {id:'second',title:'林三',chapters:[3],aliases:[]},{id:'third',title:'阿枝',chapters:[2],aliases:[]}])
  assert.deepEqual(result.chapters,[2])
  assert.deepEqual(locateOutline(books,'book',{name:'沈枝'}).chapters,[1])
})

test('the manuscript cutoff uses sequence and IDs, even with candidate documents between chapters',t=>{
  const books=book(t,[
    {id:40,body:'沈枝来了。'},{id:43,kind:'character',body:'禁读：档案'},
    {id:41,state:'candidate',body:'禁读：候选'},{id:31,state:'archived',body:'禁读：归档'},
    {id:1,state:'rejected',body:'禁读：驳回'},{id:8,body:'阿枝在此。'},
    {id:9,body:'禁读：后文'}
  ],[person('right','沈枝',['阿枝'],[8]),person('future','沈枝',[],[9]),person('draft','沈枝',[],[41])])
  const result=locateOutline(books,'book',{name:'沈枝',through_chapter:2})
  assert.deepEqual(books.cutoffs,[2])
  assert.equal(result.id,'right')
  assert.deepEqual(result.evidence_chapters,[2])
  assert.deepEqual(result.chapters,[1,2])
})

test('invalid evidence, missing versions and unapproved manuscript versions cannot identify a person',t=>{
  const row=person('wrong','石清')
  const books=book(t,['石清',{},'　\n ',{body:'禁读：替换版本',versionState:'candidate'},
    {body:'禁读：错章',owner:70}],[
    {...row,freshness:'stale'},{...row,related_changed:['changed']},{...row,approval:'withdrawn'},
    {...row,payload:{entity_kind:'place',name:'石清'}},{...row,evidence:[]},
    {...row,evidence:[{document_id:1,version_id:70}]},person('missing','石清',[],[2]),
    person('candidate','石清',[],[4]),person('other','石清',[],[5])
  ])
  const result=locateOutline(books,'book',{name:'石清'})
  assert.equal(result.status,'unmatched')
  assert.ok(!('id' in result))
  assert.deepEqual(result.chapters,[1])
  assert.deepEqual(result.unavailable_chapters,[2,3,4,5])
})

test('read-only lookup without a directory uses literal terms and never truncates to a single window',t=>{
  const name=".*['林']("
  const books=book(t,[...Array(12).fill(name+'见到阿禾。'),'林公子。'])
  delete books.narrativeRecordsAt
  const result=locateOutline(books,'book',{name,subject:'阿禾'})
  assert.equal(result.status,'unmatched')
  assert.deepEqual(result.co_chapters,Array.from({length:12},(_,i)=>i+1))
  assert.ok(result.hits.every(h=>h.count===1&&h.same_paragraphs===1))
})

test('invalid filters fail before any lookup outside the requested book or range',t=>{
  const books=book(t,['禁读：无效请求'])
  for(const input of [{name:''},{name:'甲\n乙'},{name:'甲',subject:''},{name:'甲',path:'other'},
    {name:'甲',through_chapter:0},{name:'甲',through_chapter:1.5},{name:'甲',through_chapter:2}]){
    assert.throws(()=>locateOutline(books,'book',input),/阅读截止章|需要单个人物/)
  }
  assert.deepEqual(books.cutoffs,[])
})

const request=brief=>({session:{snapshotEvents:()=>[{type:'user/message',data:{
  id:'author',source:{kind:'user'},content:[{type:'text',text:brief}]
}}]}})

test('an explicit unique alias keeps same-title search leads, never extra holders or records past the cutoff',t=>{
  const others=[person('healer','沈枝',['女医']),person('second','沈枝',['木匠'],[3])]
  const books=book(t,['沈枝起身。','沈枝点起火。','沈枝转身。','禁读：第四章'],others)
  const find=(who,name)=>locateSkill(books,'book',request('截至第3章，请更新'+who+'的控火能力。'),{name})
  const single=find('女医','女医'),qualified=find('沈枝（女医）','沈枝')
  assert.equal(find('沈枝','沈枝').status,'ambiguous')
  for(const r of [single,qualified]){
    const {selection:s}=r
    assert.equal(s.outline_target.id,'healer')
    assert.deepEqual(s.positions,[1,2,3])
    assert.deepEqual(s.co_chapters,[2])
    const receipt=lookupReceipt({source:()=>'proof'},request(''),r)
    assert.equal(receipt.can_commit,true)
    assert.equal(receipt.holder_qualified,true)
    assert.match(receipt.notice,/同名.*别称/)
    assert.doesNotMatch(JSON.stringify(receipt),/healer|second|木匠|女医|holder_scope/)
  }
  const current=request('截至第3章，请更新女医的控火能力。')
  checkSelection(books,'book',current,single.selection,true)
  others[1]={...others[1],id:'replacement'}
  assert.throws(()=>checkSelection(books,'book',current,single.selection,true),/重新定位/)
  others[1]={...others[1],freshness:'stale',evidence:[{...proof(3),version_id:72}]}
  assert.deepEqual(find('女医','女医').selection.positions,[1])
  others[1]=person('duplicate','沈枝',['女医'],[2])
  assert.equal(find('女医','女医').status,'ambiguous')
  others[1]=person('alias-of-different-title','沈林',['沈枝'],[2])
  assert.deepEqual(find('女医','女医').selection.positions,[1])
})

test('ambiguous holders expose only visible choices and require an explicit unique alias',t=>{
  const books=book(t,['女医唤起火光。','沈枝张开手。','沈枝转身。'],[
    person('first','沈枝',['女医','阿枝']),person('second','沈枝',['木匠','阿枝'],[3])])
  const find=(brief,input={})=>locateSkill(books,'book',request(brief),{name:'沈枝',...input})
  const choices=find('请帮我梳理沈枝的控火能力变化，更新到沈枝的人物档案。')
  assert.equal(choices.status,'ambiguous')
  assert.deepEqual(choices.matches,[{title:'沈枝',chapters:[1],aliases:['女医']},{title:'沈枝',chapters:[3],aliases:['木匠']}])
  assert.equal(find('请更新沈枝（阿枝）的控火能力。').status,'unmatched')
  assert.equal(find('请更新沈枝（陌生人）的控火能力。').status,'unmatched')
  const brief='请帮我梳理沈枝（女医）的控火能力变化，把核实的变化更新到沈枝的人物档案。'
  const {selection:s}=find(brief,{skill:'控火'})
  assert.deepEqual(s.outline_target,{id:'first',title:'沈枝',module:'core@2.ability',skill:'控火'})
  assert.equal(s.author_request.allowed,true)
  assert.deepEqual(s.positions,[1,2,3])
  assert.deepEqual(s.co_chapters,[1])
  checkSelection(books,'book',request(brief),s,true)
  assert.throws(()=>checkSelection(books,'book',request(brief.replace('女医','木匠')),s,true))
  const short=find('请梳理截至第2章沈枝的控火能力变化，把核实的变化更新到沈枝的人物档案里。')
  const receipt=lookupReceipt({source:()=>'source'},request(''),short)
  assert.deepEqual(receipt.first_matches,[1,2])
  assert.equal(receipt.can_commit,true)
  assert.equal(receipt.skill,'控火')
  assert.ok(!/女医|木匠|first"|唤起|阿枝/.test(JSON.stringify(receipt)))
  assert.throws(()=>find('请更新沈枝的控火能力。',{through_chapter:2}))
})

test('a skill qualifier and write access belong to the exact request, not the tool argument',t=>{
  const books=book(t,['沈枝唤起火光。'],[person('first','沈枝')])
  const find=(brief,skill,more)=>locateSkill(books,'book',request(brief),{name:'沈枝',skill,...more}).selection
  assert.equal(find('请更新沈枝的控火能力档案。','控火').author_request.allowed,true)
  assert.equal(find('请更新沈枝控火技能。','控火技能').outline_target.skill,'控火')
  for(const text of ['梳理沈枝控火能力。','请梳理沈枝的控火能力，更新到林澈的人物档案。',
    '请梳理沈枝的控火能力，并更新她的语言能力。','请核对沈枝的控火能力，更新她的外貌。',
    '请梳理沈枝的控火能力，更新到情节档案。','只分析沈枝的控火技能，不要登记。',
    '能否更新沈枝的控火能力？','请梳理沈枝的控火能力，等我确认后更新档案。']){
    let result
    try{result=find(text,'控火')}catch{continue}
    assert.equal(result.author_request.allowed,false,text)
  }
  assert.throws(()=>find('更新沈枝的控火能力。','火'))
  assert.throws(()=>find('更新沈枝的控火能力。','控水'))
  assert.throws(()=>find('更新沈枝的控火能力。','控火',{subject:'火'}))
  assert.throws(()=>find('请梳理小沈枝的控火能力。','控火'))
  assert.throws(()=>find('更新沈枝的控火和辨水技能。'))
  assert.throws(()=>find('有人说：“请更新沈枝的控火能力。”'))
})

test('a shorter registered name cannot absorb the remainder of a longer name into a skill',t=>{
  const books=book(t,['沈枝和沈分开练习。'],[person('a','沈'),person('b','沈枝')])
  const user=request('请更新沈枝控火能力。')
  assert.throws(()=>locateSkill(books,'book',user,{name:'沈'}),/截短/)
  const correct=locateSkill(books,'book',user,{name:'沈枝'}).selection
  assert.equal(correct.outline_target.id,'b')
  assert.equal(correct.outline_target.skill,'控火')
  checkSelection(books,'book',user,correct,true)
  const other=request('请更新沈的控火能力。')
  const selected=locateSkill(books,'book',other,{name:'沈'}).selection
  assert.equal(selected.outline_target.id,'a')
  checkSelection(books,'book',other,selected,true)
})

test('a changed source is a review signal, never a new identity or a disclosure of stale details',t=>{
  const old={...person('hidden','沈枝',['阿枝','旧名未公布'],[1,2]),freshness:'stale',
    evidence:[proof(1),{...proof(2),version_id:90}]}
  const live=person('visible','沈枝',['女医','阿枝'])
  const books=book(t,['女医看着火光。','新稿：她转身离去。','禁读：后文'],[live])
  const seen=[]
  books.characterIndexAt=(path,n)=>{seen.push(n);return [live,old]}
  const find=brief=>locateSkill(books,'book',request(brief),{name:'沈枝',skill:'控火'})
  const changed=find('请更新截至第2章沈枝的控火能力。')
  assert.equal(changed.status,'needs_review')
  assert.deepEqual(changed.review_chapters,[2])
  assert.equal(changed.can_commit,false)
  assert.ok(!/hidden|visible|旧名|女医|新稿|阿枝|不可返回|selection|source_id/.test(JSON.stringify(changed)))
  assert.deepEqual(seen,[2])
  assert.equal(find('请更新截至第2章沈枝（阿枝）的控火能力。').status,'needs_review')
  const early=find('请更新截至第1章沈枝的控火能力。')
  assert.equal(early.selection.outline_target.id,'visible')
  assert.ok(!JSON.stringify(early).includes('旧名'))
  const named=find('请更新截至第2章沈枝（女医）的控火能力。')
  assert.equal(named.selection.outline_target.id,'visible')
  assert.ok(!JSON.stringify(named).includes('旧名'))
  const missing=locateOutline(books,'book',{name:'旧名未公布',through_chapter:2})
  assert.equal(missing.status,'needs_review')
  assert.ok(!('id' in missing))
})

test('stale names still prevent binding an object to the only remaining current ID',t=>{
  const old={...person('old','船医'),freshness:'stale',evidence:[{...proof(1),version_id:90}]}
  const books=book(t,['阿枝看见船医。'],[])
  const pair={subject:'船医'},input={name:'阿枝',subject:'船医'}
  books.characterIndexAt=()=>[person('a','阿枝'),old,person('b','船医')]
  const result=locateOutline(books,'book',input,undefined,pair)
  assert.equal(result.status,'resolved')
  assert.ok(result.subject_conflict)
  assert.ok(!result.subject_id)
  for(const others of [[old],[old,{...old,id:'older'}]]){
    books.characterIndexAt=()=>[person('a','阿枝'),...others]
    const warning=locateOutline(books,'book',input,undefined,pair)
    assert.equal(warning.status,'needs_review')
    assert.equal(warning.review_role,'subject')
    assert.doesNotMatch(JSON.stringify(warning),/船医|old|阿枝/)
  }
})

test('a new identity conflict invalidates an already issued selection before any work',t=>{
  const current=person('a','沈枝')
  const books=book(t,['沈枝看见火光。'],[current])
  const agent=request('请帮我梳理沈枝的控火能力变化，把核实的变化更新到沈枝的人物档案里。')
  const {selection}=locateSkill(books,'book',agent,{name:'沈枝',skill:'控火'})
  checkSelection(books,'book',agent,selection,true)
  books.characterIndexAt=()=>[current,{...person('b','沈枝'),freshness:'stale',
    evidence:[{document_id:1,version_id:90}]}]
  assert.throws(()=>checkSelection(books,'book',agent,selection,true),/请重新定位/)
})

test('equivalent spellings block a mistaken holder without expanding literal searches',t=>{
  for(const [plain,variant] of [['A队长','Ａ队长'],['赤林','赤林'],['安娜II','安娜Ⅱ'],['花é','花e\u0301']]){
    const people=[person('a',plain,['北岸','药师A']),person('b',variant,['南岸','药师Ａ'],[2])]
    const books=book(t,[plain+'转身。',variant+'摇头。','北岸挥手。','药师A点头。'],people)
    const read=(name,alias)=>locateOutline(books,'book',{name,alias})
    assert.equal(read(plain).status,'ambiguous')
    assert.deepEqual(read(variant).matches.map(m=>m.aliases),[['北岸'],['南岸']])
    assert.equal(read(plain,'药师A').status,'unmatched')
    assert.equal(read(plain,'南岸').status,'unmatched')
    assert.equal(read('北岸').id,'a')
    assert.deepEqual(read('北岸').chapters,[3])
    assert.deepEqual(read(plain,'北岸').chapters,[1,3])
    const earlier=locateOutline(books,'book',{name:plain,through_chapter:1})
    assert.equal(earlier.id,'a')
    assert.deepEqual(earlier.chapters,[1])
    assert.equal(locateOutline(books,'book',{name:variant,through_chapter:1}).status,'unmatched')
  }
})

test('a stale variant still matters, including when it is the only other owner of a qualifier',t=>{
  const stale={...person('hidden','医师Ａ',['值班Ａ','未公开']),freshness:'stale',evidence:[{...proof(2),version_id:51}]}
  const books=book(t,['医师A守夜。','旧章重写。'],[person('a','医师A',['值班A','西院']),stale])
  const answer=locateOutline(books,'book',{name:'医师A'})
  assert.equal(answer.status,'needs_review')
  assert.deepEqual(answer.review_chapters,[2])
  assert.doesNotMatch(JSON.stringify(answer),/hidden|值班|未公开/)
  assert.equal(locateOutline(books,'book',{name:'医师A',alias:'值班A'}).status,'needs_review')
  assert.equal(locateOutline(books,'book',{name:'医师A',alias:'西院'}).id,'a')
})

test('a longer name blocks truncated skill selection before and after text normalization',t=>{
  for(const [name,full,user] of [['A','Ａ队长','A队长'],['e','e\u0301','e\u0301'],['沈','沈枝','沈枝']]){
    const books=book(t,['码头。'],[person('short',name),person('full',full)])
    assert.throws(()=>locateOutline(books,'book',{name},user+'控火'),/截短/)
  }
})

test('identity review compares only named paragraphs and keeps changes distinct from relocation',t=>{
  const books=book(t,['甲。\n灯灭。\n旧处。\n移位。\n重复。\n重复。','禁读：无关人物','禁读：超出限章'])
  books.readState('book',db=>db.exec(`PRAGMA query_only=OFF;
    INSERT INTO versions VALUES (201,1,'accepted','甲。
移位。
灯亮。
重复。
重复。'),(202,2,'accepted','禁读：他人原稿'),(203,3,'accepted','禁读：限章外原稿');
    PRAGMA query_only=ON`))
  const stale=(id,name,n,paragraphs)=>({...person(id,name,['不得返回']),freshness:'stale',
    evidence:paragraphs.map(paragraph=>({document_id:n,version_id:n+200,paragraph}))})
  books.characterIndexAt=()=>[stale('hidden','林大夫',1,[3,1,2,4,2]),stale('other','门卫',2,[1]),stale('later','林大夫',3,[1])]
  const result=locateSkill(books,'book',request('核对截至第2章林大夫的控火能力。'),{name:'林大夫',skill:'控火'})
  assert.equal(result.status,'needs_review')
  assert.equal(result.can_commit,false)
  assert.deepEqual(result.review_chapters,[1])
  assert.deepEqual(result.review_positions,[
    {chapter:1,paragraph:1,sameText:true},
    {chapter:1,paragraph:2,sameText:false,matchingParagraph:4},
    {chapter:1,paragraph:3,sameText:false},
    {chapter:1,paragraph:4,sameText:false,repeatedText:true}
  ])
  assert.equal(result.review_position_count,4)
  assert.equal(result.review_role,'holder')
  assert.doesNotMatch(JSON.stringify(result),/hidden|门卫|不得返回|重复。|旧处。|移位。|版本正文|document_id|version_id|quote|source_id/)
})

test('review coordinates are scene-local and never identify a new dossier',t=>{
  const books=book(t,[' ','禁读：限章外'])
  books.readState('book',db=>db.exec(`PRAGMA query_only=OFF;
    INSERT INTO documents VALUES(5,'scene','draft',2,105,1),(6,'scene','final',1,106,1);
    INSERT INTO versions VALUES(105,5,'accepted','新起句。
旧句。'),(205,5,'final','旧句。'),(106,6,'final','禁读：同章的别场');
    PRAGMA query_only=ON`))
  books.characterIndexAt=()=>[{...person('hidden','沈枝'),freshness:'stale',evidence:[{document_id:5,version_id:205,paragraph:1}]}]
  const result=locateOutline(books,'book',{name:'沈枝',through_chapter:1})
  assert.equal(result.status,'needs_review')
  assert.deepEqual(result.review_positions,[{chapter:1,scene:2,sceneParagraph:1,sameText:false,matchingParagraph:2}])
  assert.equal(result.id,undefined)
})

test('only bounded, unambiguous, verifiable positions can qualify a review warning',t=>{
  const lines=Array.from({length:14},(_,i)=>'原句'+i+'。').join('\n')
  const books=book(t,[lines])
  books.readState('book',db=>{
    db.exec('PRAGMA query_only=OFF')
    db.prepare("INSERT INTO versions VALUES (201,1,'accepted',?)").run(lines)
    db.exec('PRAGMA query_only=ON')
  })
  const refs=Array.from({length:14},(_,i)=>({document_id:1,version_id:201,paragraph:14-i}))
  const find=evidence=>{
    books.characterIndexAt=()=>[{...person('not-disclosed','林大夫'),freshness:'stale',evidence}]
    return locateSkill(books,'book',request('核对林大夫的控火能力。'),{name:'林大夫',skill:'控火'})
  }
  const many=find(refs)
  assert.equal(many.review_position_count,14)
  assert.equal(many.review_positions.length,12)
  assert.equal(many.review_positions.at(-1).paragraph,12)
  assert.match(many.message,/前 12 处/)
  for(const extra of [{version_id:99,paragraph:1},{version_id:99,paragraph:15},{version_id:201,paragraph:0}]){
    const result=find([{document_id:1,...extra},...refs.slice(6)])
    assert.equal(result.status,'needs_review')
    assert.equal(result.can_commit,false)
    assert.equal(result.review_positions,undefined)
    assert.deepEqual(result.review_chapters,[1])
  }
})

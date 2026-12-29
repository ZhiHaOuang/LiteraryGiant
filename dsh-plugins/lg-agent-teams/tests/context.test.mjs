import test from 'node:test'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {prepareSource,planningSource,verifySource,planningView,planningBasis} from '../src/context.js'
function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 db.exec(`CREATE TABLE project_meta(key TEXT,value TEXT);INSERT INTO project_meta VALUES('project_id','book');
 CREATE TABLE documents(id INTEGER,kind TEXT,state TEXT,sequence INTEGER,active_version_id INTEGER,title TEXT);
 CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT,state TEXT DEFAULT 'accepted');
 INSERT INTO documents VALUES(101,'chapter','draft',1,201,'第一章');INSERT INTO documents VALUES(102,'chapter','draft',2,202,'后文秘密');
 INSERT INTO document_versions(id,document_id,content) VALUES(202,102,'绝不能混入本轮');`)
 db.prepare('INSERT INTO document_versions(id,document_id,content) VALUES(201,101,?)').run('第一行。\r\n\r\n第二行。\n第三行。')
 const record={id:'knowledge',evidence:[{document_id:101}],freshness:'current',related_changed:[],approval:'candidate',payload:{claim:'人物相信守卫在桥上'}}
 const books={readState:(_p,fn)=>fn(db),storyData:()=>({records:[record,{...record,id:'future',evidence:[{document_id:102}],payload:{secret:'后文泄漏'}}],total:2})}
 return {db,books,record}
}
test('a draft document cannot expose a candidate or withdrawn active version',t=>{
 const {books,db}=setup(t)
 const read=()=>prepareSource(books,'test',{brief:'核对旧档',chapters:[1],through_chapter:1})
 const prior=read()
 for(const state of ['archived','candidate','rejected']){
  db.prepare('UPDATE document_versions SET state=? WHERE id=201').run(state)
  assert.throws(read,/缺少正文/)
  assert.throws(()=>verifySource(books,prior))
 }
 db.prepare("UPDATE document_versions SET state='final' WHERE id=201").run()
 assert.equal(read().chapters[0].version_id,201)
})

test('single-newline manuscript uses the story-data paragraph convention and fixed source identity',t=>{
 const {books}=setup(t),source=prepareSource(books,'/book',{chapters:[1],through_chapter:1,brief:'分析'})
 assert.deepEqual(source.chapters[0].paragraphs,['第一行。','第二行。','第三行。'])
 assert.equal(source.chapters[0].document_id,101);assert.equal(source.chapters[0].number,1)
 assert.equal(source.records.length,1);assert.equal(source.records[0].approval,'candidate')
 assert.ok(!JSON.stringify(source).includes('后文泄漏'));assert.ok(!JSON.stringify(source).includes('绝不能混入本轮'))
 assert.equal(verifySource(books,source),true)
})
test('selected chapter records are scoped before limits and rechecked on handoff',t=>{
 const {books,record}=setup(t),calls=[]
 const input={chapters:[1],through_chapter:2,brief:'只核对第一章'}
 const mixed={...record,id:'mixed',evidence:[...record.evidence,{document_id:102}]}
 const held={...record,id:'stale',freshness:'stale'}
 const scoped={...books,storyData:()=>assert.fail('no book-wide paging'),
  chapterRecordsAt:(path,n,ids)=>{calls.push([path,n,ids]);return [record,mixed,held]}}
 const read=()=>prepareSource(scoped,'test',input)
 const source=read()
 assert.deepEqual(calls,[['test',2,[101]]])
 assert.deepEqual(source.records.map(r=>r.id),['knowledge'])
 assert.ok(verifySource(scoped,source))
 record.payload.claim='修改已引用的判断'
 assert.throws(()=>verifySource(scoped,source),/变化/)
 scoped.chapterRecordsAt=()=>Array(2001).fill(record)
 assert.throws(read,/2000|上限/)
 scoped.chapterRecordsAt=()=>assert.fail('manuscript only')
 assert.deepEqual(prepareSource(scoped,'test',{...input,manuscript_only:true}).records,[])
})

test('scope follows selected records, while absent entities keep distinct local handles for both hosts',t=>{
 const {record,books}=setup(t)
 const input={brief:'核对作者选定的两段。',chapters:[1],through_chapter:2}
 const selected={...record,id:'person:here',type:'entity',title:'此人',payload:{entity_kind:'character',name:'此人'},
  display:{title:'后文秘密在称呼',character_role:{assignments:['越界评级']},character_portrait:{details:'越界侧写'},source_chapters:[1]}}
 const incident={...record,id:'event:present',type:'event',payload:{
  actors:['person:here','outside:one','outside:two'],location:'outside:mine',action:'原文说的是那位船夫。',scene:'outside:later'},
  links:[{relation:'supports',target:'person:here',explanation:'可见依据'},{relation:'causes',target:'outside:later',explanation:'越界后果'}],
  scope:{kind:'entity',targets:['outside:later','person:here']}}
 const rows=[selected,incident,{...record,type:'knowledge',payload:{holder:'outside:two',trigger_event:'event:present',previous_record:'outside:prior'}},
  {...record,id:'story-thread',type:'thread',payload:{setup_records:['outside:later','event:present'],actual_payoff:['outside:later']}},
  {...record,id:'rule',type:'world_rule',display:{reader_visibility:{revelations:[{id:'outside:later'}]}}},
  {...record,id:'outside:later',type:'event',evidence:[{document_id:102}]},
  {...record,id:'outside:two',type:'entity',freshness:'stale'}]
 const original=structuredClone(rows)
 const legacy={...books,storyData:()=>({total:rows.length,records:rows}),storyTimeProjection:data=>({members:data.map(r=>r.payload)})}
 for(const host of [legacy,{...legacy,chapterRecordsAt:()=>rows}]){
  const source=prepareSource(host,'test',input)
  assert.equal(source.records.length,5)
  assert.doesNotMatch(JSON.stringify(source),/outside:|越界|后文秘密/)
  assert.equal(source.records[0].display.title,'此人')
  const [person,event,belief,thread]=source.records
  assert.equal(person.partial_refs,undefined)
  assert.equal(event.partial_refs,true)
  assert.deepEqual(event.payload.actors,['person:here','@1','@2'])
  assert.equal(event.payload.location,'@3')
  assert.equal(event.payload.scene,null)
  assert.equal(event.payload.action,incident.payload.action)
  assert.deepEqual(event.links,[incident.links[0]])
  assert.deepEqual(event.scope.targets,['person:here'])
  assert.equal(belief.payload.holder,event.payload.actors[2])
  assert.equal(belief.payload.trigger_event,event.id)
  assert.equal(belief.payload.previous_record,null)
  assert.deepEqual(thread.payload,{setup_records:[event.id],actual_payoff:[]})
  assert.match(source.notice,/临时编号/)
  assert.ok(verifySource(host,JSON.parse(JSON.stringify(source))))
  const plan=planningSource(host,{id:'book',path:'test'},'owner',{...input,manuscriptOnly:false})
  assert.match(plan.notice,/临时编号/)
  assert.deepEqual(plan.records,source.records)
  assert.deepEqual(rows,original)
 }
})

test('a selected belief is described from its content, without the retrospective verdict',t=>{
 const {record,books}=setup(t)
 const item={...record,title:'她误以为门锁上了',summary:'后来发现门根本没有锁',type:'knowledge',
  display:{title:'从一开始就错了'},payload:{holder:'keeper',proposition:'门已经锁上。',stance:'doubts',acquired_by:'told'}}
 const input={brief:'梳理守卫的判断',chapters:[1],through_chapter:1}
 const source=prepareSource({...books,chapterRecordsAt:()=>[item]},'test',input)
 const result=source.records[0]
 assert.equal(result.title,'怀疑「门已经锁上」')
 assert.equal(result.display.title,result.title)
 assert.doesNotMatch(JSON.stringify(source),/误以为|后来发现|一开始就错了/)
 assert.equal(result.payload.proposition,item.payload.proposition)
 assert.equal(result.payload.acquired_by,'told')
 assert.equal(item.summary,'后来发现门根本没有锁')
})

test('a belief topic groups contradictory reports without suggesting the eventual answer',t=>{
 const {record,books}=setup(t)
 const early={...record,id:'belief:a',type:'knowledge',payload:{
  holder:'keeper',topic:'parent:alive',proposition:'父亲已死。',stance:'believes',previous_record:null}}
 const other={...early,id:'belief:b',payload:{...early.payload,topic:'keeper:replaced',proposition:'守卫已经离开。'}}
 const late={...early,id:'belief:c',payload:{...early.payload,previous_record:early.id,proposition:'父亲仍然在世。'}}
 const rows=[early,other],host={...books,chapterRecordsAt:()=>rows}
 const read=()=>prepareSource(host,'test',{brief:'核对变化',chapters:[1],through_chapter:1})
 const first=read()
 assert.doesNotMatch(JSON.stringify(first),/parent:alive|keeper:replaced|仍然在世/)
 assert.equal(first.records[0].payload.proposition,'父亲已死。')
 assert.equal(first.records[0].payload.stance,'believes')
 assert.notEqual(first.records[0].payload.topic,first.records[1].payload.topic)
 assert.match(first.notice,/同一认知主题/)
 rows.push(late)
 const second=read()
 assert.equal(second.records[0].payload.topic,second.records[2].payload.topic)
 assert.equal(second.records[0].payload.holder,second.records[2].payload.holder)
 assert.equal(second.records[2].payload.previous_record,early.id)
 assert.equal(early.payload.topic,'parent:alive')
 assert.ok(verifySource(host,second))
 assert.throws(()=>verifySource(host,first),/变化/)
})

test('an older host cannot reveal a later time boundary from a locally cited observation',t=>{
 const {books,record}=setup(t)
 record.story_time={kind:'interval',after_event:'start',before_event:'secret',label:'在后文秘密出场前'}
 record.links=[{target:'secret',relation:'before',explanation:'后文秘密出现'}]
 const read=()=>prepareSource(books,'test',{chapters:[1],through_chapter:2,brief:'核对前文'})
 const packet=read()
 assert.doesNotMatch(JSON.stringify(packet),/secret|后文秘密/)
 assert.equal(packet.records[0].payload.claim,record.payload.claim)
 assert.equal(packet.records[0].story_time.kind,'unknown')
 assert.equal(packet.records[0].time_incomplete,true)
 assert.equal(record.story_time.before_event,'secret')
 assert.ok(verifySource(books,packet))
})

test('over-budget chapter context keeps all claims and quotes with one raw digest per edition',t=>{
 const {books,record}=setup(t)
 const input={chapters:[1],through_chapter:1,brief:'核对第一章'}
 const digest=createHash('sha256').update('第一行。\r\n\r\n第二行。\n第三行。').digest('hex')
 const evidence=[{document_id:101,version_id:201,paragraph:2,quote:'第二行。',sha256:digest}]
 const records=Array.from({length:160},(_,i)=>({...record,id:'r'+i,revision:i+1,author_note:'不可当成事实',
  evidence,display:{title:'显示用'.repeat(64)},run_id:'r',created_at:'start'}))
 const scoped={...books,chapterRecordsAt:()=>records}
 const read=()=>prepareSource(scoped,'test',input)
 assert.ok(Buffer.byteLength(JSON.stringify(records))>120000)
 const source=read()
 assert.ok(Buffer.byteLength(JSON.stringify(source))<120000)
 assert.equal(source.records.length,records.length)
 assert.deepEqual(source.chapters[0].evidence_documents,[{document_id:101,version_id:201,sha256:digest}])
 assert.notEqual(source.chapters[0].sha256,digest)
 assert.deepEqual(source.records.map(r=>({...r.evidence[0],sha256:source.chapters[0].evidence_documents[0].sha256})),records.map(r=>r.evidence[0]))
 assert.equal(source.records[3].author_note,records[3].author_note)
 assert.equal(source.records[5].approval,'candidate')
 assert.equal(source.records[0].display,undefined)
 assert.ok(records[0].display)
 assert.equal(verifySource(scoped,source),true)
 records.at(-1).evidence=[{...evidence[0],sha256:'0'.repeat(64)}]
 assert.throws(read,/校验|来源/)
 records.at(-1).evidence=[{...evidence[0],version_id:202}]
 assert.throws(read,/版本|来源/)
 records.at(-1).evidence=evidence
 records.at(-1).payload={claim:'陈述已变'}
 assert.throws(()=>verifySource(scoped,source),/变化/)
})

test('oversized selections share matching excerpts without losing order, occurrences or local positions',t=>{
 const {books,record}=setup(t)
 const input={chapters:[1],through_chapter:1,brief:'核对第一章'}
 const sha256=createHash('sha256').update('第一行。\r\n\r\n第二行。\n第三行。').digest('hex')
 const point=paragraph=>({document_id:101,version_id:201,paragraph,quote:'行。',sha256})
 const records=Array.from({length:220},(_,i)=>({...record,id:'r'+i,
  evidence:[point(2),point(3),point(2),point(1),point(1),point(1)]}))
 const scoped={...books,chapterRecordsAt:()=>records}
 const read=()=>prepareSource(scoped,'test',input)
 const before=structuredClone(records)
 const source=read()
 assert.ok(Buffer.byteLength(JSON.stringify(source))<120000)
 assert.deepEqual(records,before)
 assert.match(source.notice,/evidence_documents.*quotes/)
 const [{quotes,...doc}]=source.chapters[0].evidence_documents
 assert.equal(Object.keys(quotes).length,3)
 assert.deepEqual(source.records.map(r=>({...r,evidence:r.evidence.map(({ref})=>({...doc,...quotes[ref]}))})),records)
 assert.equal(verifySource(scoped,JSON.parse(JSON.stringify(source))),true)
 records.at(-1).evidence[1]=point(1)
 assert.throws(()=>verifySource(scoped,source),/变化/)
 records.at(-1).evidence[1]={...point(2),quote:'第三行。'}
 assert.throws(read,/段落/)
})

test('changes to manuscript or contributing story records invalidate previously prepared work',t=>{
 const {db,books,record}=setup(t),input={chapters:[1],through_chapter:1,brief:'分析'}
 const source=prepareSource(books,'/book',input)
 record.payload.claim='另一判断';assert.throws(()=>verifySource(books,source),/已变化/)
 const newer=prepareSource(books,'/book',input)
 db.prepare('UPDATE document_versions SET content=? WHERE id=201').run('修改正文')
 assert.throws(()=>verifySource(books,newer),/已变化/)
})
test('unavailable chapters and incoherent reading cutoffs fail before a model call',t=>{
 const {books}=setup(t)
 for(const input of [{chapters:[1,1],through_chapter:1},{chapters:[2],through_chapter:1},{chapters:[3],through_chapter:3}])assert.throws(()=>prepareSource(books,'/book',{...input,brief:'分析'}))
})
test('team time projection receives only already admitted records and is part of frozen source',t=>{
 const {books}=setup(t)
 let note='组内先后未知'
 books.storyTimeProjection=records=>{
  assert.deepEqual(records.map(r=>r.id),['knowledge'])
  return {groups:[],unplaced:[],warnings:[note]}
 }
 const source=prepareSource(books,'/book',{chapters:[1],through_chapter:1,brief:'分析'})
 assert.deepEqual(source.temporal.warnings,[note]);assert.ok(verifySource(books,source))
 note='来源时序判断变化';assert.throws(()=>verifySource(books,source),/已变化/)
})


test('a verified replacement has one scope and no active question from an abandoned branch',()=>{
 const revised={id:'author-plan',title:'雾港',premise:'守桥',beats:['第11—16章 守桥','第17—25章 返航'],tradeoffs:['放下追查']}
 const question='先找守卫还是先去内城？'
 const answer='选用方案《雾港》\n前提：守桥\n第11—16章 守桥\n第17—25章 返航\n取舍：放下追查'
 const task={id:'direction:7',kind:'author_review',title:question,status:'done'}
 const other={...task,id:'diff',status:'waiting',title:'是否公开假身份？'}
 const previous={selected:revised.id,alternatives:[revised],authored:true,question,brief:'规划下一段',checks:['守卫离开了吗'],locations:[{check:1,chapter:7}],cards:{from:11,to:22,total:12}}
 const source={brief:'【作者答复 direction:7】\n'+question+'\n决定：'+answer,chapters:[],records:[],plan:{board:{tasks:[task,other]},authorAnswer:answer,contract:{cards:{from:11,to:25,total:15},checks:[]},previous}}
 const before=structuredClone(source)
 const view=planningView(source)
 assert.doesNotMatch(JSON.stringify(view),/先找守卫/)
 assert.equal(view.plan.previous.cards,undefined)
 assert.deepEqual(view.plan.contract.cards,source.plan.contract.cards)
 assert.deepEqual(view.plan.previous.alternatives,[revised])
 assert.equal(view.brief,previous.brief)
 assert.deepEqual(view.plan.board.tasks,[other])
 assert.deepEqual(view.plan.previous.locations,previous.locations)
 assert.deepEqual(view.plan.previous.checks,previous.checks)
 const main=planningBasis(source,{evidence:[]})
 assert.equal(main.previous.cards,undefined)
 assert.equal(main.previous.question,undefined)
 assert.deepEqual(source,before)
 const different={...source,brief:source.brief+'\n只改一段，保留后续。'}
 assert.equal(planningView(different).brief,different.brief)
 assert.deepEqual(planningView(different).plan.board,source.plan.board)
 const same={...source,plan:{...source.plan,previous:{...previous,cards:source.plan.contract.cards,authored:false}}}
 assert.deepEqual(planningView(same),same)
})

test('requesting just the manuscript never fetches extractions, keeps paragraph and source checks',t=>{
 const {books,db,record}=setup(t)
 const input={chapters:[1],through_chapter:1,brief:'只读原文'}
 const normal=prepareSource(books,'/book',input)
 assert.equal(normal.records.length,1)
 assert.deepEqual(prepareSource(books,'/book',{...input,manuscript_only:false}),normal)
 record.payload.claim='长'.repeat(42000)
 assert.throws(()=>prepareSource(books,'/book',input),/120 KB.*manuscript_only/)
 const plain={...input,manuscript_only:true}
 const noRecords={...books,storyData:()=>assert.fail('不得查询其他提取资料'),storyTimeProjection:()=>assert.fail('不得生成资料时序')}
 const s=prepareSource(noRecords,'/book',plain)
 assert.deepEqual(s.chapters,normal.chapters)
 assert.deepEqual(s.records,[])
 assert.equal(s.manuscript_only,true)
 assert.equal(s.temporal,undefined)
 assert.doesNotMatch(JSON.stringify(s),/后文秘密|后文泄漏|绝不能混入本轮|守卫/)
 assert.match(s.notice,/未查询/)
 assert.ok(verifySource(noRecords,s))
 assert.throws(()=>verifySource(noRecords,{...s,records:[record]}),/资料|来源/)
 for(const override of [{chapters:[2]},{chapters:[1,1]},{manuscript_only:'true'},{outline_target:{id:'hero',module:'core@2.profile'}}])
   assert.throws(()=>prepareSource(books,'/book',{...plain,...override}))
 db.prepare('UPDATE document_versions SET content=? WHERE id=201').run('重写后的句子。')
 assert.throws(()=>verifySource(noRecords,s),/已变化/)
 db.prepare('UPDATE document_versions SET content=? WHERE id=201').run('长'.repeat(42000))
 assert.throws(()=>prepareSource(noRecords,'/book',plain),e=>/120 KB/.test(e.message)&&!e.message.includes('manuscript_only'))
})

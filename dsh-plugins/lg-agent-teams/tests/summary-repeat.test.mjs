import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {createOutline} from '../../lg-storydata/src/service.js'
import {priorSummary,reviewTarget} from '../src/outline.js'
import {checkManualGrant} from '../src/outline-grant.js'
import {findSummary,checkSummarySource} from '../src/summary-lookup.js'
import {locateSummaries} from '../src/summary-locator.js'
import {summaryStep,submitSummary,assessSummary} from '../src/summary-sync.js'
import {verifySummaryWrite} from '../src/summary-record.js'

const chapters=['大雾时渡口停航。涨潮时灯塔熄灭。','雾散后渡口复航。','大风时也会熄灯。']
const row=(id,type,title,n=1)=>({id,type,title,payload:{},approval:'candidate',freshness:'current',
  related_changed:[],evidence:[{document_id:n,version_id:100+n}]})
const plot=row('event-old','event','渡口停航')
const world=row('rule-old','world_rule','涨潮时灯塔熄灭')
const taskInfo={plot:{name:'渡口停航',brief:'请更新渡口停航情节。',quote:'大雾时渡口停航。'},
  world:{name:'涨潮熄灭',brief:'请核实涨潮熄灭的规则，登记到环境档案。',quote:'涨潮时灯塔熄灭。'}}

function fixture(t,section){
  const {name,brief,quote}=taskInfo[section]
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE project_meta(key TEXT PRIMARY KEY,value TEXT); INSERT INTO project_meta VALUES('project_id','book')")
  db.exec("CREATE TABLE documents(id INTEGER PRIMARY KEY,title TEXT,kind TEXT,state TEXT,active_version_id INTEGER,sequence INTEGER,parent_id INTEGER)")
  db.exec("CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,state TEXT,content TEXT)")
  db.exec("CREATE TABLE lg_story_data_records(id TEXT PRIMARY KEY)")
  chapters.forEach((body,i)=>{
    db.prepare("INSERT INTO documents VALUES(?,?,'chapter','draft',?,?,NULL)").run(i+1,'章'+i,i+101,i)
    db.prepare("INSERT INTO document_versions VALUES(?,?,'draft',?)").run(i+101,i+1,body)
  })
  const records=[structuredClone(section==='plot'?plot:world)]
  const books={readState:(_,fn)=>fn(db),changeState:(_,fn)=>fn(db),narrativeRecordsAt:()=>records}
  const outline=createOutline(books)
  const main=()=>outline.main('book',{section}).items
  let turn=0
  function lookup(input={section,name},text=brief){
    const id=String(++turn)
    const agent={id:'lead',session:{snapshotEvents:()=>[{type:'user/message',data:{id,source:{kind:'user'},content:[{type:'text',text}]}}]}}
    let source,writer
    const store={source:(_,s)=>{source=s;return id},task:()=>writer}
    const result=findSummary(books,'book',agent,input,store)
    const check=()=>checkSummarySource(books,'book',agent,source,true)
    function register(decision='create',approve=true,at='c1p1',literal=quote,other_material){
      check()
      const read=()=>priorSummary(outline,source,source.summary_target.id)
      const member=(outline_action,child,inputs=[])=>({owner:agent.id,source_id:id,child,inputs,outline_action,
        context_read:true,summary_sync:true,outline_priors:{[source.summary_target.id]:read().revision}})
      const request={tools:[{name:'lg_outline_propose'},{name:'lg_outline_review'}]}
      writer=member('propose','writer')
      const data=summaryStep(request,outline,store,writer,source)
      const seen=JSON.parse(data.step.messages[0].content[0].text)
      const proposal={beat:name,decision,comparison:'核对本次提议和旧档。',...decision!=='unchanged'&&{
        text:literal,basis:'text',evidence:[{at,quote:literal}]}}
      writer.artifact=submitSummary(outline,books,source,writer,proposal)
      writer.status='completed'
      const reviewer=member('review','reviewer',['writer'])
      const audit=summaryStep(request,outline,store,reviewer,source)
      const review=assessSummary(outline,store,source,reviewer,{decision:approve?'approved':'rejected',reason:'复核原文。',
        ...decision!=='unchanged'&&section==='plot'&&{plot_scope:{focus:name,scope:'切题',stage:'已发生',at,quote:literal}},
        ...other_material&&{other_material}})
      if(review.status!=='approved')return {seen,status:review.status,review,audit:audit.step}
      check()
      const diff=reviewTarget(outline,store,source,reviewer)
      checkManualGrant(books,outline,agent,source,diff)
      const receipt=outline.commit('book',review.token)
      return {status:receipt.status,written:verifySummaryWrite(read(),diff),seen}
    }
    return {agent,result,source,check,register}
  }
  return {db,records,books,outline,lookup,main}
}

for(const section of ['plot','world']){
  test(section+' repeat sees the prior item and both the old and new evidence chapters',t=>{
    const {records,lookup,main,db}=fixture(t,section)
    db.prepare("UPDATE document_versions SET content=? WHERE id=102").run('旧志记载，'+taskInfo[section].quote)
    const initial=lookup().register()
    assert.equal(initial.status,'committed')
    assert.equal(initial.written.title,taskInfo[section].name)
    records[0].evidence=[{document_id:2,version_id:102}]
    const again=lookup()
    assert.equal(again.result.can_commit,true)
    assert.deepEqual(again.result.chapters,[1,2])
    assert.throws(()=>again.register('unchanged'),/other_material/)
    const repeated=again.register('unchanged',true,undefined,undefined,'historical')
    assert.deepEqual(JSON.parse(repeated.audit.messages[0].content[0].text).other_chapters,[2])
    assert.equal(repeated.review.other_material,'historical')
    assert.equal(repeated.status,'no_change')
    assert.equal(repeated.seen.current.text,initial.written.text)
    assert.equal(main()[0].revision,1)
  })

  test(section+' changed extraction ID cannot create a second Main with the same author heading',t=>{
    const {records,lookup,main}=fixture(t,section)
    lookup().register()
    records[0].id='other'
    const next=lookup()
    if(next.result.can_commit)next.register()
    assert.equal(main().length,1)
    assert.equal(next.result.status,'ambiguous')
    assert.equal(next.source,undefined)
  })
}

test('one of two active same-name IDs cannot be selected by chance',t=>{
  const {records,lookup,main}=fixture(t,'plot')
  lookup().register()
  records.push({...plot,id:'another'})
  assert.equal(lookup().result.status,'ambiguous')
  assert.equal(main().length,1)
})

test('one check covers all uncited supplemental chapters. Contradictions cannot be approved',t=>{
  const {records,lookup,main}=fixture(t,'plot')
  lookup().register()
  records[0].evidence=[{document_id:2,version_id:102},{document_id:3,version_id:103}]
  const audit=lookup()
  for(const category of ['gap','counterexample','uncertain'])
    assert.throws(()=>audit.register('unchanged',true,undefined,undefined,category),/other_material/)
  const reject=audit.register('unchanged',false)
  assert.deepEqual(JSON.parse(reject.audit.messages[0].content[0].text).other_chapters,[2,3])
  assert.equal(reject.status,'rejected')
  assert.equal(main()[0].revision,1)
})

test('a pending rewrite that cites the old chapter alone requires the same check',t=>{
  const {records,lookup,main,db}=fixture(t,'world')
  const old='旧令规定，涨潮时灯塔熄灭。'
  db.prepare("UPDATE document_versions SET content=? WHERE id=101").run(old)
  lookup().register()
  records[0].evidence=[{document_id:3,version_id:103}]
  const audit=lookup()
  assert.throws(()=>audit.register('update',true,'c1p1',old),/other_material/)
  assert.equal(audit.register('update',false,'c1p1',old,'gap').status,'rejected')
  assert.equal(main()[0].revision,1)
})

test('an independent reviewer can flag an omission before a first registration',t=>{
  const {lookup,main}=fixture(t,'plot')
  assert.equal(lookup().register('unchanged',false).status,'rejected')
  assert.deepEqual(main(),[])
  assert.equal(lookup().register().status,'committed')
})

test('short reviewed heading vetoes a re-import under the original longer wording, not other topics',t=>{
  const {records,lookup,main}=fixture(t,'world')
  lookup().register()
  records[0].approval='withdrawn'
  records.push({...world,id:'new-rule'})
  const longer=lookup({section:'world',name:world.title},'请更新涨潮时灯塔熄灭的环境档案。')
  assert.equal(longer.result.status,'ambiguous')
  assert.equal(longer.source,undefined)
  records.push(row('wind','world_rule','大风熄灯',3))
  const other=lookup({section:'world',name:'大风熄灯'},'请更新大风熄灯的环境档案。')
  assert.equal(other.result.can_commit,true)
  assert.equal(other.register('create',true,'c3p1',chapters[2]).status,'committed')
  assert.equal(main().length,2)
})

test('newly committed competing Main invalidates an earlier authorization before commit',t=>{
  const {records,lookup,main}=fixture(t,'plot')
  const initial=lookup()
  assert.equal(initial.result.can_commit,true)
  records[0].id='second'
  lookup().register()
  records[0].id=plot.id
  assert.throws(initial.check,/重新定位/)
  assert.equal(main().length,1)
})

test('same ID with inaccessible prior evidence is unavailable before assignment',t=>{
  const {records,lookup,books}=fixture(t,'plot')
  records[0].evidence=[{document_id:2,version_id:102}]
  lookup().register('create',true,'c2p1',chapters[1])
  records[0].evidence=plot.evidence
  const options={section:'plot',name:plot.title,through_chapter:1}
  const early=lookup(options,'截至第1章，请更新渡口停航情节。')
  assert.equal(early.result.status,'ambiguous')
  assert.equal(early.source,undefined)
  assert.doesNotMatch(JSON.stringify(early.result),/复航|event-old/)
  const visible=locateSummaries(books,'book',options)
  assert.equal('reserved' in visible,false)
  assert.deepEqual(visible.matches[0].chapters,[1])
  assert.deepEqual(lookup().result.chapters,[1,2])
})

test('a replacement version can renew only the exact single-chapter ID with independent review',t=>{
  const {db,records,lookup,main}=fixture(t,'plot')
  lookup().register()
  db.exec("INSERT INTO document_versions SELECT 222,document_id,state,content FROM document_versions WHERE id=101")
  db.exec("UPDATE documents SET active_version_id=222 WHERE id=1")
  records[0].evidence=[{document_id:1,version_id:222}]
  assert.equal(lookup().result.status,'located')
  assert.equal(lookup().register('unchanged').status,'needs_review')
  assert.equal(lookup({section:'plot',name:plot.title},'请核实渡口停航情节。').source,undefined)
  records[0].evidence.push({document_id:2,version_id:102})
  assert.equal(lookup().result.status,'ambiguous')
  records[0].evidence.pop()
  records[0].id='new-id'
  assert.equal(lookup().result.status,'ambiguous')
  assert.equal(main()[0].freshness,'stale')
  records[0].id=plot.id
  const renewed=lookup().register('update')
  assert.equal(renewed.status,'committed')
  assert.equal(renewed.written.evidence[0].version_id,222)
  assert.deepEqual(main().map(item=>[item.id,item.revision,item.freshness]),[[plot.id,2,'current']])
  assert.equal(lookup().register('unchanged').status,'no_change')
})

test('an outdated index points only to its reviewed head, never withdrawn or differently scoped material',t=>{
  const {db,records,books,lookup,main}=fixture(t,'plot')
  lookup().register()
  db.exec("INSERT INTO document_versions VALUES(222,1,'draft','大风时渡口停航。')")
  db.exec("UPDATE documents SET active_version_id=222 WHERE id=1")
  db.exec("ALTER TABLE lg_story_data_records ADD COLUMN head TEXT")
  db.exec("CREATE TABLE lg_story_data_revisions(id TEXT PRIMARY KEY)")
  db.prepare("INSERT INTO lg_story_data_records VALUES(?,'old')").run(plot.id)
  const stale={...records.pop(),revision:'old',freshness:'stale'}
  let reply=stale
  books.storyData=()=>({records:[reply]})
  assert.equal(lookup().source.summary_target.id,plot.id)
  for(const change of [{approval:'withdrawn'},{approval:'rejected'},{related_changed:['a']},{freshness:'invalid'},
    {revision:'different'},{title:'其他档案'},{evidence:[{document_id:2,version_id:102}]}]){
    reply={...stale,...change}
    assert.equal(lookup().source,undefined)
  }
  assert.deepEqual(main().map(m=>[m.revision,m.freshness]),[[1,'stale']])
})

test('manual indexed grants cannot use a detached heading to create or update either ID',t=>{
  const {records,lookup,books,outline}=fixture(t,'plot')
  const {agent,source,register}=lookup()
  const manual=id=>checkManualGrant(books,outline,agent,{...source,summary_target:undefined},
    {changes:[{after:{id,section:'plot',title:plot.title,module:'core@1.summary',links:[]}}]})
  manual(plot.id)
  register()
  records[0].id='new-id'
  assert.throws(()=>manual('new-id'),/作者/)
  assert.throws(()=>manual(plot.id),/作者/)
})

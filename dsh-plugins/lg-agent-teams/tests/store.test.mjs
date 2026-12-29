import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {hash} from '../src/contracts.js'
import {TeamStore} from '../src/store.js'
const setup=(t,limit=100)=>{const directory=mkdtempSync(join(tmpdir(),'lg-team-test-'));const store=new TeamStore(directory,'test',limit);t.after(()=>store.close());return {store,directory}}
const input={role:'analysis',objective:'分析现场',operation:'a',inputs:[],method:true,prompt_hash:'test'}
test('chapter usage keeps single-source, shared and unassigned requests disjoint across books and archives',t=>{
 const {store}=setup(t,null),path='/books/novel',bookId='novel'
 const usage={inputTokens:50,cacheReadTokens:20,cacheWriteTokens:5,outputTokens:25,reasoningTokens:12}
 function record(session,usage){
  const r=store.reserve({sessionId:session})
  store.finish(r.id,{status:'completed',usage})
  return r.id
 }
 function task(operation,ids,at=path,book_id=bookId){
  const source_id=store.source(operation,{fingerprint:operation,path:at,book_id,chapters:ids.map(document_id=>({document_id}))})
  return store.createTask(operation,{...input,operation,source_id}).task.child
 }
 const single=task('one',[51]),shared=task('both',[51,82])
 record(single,usage);record(single,null);record(shared,usage)
 store.bind('ordinary','coordinator',path);record('ordinary',usage)
 record(task('old-book',[51],path,'prior-project'),null)
 record(task('legacy',[51],path,null),null)
 record(task('other',[51],path+'-other'),usage)
 const archived=record(single,usage)
 store.db.prepare('INSERT INTO dashboard_archives VALUES(?,?,?)').run(archived,'fixture',new Date().toISOString())
 assert.deepEqual(store.chapterUsage(path,bookId),{chapters:{51:{requests:2,measured:1,tokens:100}},
  multi:{requests:1,measured:1,tokens:100},unassigned:{requests:2,measured:1,tokens:100}})
})
test('operations are idempotent and dependencies cannot cross sessions or snapshots',t=>{
 const {store}=setup(t);const source_id=store.source('owner',{fingerprint:'one',path:'/fixture'})
 const first=store.createTask('owner',{...input,source_id});assert.equal(first.created,true)
 assert.equal(store.createTask('owner',{...input,source_id}).task.id,first.task.id)
 assert.throws(()=>store.createTask('owner',{...input,source_id,objective:'不同'}),/操作标识/)
 assert.throws(()=>store.createTask('other',{...input,source_id}),/当前会话/)
 assert.throws(()=>store.createTask('owner',{...input,source_id,operation:'b',inputs:[first.task.id]}),/未完成/)
 store.update(first.task.id,{status:'completed',artifact:{summary:'candidate'}})
 assert.equal(store.createTask('owner',{...input,role:'planning',source_id,operation:'b',inputs:[first.task.id]}).created,true)
 const other=store.source('owner',{fingerprint:'two',path:'/fixture'})
 assert.throws(()=>store.createTask('owner',{...input,source_id:other,operation:'c',inputs:[first.task.id]}),/范围不同/)
})
test('two DB connections share an exact request ceiling; failures and unfinished attempts count',t=>{
 const {store,directory}=setup(t,2),second=new TeamStore(directory,'test',2);t.after(()=>second.close())
 store.bind('parent','coordinator','/fixture')
 const first=store.reserve({sessionId:'parent',provider:'mock',model:'mock'})
 store.finish(first.id,{status:'failed',usage:null})
 second.reserve({sessionId:'parent',provider:'mock',model:'mock'})
 assert.throws(()=>store.reserve({sessionId:'parent'}),/耗尽/)
 assert.deepEqual(store.overview().roles[0],{role:'coordinator',requests:2,inputTokens:0,outputTokens:0,tokens:0,knownUsage:0,failed:1,pending:1,requestShare:1,tokenShare:0})
 assert.equal(store.overview().budget.used,2)
})
test('cache tokens and failures are attributed by actual session role, not by parent totals',t=>{
 const {store}=setup(t)
 store.bind('parent','coordinator','/a');store.bind('child','writing','/a','task-x');store.bind('other','analysis','/b','task-y')
 const parent=store.reserve({sessionId:'parent'}),child=store.reserve({sessionId:'child'}),other=store.reserve({sessionId:'other'})
 store.finish(parent.id,{status:'completed',usage:{inputTokens:10,outputTokens:5,cacheReadTokens:20,cacheWriteTokens:2}})
 store.finish(child.id,{status:'completed',usage:{inputTokens:10,outputTokens:53}})
 store.finish(other.id,{status:'failed',usage:null})
 const v=store.overview({path:'/a'});assert.equal(v.tokens,100);assert.equal(v.requests,2);assert.equal(v.roles[0].tokenShare,.37);assert.equal(v.roles[3].tokenShare,.63)
 assert.equal(store.overview().unknownUsage,1);assert.equal(store.overview().requests,3)
 assert.throws(()=>store.finish(child.id,{}),/已结算/)
})
test('result request snapshot includes title and failed member calls, excludes unrelated conversations',t=>{
 const {store}=setup(t);store.bind('owner','coordinator','/book');store.bind('other','coordinator','/book')
 const source_id=store.source('owner',{fingerprint:'one',path:'/book'})
 const {task}=store.createTask('owner',{...input,source_id})
 store.reserve({sessionId:'owner'});store.reserve({sessionId:'owner',purpose:'session-title'})
 const failed=store.reserve({sessionId:task.child});store.finish(failed.id,{status:'failed',usage:null})
 store.reserve({sessionId:'other'})
 const snapshot=store.requestSnapshot('owner')
 assert.equal(snapshot.conversation.requests,3)
 assert.deepEqual(snapshot.conversation.by_role,{coordinator:2,analysis:1,planning:0,writing:0})
 assert.equal(snapshot.budget.used,4);assert.equal(snapshot.budget.remaining,96)
})
test('individual member ceiling and explicit budget closure persist across reopening',t=>{
 const {store,directory}=setup(t);store.bind('child','analysis','/a','one')
 for(let i=0;i<6;i++)store.reserve({sessionId:'child'})
 assert.throws(()=>store.reserve({sessionId:'child'}),/最多 6/)
 store.closeBudget();const reopened=new TeamStore(directory,'test');t.after(()=>reopened.close())
 reopened.bind('main','coordinator','/a');assert.throws(()=>reopened.reserve({sessionId:'main'}),/已关闭/)
 assert.equal(reopened.overview().budget.used,6)
})
test('interactive usage exceeds both old ceilings and leaves closed experiment rows untouched',t=>{
 const {store,directory}=setup(t,1)
 store.bind('owner','coordinator','/book')
 store.reserve({sessionId:'owner'});store.closeBudget()
 const original=store.db.prepare('SELECT * FROM requests').all(),closures=store.db.prepare('SELECT * FROM closures').all()
 const usage=new TeamStore(directory,'interactive-usage',null);t.after(()=>usage.close())
 usage.bind('child','writing','/book','interactive-task')
 for(let i=0;i<120;i++){
  const row=usage.reserve({sessionId:'child'})
  usage.finish(row.id,{status:'completed',usage:{inputTokens:2,outputTokens:1}})
 }
 assert.equal(usage.overview().budget.mode,'usage')
 assert.equal(usage.overview().budget.limit,null)
 assert.equal(usage.overview().budget.used,120)
 assert.equal(usage.overview().budget.closed,false)
 assert.equal(usage.requestSnapshot('child').budget.remaining,null)
 assert.equal(usage.overview().roles.find(r=>r.role==='writing').tokens,360)
 assert.deepEqual(usage.db.prepare('SELECT * FROM requests WHERE budget=?').all('test'),original)
 assert.deepEqual(usage.db.prepare('SELECT * FROM closures').all(),closures)
 assert.throws(()=>store.reserve({sessionId:'owner'}),/已关闭/)
 assert.throws(()=>usage.closeBudget(),/仅计量/)
 usage.close()
 const reopened=new TeamStore(directory,'interactive-usage',null);t.after(()=>reopened.close())
 assert.doesNotThrow(()=>reopened.reserve({sessionId:'child'}))
 assert.equal(reopened.overview().budget.used,121)
})
test('count-only mode must be explicit; invalid numeric caps cannot silently disable limits',t=>{
 const {directory}=setup(t)
 for(const limit of [0,-1,101,Infinity,NaN])assert.throws(()=>new TeamStore(directory,'bad',limit),/请求额度/)
})
test('cold recovery preserves candidates and live work, interrupts only missing activations without replay',t=>{
 const {store,directory}=setup(t),source_id=store.source('owner',{fingerprint:'one',path:'/book'})
 const a=store.createTask('owner',{...input,source_id}).task,b=store.createTask('owner',{...input,source_id,operation:'b'}).task,c=store.createTask('owner',{...input,source_id,operation:'c'}).task
 store.update(a.id,{status:'completed',artifact:{summary:'保留候选'}})
 const reopened=new TeamStore(directory,'test');t.after(()=>reopened.close());reopened.recover(child=>child===c.child)
 assert.equal(reopened.task(a.id).artifact.summary,'保留候选');assert.equal(reopened.task(a.id).status,'completed')
 assert.equal(reopened.task(b.id).status,'interrupted');assert.equal(reopened.task(c.id).status,'starting')
 assert.equal(reopened.createTask('owner',{...input,source_id,operation:'b'}).created,false)
 assert.equal(reopened.overview().budget.used,0)
})
test('another live host cannot take over a task store; normal disposal releases only its own claim',t=>{
 const {store,directory}=setup(t),other=new TeamStore(directory,'test');t.after(()=>other.close())
 store.claimRuntime();assert.throws(()=>other.claimRuntime(),/活跃宿主/)
 store.close();assert.doesNotThrow(()=>other.claimRuntime())
})


test('dashboard archive excludes only chosen stats, preserving requests, snapshots and budget across restart',t=>{
 const {store,directory}=setup(t,2);store.bind('owner','coordinator','/book')
 const old=store.reserve({sessionId:'owner'}),recent=store.reserve({sessionId:'owner'})
 store.finish(old.id,{status:'completed',usage:{inputTokens:100,outputTokens:10}})
 store.finish(recent.id,{status:'completed',usage:{inputTokens:20,outputTokens:5}})
 const original=store.db.prepare('SELECT json FROM requests WHERE id=?').get(old.id).json
 store.db.prepare('INSERT INTO dashboard_archives VALUES(?,?,?)').run(old.id,'legacy-unrecorded-experiment',new Date().toISOString())
 const reopened=new TeamStore(directory,'test',2);t.after(()=>reopened.close())
 const view=reopened.overview({path:'/book'})
 assert.equal(view.requests,1);assert.equal(view.tokens,25)
 assert.deepEqual(view.monitoring.series.map(r=>r.id),[recent.id])
 assert.equal(view.budget.used,2);assert.throws(()=>reopened.reserve({sessionId:'owner'}),/耗尽/)
 assert.equal(reopened.requestSnapshot('owner').conversation.requests,2)
 assert.equal(reopened.db.prepare('SELECT json FROM requests WHERE id=?').get(old.id).json,original)
 assert.equal(reopened.overview({from:'2099-01-01'}).requests,0)
})

test('belief review notices are local to the book, dossier, revision and subject, independent of a chat restart',t=>{
 const {store,directory}=setup(t)
 const scope={path:'/books/novel',book_id:'novel',id:'actor',revision:2,subject:'林澈'}
 const record=(label,patch={})=>{
  const source_id=store.source(label,{fingerprint:label,path:scope.path,book_id:scope.book_id,
    outline_target:{id:scope.id,module:'core@2.state',subject:scope.subject}})
  const task=store.createTask(label,{...input,source_id,belief_sync:true,outline_action:'discover'}).task
  store.update(task.id,{status:'completed',series_receipt:{revision:2,status:'partial',commit_approved:true,
    coverage:{subject:scope.subject,review_chapters:[3,4]},windows:[{gaps:{previous:[{key:'light',reason:'private'}]}}],
    partial_head:{stored_count:3,review_keys:['light','light']},...patch}})
 }
 record('initial')
 const second=new TeamStore(directory,'test')
 t.after(()=>second.close())
 const flags=delta=>second.beliefReviewKeys({...scope,...delta})
 assert.deepEqual(flags(),['light'])
 for(const delta of [{path:'/another'},{book_id:'other'},{id:'other'},{revision:3},{subject:'林'}])assert.deepEqual(flags(delta),[])
 const at=(revision,changed,entry='light')=>flags({revision,entries:[{key:entry,changed}]})
 assert.deepEqual(at(3,1),['light'],'editing an unrelated key must not resolve a dispute')
 assert.deepEqual(at(3,3),[],'a changed or reintroduced key is a new judgment')
 assert.deepEqual(at(3,1,'pier'),[])
 assert.deepEqual(at(1,1),[],'no future reviews on a past dossier')
 record('read',{commit_approved:false,status:'read_only',partial_head:null})
 record('incomplete',{status:'partial',issue:'预算',partial_head:null})
 record('short',{status:'no_change',partial_head:null,coverage:{subject:scope.subject,pending_count:0,checked:[3]}})
 assert.deepEqual(flags(),['light'])
 record('clear',{status:'no_change',partial_head:null,coverage:{subject:scope.subject,pending_count:0,checked:[1,3,4]}})
 assert.deepEqual(flags(),[])
 record('again')
 assert.deepEqual(flags(),['light'])
 const coverage={subject:scope.subject,through_chapter:12,previously_checked_count:1,named_chapters:6,checked:[2],
  checked_count:1,pending_count:2,review_chapters:[3,4],unresolved_count:2,missing_count:1,holder:'private'}
 const windows=[{gaps:{findings:[{quote:'private'}],previous:[{key:'light'}]}}]
 const summary={through:12,matched:6,prior:1,checked:1,pending:2,review:2,missing:1,openNew:1,contested:0,openPrior:1}
 const check=delta=>second.beliefReview({...scope,...delta}).lastCheck
 assert.equal(check(),undefined)
 record('partial',{coverage,windows})
 assert.deepEqual(check(),summary)
 for(const delta of [{path:'/another'},{book_id:'other'},{id:'other'},{revision:3,entries:[{key:'light',changed:1}]},{subject:'林'}])
  assert.equal(check(delta),undefined)
 record('unverified',{coverage,windows,partial_head:null,issue:'private'})
 assert.equal(check(),undefined)
 // Older interrupted receipts had confirmed writes but no partial_head.
 // A current registered key anchors the warning, not the text of a draft.
 const interrupted={...windows[0],status:'interrupted',revision:2,read:[3,4],
   written:[{op:'update',key:'beacon',value:{target:scope.subject,conclusion:'private'}}]}
 const proof={entries:[{key:'beacon',changed:2}]}
 const interruptedCheck={...summary,interrupted:true}
 record('stopped',{coverage,windows:[interrupted],partial_head:null})
 assert.deepEqual(check(proof),interruptedCheck)
 assert.deepEqual(flags(proof),[])
 assert.equal(check(),undefined)
 for(const delta of [{key:'other',changed:2},{key:'beacon',changed:1}])
  assert.equal(check({entries:[delta]}),undefined)
 assert.equal(check({...proof,revision:3}),undefined)
 for(const [i,patch] of [{revision:1},{written:[]},{status:'author'},{written:[
   {...interrupted.written[0],value:{target:'另一个人'}}]}].entries()){
   record('stopped-'+i,{coverage,windows:[{...interrupted,...patch}],partial_head:null})
   assert.equal(check(proof),undefined)
 }
 record('verified stop',{coverage,windows:[interrupted],partial_head:{stored_count:1,review_keys:[]}})
 assert.deepEqual(check(proof),interruptedCheck)
 record('bad-count',{coverage:{...coverage,named_chapters:5},windows})
 assert.equal(check(),undefined)
 record('new-finding',{coverage:{...coverage,unresolved_count:1},partial_head:null,current:[{reason:'private'}],
  windows:[{gaps:{findings:[{quote:'private',unsupported:true}],previous:[]}}]})
 assert.deepEqual(check(),{...summary,contested:1,openPrior:0})
 record('readonly',{status:'read_only',commit_approved:false})
 assert.deepEqual(check(),{...summary,contested:1,openPrior:0})
 const mention=(chapter,paragraph)=>({unsupported:true,claim:'private',reason:'private',
  evidence:{chapter,paragraph,quote:'private'}})
 const located={...coverage,pending:[8,9],missing_text:[10],unresolved_count:4}
 const evidence=[mention(4,2),mention(3,5),mention(3,1),mention(3,5)]
 const window={read:[3,4],gaps:{findings:evidence}}
 record('locations',{coverage:located,windows:[window]})
 const projected={...summary,openNew:4,contested:4,openPrior:0,pendingChapters:[8,9],missingChapters:[10],
  findingPositions:[{chapter:3,paragraph:1,count:1},{chapter:3,paragraph:5,count:2},{chapter:4,paragraph:2,count:1}]}
 assert.deepEqual(check(),projected)
 assert.equal(check({revision:3}),undefined)
 assert.equal(check({id:'elsewhere'}),undefined)
 const finding={...mention(3,1),claim:'林澈已到渡口',stance:'相信',method:'听闻'}
 const written={op:'create',key:'pier',value:{target:'林澈',conclusion:finding.claim,stance:'相信',method:'未知'},
   evidence:[{chapter:3,paragraph:1}]}
 const one={...coverage,unresolved_count:1}
 const unit={read:[3],revision:1,written:[written],gaps:{findings:[finding]}}
 const methodWindows=(id,...windows)=>{
   record('method-'+id,{coverage:one,windows})
   const result=check()
   assert.equal(result.openNew,1)
   assert.equal(result.contested,1)
   assert.doesNotMatch(JSON.stringify(result),/private|林澈|渡口|相信|听闻|未知|pier/)
   return result.findingPositions[0]
 }
 const position={chapter:3,paragraph:1,count:1}
 assert.deepEqual(methodWindows('same',unit),{...position,methodDifferences:1})
 const opt=delta=>second.beliefReview({...scope,includeReviewIndex:true,...delta})
 const shared={...unit,written:[{...written,value:{...written.value,topic:'抵达'}}]}
 methodWindows('crosscheck',shared)
 const index=opt().reviewIndex
 assert.equal(index.length,1)
 const {methodCitations,...indexedWrite}=index[0]
 assert.deepEqual({...indexedWrite,stamps:indexedWrite.stamps.length},{chapter:3,paragraph:1,revision:1,stamps:1})
 assert.deepEqual(methodCitations,[hash([indexedWrite.stamps[0],finding.evidence.quote])])
 assert.match(index[0].stamps[0],/^[a-f0-9]{64}$/u)
 assert.doesNotMatch(JSON.stringify(index),/private|林澈|渡口|相信|听闻|未知|pier|抵达/)
 assert.equal(second.beliefReview(scope).reviewIndex,undefined)
 assert.equal(opt({id:'elsewhere'}).reviewIndex,undefined)
 assert.equal(opt({revision:3}).reviewIndex,undefined)
 const changeQuote=quote=>({...shared,gaps:{findings:[{...finding,evidence:{...finding.evidence,quote}}]}})
 for(const [i,quote]of [undefined,123,'  '].entries()){
   methodWindows('no-quote-'+i,changeQuote(quote))
   assert.equal(opt().reviewIndex[0].methodCitations,undefined)
 }
 methodWindows('different-quote',changeQuote('同段的另一句。'))
 assert.notDeepEqual(opt().reviewIndex[0].methodCitations,methodCitations)
 methodWindows('ambiguous-write',{...shared,written:[...shared.written,written]})
 assert.equal(opt().reviewIndex[0].methodCitations,undefined)
 methodWindows('crosscheck-other-window',{...unit,written:[]},{...shared,gaps:{findings:[]}})
 assert.equal(opt().reviewIndex,undefined)
 methodWindows('crosscheck-future',{...shared,revision:3})
 assert.equal(opt().reviewIndex,undefined)
 const other=(delta)=>({...written,value:{...written.value,...delta}})
 const pairs=[other({target:'林海'}),other({conclusion:'林澈到了渡口'}),other({stance:'怀疑'}),
  other({method:'听闻'}),other({method:'private'}),{...written,op:'retire'},
  {...written,key:''},{...written,key:null},{...written,evidence:[{chapter:3,paragraph:true}]},
  {...written,evidence:[{chapter:3,paragraph:2}]},{...written,evidence:[{chapter:4,paragraph:1}]},
  {...written,evidence:[...written.evidence,{chapter:3,paragraph:2}]}]
 for(const [i,item]of pairs.entries())assert.deepEqual(methodWindows('other-'+i,{...unit,written:[item]}),position)
 assert.deepEqual(methodWindows('ambiguous',{...unit,written:[written,other({method:'亲见'})]}),position)
 assert.deepEqual(methodWindows('separate',{...unit,written:[]},{...unit,gaps:{findings:[]}}),position)
 assert.deepEqual(methodWindows('future',{...unit,revision:3}),position)
 assert.deepEqual(methodWindows('old',{...unit,written:undefined}),position)
 assert.deepEqual(methodWindows('invalid',{...unit,gaps:{findings:[{...finding,method:'private'}]}}),position)
 record('method-plain',{coverage:one,windows:[{...unit,gaps:{findings:[{...finding,unsupported:false}]}}]})
 assert.deepEqual(check().findingPositions,[position])
 for(const [label,read,item]of [['unread',[3],mention(4,2)],['outside',[3,4,7],mention(7,1)],
  ['zero',[3,4],mention(3,0)],['string',[3,4],mention(3,'private')],['text',[3,4],{quote:'private'}]]){
   record(label,{coverage:{...coverage,unresolved_count:1,pending:[8,8],missing_text:[13]},
     windows:[{read,gaps:{findings:[item]}}]})
   const scope=check()
   assert.equal(scope.findingPositions,undefined)
   assert.equal(scope.pendingChapters,undefined)
   assert.equal(scope.missingChapters,undefined)
   assert.doesNotMatch(JSON.stringify(scope),/private/)
 }
 record('conflicting-positions',{coverage:{...located,missing_text:[9]},windows:[window]})
 assert.equal(check().missingChapters,undefined)
 assert.equal(check().pendingChapters,undefined)
 const lots=Array.from({length:15},(_,i)=>mention(3,i+1))
 record('many-locations',{coverage:{...coverage,unresolved_count:15},windows:[{read:[3],gaps:{findings:lots}}]})
 assert.equal(check().openNew,15)
 assert.equal(check().findingPositions.length,8)
 assert.equal(check().findingPositions.at(-1).paragraph,8)
 const updated={status:'no_change',current:[],windows:[],partial_head:null,coverage:{...coverage,previously_checked_count:0,
  review_chapters:[],pending_count:0,checked:[1,2,3,4,5,6],checked_count:6,unresolved_count:0}}
 record('missing',updated)
 assert.deepEqual(check(),{...summary,prior:0,checked:6,pending:0,review:0,openNew:0,openPrior:0})
 record('done',{...updated,coverage:{...updated.coverage,missing_count:0}})
 assert.deepEqual(second.beliefReview(scope),{keys:[]})
})

test('an older group check is opt-in and separate from current alerts after a sibling edit',t=>{
 const {store}=setup(t)
 const scope={path:'/books/review',book_id:'novel',id:'reader',revision:5,subject:'江野',
   entries:[{key:'place',changed:4},{key:'bell',changed:2}]}
 const current=['bell','place'].map(key=>({key,target:'江野',topic:key,conclusion:'他已离开。',stance:'相信',method:'转述'}))
 const priorClaims=current.map(({key,target,topic,conclusion,stance,method})=>hash([key,target,topic,conclusion,stance,method]))
 const write=(name,{only,patch}={})=>{
   const source_id=store.source(name,{fingerprint:name,path:scope.path,book_id:scope.book_id,
     outline_target:{id:scope.id,module:'core@2.state',subject:scope.subject},
     ...only&&{author_request:{belief_item:{key:only}}}})
   const task=store.createTask(name,{...input,source_id,belief_sync:true,outline_action:'discover'}).task
   const window={revision:4,read:[1],gaps:{findings:[{evidence:{chapter:1,paragraph:1},unsupported:true}]},
     written:[{op:'create',key:'place',value:current[1],evidence:[{chapter:1,paragraph:1}]}]}
   store.update(task.id,{status:'completed',series_receipt:{revision:4,status:'partial',commit_approved:true,
     coverage:{subject:scope.subject,through_chapter:2,named_chapters:2,checked:[2],checked_count:1,
      pending_count:0,review_chapters:[1],missing_count:0,unresolved_count:1},windows:[window],current,...patch}})
 }
 const read=delta=>store.beliefReview({...scope,priorClaims,...delta})
 write('before')
 const result=read()
 assert.equal(result.earlierCheck.atRevision,4)
 assert.equal(result.earlierCheck.contested,1)
 assert.deepEqual(result.keys,[])
 assert.equal(result.lastCheck,undefined)
 assert.equal(result.reviewIndex,undefined)
 assert.equal(read({includeReviewIndex:true}).reviewIndex[0].revision,4)
 assert.doesNotMatch(JSON.stringify(result),/他已离开|转述|bell|place|stamps/)
 assert.equal(read({revision:4}).lastCheck.openNew,1)
 for(const patch of [{priorClaims:undefined},{priorClaims:priorClaims.slice(0,1)},{priorClaims:[priorClaims[0],'wrong']},
      {entries:[{key:'place',changed:5},scope.entries[1]]},{subject:'江'},{path:'/books/sibling'},{revision:4}])
   assert.equal(read(patch).earlierCheck,undefined)
 write('newer',{only:'place',patch:{revision:5}})
 assert.equal(read().earlierCheck,undefined,'do not present an old total after a narrow check')
 write('unfinished',{patch:{current:undefined,partial_head:{review_keys:[]}}})
 assert.equal(read().earlierCheck,undefined)
})

test('a single-title check clears only that key and is never a full-subject progress report',t=>{
 const {store}=setup(t)
 const scope={path:'/books/novel',book_id:'novel',id:'actor',revision:2,subject:'林澈',
   entries:[{key:'alive',changed:2},{key:'pilot',changed:1}]}
 const record=(label,key,pending)=>{
  const source_id=store.source(label,{fingerprint:label,path:scope.path,book_id:scope.book_id,
    outline_target:{id:scope.id,module:'core@2.state',subject:scope.subject},
    ...key&&{author_request:{belief_item:{key,topic:'只核一项'}}}})
  const task=store.createTask(label,{...input,source_id,belief_sync:true,outline_action:'discover'}).task
  store.update(task.id,{status:'completed',series_receipt:{revision:2,status:pending?'partial':'no_change',commit_approved:true,
    coverage:{subject:scope.subject,...key&&{belief_topic:'只核一项'},through_chapter:8,
     named_chapters:1,pending_count:0,checked:pending?[]:[4],checked_count:pending?0:1,
     ...pending&&{review_chapters:[4],unresolved_count:pending.length},missing_count:0},
    windows:[{}],...pending?{partial_head:{review_keys:pending}}:{current:[]}}})
 }
 record('pending',null,['alive','pilot'])
 const read=()=>store.beliefReview(scope)
 assert.deepEqual(read().keys,['alive','pilot'])
 record('item','alive')
 assert.deepEqual(read().keys,['pilot'])
 record('other','pilot')
 assert.deepEqual(read().keys,[])
 record('complete')
 assert.equal(read().lastCheck,undefined)
 record('one issue','pilot',['pilot','alive'])
 assert.deepEqual(read().keys,['pilot'])
 assert.equal(read().lastCheck,undefined)
 record('clear all')
 assert.deepEqual(read(),{keys:[]})
})

test('pending skill fields survive a restart, a sibling update and unrelated reads',t=>{
 const {store,directory}=setup(t)
 const stamp=hash(['light','limit','只能点燃一支。'])
 const scope={path:'/books/novel',book_id:'novel',id:'actor',revision:2,skill:'引火',entries:[{key:'light',stamps:{limit:stamp}}]}
 function record(label,patch={}){
   const source_id=store.source(label,{fingerprint:label,path:scope.path,book_id:scope.book_id,
     outline_target:{id:scope.id,module:'core@2.ability',skill:scope.skill}})
   const task=store.createTask(label,{...input,source_id,skill_sync:true,outline_action:'discover'}).task
   store.update(task.id,{status:'completed',series_receipt:{revision:2,status:'partial',commit_approved:true,
     coverage:{skill:'引火',review_chapters:[3]},partial_head:{review_keys:['light'],review_fields:[{key:'light',member:'limit',stamp}]},...patch}})
 }
 record('old')
 const other=new TeamStore(directory,'test')
 t.after(()=>other.close())
 const flags=delta=>other.skillReview({...scope,...delta}).keys
 assert.deepEqual(flags(),['light'])
 assert.deepEqual(flags({revision:3}),['light'])
 for(const delta of [{path:'/copy'},{id:'other'},{book_id:'other'},{revision:1},{skill:'控水'},
   {entries:[{key:'light',stamps:{limit:hash(['light','limit','修订'])}}]}])assert.deepEqual(flags(delta),[])
 const resolve=(checked,skill_member)=>({status:'no_change',coverage:{skill:'引火',skill_member,pending_count:0,checked}})
 record('other',resolve([3],'performance'))
 record('earlier chapter',resolve([2],'limit'))
 record('preview',{...resolve([3],'limit'),commit_approved:false})
 assert.deepEqual(flags(),['light'])
 record('follow up',resolve([2,3],'limit'))
 assert.deepEqual(flags(),[])
})

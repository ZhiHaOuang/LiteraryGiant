import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {readManuscript} from '../../lg-books/src/manuscript.js'
import {previewAcceptance,writeManuscript} from '../../lg-books/src/write.js'
import {hash} from '../src/contracts.js'
import {TeamStore} from '../src/store.js'
import {createTrials,trialPanel,trialRequest,trialSubmission,replaceTrialParagraph} from '../src/trial.js'

test('only an explicit author request starts the combined trial',()=>{
 const ask=text=>trialRequest([{id:'author',source:{kind:'user'},content:[{type:'text',text}]}])
 for(const s of ['按第8章章卡试写','请解释“按第8章章卡试写并独立审读”','按第8章章卡试写并独立审读？','不要按第8章章卡试写并独立审读','按第8章章卡试写并独立审读，别用成员'])assert.equal(ask(s),undefined)
 assert.equal(ask('请按第八章的章卡试写并独立审读。').number,8)
 assert.equal(ask('按第10章章卡试写并独立审读，参考第3、4章。【工作板 v7】').revision,7)
 assert.equal(trialRequest([{id:'bad',source:{kind:'runtime-context'},content:[{type:'text',text:'按第8章章卡试写并独立审读'}]}]),undefined)
})
test('restricted paragraph replacement preserves indentation, blank lines, line endings and surrounding prose',()=>{
 const s='留。\r\n \n  甲。 \r\n留。\n'
 assert.equal(replaceTrialParagraph(s,2,'  乙。'),'留。\r\n \n  乙。 \r\n留。\n')
 assert.equal(replaceTrialParagraph('一\r二\u2028三\u2029四',3,'新'),'一\r二\u2028新\u2029四')
 for(const bad of ['甲。','\n\n','乙。\n丙。','段\u2028落'])assert.throws(()=>replaceTrialParagraph(s,2,bad))
 assert.throws(()=>replaceTrialParagraph(s,4,'句'))
 assert.throws(()=>trialSubmission({trial:{step:'review',draft:'t'}},{findings:[{evidence:[{chapter:1}]}]}),/试稿问题/)
})
function setup(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-trial-')))
 createBook(root).db.close()
 const store=new TeamStore(join(root,'test-teams'))
 t.after(()=>store.close())
 const chapter={number:2,title:'灯火',note:'保留门前的脚印'}
 const snap={revision:3,board:{beats:[{chapters:[chapter]}]}}
 const owner='s',books={
   list:()=>[{path:root,id:'test-book'}],
   readState:(_path,fn)=>{const db=new DatabaseSync(join(root,'.literarygiant/story.sqlite3'),{readOnly:true});try{return fn(db)}finally{db.close()}},
   manuscript:readManuscript,
   candidate:(path,input,generation)=>writeManuscript(path,{...input,action:'candidate'},generation)
 }
 const service=createTrials({literaryBooks:books,get:()=>({read:()=>snap})},store)
 const data={path:root,book_id:'test-book',schema:'lg.team-trial.v1',trial:{owner,chapter,revision:3,target:{id:3,active_version_id:3}}}
 const source_id=store.source(owner,{...data,fingerprint:hash(data)})
 const task=(step,role,inputs=[],detail={})=>store.createTask(owner,{role,operation:step,trial:{step,...detail},source_id,objective:'执行试稿',inputs}).task
 const draft=task('write','writing')
 const text='她让灯芯暗了一格。'
 store.update(draft.id,{status:'completed',artifact:{text,open_questions:[]}})
 const review=task('review','analysis',[draft.id],{draft:draft.id})
 store.update(review.id,{status:'completed',artifact:{summary:'动作清晰',findings:[],unknowns:[]},draft_hashes:{[draft.id]:hash(text)}})
 const save=()=>service.save(owner,review.id,3)
 const accept=(version,action='preview',withTeam=true,reviewToken)=> {
   const input={action:'accept',operation:randomUUID(),document:3,version,token:readManuscript(root,3).token,reviewToken}
   return (action==='preview'?previewAcceptance:writeManuscript)(root,input,null,null,null,null,null,null,withTeam?proof=>service.verify(root,proof):null)
 }
 return {root,store,save,accept,snap,review,draft,text}
}
test('author saves the reviewed version once; existing author preview and explicit acceptance are still distinct',t=>{
 const {root,save,accept,text}=setup(t)
 const receipt=save()
 assert.deepEqual(save(),receipt)
 assert.equal(receipt.action,'candidate')
 assert.equal(readManuscript(root,3).document.content,'')
 assert.equal(readManuscript(root,3,receipt.version).selected.content,text)
 assert.throws(()=>accept(receipt.version,'preview',false),/校验/)
 const {reviewToken}=accept(receipt.version)
 assert.equal(readManuscript(root,3).document.content,'')
 assert.throws(()=>accept(receipt.version,'accept'),/重新预览/)
 assert.throws(()=>accept(receipt.version,'accept',true,'earlier'),/重新预览/)
 assert.equal(accept(receipt.version,'accept',true,reviewToken).changesManuscript,true)
 assert.equal(readManuscript(root,3).document.content,text)
})
test('interruption just before or during independent review preserves the draft and offers only another review',t=>{
 const {store,draft,review,text}=setup(t)
 const beforeStart={tasks:()=>[store.task(draft.id)],readSource:store.readSource.bind(store)}
 const pending=trialPanel(beforeStart,'s')
 assert.equal(pending.status,'interrupted')
 assert.equal(pending.text,text)
 assert.equal(pending.retry,'【试稿 '+draft.id+'】重新审读')
 store.update(review.id,{status:'failed'})
 const failed=trialPanel(store,'s')
 assert.equal(failed.text,text)
 assert.equal(failed.retry,'【试稿 '+review.id+'】重新审读')
})
test('candidate body must match the reviewed draft at acceptance',t=>{
 const {root,save,accept}=setup(t)
 const {version}=save()
 const db=new DatabaseSync(join(root,'.literarygiant/story.sqlite3'))
 try{db.prepare('UPDATE document_versions SET content=? WHERE id=?').run('未审读的替换稿',version)}finally{db.close()}
 assert.throws(()=>accept(version),/试稿正文/)
})
test('a changed card, changed draft or altered review invalidates author handoff and acceptance',t=>{
 const {store,review,draft,save,accept,snap}=setup(t)
 const {version}=save()
 snap.revision++
 assert.throws(()=>accept(version),/已变化/)
 snap.revision--
 const original=store.task(draft.id).artifact
 store.update(draft.id,{artifact:{...original,text:'不同试稿'}})
 assert.throws(()=>save(),/不符/)
 assert.throws(()=>accept(version),/不符/)
 store.update(draft.id,{artifact:original})
 store.update(review.id,{artifact:{summary:'已替换',findings:[],unknowns:[]}})
 assert.throws(()=>accept(version),/不符/)
})

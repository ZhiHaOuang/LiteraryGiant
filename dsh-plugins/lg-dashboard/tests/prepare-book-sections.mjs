// Creates only a fresh, explicitly selected synthetic test directory.
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {importStoryData} from '../../lg-books/src/story-data/store.js'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../../lg-storydata/src/service.js'
const stage=process.env.LG_DASHBOARD_TEST_ROOT
assert.ok(stage&&stage.includes('/LitIsLand/'))
const root=stage+'/Books/潮汐来信'
assert.ok(!existsSync(root),'Never overwrite an existing test book')
mkdirSync(stage+'/Library',{recursive:true})
const batch=createStoryFixture(root),db=new DatabaseSync(root+'/.literarygiant/story.sqlite3')
db.prepare('UPDATE documents SET sequence=2 WHERE id=3').run()
db.prepare('UPDATE documents SET sequence=3 WHERE id=5').run()
for(let n=4;n<=37;n++){
 const id=100+n
 db.prepare('INSERT INTO documents(id,kind,slug,title,state,sequence,active_version_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,'chapter','chapter-'+n,'第'+n+'章 合成章节','draft',n,id,'2026-11-12','2026-11-12')
 db.prepare('INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES (?,?,1,?,?,?,?)').run(id,id,'draft','仅用于界面验证的合成文本。','UI fixture','2026-11-12')
}
db.close()
const clone=id=>structuredClone(batch.records.find(r=>r.record.id===id).record),extra=[]
for(const [subject,prominence] of [['person:yuan','core'],['person:lin','major']]){
 const r=clone(subject);Object.assign(r,{id:'role:'+subject,schema_version:'1.1.0',type:'role_assignment',title:'人物评级',story_time:{kind:'all',label:'全书',after_event:null,before_event:null},payload:{subject,prominence,roles:['protagonist']}});extra.push(r)
}
// Exercise two full character pages and a one-character last page.
for(let n=1;n<=11;n++){
 const r=clone('person:lin')
 r.id='person:extra-'+n;r.title='合成人物 '+n;r.links=[]
 r.payload={entity_kind:'character',name:r.title,aliases:[],description:'分页验证'}
 extra.push(r)
}
for(let n=1;n<=9;n++){const r=clone('event:injury');r.id='event:unplaced-'+n;r.title='待定位事件 '+n;r.links=[];extra.push(r)}
for(const dimension of ['summary','emotion']){const r=clone('analysis:rhythm');r.id='analysis:'+dimension;r.title=dimension==='summary'?'医馆醒来':'来信中的牵挂';r.payload.dimension=dimension;extra.push(r)}
const reveal=clone('revelation:alive');reveal.id='revelation:tide';reveal.payload.about_record='rule:tide';extra.push(reveal)
const rule=clone('rule:tide');rule.id='rule:unmarked';rule.title='尚待核对的海岛规则';extra.push(rule)
const place=clone('person:lin');place.id='place:harbor';place.title='旧码头';place.payload={entity_kind:'place',name:'旧码头',aliases:[],description:'合成测试地点。'};extra.push(place)
for(let n=1;n<=5;n++)extra.push({...place,id:'place:dock-'+n,title:'泊位 '+n,payload:{...place.payload,name:'泊位 '+n}})
importStoryData(root,{...batch,operation:'dashboard-sections',run:{...batch.run,id:'dashboard-sections'},records:extra.map(record=>({record,expected_revision:null}))})
// Two pages of reviewed summaries, including a link into another section.
const outline=createOutline({changeState:(path,fn)=>accessState(path,true,fn)})
const ruleSummary={section:'world',module:'core@1.summary',basis:'text',expected_revision:0,
 text:'海岛的灯塔每逢涨潮便熄灭。',evidence:clone('rule:tide').evidence,links:[]}
const summaries=Array.from({length:13},(_,i)=>({...ruleSummary,id:'tide-'+String(i+1).padStart(2,'0'),title:'潮汐观测 '+(i+1)}))
summaries.at(-1).links=['keeper']
summaries.push({...ruleSummary,id:'keeper',section:'people',title:'守灯人',text:'林澈是守灯人。',evidence:clone('person:lin').evidence})
summaries.push({...ruleSummary,id:'injury',section:'plot',title:'伤后的去向',basis:'inference',
 text:'受伤可能打乱守灯人的计划。',evidence:clone('event:injury').evidence,links:['keeper']})
const {token}=outline.propose(root,{schema:'lg.outline.change.v1',book_id:batch.book_id,beat:'合成环境摘要',changes:summaries},'fixture-writer')
outline.review(root,token,{decision:'approved',reason:'合成排版测试'},'fixture-reviewer')
outline.commit(root,token)
writeFileSync(stage+'/.dashboard-test-profile','Synthetic UI test only; no model calls.\n')
console.log(root)

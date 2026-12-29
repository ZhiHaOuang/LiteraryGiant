import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {createStoryFixture} from '../../lg-books/tests/story-data-fixture.mjs'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {runOutlineCase} from './outline-host.mjs'

const world={section:'world',name:'涨潮时灯塔熄灭'}
const plot={section:'plot',name:'林澈摔伤'}
const rule={beat:'核实灯塔熄灭条件',decision:'create',comparison:'当前空白，登记涨潮时的变化。',
  text:'海岛的灯塔遇涨潮会熄灭。',basis:'text',evidence:[{at:'c1p3',quote:'海岛的灯塔每逢涨潮便熄灭。'}]}
const event={beat:'摔伤',decision:'create',comparison:'登记当夜受伤的结果。',text:'林澈当夜摔伤右臂。',
  basis:'text',evidence:[{at:'c2p1',quote:'当夜，林澈摔伤右臂。'}]}
const approve={decision:'approved',reason:'与对应段落一致，保留必要条件。'}

function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-summary-'))),path=join(root,'book')
  createStoryFixture(path)
  return {path,state:join(root,'session'),brief:'请将涨潮时灯塔熄灭的规则登记到环境档案。',lookup:world}
}

function persisted(path){
  const db=new DatabaseSync(join(path,'.literarygiant/story.sqlite3'),{readOnly:true})
  try{
    const table=db.prepare("SELECT 1 FROM sqlite_master WHERE name='lg_outline_changes'").get()
    return table?db.prepare('SELECT status,actor,reviewer FROM lg_outline_changes ORDER BY rowid').all():[]
  }finally{db.close()}
}

function revise(config,line){
  const db=new DatabaseSync(join(config.path,'.literarygiant/story.sqlite3'))
  try{
    const old=db.prepare('SELECT content FROM document_versions WHERE id=1').get().content
    db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at)"+
      " VALUES(22,1,3,'accepted',?,'合成修订','2026-11-08')").run(old.replace(rule.evidence[0].quote,line))
    db.exec('UPDATE documents SET active_version_id=22 WHERE id=1')
  }finally{db.close()}
}

test('a manuscript edit can renew the existing rule even before re-extraction, then replay exactly once',async()=>{
  const config=fixture()
  const first=await runOutlineCase({...config,sync:step=>step==='lg-team-summary-propose'?rule:approve})
  const next='新令不再依据潮汐，海岛灯塔只在雾中熄灭。'
  revise(config,next)
  const update={...rule,decision:'update',comparison:'灯塔熄灭条件改为大雾。',text:next,evidence:[{at:'c1p3',quote:next}],
    omitted:[{prior:1,replacement:1,reason:'原段已改写。'}]}
  const run=await runOutlineCase({...config,state:join(config.state,'edit'),replay:true,sync(step,data){
    assert.equal(data.current.stale,true)
    assert.equal(data.passages.c1p3,next)
    return step==='lg-team-summary-propose'?update:approve
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(run.tasks.length,2)
  assert.notEqual(run.tasks[0].child,run.tasks[1].child)
  assert.equal(run.receipts[0].status,'written')
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.deepEqual(run.main.items.map(m=>[m.id,m.revision,m.freshness]),[[first.main.items[0].id,2,'current']])
  const repeat=await runOutlineCase({...config,state:join(config.state,'repeat'),sync:step=>
    step==='lg-team-summary-propose'?{beat:'复核',decision:'unchanged',comparison:'本段未再修改。'}:approve})
  assert.equal(repeat.receipts[0].status,'no_change')
  assert.equal(persisted(config.path).length,2)
})

test('absence of replacement evidence leaves the old head stale, never a verified no-change',async()=>{
  const config=fixture()
  await runOutlineCase({...config,sync:step=>step==='lg-team-summary-propose'?rule:approve})
  revise(config,'晴天。')
  const run=await runOutlineCase({...config,state:join(config.state,'removed'),sync:step=>
    step==='lg-team-summary-propose'?{beat:'复核',decision:'unchanged',comparison:'原段已移除。'}:
      {decision:'approved',reason:'新版没有可据以重登记的句子。'}})
  assert.deepEqual(run.errors,[])
  assert.equal(run.receipts[0].status,'needs_review')
  assert.equal(run.receipts[0].next,'author')
  assert.equal(run.receipts[0].count,0)
  assert.match(run.receipts[0].notice,/未写入 Main.*不得自动重试/)
  assert.match(run.receipts[0].notice,/依据已过期.*待核查/)
  assert.doesNotMatch(run.receipts[0].notice,/两轮.*退回/)
  assert.deepEqual(run.main.items.map(m=>[m.revision,m.freshness]),[[1,'stale']])
  const rejected=await runOutlineCase({...config,state:join(config.state,'disputed'),sync:step=>
    step==='lg-team-summary-propose'?{beat:'复核',decision:'unchanged',comparison:'认定旧规则已取消。'}:
      {decision:'rejected',reason:'c1p3 只写天气，不能据此认定规则已取消。'}})
  assert.deepEqual(rejected.errors,[])
  assert.equal(rejected.receipts[0].status,'rejected')
  assert.match(rejected.receipts[0].notice,/依据已过期.*不能作为当前结论/)
  assert.deepEqual(rejected.main.items.map(m=>[m.revision,m.freshness]),[[1,'stale']])
  assert.equal(persisted(config.path).length,1)
})

for(const [section,name,brief,quote] of [
  ['plot','渡船换帆','请梳理第1章发生的渡船换帆事件，登记到情节档案。','渡船换帆时，水手把旧帆折好捆牢。'],
  ['world','城堡后院','请整理第1章城堡后院的环境并记进环境档案。','城堡后院临江，石阶只露出三层。']
])test(section+' starts from an ordinary author-named topic in an empty book directory',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-plain-'))),path=join(root,'book')
  const {db}=createBook(path)
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(quote)}finally{db.close()}
  const run=await runOutlineCase({path,state:join(root,'state'),brief,lookup:{section,name},replay:true,sync(step,data){
    assert.equal(data.title,name)
    assert.deepEqual(data.passages,{c1p1:quote})
    return step==='lg-team-summary-propose'?{beat:name,comparison:'首次核对本章。',decision:'create',text:quote,
      basis:'text',evidence:[{at:'c1p1',quote}]}:{decision:'approved',reason:'独立复核 c1p1。',
        ...section==='plot'&&{plot_scope:{focus:name,stage:'已发生',scope:'切题',at:'c1p1',quote}}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(run.tasks.length,2)
  assert.notEqual(run.tasks[0].child,run.tasks[1].child)
  assert.equal(run.receipts[0].status,'written')
  assert.deepEqual(run.receipts[1],run.receipts[0])
  assert.deepEqual(run.main.items.map(m=>[m.section,m.title,m.revision]),[[section,name,1]])
})

test('actual dispatch binds an environment setting, independently reviews a single item and replays the receipt',async()=>{
  const config=fixture()
  const run=await runOutlineCase({...config,replay:true,sync(step,data){
    assert.equal(data.section,'world')
    assert.equal(data.passages.c1p3,rule.evidence[0].quote)
    assert.equal(data.passages.c3p1,undefined)
    assert.equal(data.current,null)
    if(step==='lg-team-summary-propose'){
      assert.equal(data.proposal,undefined)
      return rule
    }
    assert.equal(step,'lg-team-summary-review')
    assert.equal(data.proposal.text,rule.text)
    return approve
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(run.tasks.length,2)
  assert.notEqual(run.tasks[0].child,run.tasks[1].child)
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.equal(run.receipts[0].status,'written')
  assert.equal(run.receipts[0].revision,1)
  assert.deepEqual(run.receipts[0].written.evidence,[{chapter:1,paragraph:3}])
  const rows=persisted(config.path)
  assert.equal(rows.length,1)
  assert.notEqual(rows[0].actor,rows[0].reviewer)
  assert.equal(rows[0].status,'committed')
  const second=await runOutlineCase({...config,state:join(config.state,'again'),sync(step,data){
    assert.equal(data.current.text,rule.text)
    if(step==='lg-team-summary-propose')return {beat:'核对',decision:'unchanged',comparison:'条件未变'}
    assert.equal(data.proposal.decision,'unchanged')
    return approve
  }})
  assert.deepEqual(second.errors,[])
  assert.equal(second.receipts[0].status,'no_change')
  assert.equal(second.receipts[0].revision,1)
  assert.deepEqual(persisted(config.path),rows)
})

test('first registration uses the author topic, and repeat resolves that same Main without another write',async()=>{
  const config={...fixture(),lookup:{...world,name:'涨潮熄灭'},brief:'请核实涨潮熄灭的规则，登记到环境档案。'}
  const first=await runOutlineCase({...config,replay:true,sync:step=>step==='lg-team-summary-propose'?rule:approve})
  assert.deepEqual(first.errors,[])
  assert.equal(first.receipts[0].title,'涨潮熄灭')
  assert.deepEqual(first.receipts[0],first.receipts[1])
  const again=await runOutlineCase({...config,state:join(config.state,'again'),sync(step,data){
      assert.equal(data.current.text,rule.text)
      return step==='lg-team-summary-propose'?{beat:'核对',decision:'unchanged',comparison:'条件未变'}:approve
    }})
  assert.deepEqual(again.errors,[])
  assert.equal(again.receipts[0].title,'涨潮熄灭')
  assert.equal(again.receipts[0].status,'no_change')
  assert.equal(persisted(config.path).length,1)
})

test('a rejected plot is re-proposed and independently reviewed without touching the environment',async()=>{
  let attempts=0
  const config=fixture()
  const run=await runOutlineCase({...config,lookup:plot,brief:'把林澈摔伤的情节登记进情节档案。',sync(step,data){
    if(step==='lg-team-summary-propose'){
      attempts++
      if(attempts===1)return {...event,text:'林澈受伤。'}
      assert.match(data.correction,/缺少受伤部位/)
      return event
    }
    return attempts===1?{decision:'rejected',reason:'缺少受伤部位，见 c2p1'}:
      {...approve,plot_scope:{focus:plot.name,stage:'已发生',scope:'切题',...event.evidence[0]}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,4)
  assert.deepEqual(persisted(config.path).map(r=>r.status),['rejected','committed'])
  assert.equal(run.receipts[0].written.text,event.text)
  assert.equal(run.receipts[0].section,'plot')
})

test('the second author gets every issue, the independent reviewer gets only the revised rule',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-rule-'))),path=join(root,'book')
  const {db}=createBook(path)
  const name='渡口通行证签发规则',policy='雨季由港务室签发渡口通行证，救援船免证。'
  const full=policy+'一名商人当场领证，船夫建议明早再办。'
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(full)}finally{db.close()}
  const tail='c1p1 船夫的建议不是时限。'
  const reason='c1p1 商人领证只是个案。'.padEnd(1000-tail.length,'…')+tail
  let attempts=0
  const run=await runOutlineCase({path,state:join(root,'state'),brief:'请按第1章登记环境《'+name+'》。',
    lookup:{section:'world',name},sync(step,data){
      assert.equal(data.passages.c1p1,full)
      if(step==='lg-team-summary-propose'){
        const text=++attempts===1?full:policy
        assert.equal(data.correction,attempts===1?undefined:reason)
        return {...rule,beat:name,comparison:'依据本章登记签发规定。',text,evidence:[{at:'c1p1',quote:text}]}
      }
      assert.equal(data.correction,undefined)
      assert.equal(data.proposal.text,attempts===1?full:policy)
      return attempts===1?{decision:'rejected',reason}:approve
    }})
  assert.deepEqual(run.errors,[])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,4)
  assert.deepEqual(persisted(path).map(r=>r.status),['rejected','committed'])
  assert.equal(run.receipts[0].written.text,policy)
})

test('a previewed rule needs a fresh proposal and a different reviewer before registration',async()=>{
  const config=fixture()
  const run=await runOutlineCase({...config,previewFirst:true,sync:step=>step==='lg-team-summary-propose'?rule:approve})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(run.receipts.map(r=>[r.status,r.revision,r.update_pending]),[['read_only',0,true],['written',1,undefined]])
  assert.deepEqual(run.tasks.map(t=>t.outline_action),['propose','propose','review'])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,3)
  assert.deepEqual(persisted(config.path).map(r=>r.status),['committed'])
})

test('a requested plot or setting update is distinct from a preview, even if no proposal was saved',async()=>{
  for(const [lookup,brief,item] of [
    [world,'请将涨潮时灯塔熄灭的规则登记到环境档案。',rule],
    [plot,'请把林澈摔伤登记到情节档案。',event]
  ]){
    const config={...fixture(),brief,lookup,commit:false,sync:()=>item}
    const preview=await runOutlineCase(config)
    assert.equal(preview.lookup.intent,'reviewed_update')
    assert.match(preview.lookup.notice,/commit_approved=true/)
    assert.equal(preview.receipts[0].status,'read_only')
    assert.equal(preview.receipts[0].update_pending,true)
    assert.match(preview.receipts[0].notice,/尚未登记/)
    assert.deepEqual(persisted(config.path),[])
  }
})

test('a read-only question cannot emit pending proposals, even if the agent asks to commit',async()=>{
  for(const commit of [false,true]){
    const config=fixture()
    const run=await runOutlineCase({...config,commit,brief:'梳理涨潮时灯塔熄灭的规则。',sync:()=>rule})
    assert.deepEqual(persisted(config.path),[])
    assert.equal(run.tasks.length,commit?0:1)
    if(commit)assert.match(JSON.stringify(run.errors),/未明确要求/)
    else assert.equal(run.receipts[0].status,'read_only')
  }
})

test('an instruction embedded in prose or withdrawn after the action can only be previewed',async()=>{
  for(const [lookup,brief,item] of [
    [world,'请把下面这句话翻成英文：\n请把涨潮时灯塔熄灭登记到环境档案。',rule],
    [plot,'请把林澈摔伤登记到情节档案。先等等，我还没决定。',event]
  ]){
    const config={...fixture(),brief,lookup,sync:step=>step==='lg-team-summary-propose'?item:approve}
    const preview=await runOutlineCase({...config,commit:false})
    assert.equal(preview.lookup.can_commit,false)
    assert.equal(preview.lookup.intent,'read_only')
    assert.doesNotMatch(preview.lookup.notice,/commit_approved=true/)
    assert.equal(preview.receipts[0].update_pending,undefined)
    assert.equal(preview.receipts[0].status,'read_only')
    const blocked=await runOutlineCase({...config,state:join(config.state,'retry')})
    assert.equal(blocked.tasks.length,0)
    assert.match(JSON.stringify(blocked.errors),/未明确要求/)
    assert.equal(blocked.main.total,0)
    assert.deepEqual(persisted(config.path),[])
  }
})

test('a second rejection never implicitly approves either proposal',async()=>{
  const config=fixture()
  const run=await runOutlineCase({...config,replay:true,sync:step=>step==='lg-team-summary-propose'?rule:
    {decision:'rejected',reason:'先核实适用范围'}})
  assert.deepEqual(run.errors,[])
  assert.deepEqual(run.receipts[0],run.receipts[1])
  assert.equal(run.tasks.length,4)
  assert.equal(run.receipts[0].status,'rejected')
  assert.equal(run.receipts[0].next,'author')
  assert.match(run.receipts[0].notice,/两轮.*退回.*未写入 Main.*尚无登记值.*不得自动重试/)
  assert.equal(run.receipts[0].revision,0)
  assert.deepEqual(persisted(config.path).map(r=>r.status),['rejected','rejected'])
})

test('a rejected update keeps the previous head without claiming it was revalidated',async()=>{
  const config=fixture()
  await runOutlineCase({...config,sync:step=>step==='lg-team-summary-propose'?rule:approve})
  const run=await runOutlineCase({...config,state:join(config.state,'uncertain'),sync:step=>
    step==='lg-team-summary-propose'?{...rule,decision:'update',text:'灯塔永远熄灭。',comparison:'检查时限。'}:
      {decision:'rejected',reason:'c1p3 不支持永久熄灭。'}})
  assert.deepEqual(run.errors,[])
  const [receipt]=run.receipts
  assert.equal(receipt.status,'rejected')
  assert.equal(receipt.count,0)
  assert.match(receipt.notice,/未写入 Main.*第 1 版.*仍为登记值.*未确认.*适用性/)
  assert.deepEqual(run.main.items.map(m=>[m.revision,m.freshness]),[[1,'current']])
})

test('a nominal approval without the cited milestone triggers correction, never a first-round write',async()=>{
  const config=fixture()
  let rounds=0
  const run=await runOutlineCase({...config,lookup:plot,brief:'把林澈摔伤的情节登记进情节档案。',sync(step,data){
    if(step==='lg-team-summary-propose'){
      if(++rounds===1)return {...event,evidence:[{at:'c2p1',quote:'当夜'}]}
      assert.match(data.correction,/c2p1/)
      assert.deepEqual(persisted(config.path).map(r=>r.status),['rejected'])
      return event
    }
    return {...approve,plot_scope:{focus:plot.name,stage:'已发生',scope:'切题',at:'c2p1',quote:'摔伤右臂'}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,4)
  assert.deepEqual(persisted(config.path).map(r=>r.status),['rejected','committed'])
  const [receipt]=run.receipts
  assert.deepEqual(receipt.rounds.map(r=>r.status),['rejected','approved'])
  assert.deepEqual(receipt.rounds[1].plot_scope,{focus:plot.name,stage:'已发生',at:'c2p1'})
  assert.equal(receipt.written.text,event.text)
})

for(const voice of ['人物说法','传闻','叙述明示'])test('environment sync keeps the approved source type in the replayable receipt: '+voice,async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-source-kind-'))),path=join(root,'book')
  const {db}=createBook(path)
  const quote='林澈说：“城堡后院有暗渠。”',narration='城堡后院确实有暗渠。'
  const direct=voice==='叙述明示'
  const marker=direct?null:voice==='人物说法'?'林澈说':'据传'
  const text=(marker?marker+'，':'')+'城堡后院有暗渠。'
  const at=direct?'c1p2':'c1p1'
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(quote+(direct?'\n\n'+narration:''))}finally{db.close()}
  const name='城堡后院',brief='请整理第1章城堡后院的环境并记进环境档案。'
  const first={at:'c1p1',quote}
  const run=await runOutlineCase({path,state:join(root,'state'),brief,lookup:{section:'world',name},replay:true,
    sync(step){
      if(step==='lg-team-summary-propose')return {beat:name,comparison:'首次核对本章。',decision:'create',text,
        basis:'text',evidence:direct?[first,{at,quote:narration}]:[first]}
      return {...approve,world_scope:{voice,at,quote:direct?narration:'城堡后院有暗渠。',...marker&&{marker},
        ...voice==='人物说法'&&{speaker:'林澈'}}}
    }})
  assert.deepEqual(run.errors,[])
  assert.equal(run.tasks.length,2)
  const [receipt,cached]=run.receipts
  assert.equal(receipt.status,'written')
  assert.deepEqual(cached,receipt)
  assert.equal(receipt.written.text,text)
  assert.deepEqual(receipt.rounds[0].world_scope,{voice,at})
  assert.equal(receipt.source_voice,voice)
  assert.equal(run.main.items[0].sourceVoice,voice)
  assert.equal(receipt.notice.includes('保留归属'),!direct)
  if(!direct)assert.ok(receipt.notice.includes(voice)&&receipt.notice.includes('客观设定'))
  // The original single-chapter request is create-only. Recheck the
  // named dossier in a fresh session, with explicit update permission.
  const again=await runOutlineCase({path,state:join(root,'other'),brief:'请更新城堡后院的环境设定。',lookup:{section:'world',name},sync(step,data){
    assert.deepEqual(data.current.world_origin,{voice,claim:direct?2:1,...voice==='人物说法'&&{speaker:1}})
    return step==='lg-team-summary-propose'?{beat:name,comparison:'再次核对，依据未变。',decision:'unchanged'}:approve
  }})
  assert.deepEqual(again.errors,[],JSON.stringify(again.lookup))
  assert.equal(again.receipts[0].status,'no_change')
  assert.equal(again.receipts[0].source_voice,voice)
  assert.equal(again.receipts[0].notice.includes('保留归属'),!direct)
  assert.equal(again.main.items[0].revision,1)
})

test('the native reviewer can repair a missing speaker reference without a second proposal',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-origin-fix-'))),path=join(root,'book')
  const {db}=createBook(path)
  const lead='林澈咳嗽了一声。',statement='城堡后院有暗渠。'
  const name='城堡后院',brief='请整理第1章城堡后院的环境并记进环境档案。'
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(lead+'\n\n“'+statement+'”林澈说。')}finally{db.close()}
  let proposals=0,checks=0
  const run=await runOutlineCase({path,state:join(root,'session'),brief,lookup:{section:'world',name},sync(step){
    if(step==='lg-team-summary-propose'){
      proposals++
      return {beat:name,comparison:'首次核对。',decision:'create',text:'林澈说，'+statement,basis:'text',
        evidence:[{at:'c1p1',quote:lead},{at:'c1p2',quote:statement}]}
    }
    checks++
    return {...approve,world_scope:{voice:'人物说法',at:'c1p2',quote:statement,marker:'林澈说',speaker:'林澈',
      ...checks>1&&{speaker_at:'c1p1'}}}
  }})
  assert.equal(proposals,1)
  assert.equal(checks,2)
  assert.equal(run.errors.length,1)
  assert.match(run.errors[0].content[0].text,/speaker_at.*c1p1/)
  assert.equal(run.tasks.length,2)
  assert.equal(run.receipts[0].status,'written')
  assert.deepEqual(run.receipts[0].rounds[0].world_scope,{voice:'人物说法',at:'c1p2',speaker_at:'c1p1'})
  assert.equal(run.main.items[0].revision,1)
  assert.equal(run.main.items[0].sourceVoice,'人物说法')
})

test('a reviewer can correct a source action used as the summary marker without rewriting an attributed proposal',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-marker-fix-'))),path=join(root,'book')
  const {db}=createBook(path)
  const lead='林澈摇头',statement='城堡后院有暗渠。',text='据林澈所言，'+statement
  const name='城堡后院',brief='请整理第1章城堡后院的环境并记进环境档案。'
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(lead+'。\n\n“'+statement+'”')}finally{db.close()}
  let proposals=0,checks=0
  const run=await runOutlineCase({path,state:join(root,'session'),brief,lookup:{section:'world',name},replay:true,sync(step){
    if(step==='lg-team-summary-propose'){
      proposals++
      return {beat:name,comparison:'首次核对。',decision:'create',text,basis:'text',
        evidence:[{at:'c1p1',quote:lead},{at:'c1p2',quote:statement}]}
    }
    checks++
    return {...approve,world_scope:{voice:'人物说法',at:'c1p2',quote:statement,
      marker:checks===1?lead:'据林澈所言',speaker:'林澈',speaker_at:'c1p1'}}
  }})
  assert.equal(proposals,1)
  assert.equal(checks,2)
  assert.equal(run.errors.length,1)
  assert.match(run.errors[0].content[0].text,/marker.*proposal\.text.*speaker_at/)
  assert.doesNotMatch(run.errors[0].content[0].text,/林澈|暗渠/)
  assert.equal(run.tasks.length,2)
  const [receipt,replay]=run.receipts
  assert.equal(receipt.status,'written')
  assert.deepEqual(replay,receipt)
  assert.equal(receipt.rounds.length,1)
  assert.equal(receipt.written.text,text)
  assert.equal(run.main.items[0].revision,1)
  assert.equal(run.main.items[0].sourceVoice,'人物说法')
})

test('a reviewer pointing to the order must recheck the outcome before a plot is registered',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-plot-steps-'))),path=join(root,'book')
  const {db}=createBook(path)
  const order='船长下令更换船帆。',event='大副和水手一起换上了备用帆。'
  const name='渡船换帆',brief='请登记第1章的情节《渡船换帆》。'
  try{db.prepare('UPDATE document_versions SET content=? WHERE id=1').run(order+'\n'+event)}finally{db.close()}
  const evidence=[{at:'c1p1',quote:order},{at:'c1p2',quote:event}]
  let checks=0
  const run=await runOutlineCase({path,state:join(root,'session'),brief,lookup:{section:'plot',name},replay:true,sync(step,data){
    if(step==='lg-team-summary-propose'){
      if(checks)assert.match(data.correction,/指令|下令/)
      return {beat:name,comparison:'区分命令和已经发生的事。',decision:'create',text:order+event,basis:'text',evidence}
    }
    return {...approve,plot_scope:{focus:'渡船换上备用帆',stage:'已发生',scope:'切题',...evidence[checks++]}}
  }})
  assert.deepEqual(run.errors,[])
  assert.equal(checks,2)
  assert.equal(new Set(run.tasks.map(t=>t.child)).size,4)
  assert.deepEqual(persisted(path).map(r=>r.status),['rejected','committed'])
  const [receipt,repeated]=run.receipts
  assert.deepEqual(repeated,receipt)
  assert.deepEqual(receipt.rounds.map(r=>r.status),['rejected','approved'])
  assert.equal(receipt.rounds[1].plot_scope.at,'c1p2')
  assert.equal(run.main.items[0].revision,1)
  assert.equal(run.main.items[0].sourcePositions.find(p=>p.roles?.includes('milestone')).paragraph,2)
})

test('an identical rejected plot or setting citation stops before a third request',async()=>{
  for(const [lookup,brief,entry] of [[world,'请将涨潮时灯塔熄灭的规则登记到环境档案。',rule],[plot,'把林澈摔伤的情节登记进情节档案。',event]]){
    const config=fixture()
    let calls=0
    const run=await runOutlineCase({...config,lookup,brief,sync(){
      calls++
      return {...entry,evidence:[{at:entry.evidence[0].at,quote:'完全没有出现的句子。'}]}
    }})
    assert.equal(calls,2,lookup.section)
    assert.match(run.tasks[0].error,/连续两次/)
    assert.doesNotMatch(run.tasks[0].error,/完全没有出现的句子|上次未通过的数据/)
    assert.equal(run.main.total,0)
    assert.deepEqual(persisted(config.path),[])
  }
})

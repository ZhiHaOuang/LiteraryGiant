// Use a fresh LitIsLand root prepared by prepare-book-sections.mjs.
// --fixture-only checks synthetic records without loading Playwright or Electron.
// --desktop additionally requires the isolated profile and the existing desktop test launcher variables.
import assert from 'node:assert/strict'
import {existsSync,lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {importStoryData,decideStoryRecord,storyRecordHistory} from '../../lg-books/src/story-data/store.js'
import {readStoryPage} from '../../lg-books/src/story-data/read-model.js'
import {contractHash} from '../../lg-books/src/story-data/validate.js'
import {settleStory} from './check-story-switch.mjs'

const mode=process.argv[2]
assert.ok(['--fixture-only','--desktop'].includes(mode),'Select --fixture-only or --desktop explicitly')
const stage=process.env.LG_DASHBOARD_TEST_ROOT
assert.ok(stage&&isAbsolute(stage)&&realpathSync(stage).includes('/LitIsLand/'),'Use a dedicated LitIsLand test profile')
function inside(name,dir=false){
 const path=join(stage,name),stat=lstatSync(path)
 assert.equal(realpathSync(path),join(realpathSync(stage),name),'Synthetic test path must not cross a symlink')
 assert.ok(dir?stat.isDirectory():stat.isFile(),name)
 return path
}
inside('.dashboard-test-profile')
assert.deepEqual(readdirSync(inside('Books',true)),['潮汐来信'])
const path=inside('Books/潮汐来信',true)
const meta=JSON.parse(readFileSync(inside('Books/潮汐来信/.literarygiant/project.json'),'utf8'))
assert.equal(meta.project_id,'test-book')
assert.equal(meta.name,'潮汐来信 · 验证书稿')
inside('Books/潮汐来信/.literarygiant/story.sqlite3')
const template=storyRecordHistory(path,'rule:tide')[0]?.record
const quote='海岛的灯塔每逢涨潮便熄灭。'
assert.equal(template?.evidence?.[0]?.quote,quote,'Synthetic tide record required')
const cases=[
 {id:'rule:'+'x'.repeat(115),name:'潮钟',status:'candidate'},
 {id:'rule:check-rejected',name:'雾钟',status:'rejected'},
 {id:'rule:check-withdrawn',name:'警钟',status:'withdrawn'},
]
const title=(item,latest)=>item.name+(latest?'新称':'旧称')
function prepare(){
 const history=item=>storyRecordHistory(path,item.id)
 function change(latest){
  const operation=latest?'source-rename':'source-initial'
  const {document_id,version_id,sha256}=template.evidence[0]
  importStoryData(path,{schema:'lg.story-data.batch.v1',book_id:meta.project_id,branch:'main',contract_hash:contractHash,
   operation,run:{id:operation,producer:'author',method:'合成来源版本测试'},
   coverage:[{document_id,version_id,sha256,status:'complete',note:'合成测试'}],
   records:cases.map(item=>({expected_revision:history(item).at(-1)?.revision??null,record:{
    ...template,id:item.id,title:title(item,latest),summary:item.name+(latest?'的第二次说明。':'的第一次说明。'),
    evidence:[{...template.evidence[0],quote:latest?'灯塔每逢涨潮便熄灭':quote}]
   }}))})
 }
 function decide(item,approval){
  decideStoryRecord(path,{id:item.id,book_id:meta.project_id,approval,expected_revision:history(item).at(-1).revision,
   operation:'source-'+approval+'-'+item.status,author:'fixture',reason:'合成来源版本测试'})
 }
 if(cases.every(item=>!history(item).length)){
  change(false)
  for(const item of cases)decide(item,'confirmed')
  change(true)
  for(const item of cases)if(item.status!=='candidate')decide(item,item.status)
 }
 for(const item of cases){
  const read=confirmed_only=>readStoryPage(path,{id:item.id,active_only:false,confirmed_only}).records
  const [head]=read(false),[confirmed]=read(true)
  assert.equal(head.approval,item.status)
  assert.equal(head.title,title(item,true))
  assert.equal(head.evidence[0].quote,'灯塔每逢涨潮便熄灭')
  if(item.status==='withdrawn')assert.equal(confirmed,undefined)
  else{
   assert.equal(confirmed.title,title(item,false))
   assert.equal(confirmed.revision,head.confirmed_revision)
   assert.equal(confirmed.evidence[0].quote,quote)
  }
 }
}

async function desktop(){
 const home=inside('home',true)
 inside('home/profiles/desktop',true)
 const userData=join(stage,'userData')
 if(existsSync(userData))assert.deepEqual(readdirSync(inside('userData',true)),[],'Fresh test userData required')
 const executablePath=process.env.LG_APP_EXECUTABLE,module=process.env.LG_PLAYWRIGHT_MODULE
 assert.ok(executablePath&&isAbsolute(executablePath)&&module&&
  (isAbsolute(module)||module.startsWith('file:')&&isAbsolute(fileURLToPath(module))),'Local test launcher and Playwright required')
 const {_electron}=await import(module)
 const app=await _electron.launch({executablePath,args:['--user-data-dir='+userData,'--disable-background-networking'],
  env:{HOME:stage,DSH_HOME:home,PATH:process.env.PATH,LANG:'zh_CN.UTF-8'},timeout:20000})
 try{
  const actual=await app.evaluate(({app})=>app.getPath('userData'))
  assert.equal(realpathSync(actual),realpathSync(userData))
  await app.context().route(/^https?:/,route=>{
   const host=new URL(route.request().url()).hostname
   return ['127.0.0.1','localhost','[::1]'].includes(host)?route.continue():route.abort()
  })
  const win=await app.firstWindow(),errors=[]
  win.setDefaultTimeout(12000)
  win.on('pageerror',e=>errors.push(e.message))
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1450,1020))
  await win.getByRole('button',{name:'Global Dashboard',exact:true}).click()
  // The desktop transport may handle relative API calls before a network
  // request is emitted. Observe only the synthetic IDs and scope flags.
  await win.evaluate(ids=>{
   const original=window.fetch
   window.sourceReads=[]
   window.fetch=function(resource,init){
    if(String(resource).endsWith('api/lg/books')&&init?.method==='POST'&&typeof init.body==='string'){
     const {action,options}=JSON.parse(init.body)
     if(action==='story-data'&&options?.active_only===false&&ids.includes(options.id))
      window.sourceReads.push([options.id,options.confirmed_only])
    }
    return original.apply(this,arguments)
   }
  },cases.map(r=>r.id))
  const book=win.locator('.lgg-book-link')
  await book.first().waitFor()
  assert.equal(await book.count(),1)
  assert.match(await book.innerText(),/潮汐来信/)
  await book.click()
  const story=win.getByRole('region',{name:'故事资料',exact:true})
  const trigger=story.getByRole('button',{name:'来源版本',exact:true})
  const reader=story.getByRole('region',{name:'全书提取资料版本'})
  const rows=story.locator('.lgd-story-detail .lgd-person-row')
  await rows.first().waitFor()
  await settleStory(win)
  const ordinary=await rows.evaluateAll(items=>items.map(i=>i.dataset.recordId))
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  assert.deepEqual(await win.evaluate(()=>window.sourceReads),[])
  await trigger.click()
  await reader.waitFor()
  assert.equal(await trigger.getAttribute('aria-expanded'),'true')
  const tabs=reader.getByRole('navigation',{name:'提取资料版本'})
  const selector=reader.getByRole('combobox',{name:'提取资料版本'})
  async function select(latest){
   if(await selector.isVisible())await selector.selectOption(latest?'latest':'confirmed')
   else await tabs.getByRole('button',{name:latest?'最新修订（含候选）':'作者确认版',exact:true}).click()
  }
  async function verify(item,latest){
   await reader.getByText(item.id,{exact:true}).waitFor()
   if(!latest&&item.status==='withdrawn'){
    await reader.getByText(/没有匹配的作者确认版/).waitFor()
    assert.equal(await reader.getByRole('article').count(),0)
    return
   }
   const card=reader.getByRole('article',{name:title(item,latest)+'的资料'})
   await card.getByRole('heading',{name:title(item,latest),exact:true}).waitFor()
   assert.equal(await card.locator('.lgd-data-evidence blockquote p').innerText(),latest?'灯塔每逢涨潮便熄灭':quote)
   const expected={candidate:/候选.*此前确认版/,rejected:/已拒绝.*此前确认版/,withdrawn:/已撤回.*失效/}
   assert.match(await card.locator('.lgd-dossier-title small').innerText(),latest?expected[item.status]:/作者已确认/)
   assert.ok(!(await card.innerText()).includes(title(item,!latest)))
   assert.equal(await card.getByText('修订历史',{exact:true}).count(),0)
  }
  const dashboard=win.locator('.lgd-page')
  for(const [index,item] of cases.entries()){
   const start=item.status==='withdrawn'
   await select(start)
   const search=reader.getByRole('searchbox',{name:'检索提取资料'})
   await search.fill(title(item,start))
   await reader.getByRole('button',{name:'检索',exact:true}).click()
   await reader.getByRole('button',{name:title(item,start),exact:true}).click()
   await verify(item,start)
   await select(!start)
   await verify(item,!start)
   if(index===0){
    await reader.screenshot({path:join(stage,'source-versions-wide.png'),animations:'disabled'})
    await dashboard.evaluate(el=>el.style.width='375px')
    await selector.waitFor()
    for(const latest of [false,true]){
     await select(latest)
     await verify(item,latest)
     const size=await reader.evaluate(el=>{
      const span=el.querySelector('.lgd-record-values > span')
      return [el.clientWidth,el.scrollWidth,span.clientWidth,span.scrollWidth]
     })
     assert.ok(size[0]>0&&size[0]<=375&&size[1]<=size[0]+1&&size[2]>0&&size[3]<=size[2]+1,'Narrow reader overflow '+size)
    }
    await reader.screenshot({path:join(stage,'source-versions-narrow.png'),animations:'disabled'})
    await dashboard.evaluate(el=>el.style.width='')
    await tabs.waitFor()
   }
   if(index<cases.length-1)await reader.getByRole('button',{name:'返回来源列表'}).click()
  }
  await trigger.click()
  await reader.waitFor({state:'detached'})
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  await settleStory(win)
  assert.deepEqual(await rows.evaluateAll(items=>items.map(i=>i.dataset.recordId)),ordinary)
  const reads=await win.evaluate(()=>window.sourceReads)
  for(const {id} of cases)for(const confirmed of [true,false])
   assert.ok(reads.some(([key,value])=>key===id&&value===confirmed),'Missing scoped read for '+id)
  assert.deepEqual(errors,[])
  console.log('PASS: source versions, exact record, renamed target, rejection, withdrawal, 375px and normal list restoration')
 }finally{await app.close()}
}
prepare()
if(mode==='--desktop')await desktop()
else console.log('PASS: synthetic source fixtures only, no desktop launch')

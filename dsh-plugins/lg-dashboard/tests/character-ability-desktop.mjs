// Use a fresh LitIsLand root prepared by prepare-book-sections.mjs.
// --fixture-only checks synthetic records without loading Playwright or Electron.
// --desktop additionally requires the isolated profile and the existing desktop test launcher variables.
import assert from 'node:assert/strict'
import {existsSync,lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {storyRecordHistory} from '../../lg-books/src/story-data/store.js'
import {accessState} from '../../lg-books/src/state.js'
import {createOutline} from '../../lg-storydata/src/service.js'
import {digest} from '../../lg-storydata/src/contracts.js'
import {settleStory,turnDossierPage} from './check-story-switch.mjs'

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
assert.match(readFileSync(inside('.dashboard-test-profile'),'utf8'),/^Synthetic UI test only;/)
assert.deepEqual(readdirSync(inside('Books',true)),['潮汐来信'])
const path=inside('Books/潮汐来信',true)
const meta=JSON.parse(readFileSync(inside('Books/潮汐来信/.literarygiant/project.json'),'utf8'))
assert.equal(meta.project_id,'test-book')
assert.equal(meta.name,'潮汐来信 · 验证书稿')
inside('Books/潮汐来信/.literarygiant/story.sqlite3')
const template=storyRecordHistory(path,'rule:tide')[0]?.record
const quote='海岛的灯塔每逢涨潮便熄灭。'
assert.equal(template?.evidence?.[0]?.quote,quote,'Synthetic tide record required')

const id='person:lin',ability='core@2.ability'
const books={readState:(p,f)=>accessState(p,false,f),changeState:(p,f)=>accessState(p,true,f)}
const api=createOutline(books)
const read=()=>api.registeredCharacter(path,{id}).items.find(item=>item.module===ability)
const passages=[
 '林澈初学引火，必须借助一根灯芯，只能点亮一盏灯。她还擅长辨潮位，能从潮痕判断涨退。',
 '林澈用引火术点亮雾灯。',
 '林澈已能熟练引火，还会加热淡水。',
 '林澈无需灯芯便能同时点亮三盏雾灯。',
 '林澈用引火术烘干海图。'
]
const tide={name:'辨潮位',level:'擅长',performance:'能从潮痕判断涨退。'}
const uses=['点亮雾灯','加热淡水','烘干海图']
const performance='无需灯芯便能同时点亮三盏雾灯。'
const oldLimit='必须借助一根灯芯。'

function prepare(){
 if(read())return // Allow --desktop to follow --fixture-only without another write.
 const evidence=books.changeState(path,db=>{
  assert.equal(db.prepare("SELECT count(*) AS n FROM documents WHERE kind='chapter'").get().n,37)
  return passages.map((quote,i)=>{
   const n=38+i
   const document_id=Number(db.prepare("INSERT INTO documents(kind,slug,title,state,sequence,created_at,updated_at) VALUES('chapter',?,?,'draft',?,'now','now')")
    .run('chapter-'+n,'第'+n+'章 合成能力测试',n).lastInsertRowid)
   const version_id=Number(db.prepare("INSERT INTO document_versions(document_id,version_number,state,content,reason,created_at) VALUES(?,1,'draft',?,'fixture','now')")
    .run(document_id,quote).lastInsertRowid)
   db.prepare('UPDATE documents SET active_version_id=? WHERE id=?').run(version_id,document_id)
   return {document_id,version_id,paragraph:1,quote,sha256:digest(quote)}
  })
 })
 function review(revision,text,chapters,operations,decision='approved'){
  const change={id,title:'林澈',section:'people',module:ability,basis:'text',links:[],text,expected_revision:revision,
   evidence:chapters.map(n=>evidence[n-38]),operations:operations.map(op=>({sources:[1],...op}))}
  const {token}=api.propose(path,{schema:'lg.outline.change.v1',book_id:'test-book',beat:text,changes:[change]},'fixture-analyst')
  const units=api.inspect(path,token).review_items
  assert.equal(units.length,operations.length)
  if(revision===2)assert.deepEqual(units[0].members.cleared,['limit'])
  const items=units.map(({ref})=>({ref,decision,reason:decision==='approved'?'已逐项核对合成章节。':'旧限制已被后文解除。'}))
  assert.equal(api.review(path,token,{items},'fixture-reviewer').status,decision)
  if(decision==='approved')api.commit(path,token)
  else assert.throws(()=>api.commit(path,token),/尚未通过审查/)
 }
 review(0,'记录引火与辨潮位。',[38],[
  {op:'create',key:'spark',facet:'skill',structured:{name:'引火',level:'初学',performance:'只能点亮一盏灯。',limit:oldLimit}},
  {op:'create',key:'tide',facet:'skill',structured:tide}
 ])
 review(1,'记录首次用途。',[39],[{op:'extend',key:'spark',structured:{uses:uses.slice(0,1)}}])
 // Removing one specific restriction does not establish that there are no limits.
 review(2,'更新表现，撤下旧限制。',[41],[{op:'update',key:'spark',structured:{performance,limit:null}}])
 review(3,'补登记掌握程度。',[40],[{op:'update',key:'spark',structured:{level:'熟练'}}])
 review(4,'补充两种用途。',[40,42],[{op:'extend',key:'spark',structured:{uses:uses.slice(1)},sources:[1,2]}])
 review(5,'误用旧资料恢复限制。',[38],[{op:'update',key:'spark',structured:{limit:oldLimit}}],'rejected')
}

function verify(){
 const item=read()
 assert.equal(item.revision,5)
 assert.equal(item.freshness,'current')
 const rows=Object.fromEntries(item.entries.map(e=>[e.key,e]))
 assert.deepEqual(item.entries.map(e=>e.key).sort(),['spark','tide'])
 assert.equal(rows.spark.changedAtRevision,5)
 assert.equal(rows.tide.changedAtRevision,1)
 assert.deepEqual(rows.spark.structured,{name:'引火',level:'熟练',performance,limit:null,uses})
 assert.deepEqual(rows.tide.structured,tide)
 assert.deepEqual(item.entryProof.spark.fields,{name:[38],level:[40],performance:[41],uses:[39,40,42],limit:[41]})
 assert.deepEqual(item.entryProof.tide.fields,{name:[38],level:[38],performance:[38]})
 const proof=revision=>api.entrySources(path,{id,module:ability,revision,key:'spark',member:'limit'}).map(s=>s.quote)
 assert.deepEqual(proof(1),[passages[0]])
 assert.deepEqual(proof(4),[passages[3]])
 assert.deepEqual(item.entryProof.spark.previousSkill.limit,{value:oldLimit,revision:2,chapters:[38],updatedChapters:[41]})
 assert.equal(item.entryProof.tide.previousSkill,undefined)
 assert.doesNotMatch(JSON.stringify(item.entries),/初学|必须借助|只能点亮一盏灯/)
 assert.doesNotMatch(JSON.stringify(item),/version_id|document_id|quote|sha256|token|actor/)
}

// A column outside the reading window is present in the DOM and counts as
// "visible" to Playwright. Require each value and its citation on the same page.
async function checkAbility(win,card,layout){
 const panel=card.getByRole('region',{name:'能力资料',exact:true})
 const group=panel.getByRole('group',{name:'技能',exact:true})
 await group.waitFor()
 await settleStory(win)
 await win.evaluate(async()=>{
  await document.fonts.ready
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 })
 assert.match(await panel.textContent(),/Main · 已审/)
 assert.doesNotMatch(await panel.textContent(),/初学|必须借助|只能点亮一盏灯|来源已变化|误用旧资料/)
 const size=await card.evaluate(el=>[el.clientWidth,el.scrollWidth])
 assert.ok(size[0]>0&&size[1]<=size[0]+1&&(layout==='wide'?size[0]>375:size[0]<=375),'Dossier width '+size)
 const expected=[
  ['引火','能力','引火','38'],['引火','掌握程度','熟练','40'],['引火','具体表现',performance,'41'],
  ['引火','用途 1',uses[0],'39'],['引火','其余用途',uses.slice(1).join('')+'整组依据','40、42'],['引火','限制','旧记录已撤下','41'],
  ['辨潮位','能力',tide.name,'38'],['辨潮位','掌握程度',tide.level,'38'],['辨潮位','具体表现',tide.performance,'38']
 ]
 const values=group.locator('.lg-example-value')
 assert.equal(await values.count(),2)
 const rows=values.locator('.lgd-main-members>div')
 assert.equal(await rows.count(),expected.length)
 const pager=card.getByRole('navigation',{name:'能力翻页',exact:true})
 const seen=[]
 for(let page=1;;page++){
  assert.ok(page<=expected.length+1,'Unbounded ability pages')
  const visible=await rows.evaluateAll(nodes=>{
   const box=nodes[0].closest('.lgd-dossier-window').getBoundingClientRect()
   const fits=el=>Array.from(el.getClientRects()).every(r=>
    r.width>0&&r.height>0&&r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1)
   return nodes.flatMap(row=>{
    const [label,value,citation]=row.children
    const proof=citation.querySelector('.lgd-proof-chapters')
    if(!proof||![row,label,value,citation,proof].every(el=>el.getClientRects().length&&fits(el)))return []
    for(const el of [row,label,value,citation])if(el.scrollWidth>el.clientWidth+1)throw Error('Clipped ability field '+label.textContent)
    const name=row.closest('.lgd-main-members').querySelector('dd').textContent
    const [chapters,detail]=proof.getAttribute('aria-label').replace(/^依据章节 /,'').split(' · ')
    if(detail!==(chapters.includes('、')?'2 处':'第 1 段')||proof.textContent!=='第 '+chapters+' 章 · '+detail)
     throw Error('Source text differs from accessible chapter/paragraph references')
    return [[name,label.textContent,value.textContent.replace(/\s/g,''),chapters]]
   })
  })
  seen.push(...visible)
  await card.locator('.lg-protocol-browser').screenshot({path:join(stage,'ability-'+layout+'-'+page+'.png'),animations:'disabled'})
  if(!await pager.count()||await pager.getByRole('button',{name:'下一页'}).isDisabled())break
  await turnDossierPage(pager)
 }
 assert.deepEqual(seen.sort(),expected.sort(),layout+' fields and chapter references must be readable together')
 const multi=group.locator('.lgd-main-members .lgd-proof-points')
 assert.equal(await multi.count(),1)
 const summary=multi.locator('summary')
 await summary.press('Enter')
 assert.deepEqual(await multi.locator('div').allTextContents(),['第 40 章 · 第 1 段','第 42 章 · 第 1 段'])
 await summary.press('Enter')
 assert.ok(!await multi.evaluate(el=>el.open))
 const history=group.locator('.lgd-prior-skill')
 assert.equal(await history.count(),1)
 const toggle=history.locator('summary')
 assert.equal(await toggle.textContent(),'引火 · 此前记录')
 await toggle.press('Enter')
 const versions=history.locator('.lgd-skill-version')
 await versions.first().waitFor()
 await win.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await versions.count(),3)
 const onScreen=await history.evaluate(el=>{
  const box=el.closest('.lgd-dossier-window').getBoundingClientRect()
  return ['summary','.lgd-skill-version'].every(sel=>{
   const r=el.querySelector(sel).getBoundingClientRect()
   return r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1
  })
 })
 assert.ok(onScreen,layout+' opening a skill must show its first change together with its summary')
 if(await pager.count()){
  const shown=await toggle.evaluate(el=>{
   const box=el.closest('.lgd-dossier-window')
   return Math.round(box.scrollLeft/box.getBoundingClientRect().width)+1
  })
  assert.equal(Number((await pager.locator('small').textContent()).split('/')[0]),shown)
 }
 assert.doesNotMatch(await history.textContent(),/辨潮位|误用旧资料|无限制/)
 const visibleHistory=[]
 for(let page=1;;page++){
  assert.ok(page<=6,'Unbounded skill history')
  visibleHistory.push(...await versions.evaluateAll(nodes=>{
   const box=nodes[0].closest('.lgd-dossier-window').getBoundingClientRect()
   return nodes.flatMap(row=>{
    const rect=row.getBoundingClientRect()
    if(rect.left<box.left-1||rect.right>box.right+1||rect.top<box.top-1||rect.bottom>box.bottom+1)return []
    if(row.scrollWidth>row.clientWidth+1)throw Error('Clipped prior skill field '+row.textContent)
    return [row.textContent]
   })
  }))
  await card.locator('.lg-protocol-browser').screenshot({path:join(stage,'ability-history-'+layout+'-'+page+'.png'),animations:'disabled'})
  if(!await pager.count()||await pager.getByRole('button',{name:'下一页'}).isDisabled())break
  await turnDossierPage(pager)
 }
 assert.equal(visibleHistory.length,3)
 const old=visibleHistory.join('\n')
 assert.match(old,/原限制 · 已审 v2 → v3.*必须借助一根灯芯。.*原依据 第 38 章 · 第 1 段 · 撤下依据 第 41 章 · 第 1 段/)
 assert.match(old,/原掌握程度 · 已审 v3 → v4.*初学.*原依据 第 38 章 · 第 1 段 · 修订依据 第 40 章 · 第 1 段/)
 assert.match(old,/原具体表现 · 已审 v2 → v3.*只能点亮一盏灯。.*原依据 第 38 章 · 第 1 段 · 修订依据 第 41 章 · 第 1 段/)
 await toggle.press('Enter')
 await versions.first().waitFor({state:'detached'})
 await settleStory(win)
 assert.ok(await toggle.evaluate(el=>{
  const box=el.closest('.lgd-dossier-window').getBoundingClientRect(),r=el.getBoundingClientRect()
  return r.left>=box.left-1&&r.right<=box.right+1
 }),layout+' closing a skill must keep the summary in view')
 assert.doesNotMatch(await panel.textContent(),/初学|必须借助|只能点亮一盏灯/)
 // Check each short passage, not the combined bounds of all its column
 // fragments. The attribution alone on the previous page is misleading.
 const disclosures=values.first().locator('.lg-main-quotes')
 const show=disclosures.locator('summary').first()
 await show.press('Enter')
 const quotes=disclosures.locator('blockquote')
 const lines=[]
 for(let offset=0;offset<passages.length;offset+=4){
  if(offset)await disclosures.getByRole('button',{name:'下一页',exact:true}).press('Enter')
  await quotes.nth(Math.min(4,passages.length-offset)-1).waitFor()
  await settleStory(win)
  lines.push(...await quotes.evaluateAll(rows=>rows.map(row=>{
   const range=document.createRange()
   range.selectNodeContents(row.lastChild)
   const title=row.querySelector('cite').getBoundingClientRect()
   const rects=[...range.getClientRects()].filter(r=>r.width>0)
   return {text:row.lastChild.textContent,caption:row.querySelector('cite').textContent,
    together:rects.length>0&&rects.every(r=>r.left>=title.left-1&&r.right<=title.right+1&&r.top>=title.bottom-1)}
  })))
 }
 assert.equal(lines.length,passages.length)
 for(const [i,passage] of passages.entries()){
  const line=lines.find(v=>v.text===passage)
  assert.ok(line?.caption.includes('第 '+(38+i)+' 章 · 第 1 段'),layout+' missing quote location '+i)
  assert.equal(line.together,true,layout+' split quote '+i)
 }
 await show.press('Enter')
 await quotes.first().waitFor({state:'detached'})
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
  const book=win.locator('.lgg-book-link')
  await book.first().waitFor()
  assert.equal(await book.count(),1)
  assert.match(await book.innerText(),/潮汐来信/)
  await book.click()
  const story=win.getByRole('region',{name:'故事资料',exact:true})
  await story.getByRole('button',{name:'Characters',exact:true}).click()
  await story.getByRole('button',{name:'林澈 · 打开人物资料',exact:true}).click()
  const card=story.getByRole('article',{name:'林澈的人物卡',exact:true})
  const nav=card.getByRole('navigation',{name:'人物资料栏目',exact:true})
  const choose=name=>nav.getByRole('radio',{name,exact:true}).check()
  await card.getByRole('region',{name:'简介资料',exact:true}).waitFor()
  await settleStory(win)
  await choose('能力')
  await checkAbility(win,card,'wide')
  await choose('简介')
  await settleStory(win)
  await win.locator('.lgd-page').evaluate(el=>el.style.width='375px')
  await choose('能力')
  await checkAbility(win,card,'narrow')
  assert.deepEqual(errors,[])
  console.log('PASS: current abilities, retained skill, reviewed field history, paged desktop and 375px')
 }finally{await app.close()}
}
prepare()
verify()
if(mode==='--desktop')await desktop()
else console.log('PASS: synthetic ability revisions, evidence, rejection and retained skill, no desktop launch')

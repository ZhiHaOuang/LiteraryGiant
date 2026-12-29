import assert from 'node:assert/strict'
import {checkProtocolHover} from './protocol-pointer.mjs'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
// Build lg-storydata first. LG_PLAYWRIGHT_MODULE selects the existing Playwright installation.
const {chromium,_electron}=await import(process.env.LG_PLAYWRIGHT_MODULE)
import {emptyParts} from '../src/space-categories.js'
import {characterProtocol} from '../src/character-core.js'
import {baseRegistration,applyOperation} from '../src/registration.js'
import {extendGuide,protocolDomains,protocolGroups} from '../src/section-protocol.js'
const plugins=new URL('../../',import.meta.url)
const req=createRequire(new URL('package.json',plugins))
const override=process.env.LG_REACT_TEST_PACKAGE&&createRequire(process.env.LG_REACT_TEST_PACKAGE)
const host=override??createRequire(new URL('../dsh/packages/client/ui-layout/package.json',plugins))
const react=override??req
const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
const {outputFiles}=await req('esbuild').build({stdin:{contents:`import React from 'react';import * as jsxRuntime from 'react/jsx-runtime';import {createRoot} from 'react-dom/client';import * as ReactDOM from 'react-dom';import {createPortal} from 'react-dom';
function Pane({component:Component}){
  const [page,updatePage]=React.useState({title:'lg-storydata'})
  const [actions,setActions]=React.useState(null)
  if(location.search==='?standalone')return <Component/>
  return <><header data-lg-pane-header><span data-lg-page-title>{page.title}</span><div data-lg-header-actions ref={setActions}/></header>
    <Component page={page} updatePage={updatePage} pageChrome={{actions:node=>actions&&createPortal(node,actions)}}/></>
}
window.__ModuleLoader__={load:({factory})=>factory(id=>id==='react/jsx-runtime'?jsxRuntime:id==='react-dom'?ReactDOM:React).apply({slots:{inject:(n,fn)=>fn(),register:(opts,Component)=>{if(opts.name==='main')createRoot(document.querySelector('#root')).render(<Pane component={Component}/>)}}})}`,loader:'jsx',resolveDir:fileURLToPath(plugins)},
 bundle:true,write:false,alias:{react:react.resolve('react'),'react/jsx-runtime':react.resolve('react/jsx-runtime'),'react-dom':host.resolve('react-dom'),'react-dom/client':host.resolve('react-dom/client')}})
const version='lg.storydata.inventory.v1'
const books=['放开那个女巫 · 前100章续写实验','湖线之外','遗忘账单','潮汐来信 · 验证书稿'].map((name,i)=>({name,archived:!!i,path:'/book/'+i,main:i?0:11,records:i?0:411,
 subjects:i?[]:[{section:'people',count:2},{section:'plot',count:1}],
 groups:i?[]:[{module:'core@1.relationships',facet:'obligation',section:'people',count:9},{module:'core@2.profile',facet:'names',section:'people',count:1},{module:'core@1.summary',facet:null,section:'plot',count:1}],
 extracted:i?[]:[{type:'event',approval:'candidate',count:411}]}))
let releaseStudy,studyReads=0,releaseEarlier,earlierReads=0,releaseSearch
const searched=[]
let citationsRead=0,comparisonsRead=0,scopedReads=0,nameReads=0
let liveUsage,shelf=books,scans=0,chapterReads=0,recordReads=0,passageReads=0,referenceReads=0,reviewReads=0,evidenceReads=0,excerptReads=0,retiredReads=0,verifiedReads=0,plotAvailable=false,unmeasuredPath=null
const sampleChapters=Array.from({length:25},(_,i)=>({id:i+50,title:'第'+(i+1)+'章 潮声',words:121*i,
  state:i<15?'accepted':'draft',source:i?'chapter':'scenes',pendingVersions:i===12?1:0,version:2,records:i===0?0:i===1?388:1,mainEntries:i===0?9:i===12?2:0}))
Object.assign(sampleChapters[2],{source:'unavailable',words:0,version:null})
const sampleMain=[
 {id:'lin',title:'林澈',section:'people',module:'core@2.profile',facet:'names',structured:{primary:'林澈',aliases:['阿澈','守灯人']},tags:[]},
 {id:'letter',revision:2,title:'渡口的来信',section:'plot',module:'core@1.summary',value:'林澈在停航前收到来信，决定留在岛上。',tags:[]},
 ...Array.from({length:9},(_,i)=>({id:'chen',key:'debt-'+i,title:'陈舟',section:'people',module:'core@1.relationships',facet:'obligation',
    value:'交还第'+(i+1)+'盏航灯。',scope:'返航前',tags:['约定']}))
].map((r,i)=>({...r,chapters:[i<2?62:50],freshness:'current'}))
const sampleRecords=Array.from({length:411},(_,i)=>({id:'event-'+i,revision:'v-'+i,type:'event',section:'plot',approval:'candidate',title:'渡口事件 '+i,
 ...i===10&&{referenceCount:10,citationCount:5,canComparePassages:true,participantSlots:[0]},linkChanged:i===0||i===5,
 summary:'林澈回到渡口。',attributes:[{id:'actors',values:['林澈'],linked:true,linkStates:['candidate']},{id:'action',values:['推开门。']}],chapters:[i<23?i+52:51],versionChanged:i===0,
 ...!i&&{reviewLocations:[{chapter:52,paragraph:3,sameText:false,matchingParagraph:4}]}}))
let registration=structuredClone(baseRegistration)
const addition={type:'add_field',category:'profile',field:{id:'languages',label:'语言',shape:'labels',many:false,example:['官话','吴语']}}
const guideAddition={type:'add_guide_facet',section:'plot',group:'plot.causality',facet:{id:'ferry',label:'渡口抉择',terms:['取舍'],purpose:'记下过渡口时的取舍。',example:'沈枝决定放走小船，留下药箱等天亮。'}}
let holdChapters=null
let holdReply=null
const protocolRequests=[]
function storageFixture(){
 const readable=shelf.filter(b=>!b.error&&b.path!==unmeasuredPath),bookCount=readable.length
 const parts={...emptyParts(),manuscript:1024,main:1024},previous={...parts,main:1536,other:128}
 const unavailable=shelf.filter(b=>b.error||b.path===unmeasuredPath).map(b=>b.name),complete=bookCount>0&&!unavailable.length
 scans++
 const byBook=readable.map((b,i)=>({path:b.path,files:10,parts:{...emptyParts(),
   manuscript:Math.floor(1024/bookCount)+(i<1024%bookCount?1:0),main:i===0?1024:0}}))
 return {version:'lg.storydata.space.v1',parts:bookCount?parts:emptyParts(),byBook,chapters:bookCount,bookCount,files:bookCount*10,unavailable,
   historyStatus:complete?'saved':'incomplete',plotAvailable,history:{
     chapter:complete?Array.from({length:100},(_,i)=>({position:i+1,parts,previous})):[],plot:plotAvailable?[{position:2,parts,previous}]:[]}}
}
const desktop=process.env.LG_APP_EXECUTABLE,stage=process.env.LG_DASHBOARD_TEST_ROOT
if(desktop)assert.ok(stage&&existsSync(stage+'/.dashboard-test-profile'),'Electron requires the isolated test profile')
const browser=desktop?await _electron.launch({executablePath:desktop,args:['--user-data-dir='+stage+'/userData'],env:{...process.env,DSH_HOME:stage+'/home'}})
 :await chromium.launch({executablePath:process.env.LG_CHROMIUM})
try{
 const page=desktop?await browser.firstWindow():await browser.newPage(),errors=[]
 await page.setViewportSize({width:1000,height:800})
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('http://storydata.test/**',async r=>{
   const u=new URL(r.request().url())
   if(u.pathname==='/host.js')return r.fulfill({contentType:'application/javascript',body:outputFiles[0].text})
   if(u.pathname==='/client.js')return r.fulfill({contentType:'application/javascript',body:client})
   if(u.pathname==='/api/lg/storydata'){
     const {action,path,options}=r.request().postDataJSON(),b=shelf.find(b=>b.path===path)
     if(action==='storage')return r.fulfill({json:{ok:true,value:storageFixture()}})
     if(action==='earlier'){
       earlierReads++
       assert.equal(path,books[0].path)
       assert.equal(options.chapter,options.number+49)
       if(earlierReads===1)return r.fulfill({status:400,json:{ok:false,error:'Chapter order changed. Refresh the book.'}})
       if(earlierReads===4)await new Promise(resolve=>{releaseEarlier=resolve})
       const old={revision:2,chapters:[13],sourcePositions:[{chapter:13,paragraph:5}]}
       const matched={title:'林澈',facet:'knowledge',target:'灯火',topic:'是否亮起',targetAmbiguous:true,
         previous:{...old,conclusion:'灯亮了。',stance:'否认',method:'听闻'},current:{pending:true}}
       const limit={title:'陈舟',facet:'skill',name:'引火',member:'limit',
         previous:{...old,value:'需要灯芯。'},current:{value:null,chapters:[18],sourcePositions:[{chapter:18,paragraph:2}]}}
       const items=options.number===14?[]:[options.offset?limit:matched]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.earlier.v1',items,next:options.offset?null:8}}})
     }
     if(action==='study'){
       assert.equal(path,books[0].path)
       studyReads++
       if(studyReads===1)return r.fulfill({status:400,json:{ok:false,error:'Unavailable.'}})
       if(studyReads===3)await new Promise(resolve=>{releaseStudy=resolve})
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.study.v1',characters:2,events:3}}})
     }
     if(action==='chapters'){
       if(holdChapters)await holdChapters
       chapterReads++
       assert.equal(options.details,true)
       assert.equal(options.includeUsage,true)
       assert.equal(options.includeSections,true)
       if(path===books[3].path)return r.fulfill({status:400,json:{ok:false,error:'Chapter data unavailable.'}})
       const chapters=path===books[0].path?sampleChapters.map(c=>({...c,bySection:{
         people:{mainEntries:c.id===62?1:c.mainEntries,records:0},
         plot:{mainEntries:c.id===62?1:0,records:c.records}
       }})):path===books[1].path?[sampleChapters[0]]:[]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.chapters.v1',usage:liveUsage,chapters,
         sectionTotals:path===books[0].path?{people:{mainEntries:10,records:0},plot:{mainEntries:1,records:411},world:{mainEntries:0,records:0}}:undefined,words:chapters.reduce((n,c)=>n+c.words,0),
         acceptedWords:chapters.filter(c=>c.state==='accepted').reduce((n,c)=>n+c.words,0),written:chapters.filter(c=>c.words).length,
         earlier:path===books[0].path,study:path===books[0].path?'unchecked':'empty',counts:{candidates:1,facts:4,proposals:1,foreshadowing:2,issues:0}}}})
     }
     if(action==='protocolChat'){
       protocolRequests.push({action,options})
       if(holdReply)await holdReply
       let value={type:'explanation',text:'这是'+protocolDomains[options.selection.section]+'的只读解释。'}
       if(options.message==='写一段正文')value={type:'reject',text:'请求超出协议范围'}
       else if(options.message==='那就加进去吧'||options.message.includes('渡船')){
         const section=options.selection.section
         value={type:'proposal',proposal:{token:section,revision:registration.revision,operation:section==='plot'?guideAddition:addition}}
       }else if(options.message==='想调整一下')value={type:'clarification',text:'想新增哪个字段？'}
       return r.fulfill({json:{ok:true,value}})
     }
     if(action==='protocolApply'){
       registration=options.token==='plot'?extendGuide(registration,guideAddition):applyOperation(registration,addition)
       return r.fulfill({json:{ok:true,value:registration}})
     }
     if(action==='retiredBeliefs'){
       assert.equal(path,books[0].path)
       const {offset}=options,edition='read-only'
       assert.deepEqual(options,retiredReads>=2?{offset,edition}:{offset})
       if(++retiredReads===1)return r.fulfill({status:400,json:{ok:false,error:'changed'}})
       const past={title:'沈枝',revision:3,status:'verified',targetAmbiguous:true,
         value:{topic:'来信',target:'林澈',conclusion:'信已送达',method:'推断',stance:'相信'},
         original:[{chapter:3,paragraph:5,quote:'信封已经取走。'}],
         withdrawal:[{chapter:7,scene:2,sceneParagraph:1,quote:'信封还在渡口。'}]}
       const stale={title:'沈枝',revision:2,status:'stale'}
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.retired-beliefs.v1',limit:3,offset,edition,
         more:offset===0,items:offset?[stale]:[past,stale,stale]}}})
     }
     if(action==='reviewPassages'){
       const {follow,...request}=options
       assert.deepEqual(request,{id:'chen',revision:2,key:'late',positions:[[13,7,1,1]]})
       if(follow){
         assert.ok(follow==='a'.repeat(64)||follow==='b'.repeat(64))
         evidenceReads++
         if(evidenceReads===1)return r.fulfill({status:400,json:{ok:false,error:'changed'}})
         const retired=follow==='b'.repeat(64)
         const change={revision:2,status:retired?'retired':'updated',
           ...!retired&&{statement:{conclusion:'信件并未送达。',stance:'相信',method:'转述'},
             basisLead:{earlier:[{chapter:14,scene:1,sceneParagraph:1}],reported:{chapter:14,scene:1,sceneParagraph:3}}},
           sources:[{chapter:14,scene:1,sceneParagraph:3,quote:retired?'船并未靠岸。':'那封信还在原处。'}]}
         return r.fulfill({json:{ok:true,value:{version:'lg.storydata.review-passages.v1',change}}})
       }
       if(++reviewReads===1)return r.fulfill({status:400,json:{ok:false,error:'changed'}})
       const earlier={method:'推断',stance:'相信',topic:'来信',conclusion:'信已送达。',status:'updated',quote:'信封在桌上。'}
       const groups=[{chapter:13,paragraph:7,revision:1,items:[
         {...earlier,sameQuoteMethod:true,follow:{revision:2,ref:'a'.repeat(64)}},
         {...earlier,topic:'地点',conclusion:'船在岸边。',status:'retired',follow:{revision:2,ref:'b'.repeat(64)}}]}]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.review-passages.v1',groups}}})
     }
     if(action==='extractionComparisons'&&options.scope==='holder'){
       assert.deepEqual(options,{id:'belief',revision:'v-belief',scope:'holder'})
       const matches=[13,14].map((chapter,i)=>{
         const position={chapter,paragraph:1}
         const beliefs=[{target:'船夫',topic:'行踪',stance:'相信',method:i?'亲见':'转述',
           conclusion:i?'他在渡口。':'他还在岛上。',sourcePositions:[position]}]
         return {position,offsets:[i],groups:[{slot:0,beliefs,skills:[]}]}
       })
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.extraction-comparisons.v1',scope:'holder',count:2,paragraphs:2,matches}}})
     }
     if(action==='extractionComparisons'){
       comparisonsRead++
       assert.deepEqual(options,{id:'event-10',revision:'v-10'})
       const matches=[1,4].map((paragraph,i)=>{
         const position={chapter:13,paragraph}
         const beliefs=[{target:'船夫',topic:'是否抵达',stance:'相信',method:i?'亲见':'推断',
           conclusion:i?'船夫已经抵达。':'船夫尚在途中。',sourcePositions:[position]}]
         return {position,offsets:[i?0:3],groups:[{slot:0,beliefs,skills:[]}]}
       })
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.extraction-comparisons.v1',count:5,paragraphs:5,matches}}})
     }
     if(action==='nameSources'||action==='nameQuotes'){
       const groups=[[{chapter:1,paragraph:2}],[{chapter:13,scene:2,sceneParagraph:3}]]
       const ref={id:'traveler-review',revision:2,key:'traveler'}
       if(action==='nameSources'){
         assert.deepEqual(options,ref)
         return r.fulfill({json:{ok:true,value:{version:'lg.storydata.name-sources.v1',items:groups}}})
       }
       nameReads++
       assert.deepEqual(options,{...ref,offset:0})
       const items=[
         {...groups[0][0],group:1,mentioned:true,quote:'她听见江野在敲门。'},
         {...groups[1][0],group:2,mentioned:false,quote:'他站在门外。'}
       ]
       if(nameReads===1)items[0].paragraph=8
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.name-quotes.v1',
         edition:'name-edition',offset:0,total:2,mentions:1,limit:4,items,groups}}})
     }
     if(action==='extractionQuotes'&&options.chapter){
       assert.deepEqual(options,{id:'belief',revision:'v-belief',chapter:{id:62,number:13},offset:0})
       const items=[{chapter:++scopedReads===1?14:13,paragraph:1,quote:'有人说他还没走。'}]
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.extraction-quotes.v1',
         chapter:13,items,sourceTotal:2,total:1,limit:4,offset:0}}})
     }
     if(action==='extractionQuotes'){
       citationsRead++
       const {offset}=options
       assert.deepEqual(options,{id:'event-10',revision:'v-10',offset})
       // Document 62 is chapter 13. A stale position must never label the text.
       const items=Array.from({length:5},(_,i)=>({chapter:citationsRead===1?62:13,paragraph:i+1,quote:'渡船停在第'+(i+1)+'个码头。'}))
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.extraction-quotes.v1',items:items.slice(offset,offset+4),offset,total:5,limit:4}}})
     }
     if(action==='mainQuotes'){
       if(options.scope==='verified-members'){
         const {offset,scope}=options
         assert.deepEqual(options,{id:'lin',section:'people',module:'core@2.ability',revision:3,key:'tide',offset:0,scope})
         const row={chapter:3,paragraph:6,members:['uses'],quote:'听潮可知涨落。',
           uses:[++verifiedReads===1?'预判潮汐':'分辨暗礁']}
         return r.fulfill({json:{ok:true,value:{version:'lg.storydata.main-quotes.v1',scope,items:[row],total:1,offset,limit:4}}})
       }
       excerptReads++
       const {offset}=options
       assert.equal(path,books[0].path)
       assert.deepEqual(options,{id:'letter',section:'plot',module:'core@1.summary',revision:2,offset})
       if(excerptReads===1)return r.fulfill({status:400,json:{ok:false,error:'changed'}})
       const rows=Array.from({length:5},(_,i)=>({chapter:13,paragraph:i+1,quote:'船上原引 '+(i+1)}))
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.main-quotes.v1',
         items:rows.slice(offset,offset+4),total:5,offset,limit:4}}})
     }
     if(action==='passageRecords'){
       passageReads++
       assert.equal(path,books[0].path)
       assert.deepEqual(options,{id:'letter',section:'plot',revision:2,person:'lin',edition:'current'})
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.passage.v1',end:{chapter:13,paragraph:12},
         skills:[{name:'听潮',sourcePositions:[{chapter:4,paragraph:6}],
           fields:[{member:'performance',value:'凭潮声分辨水位。',sourcePositions:[{chapter:4,paragraph:6}]}]}],
         beliefs:[{target:'江野',topic:'行踪',conclusion:'江野还在岸边。',stance:'怀疑',method:'推断',targetAmbiguous:true,
           sourcePositions:[{chapter:13,paragraph:10}]}]}}})
     }
     if(action==='references'){
       referenceReads++
       assert.equal(path,books[0].path)
       assert.deepEqual(options,{id:'letter',section:'plot',revision:2})
       return r.fulfill({json:{ok:true,value:{version:'lg.storydata.references.v1',
         items:[{id:'lin',section:'people',title:'林澈',via:'actor',
           sourceReview:{knowledge:1,skill:2,reviewLocations:[{chapter:10,paragraph:4,sameText:false}]},
           passage:{state:2,ability:1,edition:'current'},laterCitations:{end:{chapter:13,paragraph:12},
           skill:{count:1,both:1,first:{chapter:15,paragraph:1}},knowledge:{count:2,both:1,first:{chapter:13,scene:2,sceneParagraph:1}}}}]}}})
     }
     if(action==='book'||action==='extracted'){
       recordReads++
       if(options.query){
         assert.equal(options.allTerms,true)
         searched.push(options.query)
       }
       if(options.query==='故意延迟')await new Promise(resolve=>{releaseSearch=resolve})
       if(action==='book'){
         assert.equal(options.skillProofs,true)
         assert.equal(options.sourceDetails,true)
       }
       const extracted=action==='extracted',all=path!==books[0].path?[]:extracted?sampleRecords:sampleMain
       if(extracted){assert.equal(options.sourceDetails,true);assert.equal(options.linkDetails,true)}
       if(options.refersTo)assert.deepEqual(options.refersTo,{id:'event-10',revision:'v-10'})
       const pool=options.refersTo?all.slice(0,10).map(row=>({...row,referenceFields:['actors'],
         ...row.linkChanged&&{attributes:[{id:'actors',linked:true,values:['event-10','林澈'],linkStates:['changed','confirmed']}]}})):all
       let matches=pool.filter(row=>(!options.sourceStatus||(options.sourceStatus==='shared'?row.id==='belief':
         options.sourceStatus==='linked'?row.linkChanged:
         options.sourceStatus==='changed'?row.versionChanged||row.sourceUnavailable:row.sourceUnavailable))&&
         (!options.freshness||(row.freshness??'current')===options.freshness)&&['id','module','facet','section','type','approval'].every(k=>!options[k]||row[k]===options[k])&&
         (!options.chapter||row.chapters.includes(options.chapter))&&(!options.query||row.title.includes(options.query)))
       if(options.searchFields){
         assert.ok(extracted&&options.query)
         matches=matches.map(row=>({...row,matchedFields:['actors']}))
       }
       let mainIndex
       if(options.matchRevision){
         assert.equal(options.matchRevision,'v-10')
         assert.equal(options.id,'event-10')
         assert.equal(options.section,'plot')
         matches=[{...sampleMain.find(r=>r.id==='letter'),id:'event-10',title:'已审 · 渡口变动',value:'核对标题。'}]
       }
       if(options.mainDetails){
         const same=matches.filter(row=>row.id==='event-10').length
         mainIndex={people:{same:0,separate:0},plot:{same,separate:matches.length-same},world:{same:0,separate:0},other:0}
         matches=matches.map(row=>row.id==='event-10'?{...row,mainSection:'plot'}:row)
         if(options.mainMatch==='plot.same')matches=matches.filter(row=>row.mainSection)
       }
       const {offset}=options,limit=8
       const value={version:extracted?'lg.storydata.extracted.v1':version,items:matches.slice(offset,offset+limit),total:matches.length,limit,offset}
       if(mainIndex)value.mainIndex=mainIndex
       if(options.refersTo)value.references={total:10,sourceChanges:1,linkChanges:2,both:1}
       return r.fulfill({json:{ok:true,value}})
     }
     assert.equal(action,'overview')
     assert.equal(options.includeArchived,true)
     const value={version,registration,protocol:characterProtocol(options.locale),books:shelf,totals:{main:shelf.reduce((n,b)=>n+(b.main||0),0),records:shelf.reduce((n,b)=>n+(b.records||0),0)}}
     return r.fulfill({json:{ok:true,value}})
   }
   return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>body{margin:0;--dsw-alias-bg-base:#f5f6f8;--dsw-alias-bg-layer-1:white;--dsw-alias-bg-layer-2:#edf0f3;--dsw-alias-label-primary:#222;--dsw-alias-label-secondary:#666;--dsw-alias-border-l2:#ddd}#root{height:100vh}</style><div id="root"></div><script src="/host.js"></script><script src="/client.js"></script>'})
 })
 await page.addInitScript(()=>{
   const post=window.fetch.bind(window)
   window.bookStreams=[]
   window.fetch=async(url,opts)=>{
     if(new URL(url,location.href).pathname!=='/api/lg/books')return post(url,opts)
     const input=JSON.parse(opts.body)
     if(input.action!=='story-watch')return post(url,opts)
     if(location.search==='?standalone')return new Response(null,{status:404})
     return new Response(new ReadableStream({start(controller){
       const send=version=>controller.enqueue(new TextEncoder().encode(JSON.stringify({
         book_id:input.path,data_revision:'d',outline_revision:version})+'\n'))
       window.bookStreams.push({path:input.path,signal:opts.signal,send})
       opts.signal.addEventListener('abort',()=>controller.close(),{once:true})
       send('initial')
     }}))
   }
   window.audioContextsOpened=0
   window.AudioContext=class extends AudioContext {
     constructor(...args){super(...args);window.audioContextsOpened++}
   }
 })
 await page.goto('http://storydata.test')
 const metrics=page.locator('.lg-data-kpis'),space=page.locator('.lg-space')
 const header=page.locator('[data-lg-pane-header]'),refreshButton=header.getByRole('button',{name:'Refresh',exact:true})
 const chart=space.getByRole('region',{name:'Storage Growth'}),legend=space.getByRole('group',{name:'Shared Storage Legend'})
 await chart.waitFor()
 const records=page.getByRole('region',{name:'Book Records',exact:true})
 const picker=records.getByLabel('Book',{exact:true})
 const chapterPlot=page.getByRole('region',{name:'Words per Chapter',exact:true}),folder=page.getByRole('region',{name:'Book Storage',exact:true})
 const bars=chapterPlot.getByRole('group',{name:'Chapter word counts'}).getByRole('button')
 await bars.first().waitFor()
 assert.equal(await bars.count(),12)
 assert.equal(chapterReads,1)
 const list=records.getByRole('region',{name:'Story Records'})
 await list.getByText('阿澈',{exact:true}).waitFor()
 const coverage=list.locator('.lg-character-fields')
 assert.equal(await coverage.count(),2)
 assert.match(await coverage.first().locator('summary').innerText(),/1 \/ \d+ used/)
 assert.match(await coverage.last().locator('summary').innerText(),/Legacy character fields\s*1 \/ 40 used/)
 await coverage.first().locator('summary').click()
 assert.ok(await coverage.first().getByRole('button',{name:'年龄',exact:true}).isDisabled())
 assert.equal(recordReads,1,'opening field usage reuses bookshelf counts')
 await coverage.first().getByRole('button',{name:'称谓 · 1'}).click()
 await list.getByText('1–1 of 1').waitFor()
 assert.equal(await list.getByLabel('Category',{exact:true}).inputValue(),'names')
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 11').waitFor()
 assert.equal(await list.getByText('陈舟',{exact:true}).count(),1,'group repeated Main entries under one dossier')
 assert.equal(await list.locator('.lg-main-fields > div').count(),8)
 assert.equal(recordReads,3,'one filtered page and one reset')
 assert.equal(await records.locator('details[open]').count(),0)

 assert.equal(await header.locator('[data-lg-page-title]').textContent(),'Story Data')
 assert.equal(await page.locator('main h1').count(),0)
 assert.equal(await page.getByRole('button',{name:/^(Overview|Book Usage)$/}).count(),0)
 assert.equal(await legend.count(),1)
 assert.deepEqual(await metrics.locator('dt').allTextContents(),
   ['Books','Chapters','Active Books','Archived Books','Book Files','Main Entries','Characters','Plots','Environment','Extracted Records'])
 const metricValue=label=>metrics.locator(':scope > div').filter({has:page.getByText(label,{exact:true})}).locator('dd')
 assert.equal(await metricValue('Active Books').textContent(),'1')
 assert.equal(await metricValue('Characters').textContent(),'2','distinct dossiers, not their ten entries')
 assert.equal(await metricValue('Archived Books').textContent(),'3')
 for(const name of ['Characters','Plots','Environment']) {
   assert.equal(await metrics.locator('dt').getByText(name,{exact:true}).count(),1)
   assert.equal(await legend.getByLabel(new RegExp('^'+name+' ·')).count(),1)
 }
 assert.doesNotMatch(await page.locator('main').innerText(),/\bSetting\b|\bPlot\b(?! Thread)/)
 for(const name of ['Main Dossiers','Story Archives','Other Files'])assert.equal(await legend.getByLabel(new RegExp('^'+name+' ·')).count(),1)
 assert.equal(await space.locator('.lg-space-headline strong').textContent(),'2 KiB')
 await page.setViewportSize({width:1800,height:880})
 async function resize(width){
   await page.locator('#root').evaluate(async(e,w)=>{
     e.style.width=w+'px'
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   },width)
 }
 for(const width of [1680,1200,830,675,620,390,280,210,830]){
   await resize(width)
   const refreshSize=await refreshButton.boundingBox()
   assert.equal(refreshSize.height,24)
   assert.ok(refreshSize.width>=40 && refreshSize.width<=65)
   const [m,c]=await Promise.all([metrics.boundingBox(),space.boundingBox()])
   if(width>=675){assert.ok(Math.abs(c.width/m.width-2)<.02);assert.equal(c.y,m.y)}
   else assert.ok(c.y>=m.y+m.height)
   const grid=await metrics.evaluate(e=>[getComputedStyle(e).gridTemplateColumns,getComputedStyle(e).gridTemplateRows].map(s=>s.split(' ').length))
   assert.deepEqual(grid,[2,5], 'metric grid at '+width)
   if(width===830){
     const cards=await metrics.locator(':scope > div').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()))
     assert.ok(cards.every(card=>card.height>=74 && card.height<=80),'Dashboard card height at '+width)
     assert.ok(Math.abs(cards[2].top-cards[0].bottom-9)<1,'Dashboard row gap')
   }
   for(const selector of ['main','.lg-data-kpis','.lg-space','.lg-space-legend','.lg-space-controls']){
     assert.ok(await page.locator(selector).evaluateAll(elements=>elements.every(e=>e.scrollWidth<=e.clientWidth+1)),selector+' overflows at '+width)
   }
   if(process.env.LG_PREVIEW_DIR && [830,390].includes(width))await page.locator('.lg-data-overview-top').screenshot({path:join(process.env.LG_PREVIEW_DIR,'preview-'+width+'.png')})
 }
 const usage=space.getByRole('region',{name:'Storage Usage'}),readout=usage.locator('.lg-space-headline')
 const getSize=async()=>[await usage.boundingBox(),await chart.boundingBox(),await legend.boundingBox()]
 await usage.locator('.lc-stacked-seg').first().hover()
 await readout.getByRole('img',{name:'50.0%'}).waitFor()
 assert.match(await readout.innerText(),/Manuscript · 1 KiB/)
 assert.equal(await space.getByRole('tooltip').count(),0)
 await header.hover()
 assert.equal(await readout.locator('strong').isVisible(),true)
 const before=await getSize()
 await usage.getByRole('button',{name:'Field'}).click()
 const after=await getSize()
 assert.equal(after[0].height-before[0].height,52)
 assert.equal(before[1].height-after[1].height,52)
 assert.equal(after[2].y,before[2].y)
 const dots=usage.locator('.lg-space-field [data-kind="main"] i')
 assert.equal(await dots.count()*2,await usage.locator('.lg-space-field i').count())
 await dots.first().hover()
 await readout.getByRole('img',{name:'50.0%'}).waitFor()
 assert.match(await readout.innerText(),/Main Dossiers · 1 KiB/)
 if(process.env.LG_PREVIEW_DIR)await page.locator('.lg-data-overview-top').screenshot({path:join(process.env.LG_PREVIEW_DIR,'preview-field.png'),animations:'disabled'})
 await header.hover()
 await legend.getByLabel(/^Characters ·/).focus()
 await readout.getByRole('img',{name:'0.0%'}).waitFor()
 await page.emulateMedia({reducedMotion:'reduce'})
 assert.equal(await usage.locator('.lg-meter-reel').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s')
 for(const width of [390,280,210,830]){
   await resize(width)
   const square=await usage.locator('.lg-space-field').evaluate(field=>{
     const cell=field.querySelector('i')
     const {width,height}=cell.getBoundingClientRect()
     return [width,height,getComputedStyle(cell).backgroundImage]
   })
   assert.deepEqual(square,[6,6,'none'],'Field square at '+width)
   assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 }
 await usage.getByRole('button',{name:'Bar'}).click()
 await chart.getByRole('button',{name:'Delta'}).click()
 assert.ok(await chart.locator('.lg-space-stack.down i').count()>0)
 await chart.locator('.lg-space-stack.down i').last().hover()
 await chart.locator('.lg-space-caption').getByRole('img',{name:'20.0%'}).waitFor()
 await chart.getByRole('button',{name:'Plots'}).click()
 await chart.getByText('Waiting for plot segmentation.').waitFor()
 assert.equal(await chart.getByRole('img').count(),0)
 plotAvailable=true
 const prior=scans
 await refreshButton.click()
 await chart.getByRole('img',{name:/Plots · 2/}).waitFor()
 assert.ok(scans>prior)
 await chart.getByRole('button',{name:'Total'}).click()
 const shares=chart.getByRole('group',{name:'Storage by book'})
 assert.equal(await shares.getByRole('button').count(),4)
 for(const width of [1440,830,520,375,280,210,830]){
   await resize(width)
   assert.ok(await space.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'single point storage at '+width)
 }
 await shares.getByRole('button',{name:/湖线之外/}).click()
 await list.getByText('No reviewed entries yet.').waitFor()
 await list.getByRole('button',{name:'Extracted · 0'}).click()
 await list.getByText('No extracted records yet.').waitFor()
 assert.equal(await picker.inputValue(),books[1].path)
 await shares.getByRole('button',{name:/放开那个女巫/}).click()
 await list.getByText('阿澈',{exact:true}).waitFor()
 assert.equal(await picker.inputValue(),books[0].path)
 const catalog=page.getByRole('region',{name:'Information Protocol',exact:true})
 const chat=page.getByRole('complementary',{name:'Protocol Assistant'})
 const domains=catalog.getByRole('radiogroup',{name:'资料分类'})
 const nav=section=>catalog.getByRole('radiogroup',{name:protocolDomains[section]+'分类',exact:true})
 const choice=(column,name)=>column.getByRole('radio',{name,exact:true})
 const showDomain=section=>choice(domains,protocolDomains[section]).check()
 const example=label=>catalog.getByRole('region',{name:label+'填写示例',exact:true})
 const apply=chat.getByRole('button',{name:'Apply',exact:true}),message=chat.getByRole('textbox')
 async function checkHeaderRules(count){
   const panels=page.locator('.lg-panel-header:visible')
   assert.equal(await panels.count(),count)
   const metrics=await panels.evaluateAll(headers=>headers.map(h=>{
     const box=h.getBoundingClientRect(),rule=getComputedStyle(h,'::after')
     const y=box.top+parseFloat(rule.top)
     return {title:h.querySelector('h2').innerText,titleHeight:h.querySelector('h2').getBoundingClientRect().height,
       card:h.parentElement.matches('.lg-space-card,.lg-reg-chat'),offset:y-h.parentElement.getBoundingClientRect().top,thickness:parseFloat(rule.height),
       crossesControl:[...h.querySelectorAll('button,select')].some(b=>{const r=b.getBoundingClientRect();return r.top<y+1&&r.bottom>y})}
   }))
   for(const {title,titleHeight,card,offset,thickness,crossesControl} of metrics){
     assert.deepEqual([titleHeight,offset,thickness,crossesControl],[32,card?40:31,1,false],title+' divider')
   }
 }
 await checkHeaderRules(10)
 assert.equal(await catalog.locator('.lg-protocol-option[title]').count(),0)
 assert.equal(await catalog.getByText('填写示例',{exact:true}).count(),0)
 assert.equal(await chat.locator('form button').count(),0)
 assert.equal(await message.getAttribute('enterkeyhint'),'send')
 const singleLineHeight=(await chat.locator('form').boundingBox()).height
 assert.equal(singleLineHeight,34)
 assert.deepEqual(await domains.locator('label span').allTextContents(),['人物','情节','环境'])
 assert.equal(await catalog.getByRole('button',{name:/Compact|Extend|Menu/}).count(),0)
 assert.equal(await catalog.getByText('登记结构',{exact:true}).count(),0)
 assert.deepEqual(await nav('people').locator('.lg-protocol-band').allTextContents(),['人物内在','人物外在'])
 const colors=await nav('people').locator('i').evaluateAll(dots=>dots.map(d=>getComputedStyle(d).backgroundColor))
 assert.equal(new Set(colors).size,6)
 for(const width of [375,1280]){
   await resize(width)
   await checkProtocolHover(page,catalog)
 }
 // A wheel in the examples reads on. A boundary, short navigation rail or short log passes it to the page.
 await resize(1280)
 await choice(nav('people'),'简介').check()
 const reader=catalog.locator('.lg-protocol-example')
 const center=e=>e.scrollIntoView({block:'center'})
 await catalog.evaluate(center)
 const wheel=async(locator,delta)=>{
   const b=await locator.boundingBox()
   await page.mouse.move(b.x+b.width/2,b.y+b.height/2)
   await page.mouse.wheel(0,delta)
 }
 const scrollY=element=>element.scrollTop
 const main=page.locator('.lg-data')
 const y=await main.evaluate(scrollY)
 await wheel(reader,300)
 await page.waitForFunction(()=>document.querySelector('.lg-protocol-example').scrollTop>200)
 assert.equal(await main.evaluate(scrollY),y)
 await wheel(reader,5000)
 await page.waitForFunction(()=>document.querySelector('[data-option="relation"] input').checked)
 assert.ok(await reader.evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop<2))
 await wheel(reader,100)
 await page.waitForFunction(y=>document.querySelector('.lg-data').scrollTop>y,y)
 for(const target of [domains,nav('people'),chat.locator('.lg-reg-log')]){
   await catalog.evaluate(center)
   const start=await main.evaluate(scrollY)
   await wheel(target,80)
   await page.waitForFunction(y=>document.querySelector('.lg-data').scrollTop>y,start)
 }
 await catalog.evaluate(center)
 await choice(nav('people'),'简介').check()
 assert.equal(await reader.evaluate(scrollY),0)
 await reader.focus()
 await page.keyboard.press('End')
 await page.waitForFunction(()=>document.querySelector('[data-option="relation"] input').checked)
 await page.keyboard.press('Home')
 await page.waitForFunction(()=>document.querySelector('[data-option="profile"] input').checked)
 assert.equal(protocolRequests.length,0,'hover or scrolling alone never contacts the assistant')
 const marker=nav('people').locator('.lg-protocol-marker')
 await page.emulateMedia({reducedMotion:'no-preference'})
 const domainMarker=domains.locator('.lg-protocol-marker')
 await choice(domains,'人物').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(domains,'情节').isChecked(),true)
 assert.ok(await domainMarker.evaluate(e=>e.hasAttribute('data-slide')&&getComputedStyle(e).transitionDuration!=='0s'))
 await page.emulateMedia({reducedMotion:'reduce'})
 await choice(domains,'环境').check()
 assert.ok(await domainMarker.evaluate(e=>getComputedStyle(e).transitionDuration==='0s'&&Math.abs(e.getBoundingClientRect().top-e.parentElement.querySelector('[data-selected]').getBoundingClientRect().top)<1))
 await showDomain('people')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await choice(nav('people'),'简介').check()
 await choice(nav('people'),'简介').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(nav('people'),'能力').isChecked(),true)
 assert.ok(await marker.evaluate(e=>e.hasAttribute('data-slide')&&getComputedStyle(e).transitionDuration!=='0s'))
 // A cross-band reversal should retarget the moving highlight, not teleport.
 const cross=await choice(nav('people'),'状态').evaluate(async input=>{
   const marker=input.closest('[role=radiogroup]').querySelector('.lg-protocol-marker')
   const top=()=>marker.getBoundingClientRect().top
   const before=top()
   input.click()
   await Promise.resolve()
   const after=top()
   const animations=marker.getAnimations()
   await Promise.all(animations.map(a=>a.finished))
   return {before,after,end:top(),count:animations.length}
 })
 assert.ok(cross.count>0&&Math.abs(cross.before-cross.after)<Math.abs(cross.end-cross.before)/2)
 const atSelection=e=>Math.abs(e.getBoundingClientRect().top-e.parentElement.querySelector('[data-selected]').getBoundingClientRect().top)<1
 assert.ok(await marker.evaluate(atSelection))
 assert.equal(await marker.evaluate(e=>e.getAnimations().length),0)
 await page.emulateMedia({reducedMotion:'reduce'})
 await choice(nav('people'),'经历').check()
 assert.ok(await marker.evaluate(atSelection))
 assert.equal(await marker.evaluate(e=>getComputedStyle(e).transitionDuration),'0s')


 for(const group of registration.categories){
   await choice(nav('people'),group.label).check()
   for(const field of group.fields)await example(group.label).getByRole('group',{name:field.label+'示例',exact:true}).waitFor()
 }
 await choice(nav('people'),'简介').check()
 const rule=example('简介').getByRole('button',{name:'时间状态 · 单选 · 2 项',exact:true}).first()
 await rule.click()
 await example('简介').getByText('过去 / 当前',{exact:true}).first().waitFor()
 await rule.press('Enter')
 assert.equal(await rule.getAttribute('aria-expanded'),'false')
 await choice(nav('people'),'能力').check()
 const skill=example('能力')
 assert.deepEqual(await skill.locator('dt').allTextContents(),['能力','掌握程度','具体表现','已验证用途','条件','限制','代价'])
 assert.deepEqual(await skill.locator('dd:first-of-type').allTextContents(),['控火','熟练','训练时能同时控制多指火苗，不再误燃衣物。','持续供热水泥煅烧','未知','未知','未知'])
 const evolution=skill.getByRole('button',{name:'能力变化示例'})
 assert.equal(await evolution.getAttribute('aria-expanded'),'false')
 await evolution.focus()
 await evolution.press('Enter')
 await skill.getByText('第 12 章',{exact:true}).waitFor()
 const milestones=skill.getByRole('radio')
 assert.equal(await milestones.count(),4)
 await milestones.nth(1).check()
 assert.doesNotMatch(await skill.locator('.lg-protocol-sheet').innerText(),/水泥|多指/)
 await milestones.nth(1).press('ArrowDown')
 assert.match(await skill.locator('.lg-protocol-sheet').innerText(),/水泥煅烧/)
 assert.doesNotMatch(await skill.locator('.lg-protocol-sheet').innerText(),/多指/)
 await evolution.press('Space')
 assert.equal(await evolution.getAttribute('aria-expanded'),'false')
 await choice(nav('people'),'状态').check()
 const knowledge=example('状态')
 await knowledge.getByRole('button',{name:'状态变化示例'}).click()
 await knowledge.getByText(/卡尔推断死者是替身/).waitFor()
 assert.equal(await knowledge.locator('.lg-field-values').count(),2)
 await knowledge.getByRole('radio').first().check()
 assert.match(await knowledge.locator('.lg-protocol-sheet').innerText(),/已被绞死/)
 assert.doesNotMatch(await knowledge.locator('.lg-protocol-sheet').innerText(),/还活着|替身/)
 await knowledge.getByRole('button',{name:'状态变化示例'}).click()
 for(const width of [375,768,1440]){
   await resize(width)
   for(const group of registration.categories){
     await choice(nav('people'),group.label).check()
     const section=example(group.label),toggle=section.getByRole('button',{name:group.label+'变化示例'})
     await toggle.click()
     const at=section.getByRole('radio')
     await at.first().check()
     if(group.id==='personality')await section.getByText('本次只留观察记录，主档未更新。').waitFor()
     await at.last().check()
     assert.ok(await section.locator('.lg-protocol-changes,.lg-protocol-sheet,.lg-item-snapshot').evaluateAll(elements=>
       elements.length>=3&&elements.every(e=>e.scrollWidth<=e.clientWidth+1)),group.label+' 时点预览 '+width)
     await toggle.click()
   }
 }
 await resize(1280)
 assert.equal(protocolRequests.length,0,'previewing item changes is local and read-only')
 await choice(nav('people'),'能力').check()
 const columnXs=await skill.locator('dd:first-of-type').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left))
 assert.ok(columnXs.every(x=>x===columnXs[0]),'sample values have one shared left edge')
 for(const section of ['plot','world']){
   await showDomain(section)
   for(const group of protocolGroups(registration,section)){
     await choice(nav(section),group.label).check()
     const sheet=example(group.label)
     assert.equal(await sheet.getByRole('combobox').count(),0)
     assert.deepEqual(await sheet.locator('.lg-protocol-field').evaluateAll(fields=>fields.map(e=>e.getAttribute('aria-label'))),group.facets.map(f=>f.label+'示例'))
     for(const facet of group.facets){
       const field=sheet.getByRole('group',{name:facet.label+'示例',exact:true})
       const labels=facet.recordType?facet.terms:facet.shape.members.map(m=>m.label)
       assert.deepEqual(await field.locator('dt').allTextContents(),labels)
       assert.equal(await field.locator('.lg-field-hint').count(),labels.length)
       if(!facet.recordType){
         const compact=v=>Array.isArray(v)?v.join(''):String(v)
         assert.deepEqual(await field.locator('dd:first-of-type').allTextContents(),Object.values(facet.example).map(compact))
       }
     }
   }
   await message.fill('当前分类如何填写？')
   await message.press('Enter')
   await chat.getByText('这是'+protocolDomains[section]+'的只读解释。',{exact:true}).waitFor()
   assert.deepEqual(protocolRequests.at(-1).options.selection,{section,group:protocolGroups(registration,section).at(-1).id})
   assert.equal(await apply.count(),0)
 }
 await showDomain('people')
 assert.equal(await choice(nav('people'),'能力').isChecked(),true)
 await choice(nav('people'),'能力').focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await choice(nav('people'),'性格').isChecked(),true)
 await choice(nav('people'),'简介').check()
 assert.equal(await chat.getByRole('group',{name:'Assistant mode'}).count(),0)
 assert.equal(await chat.getByRole('button',{name:/^(Explain|Add)$/}).count(),0)
 const question='如何在简介里登记多种语言？'
 await message.fill(question)
 await message.press('Shift+Enter')
 assert.equal(await message.inputValue(),question+'\n')
 assert.ok((await chat.locator('form').boundingBox()).height>singleLineHeight,'multiline input grows')
 const beforeIme=protocolRequests.length
 await message.dispatchEvent('keydown',{key:'Enter',keyCode:229,isComposing:true})
 assert.equal(protocolRequests.length,beforeIme)
 await choice(domains,'环境').hover()
 assert.ok(await choice(domains,'环境').isChecked())
 assert.equal(await message.getAttribute('aria-label'),'人物协议 · 简介')
 assert.equal(await message.inputValue(),question+'\n','browsing does not discard the draft')
 let release
 holdReply=new Promise(resolve=>{release=resolve})
 await message.press('Enter')
 try{
   const dots=chat.locator('[data-slot=conversation-thinking]')
   await dots.waitFor()
   assert.equal(await dots.locator('.t-msg-dot').count(),3)
   assert.equal(await dots.locator('.t-msg-dot').first().evaluate(e=>getComputedStyle(e).animationName),'none')
 }finally{release();holdReply=null}
 await chat.getByText('这是人物的只读解释。',{exact:true}).waitFor()
 assert.equal(await apply.count(),0)
 const explainRequest=protocolRequests.at(-1)
 assert.equal(explainRequest.action,'protocolChat')
 assert.deepEqual(explainRequest.options.selection,{section:'people',group:'profile'})
 assert.deepEqual(explainRequest.options.context,[])
 assert.equal(registration.revision,0)
 await showDomain('people')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await message.fill('想调整一下')
 const checkEntrance=chat.locator('.lg-reg-request').filter({hasText:'想调整一下'}).evaluate(async bubble=>{
   const samples=[]
   for(let frame=0;frame<6;frame++){
     await new Promise(requestAnimationFrame)
     const style=getComputedStyle(bubble)
     samples.push([style.backgroundColor,style.opacity,style.filter])
   }
   return samples
 })
 await message.press('Enter')
 for(const sample of await checkEntrance)assert.deepEqual(sample,['rgb(217, 119, 87)','1','none'])
 await page.emulateMedia({reducedMotion:'reduce'})
 await chat.getByText('想新增哪个字段？',{exact:true}).waitFor()
 assert.equal(await apply.count(),0)
 await message.fill('那就加进去吧')
 await message.press('Enter')
 await apply.waitFor()
 assert.equal(protocolRequests.at(-1).action,'protocolChat')
 const conversation=protocolRequests.at(-1).options.context.join('\n')
 assert.ok(conversation.includes(question)&&conversation.includes('只读解释')&&conversation.includes('想新增哪个字段'))
 assert.equal(registration.revision,0)
 await page.reload()
 await apply.waitFor()
 await showDomain('world')
 assert.equal(await apply.count(),0)
 await chat.getByRole('button',{name:'查看待确认提议'}).click()
 assert.equal(await choice(domains,'人物').isChecked(),true)
 await apply.click()
 await chat.getByText('已应用，协议版本 1。').waitFor()
 await example('简介').getByRole('group',{name:'语言示例'}).waitFor()
 await refreshButton.click()
 await page.reload()
 await chat.getByText('已应用，协议版本 1。').waitFor()
 assert.equal(await apply.count(),0)
 await showDomain('plot')
 await message.fill('给情节加一个有关渡船的主题')
 await message.press('Enter')
 await chat.getByText(guideAddition.facet.purpose,{exact:true}).waitFor()
 await apply.click()
 const plotSheet=example('行动与因果')
 await plotSheet.getByRole('group',{name:guideAddition.facet.label+'示例'}).getByText(guideAddition.facet.example,{exact:true}).waitFor()
 await plotSheet.getByRole('button',{name:'行动与因果词项'}).click()
 await plotSheet.getByRole('group',{name:guideAddition.facet.label+'示例'}).locator('.lg-guide-terms').getByText(guideAddition.facet.terms[0],{exact:true}).waitFor()
 assert.equal(await plotSheet.locator('.lg-protocol-field').count(),protocolGroups(registration,'plot')[0].facets.length)
 await showDomain('people')
 await choice(nav('people'),'能力').check()
 async function checkPanes(width){
   await page.waitForFunction(()=>{
     const height=selector=>document.querySelector(selector).getBoundingClientRect().height
     return Math.abs(height('.lg-data-kpis')-height('.lg-protocol'))<1
   },null,{timeout:2500})
   const [m,l,r,d,g,x]=await Promise.all([metrics.boundingBox(),catalog.boundingBox(),chat.boundingBox(),domains.boundingBox(),nav('people').boundingBox(),example('能力').boundingBox()])
   assert.ok(await choice(nav('people'),'能力').isChecked(),'keep selected group after resize to '+width)
   assert.ok(Math.abs(x.y-(await reader.boundingBox()).y)<2,'anchor selected group to the reader at '+width)
   assert.ok(Math.abs(l.height-r.height)<1 && Math.abs(l.height-m.height)<1,'same height as overview at '+width+' '+JSON.stringify({metrics:m.height,protocol:l.height,chat:r.height}))
   if(width>=830){
     assert.ok(Math.abs(l.width/r.width-2)<.04 && r.x>=l.x+l.width && Math.abs(l.y-r.y)<1,'two sibling panels at '+width)
   }else if(width<=768)assert.ok(r.y>=l.y+l.height,'stacked panels at '+width)
   assert.ok(g.x>=d.x+d.width-1 && x.x>=g.x+g.width-1 && Math.abs(g.y-d.y)<1 && d.width<g.width && g.width<x.width,'three ordered columns at '+width)
   assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'window overflow at '+width)
   assert.ok(await chat.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'chat overflow at '+width)
   assert.ok(await example('能力').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'example overflow at '+width)
 }
 for(const width of [1440,960,830,768,520,375,210]){
   await resize(width)
   await checkPanes(width)
   await checkHeaderRules(10)
 }
 await resize(1280)
 await page.emulateMedia({reducedMotion:'reduce'})
 await message.fill('写一段正文')
 await message.focus()
 const composer=chat.locator('form')
 assert.equal(await composer.evaluate(e=>getComputedStyle(e).borderRadius),'13px')
 assert.ok(await composer.locator('.lg-input-caption').evaluate(e=>e.getBoundingClientRect().top<e.closest('form').getBoundingClientRect().top))
 assert.equal(await composer.locator('.lg-input-notch').evaluate(e=>getComputedStyle(e).transform),'matrix(1, 0, 0, 1, 0, 0)')
 const rejection=chat.getByText('请求超出协议范围',{exact:true})
 for(let i=0;i<5;i++){
   const previous=await rejection.count()
   await message.fill('写一段正文')
   await message.press('Enter')
   await rejection.nth(previous).waitFor()
   assert.equal(await apply.count(),0)
 }
 assert.equal(registration.revision,2)
 assert.ok(await chat.getByRole('log').evaluate(el=>el.scrollHeight>el.clientHeight))
 const authorBubble=chat.locator('.lg-reg-request').last()
 const replyBubble=chat.locator('.lg-reg-answer').last()
 const fill=node=>node.evaluate(e=>getComputedStyle(e).backgroundColor)
 const orange='rgb(217, 119, 87)'
 assert.equal(await fill(authorBubble),orange)
 assert.equal(await fill(replyBubble),'rgb(233, 233, 235)')
 await authorBubble.hover()
 assert.equal(await fill(authorBubble),orange)
 await page.mouse.down()
 assert.equal(await fill(authorBubble),orange)
 await message.hover()
 await page.mouse.up()
 await page.evaluate(()=>document.body.setAttribute('data-ds-dark-theme',''))
 assert.equal(await fill(authorBubble),orange)
 assert.equal(await fill(replyBubble),'rgb(59, 59, 61)')
 await chat.evaluate(e=>e.style.setProperty('--dsw-alias-brand-primary','#333333'))
 assert.equal(await fill(authorBubble),orange,'host control colors must not tint sent messages')
 await chat.evaluate(e=>e.style.removeProperty('--dsw-alias-brand-primary'))
 await page.evaluate(()=>document.body.removeAttribute('data-ds-dark-theme'))
 const sent=chat.locator('[data-slot=conversation-bubble][data-align=end]').last()
 const sentTime=sent.getByRole('button',{name:'消息时间'})
 await sentTime.focus()
 await sentTime.press('Enter')
 assert.equal(await sentTime.getAttribute('aria-expanded'),'true')
 await sentTime.press('Space')
 assert.equal(await sentTime.getAttribute('aria-expanded'),'false')
 assert.equal(await chat.getByRole('button',{name:/sound|音效/i}).count(),0)
 assert.equal(await page.evaluate(()=>window.audioContextsOpened),0)
 for(const item of [authorBubble,replyBubble,message,chat.locator('.lg-input-caption')]){
   assert.equal(await item.evaluate(el=>getComputedStyle(el).fontSize),'12px')
 }
 assert.equal(await sent.locator('time').evaluate(el=>getComputedStyle(el).fontSize),'11px')
 for(const selector of ['.lg-reg-request','.lg-reg-answer']){
   const bubble=chat.locator(selector).last()
   assert.deepEqual(await bubble.evaluate(e=>[getComputedStyle(e).paddingTop,getComputedStyle(e).borderTopLeftRadius,e.dataset.slot]),['8px','18px','conversation-content'])
 }
 await checkPanes(1280)
 if(process.env.LG_PREVIEW_DIR){
   await resize(1440)
   await message.fill('这里的条件与代价有什么区别？')
   await message.focus()
   await page.locator('.lg-protocol-workspace').screenshot({path:join(process.env.LG_PREVIEW_DIR,'protocol-workspace.png'),animations:'disabled'})
   await resize(375)
   await catalog.screenshot({path:join(process.env.LG_PREVIEW_DIR,'protocol-narrow.png'),animations:'disabled'})
 }

 await resize(830)
 const scanCount=scans
 await folder.getByText('10 files',{exact:true}).waitFor()
 assert.equal(await folder.locator('li').count(),2)
 const axis=await chapterPlot.locator('.lg-book-y').innerText()
 await bars.nth(2).focus()
 assert.match(await bars.nth(2).getAttribute('aria-label'),/Text unavailable/)
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第3章 潮声\s+Text unavailable/)
 assert.doesNotMatch(await chapterPlot.locator('.lg-chapter-meta').innerText(),/Empty|0 words|Chapter text/)
 assert.match(await chapterPlot.locator('.lg-book-stats').innerText(),/Avg. with text\s+1,568/i)
 const zero=chapterPlot.getByRole('button',{name:'Go to chapter 1, 0 words',exact:true})
 const hidden=chapterPlot.getByRole('button',{name:'Go to chapter 3, Unavailable',exact:true})
 assert.equal(await hidden.getAttribute('aria-pressed'),'true')
 await zero.focus()
 await page.keyboard.press('Enter')
 assert.equal(await bars.first().getAttribute('aria-pressed'),'true')
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第1章 潮声\s+0 words/)
 await hidden.click()
 // A bar can appear under a still pointer when the container scrolls.
 await bars.first().dispatchEvent('pointerover',{pointerType:'mouse'})
 await bars.first().dispatchEvent('pointermove',{pointerType:'mouse',movementX:0,movementY:0})
 assert.equal(await bars.nth(2).getAttribute('aria-pressed'),'true')
 await bars.nth(1).hover()
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第2章 潮声\s+121 words/)
 await bars.first().focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('End')
 assert.equal(await bars.last().getAttribute('aria-pressed'),'true')
 await chapterPlot.getByRole('button',{name:'Next chapters'}).click()
 await bars.first().getByText('13',{exact:true}).waitFor()
 assert.equal(await chapterPlot.locator('.lg-book-y').innerText(),axis)
 await chapterPlot.getByRole('button',{name:'Next chapters'}).click()
 assert.equal(await bars.count(),1)
 assert.equal(await chapterPlot.getByRole('button',{name:'Next chapters'}).isDisabled(),true)
 await chapterPlot.getByRole('button',{name:'Previous chapters'}).click()
 const range=chapterPlot.getByRole('combobox',{name:'Chapter range'})
 await range.selectOption('0')
 await range.selectOption('24')
 assert.match(await chapterPlot.locator('.lg-book-selected').innerText(),/第25章 潮声/)
 await range.selectOption('12')
 for(const width of [1440,830,768,375,210]){
   await resize(width)
   const trendRect=await chapterPlot.boundingBox(),storageRect=await folder.boundingBox()
   const [protocolRect,chatRect]=await Promise.all([catalog.boundingBox(),chat.boundingBox()])
   assert.deepEqual([trendRect.x,trendRect.width,storageRect.x,storageRect.width],[protocolRect.x,protocolRect.width,chatRect.x,chatRect.width])
   if(width>=830){
     assert.equal(trendRect.y,storageRect.y)
     const status=await records.getByRole('region',{name:'Book Status'}).boundingBox()
     assert.ok(Math.abs(status.y-storageRect.y-storageRect.height-10)<1,'storage and book status have a consistent gap')
     assert.ok(storageRect.height<trendRect.height,'a short storage list is not stretched')
   }
   else assert.ok(storageRect.y>=trendRect.y+trendRect.height)
   if(process.env.LG_PREVIEW_DIR&&[1440,375].includes(width)){
     await page.setViewportSize({width:1800,height:Math.ceil((await records.boundingBox()).height)+100})
     await records.screenshot({path:join(process.env.LG_PREVIEW_DIR,'book-records-'+width+'.png')})
     await page.setViewportSize({width:1800,height:880})
   }
   assert.ok(await page.locator('.lg-data-book-records').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'book panel overflow at '+width)
 }
 const readBeforeFilters=chapterReads
 await chapterPlot.getByRole('button',{name:'Main',exact:true}).click()
 const byMain=records.getByRole('region',{name:'Main per Chapter',exact:true})
 assert.equal(await byMain.locator('.lg-book-stats dd').allTextContents().then(t=>t.join('/')),'11/2/23')
 assert.equal(await byMain.getByRole('button',{name:/Chapter 13, .+, 2 Main entries/}).getAttribute('aria-pressed'),'true')
 const chooseSection=scope=>scope.getByRole('combobox',{name:'Chapter section',exact:true})
 await chooseSection(byMain).selectOption('world')
 assert.equal(await byMain.locator('.lg-book-stats dd').allTextContents().then(t=>t.join('/')),'0/0/25')
 assert.equal(await byMain.locator('.lg-earlier-sources').count(),0)
 await chooseSection(byMain).selectOption('plot')
 assert.equal(await byMain.locator('.lg-book-stats dd').allTextContents().then(t=>t.join('/')),'1/1/24')
 assert.equal(await byMain.getByRole('button',{name:/Chapter 13, .+, 1 Main entry/}).getAttribute('aria-pressed'),'true')
 await byMain.getByRole('button',{name:'View Main',exact:false}).click()
 await list.getByText('1–1 of 1',{exact:true}).waitFor()
 assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'plot')
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 await byMain.getByRole('button',{name:'Extracted',exact:true}).click()
 const scopedRecords=records.getByRole('region',{name:'Records per Chapter',exact:true})
 assert.equal(await chooseSection(scopedRecords).inputValue(),'plot')
 await scopedRecords.getByRole('button',{name:/View records/}).click()
 await list.getByText('渡口事件 10',{exact:true}).waitFor()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'plot')
 assert.equal(await list.getByLabel('Record type').locator('option[value=event]').textContent(),'Event')
 await scopedRecords.getByRole('button',{name:'Main',exact:true}).click()
 await chooseSection(byMain).selectOption('')
 await byMain.getByRole('button',{name:/View Main/}).click()
 await list.getByText('1–2 of 2').waitFor()
 const earlierView=byMain.locator('.lg-earlier-sources')
 const earlierButton=earlierView.locator(':scope > summary')
 assert.equal(earlierReads,0)
 await earlierButton.press('Enter')
 await earlierView.getByRole('alert').filter({hasText:/Chapter order changed/}).waitFor()
 await earlierButton.click()
 await earlierButton.click()
 await earlierView.getByText('独审待核').waitFor()
 assert.match(await earlierView.innerText(),/同名待辨[\s\S]*否认[\s\S]*灯亮了[\s\S]*Ch. 13 · Para. 5/)
 await earlierView.getByRole('button',{name:'More results'}).click()
 await earlierView.getByText('已撤下').waitFor()
 assert.match(await earlierView.innerText(),/引火 · 限制[\s\S]*需要灯芯。/)
 assert.equal(await earlierView.getByRole('button',{name:'More results'}).isDisabled(),true)
 await earlierView.getByRole('button',{name:'Previous results'}).click()
 await earlierView.getByText('Checking earlier sources…').waitFor()
 // Main has no link for chapter 14. The extraction remains accessible from this chart.
 const withExtracts=byMain.getByRole('group',{name:'Extracted, no Main link by chapter'})
 assert.match(await withExtracts.innerText(),/Extracted, no Main link \(23\)/)
 for(const width of [375,296]){
   await resize(width)
   const ys=await withExtracts.getByRole('button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top))
   assert.equal(new Set(ys).size,1,'chapter shortcuts stay together at '+width)
   assert.ok(await byMain.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
 }
 await withExtracts.getByRole('button',{name:'Go to chapter 14, Extracted, no Main link'}).click()
 assert.match(await byMain.locator('.lg-book-selected').innerText(),/0 Main entries/)
 assert.equal(await byMain.getByRole('button',{name:/View Main/}).count(),0)
 assert.equal(earlierReads,4)
 assert.equal(await earlierView.evaluate(n=>n.open),false)
 releaseEarlier()
 await earlierButton.click()
 await earlierView.getByText(/No matches on this page/).waitFor()
 assert.equal(await earlierView.getByText('独审待核').count(),0)
 assert.equal(earlierReads,5)
 await byMain.getByRole('button',{name:/1 linked record/}).click()
 await list.getByText('渡口事件 11',{exact:true}).waitFor()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'63')
 await byMain.getByRole('button',{name:/Chapter 13, .+, 2 Main entries/}).click()
 await byMain.getByRole('button',{name:/View Main/}).click()
 await list.getByText('1–2 of 2').waitFor()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 assert.equal(await list.getByText('Ch. 13',{exact:true}).count(),2)
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 11').waitFor()
 await byMain.getByRole('button',{name:'Extracted',exact:true}).click()
 const byRecord=records.getByRole('region',{name:'Records per Chapter',exact:true})
 await byRecord.getByText('Without links').waitFor()
 assert.equal(await byRecord.locator('.lg-book-stats dd').allTextContents().then(t=>t.join('/')),'411/24/1')
 const linkedBars=byRecord.getByRole('group',{name:'Linked records by chapter'}).getByRole('button')
 assert.equal(await linkedBars.first().getAttribute('aria-pressed'),'true')
 assert.match(await linkedBars.first().getAttribute('aria-label'),/Chapter 13, .+, 1 linked record/)
 assert.equal(await byRecord.locator('.lg-chapter-gaps').count(),0,'no blank chapter listed as unread')
 await byRecord.getByRole('button',{name:/2 Main entries/}).click()
 await list.getByText('1–2 of 2').waitFor()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 assert.equal(excerptReads,0,'no background reading of quoted prose')
 const prose=list.getByText('Source text',{exact:true})
 await prose.press('Enter')
 const excerpts=prose.locator('..')
 await excerpts.getByRole('button',{name:'Retry',exact:true}).click()
 await excerpts.getByText(/船上原引 1/).first().waitFor()
 assert.equal(await excerpts.locator('blockquote').count(),4)
 assert.ok(await excerpts.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
 await excerpts.getByRole('button',{name:'Next',exact:true}).press('Enter')
 await excerpts.getByText(/船上原引 5/).first().waitFor()
 assert.equal(await excerpts.locator('blockquote').count(),1)
 await prose.press('Space')
 await excerpts.locator('blockquote').waitFor({state:'detached'})
 assert.equal(excerptReads,3)
 assert.equal(retiredReads,0,'retired statements only on explicit read')
 const retired=list.getByText('Retired beliefs · entire book',{exact:true})
 await retired.press('Enter')
 const historyPanel=retired.locator('..')
 await historyPanel.getByRole('button',{name:'Retry',exact:true}).click()
 await historyPanel.getByText('信已送达',{exact:true}).waitFor()
 assert.equal(await historyPanel.locator('blockquote').count(),2)
 assert.match(await historyPanel.innerText(),/同名待辨/)
 assert.match(await historyPanel.innerText(),/原依据 .*3.*5/)
 assert.match(await historyPanel.innerText(),/撤下依据 .*7.*2.*1/)
 assert.ok(await historyPanel.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
 await historyPanel.getByRole('button',{name:'Next',exact:true}).press('Enter')
 await historyPanel.getByText('4–4',{exact:true}).waitFor()
 assert.equal(await historyPanel.locator('blockquote').count(),0)
 assert.doesNotMatch(await historyPanel.innerText(),/信已送达/)
 await historyPanel.getByRole('button',{name:'Previous',exact:true}).click()
 await historyPanel.getByText('信已送达',{exact:true}).waitFor()
 await retired.press('Space')
 await historyPanel.locator('blockquote').first().waitFor({state:'detached'})
 assert.equal(retiredReads,4)
 assert.equal(referenceReads,0,'no background lookup for extraction references')
 await list.getByText('Compare records',{exact:true}).press('Enter')
 await list.getByText('Extraction only · links not reviewed').waitFor()
 await list.getByText('林澈 · Source review · 1 belief excluded · 2 skills checked by field').waitFor()
 await list.getByText('Source changed · Ch. 10 · Former para. 4',{exact:true}).press('Enter')
 await list.getByText('No exact paragraph match.',{exact:true}).first().waitFor()
 await list.getByText(/2 current beliefs cite text after Ch. 13 · Para. 12.*Ch. 13 · Scene 2 · Para. 1/).waitFor()
 assert.equal(passageReads,0)
 const passage=list.getByText('林澈 · Records through Ch. 13 · Para. 12',{exact:true})
 await passage.press('Enter')
 await list.getByText('江野还在岸边。',{exact:true}).waitFor()
 assert.equal(passageReads,1)
 assert.equal(await list.locator('.lg-passage-records').getByText('Ch. 4 · Para. 6',{exact:true}).count(),1)
 assert.match(await list.locator('.lg-passage-records').innerText(),/Check names · 江野.*推断 · Ch. 13 · Para. 10.*怀疑/s)
 assert.ok(await list.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
 await passage.press('Enter')
 await list.locator('.lg-passage-records').waitFor({state:'detached'})
 await list.getByRole('button',{name:'Participant · 林澈'}).click()
 await list.getByText('1–1 of 1').waitFor()
 assert.equal(await list.locator('.lg-record-item strong').first().innerText(),'林澈')
 assert.equal(await list.getByRole('searchbox').count(),0)
 await list.getByRole('button',{name:'Back to 渡口的来信'}).click()
 await list.getByText('1–2 of 2').waitFor()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 assert.equal(referenceReads,1)
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 11').waitFor()
 await byRecord.getByRole('button',{name:'Words',exact:true}).click()
 assert.equal(await range.inputValue(),'12')
 assert.equal(chapterReads,readBeforeFilters)
 await resize(940)
 const nextRecords=list.getByRole('button',{name:'Next records'})
 await nextRecords.click()
 await list.getByText('9–11 of 11').waitFor()
 await list.getByLabel('Section',{exact:true}).selectOption('people')
 await list.getByLabel('Module',{exact:true}).selectOption('core@1.relationships')
 await list.getByLabel('Category',{exact:true}).selectOption('obligation')
 await list.getByText('1–8 of 9').waitFor()
 await chapterPlot.getByRole('button',{name:/1 linked record/}).click()
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 await list.getByText('渡口事件 10',{exact:true}).click()
 await list.getByText('推开门。',{exact:true}).waitFor()
 assert.equal(await list.locator('dt').first().innerText(),'行动者')
 const compareExtract=list.locator('summary').filter({hasText:'Compare character sources'})
 await compareExtract.waitFor()
 assert.equal(comparisonsRead,1)
 assert.equal(citationsRead,0)
 await compareExtract.press('Enter')
 await list.getByText('Compare character sources · 2 / 5 paragraphs').waitFor()
 const matches=list.locator('.lg-extracted .lg-passage-records')
 await matches.nth(1).waitFor()
 const matchedText=await matches.allTextContents()
 assert.match(matchedText[0],/Ch\. 13 · Para\. 1 · 林澈.*推断.*尚在途中/)
 assert.equal(matchedText[0].split('Ch. 13').length,2)
 assert.doesNotMatch(matchedText[0],/已经抵达/)
 assert.match(matchedText[1],/Ch\. 13 · Para\. 4 · 林澈.*亲见.*已经抵达/)
 const quotesList=list.locator('.lg-extracted .lg-main-quotes')
 const cited=quotesList.getByText('Cited text · 5',{exact:true})
 assert.equal(citationsRead,0)
 await cited.press('Enter')
 await quotesList.getByText('Refresh to locate these sources.').waitFor()
 assert.equal(await quotesList.locator('blockquote').count(),0)
 await cited.press('Space')
 await quotesList.locator('[role=alert]').waitFor({state:'detached'})
 await cited.press('Enter')
 await quotesList.locator('blockquote,[role=alert]').first().waitFor({timeout:5000})
 assert.equal(citationsRead,2)
 assert.equal(await quotesList.locator('blockquote').count(),4,await quotesList.innerText())
 assert.doesNotMatch(await quotesList.innerText(),/第5个码头/)
 await quotesList.getByRole('button',{name:'Next'}).press('Enter')
 await quotesList.getByText('5–5 / 5').waitFor()
 assert.ok(await quotesList.getByRole('button',{name:'Previous'}).evaluate(e=>e===e.ownerDocument.activeElement))
 assert.match(await quotesList.innerText(),/第5个码头/)
 assert.equal(citationsRead,3)
 const mainIds=list.locator('.lg-main-id-index summary')
 await mainIds.press('Enter')
 for(const width of [830,375,210,940]){
   await resize(width)
   assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'extracted records overflow at '+width)
 }
 await cited.press('Space')
 await quotesList.locator('blockquote').first().waitFor({state:'detached'})
 await compareExtract.press('Space')
 await list.locator('.lg-extracted .lg-passage-records').first().waitFor({state:'detached'})
 const openMatch=list.getByRole('button',{name:'Open Main · Plots'})
 await openMatch.press('Enter')
 await list.getByText('已审 · 渡口变动',{exact:true}).waitFor()
 await list.getByRole('button',{name:'Back to 渡口事件 10'}).press('Space')
 await openMatch.waitFor()
 assert.equal(await openMatch.evaluate(el=>el===document.activeElement),true)
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 const refs=list.getByRole('button',{name:'10 direct references'})
 await refs.press('Enter')
 await list.getByText('1–8 of 10').waitFor()
 await list.getByText('Changed · 1 link only · 1 source + link',{exact:true}).waitFor()
 await nextRecords.click()
 await list.getByText('9–10 of 10').waitFor()
 await list.getByLabel('Source status').selectOption('linked')
 await list.getByText('1–2 of 2',{exact:true}).waitFor()
 assert.equal(await list.locator('.lg-extracted>summary [lang=zh-CN]').count(),2)
 const changedRef=list.locator('.lg-extracted').first()
 await changedRef.locator(':scope>summary').press('Enter')
 await changedRef.getByText('所选条目的旧版',{exact:true}).waitFor()
 assert.doesNotMatch(await changedRef.innerText(),/event-10/)
 assert.match(await changedRef.innerText(),/林澈/)
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 10').waitFor()
 for(const width of [375,210,940]){
   await resize(width)
   assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'direct reference header overflow at '+width)
 }
 await list.getByRole('button',{name:'Back to 渡口事件 10'}).press('Space')
 await list.getByText('1–1 of 1',{exact:true}).waitFor()
 await refs.waitFor()
 assert.equal(await refs.evaluate(el=>el===document.activeElement),true)
 assert.equal(await list.getByLabel('Source chapter').inputValue(),'62')
 await list.getByLabel('Source chapter').selectOption('')
 await list.getByText(/Source version changed/).waitFor()
 assert.equal(await list.getByLabel('Record type').locator('option[value=event]').textContent(),'Event · 411')
 if(!await mainIds.evaluate(el=>el.parentElement.open))await mainIds.press('Enter')
 const sameIds=list.getByRole('button',{name:'Plots · Same ID · 1'})
 await sameIds.press('Space')
 await list.getByText('1–1 of 1',{exact:true}).waitFor()
 await list.getByText('渡口事件 10',{exact:true}).waitFor()
 assert.equal(await list.getByLabel('Record type').locator('option[value=event]').textContent(),'Event')
 assert.equal(await sameIds.evaluate(el=>el===document.activeElement),true)
 await sameIds.press('Enter')
 await list.getByText('1–8 of 411',{exact:true}).waitFor()
 assert.equal(await mainIds.evaluate(el=>el.parentElement.open),true)
 assert.equal(await sameIds.evaluate(el=>el===document.activeElement),true)
 const jump=list.getByRole('spinbutton',{name:'Record page'})
 assert.equal(await jump.inputValue(),'1')
 const recordRequests=recordReads
 await jump.fill('53')
 await jump.press('Enter')
 assert.equal(await jump.evaluate(n=>n.validity.rangeOverflow),true)
 assert.equal(recordReads,recordRequests)
 await jump.press('Escape')
 assert.equal(await jump.inputValue(),'1')
 await jump.fill('52')
 await jump.press('Enter')
 await list.getByText('409–411 of 411').waitFor()
 assert.equal(await nextRecords.isDisabled(),true)
 assert.equal(await jump.inputValue(),'52')
 assert.equal(await jump.evaluate(el=>el===document.activeElement),true)
 await list.getByRole('button',{name:'Previous records'}).press('Space')
 await list.getByText('401–408 of 411').waitFor()
 assert.equal(await jump.inputValue(),'51')
 for(const width of [375,210,940]){
   await resize(width)
   assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'record pager overflow at '+width)
   const tops=await list.locator('.lg-record-pager button,.lg-record-pager input')
     .evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top))
   assert.ok(Math.max(...tops)-Math.min(...tops)<2,'paging controls wrap at '+width)
 }
 await jump.fill('1')
 await list.getByRole('button',{name:'Go to record page'}).click()
 await list.getByText('1–8 of 411',{exact:true}).waitFor()
 const changedExtraction=list.getByLabel('Source status')
 await changedExtraction.selectOption('changed')
 await list.getByText('1–1 of 1',{exact:true}).waitFor()
 assert.equal(await jump.count(),0)
 assert.equal(await list.getByLabel('Record type').locator('option[value=event]').textContent(),'Event')
 const changedRow=list.locator('.lg-extracted')
 await changedRow.locator(':scope>summary').press('Enter')
 await changedRow.getByText('Source changed · Ch. 52 · Former para. 3',{exact:true}).press('Space')
 await changedRow.getByText('Same text at para. 4.',{exact:true}).waitFor()
 for(const width of [375,210,940]){
   await resize(width)
   assert.ok(await changedRow.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'revised extraction overflow at '+width)
 }
 await changedExtraction.selectOption('unavailable')
 await list.getByText('No extracted records match these filters.').waitFor()
 await list.getByRole('button',{name:'Clear filters'}).click()
 await list.getByText('1–8 of 411').waitFor()
 assert.equal(await changedExtraction.inputValue(),'')
 await list.getByLabel('Record type').selectOption('event')
 await list.getByLabel('Approval').selectOption('confirmed')
 await list.getByText('No extracted records match these filters.').waitFor()
 const clearFilters=list.getByRole('button',{name:'Clear filters'})
 assert.ok(await clearFilters.evaluate(e=>getComputedStyle(e).fontSize===getComputedStyle(e.parentElement).fontSize))
 await clearFilters.click()
 await list.getByText('1–8 of 411').waitFor()
 assert.equal(await list.getByLabel('Approval').inputValue(),'')
 assert.equal(await list.getByLabel('Record type').inputValue(),'')
 assert.equal(await clearFilters.count(),0)
 await records.getByRole('button',{name:'Candidate 411'}).click()
 await list.getByText('1–8 of 411').waitFor()
 const queryBox=list.getByRole('searchbox')
 const oldSummary=list.locator('.lg-extracted summary').first()
 await oldSummary.scrollIntoViewIfNeeded()
 await queryBox.dispatchEvent('compositionstart')
 await queryBox.fill('渡口shi')
 assert.ok(await oldSummary.evaluate(s=>{
   s.focus({preventScroll:true})
   return s.closest('[inert]')&&document.activeElement!==s
 }),'old results must not accept input while selecting IME characters')
 await queryBox.press('Enter')
 await page.waitForTimeout(360)
 assert.ok(!searched.includes('渡口shi'))
 await oldSummary.scrollIntoViewIfNeeded()
 const clickSummary=async()=>{
   const box=await oldSummary.boundingBox()
   await page.mouse.click(box.x+box.width/2,box.y+box.height/2)
 }
 await clickSummary()
 assert.equal(await oldSummary.evaluate(s=>s.parentElement.open),false)
 await queryBox.fill('渡口事件 410')
 await queryBox.dispatchEvent('compositionend')
 await list.getByText('1–1 of 1').waitFor()
 await list.getByText('渡口事件 410',{exact:true}).waitFor()
 assert.equal(chapterReads,readBeforeFilters)
 assert.equal(scans,scanCount)
 assert.equal(searched.filter(q=>q==='渡口事件 410').length,1)
 assert.equal(await list.locator('.lg-extracted').count(),1)
 assert.equal(await oldSummary.evaluate(s=>!!s.closest('[inert]')),false)
 await oldSummary.scrollIntoViewIfNeeded()
 await clickSummary()
 assert.equal(await oldSummary.evaluate(s=>s.parentElement.open),true)
 await list.getByRole('button',{name:/^Main ·/}).click()
 await list.getByText('No reviewed entries match these filters.').waitFor()
 assert.equal(await queryBox.inputValue(),'渡口事件 410')
 await list.getByText('All terms must match one entry.').waitFor()
 assert.equal(await retired.count(),1)
 await list.getByLabel('Section',{exact:true}).selectOption('plot')
 assert.equal(await retired.count(),0)
 await list.getByRole('button',{name:/^Extracted ·/}).click()
 assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'plot')
 await list.getByLabel('Section',{exact:true}).selectOption('')
 await list.getByText('渡口事件 410',{exact:true}).waitFor()
 assert.equal(await queryBox.inputValue(),'渡口事件 410')
 assert.equal(await list.getByLabel('Approval').inputValue(),'')
 const fieldsScope=list.getByRole('checkbox',{name:'Include fields and linked names'})
 assert.equal(await fieldsScope.isChecked(),false)
 await fieldsScope.press('Space')
 await list.getByText(/Field match/).first().waitFor()
 assert.equal(await fieldsScope.isChecked(),true)
 await fieldsScope.uncheck()
 await list.getByText(/Field match/).first().waitFor({state:'detached'})
 await queryBox.fill('故意延迟')
 await queryBox.press('Enter')
 await list.getByText('Reading records…').waitFor()
 for(let i=0;i<80&&!releaseSearch;i++)await page.waitForTimeout(10)
 assert.equal(typeof releaseSearch,'function')
 const breakdown=records.getByRole('region',{name:'Record Breakdown'})
 const profiles=breakdown.getByRole('button',{name:'Characters · 2 profiles, 10 Main entries'})
 await profiles.click()
 releaseSearch()
 await list.locator('.lg-main-fields').first().waitFor()
 assert.equal(await queryBox.inputValue(),'')
 assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'people')
 assert.equal(await list.locator('.lg-extracted').count(),0)
 await list.getByRole('button',{name:'Clear filters'}).click()
 const study=records.getByRole('group',{name:'Character Study',exact:true})
 const checkSources=study.getByRole('button',{name:'Check sources',exact:true})
 await checkSources.waitFor()
 assert.equal(studyReads,0,'study sources are queried on demand')
 await checkSources.click()
 await study.getByRole('alert').waitFor()
 await checkSources.click()
 await study.locator('dd').first().getByText('2',{exact:true}).waitFor()
 assert.deepEqual(await study.locator('dd').allInnerTexts(),['2','3'])
 assert.equal(studyReads,2)
 await checkSources.click()
 await study.getByText('Checking sources…').waitFor()
 const beforeSwitch=chapterReads
 await picker.selectOption(books[3].path)
 await chapterPlot.getByRole('alert').getByText('Chapter data unavailable.').waitFor()
 assert.equal(await study.count(),0)
 assert.equal(typeof releaseStudy,'function')
 releaseStudy()
 await folder.getByText('256 B',{exact:true}).first().waitFor()
 await picker.selectOption(books[2].path)
 await chapterPlot.getByText('No chapters in this book yet.').waitFor()
 assert.equal(await chapterPlot.locator('.lg-chapter-gaps').count(),0)
 await picker.selectOption(books[1].path)
 await bars.first().waitFor()
 assert.equal(await bars.count(),1)
 assert.equal(await chapterPlot.locator('.lg-book-y').innerText(),'0')
 assert.match(await chapterPlot.locator('.lg-book-stats').innerText(),/Avg. with text\s+—/)
 assert.equal(await hidden.count(),0)
 assert.equal(await picker.locator('option:checked').innerText(),books[1].name+' (archived)')
 assert.equal(await folder.locator('li').count(),1)
 assert.equal(chapterReads,beforeSwitch+3)
 assert.equal(await checkSources.count(),0)
 assert.deepEqual(await study.locator('dd').allInnerTexts(),['0','0'])
 assert.equal(studyReads,3)
 await list.getByText('No reviewed entries yet.').waitFor()
 assert.equal(await list.getByRole('searchbox').count(),0)
 assert.equal(await list.getByText('渡口事件 410',{exact:true}).count(),0)
 await checkHeaderRules(10)
 await resize(280)
 assert.equal(scans,scanCount)
 assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 // The same book can have a valid removal, a stale judgment with the same
 // local key, and another skill that retains one independently cited member.
 {
  const saved=sampleMain.slice(0,7)
  books[0].groups.push({module:'core@2.state',facet:'knowledge',section:'people',count:3})
  await refreshButton.click()
  const skill={id:'lin',section:'people',module:'core@2.ability',facet:'skill',title:'林澈',key:'fire',
    revision:3,chapters:[50,62],tags:[],freshness:'current',structured:{name:'引火',level:'熟练',limit:null},
    skillProof:{freshness:'current',fields:{name:[1],level:[13],limit:[13]},
      fieldPositions:{level:[{chapter:13,paragraph:5}]},
      previousSkill:{limit:{revision:2,value:'不可隔墙。',chapters:[12],updatedChapters:[13],
        sourcePositions:[{chapter:12,paragraph:16}],updatedSourcePositions:[{chapter:13,paragraph:5}],
        earlier:[{revision:1,value:'必须借助灯芯。',chapters:[1],updatedChapters:[12],
          sourcePositions:[{chapter:1,paragraph:4}],updatedSourcePositions:[{chapter:12,paragraph:16}]}]}}}}
  sampleMain[0]=skill
  sampleMain[1]={id:'chen',section:'people',title:'陈舟',module:'core@2.state',facet:'knowledge',key:'fire',revision:1,
    chapters:[62],tags:[],freshness:'stale',targetAmbiguous:true,reviewLocations:[{chapter:13,paragraph:24,sameText:false,matchingParagraph:25}],
    structured:{target:'灯',topic:'灯的亮灭',conclusion:'灯已经灭了。',method:'亲见',stance:'相信'}}
  sampleMain[2]={...skill,key:'tide',freshness:'stale',structured:{name:'听潮',level:'精通',uses:['分辨暗礁','预判潮汐']},
    skillProof:{freshness:'stale',fields:{name:[1],level:[],uses:[]},fieldPositions:{name:[{chapter:1,paragraph:1}]},
      usePositions:[{label:'预判潮汐',positions:[{chapter:3,paragraph:6}]}]}}
  sampleMain[3]={...sampleMain[1],key:'traveler',revision:2,changedAtRevision:2,freshness:'current',targetAmbiguous:true,
    structured:{target:'江野',topic:'江野离岸的条件',conclusion:'江野只要未登船就不会离岸。',method:'转述',stance:'相信'},
    sourcePositions:[{chapter:13,scene:2,sceneParagraph:3}],
    beliefProof:{freshness:'current',sourcePositions:[{chapter:13,scene:2,sceneParagraph:3}],
      basisHistory:{inferred:[{chapter:13,scene:2,sceneParagraph:1}],reported:{chapter:13,scene:2,sceneParagraph:3}},
      previousBelief:{revision:1,chapters:[1],sourcePositions:[{chapter:1,paragraph:9}],method:'推断',stance:'怀疑',conclusion:'江野可能仍未过海。'}}}
  sampleMain[4]={...saved[1],sourcePositions:[{chapter:13,paragraph:1},{chapter:13,paragraph:7}]}
  sampleMain[6]={...sampleMain[3],key:'late',changedAtRevision:1,targetAmbiguous:false,
    structured:{target:'江野',topic:'是否带走信件',method:'亲见',stance:'相信',conclusion:'江野已取信。'},
    beliefProof:{freshness:'current',reviewPending:true,
      lastCheck:{interrupted:true,through:20,matched:6,prior:1,checked:2,review:2,pending:1,missing:3,openNew:1,contested:1,openPrior:1,
        findingPositions:[{chapter:13,paragraph:7,count:1,methodDifferences:1}],pendingChapters:[15],missingChapters:[17,18,20]}}}
  sampleMain[5]={...saved[1],section:'world',id:'delay',title:'开航间隔',revision:3,value:'旧间隔为十天。',freshness:'stale'}
  sampleMain[5].reviewLocations=[{chapter:7,paragraph:36,sameText:false},{chapter:7,paragraph:38,sameText:true},{chapter:7,paragraph:44,sameText:false,repeatedText:true}]
  await resize(375)
  await picker.selectOption(books[0].path)
  await list.getByText('旧记录已撤下',{exact:true}).waitFor()
  const reviewed=list.locator('.lg-main-fields')
  const rows=(await reviewed.allInnerTexts()).join('\n')
  assert.match(rows,/引火\s+Ch\. 1\s+掌握程度\s+熟练\s+Ch\. 13/)
  assert.match(rows,/听潮\s+Ch\. 1\s*· Para\. 1\s+掌握程度\s+待复核/)
  const intact=reviewed.getByText('Verified sources only',{exact:true})
  const valid=intact.locator('..')
  assert.equal(verifiedReads,0)
  await intact.press('Enter')
  await valid.locator('blockquote').waitFor()
  assert.match(await valid.innerText(),/预判潮汐 · 第 3 章 · 第 6 段/)
  assert.ok(await valid.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await intact.press('Space')
  await valid.locator('blockquote').waitFor({state:'detached'})
  await intact.press('Enter')
  await valid.getByText('Refresh to locate these sources.',{exact:true}).waitFor()
  assert.doesNotMatch(await valid.innerText(),/暗礁|听潮可知/)
  await intact.press('Space')
  assert.equal(verifiedReads,2)
  assert.match(rows,/用途 1\s+待复核\s+用途 2\s+预判潮汐\s+Ch\. 3\s*· Para\. 6/)
  assert.doesNotMatch(await reviewed.allTextContents().then(parts=>parts.join('')),/分辨暗礁/)
  assert.match(rows,/认知 · 待复核\s+灯（同名待辨）的亮灭/)
  assert.doesNotMatch(rows,/灯 · 灯|灯（同名待辨） · 灯/)
  for(const [name,group] of [['Source changed · Ch. 13 · Former para. 24',false],['Source changed · 3 prior passages',true]]){
    const opener=reviewed.getByText(name,{exact:true})
    const parent=opener.locator('..')
    await opener.press('Enter')
    const note=parent.getByText(group?/No exact paragraph match/:/Same text at para\. 25/)
    await note.waitFor()
    if(group){
      assert.match(await parent.innerText(),/Former para\. 38.*Same text here/)
      assert.match(await parent.innerText(),/Former para\. 44.*Repeated paragraph/)
    }
    assert.ok(await parent.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await opener.press('Space')
    await note.waitFor({state:'detached'})
  }
  assert.match(rows,/认知 · 待核\s+江野 · 是否带走信件/)
  assert.deepEqual(await reviewed.locator('.lg-belief-edition').allTextContents(),['本版更新'])
  const check=list.locator('summary').filter({hasText:'上次核对 · 江野 · 已中断 · 2 条待核'})
  const disclosure=check.locator('..')
  await check.press('Enter')
  await disclosure.getByText('另有 3 章无可读正文').waitFor()
  assert.match(await disclosure.innerText(),/命中 6 章，此前已核 1 章\s+本轮核完 2 章 · 同批待核 2 章 · 未核对 1 章\s+发现待核 1 条 · 旧项待核 1 条\s+其中 1 条发现仍有独审分歧/)
  assert.match(await disclosure.innerText(),/补提或复审中断/)
  assert.match(await disclosure.innerText(),/第 13 章第 7 段/)
  assert.match(await disclosure.innerText(),/获知方式不同 1 条 · 第 13 章第 7 段/)
  assert.match(await disclosure.innerText(),/与当时同段登记的判断和态度一致/)
  assert.match(await disclosure.innerText(),/未核对 · 第 15 章/)
  assert.match(await disclosure.innerText(),/无可读正文 · 第 17、18、20 章/)
  assert.equal(reviewReads,0)
  const compare=disclosure.locator('summary').filter({hasText:'对照同段登记'})
  await compare.press('Enter')
  await disclosure.getByText('未能核对。请重新打开或刷新档案。').waitFor()
  await compare.press('Space')
  await disclosure.getByText('未能核对。请重新打开或刷新档案。').waitFor({state:'detached'})
  await compare.press('Enter')
  await disclosure.getByText('推断 · 后来更新',{exact:true}).waitFor()
  assert.equal(reviewReads,2)
  const warning='同一原引 · 获知方式有分歧'
  assert.equal(await disclosure.getByText(warning,{exact:true}).count(),1)
  assert.equal(await disclosure.getByRole('group',{name:'来信',exact:true}).getByText(warning).count(),1)
  const sameQuote=disclosure.getByText('「信封在桌上。」',{exact:true})
  assert.equal(await sameQuote.count(),0)
  const ref=disclosure.getByText('第 13 章 · 第 7 段 · 已审 v1 · 原引',{exact:true})
  await ref.press('Space')
  await sameQuote.waitFor()
  assert.equal(await sameQuote.count(),1)
  await ref.press('Enter')
  await sameQuote.waitFor({state:'detached'})
  assert.equal(await disclosure.getByText('推断 · 后来撤下',{exact:true}).count(),1)
  const change=disclosure.getByText('更新依据 · v2',{exact:true})
  const retirement=disclosure.getByText('撤下依据 · v2',{exact:true})
  const newQuote=disclosure.getByText('「那封信还在原处。」',{exact:true})
  assert.equal(evidenceReads,0)
  assert.equal(await newQuote.count(),0)
  await change.press('Enter')
  await disclosure.getByText('变更依据已失效或无法核实，请刷新档案。').waitFor()
  await change.press('Space')
  await disclosure.getByText('变更依据已失效或无法核实，请刷新档案。').waitFor({state:'detached'})
  await change.press('Space')
  await newQuote.waitFor()
  await disclosure.getByText('信件并未送达。',{exact:true}).waitFor()
  await disclosure.getByText('第 14 章 · 第 1 场 · 第 3 段',{exact:true}).waitFor()
  const lead=disclosure.getByText('较早线索待核 · 第 14 章 · 场景 1 · 第 1 段',{exact:true})
  const note=disclosure.getByText(/首次获知的时间和途径尚不确定/)
  assert.equal(await note.count(),0)
  await lead.press('Enter')
  await note.waitFor()
  assert.equal(await disclosure.getByText(/转述依据 · 第 14 章/).count(),0)
  assert.equal(await disclosure.getByText('第 14 章 · 第 1 场 · 第 3 段',{exact:true}).count(),1)
  await lead.press('Space')
  await note.waitFor({state:'detached'})
  assert.equal(evidenceReads,2)
  const gone=disclosure.getByText('「船并未靠岸。」',{exact:true})
  assert.equal(await gone.count(),0)
  await retirement.press('Enter')
  await gone.waitFor()
  assert.equal(evidenceReads,3)
  assert.equal(await newQuote.count(),1)
  await change.press('Space')
  await newQuote.waitFor({state:'detached'})
  assert.equal(await gone.count(),1)
  assert.ok(await disclosure.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await check.press('Space')
  await disclosure.getByText('推断 · 后来更新',{exact:true}).waitFor({state:'detached'})
  await disclosure.getByText('另有 3 章无可读正文').waitFor({state:'detached'})
  await gone.waitFor({state:'detached'})
  assert.doesNotMatch(await disclosure.textContent(),/第 13 章第 7 段|第 17、18、20 章/)
  assert.doesNotMatch(rows,/灯已经灭了|精通|必须借助灯芯|江野可能仍未过海/)
  assert.match(rows,/江野（同名待辨）/)
  assert.match(rows,/Ch\. 13\s*· Scene 2 · Para\. 3/)
  assert.doesNotMatch(await list.textContent(),/江野可能仍未过海/)
  assert.doesNotMatch(await list.textContent(),/必须借助灯芯|旧间隔为十天/)
  assert.ok(rows.includes(saved[1].value))
  assert.doesNotMatch(await list.textContent(),/江野已取信/)
  const pendingValue=reviewed.locator('summary').filter({hasText:'独审待核'})
  await pendingValue.click()
  await list.getByText('江野已取信。',{exact:true}).waitFor()
  await pendingValue.click()
  await list.getByText('江野已取信。',{exact:true}).waitFor({state:'detached'})
  const previousSummary=reviewed.locator('summary').filter({hasText:'Previous summary · v3'})
  await previousSummary.focus()
  await previousSummary.press('Enter')
  await list.getByText('旧间隔为十天。',{exact:true}).waitFor()
  await previousSummary.press('Space')
  await list.getByText('旧间隔为十天。',{exact:true}).waitFor({state:'detached'})
  const older=reviewed.locator('summary').filter({hasText:'原限制 · 已审 v1 → v2'})
  assert.doesNotMatch(await list.textContent(),/必须借助灯芯|不可隔墙/)
  await older.press('Enter')
  const before=reviewed.locator('details[open]')
  await before.getByText('必须借助灯芯。',{exact:true}).waitFor()
  assert.match(await before.innerText(),/必须借助灯芯。\s*原依据 Ch\. 1\s*· Para\. 4\s*修订依据 Ch\. 12\s*· Para\. 16/)
  // A paragraph number must not wrap onto a line of its own at phone width.
  const lines=await before.locator('.lg-record-location').evaluateAll(nodes=>nodes.map(n=>{
    const parts=[...n.querySelectorAll('small')].map(el=>el.getBoundingClientRect())
    return parts.length===2&&Math.abs(parts[0].top-parts[1].top)<4&&parts[1].height<24
  }))
  assert.deepEqual(lines,[true,true])
  await older.press('Space')
  await list.getByText('必须借助灯芯。',{exact:true}).waitFor({state:'detached'})
  await reviewed.locator('summary').filter({hasText:'原限制 · 已审 v2 → v3'}).click()
  await before.getByText('不可隔墙。',{exact:true}).waitFor()
  assert.match(await before.innerText(),/不可隔墙。\s*原依据 Ch\. 12\s*· Para\. 16\s*撤下依据 Ch\. 13\s*· Para\. 5/)
  const indexTitle=reviewed.locator('summary').filter({hasText:'登记题名'})
  assert.match(rows,/相信「江野只要未登船就不会离岸。」/)
  assert.doesNotMatch(await list.textContent(),/江野离岸的条件/)
  await indexTitle.press('Enter')
  const indexBody=indexTitle.locator('..')
  await indexBody.getByText('江野离岸的条件',{exact:true}).waitFor()
  assert.ok(await indexBody.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await indexTitle.press('Space')
  await list.getByText('江野离岸的条件',{exact:true}).waitFor({state:'detached'})
  const basis=reviewed.locator('summary').filter({hasText:'获知经过 · 推断 → 转述'})
  await basis.press('Enter')
  await list.getByText('先有推断 · 第 13 章 · 场景 2 · 第 1 段',{exact:true}).waitFor()
  await list.getByText('听到转述 · 第 13 章 · 场景 2 · 第 3 段',{exact:true}).waitFor()
  assert.ok(await basis.evaluate(el=>el.parentElement.scrollWidth<=el.parentElement.clientWidth+1))
  await basis.press('Space')
  await list.getByText('先有推断 · 第 13 章 · 场景 2 · 第 1 段',{exact:true}).waitFor({state:'detached'})
  await reviewed.locator('summary').filter({hasText:'上次判断 · 已审 v1'}).click()
  await list.getByText('江野可能仍未过海。',{exact:true}).waitFor()
  assert.match(await list.innerText(),/怀疑「江野可能仍未过海。」/)
  assert.match(await list.innerText(),/Ch\. 1\s*· Para\. 9/)
  await reviewed.locator('summary').filter({hasText:'2 passages'}).click()
  await list.getByText('Ch. 13 · Para. 7',{exact:true}).waitFor()
  const filterGrid=list.locator('.lg-record-filters')
  await filterGrid.evaluate(el=>{
    const nodes=[...el.children],search=nodes[0]
    if(nodes.length===5&&el.clientWidth<372&&Math.abs(search.clientWidth-el.clientWidth)>4)
      throw Error('Unbalanced search control on narrow records')
  })
  const sourceState=list.getByLabel('Source status')
  await sourceState.selectOption('stale')
  await list.getByText('1–3 of 3',{exact:true}).waitFor()
  assert.match(await list.innerText(),/灯（同名待辨）的亮灭/)
  assert.doesNotMatch(await list.innerText(),/独审待核|来源未知|取信|上次判断|旧间隔为十天/)
  await sourceState.selectOption('current')
  await list.getByText('独审待核 · 查看已登记值',{exact:true}).waitFor()
  assert.doesNotMatch(await list.innerText(),/Source changed|灯的亮灭/)
  await list.getByRole('button',{name:'Clear filters'}).click()
  assert.equal(await sourceState.inputValue(),'')
  await list.getByText('Previous summary · v3',{exact:true}).waitFor()
  assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  const statusSection=records.getByRole('region',{name:'Book Status',exact:true})
  await statusSection.getByText('Open manuscript issues',{exact:true}).waitFor()
  const shortcut=statusSection.getByRole('button',{name:'Belief checks, view 3 beliefs',exact:true})
  await shortcut.press('Enter')
  await list.getByText('1–3 of 3',{exact:true}).waitFor()
  assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'people')
  assert.equal(await list.getByLabel('Module',{exact:true}).inputValue(),'core@2.state')
  assert.equal(await list.getByLabel('Category',{exact:true}).inputValue(),'knowledge')
  await check.waitFor()
  assert.equal(await list.getByText(/No linked review alerts/).count(),0)
  await list.getByLabel('Source status').selectOption('stale')
  await list.getByText('1–1 of 1',{exact:true}).waitFor()
  assert.equal(await list.getByText(/No linked review alerts/).count(),0)
  sampleMain[0]={...skill,skillProof:{...skill.skillProof,reviewPending:true}}
  await list.getByRole('button',{name:'Clear filters'}).click()
  const heldSkill=list.getByText('独审待核 · 查看已登记技能',{exact:true})
  await heldSkill.waitFor()
  assert.doesNotMatch(await list.innerText(),/熟练/)
  await heldSkill.press('Enter')
  await list.getByText('熟练',{exact:true}).waitFor()
  sampleMain[0]=skill
  const prior=sampleMain[6]
  sampleMain[6]={...prior,beliefProof:{freshness:'current'}}
  await shortcut.click()
  await list.getByText(/No linked review alerts on this page/).waitFor()
  await list.getByText('沿用 v1',{exact:true}).waitFor()
  assert.equal(await check.count(),0)
  assert.ok(await list.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
  sampleMain[6]=prior
  // A position lookup must not fetch text, and a stale position cannot
  // silently attach the new words to a previous namesake.
  const traveler=sampleMain[3]
  sampleMain[3]={...traveler,id:'traveler-review'}
  await list.getByLabel('Source status').selectOption('current')
  const notice=list.getByText('江野 · 同名待辨',{exact:true})
  await notice.press('Enter')
  const sameName=notice.locator('..')
  const openQuotes=sameName.getByText('对照提取原引',{exact:true})
  await openQuotes.waitFor()
  assert.equal(nameReads,0)
  await openQuotes.press('Enter')
  await sameName.getByRole('alert').waitFor()
  assert.equal(await sameName.locator('blockquote').count(),0)
  await sameName.getByRole('button',{name:'重新核对'}).click()
  await openQuotes.waitFor()
  await openQuotes.press('Enter')
  await sameName.getByText(/条含“江野”/).waitFor()
  assert.equal(nameReads,2)
  assert.equal(await sameName.locator('blockquote').count(),2)
  assert.match(await sameName.innerText(),/敲门/)
  assert.match(await sameName.innerText(),/上下文/)
  assert.ok(await sameName.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
  await notice.press('Enter')
  await sameName.locator('blockquote').first().waitFor({state:'detached'})
  sampleMain[3]=traveler
  // Select a past chapter. Its evidence must be available without opening
  // either the complete extraction or the later change in belief.
  const first=sampleRecords[0]
  sampleRecords[0]={id:'belief',revision:'v-belief',type:'knowledge',section:'people',approval:'candidate',
    chapters:[62,63],citationCount:2,canComparePassages:true,title:'船夫的去向',summary:'后来她遇见船夫。',
    attributes:[{id:'holder',linked:true,values:['林澈'],linkStates:['candidate']}]}
  await list.getByRole('button',{name:/^Extracted ·/}).click()
  assert.equal(await list.getByLabel('Section',{exact:true}).inputValue(),'people')
  // The static chart above assigns all extracted links to Plots. The
  // temporary belief replaces a row, not the plotted chapter totals.
  await list.getByLabel('Section',{exact:true}).selectOption('')
  await list.getByLabel('Source status').selectOption('shared')
  await list.getByText('1–1 of 1',{exact:true}).waitFor()
  await list.getByLabel('Source chapter').selectOption('62')
  const belief=list.locator('.lg-extracted').filter({hasText:'船夫的去向'})
  await belief.locator(':scope > summary').press('Enter')
  await belief.getByText(/^Compare character sources/).press('Enter')
  await belief.getByText('他还在岛上。',{exact:false}).waitFor()
  assert.doesNotMatch(await belief.innerText(),/他在渡口|后来她遇见/)
  const single=belief.getByText('Cited text · Ch. 13',{exact:true})
  assert.equal(scopedReads,0)
  await single.press('Enter')
  await belief.getByRole('alert').waitFor()
  assert.equal(scopedReads,1,await belief.innerText())
  assert.equal(await belief.locator('blockquote').count(),0)
  // A fast close/open can be combined into one native toggle event.
  // Check after that event, not merely when the old alert becomes hidden.
  await single.evaluate(summary=>new Promise(resolve=>{
    summary.parentElement.addEventListener('toggle',()=>resolve(),{once:true})
    summary.click()
    summary.click()
  }))
  await belief.locator('blockquote').waitFor({timeout:3200})
  assert.equal(scopedReads,2,await belief.innerText())
  assert.equal(await belief.locator('blockquote').count(),1,await belief.innerText())
  assert.match(await belief.innerText(),/有人说他还没走/)
  await single.press('Space')
  await belief.locator('blockquote').waitFor({state:'detached'})
  await single.press('Enter')
  await belief.locator('blockquote').waitFor()
  assert.equal(scopedReads,3)
  await belief.getByText(/Other chapters · 1 paragraph/).press('Enter')
  await belief.getByText(/他在渡口/).waitFor()
  assert.doesNotMatch(await belief.innerText(),/后来她遇见/)
  await belief.getByText(/Full record .*Includes later chapters/).press('Enter')
  await belief.getByText('后来她遇见船夫。',{exact:true}).waitFor()
  assert.ok(await list.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
  sampleRecords[0]=first
  books[0].groups.pop()
  await picker.selectOption(books[1].path)
  await list.getByText('No reviewed entries yet.').waitFor()
  assert.equal(await list.getByText('必须借助灯芯。').count(),0)
  assert.equal(await shortcut.count(),0)
  Object.assign(sampleMain,saved)
 }
 // A large gap list uses a bounded page of shortcuts. The chart retains
 // the manuscript numbering, even when a zero-word slot is far off screen.
 {
  const saved=sampleChapters.slice()
  const people=books[0].subjects.find(s=>s.section==='people')
  people.count=1
  await picker.selectOption(books[0].path)
  await refreshButton.click()
  await breakdown.getByRole('button',{name:'Characters · 1 profile, 10 Main entries'}).waitFor()
  people.count=2
  for(const i of [4,7,10,11,15,17,22,24])sampleChapters[i]={...sampleChapters[i],words:0}
  for(const i of [2,4,5,8,9])sampleChapters[i]={...sampleChapters[i],records:0}
  await picker.selectOption(books[1].path)
  await bars.first().waitFor()
  await picker.selectOption(books[0].path)
  const gaps=chapterPlot.getByRole('group',{name:'0 words by chapter'})
  const more=gaps.getByRole('button',{name:'Later chapters · 0 words'})
  const earlier=gaps.getByRole('button',{name:'Earlier chapters · 0 words'})
  await more.waitFor()
  assert.equal(await earlier.isDisabled(),true)
  assert.equal(await gaps.getByRole('button').count(),7)
  await more.click()
  assert.equal(await range.inputValue(),'12')
  assert.equal(await more.isDisabled(),true)
  await gaps.getByRole('button',{name:'Go to chapter 25, 0 words'}).click()
  assert.equal(await range.inputValue(),'24')
  assert.equal(await bars.first().getAttribute('aria-pressed'),'true')
  await resize(210)
  assert.ok(await chapterPlot.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  await earlier.click()
  assert.equal(await range.inputValue(),'0')
  await chapterPlot.getByRole('button',{name:'Extracted',exact:true}).click()
  const noExtracts=byRecord.getByRole('group',{name:'Text, no extraction link by chapter'})
  assert.deepEqual(await noExtracts.getByRole('button').allTextContents(),['6','9','10'])
  await noExtracts.getByRole('button',{name:'Go to chapter 9, Text, no extraction link'}).press('Enter')
  assert.match(await byRecord.locator('.lg-book-selected').innerText(),/第9章 潮声\s+0 linked records/)
  assert.ok(await byRecord.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  await byRecord.getByRole('button',{name:'Words',exact:true}).click()
  // The old menu can disappear before the new book's chapter data arrives.
  let release
  holdChapters=new Promise(resolve=>{release=resolve})
  await picker.selectOption(books[1].path)
  await chapterPlot.getByText('Reading chapters…',{exact:true}).waitFor()
  assert.equal(await more.count(),0)
  assert.equal(await bars.count(),0)
  release()
  holdChapters=null
  await bars.first().waitFor()
  assert.equal(await bars.count(),1)
  Object.assign(sampleChapters,saved)
 }
  // One viewer per selected book. The same version on reconnect is a no-op.
  const previous=[chapterReads,recordReads,scans]
  assert.equal(await picker.inputValue(),books[1].path)
  assert.deepEqual(await page.evaluate(()=>window.bookStreams.filter(s=>!s.signal.aborted).map(s=>s.path)),[books[1].path])
  await page.evaluate(()=>window.bookStreams.at(-1).send('initial'))
  await page.waitForTimeout(80)
  assert.deepEqual([chapterReads,recordReads,scans],previous)
  liveUsage={main:1,records:2,groups:[],extracted:[],subjects:[{section:'world',count:1}]}
  await page.evaluate(()=>window.bookStreams.at(-1).send('main-2'))
  await metricValue('Main Entries').filter({hasText:/^12$/}).waitFor()
  await metricValue('Extracted Records').filter({hasText:/^413$/}).waitFor()
  assert.equal(await metricValue('Environment').textContent(),'1')
  await list.getByText('Main · 1',{exact:true}).waitFor()
  await list.getByText('Extracted · 2',{exact:true}).waitFor()
  assert.equal(chapterReads,previous[0]+1)
  assert.equal(recordReads,previous[1]+1)
  assert.equal(scans,previous[2],'an edit to a single book does not scan storage')
  liveUsage=undefined
 plotAvailable=false
 shelf=[books[1],{path:'/bad',name:'暂时无法读取的作品',error:'文件不可读'}]
 await refreshButton.click()
 await space.getByText('Incomplete measurement · 暂时无法读取的作品').waitFor()
 await metricValue('Active Books').filter({hasText:/^0$/}).waitFor()
 assert.equal(await metricValue('Archived Books').textContent(),'1')
 unmeasuredPath=books[1].path
 await refreshButton.click()
 await folder.getByText('Storage measurement unavailable for this book.').waitFor()
 assert.equal(await folder.locator('.lg-book-size').count(),0)
 assert.equal(await bars.count(),1)
 shelf=[];await refreshButton.click();await space.getByText('No registered books to measure.').waitFor()
 await records.getByText('No readable books on the bookshelf.').waitFor()
 assert.equal(await picker.count(),0)
 assert.equal(await chapterPlot.count(),0)
 await page.goto('http://storydata.test/?standalone')
 const fallback=page.locator('main header').filter({has:page.getByRole('heading',{name:'Story Data',exact:true})})
 await fallback.getByRole('button',{name:'Refresh',exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Refresh',exact:true}).count(),1)
 assert.deepEqual(errors,[]);console.log('PASS')
}finally{await browser.close()}

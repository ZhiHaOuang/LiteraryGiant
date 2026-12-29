import {test} from 'node:test'
import assert from 'node:assert/strict'
import {referenceFields} from '../../lg-books/src/story-data/reference-fields.js'
import {comparisonActors,comparisonRows,readingProof,coveredBeliefFields,displayValue,cardIntro,chapterRange,characterRoleView,firstSentence,previousLabel,recordQualifier,evidenceLabel} from '../src/story-fields.js'

test('the proof link is tied to this person, book, edition, chapter range and source revision',()=>{
 const page={book_id:'book',data_revision:'v'}
 const directory={...page,modules:new Map([['holder',['core@2.state']]])}
 const item={id:'thought',revision:'r1',type:'knowledge',freshness:'current',approval:'candidate',related_changed:[],
  evidence:[{},{}],display:{source_chapters:[2,5]},payload:{holder:'holder'}}
 const view=(overrides={},through='5',index=directory)=>readingProof({...item,...overrides},'holder',page,index,through)
 assert.deepEqual(view(),{id:'thought',revision:'r1',citationCount:2,canComparePassages:true})
 for(const change of [{revision:''},{approval:'rejected'},{freshness:'stale'},{related_changed:['person']},
    {payload:{holder:'other'}},{display:{source_chapters:[]}},{evidence:[]},{type:'event'}])
   assert.equal(view(change),undefined)
 assert.equal(view({},'4'),undefined)
 assert.equal(view({},null),undefined)
 assert.equal(view({},'5',{...directory,book_id:'other'}),undefined)
 assert.equal(view({},'5',{...directory,data_revision:'older'}),undefined)
 assert.equal(view({},'',{...directory,modules:new Map()}).canComparePassages,false)
 const ability={type:'state',payload:{subject:'holder'}}
 assert.equal(view(ability,'',{...directory,modules:new Map([['holder',['core@2.ability']]])}).canComparePassages,true)
})

test('the same paragraph follows participant slots, citation order and the displayed book edition',()=>{
 const people=['a','b'].map(id=>({id,kind:'character',name:'林澈'}))
 const page={book_id:'book',data_revision:'v',directory:{a:{title:'林澈'},b:{title:'林澈'}},entities:people}
 const directory={...page,modules:new Map(people.map(({id})=>[id,['core@2.ability']]))}
 const item={id:'meet',type:'event',revision:'r',payload:{actors:['b','a']},approval:'candidate',
  display:{source_chapters:[1,2]},freshness:'current',evidence:[{document_id:5,paragraph:1,quote:'灯灭了。'},{document_id:3,paragraph:2,quote:'灯亮了。'}]}
 const names=comparisonActors(item,page,directory,'2')
 assert.deepEqual(names,['林澈（同名 2）','林澈（同名 1）'])
 assert.equal(comparisonActors(item,page,directory,'1'),undefined)
 assert.equal(comparisonActors({...item,type:'world_rule'},page,directory,'2'),undefined)
 assert.equal(comparisonActors({...item,confirmed_revision:'other'},page,directory,'2'),undefined)
 assert.equal(comparisonActors(item,{...page,directory:{}},directory,'2'),undefined)
 assert.equal(readingProof({...item,type:'state',payload:{subject:'a'}},'a',{...page,timeline:{}},directory,'2'),undefined)
 const point={position:{chapter:1,paragraph:2},offsets:[1],groups:[{slot:0,title:'不应采用',skills:[],beliefs:[]}]}
 const read=(updates={},options={})=>comparisonRows({paragraphs:2,count:2,matches:[{...point,...updates}],...options},
  item,[{id:3},{id:5}],names)
 assert.deepEqual(read()[0].quotes,['灯亮了。'])
 assert.equal(read()[0].actors[0].title,'林澈（同名 2）')
 assert.equal(read({position:{chapter:2,paragraph:2}}),undefined)
 assert.equal(read({offsets:[1,1]}),undefined)
 assert.equal(read({offsets:[0]}),undefined)
 assert.equal(read({groups:[{slot:2}]}),undefined)
 assert.equal(read({},{count:3}),undefined)
})

test('hide only complete claims already visible in the bounded title',()=>{
 const row={type:'knowledge',payload:{proposition:'门开了。',stance:'doubts'}}
 const caption='林澈 · 怀疑「门开了」'
 assert.deepEqual(coveredBeliefFields(row,caption,'4'),['proposition','stance'])
 assert.deepEqual(coveredBeliefFields(row,caption,''),[])
 assert.deepEqual(coveredBeliefFields(row,'林澈 · 否认「门开了」','4'),[])
 const long={...row,payload:{...row.payload,proposition:'甲'.repeat(26)}}
 assert.deepEqual(coveredBeliefFields(long,'怀疑「'+'甲'.repeat(23)+'…」','4'),['stance'])
})

test('declared links only resolve in the active directory and cannot reinterpret prose',()=>{
 const directory={'place:mine':{title:'北山'}}
 const ref=(type,key)=>Object.hasOwn(referenceFields(type),key)
 const options={directory,reference:ref('event','location')}
 assert.deepEqual(displayValue('place:mine',options),{text:'北山',id:'place:mine'})
 assert.deepEqual(displayValue('place:mine',{...options,source:true}),{text:'place:mine'})
 assert.deepEqual(displayValue('place:mine',{directory,reference:ref('event','action')}),{text:'place:mine'})
 for(const [type,key] of [['thread','setup_records'],['thread','actual_payoff'],['analysis','about'],['revelation','about_record'],['event','scene'],['scene','pov'],['knowledge','trigger_event']]){
  const v=displayValue('place:later',{directory,reference:ref(type,key)})
  assert.deepEqual(v,{missing:true,text:'当前范围暂无可查看的记录'})
 }
 assert.equal(displayValue('toString',options).missing,true)
})

test('a character observation follows only named, in-scope updates and event boundaries',async()=>{
 const {observationLinks}=await import('../src/story-fields.js')
 const row={id:'original',type:'knowledge',story_time:{kind:'interval',after_event:'a',before_event:'b'}}
 const directory={original:{type:'knowledge',title:'起初',successors:[
  {id:'missing',approval:'confirmed'},{id:'a',approval:'candidate'},{id:'change',approval:'candidate'},
  {id:'held',approval:'rejected'}]},a:{type:'event',title:'出城'},b:{type:'event',title:'归来'},
  change:{type:'knowledge',title:'确认消息'},held:{type:'knowledge',title:'失效结论'}}
 assert.deepEqual(observationLinks(row,directory),{
  interval:'“出城”之后，“归来”之前',later:[{id:'change',title:'确认消息',status:'候选'}]
 })
 assert.deepEqual(observationLinks(row,{original:directory.original,a:directory.a}),{interval:'',later:[]})
 assert.deepEqual(observationLinks(row,{}),{interval:'',later:[]})
})

test('character evidence labels include all referenced chapters, never a guessed story date',()=>{
 assert.equal(evidenceLabel({source:{chapter:5},source_chapters:[10,10,5]}),'依据 第 5、10 章')
 assert.equal(evidenceLabel({source:{chapter:9}}),'依据 第 9 章')
 assert.equal(evidenceLabel({source:null}),'')
})
const assignment=(prominence='core',scope='arc',approval='candidate')=>({prominence,roles:['protagonist'],approval,scope:{kind:scope,description:'仅前二十章',targets:[]},story_time:{kind:'all'}})
test('stage identities retain their range, roles and candidate status without becoming whole-book rank',()=>{
 const value=characterRoleView({status:'scoped',prominence:'unknown',roles:[],assignments:[assignment()]})
 assert.deepEqual(value,{label:'阶段 · 核心人物',roles:'主角',approval:'候选评级',detail:'候选评级 · 主角',scope:'仅前二十章'})
 assert.equal(characterRoleView({status:'scoped',assignments:[assignment('core','chapter')]}).label,'限定范围 · 核心人物')
 assert.equal(characterRoleView({status:'scoped',assignments:[assignment(),assignment('minor')]}).label,'多范围身份')
 assert.equal(characterRoleView({status:'unrated',assignments:[]}).label,'未评级')
})
test('whole-book approved roles remain distinct from a conflicting candidate or scoped assignment',()=>{
 const role={status:'rated',prominence:'minor',approval:'confirmed',roles:['ally'],assignments:[assignment('minor','book','confirmed'),assignment('core','book'),assignment()]}
 assert.deepEqual(characterRoleView(role),{label:'次要人物',roles:'伙伴',approval:'已确认评级',detail:'已确认评级 · 伙伴',scope:''})
 assert.equal(characterRoleView({...role,status:'conflict'}).label,'评级待核对')
})
test('predecessor labels distinguish knowledge and relationship from physical state',()=>{
 assert.equal(previousLabel('knowledge'),'此前认知')
 assert.equal(previousLabel('relation'),'此前关系')
 assert.equal(previousLabel('state'),'此前状态')
 assert.equal(recordQualifier({type:'knowledge',payload:{topic:'life-status'}}),'认知主题：life-status')
 assert.equal(recordQualifier({type:'revelation',payload:{presentation:'statement'}}),'人物陈述')
})

test('compact cards use one sentence and only an explicit chapter range',()=>{
 assert.equal(cardIntro('原为绘图员，现任领主，拥有浅灰色卷发，正在边陲镇执政。'),'原为绘图员，现任领主。')
 assert.equal(cardIntro('守灯人以为船已靠岸；但那只是倒影。'),'守灯人以为船已靠岸；但那只是倒影。')
 assert.equal(cardIntro('在港口守灯；第二章登记了他的姓名。'),'在港口守灯。')
 assert.equal(cardIntro('', '初登场时是船夫。随后离开。'),'初登场时是船夫。')
 assert.equal(firstSentence('他在海岛守灯。之后离岛。'),'他在海岛守灯。')
 assert.equal(firstSentence(null),'')
 assert.equal(chapterRange('仅根据已整理的第 1—20 章判断，不代表全书排名或未来身份。'),'第 1–20 章')
 assert.equal(chapterRange('仅前二十章'),'前二十章')
 assert.equal(chapterRange('成年以后'),'')
})

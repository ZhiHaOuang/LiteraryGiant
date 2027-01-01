import test from 'node:test'
import assert from 'node:assert/strict'
import {chapterNumber,requestedChapters,planningMaterials,continuationTarget,currentArchive} from '../src/chapter-selection.js'

test('the planning source contains only specifically requested manuscript chapters',()=>{
 const cases=[
  ['先检查第1章，再规划第3章',[1]],
  ['请审读第1到2章的正文，安排第3章',[1,2]],
  ['不要检查第1章，直接规划第3章',[]],
  ['先核对第1章的章卡，再安排第3章',[]],
  ['先检查“参考第4章”，再规划第7章',[]],
  ['在100章之后的内容，帮我做一个规划',[]],
  ['规划第 101—130 章的内容，说明每章写什么',[]],
  ['根据第 3 章的章卡调整第4章',[]],
  ['参考第 1 章和第 3 章的正文，规划第 5 章',[1,3]],
  ['请阅读第一章、第二章，规划第三章',[1,2]],
  ['参考第九十九章到第一百章正文，给出后续走向',[99,100]],
  ['参照第 8、10–12 章，结合第11章，规划下一章',[8,10,11,12]],
  ['只用工作板，别参考第 2 章正文，设计下一章',[]],
  ['他说“参考第13章正文”，请帮我规划第 14 章',[]],
  ['依据第1章和第2章，规划第3章',[1,2]],
  ['阅读第1章的正文，结合第2章章纲，规划第4章',[1]],
  ['【作者答复 letter】\n参考第9章的正文吗？\n决定：暂不公开',[]],
 ]
 for(const [input,expected] of cases)assert.deepEqual(requestedChapters(input),expected,input)
 for(const text of ['参考第1到10章，规划下一章','结合第4—1章正文','请先查阅原文再规划','参考第0章','基于前20章来安排后续','参考第1章和第3—14章','根据第2章与第0章规划第三章']){
  assert.throws(()=>requestedChapters(text),/章/,text)
 }
})

test('a negative reading clause never grants a chapter or erases a different positive one',()=>{
 for(const verb of ['读','阅读','参考','审读','查阅','检查','分析','核对','读取','结合','对照','参照','依据']){
  assert.deepEqual(requestedChapters('不要'+verb+'第2章，规划第3章'),[],verb)
  assert.deepEqual(requestedChapters('禁止'+verb+'第2章和第4章，请检查第1章，再规划第3章',true),[1],verb)
 }
 assert.deepEqual(requestedChapters('先核对第1章，再规划第3章，别读后文',true),[1])
 assert.deepEqual(requestedChapters('不要读第2到100章，先检查第1章，再规划第3章',true),[1])
 assert.deepEqual(requestedChapters('只按当前章卡，先检查第1章的章卡，再规划第3章',true),[])
 assert.throws(()=>requestedChapters('先检查第1章，再规划第3章，不要阅读第1章',true),/冲突/)
 assert.throws(()=>requestedChapters('不许读第2至4章，参考第1、3章规划第5章'),/冲突/)
 assert.throws(()=>requestedChapters('不要读正文，参考第1章，规划第3章'),/冲突/)
})

test('limiting supplementary materials preserves the separate manuscript boundary',()=>{
 assert.throws(()=>requestedChapters('只用正文里的证据'),/章/)
 for(const msg of ['别用档案','请不要读人物档案','不查资料','别参考 Main','别参考任何资料档案','不要查阅现有的人物资料','档案资料这次别读','只用正文中的证据，人物资料这次不看']){
   const task='规划第2章之后的内容，'+msg
   assert.equal(planningMaterials(task),'prose',msg)
   if(!msg.startsWith('只'))assert.equal(continuationTarget(task,null,()=>2),2,msg)
   assert.deepEqual(requestedChapters('先参考第1章的原文，'+msg),[1],msg)
 }
 for(const msg of ['不要读正文','别参考任何正文和资料档案','不要读任何人物资料和原文','仅凭已有章卡','不要读资料和正文','不要读手稿和档案','别用人物资料和前文','第1章原文不要读','正文和档案都不看','原文和人物档案不看']){
   const task='规划第2章之后的内容，'+msg
   assert.equal(continuationTarget(task,null,()=>2),null,msg)
 }
 for(const msg of ['只看第1、2章正文','仅使用第1至2章的原文','仅凭第一、二章手稿','只阅读原文第1和第2章','只看第 1 章和第 2 章的原文']){
   assert.equal(planningMaterials(msg),'prose',msg)
   assert.deepEqual(requestedChapters(msg),[1,2],msg)
 }
})

test('a direct continuation at a numbered chapter is an anchor, not a list of chapters to fetch',()=>{
 for(const request of [
   '请接着第100章规划下一章。','接着第 100 章，给我两个方案。','帮我紧接着第一百章的结尾安排下一章。',
   '延续第100章，给出后续走向。','接着第100章往下规划，不用人物档案。','承接第100章，规划第101章。'
 ]){
   assert.deepEqual(requestedChapters(request),[],request)
   assert.equal(continuationTarget(request,null,()=>assert.fail('unrelated latest')),100,request)
 }
 assert.deepEqual(requestedChapters('只看第99章原文，接着第100章规划下一章。'),[99])
 assert.equal(planningMaterials('接着第100章，别参考人物档案。'),'prose')
})

test('negative, quoted, ambiguous, relative or board-only references do not authorize a new position',()=>{
 for(const request of [
   '不要接着第100章规划下一章。','别从第100章之后继续。','不是从第100章之后规划。',
   '不想接着最后一章，先聊人物。','不要再从最新一章往下。','接着第100章，先不要规划，只讨论标题。',
   '接着第100章，或从第99章之后开始。','接着第100章规划，或接着第99章规划。','接着第100章，接着最后一章。',
   '“接着第100章规划下一章”','『从第100章之后规划』','`从第100章之后规划` 怎么翻译？',
   '只用工作板，接着第100章规划下一章。','接着第100章的章卡安排下一章。','接着第100章后半段修改。',
   '上次说接着第100章规划下一章。','先改第一章，接着第3章改字。','不看正文，接着第100章规划下一章。',
   '接着两章，安排第四章。','下一章之后呢？','前三章之后再说。','先写三章之后再考虑。','接着第0章规划。'
 ])assert.equal(continuationTarget(request,null,()=>assert.fail(request)),null,request)
})

test('whole chapter numbers cannot be pieced together from ranges, fractions or counts',()=>{
 for(const [label,num] of [['十',10],['十二',12],['两百零三',203],['一千零二十',1020],['一〇二',102],['003',3]]){
   assert.equal(chapterNumber(label),num)
   assert.equal(continuationTarget('从第'+label+'章之后规划。'),num)
 }
 for(const label of ['二十十','十百','三三十','千一千','90071992547409920']){
   assert.equal(chapterNumber(label),0,label)
   assert.equal(continuationTarget('第'+label+'章之后规划。'),null)
   assert.throws(()=>requestedChapters('参考第'+label+'章，规划后续。'),/章/)
 }
 for(const brief of ['第12.5章之后','第10到12章之后','第10章至第12章之后','读一章之后再安排。',
   '编好一百章之后给我看。','我没让你从第12章之后安排。','修饰这句：‘第十二章之后的剧情’。',
   '当事人问我接着最后一章规划下一章。','接着第12章的章纲，不读正文。']){
   assert.equal(continuationTarget(brief,null,()=>assert.fail(brief)),null,brief)
 }
})

test('a specific chapter ending can anchor a plan without authorizing a list, a card or other material',()=>{
 for(const request of ['从第十二章结尾往下规划。','请帮我紧接着第十二章的结尾规划下一章。','承接第12章末尾的冲突，规划接下来一章。',
   '接续本书的第十二章，规划一章。','帮我接着第12章继续做一个规划。']){
   assert.equal(continuationTarget(request),12,request)
 }
 for(const excluded of ['不用主档和人物资料','别参考任何背景资料、人物档案']){
   const text='接着第12章规划下一章，'+excluded
   assert.equal(continuationTarget(text),12)
   assert.equal(planningMaterials(text),'prose')
 }
 assert.equal(continuationTarget('接着第12章规划下一章，不用主档和正文'),null)
})

test('from a numbered chapter onward needs a direct continuation and never grants arbitrary chapters',()=>{
 for(const s of ['从第100章往后，先分析旧事，再规划第101章。','从第十二章往下规划。'])
  assert.equal(continuationTarget(s),s.includes('100')?100:12)
 for(const s of ['不是从第100章往后规划。','从第100章往后数五章。','从第100章往后，别读正文。','“从第100章往后规划”是他的原话。','从第100章开始列章名。','从第100章往后，接着第99章。'])
  assert.equal(continuationTarget(s),null,s)
 assert.deepEqual(requestedChapters('从第100章往后，先核对第3章，再规划第101章。',true),[3])
 assert.throws(()=>requestedChapters('先分析原文，再规划。',true),/章/)
})

test('only an explicit current archive clause permits lookup without chapter numbers',()=>{
 for(const [s,domain] of [
  ['先分析当前已审人物档案中的渡口医师，再规划下一章。','people'],
  ['请按最新情节档案规划下一章','plot'],
  ['只参考现有的环境主档，规划下一章','world'],
  ['按当前已审档案规划一场冲突','all'],
  ['请核对当前的角色档案，规划下一章','people']
 ])assert.equal(currentArchive(s),domain,s)
 for(const s of ['规划下一章','在当前工作板里规划下一章','先问作者能否按当前已审人物档案规划下一章',
  '规划下一章，别按当前人物档案','按当前人物档案规划，不能读其他资料',
  '只用工作板，按当前情节档案规划','按当前人物档案，参考第1章正文','按当前人物档案核对截至第三章的情况',
  '核对过去的名册，按当前环境档案规划','按当前已审档案，规划第一人称的推演',
  '只有他说“请按当前已审环境档案规划”','【作者答复 test】\n问题\n决定：请按当前情节档案规划',
  '按当前人物档案，再用当前情节档案规划','查已有档案，规划第2章'])assert.equal(currentArchive(s),undefined,s)
})

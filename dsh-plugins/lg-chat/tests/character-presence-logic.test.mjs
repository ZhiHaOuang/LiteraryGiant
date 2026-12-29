import {test} from 'node:test'
import assert from 'node:assert/strict'
import {characterFindings} from '../src/character-presence.js'

const risk=(name,status='injury')=>({name,status,evidence:[{chapter:12,paragraph:3,kind:status,quote:name+'失去联络。'}]})
const cards=(...notes)=>notes.map((note,i)=>({note,number:i+20}))

// Always append a real action. A false recovery hides it and is as serious
// as mistaking a mere reference for an appearance in the first card.
function check(name,expected,lines){
  const wrong=[]
  for(const line of lines){
    const findings=characterFindings(cards(line,name+'站在门口。'),[risk(name)])
    const actual=findings.flatMap(f=>f.affected)
    if(actual.join()!==expected.join())wrong.push({line,actual,expected})
  }
  assert.deepEqual(wrong,[])
}

test('negated or disputed participation does not establish presence',()=>{
  check('江雨',[21],[
    '他们只核对旧址，不预设江雨仍在，更不去惊动旁人。','搜救队没有证据表明江雨还在站内。',
    '没有人能确认江雨仍在岗。','众人无法断定江雨已经抵达。','同僚尚未查明江雨与嫌犯见面一事。',
    '封锁大桥不代表江雨在桥头。','这并非江雨亲自签的字。','并非江雨本人在门口值守。',
    '他否认江雨已在现场。','他正在查证江雨来过岛上的说法。','领班只问江雨在不在。',
    '江雨还在指挥室吗？','江雨已经到场了？','她想知道江雨站在哪里。',
    '她问道：“江雨站在门口。江雨说自己来看孩子？”','工头坚称江雨来过船坞。',
    '粮册上写着江雨参加过春祭。','江雨在河边的旧照被收入相册。','江雨和戏班的合影贴在门上。',
    '江雨从来没有出现。','江雨从未抵达诊所。','江雨从未出现在这里。','江雨本人未曾到场。',
    '江雨并没有走上台。','江雨尚未出现。','领队让人寻找江雨，拒绝交出委托书。',
    '“江雨站在门外。江雨推门进来。”是目击者编的谎话。','警卫假扮江雨向船长问好。',
    '副官回忆起旧日，江雨在校场列队。','如果江雨到场，所有人都得离开。',
    '先查明江雨在场的消息是否属实。','江雨在医馆的消息仍待核实。',
    '档案记述了当年江雨救下水手的事。','检查床位。\n写作提醒：江雨在窗边说话这一幕先不要写。',
    '望远镜里的是哨兵，不是江雨本人。','翻阅卷宗时，众人查到江雨站在桥头的旧照。',
    '不能证明江雨仍在病房。','没有人能证实江雨还在。','他曾见江雨走上讲台。',
    '老照片上，江雨在山脚等人。','请别安排江雨出场。','众人议论江雨是否亲自参加庆典。',
    '如果有人见到江雨，马上上报。','她问：“江雨仍在吗？”','他听闻江雨仍在，便让人去找。',
    '他轻声询问江雨在不在。','“他曾提到江雨在门前”只是未经证实的供词。','据传江雨还在。',
    '他在日记里写道：江雨在站台上与我告别。','江雨的同伴站在岸边，随后走上船。',
    '江雨从来就不曾出现。'
  ])
})

test('a report, attempted rescue or open question cannot clear a later risk',()=>{
  check('陆乔',[21],[
    '无人能确认陆乔还活着。','巡官并未证实陆乔已经获救。','老人误以为陆乔苏醒了。',
    '守卫相信陆乔已脱险。','警方尚未确认陆乔已经脱险。','她想查清陆乔是否已经获救。',
    '小队计划救回陆乔。','军医没能救活陆乔。','村民求他去救出陆乔。','他下令救回陆乔。',
    '有人声称已经救活了陆乔。','别假定陆乔已经康复。','陆乔获救的消息尚未证实。',
    '“我们都见到了。陆乔已经伤愈。”他只是安慰孩子。','假如陆乔能获救，全家都将搬走。',
    '队员问陆乔获救了吗？','听说昨夜雨停，陆乔被水手救回来了。','陆乔被抬回诊所，情况不明。',
    '他们准备救活陆乔。','大家等着救回陆乔。','不排除陆乔已经苏醒。',
    '陆乔是否已经复活尚未查明。','陆乔在重症室里没能醒来。','陆乔被兽医追问是否获救。',
    '他请医师想办法救活陆乔。','有人告诉大家陆乔伤愈了。','即使陆乔还活着，也无法参加会议。',
    '众人目睹陆乔被抬进车里，伤口还在流血。','尚未证实医师当场救活了陆乔。'
  ])
})

test('named actors still require evidence, even in refusals and scene changes',()=>{
  check('岑霜',[20,21],[
    '岑霜仍在场。','岑霜从港口走到仓库。','岑霜亲自到场领取账册。','岑霜毫不犹豫地推开门。',
    '岑霜在门外站着，并未进屋。','岑霜亲口否认自己来过。','岑霜拒绝参与搜救。',
    '岑霜不同意此事。','岑霜不肯把公文交给陌生人。','岑霜开口问道：“你们在找谁？”',
    '岑霜低声问那人是否见过旧画。','“我回来了。”岑霜轻声说。','“没有这回事”岑霜当场反驳。',
    '他们不敢认定凶手是谁，岑霜亲自上前查验。','传闻谁也没信，可岑霜突然走了进来。',
    '据说驿站已经空无一人，岑霜却站在柜台后。','她没听说岑霜还在，可岑霜本人径直走进会场。',
    '“他们说岑霜已经死了”，岑霜却推门进来。','他想起战事，回到现实，岑霜正坐在门口。',
    '话音刚落，岑霜从暗处走出。','岑霜没有露面，却亲自下令封桥。','岑霜重伤未愈，仍坚持上马。',
    '岑霜没有登台，但当众举起右手。','岑霜当场否认所谓的传闻。',
    '他毫不怀疑部下的忠诚，岑霜突然推门进来。','开会前他回忆起往事，回到眼下，岑霜已赶到。',
    '岑霜没有到场，却亲口命令他离开。','领队没有回头，岑霜站在背后。',
    '岑霜从未出席过听证会，这回却亲自到场。','众人怀疑村内还有暗道，此时岑霜赶到。',
    '听说他早已失踪，但岑霜仍在台上。','她回忆起年轻时的事，回到现在，岑霜当着众人的面签下谅解书。',
    '岑霜亲自回答：“我不会离开。”','岑霜还在门前。','岑霜并未退缩，反而拔出长剑。',
    '本该早已离开的岑霜却在等她。'
  ])
})

test('explicit recovery or observed survival can bridge an unresolved injury',()=>{
  check('秦砚秋',[],[
    '军医在江边救活了秦砚秋。','秦砚秋从昏迷中醒来。','秦砚秋伤愈，走下病床。',
    '秦砚秋被抬回病房，伤口还在流血，她开口问起家人。','医师赶到病房，当面证实秦砚秋重伤仍活。',
    '先前传闻她已死，如今医官查验后亲自确认秦砚秋身受重伤但还活着。','救护员在岸边救回秦砚秋。',
    '从前有人传她死了，回到现在，秦砚秋已经康复。',
    '有人说他活不成了，可医师赶到后当场救活了秦砚秋。','秦砚秋之前失联，随后获救。',
    '他们找到伤员，确定秦砚秋身负重伤但还活着。'
  ])
})

test('quoted accounts do not replace the original evidence or authenticate a different character',()=>{
  const rows=cards('“程朔站在过道。”说话间，冯岚推开车门。','程朔已经康复，向冯岚道谢。','冯岚亲自签署文件。')
  const findings=characterFindings(rows,[risk('程朔'),risk('冯岚','missing')])
  assert.equal(findings.length,1)
  assert.equal(findings[0].character,'冯岚')
  assert.deepEqual(findings[0].affected,[20,22])
  assert.ok(rows[0].note.includes(findings[0].proposal))
  assert.match(findings[0].proposal,/冯岚推开车门/u)
  assert.equal(findings[0].paragraph,3)
})

test('a later bridge ends the risk without erasing earlier unexplained actions',()=>{
  const rows=cards('于茵站在站台上。','有人提起于茵。','于茵伤愈。','于茵当面签了收据。')
  const findings=characterFindings(rows,[risk('于茵')])
  assert.equal(findings.length,1)
  assert.deepEqual(findings[0].affected,[20])
})

test('a recipient with a modifier, or the subject of a letter, need not be a live actor',()=>{
  check('陆雪',[21],[
    '蒙使向熟睡的陆雪解释约定。','他给重病未醒的陆雪交代任务。',
    '众人从班长旧信里得知陆雪在渡口等船。','朋友从旧信中读到陆雪终于获救。',
  ])
  check('陆雪',[20,21],[
    '陆雪向熟睡的病友解释约定。','陆雪打开来信，随后交代任务。',
    '众人读完旧信。陆雪在渡口等船。','陆雪本人宣布找到了旧信。',
  ])
})

test('a false rescue, a ranking and a document are not live appearances',()=>{
  for(const name of ['陆青','秋水','周长安']){
    check(name,[21],[
      name+'获救是假的。',name+'已经获救一事被证实为假。',name+'获救，后来证实是误传。',
      name+'在名单中排第一位。',name+'在名册上被标作已归。',name+'在旧照里向镜头招了招手。',
      name+'在回忆录里说自己从没离开。',name+'在通告上的照片被人撕掉。',
    ])
    check(name,[20,21],[name+'抢过船票，跳上了木舟。',name+'在码头把新名单交给了向导。'])
    check(name,[],[name+'已经获救，手里的信却是假的。',name+'平安归来，证实前天的供词是假话。'])
  }
})
test('a reminder cannot contradict, fulfil or authorise a signed agreement',async()=>{
  const {checkedConflicts,continuityFindings}=await import('../src/story-continuity.js')
  const body='守卫禁止陈松出城。'
  for(const cue of ['写作提醒：','作者备注：','【执笔提醒】']){
    const rows=cards(body,'陈松一直没离开庭院。'+cue+'陈松走出城门。')
    assert.equal(continuityFindings(rows).length,0)
    assert.throws(()=>checkedConflicts([{prior:body,passage:'陈松走出城门',earlier:20,chapter:21,reason:'涉嫌离城'}],rows))
  }
})

test('an unverified account of recovery leaves an outstanding appearance question',()=>{
  const history=[{name:'墨白',status:'injury',evidence:[{kind:'injury',chapter:3,paragraph:2,quote:'墨白身受重伤。'}]}]
  const check=note=>characterFindings([{number:6,note},{number:7,note:'墨白亲手打开了屏风。'}],history)
  for(const note of ['无人亲眼看到墨白苏醒。','官府从未确认墨白脱险。','镇上没有可靠消息能够证实墨白获救。','见习生说自己亲眼看到墨白苏醒。'])
    assert.deepEqual(check(note).map(f=>f.chapter),[7],note)
  for(const note of ['医师亲眼看到墨白苏醒。','医师在岸边救起墨白。','墨白被同伴救了回来。'])
    assert.deepEqual(check(note),[],note)
})

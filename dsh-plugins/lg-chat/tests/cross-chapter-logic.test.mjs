import test from 'node:test'
import assert from 'node:assert/strict'
import {continuityFindings,checkedConflicts} from '../src/story-continuity.js'
import {crossChapterChecks} from '../src/cross-chapter-logic.js'
import {draftComparison,reviewFocusedEdit,reviewView} from '../src/plan-review.js'

const cards=(...notes)=>notes.map((note,i)=>({number:i+7,title:'小节'+i,note}))
const board=rows=>({tasks:[],beats:rows.map(row=>({chapters:[row]}))})
const first='杜衡询问了水位多高、值守几人、船长几时回来。'
const next='复盘同一轮走访，杜衡只问了三件事：船长几时回来、水位多高、仓门有没有锁。'
const same=next.replace('仓门有没有锁','值守多少人')
const potter='工匠也没闲着，先到南门，再到市集，把炉温多高、窑工几人、瓦坯多厚都问过一遍。'
const observer='侍郎跟踪工匠两天，发现他总在傍晚登门，问来问去仅围绕三件事：窑工几人、瓦坯多厚、印模何处存放。'
const order='掌柜关店，命他把契约送往北城，随后解散伙计。'
const inference='守卫在货架上拾到一条同色飘带。守卫由此断定送货人是掌柜派来的。'

// All fixtures are synthetic. A check asks Main to inspect evidence; only
// a decision suspends a draft and offers a choice to the author.
export const cases=[
  ['封闭复盘改换了一个问题',[first,next],'decision'],
  ['被跟踪者省略主语，观察者没有变成行动者',[potter,observer],'decision'],
  ['观察者的宾语和转述紧接',[potter,observer.replace('总在傍晚登门，','')],'decision'],
  ['同一场清点明确否认问过的条目',['管事问了稻草、竹篾、桐油。','回顾那次清点，管事只问了稻草、竹篾、麻绳，未曾提起桐油。'],'decision'],
  ['明确项数允许末尾连词',[first.replace('、船长','和船长'),next.replace('、仓门','与仓门')],'decision'],
  ['顺序与问法变化',[first,same],'none'],
  ['重复转述只留同一条差异',[first+first,next+next],'decision'],
  ['同一次换词核查不重复',[first+first,next.split('，')[1].repeat(2)],'enumeration'],
  ['混合连词不增加项数',[first,same.replace('、值守','与值守')],'none'],
  ['来源区第二句也不是行动',[first,'提示：请核对。'+next],'none'],
  ['无排他性只是补充',[first,next.replace('只问了三件事','还问了三件事')],'none'],
  ['换了行动人',[first,next.replace('杜衡','新月')],'none'],
  ['跟踪的是另一人',[potter,observer.replace('工匠','学徒')],'none'],
  ['另一个人明确在问',[potter,observer.replace('问来问去','侍郎问来问去')],'none'],
  ['两个无从辨认的代词',[first.replace('杜衡','她'),next.replace('杜衡','她')],'none'],
  ['不同轮次',[first,next.replace('复盘同一轮','下一轮')],'none'],
  ['另一日',[first,'翌日，'+next],'none'],
  ['前卡转交他人',[potter.replace('再到市集','学徒接过笔'),observer],'none'],
  ['后卡又有新人加入',[potter,observer.replace('，问来问去','，店小二也来了，问来问去')],'none'],
  ['换一个时段',['上午，'+first,'下午，'+next],'none'],
  ['时间在前一句',[first,'次日。'+next],'none'],
  ['有意遗漏另起一句',[first,'杜衡故意漏报一项。'+next],'none'],
  ['地点在句首',['在东门，'+first,'在西门，'+next],'none'],
  ['同一话题从数量换为有无',[first.replace('值守几人','几人值守'),next.replace('仓门有没有锁','是否有人值守')],'none'],
  ['询问对象不同',[first.replace('询问','向船员询问'),next.replace('只问','向客商只问')],'none'],
  ['异地复盘',[first.replace('询问','在后港询问'),next.replace('只问','在北港只问')],'none'],
  ['同一人有意漏报',[first,'杜衡刻意隐瞒细节，'+next],'none'],
  ['传言不能覆盖事实',[first,'据传，'+next],'none'],
  ['早先只是设想',['如果起雾，杜衡打算'+first.slice(2),next],'none'],
  ['来源区不是实际事件',['【章内事件】杜衡未能登船。【依据】'+first,next],'none'],
  ['来源区不构成复盘',[first,'杜衡拴好小船。'+'\n写作提醒：'+next],'none'],
  ['限定项数与实际条目数不符时不强判',[first,next.replace('三件','五件')],'none'],
  ['仅知道主体相同，未明确同一轮',[first,next.split('，')[1]],'enumeration'],
  ['实物可能是两种称谓',['阿锦检查了桌布、帷幔、茶盏。','回看那次搬家，阿锦只检查了三件东西：桌布、帷幔、杯子。'],'enumeration'],
  ['叙述者知道的指令不等于视角人物也知道',[order,'巷子里响起脚步声。',inference],'attribution'],
  ['没有可引的前卡也能核对因果',[inference],'attribution'],
  ['仅有猜测保留悬念',[order,inference.replace('断定','怀疑')],'none'],
  ['原文明示直接供认',[order,'送货人供认主使是掌柜。守卫据此确认送货人受掌柜指使。'],'none'],
  ['亲眼见到线索不代表见到委托',[order,'守卫亲眼见到那条飘带。守卫据此确认送货人受掌柜指使。'],'attribution'],
  ['指使语序倒装',['郭仪仅凭印章确认派访客来的是陈慧。'],'attribution'],
  ['主使是结论',['郭仪仅凭印记断定幕后主使是陈慧。'],'attribution'],
  ['人物跟在证据后面',['仅凭印章，郭仪便确认访客是陈慧派来的。'],'attribution'],
  ['不相关的供认不能作为证据',['老范承认自己晚归。郭仪据此认定访客是陈慧派来的。'],'attribution'],
  ['否定确认',['据此仍无法确认教员是值班长派来的。'],'none'],
  ['疑问句保留判断空间',['老师据此认定教员是值班长派来的？仍有待核。'],'none'],
  ['明确署名',['陈慧在命令上落款。郭仪据此断定访客是陈慧派来的。'],'none'],
  ['无关的身份确认',[order,'守卫由此确认他就是上周到店的顾客。'],'none'],
]
for(const [name,lines,expected] of cases)test(name,()=>{
  const rows=cards(...lines).reverse()
  const copy=structuredClone(rows)
  const findings=continuityFindings(rows),checks=crossChapterChecks(rows)
  assert.deepEqual(rows,copy)
  assert.equal(findings.length,expected==='decision'?1:0)
  assert.deepEqual(checks.map(c=>c.kind),['decision','none'].includes(expected)?[]:[expected])
  for(const check of checks){
    assert.ok(rows.find(c=>c.number===check.chapter).note.includes(check.passage))
    if(check.earlier)assert.ok(rows.find(c=>c.number===check.earlier).note.includes(check.prior))
  }
  for(const f of findings){
    const {earlier,chapter,expected:prior,proposal:passage,reason}=f
    assert.deepEqual([f.kind,f.from,f.to],['continuity',8,8])
    assert.equal(checkedConflicts([{earlier,chapter,prior,passage,reason}],rows).length,1)
  }
})

test('同号、缺章或乱序不能串错版本',()=>{
  const [a,b]=cards(first,next)
  for(const rows of [[a,{...b,number:a.number}],[a,b,{...b,note:'已补证。'}],[a,{...b,number:12}]]){
    assert.deepEqual(continuityFindings(rows),[])
    assert.deepEqual(crossChapterChecks(rows),[])
  }
})

test('前卡只引用下令处，不把角色认知当作既成冲突',()=>{
  const rows=cards(order,'巷子里响起脚步声。',inference)
  const [check]=crossChapterChecks(rows)
  assert.deepEqual([check.earlier,check.chapter,check.prior,check.passage],
    [7,9,'掌柜关店，命他把契约送往北城','守卫由此断定送货人是掌柜派来的'])
  assert.equal(draftComparison({},board(rows)),undefined)
  const [ambiguous]=crossChapterChecks(cards('掌柜命人跑腿。掌柜命人买茶。',inference))
  assert.equal(ambiguous.kind,'attribution')
  assert.equal(ambiguous.earlier,undefined)
})

test('跨情节时仅后一章可修，补卡和引用长度变化不重复追问',()=>{
  const rows=cards(first,next)
  const [f]=draftComparison({},board(rows)).findings
  const view=reviewView({kind:'drift',rows,findings:[f]})
  assert.deepEqual(view.findings[0].editNumbers,[8])
  assert.deepEqual(view.findings[0].cards.map(c=>c.number),[7,8])
  const report={earlier:7,chapter:8,prior:'值守几人',passage:'仓门有没有锁',reason:'同一次走访的问项有变化。'}
  const staged={conflicts:[report]}
  const {findings}=draftComparison({staged},board(cards(first,next,'小船离岸。')))
  assert.equal(findings.length,1)
  assert.equal(findings[0].version,f.version)
  const decisions=[{answer:'按此调整继续',versions:[f.version]}]
  assert.equal(draftComparison({staged,decisions},board(rows)).findings.length,0)
  assert.equal(draftComparison({decisions},board(cards(first,next.replace('仓门有没有锁','卷宗在不在')))).findings.length,1)
})

test('同一对章卡里不相干的物件冲突仍然保留',()=>{
  const rows=cards(first+'杜衡扔掉了唯一的钥匙。',next+'他用这把钥匙开门。')
  const incoming={earlier:7,chapter:8,prior:'扔掉了唯一的钥匙',passage:'用这把钥匙开门',reason:'钥匙何时取回？'}
  assert.equal(continuityFindings(rows,[incoming]).length,2)
  const repeated={earlier:7,chapter:8,prior:'值守几人',passage:'仓门有没有锁',reason:'问项变了。'}
  assert.equal(continuityFindings(rows,[repeated,incoming]).length,2)
})

test('单改前卡才引发的新冲突只暂停该卡，未触及的旧疑点不再询问',()=>{
  const old=board(cards(first,same,'潮水退了。'))
  const revised=board(cards(first.replace('值守几人','仓门是否上锁'),same,'潮水退了。'))
  const saved=[]
  const store={update(_id,_rev,snapshot,_who,state){saved.push({snapshot,state});return {revision:3}},record(){}}
  const result=reviewFocusedEdit(store,'case',{focus:{number:7}},{board:old,revision:2},revised,'call')
  assert.equal(result.waiting,true)
  assert.deepEqual(saved[0].snapshot.beats,old.beats)
  assert.equal(saved[0].state.focus.number,7)
  assert.deepEqual(reviewView(saved[0].state).findings[0].editNumbers,[])
  const elsewhere=structuredClone(revised)
  elsewhere.beats[2].chapters[0].note='潮水又退了一尺。'
  assert.equal(reviewFocusedEdit(store,'case',{focus:{number:9}},{board:revised,revision:2},elsewhere,'call'),undefined)
  assert.equal(saved.length,1)
})

test('open subsets and corrections differ from mutually exclusive lists',()=>{
  const wide='冬青只问了三件事：城门多高、何时开门、岗哨在不在。'
  const open='回顾同一场问话，冬青询问了何时开门、岗哨在不在。'
  const tight=open.replace('询问了','只问了两件事：')
  assert.deepEqual(continuityFindings(cards(wide,open)),[])
  assert.equal(continuityFindings(cards(wide,tight)).length,1)
  assert.deepEqual(continuityFindings(cards(wide,tight+'原记录有误，书记员当场更正。')),[])
  assert.equal(continuityFindings(cards(first,'雨一直下。','城门关了。',next))[0].chapter,10)
  assert.deepEqual(continuityFindings(cards(first,'雨一直下。',next.replace('同一轮','另一场'))),[])
  assert.equal(continuityFindings(cards(first,'镜头转到杜衡的第一人称，'+next.replace('杜衡','我'))).length,1)
})

test('an explicit alias is not an extra item and unverified changes still need context',()=>{
  const initial='法官检查了墨盒、簿册、提灯。'
  const revised='回看那次验收，法官只检查了三件物品：墨盒、簿册、马灯。'
  assert.equal(crossChapterChecks(cards(initial,revised))[0].kind,'enumeration')
  assert.deepEqual(crossChapterChecks(cards(initial,'此地提灯又叫马灯。'+revised)),[])
  assert.equal(crossChapterChecks(cards(initial,'提灯并非马灯的别名。'+revised)).length,1)
})

test('distinguish the unique original, a replica, a reported loss and a changed history',()=>{
  const lost='司令亲手烧毁了唯一的行军图。'
  const found='参谋展开行军图原件，重新标了河道。'
  const [f]=continuityFindings(cards(lost,'数日过去。','军队退到堤外。',found))
  assert.deepEqual([f.earlier,f.chapter],[7,10])
  for(const notes of [[lost.replace('唯一','多余'),found],['传闻'+lost,found],
    [lost,'参谋递出复刻的行军图。'],[lost,'旧时行军图原件的事情，他时常回忆。'],
    [lost,'当时行军图已被调包。',found],[lost,'有人试图拿出行军图原件。'],
    [lost,'【章内事件】次日出发。【依据】'+found]]){
    assert.deepEqual(continuityFindings(cards(...notes)),[],notes)
  }
})

test('a new observer on the same card is a distinct concern; the first is not reopened',()=>{
  const claim='知秋认定船夫是沈峦派来的。'
  const second=claim.replace('知秋','宜青')
  const old=board(cards('沈峦命人去南岸。',claim))
  const proposed=structuredClone(old)
  proposed.beats[1].chapters[0].note+=second
  const store={update(_,rev,snapshot,who,state){
    assert.deepEqual(snapshot.beats,old.beats)
    assert.deepEqual(state.findings.map(f=>f.proposal),[second.slice(0,-1)])
    return {revision:rev+1}
  },record(){}}
  assert.equal(reviewFocusedEdit(store,'case',{focus:{number:8}},{board:old,revision:2},proposed,'call')?.waiting,true)
})

test('a focused change can remove the only source of a later deduction across plots',()=>{
  const before=board(cards('郡守命令差役封山。','云开。','青竹亲耳听见郡守下令封山。','雨停。','青竹据此断定幕后主使是郡守。'))
  const saved=[]
  const store={update(_id,_rev,snapshot,_who,state){saved.push({snapshot,state});return {revision:3}},record(){}}
  function edit(note){
    const proposed=structuredClone(before)
    proposed.beats[2].chapters[0].note=note
    return reviewFocusedEdit(store,'case',{focus:{number:9}},{board:before,revision:2},proposed,'call')
  }
  assert.equal(edit('青竹亲耳听见郡守下令封山。\n写作提醒：用动作收尾。'),undefined)
  assert.equal(edit('青竹亲眼见到郡守下令封山。'),undefined)
  assert.equal(edit('青竹踱到山门外等候。')?.waiting,true)
  const view=reviewView(saved[0].state)
  assert.equal(saved.length,1)
  assert.deepEqual(saved[0].snapshot.beats,before.beats)
  assert.deepEqual(view.findings[0].cards.map(c=>c.number),[7,9,11])
  assert.match(view.findings[0].reason,/获知|视角|依据/)
})

test('a focused edit must preserve a verified channel, not just both quoted endpoints',()=>{
  const clue='知秋读到沈峦签字的密令。'
  const told='信使告诉知秋，船夫是沈峦派来的。'
  const claim='知秋认定船夫是沈峦派来的。'
  const order='沈峦命人去南岸。'
  const edit=(before,after,at)=>{
    const old=board(cards(...before)),next=structuredClone(old),number=7+at
    next.beats[at].chapters[0].note=after
    const store={update(_,rev,snapshot,who,state){
      assert.deepEqual(snapshot.beats,old.beats)
      assert.equal(state.focus.number,number)
      assert.equal(state.findings.length,1)
      return {revision:rev+1}
    },record(){}}
    return reviewFocusedEdit(store,'case',{focus:{number}},{board:old,revision:2},next,'call')?.waiting
  }
  for(const alternative of [claim,clue.replace('知秋','店家')+claim,claim+clue,
    '传闻'+clue+claim,clue.replace('读到','没有读到')+claim,'【章内事件】'+claim+'【依据】'+clue]){
    assert.equal(edit([order,clue+claim],alternative,1),true,alternative)
  }
  assert.equal(edit([order,told,claim],'雾起。',1),true)
  assert.equal(edit([order,clue,'雾起。',claim],'沈峦的签字是伪造的。',2),true)
  assert.equal(edit([order,clue,told,claim],'雾起。',1),undefined)
  assert.equal(edit([order,clue+claim],told+claim,1),undefined)
  assert.equal(edit([order,clue+claim],clue+claim+'天明了。',1),undefined)
  assert.equal(edit([order,claim],'雾起。'+claim,1),undefined)
  assert.equal(edit([order,clue+claim],'知秋暂不确定谁是主使。',1),undefined)
  assert.equal(edit([order,clue+'天明了。',claim],'天明了。',1),true)
})

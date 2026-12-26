import {test} from 'node:test'
import assert from 'node:assert/strict'
import {planAnchors,comparePlan} from '../src/planning-drift.js'
import {characterFindings} from '../src/character-presence.js'
import {plotLandmarks,synopsis} from '../src/plot-synopsis.js'

function selected(text){
  return planAnchors({basis:{previous:{selected:'go',alternatives:[{id:'go',title:'下山',beats:[text]}]}}})
}
const cards=notes=>notes.map((note,i)=>({number:40+i,title:'场景'+i,note}))
const history=[{name:'沈琼',status:'injury',evidence:[{chapter:18,paragraph:9,kind:'injury',quote:'沈琼身负重伤。'}]}]
const findings=first=>characterFindings(cards([first,'沈琼在城头发号施令。']),history)

test('same chapter commitments survive punctuation and are checked independently of what matches',()=>{
  const anchors=selected('第40章：水师进城；陶青亲自交出钥匙。众人连夜撤走。第41章：封城。')
  assert.deepEqual(anchors.map(a=>[a.from,a.expected]),[[40,'水师进城'],[40,'陶青亲自交出钥匙'],[40,'众人连夜撤走'],[41,'封城']])
  const board={beats:[{title:'旁门',chapters:cards(['水师进城。副官在场代交钥匙。众人连夜撤走。','封城。'])}]}
  const out=comparePlan(anchors,board)
  assert.equal(out.exact,3)
  assert.ok(out.findings.some(f=>f.expected==='陶青亲自交出钥匙'))
})

test('do not invent commitments from a quoted aside, alternatives or source notes',()=>{
  const anchors=selected('第40章：杨帆说“无路可退；船也不来。”；他把旗子收好。若有时间，补场送行。依据：岸边的信。')
  assert.deepEqual(anchors.map(a=>a.expected),['杨帆说“无路可退；船也不来。”','他把旗子收好'])
  assert.deepEqual(selected('第40章若逢风雨，留宿山寺；黎明再行。第41章：见到船主。').map(a=>a.expected),['见到船主'])
  assert.deepEqual(selected('第40—42章：水手找船；商队筹粮。').map(a=>a.expected),['水手找船；商队筹粮'])
})

test('a verified survivor may act while injured, without turning rumor, conjecture or injury into a return',()=>{
  for(const t of ['侍卫追上马队，确认沈琼重伤仍活，命人护送。','医官查验后证实沈琼身负重伤但还活着。','沈琼被抬回城里，伤口未愈，亲自向军医道谢。'])
    assert.deepEqual(findings(t),[],t)
  for(const t of ['传言侍卫确认沈琼重伤仍活。','探路者尚未确认沈琼重伤仍活。','侍卫确认沈琼重伤仍活吗？','侍卫确认沈琼重伤。','沈琼被抬回城里，尸身已经冰冷。','沈琼被抬回城里，伤势不明。','据说沈琼被抬回城里，伤口未愈，亲自向军医道谢。'])
    assert.equal(findings(t).length,1,t)
})

test('a consequence reported in the closing scene should not lose its cause to a generic mid-scene pivot',()=>{
  const notes=['领队下令赶工。','守卫分发刀具。','她决定催赶车队，却没等到答复。','堤坝轰然崩塌，三间木屋被冲毁。','众人就堤坝崩塌争执不休，要求开会。']
  const lines=plotLandmarks(cards(notes))
  assert.ok(lines.some(l=>l.chapter===43&&l.text===notes[3]))
  assert.ok(lines.every(l=>notes[l.chapter-40].includes(l.text)))
  assert.equal(synopsis(cards(notes)),synopsis(cards(notes.map(t=>t+'\n写作提醒：不要添一句。'))))
})

test('the first occurrence of an object used in the ending stays before the reaction',()=>{
  const notes=['关门前来了一辆马车。','管家决定开门。','商人说明货物种类。','账房从匣中翻出染血的契据。众人不敢相信。','契据封存不久，衙役便来传人。']
  const lines=plotLandmarks(cards(notes))
  assert.ok(lines.some(l=>l.chapter===43&&l.text.includes('翻出染血的契据')))
  assert.equal(lines.at(-1).chapter,44)
})

test('an observed return prepares the last action better than another repeated noun',()=>{
  const lines=plotLandmarks(cards(['城内请求援兵。','有人准备连夜送来物资。','物资送到以后，粮价暂时平稳。','探子确认林秋荷尚在人世，身上有伤。','卫队清点人马。','林秋荷由卫队护送进城。']))
  assert.ok(lines.some(x=>x.chapter===43))
})
test('a late setup cannot displace the middle of a longer scene',()=>{
  const notes=['伤员到站。','医生赶来。','医生决定准备手术。','护工从衣袋里翻出一张船票。','船票送交站长，他立即打电话。']
  const lines=plotLandmarks(cards(notes))
  assert.deepEqual(lines.map(r=>r.chapter),[40,42,43,44])
})

test('a pending investigation, reported speech, conditional or forged account is not a return',()=>{
  for(const t of ['他们没有亲眼确认沈琼伤重仍活。','我们得先去确认沈琼重伤仍活。','守卫当面证实沈琼重伤仍活一事纯属捏造。',
    '探子谎报已确认沈琼重伤仍活。','即便当场确认沈琼重伤仍活，也不能离开。',
    '记事本上写着，医师当场确认沈琼重伤仍活。','传来口信，说已经确认沈琼重伤仍活。',
    '信差称已证实沈琼重伤仍活。','领队找到船夫，准备确认沈琼重伤仍活。','有人想确认沈琼重伤仍活。',
    '证人说医师查验后证实沈琼重伤仍活。','长老当场未能证实沈琼仍然活着。'])
    assert.equal(findings(t).length,1,t)
  assert.equal(characterFindings(cards(['沈琼开口解释失踪的原因。']),history).length,1)
  assert.equal(characterFindings(cards(['记得沈琼开口解释失踪的原因。']),history).length,0)
})

test('the same lead-in to different quoted labels does not create a causal pair',()=>{
  const notes=['信差启程。','誊录卷宗「北风」。','誊录卷宗「夏夜」。','客船靠岸。','誊录卷宗「山雨」。']
  assert.deepEqual(plotLandmarks(cards(notes)).map(c=>c.chapter),[40,42,44])
  const changed=notes.with(1,'客人要了一壶茶。')
  assert.equal(synopsis(cards(notes)),synopsis(cards(changed)))
  const setup=notes.with(1,'他决定先行。').with(3,'桌上有一封遗书。').with(4,'遗书被雨水淋湿。')
  assert.ok(plotLandmarks(cards(setup)).some(c=>c.chapter===43))
})

test('introduce the found object before its handling, including one-character objects',()=>{
  const notes=['两人在废塔外寻找线索。','副官清点了工具。','守卫从箱底翻出一枚生锈的印，印面已磨损。向导把印与皮袋装好，决定回去。','众人清点物品，天色已晚。营地闭门休整。']
  const plot=synopsis(cards(notes))
  assert.match(plot,/翻出一枚生锈的印，印面已磨损/)
  assert.ok(plot.includes('向导把印与皮袋装好，决定回去'))
  assert.ok(!synopsis(cards(notes.with(2,notes[2].replace('把印与','把印章与')))).includes('翻出一枚生锈的印'))
  assert.ok(plotLandmarks(cards(notes)).every(({chapter,text})=>notes[chapter-40].includes(text)))
  assert.equal(plot,synopsis(cards(notes.map(t=>t+'\n写作提醒：以后要用那个印。'))))
})

test('a return in the last sentence can need an acquisition two cards earlier',()=>{
  const notes=['阁楼失窃，众人围观。','货郎买走一件据说是官府的玉器，随即离城。','得知交易后，县令决定封锁小镇。','县令让主簿传令。玉器经两次转卖，落入嫌犯之手。']
  const plot=synopsis(cards(notes))
  assert.match(plot,/买走一件据说是官府的玉器/)
  assert.match(plot,/玉器经两次转卖/)
  assert.match(plot,/县令决定封锁小镇/)
  assert.ok(plot.indexOf('买走')<plot.indexOf('玉器经'))
  const other=notes.with(3,'县令让主簿传令。银器经两次转卖，落入嫌犯之手。')
  assert.ok(synopsis(cards(other)).includes('县令决定封锁小镇'))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {plotLandmarks,projectPlots,refreshPlot,synopsis} from '../src/plot-synopsis.js'
import {emptyBoard,validateBoard} from '../src/board.js'
import {stageEdits} from '../src/planning-batches.js'

const cards=notes=>notes.map((note,i)=>({id:'c'+i,number:18+i,title:'短章'+i,note,status:i?'planned':'current'}))
function trace(notes){
  const chapters=cards(notes),points=plotLandmarks(chapters)
  let last=-1,offset=0
  for(const {chapter,text} of points){
    const original=chapters.find(c=>c.number===chapter)
    assert.ok(chapter>=last)
    offset=original.note.indexOf(text,chapter===last?offset:0)
    assert.ok(offset>=0,'every sentence has a consecutive source span, in reading order')
    offset+=text.length
    last=chapter
  }
  const plot=synopsis(chapters)
  assert.equal(synopsis(chapters.map(c=>({...c,note:c.note+'\n写作提醒：保留这段对白。'}))),plot)
  return plot
}
const inferred=['搜救队驶进海湾。','礁滩上有新脚印，岩洞里却没有人。队长据此判断游客已经离开，却没有排除他们仍在附近。','海警沿岸继续搜索。']
test('a qualified inference keeps the direct observation and all its uncertainty',()=>{
  const plot=trace(inferred)
  assert.ok(plot.includes(inferred[1]))
  assert.equal(plot.indexOf('新脚印')<plot.indexOf('据此'),true)
})
test('a conclusion linked to the next card still needs the investigation preceding it',()=>{
  const notes=['新人来应聘。','林青对照印章，发现两份名册都把同一天写成了闰日。林青由此确认名册被人调换，却没有惊动同事。','确认名册被调换后，经理让林青留下。','下一批人还在门外等候。']
  const plot=trace(notes)
  assert.ok(plot.includes(notes[1]))
  assert.ok(plot.includes(notes[2]))
})
test('do not pull an unrelated predecessor for a self-contained explanation or a word inside quoted speech',()=>{
  const extra='走廊上有一盆花。'
  for(const p of ['顾问比对笔迹，由此发现作伪的人是自己。','顾问说：“据此判断？我却不会这么写。”']){
    const plot=trace(['水库传来消息。',extra+p,'第二天报告送到。'])
    assert.ok(plot.includes(p))
    assert.ok(!plot.includes(extra))
  }
})
test('a summary carries the acquired item before its later relay even when two midpoint sentences were selected',()=>{
  const notes=['河岸发生争执。','小贩出钱收走一卷据传由前任司库绘制的北海航图，随即封箱。账房把航图与手册一起打包。','商队到了邻国。守卫却不知道航图已经流向南港。','南港关长把航图与口供递进会堂。','众人决定重新起航。']
  const plot=trace(notes)
  assert.ok(plot.includes('小贩出钱收走'))
  assert.ok(plot.indexOf('收走')<plot.indexOf('流向南港'))
  assert.ok(plot.includes('守卫却不知道'))
  assert.ok(plot.includes(notes[3]))
  assert.ok(!plot.includes('账房把航图'))
  const other=trace(notes.with(1,notes[1].replace('北海航图','北海航标')))
  assert.ok(!other.includes('小贩出钱收走'))
})
test('a shared prefix, a hypothetical acquisition and an annotation are not a provenance link',()=>{
  const a=['有人前来报案。','他得到一张木牌，转身离去。','司库决定追查此事。','木牌照相馆暂停营业。']
  assert.ok(!trace(a).includes('得到一张木牌'))
  const b=a.with(3,'木牌经长途转运，最终到了南市。')
  assert.ok(trace(b).includes('得到一张木牌'))
  for(const t of ['若他得到一张木牌，就能通行。','塔主吹嘘：“我得到一张木牌。”','假如他得到一张木牌，就能通行。','他没有得到一张木牌，只拿到模糊的照片。','原方案：他得到一张木牌。','【依据】他得到一张木牌。']){
    assert.ok(!trace(b.with(1,t)).includes('得到一张木牌'),t)
  }
})
test('an outcome split across chapters keeps the enacted attempt before it fails',()=>{
  const notes=['苏遥搜救未归行人。','老林说起当年的故事。','支队长赶到水坝。苏遥去河对岸搜救，其他人留守。','苏遥搜救无果，终于被迫返回。']
  const plot=trace(notes)
  assert.ok(plot.includes('去河对岸搜救'))
  assert.ok(plot.includes('搜救无果'))
  assert.ok(!trace(notes.with(2,'支队长赶到水坝。苏遥只在远处等着。')).includes('只在远处等着'))
})
test('a pronoun must not transfer a decision to the messenger in the preceding chapter',()=>{
  for(const decision of ['局长没有派出增援，也没有撤回原班人手。','局长决定按原安排继续。','局长撤回了刚颁布的通告。']){
    const notes=['城北开始征粮。','信使送来一封急件。',decision+'他认为消息仍需旁证。街区等到天黑也没有答复。']
    const plot=trace(notes)
    assert.ok(plot.includes(notes[2]))
  }
})
test('an unrelated detail at the start of the closing card does not automatically enter the summary',()=>{
  const notes=['船队靠岸。','传令官带来坏消息。','长廊尽头挂着雨衣。总督命人复核船号。港口这夜灯火通明。']
  assert.ok(!trace(notes).includes('雨衣'))
  assert.ok(!trace(notes.with(2,notes[2].replace('总督','他'))).includes('雨衣'))
})
test('a changed observation refreshes local context even if an old conclusion remains verbatim',()=>{
  const start=cards(inferred.with(1,'队长据此判断游客已经离开，却没有排除他们仍在附近。'))
  const [old]=projectPlots({beats:[{title:'潮汐',chapters:start}]}).beats
  const changed=refreshPlot(old,cards(inferred))
  assert.ok(changed.note.includes('新脚印'))
  const correction=inferred.with(1,inferred[1].replace('有新脚印','只有前天的脚印'))
  assert.ok(refreshPlot(changed,cards(correction)).note.includes('前天的脚印'))
  const mine={...old,note:'搜救有了新发现。'}
  assert.equal(refreshPlot(mine,cards(inferred)).note,mine.note)
  const prompt=start.map(c=>({...c,note:c.note+'\n写作提醒：让读者看到新脚印。'}))
  assert.equal(refreshPlot(old,prompt).note,old.note)
})
test('a quotation embedded in a denial is not an unchanged supporting sentence',()=>{
  const before=cards(['围墙倒了。','小雨过桥。','天快黑了。'])
  const [old]=projectPlots({beats:[{chapters:before}]}).beats
  const modified=before.with(1,{...before[1],note:'并非小雨过桥。'})
  assert.ok(refreshPlot(old,modified).note.includes('并非小雨过桥。'))
})
test('a projected synopsis stays within the board limit and does not spill across a plot boundary',()=>{
  const long='潮'.repeat(318)+'。'
  const basis='海'.repeat(83)+'。',landmark='她据此决定'+ '水'.repeat(308)+'。'
  const rows=cards([long,basis+landmark,'鱼'.repeat(318)+'。','木片被扔回水中。'])
  const board=validateBoard({...emptyBoard(),mode:'planning',beats:[
    {id:'one',title:'救援',status:'current',chapters:rows.slice(0,3)},
    {id:'two',title:'复位',status:'planned',chapters:rows.slice(3)}
  ]})
  const projected=projectPlots(board)
  assert.deepEqual(validateBoard(projected),projected)
  assert.ok(projected.beats[0].note.length<=1000)
  assert.ok(projected.beats[0].note.includes(landmark))
  assert.ok(!projected.beats[0].note.includes(basis))
  assert.equal(projected.beats[1].note,rows[3].note)
})

test('a direct reaction can complete an action but must not reach across a missing source',()=>{
  const note='孩子突然敲响大钟。守门人闻声赶到，钥匙还在门上。'
  assert.ok(trace(['码头开门了。',note,'船已驶出视野。']).includes(note))
  const early='远处有一片树林。',late='法官据此决定延期宣判。'
  for(const gap of ['','云'.repeat(321)+'。']){
    const plot=trace(['证人缺席。',early+'\n'+gap+late,'后排的人散去。'])
    assert.equal(plot.includes(early),!gap)
  }
  const cut=cards(['走廊里有鞋印。','老白决定暂停搜查。','院内无人。','法官据此判他有罪。'])
  assert.ok(synopsis(cut).includes('院内无人'))
  cut[3].number+=2
  assert.ok(!synopsis(cut).includes('院内无人'))
})
test('automated summaries follow a changed pivot even if every former sentence is still present',()=>{
  const chapters=cards(['鸽子飞走。','仓库大门敞开。','守卫来到河边。','镇上炊烟袅袅。','天黑了。'])
  const [before]=projectPlots({beats:[{chapters}]}).beats
  const newer=chapters.with(1,{...chapters[1],note:'仓库大门敞开。管家决定闭门谢客。'})
  assert.ok(plotLandmarks(chapters).every(p=>newer.some(c=>c.note.includes(p.text))))
  assert.notEqual(before.note,synopsis(newer))
  assert.equal(refreshPlot(before,newer).note,synopsis(newer))
})
test('appending a writing instruction to chapter 103 preserves all summaries and other cards',()=>{
  const rows=cards([...inferred,'码头决定停航。','船员前来报到。']).map((c,i)=>({...c,number:101+i}))
  const board=projectPlots(validateBoard({...emptyBoard(),mode:'planning',beats:[
    {id:'one',title:'搜救',status:'current',chapters:rows.slice(0,4)},
    {id:'two',title:'返工',status:'planned',chapters:rows.slice(4)}
  ]}))
  const note=rows[2].note+'\n写作提醒：用一个动作收住这一章，留住人物没有说出口的话。'
  const {draft}=stageEdits({focus:{number:103},edit:{board,numbers:[103]}},board,[{number:103,note}])
  const expected=structuredClone(board)
  expected.beats[0].chapters[2].note=note
  assert.deepEqual(draft,expected)
  assert.ok(draft.beats.every(b=>b.note===synopsis(b.chapters)))
  const older={...board.beats[0],note:board.beats[0].note.replace('礁滩上有新脚印，岩洞里却没有人。','')}
  assert.notEqual(older.note,board.beats[0].note)
  assert.equal(refreshPlot(older,draft.beats[0].chapters).note,older.note)
})

test('track an identified object within the plot across unrelated intervening chapters',()=>{
  const notes=['失踪案移送侦查。','乘务员捡到一张行李票。','站台腾空。','车队决定封闭旧路。','站长通知乘客改道。','行李票经查验，终于交给车主。']
  const plot=trace(notes)
  assert.ok(plot.includes(notes[1]))
  assert.ok(plot.includes(notes[3]))
  for(const other of [
    '他没能买到一张行李票，只好徒步。',
    '站长说：“我有一张行李票。”',
    '她差点捡到一张行李票。',
    '他捡到一张行李票，验明确为赝品。'
  ])assert.ok(!trace(notes.with(1,other).with(5,'行李票由物主送到，鉴定为真品。')).includes(other))
  assert.ok(!trace(notes.with(5,'行李票箱失火。')).includes('乘务员'))
})
test('preserve a local antecedent for a decision and a change of narrative frame',()=>{
  const a=['起雾了。','领航员困在岸上，无法上船。他决定从岸上指挥。','船长接受了指示。']
  assert.ok(trace(a).includes(a[1]))
  const b=['她梦见姐姐在船上失踪。','醒来时她正坐在窗前。她决定前往码头。','姐姐伸手接过行李。']
  assert.ok(trace(b).includes(b[1]))
})
test('adjacent cause with a second named participant still needs the introduction',()=>{
  const notes=['档案室重开。','外婆取出一盒底片。调查员将底片与信封交给家属，决定保留副本。','有关方面否认曾经拍摄。']
  assert.ok(trace(notes).includes(notes[1]))
})

test('editor notes are not story events, including notes appended inside a paragraph',()=>{
  const spoken='管事说：“我有两条。写作提醒：信末不能署名。”'
  for(const marker of ['写作提示：','写作提醒：','作者备注：','【写作要求】']){
    const content='木筏靠岸。'+spoken
    const note=content+marker+'本章先不揭开来信人的身份。后文再补。'
    const [card]=cards([note])
    assert.equal(synopsis([card]),content)
    const revised=note+'\n天亮后，孩子拿到了信。'
    const summary=synopsis(cards([revised]))
    assert.ok(summary.includes('天亮后'))
    assert.ok(!summary.includes('后文再补'))
  }
})

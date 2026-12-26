import test from 'node:test'
import assert from 'node:assert/strict'
import {projectPlots,plotLandmarks,refreshPlot,synopsis} from '../src/plot-synopsis.js'
import {renderChapterReply} from '../src/chapter-work.js'
import {emptyBoard,validateBoard} from '../src/board.js'
import {stageEdits} from '../src/planning-batches.js'

function book(){
  const rows=['守备若不撤兵，船队便无法进港。','船夫拒绝渡客。','城外点起了灯。','渡客决定步行。','码头上已无人等船。']
  const chapters=rows.map((note,i)=>({id:'c'+i,title:'短章'+i,note,number:8+i,status:i?'planned':'current'}))
  return validateBoard({...emptyBoard(),mode:'planning',beats:[
    {id:'a',title:'阻拦',status:'current',note:'所有人都能进港。',chapters:chapters.slice(0,3)},
    {id:'b',title:'离开',status:'planned',note:'船夫拒绝渡客。',chapters:chapters.slice(3)}
  ]})
}

test('a moved beat stays in the selected outline for comparison, not in an unrelated displayed plot',()=>{
  const original=book(),board=projectPlots(original)
  const [left,right]=board.beats
  assert.equal(original.beats[1].note,'船夫拒绝渡客。')
  assert.equal(left.note,'守备若不撤兵，船队便无法进港。船夫拒绝渡客。城外点起了灯。')
  assert.equal(right.note,'渡客决定步行。码头上已无人等船。')
  assert.deepEqual(validateBoard(board),board)
  for(const beat of board.beats)for(const line of plotLandmarks(beat.chapters)){
    assert.ok(beat.chapters.find(c=>c.number===line.chapter).note.includes(line.text))
  }
  const text=renderChapterReply({revision:3,board},emptyBoard())
  for(const beat of board.beats)assert.ok(text.includes(beat.note))
  assert.doesNotMatch(text,/所有人都能进港/)
})

test('source annotations and writing reminders are not events. Keep quoted conditions intact',()=>{
  const a={number:1,title:'起',note:'【原案】她点了灯。【章内事件】她说：“雾没散。今天不能开船。”【依据】她开过船。'}
  assert.equal(synopsis([a]),'她说：“雾没散。今天不能开船。”')
  assert.equal(synopsis([{...a,note:'一封急报送到。守将不信。'}]),'一封急报送到。守将不信。')
  const b={...a,note:'她没有登船。\n写作提醒：别写出她的心思。'}
  assert.equal(synopsis([b]),'她没有登船。')
  assert.equal(synopsis([{...a,note:'【依据】猜测。'}]),'起')
  assert.equal(synopsis([{...a,note:'非常长'.repeat(500)}]),'起')
})

test('a focused repair refreshes only a lost backing event. A note, an unrelated plot and a custom synopsis stay put',()=>{
  const original=projectPlots(book()),old=original.beats[0]
  const update=note=>stageEdits({focus:{number:9},edit:{board:original,numbers:[9]}},original,[{number:9,note}]).draft
  assert.equal(update('船夫拒绝渡客。\n写作提醒：以动作收尾。').beats[0].note,old.note)
  const corrected=update('船夫同意渡客。')
  assert.match(corrected.beats[0].note,/同意/)
  assert.doesNotMatch(corrected.beats[0].note,/拒绝/)
  assert.deepEqual(corrected.beats[1],original.beats[1])
  const mine={...old,note:'作者的保留说明'}
  assert.equal(refreshPlot(mine,corrected.beats[0].chapters).note,mine.note)
})

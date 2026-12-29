import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewResults} from '../src/evidence-review.js'

const end='第六章末，松乔还在现场吗？',start='第六章开头，松乔是否在场？'
function assess({text,quote=text,question=end,reason='松乔本人仍在现场。',next,others=[]}){
  const paragraphs=[text,...next?[next]:[]].map((text,i)=>({paragraph:9+i,text}))
  const citations=[{chapter:6,paragraph:9,quote},...others]
  const candidate={basis:{chapters:[{number:6,paragraphs}],checks:[{question,citations}]}}
  return reviewResults({contract:{checks:[question]},candidate,
    evidenceReview:[{index:1,passage:quote,verdict:'supported',reason}]})[0]
}
for(const row of [
  {text:'松乔曾在现场点过名。'},
  {text:'松乔并不在现场。'},
  {text:'松乔没到场，来的是米乐。'},
  {text:'米乐在场，松乔却已离开。'},
  {text:'松乔不在场，米乐在场。',quote:'米乐在场'},
  {text:'厂长回忆松乔在场的那天，米乐此时正在门口。',quote:'松乔在场'},
  {text:'松乔在场。目击者随即撤回了这句话。',quote:'松乔在场'},
  {text:'松乔在现场。随后松乔离开了。',quote:'松乔在现场'},
  {text:'松乔在场。',next:'松乔已经离席，米乐留下。'},
  {text:'松乔在大厅门口签了字。',next:'随后松乔走出大厅。',question:'第6章结束时，松乔还在大厅吗？'},
  {text:'米乐替松乔签了名。',question:'第六章开头，松乔有没有到场？'},
  {text:'米乐转述松乔已经到场的消息。',reason:'松乔已经到场。'},
  {text:'一刻钟后，松乔才赶到现场。',question:start},
  {text:'松乔曾经在场。',question:'第六章章末，松乔本人是否在场？',reason:'可以确认松乔在场。'}
])test('do not certify current attendance from '+row.text+(row.next??''),()=>{
  const result=assess(row)
  assert.equal(result.verdict,'partial')
  assert.equal(result.passage,row.quote??row.text)
  assert.doesNotMatch(result.reason,/确定.*未到|确认.*已离开/)
})
for(const row of [
  {text:'松乔还在现场等候。'},
  {text:'米乐不在场，松乔在场。'},
  {text:'米乐曾在场，松乔此刻还在现场。'},
  {text:'米乐回忆起旧事，松乔就在门口等他。'},
  {text:'米乐离开了，松乔仍在场。'},
  {text:'松乔没有离开，仍在现场。'},
  {text:'松乔在场。米乐收回了他的提案。',quote:'松乔在场'},
  {text:'松乔在场。',next:'米乐离开了房间。'},
  {text:'松乔在场。',next:'松乔刚要离开，却被拦住了。'},
  {text:'松乔在场。',next:'松乔离开后又折返回来，守在原地。'},
  {text:'松乔在场。',next:'松乔离开了。',question:start},
  {text:'当年松乔在现场。',question:'第6章记载谁当年曾在现场？',reason:'松乔当年在场。'},
  {text:'据说松乔在场。',reason:'仅为转述，不能确认松乔在场。'},
  {text:'松乔不在场。',reason:'松乔不在场。'},
  {text:'曾经松乔不在场。后来松乔到场。',quote:'后来松乔到场'}
])test('retain a valid answer about '+row.text+(row.next??'')+row.question,()=>{
  assert.equal(assess(row).verdict,'supported')
})

test('follow the named subject through the end of the chapter, not a conditional exit or a different person',()=>{
  for(const [text,quote,verdict] of [
    ['松乔在场。如果松乔离开，就由另一人接手。','松乔在场','supported'],
    ['松乔在场，米乐并不在场。','松乔在场','supported'],
    ['米乐并不在场，松乔坐在席上。','米乐并不在场，松乔坐在席上','supported'],
    ['松乔就在门口，如果明天有雨就带伞。','松乔就在门口','supported'],
    ['如果会议取消，松乔会在场。','松乔会在场','partial'],
    ['松乔在场的说法已被撤回。','松乔在场','partial'],
    ['松乔离开后，松乔重新回到现场。','松乔重新回到现场','supported']
  ])assert.equal(assess({text,quote}).verdict,verdict,text)
  assert.equal(assess({text:'松乔还在现场。午后松乔已不在场。',quote:'松乔还在现场',question:start}).verdict,'supported')
})

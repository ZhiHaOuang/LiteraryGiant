import test from 'node:test'
import assert from 'node:assert/strict'
import {scopeFindings,manuscriptFindings} from '../src/manuscript-continuity.js'
import {reviewResults} from '../src/evidence-review.js'
import {checkedConflicts,continuityFindings} from '../src/story-continuity.js'

const source=[{number:7,paragraphs:[
  {paragraph:1,text:'第一类是鸣响型。曲音、北石和阿离都属于这个大类。特点是力量能离开自身生效。'},
  {paragraph:2,text:'第二类是塑形型。例如余笙和司宁。施展方式通过接触目标实现，转化过程缓慢。'}
]}]
const care=(note,s=source)=>scopeFindings([{number:14,note}],s)

test('a named counterexample in the same source defeats a blanket condition even when the outline was accepted',()=>{
  for(const note of ['余笙与北石都必须接触目标才能施展。','余笙的塑形、曲音和阿离的声音开始测试；各项都须接触施放、耗时递增。','阿离必须接触目标才能启动。']){
    const [hit]=care(note)
    assert.equal(hit.earlier,7)
    assert.equal(hit.paragraph,1)
    assert.ok(source[0].paragraphs[0].text.includes(hit.prior))
    assert.ok(note.includes(hit.passage))
    const rows=[{number:14,note}]
    assert.equal(checkedConflicts([hit],rows,undefined,source).length,1)
    assert.equal(continuityFindings(rows,[],source)[0].kind,'source')
  }
  const earlier=[{number:27,paragraphs:[{paragraph:1,text:'例如松风和暮雪。可以隔空施展术法。'}]}]
  assert.equal(scopeFindings([{number:38,note:'暮雪须接触目标。'}],earlier).length,1)
  assert.equal(care('暮雪须接触目标。',earlier).length,0)
})

test('no warning inferred from silence, a second group, a quote, beliefs, a correction, exceptions or evidence notes',()=>{
  for(const note of ['余笙和司宁必须接触目标才能施展。','北石负责观察，余笙须接触目标后再开始。','北石向余笙喊话；司宁和余笙都必须接触目标。','北石并非必须接触目标。','她误以为北石必须接触目标。','据说曲音需要接触目标。','只要阿离必须接触目标，便会失手。','北石这次必须接触目标。','北石受限于灰雾，必须接触目标。','【来源】北石必须接触目标。','北石和曲音远程施展能力。','其他人都须接触施放。'])
    assert.deepEqual(care(note),[],note)
  assert.deepEqual(care('北石必须接触目标。',[{number:7,paragraphs:[{paragraph:1,text:'据传北石的能力可以隔空施展。'}]}]),[])
  assert.deepEqual(care('北石必须接触目标。',[{number:7,paragraphs:[{paragraph:1,text:'包括北石和曲音。'}]}]),[])
  assert.ok(manuscriptFindings([{number:8,note:'司宁隔空施展能力。'}],source).length)
})

test('a real quotation does not turn testimony or memory into present attendance',()=>{
  function decide(quote,reason,question='北石此时是否在场？'){
    return reviewResults({contract:{checks:[question]},candidate:{basis:{checks:[{question,citations:[{quote}]}]}},
      evidenceReview:[{index:1,passage:quote,verdict:'supported',reason}]})[0]
  }
  for(const quote of ['众人回忆北石推门的往事。','传闻北石到了。','如果北石还在就好了。','当年北石在此值守。']){
    assert.equal(decide(quote,'可确认北石当前在场。').verdict,'partial')
    assert.equal(decide(quote,'这是间接说法，不能确认北石在场。').verdict,'supported')
    assert.equal(decide(quote,'传言说他在场。','传言说了什么？').verdict,'supported')
  }
  assert.equal(decide('据说北石此时正在河边。','未交代身世，但可以断定他本人在场。').verdict,'partial')
  assert.equal(decide('船工转述北石现在仍在河边。','仅是证词，不能确认他在场。').verdict,'supported')
  assert.equal(decide('此时北石走上城楼。','北石正在城楼。').verdict,'supported')
})


test('a clipped witness quote is read inside its source paragraph and cannot reverse a denial',()=>{
 function decide(text,quote='许言在场',reason='许言本人在场。'){
   const question='许言现在是否在场？'
   const citations=[{chapter:3,paragraph:4,quote}]
   const chapters=[{number:3,paragraphs:[{paragraph:4,text}]}]
   return reviewResults({contract:{checks:[question]},candidate:{basis:{chapters,checks:[{question,citations}]}},
     evidenceReview:[{index:1,passage:'许言在场',verdict:'supported',reason}]})[0].verdict
 }
 for(const text of ['守卫从未见过许言在场。','侍者否认曾亲眼看见许言在场。','证人没有看到许言在场。','暗探未能确认许言在场。','侍者转述那天许言在场。','士兵并未亲眼见到许言在场。']){
   assert.equal(decide(text),'partial',text)
   assert.equal(decide(text,text),'partial',text)
   assert.equal(decide(text,text,'这不足以证明许言在场。'),'supported',text)
 }
 for(const text of ['守卫亲眼看见许言在场。','守卫没看见陶羽在场，许言在场。','许言在场，但未发言。','驿使没有到来，许言在场。','有人转述了垮桥的经过。许言在场。','守卫没有看见信使，许言在场。']){
   assert.equal(decide(text),'supported',text)
 }
})

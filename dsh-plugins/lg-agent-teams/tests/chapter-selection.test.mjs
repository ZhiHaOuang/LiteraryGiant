import test from 'node:test'
import assert from 'node:assert/strict'
import {requestedChapters} from '../src/chapter-selection.js'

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

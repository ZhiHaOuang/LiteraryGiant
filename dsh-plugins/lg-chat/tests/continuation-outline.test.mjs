import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {continuationOutline} from '../src/plan-file.js'

const body='# 第一幕 暗涌（101–110）\n| 章 | 标题 | 核心事件 |\n| --- | --- | --- |\n| 102 | 回信 | 她拆开信封。 |\n| 101 | 灯塔 | 船靠岸。 |\n'
test('continuation reads one matching numeric proposal, never an arbitrary file, archive, symlink or oversized note',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'lg-continuation-')))
  const dir=join(root,'plans'),books={list:()=>[{path:root}]}
  mkdirSync(dir)
  const read=()=>continuationOutline(root,100,books)
  writeFileSync(join(dir,'other.md'),body)
  writeFileSync(join(dir,'plan-111-120.md'),body)
  assert.equal(read(),null)
  symlinkSync(join(dir,'other.md'),join(dir,'plan-101-110.md'))
  assert.equal(read(),null)
  writeFileSync(join(dir,'plan-101-120.md'),body)
  assert.equal(continuationOutline(root,100,{list:()=>[{path:root,archived:true}]}),null)
  assert.equal(continuationOutline(root,100,{list:()=>[]}),null)
  const prior=read()
  assert.equal(prior.file,'plans/plan-101-120.md')
  assert.equal(prior.approval,'candidate')
  assert.deepEqual(prior.chapters.map(c=>c.number),[101,102])
  writeFileSync(join(dir,'plan-101-120.md'),body+'\n候选已变化')
  assert.notEqual(read().sha256,prior.sha256)
  writeFileSync(join(dir,'plan-101-120.md'),body+'x'.repeat(192*1024))
  assert.equal(read(),null)
})

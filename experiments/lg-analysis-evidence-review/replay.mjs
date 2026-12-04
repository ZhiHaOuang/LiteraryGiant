import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lookup } from './evidence.mjs'
import { buildReviewRequest } from './policy.mjs'

const run = process.argv[2]
if (!run) throw new Error('请指定本次实验的归档目录。')
function read(...parts) {
  return JSON.parse(readFileSync(join(run, ...parts), 'utf8'))
}

const phases = [
  { name: 'dev', drafts: 'dev', arms: 'ABCPDE', repeats: 1 },
  { name: 'replay', drafts: 'dev', arms: 'VT', repeats: 1 },
  { name: 'repair', drafts: 'repair', arms: 'CPDEVT', repeats: 2 },
]
let requests = 0
let receipts = 0
for (const phase of phases) {
  const cases = read('data', phase.name + '.json')
  for (const [id, snapshot] of Object.entries(cases)) {
    for (let rep = 1; rep <= phase.repeats; rep++) {
      const draft = read('live', phase.drafts, 'cells', id + '-P-' + rep, 'cell.json').text
      const evidence = lookup(snapshot, snapshot, draft)
      for (const arm of phase.arms) {
        const cell = ['live', phase.name, 'cells', id + '-' + arm + '-' + rep]
        const expected = buildReviewRequest(snapshot, arm, draft, evidence)
        assert.equal(read(...cell, 'wire.json').messages[0].content[0].text, expected, cell.join('/'))
        if (arm === 'E' || arm === 'T') {
          assert.deepEqual(read(...cell, 'evidence.json'), evidence, cell.join('/'))
          receipts++
        }
        requests++
      }
    }
  }
}
console.log('已重建 %d 份模型任务正文及 %d 份引文回执。', requests, receipts)

import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup, parseDraft, versionOf } from './evidence.mjs'
import { buildReviewRequest } from './policy.mjs'

const snapshot = { book: '实验稿', prior: ['送来四张蓝票', '签收'], target: ['柜里有六张蓝票', '次日'] }
snapshot.version = versionOf(snapshot)
const pair = { claim: '票数', prior: 'P01', priorQuote: '送来四张', target: 'T01', targetQuote: '五张' }
const draft = JSON.stringify({ pairs: [pair, pair] })

test('书稿和版本绑定，原文变更使旧定位失效', () => {
  assert.throws(() => lookup(snapshot, { ...snapshot, book: '另一本' }, draft))
  assert.throws(() => lookup(snapshot, { ...snapshot, version: '旧版' }, draft))
  assert.throws(() => lookup({ ...snapshot, prior: ['改'] }, snapshot, draft))
})

test('原句逐字核对，邻段去重、分侧并按原文顺序返回', () => {
  const result = lookup(snapshot, snapshot, draft)
  assert.deepEqual(result.rows.map(row => row.id), ['P01', 'P02', 'T01', 'T02'])
  assert.deepEqual(result.checks.map(check => check.status), ['exact', 'quote_differs', 'exact', 'quote_differs'])
  const end = JSON.stringify({ pairs: [{ ...pair, prior: 'P02', target: '', priorQuote: '' }] })
  const selected = lookup(snapshot, snapshot, end)
  assert.deepEqual(selected.rows.map(row => row.id), ['P01', 'P02'])
  assert.deepEqual(selected.checks.map(check => check.status), ['no_quote', 'no_anchor'])
})

test('空候选、坏格式和越界不会获得额外原文', () => {
  for (const text of ['null', 'bad', '{"pairs":[null]}', JSON.stringify({ pairs: Array(4).fill(pair) })]) {
    assert.equal(parseDraft(text), null)
    assert.equal(lookup(snapshot, snapshot, text).status, 'unreadable_draft')
  }
  assert.equal(lookup(snapshot, snapshot, '{"pairs":[]}').status, 'no_candidates')
  const rejected = lookup(snapshot, snapshot, JSON.stringify({ pairs: [{ ...pair, prior: 'T01', target: 'T99' }] }))
  assert.deepEqual(rejected.rows, [])
  assert.deepEqual(rejected.checks.map(check => check.status), ['unknown_id', 'unknown_id'])
})

test('两种终审各自只增加原文核验回执，共用同一份初读', () => {
  const evidence = lookup(snapshot, snapshot, draft)
  const make = arm => buildReviewRequest(snapshot, arm, draft, evidence)
  const receipt = '\n【已核验的原文定位；核对的是引文位置，冲突与否仍需判断】\n' + JSON.stringify(evidence)
  assert.equal(make('E').replace(receipt, ''), make('D'))
  assert.equal(make('T').replace(receipt, ''), make('V'))
  assert.ok(make('V').startsWith(make('D') + '\n【终审判断】'))
  assert.ok(make('D').includes(draft))
  assert.ok(make('A').endsWith('找出里面的问题'))
  assert.throws(() => make('X'))
})

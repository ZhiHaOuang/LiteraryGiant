import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { browseAbstract } from '../src/abstract-library.js'
import { sections } from '../src/abstract-schema.js'

const person = { pattern_id: 'CA_01', library: 'CharacterArc', pattern_name: '守门人的抉择', evidence_tier: 'book_evidence', review_status: 'needs_cross_book_support' }
const plot = { pattern_id: 'EL_01', library: 'EventsLibrary', pattern_name: '开门之后' }
const world = { pattern_id: 'WV_01', library: 'Worldview', pattern_name: '钥匙规则' }
function fixture() {
  const libraryRoot = mkdtempSync(join(tmpdir(), 'lg-abstract-')), root = join(libraryRoot, 'AbstractLibrary')
  mkdirSync(root)
  function write(name, value) {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : Array.isArray(value)
      ? value.map(row => JSON.stringify(row)).join('\n') + '\n' : JSON.stringify(value))
  }
  const run = (action, id, config = {}, signal) => browseAbstract({ libraryRoot, ...config }, { action, id }, signal)
  return { root, write, run }
}

test('overview uses the five source libraries and counts distinct instances and books from the real index', async () => {
  const f = fixture()
  f.write('pattern_index.jsonl', [person, plot, world, { ...plot, library: 'PayoffAngst', pattern_id: 'PA_01' },
    { ...plot, library: 'EmotionRhythm', pattern_id: 'ER_01' }])
  const source = { pattern_id: person.pattern_id, library: person.library, instance_id: 'i1', book_id: 'book-a', source_summary: '守在门外' }
  f.write('instance_index.jsonl', [source, source, { ...source, instance_id: 'i2' }, { ...source, instance_id: 'i3', book_id: 'book-b' }])
  const overview = await f.run('overview')
  assert.equal(overview.warnings.length, 0)
  assert.deepEqual(sections.map(section => overview.patterns.filter(row => section.libraries.includes(row.library)).length), [1, 3, 1])
  assert.equal(overview.patterns[0].instances, 3)
  assert.deepEqual(overview.patterns[0].books, ['book-a', 'book-b'])
  assert.equal(overview.patterns[0].example, '守在门外')
  assert.equal(overview.patterns[2].instances, 0)
  assert.deepEqual(await f.run('overview', undefined, { libraryRoot: f.root }), overview)
})

test('pattern detail shows typed structure, structured instances, provenance and both directions of indexed relations', async () => {
  const f = fixture()
  f.write('pattern_index.jsonl', [plot, person, world])
  f.write('CharacterArc/patterns/CA_01/pattern.json', { ...person, definition: '经过选择而改变', turning_choice: '打开门',
    required_conditions: ['掌握钥匙'], failure_risks: ['选择没有代价'], raw_text: 'PRIVATE' })
  f.write('instance_index.jsonl', [{ ...person, instance_id: 'ex1', source_summary: '第一次开门', book_slug: 'book-a', plot_id: 'p1',
    source_ref: { supporting_plot_ids: ['p1', 'p2'] }, instance_card: { portable_core: ['让行动表明变化'],
      arc_path: { arc_nodes: [{ phase: '危机', choice: '交钥匙', content: 'PRIVATE' }] },
      implementation_details: ['PRIVATE'], source_locked_details: ['PRIVATE'] } }])
  f.write('cross_library_relations.jsonl', [
    { source_pattern_id: plot.pattern_id, target_pattern_id: person.pattern_id, relation_status: 'weak', why_not_stronger: '同一实例' },
    { source_pattern_id: person.pattern_id, target_pattern_id: world.pattern_id, relation_status: 'candidate' },
    { source_pattern_id: person.pattern_id, target_pattern_id: 'unindexed' }])
  const detail = await f.run('pattern', person.pattern_id)
  assert.deepEqual(detail.fields, { turning_choice: '打开门' })
  assert.equal(detail.definition, '经过选择而改变')
  assert.deepEqual(detail.conditions, ['掌握钥匙'])
  assert.equal(detail.review, 'needs_cross_book_support')
  assert.equal(detail.file, 'CharacterArc/patterns/CA_01/pattern.json')
  assert.deepEqual(detail.cases[0], { id: 'ex1', name: '第一次开门', book: 'book-a', plots: ['p1', 'p2'],
    fields: { arc_path: { arc_nodes: [{ phase: '危机', choice: '交钥匙' }] }, portable_core: ['让行动表明变化'] } })
  assert.deepEqual(detail.relations.map(r => [r.name, r.outgoing, r.status]), [['开门之后', false, 'weak'], ['钥匙规则', true, 'candidate']])
  assert.doesNotMatch(JSON.stringify(detail), /PRIVATE/)
})

test('missing indexes, absent details, malformed lines and mismatched files are distinguishable', async () => {
  const f = fixture()
  assert.match((await f.run('overview')).warnings.join(), /未找到/)
  f.write('pattern_index.jsonl', 'broken\n' + JSON.stringify(world) + '\n')
  const overview = await f.run('overview')
  assert.equal(overview.patterns[0].instances, null)
  assert.match(overview.warnings.join(), /缺少实例总索引/)
  assert.match(overview.warnings.join(), /跳过 1 行/)
  const missing = await f.run('pattern', world.pattern_id)
  assert.match(missing.warnings.join(), /明细文件缺失/)
  assert.equal(missing.file, 'pattern_index.jsonl')
  const folder = 'Worldview/patterns/WV_01/'
  f.write(folder + 'instances.jsonl', [{ ...world, instance_id: 'ex', instance_card: { rule_application: { cost: '持钥者承担责任' } } }])
  assert.equal((await f.run('pattern', world.pattern_id)).cases[0].fields.rule_application.cost, '持钥者承担责任')
  f.write(folder + 'pattern.json', person)
  await assert.rejects(f.run('pattern', world.pattern_id), /与索引不一致/)
})

test('only indexed local pattern files can be read, and reads obey the configured budgets and abort signal', async () => {
  const f = fixture()
  f.write('pattern_index.jsonl', [person, plot])
  await assert.rejects(f.run('pattern', 'missing'), /找不到/)
  await assert.rejects(f.run('pattern', '../other'), /标识无效/)
  await assert.rejects(f.run('overview', undefined, { maxBytes: 10 }), /读取上限/)
  await assert.rejects(f.run('overview', undefined, {}, AbortSignal.abort()), { name: 'AbortError' })
  const outside = mkdtempSync(join(tmpdir(), 'lg-abstract-unrelated-'))
  writeFileSync(join(outside, 'pattern.json'), JSON.stringify(person))
  mkdirSync(join(f.root, 'CharacterArc/patterns'), { recursive: true })
  symlinkSync(outside, join(f.root, 'CharacterArc/patterns/CA_01'))
  await assert.rejects(f.run('pattern', person.pattern_id), /库内的普通文件/)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pluginEntries} from '../scripts/clients.mjs'
import {affectedPlugins, testFiles} from '../scripts/check.mjs'

test('target selection rejects misspellings and paths before any build', () => {
  assert.throws(() => pluginEntries(['lg-planning', 'lg-planing']), /未知 LG 插件/)
  assert.throws(() => pluginEntries(['../lg-books']), /未知 LG 插件/)
  assert.deepEqual(pluginEntries(['lg-review']), [{id:'lg-review'}])
})

test('review edits also check the clients that bundle its UI and their tests', async () => {
  const entries = await affectedPlugins(['lg-review'])
  const files = testFiles(entries)
  for (const id of ['lg-review', 'lg-planning', 'lg-reading-review', 'lg-workflows']) {
    assert.ok(entries.some(entry => entry.id === id), id)
    assert.ok(files.some(file => file.startsWith(id + '/tests/')), id)
  }
  assert.ok(files.includes('tests/client.test.mjs'))
  assert.ok(!entries.some(entry => entry.id === 'lg-brand'))
})

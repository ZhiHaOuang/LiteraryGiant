import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pluginHost } from '../../tests/plugin-host.mjs'
import { ToolsService } from '@deepseek-ai/dsh-tools'
import * as plugin from '../index.js'

test('Cordis API and native DSH tools share book scope and unload together', async t => {
  const book = mkdtempSync(join(tmpdir(), 'lg-reference-host-'))
  mkdirSync(join(book, 'ReferenceLibrary')); writeFileSync(join(book, 'ReferenceLibrary/reference.txt'), '信任冲突需要人物动机支持。')
  let shared=''
  const {ctx, routes, post} = await pluginHost(t, {
    literaryBooks: {list: () => [{path: book}], libraryRoot: () => shared},
    workingDirectory: {ensure: async () => book},
    systemPrompt: {tools: () => () => {}},
  })
  const registry = ctx.plugin(ToolsService, {}); await registry.await()
  const tools = ctx.get('tools')
  const fiber = ctx.plugin(plugin, {}); await fiber.await()
  try {
    assert.deepEqual(tools.schemas().map(schema => schema.name).sort(), ['literary_reference', 'literary_search'])
    const result = await tools.get('literary_search').execute({ query: '信任冲突' }, { agent: {}, signal: new AbortController().signal })
    assert.equal(result.hits.length, 1)
    const reference = await tools.get('literary_reference').execute({ citation: result.hits[0].citation }, { agent: {} })
    assert.match(reference.text, /人物动机/)
    await assert.rejects(tools.get('literary_search').execute({ query: '信任冲突' }, {}), /会话/)
    const call = body => post('library', body)
    assert.equal((await (await call({ action: 'search', path: book, query: '信任冲突' })).json()).value.hits.length, 1)
    assert.equal((await call({ action: 'search', path: '/unregistered', query: '信任冲突' })).status, 400)
    shared=join(book,'Shared');mkdirSync(join(shared,'AbstractLibrary'),{recursive:true})
    writeFileSync(join(shared,'AbstractLibrary/pattern_index.jsonl'),JSON.stringify({pattern_id:'shared',summary:'共享节奏'})+'\n')
    assert.equal((await tools.get('literary_search').execute({query:'共享节奏'},{agent:{},signal:new AbortController().signal})).hits[0].id,'shared')
    assert.equal((await call({ action: 'write', path: book })).status, 400)
  } finally { await fiber.dispose() }
  assert.equal(ctx.get('literaryLibrary'), undefined); assert.equal(routes.size, 0); assert.equal(tools.definitions().length, 0)
  await registry.dispose()
})

test('abstract browser opens without a bookshelf, dashboard or tool services and follows the current Library setting', async t => {
  const root = mkdtempSync(join(tmpdir(), 'lg-abstract-host-')), other = join(root, 'other')
  for (const [path, id] of [[root, 'first'], [other, 'second']]) {
    mkdirSync(join(path, 'AbstractLibrary'), { recursive: true })
    writeFileSync(join(path, 'AbstractLibrary/pattern_index.jsonl'), JSON.stringify({ library: 'Worldview', pattern_id: id }) + '\n')
  }
  const {ctx, routes, post} = await pluginHost(t)
  const fiber = ctx.plugin(plugin, { libraryRoot: root }); await fiber.await()
  const overview = async () => {
    const response = await post('library/abstract', {action:'overview',path:other,libraryRoot:other})
    assert.equal(response.status, 200)
    return (await response.json()).value.patterns[0].id
  }
  try {
    assert.equal(await overview(), 'first')
    assert.equal(routes.has('/api/lg/library'), false)
    const bookService = ctx.plugin(c => c.provide('literaryBooks', { list: () => [], libraryRoot: () => other }))
    await bookService.await()
    assert.equal(await overview(), 'second')
    await bookService.dispose()
    assert.equal(await overview(), 'first')
  } finally { await fiber.dispose() }
  assert.equal(routes.size, 0)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { bookHost } from '../../tests/plugin-host.mjs'
import * as memory from '../../lg-memory/index.js'
import * as context from '../index.js'

test('Cordis API and real ToolsService expose bounded context and release registrations on reload', async t => {
  const {ctx, path, routes, bookApi} = await bookHost(t)
  await ctx.plugin(memory).await()
  const api = bookApi('context')
  let plugin = ctx.plugin(context); await plugin.await()
  const options = { audience: 'author', documents: [6] }, result = await api({ action: 'build', options })
  assert.equal(result.ok, true); assert.equal(result.value.payload.items[0].id, 6)
  assert.equal((await api({ action: 'documents' })).value.length, 7)
  assert.equal((await api({ action: 'build', path: '/unregistered', options })).ok, false)
  assert.equal(ctx.get('tools').schemas().find(t => t.name === 'literary_context').parameters.required.includes('options'), true)
  const toolResult = await ctx.get('tools').get('literary_context').execute({ options }, { agent: {}, signal: new AbortController().signal })
  assert.deepEqual(toolResult.receipt, result.value.receipt)
  await plugin.dispose(); assert.equal(ctx.get('literaryContext'), undefined); assert.equal(routes.has('/api/lg/context'), false)
  assert.equal(ctx.get('tools').get('literary_context'), undefined)
  plugin = ctx.plugin(context); await plugin.await()
  assert.equal(ctx.get('literaryContext').verify(path, result.value.receipt), true)
  await plugin.dispose()
  assert.equal(routes.has('/api/lg/context'), false)
})

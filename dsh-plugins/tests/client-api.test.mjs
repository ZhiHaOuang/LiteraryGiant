import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previewChange, requestValue} from '../shared/client-api.js'
import {requestBooks, requestTeams} from '../lg-dashboard/src/api.js'

test('optional services can handle a non-JSON 404 before parsing the response', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('missing', {status:404}))
  assert.equal(await requestTeams({action:'list'}), null)
  fetch.mock.mockImplementation(async () => Response.json({ok:true, value:0}, {status:500}))
  await assert.rejects(requestBooks({action:'list'}), /请求失败/)
  assert.equal(await requestValue('memory', {action:'list'}), 0)
})

test('preview never writes, explicit retries reuse the author-approved change and operation', async () => {
  const calls = []
  const change = {action:'proposal.accept', id:7}
  async function request(endpoint, body) {
    calls.push({endpoint, body})
    if (body.action === 'preview') return {value:{before:null}, token:'original'}
    if (calls.length === 2) throw Error('响应中断')
    return {saved:true}
  }
  const preview = await previewChange(request, 'memory', '/book', change)
  assert.deepEqual(calls, [{endpoint:'memory', body:{action:'preview', path:'/book', change}}])
  assert.deepEqual(preview.value, {before:null})
  await assert.rejects(preview.submit(), /响应中断/)
  assert.deepEqual(await preview.submit(), {saved:true})
  const {operation} = calls[1].body
  assert.ok(operation)
  assert.deepEqual(calls[1], {endpoint:'memory', body:{action:'apply', path:'/book', change, token:'original', operation}})
  assert.deepEqual(calls[1], calls[2])
})

test('client requests preserve cancellation, operation IDs and plugin error messages', async t => {
  const signal = new AbortController().signal
  const input = {action:'apply', operation:'same-id', token:'preview'}
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'api/lg/planning')
    assert.equal(options.method, 'POST')
    assert.equal(options.signal, signal)
    assert.deepEqual(JSON.parse(options.body), input)
    return Response.json({ok:true, value:false})
  })
  assert.equal(await requestValue('planning', input, signal), false)
  fetch.mock.mockImplementation(async () => Response.json({ok:false, error:'版本已变化'}))
  await assert.rejects(requestValue('planning', input, signal, '规划请求失败'), /版本已变化/)
  fetch.mock.mockImplementation(async () => Response.json({ok:false}))
  await assert.rejects(requestValue('planning', input, signal, '规划请求失败'), /规划请求失败/)
  assert.equal(fetch.mock.callCount(), 3)
})

import assert from 'node:assert/strict'
import {mkdtempSync, realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Context} from '@deepseek-ai/cordis'
import {ToolsService} from '@deepseek-ai/dsh-tools'
import * as books from '../lg-books/index.js'
import {createBook} from '../lg-books/tests/fixture.mjs'

export function testConnection() {
  const routes = new Map()
  function register(route) {
    assert.ok(!routes.has(route.path), `重复路由 ${route.path}`)
    routes.set(route.path, route)
    return () => routes.delete(route.path)
  }
  function post(endpoint, body) {
    const path = '/api/lg/' + endpoint
    const route = routes.get(path)
    assert.ok(route, `未注册路由 ${path}`)
    assert.ok(route.methods.includes('POST'), path)
    return route.fetch(new Request('http://localhost' + path, {method:'POST', body:JSON.stringify(body)}))
  }
  return {connection: {fetch: {register}}, routes, post}
}

export async function pluginHost(t, services = {}) {
  const ctx = new Context()
  const {connection, routes, post} = testConnection()
  t.after(async () => {
    await ctx.fiber.dispose()
    assert.equal(routes.size, 0, '宿主退出后仍有路由')
  })
  await ctx.plugin(c => {
    c.provide('connection', connection)
    for (const [name, value] of Object.entries(services)) c.provide(name, value)
  }).await()
  return {ctx, routes, post}
}

// Real tools and a synthetic registered book. Model services must be supplied explicitly.
export async function bookHost(t, services) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'lg-plugin-host-')))
  createBook(path).db.close()
  const host = await pluginHost(t, {
    systemPrompt: {tools: () => () => {}},
    workingDirectory: {ensure: async () => path},
    configEditor: {edit() { throw Error('Unexpected configuration mutation') }},
    ...services,
  })
  await host.ctx.plugin(ToolsService, {}).await()
  await host.ctx.plugin(books, {projects:[path]}).await()
  const bookApi = endpoint => async input => (await host.post(endpoint, {path, ...input})).json()
  return {...host, path, bookApi}
}

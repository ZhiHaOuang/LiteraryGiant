import test from 'node:test'
import assert from 'node:assert/strict'
import { pluginHost } from '../../tests/plugin-host.mjs'
import * as workflows from '../index.js'

test('Cordis author route and service disappear on disposal; unsupported author actions fail',async t => {
  const {ctx, routes, post} = await pluginHost(t, {
    literaryBooks: {readState(path,fn){if(path!=='registered')throw new Error('未登记作品');return fn({prepare:()=>({get:()=>undefined})})}},
    literaryAgents: {},
  })
  const plugin=ctx.plugin(workflows);await plugin.await()
  try{
    assert.equal(typeof ctx.get('literaryWorkflows').advance,'function')
    const api = async input => (await post('workflows', input)).json()
    assert.deepEqual((await api({action:'list',path:'registered'})).value.items,[])
    assert.equal((await api({action:'list',path:'unregistered'})).ok,false)
    assert.equal((await api({action:'adopt',path:'registered'})).ok,false)
  }finally{await plugin.dispose()}
  assert.equal(routes.size,0);assert.equal(ctx.get('literaryWorkflows'),undefined)
})

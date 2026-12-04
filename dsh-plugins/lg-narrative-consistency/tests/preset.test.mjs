import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { apply, presetId } from '../index.js'

test('the registered preset loads the packaged policy into the native runtime', async () => {
  let preset
  const registry = { register(value) { preset = value } }
  for await (const _ of apply({ agentPresets: registry })) {}
  assert.equal(preset.id, presetId)
  const persona = preset.plugins.find(plugin => plugin.id === 'persona')
  const prompt = readFileSync(new URL('../prompt.txt', import.meta.url), 'utf8').trim()
  assert.equal(persona.config.prefix, prompt)
  assert.equal(persona.config.complete, true)
  assert.ok(preset.plugins.some(plugin => plugin.name === '@deepseek-ai/dsh-tool-executor-native'))

  const guard = await import(preset.plugins.find(plugin => plugin.id === 'tool-policy').name)
  let allowed
  const dispose = () => {}
  const scope = { tools: { restrict({ allow }) { allowed = allow; return dispose } } }
  guard.apply({ ...scope, effect: install => assert.equal(install(), dispose) })
  assert.deepEqual(allowed, [])
})

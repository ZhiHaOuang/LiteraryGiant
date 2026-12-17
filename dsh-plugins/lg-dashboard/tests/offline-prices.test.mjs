import {test} from 'node:test'
import assert from 'node:assert/strict'
import {providers} from '@opencode-ai/models/snapshot'
import {packPrices, unpackPrices} from '../src/offline-prices.js'

test('the offline price table preserves every priced model, tier and canonical alias', () => {
  const cost = {input:0, output:1, cache_read:0}
  const catalog = {...providers, fixture:{models:{
    free:{cost}, alias:{cost, canonical_model_id:'free'}, unknown:{},
  }}}
  const packed = packPrices(catalog)
  const result = unpackPrices(packed)
  assert.deepEqual(Object.keys(result), Object.keys(catalog))
  for (const [provider, {models}] of Object.entries(catalog)) {
    const priced = Object.entries(models).filter(([, model]) => model.cost)
    assert.deepEqual(Object.keys(result[provider].models), priced.map(([id]) => id))
    for (const [id, model] of priced) {
      const actual = result[provider].models[id]
      assert.deepEqual(actual.cost, model.cost)
      assert.equal(actual.canonical_model_id, model.canonical_model_id)
    }
  }
  assert.ok(packed.length < JSON.stringify(result).length)
})

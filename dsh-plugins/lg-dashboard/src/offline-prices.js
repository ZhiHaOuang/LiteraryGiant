// Keep the full cost object (including tiers) and aliases. Repeated entries share one
// read-only record until DSH converts the snapshot into its own price index.
export function packPrices(providers) {
  const records = [], indices = new Map(), snapshot = Object.create(null)
  for (const [provider, {models}] of Object.entries(providers)) {
    const ids = Object.create(null)
    for (const [id, {cost, canonical_model_id}] of Object.entries(models)) {
      if (!cost) continue
      const record = {cost, canonical_model_id}
      const key = JSON.stringify(record)
      if (!indices.has(key)) {
        indices.set(key, records.length)
        records.push(record)
      }
      ids[id] = indices.get(key)
    }
    snapshot[provider] = {models: ids}
  }
  return JSON.stringify({records, snapshot})
}

export function unpackPrices(text) {
  const {records, snapshot} = JSON.parse(text)
  for (const {models} of Object.values(snapshot)) {
    for (const id of Object.keys(models)) models[id] = records[models[id]]
  }
  return snapshot
}

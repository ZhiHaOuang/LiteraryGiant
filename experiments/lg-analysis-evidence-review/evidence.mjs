import { createHash } from 'node:crypto'

export function versionOf({ book, prior, target }) {
  return createHash('sha256').update(JSON.stringify([book, prior, target])).digest('hex')
}

export function paragraphRows({ prior, target }) {
  function label(texts, prefix) {
    return texts.map((text, index) => ({
      id: prefix + String(index + 1).padStart(2, '0'),
      text,
    }))
  }
  return [...label(prior, 'P'), ...label(target, 'T')]
}

export function parseDraft(text) {
  const clean = text.trim().replace(/^`{3}(?:json)?\s*/i, '').replace(/\s*`{3}$/, '')
  let pairs
  try {
    pairs = JSON.parse(clean)?.pairs
  } catch {
    return null
  }
  const fields = ['claim', 'prior', 'target', 'priorQuote', 'targetQuote']
  if (!Array.isArray(pairs) || pairs.length > 3) return null
  if (!pairs.every(pair => pair && fields.every(key => typeof pair[key] === 'string'))) return null
  return pairs
}

// The caller binds the permitted snapshot; draft references cannot expand its range.
export function lookup(snapshot, { book, version }, draft) {
  if (book !== snapshot.book || version !== snapshot.version || version !== versionOf(snapshot)) {
    throw new Error('书稿或版本不匹配')
  }
  const pairs = parseDraft(draft)
  if (pairs === null) return { status: 'unreadable_draft', rows: [], checks: [] }
  const rows = paragraphRows(snapshot)
  const positions = new Map(rows.map((row, index) => [row.id, index]))
  const selected = new Set()
  const checks = []
  for (const pair of pairs) {
    for (const [field, prefix] of [['prior', 'P'], ['target', 'T']]) {
      const id = pair[field]
      const position = positions.get(id)
      if (position === undefined || !id.startsWith(prefix)) {
        checks.push({ id, status: id ? 'unknown_id' : 'no_anchor' })
        continue
      }
      const quote = pair[field + 'Quote']
      let status = 'no_quote'
      if (quote) status = rows[position].text.includes(quote) ? 'exact' : 'quote_differs'
      checks.push({ id, status })
      for (let index = position - 1; index <= position + 1; index++) {
        if (rows[index]?.id.startsWith(prefix)) selected.add(index)
      }
    }
  }
  return {
    book, version,
    status: pairs.length ? 'ok' : 'no_candidates',
    rows: rows.filter((_, index) => selected.has(index)),
    checks,
  }
}

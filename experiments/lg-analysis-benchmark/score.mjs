import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { validateArtifact } from '../../dsh-plugins/lg-agent-teams/src/contracts.js'

const [directory, split, predictionsPath] = process.argv.slice(2)
if (!directory || !['dev', 'reserve'].includes(split) || !predictionsPath) {
  throw Error('Usage: node score.mjs PACKET_DIR dev|reserve PREDICTIONS.jsonl')
}
const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'))
function rows(path, verifyName) {
  const raw = readFileSync(path, 'utf8')
  if (verifyName && createHash('sha256').update(raw).digest('hex') !== manifest.files[verifyName].sha256) {
    throw Error('Frozen packet has changed: ' + verifyName)
  }
  const map = new Map()
  for (const line of raw.split('\n').filter(line => line.trim())) {
    const record = JSON.parse(line)
    if (!record.id || map.has(record.id)) throw Error('Missing or duplicate ID in ' + path)
    map.set(record.id, record)
  }
  return map
}
const frozen = kind => {
  const name = split + '.' + kind + '.jsonl'
  return rows(join(directory, name), name)
}
const inputs = frozen('inputs'), keys = frozen('keys'), predictions = rows(predictionsPath)
for (const id of predictions.keys()) if (!inputs.has(id)) throw Error('Unexpected case ID: ' + id)

const reports = {}, failures = [], manual = []
for (const [id, input] of inputs) {
  const key = keys.get(id)
  const counts = reports[key.family] ??= {cases: 0, delivered: 0, missing: 0, invalid: 0}
  counts.cases++
  const scored = key.family !== 'clue'
  if (scored && counts.tp === undefined) Object.assign(counts, {tp: 0, fp: 0, fn: 0, cleanCases: 0, cleanCorrect: 0})
  if (scored && !key.targets.length) counts.cleanCases++
  const pred = predictions.get(id)
  if (!pred) {
    counts.missing++
    if (scored) counts.fn += key.targets.length
    continue
  }
  let artifact
  try {
    artifact = validateArtifact('analysis', pred.artifact, input)
    if (scored && artifact.summary.trim() === '无命中' && artifact.findings.length !== 1) {
      throw Error('无命中需要一条中性观察；有争议的中性观察留给人工审读')
    }
  } catch (err) {
    failures.push({id, message: err.message})
    counts.invalid++
    if (scored) counts.fn += key.targets.length
    continue
  }
  counts.delivered++
  if (!scored) {
    manual.push({id, review: '匿名呈稿，人工核对引文、线索显著性及过度推断'})
    continue
  }
  const findings = artifact.summary.trim() === '无命中' ? [] : artifact.findings
  const remaining = new Set(key.targets)
  for (const finding of findings) {
    const evidence = finding.evidence[0]
    const match = [...remaining].find(g => g.chapter === evidence.chapter && g.paragraph === evidence.paragraph
      && (!g.span || evidence.quote.includes(g.span)))
    if (match) {
      counts.tp++
      remaining.delete(match)
    } else counts.fp++
  }
  counts.fn += remaining.size
  if (!findings.length && !key.targets.length) counts.cleanCorrect++
}
for (const counts of Object.values(reports)) {
  if (counts.tp === undefined) continue
  const denominator = 2 * counts.tp + counts.fp + counts.fn
  counts.localizationF1 = denominator ? 2 * counts.tp / denominator : null
}
console.log(JSON.stringify({split, reports, failures, manual}, null, 2))

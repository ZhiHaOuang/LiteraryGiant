import { realpathSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { safeFile } from './paths.js'
import { records } from './records.js'
import { focusFields, instanceShape, libraryNames } from './abstract-schema.js'

const checkoutLibrary = basename(fileURLToPath(new URL('../../', import.meta.url))) === 'dsh-plugins'
  ? fileURLToPath(new URL('../../../Library', import.meta.url)) : ''
const plainText = value => typeof value === 'string' ? value.trim() : ''
const strings = value => Array.isArray(value) ? value.map(plainText).filter(Boolean) : []
const validId = id => typeof id === 'string' && id.length <= 240 && /^[\p{L}\p{N}_-]+$/u.test(id)
const knownLibrary = library => typeof library === 'string' && Object.hasOwn(libraryNames, library)

function reader(config, warnings, signal) {
  const selected = config.libraryRoot || checkoutLibrary
  let root
  try { if (selected) root = realpathSync(selected) } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('共享 Library 目录无法读取，请检查目录设置。')
  }
  const prefix = basename(selected || '.') === 'AbstractLibrary' ? '' : 'AbstractLibrary/'
  const budget = { files: 0, bytes: 0, records: 0, malformed: 0, truncated: false,
    maxBytes: config.maxBytes ?? 16_000_000, maxRecords: config.maxRecords ?? 20000 }
  async function read(file, visit) {
    signal?.throwIfAborted()
    if (!root) return false
    let path
    try { path = safeFile(root, prefix + file) } catch (error) {
      if (error.code === 'ENOENT') return false
      throw new Error(`无法读取资料库内的普通文件 ${file}。`)
    }
    if (++budget.files > (config.maxFiles ?? 300)) throw new Error('资料文件数超过插件的读取上限。')
    for await (const { value } of records(path, budget, signal)) visit(value)
    if (budget.truncated) throw new Error('资料超过插件的读取上限，请调整 lg-library 的读取限额。')
    return true
  }
  function report() {
    if (budget.malformed) warnings.push(`已跳过 ${budget.malformed} 行格式错误的索引记录。`)
  }
  return { read, report }
}

// Project only the fields defined by the instance-card contract, including nested steps.
function project(value, shape) {
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return
    const list = value.map(item => project(item, shape[0] ?? '')).filter(item => item !== undefined)
    return list.length ? list : undefined
  }
  if (shape && typeof shape === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    const entries = Object.entries(shape).map(([key, child]) => [key, project(value[key], child)])
      .filter(([, item]) => item !== undefined)
    return entries.length ? Object.fromEntries(entries) : undefined
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : plainText(value) || undefined
}

function patternSummary(row) {
  return { id: row.pattern_id, library: row.library, name: plainText(row.generalized_pattern_name) || plainText(row.pattern_name) || row.pattern_id,
    status: plainText(row.pattern_status), evidence: plainText(row.evidence_tier), review: plainText(row.review_status) }
}

function caseRecord(row, library) {
  const plots = [row.source_ref?.primary_plot_id || row.plot_id, ...strings(row.source_ref?.supporting_plot_ids)]
  return { id: plainText(row.instance_id), name: plainText(row.source_summary), book: plainText(row.book_id) || plainText(row.book_slug),
    plots: [...new Set(plots.map(plainText).filter(Boolean))], fields: project(row.instance_card, instanceShape(library)) ?? {} }
}

export async function browseAbstract(config, input, signal) {
  if (!['overview', 'pattern'].includes(input?.action)) throw new Error('未知资料浏览操作。')
  if (input.action === 'pattern' && !validId(input.id)) throw new Error('模式标识无效。')
  const warnings = [], { read, report } = reader(config, warnings, signal), patterns = new Map()
  let skipped = 0
  const indexed = await read('pattern_index.jsonl', row => {
    if (!knownLibrary(row?.library) || !validId(row.pattern_id) || patterns.has(row.pattern_id)) { skipped++; return }
    patterns.set(row.pattern_id, patternSummary(row))
  })
  if (!indexed) warnings.push('未找到 AbstractLibrary/pattern_index.jsonl。请在目录设置中选择包含该索引的 Library。')
  if (skipped) warnings.push(`已跳过 ${skipped} 条分类、标识无效或重复的模式记录。`)

  if (input.action === 'overview') {
    const counts = new Map()
    const hasInstances = indexed && await read('instance_index.jsonl', row => {
      const pattern = patterns.get(row?.pattern_id)
      if (!pattern || pattern.library !== row.library || !plainText(row.instance_id)) return
      let count = counts.get(pattern.id)
      if (!count) { count = { ids: new Set(), books: new Set(), example: '' }; counts.set(pattern.id, count) }
      count.ids.add(row.instance_id)
      const book = plainText(row.book_id) || plainText(row.book_slug)
      if (book) count.books.add(book)
      if (!count.example) count.example = plainText(row.source_summary)
    })
    if (indexed && !hasInstances) warnings.push('缺少实例总索引，实例和来源作品的统计暂不可用。')
    report()
    return { patterns: [...patterns.values()].map(pattern => {
      const count = counts.get(pattern.id)
      return { ...pattern, instances: hasInstances ? count?.ids.size ?? 0 : null, books: [...(count?.books ?? [])], example: count?.example ?? '' }
    }), hasInstances, warnings }
  }

  const pattern = patterns.get(input.id)
  if (!pattern) throw new Error('当前索引中找不到此模式，请刷新资料目录。')
  const folder = `${pattern.library}/patterns/${pattern.id}`, file = folder + '/pattern.json'
  let definition = '', mechanism = '', fields = {}, conditions = [], risks = []
  const hasPattern = await read(file, row => {
    if (row?.pattern_id !== pattern.id || row.library !== pattern.library) throw new Error('模式详情与索引不一致，请检查资料来源。')
    definition = plainText(row.definition)
    mechanism = plainText(row.core_mechanism)
    for (const key of focusFields(pattern.library)) {
      const value = Array.isArray(row[key]) ? strings(row[key]) : plainText(row[key])
      if (value.length) fields[key] = value
    }
    conditions = strings(row.required_conditions)
    risks = strings(row.failure_risks)
  })
  if (!hasPattern) warnings.push('模式明细文件缺失，仍可查看现有索引资料。')
  const cases = new Map()
  const addCase = row => {
    if (row?.pattern_id === pattern.id && row.library === pattern.library && plainText(row.instance_id)) {
      cases.set(row.instance_id, caseRecord(row, pattern.library))
    }
  }
  if (!await read(folder + '/instances.jsonl', addCase) && !await read('instance_index.jsonl', addCase)) {
    warnings.push('此模式的实例文件和实例总索引均缺失。')
  }
  const relations = []
  const hasRelations = await read('cross_library_relations.jsonl', row => {
    const outgoing = row?.source_pattern_id === pattern.id
    if (!outgoing && row?.target_pattern_id !== pattern.id) return
    const target = patterns.get(outgoing ? row.target_pattern_id : row.source_pattern_id)
    if (!target || target.id === pattern.id) return
    relations.push({ target: target.id, name: target.name, library: target.library, outgoing,
      status: plainText(row.relation_status), reason: plainText(row.why_this_relation) || plainText(row.description),
      caveat: plainText(row.why_not_stronger) })
  })
  if (!hasRelations) warnings.push('跨库关联索引暂不可用。')
  report()
  return { ...pattern, file: hasPattern ? file : 'pattern_index.jsonl', definition, mechanism, fields, conditions, risks,
    cases: [...cases.values()], relations, warnings }
}

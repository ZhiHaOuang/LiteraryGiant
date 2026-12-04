import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { native, hostBaseUrl } from '../../dsh-plugins/lg-agent-teams/tests/runtime.mjs'
import * as teams from '../../dsh-plugins/lg-agent-teams/index.js'
import * as presets from '../../dsh-plugins/lg-agent-teams/presets/index.js'
import { presetPrompt } from '../../dsh-plugins/lg-agent-teams/presets/roles.js'
import * as Account from '../../dsh/packages/llm/llm-deepseek-account/lib/index.js'

const requirePlugin = createRequire(new URL('../../dsh-plugins/lg-agent-teams/package.json', import.meta.url))
const { Context, Service } = requirePlugin('@deepseek-ai/cordis')
const { LlmAdapter, createUserMessage } = await native('dsh-llm')
const { mountAgentLoopTestDependencies } = await native('dsh-agent-loop-testkit')
const kit = import.meta.dirname
const read = path => readFileSync(path, 'utf8')
const sha = value => createHash('sha256').update(value).digest('hex')
const save = (path, data, flag = 'w') => writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { flag, mode: 0o600 })
const protocolPath = join(kit, 'dev-protocol.json')
const protocol = JSON.parse(read(protocolPath))
const [mode, inputDir, runDirArg, selection] = process.argv.slice(2)
const hits = ['hits-dev', 'hits-reserve'].includes(selection)
const hitProtocol = hits ? JSON.parse(read(join(kit, 'hits-protocol.json'))) : null
const split = selection === 'hits-reserve' ? 'reserve' : 'dev'
const onlyIndex = hits ? undefined : selection
if (!['offline', 'live'].includes(mode) || !inputDir || !runDirArg
    || (onlyIndex !== undefined && !/^[1-9]$/.test(onlyIndex))) {
  throw Error('Usage: node dev-run.mjs offline|live INPUT_DIR OUTPUT_DIR [1–9|hits-dev|hits-reserve]')
}
process.umask(0o077)
const runDir = resolve(runDirArg)
const inputName = split + '.inputs.jsonl'
const input = read(join(inputDir, inputName))
const inputHash = sha(input)
const frozen = JSON.parse(read(join(kit, 'freeze.json'))).files[inputName]
assert.equal(inputHash, frozen.sha256)
const cases = input.trimEnd().split('\n').map(line => JSON.parse(line))
assert.equal(cases.length, frozen.cases)
assert.equal(new Set(cases.map(c => c.id)).size, frozen.cases)
const basePrompt = presetPrompt('analysis').trim()
function specialty(task) {
  if (task.startsWith('检索四段中')) return 'style'
  if (task.startsWith('只报告第')) return 'narrative'
  if (task.startsWith('作为初次阅读者')) return 'clue'
  throw Error('Unrecognized frozen task')
}
function grant() {
  const loadYaml = createRequire(new URL('../../dsh/packages/credentials/credentials-local/package.json', import.meta.url))
  try {
    const document = loadYaml('yaml').parse(read(join(homedir(), '.literarygiant-dsh', '.credentials.yaml')))
    const record = document.records['deepseek-account-platform/default']
    const g = record.payload
    if (record.kind === 'grant' && g.version === 1 && g.issuer.replace(/\/$/, '') === 'https://platform.deepseek.com'
        && typeof g.token === 'string' && g.token.length > 0 && !g.token.startsWith('dsh_mock_')) return g.token
  } catch { /* The read-only experiment never prints or changes the account record. */ }
  throw Error('DSH_ACCOUNT_UNAVAILABLE')
}
function* toolCall(name, args, id) {
  const json = JSON.stringify(args)
  yield { type: 'block-start', index: 0, blockType: 'tool-call' }
  yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: json }
  yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: json } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}
function* stop() {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text: '已收取结果。' }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: '已收取结果。' } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}
class Directory extends Service {
  directories = new WeakMap()
  constructor(ctx) { super(ctx, 'workingDirectory') }
  get(session) { return this.directories.get(session) ?? session.header.cwd }
  async set(agent, path) { this.directories.set(agent.session, path); return path }
  async ensure(agent) { return this.get(agent.session) }
}
function openBook(item) {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE project_meta(key TEXT, value TEXT);
    CREATE TABLE documents(id INTEGER, kind TEXT, state TEXT, sequence INTEGER,active_version_id INTEGER,title TEXT);
    CREATE TABLE document_versions(id INTEGER,document_id INTEGER,content TEXT);`)
  db.prepare('INSERT INTO project_meta VALUES(?,?)').run('project_id', item.id)
  for (const c of item.chapters) {
    db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?)').run(c.number, 'chapter', 'draft', c.number, c.number, '第' + c.number + '章')
    db.prepare('INSERT INTO document_versions VALUES(?,?,?)').run(c.number, c.number, c.paragraphs.join('\n'))
  }
  return db
}

async function run(item, index, arm, cell) {
  const ctx = new Context(), db = openBook(item)
  const book = join(runDir, 'books', item.id)
  mkdirSync(book, { recursive: true })
  const main = 'lg-benchmark-main'
  const memberProvider = mode === 'live' ? protocol.provider : 'bench-analysis'
  const group = specialty(item.task), addendum = hits ? hitProtocol.addendum : protocol.specialist[group]
  const treatment = arm !== 'A'
  const received = [], events = [], attempts = [], streams = []
  const started = Date.now()
  const note = entry => appendFileSync(join(cell, 'events.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  const brief = item.task + (item.facts?.length ? '\n本题可用的作品设定：\n' + item.facts.map(f => f.title + '：' + f.content).join('\n') : '')
  let handle, timer, sourceId, rootStep = 0, pending, artifact, state, publicSourceHash, fatal, lastMemberTool
  const originalFetch = globalThis.fetch
  // Reserve each actual POST before contacting the account. Client-side retries cannot bypass this boundary.
  const reserve = () => {
    const n = attempts.length + 1
    if (!pending || pending.sent || n > protocol.maxRequestsPerOutput || (n > 1 && !received.length)
        || (n === 3 && !(lastMemberTool?.error && lastMemberTool.name === 'lg_analysis_submit'))) throw Error('REQUEST_LIMIT')
    const entry = { number: n, at: new Date().toISOString(), mock: mode === 'offline' }
    save(join(cell, 'request-' + n + '.json'), entry, 'wx')
    attempts.push(entry)
    pending.sent = true
    return entry
  }
  try {
    // No network in replay. Live transport only allows the DSH account catalog and Messages endpoints.
    globalThis.fetch = async (url, init = {}) => {
      const target = new URL(typeof url === 'string' || url instanceof URL ? url : url.url)
      if (mode !== 'live' || target.origin !== 'https://api.deepseek.com') throw Error('UNEXPECTED_EGRESS')
      if (target.pathname === '/models' && (init.method ?? 'GET') === 'GET') return originalFetch(url, init)
      if (init.method !== 'POST' || !target.pathname.endsWith('/messages')) throw Error('UNEXPECTED_ENDPOINT')
      const wire = JSON.parse(init.body)
      assert.equal(wire.model, protocol.model)
      assert.equal(wire.thinking?.type, 'disabled')
      assert.equal(wire.max_tokens, protocol.maxOutput)
      const entry = reserve()
      try {
        const response = await originalFetch(url, init)
        entry.http = response.status
        return response
      } catch {
        entry.transportError = true
        throw Error('DEEPSEEK_TRANSPORT')
      } finally { save(join(cell, 'request-' + entry.number + '.json'), entry) }
    }
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(Directory)
    await ctx.plugin(await native('dsh-session-persistence-jsonl'), { root: join(cell, 'sessions') })
    await ctx.plugin((await native('dsh-agent-loop')).default, { agents: [] })
    ctx.baseUrl = hostBaseUrl
    await ctx.plugin((await native('cordis-plugin-loader')).default)
    ctx.loader.builtins.group = (await native('cordis-plugin-group')).default
    for (const name of ['dsh-token-meter', 'dsh-commands', 'dsh-user-questions', 'dsh-agent-preset-registry']) {
      await ctx.plugin((await native(name)).default, name === 'dsh-agent-preset-registry' ? { default: 'standard' } : {})
    }
    await ctx.agentPresets.register({ id: 'standard', name: 'Offline dispatch', plugins: [] })
    await ctx.plugin((await native('dsh-subagent')).default)
    await ctx.plugin(await native('dsh-subagent-spawn-in-process'), { providerName: 'spawn' })
    ctx.provide('literaryBooks', { list: () => [{ path: book, name: '公开评测' }], readState: (_path, fn) => fn(db),
      storyData: () => ({ total: 0, records: [] }) })
    await ctx.plugin(teams, { stateDirectory: join(cell, 'team'), budgetMode: 'limited', budgetId: 'isolated',
      requestLimit: 10, activation: 'preset', provider: memberProvider, model: protocol.model })
    await ctx.plugin(presets)
    ctx.on('agent/created', ({ agent }) => {
      if (treatment && ctx.literaryTeams.store.taskForChild(agent.id)) {
        agent.ctx.systemPrompt.section({ name: 'bench-specialty', interpolate: false,
          order: agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1, text: addendum })
      }
    })
    ctx.on('tools/result', (exec, result) => {
      const entry = { name: exec.name, error: result.isError === true }
      if (entry.error) entry.feedback = result.content?.filter(b => b.type === 'text').map(b => b.text)
      events.push(entry); note({ event: 'tool', ...entry })
      if (exec.agent?.id === main) {
        if (exec.name === 'lg_team_prepare' && !entry.error) sourceId = result.value.source_id
      } else {
        lastMemberTool = entry
        if (exec.name === 'lg_team_context' && !entry.error) {
          const source = result.value.source
          assert.equal(source.brief, brief)
          assert.deepEqual(source.chapters.map(c => ({ number: c.number, paragraphs: c.paragraphs.map(p => p.text) })), item.chapters)
          received.push(source)
          publicSourceHash = sha(JSON.stringify(source))
        }
      }
    })
    ctx.on('llm/stream', async function* (options, next) {
      if (options.provider === 'bench-root') { yield* next(); return }
      assert.equal(options.provider, memberProvider)
      assert.equal(options.model, protocol.model)
      assert.ok(ctx.literaryTeams.store.taskForChild(options.sessionId))
      assert.deepEqual(options.tools.map(t => t.name).sort(), ['lg_analysis_submit', 'lg_team_context'])
      const system = options.messages.filter(m => m.role === 'system').flatMap(m => m.content.map(b => b.text)).join('\n')
      assert.ok(system.includes(basePrompt))
      assert.equal(system.includes(addendum), treatment)
      const user = options.messages.find(m => m.role === 'user').content.map(b => b.text).join('')
      const task = ctx.literaryTeams.store.taskForChild(options.sessionId)
      const step = { number: streams.length + 1, toolsHash: sha(JSON.stringify(options.tools)), sourceDelivered: false,
        systemHash: sha(system), userHash: sha(user.replaceAll(task.id, '<task>')), sent: false }
      if (received.length) {
        const texts = options.messages.filter(m => m.role === 'tool').flatMap(m => m.content.filter(b => b.type === 'text').map(b => b.text))
        step.sourceDelivered = texts.some(value => {
          try { return sha(JSON.stringify(JSON.parse(value).source)) === publicSourceHash } catch { return false }
        })
        if (!step.sourceDelivered) { fatal = 'SOURCE_NOT_VISIBLE'; throw Error(fatal) }
      }
      const begin = Date.now()
      pending = step; streams.push(step)
      try {
        for await (const chunk of next()) {
          if (chunk.type === 'usage') step.usage = chunk.usage
          if (chunk.type === 'finish') step.finish = chunk.reason?.kind
          yield chunk
        }
      } catch (err) {
        step.error = typeof err.code === 'string' ? err.code : String(err.message).match(/^[A-Z_]+$/)?.[0] ?? 'STREAM_ERROR'
        throw err
      } finally {
        step.ms = Date.now() - begin
        note({ event: 'stream', ...step })
        pending = undefined
      }
    })
    class Scripted extends LlmAdapter {
      async resolveModel(provider, id) { return { provider, id, name: id, reasoning: { defaultEffort: 'off', efforts: [{ id: 'off', name: 'Off' }] } } }
      async *stream(options) {
        if (options.provider === 'bench-root') {
          const step = rootStep++
          if (!step) yield* toolCall('lg_team_prepare', { chapters: item.chapters.map(c => c.number), through_chapter: item.chapters.at(-1).number, brief }, 'prepare')
          else if (step === 1 && sourceId) yield* toolCall('lg_team_delegate', { role: 'analysis', source_id: sourceId, objective: item.task, inputs: [], operation: 'analyse' }, 'delegate')
          else yield* stop()
          return
        }
        assert.equal(mode, 'offline')
        const { number } = reserve()
        if (number === 1) { yield* toolCall('lg_team_context', {}, 'read'); return }
        const correct = item.chapters[0].paragraphs[0].slice(0, 24)
        const quote = index === 0 && treatment && number === 2 ? '错引离线校验句' : correct
        yield* toolCall('lg_analysis_submit', { summary: '无命中', findings: [{ kind: 'observation', category: 'reader',
          claim: '离线流程检查', evidence: [{ chapter: 1, paragraph: 1, quote }] }], unknowns: [] }, 'submit-' + number)
      }
    }
    ctx.llm.registerAdapter(mode === 'live' ? ['bench-root'] : ['bench-root', memberProvider], new Scripted())
    if (mode === 'live') {
      ctx.provide('deepseekAccount', { async resolveToken(endpoint) {
        return new URL(endpoint).origin === 'https://api.deepseek.com' ? grant() : undefined
      }, async rejectToken() {} })
      await ctx.plugin(Account, { maxTokens: protocol.maxOutput, retryPolicy: { mode: 'normal', maxRetries: 0 } })
    }
    handle = await ctx.agents.create({ sessionId: main, meta: { cwd: book, agentPreset: 'lg' },
      agentOptions: { provider: 'bench-root', model: 'dispatch', reasoningEffort: 'off' },
      setup: async childCtx => { await ctx.agentPresets.mount(childCtx, 'lg') } })
    timer = setTimeout(() => {
      fatal = 'CELL_TIMEOUT'
      for (const agent of ctx.agents.list()) agent.cancel({ kind: 'user' })
    }, 240000)
    handle.agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: item.task }] }))
    await handle.agent.whenIdle()
    while (await ctx.subagents.waitForTreeWork(handle.agent)) await handle.agent.whenIdle()
    await handle.agent.whenIdle()
    const tasks = ctx.literaryTeams.store.tasks(main)
    assert.equal(tasks.length, 1, 'DISPATCH_INCOMPLETE')
    const task = tasks[0]
    state = task.status
    artifact = task.artifact
    if (task.error) note({ event: 'member-failure', code: task.error })
    if (artifact) assert.ok(received.length && streams.some(r => r.sent && r.sourceDelivered))
  } finally {
    clearTimeout(timer)
    if (handle) { await ctx.subagents.drainDescendants([handle.agent]); await handle.dispose() }
    await ctx.fiber.dispose()
    globalThis.fetch = originalFetch
    db.close()
  }
  return { id: item.id, index: index + 1, arm, family: group, state, fatal, artifact, publicSourceHash,
    attempts, streams, events, elapsedMs: Date.now() - started }
}

await (async () => {
  if (mode === 'live') grant()
  mkdirSync(runDir, { recursive: true })
  const schedule = cases.flatMap((item, index) => {
    if (onlyIndex && index + 1 !== Number(onlyIndex)) return []
    if (hits && !hitProtocol.eligible.includes(specialty(item.task))) return []
    const other = hits ? 'C' : 'B'
    const arms = hits && split === 'dev' ? ['C'] : (index % 2 === 0 ? ['A', other] : [other, 'A'])
    return arms.map(arm => ({item, index, arm}))
  })
  const phase = hits ? hitProtocol[split === 'dev' ? 'development' : 'holdout'] : null
  if (phase) {
    assert.equal(schedule.length, phase.cases * phase.newArms.length)
    assert.equal(schedule.length * protocol.maxRequestsPerOutput, phase.maxNewRequests)
  }
  const spec = { mode, protocol: sha(read(protocolPath)), driver: sha(read(new URL(import.meta.url))),
    base: sha(basePrompt), inputs: inputHash, ...(hits ? {selection, policy: sha(read(join(kit, 'hits-protocol.json')))} : {}),
    approval: mode === 'offline' ? 'offline fixtures' : (hits ? selection + ': maximum ' + phase.maxNewRequests + ' model requests' : '9 dev pairs, up to 54 model requests, one validation repair only') }
  const specPath = join(runDir, 'run.json')
  if (existsSync(specPath)) assert.deepEqual(JSON.parse(read(specPath)), spec)
  else save(specPath, spec, 'wx')
  for (const { item, index, arm } of schedule) {
    const cell = join(runDir, item.id + '-' + arm), resultPath = join(cell, 'result.json')
    if (existsSync(resultPath)) continue
    mkdirSync(cell) // Never repeat a started cell after a crash.
    const result = await run(item, index, arm, cell)
    save(resultPath, result, 'wx')
    console.log(JSON.stringify({ case: index + 1, arm, state: result.state, source: !!result.publicSourceHash,
      requests: result.attempts.length, transport: result.attempts.map(a => a.http ?? null) }))
    if (mode === 'offline') {
      assert.equal(result.state, 'completed')
      assert.equal(result.attempts.length, index === 0 && arm !== 'A' ? 3 : 2)
    }
    if (result.fatal || result.attempts.some(a => a.transportError || [401, 403, 429].includes(a.http))
        || !result.attempts.length) throw Error(result.fatal ?? 'CHECK_ACCOUNT_OR_TRANSPORT')
  }
})()

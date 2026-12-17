import {spawnSync} from 'node:child_process'
import {globSync} from 'node:fs'
import {build} from 'esbuild'
import {pluginEntries, root} from './clients.mjs'
import {buildPlugins} from './build.mjs'

// Follow actual bundled imports, including components from host-only packages like lg-review.
export async function affectedPlugins(targets) {
  const selected = pluginEntries(targets)
  if (!targets.length) return selected
  const entries = pluginEntries()
  const {metafile} = await build({
    absWorkingDir: root, entryPoints: entries.filter(e => e.source).map(e => `${e.id}/${e.source}`),
    bundle: true, packages: 'external', loader: {'.css': 'text', '.png': 'file'},
    write: false, outdir: 'check', metafile: true,
  })
  const ids = new Set(targets)
  for (const {entryPoint, inputs} of Object.values(metafile.outputs)) {
    if (entryPoint && Object.keys(inputs).some(path => targets.includes(path.split('/')[0]))) {
      ids.add(entryPoint.split('/')[0])
    }
  }
  return entries.filter(entry => ids.has(entry.id))
}

export function testFiles(entries) {
  const patterns = ['tests/*.test.mjs', ...entries.map(({id}) => `${id}/tests/*.test.mjs`)]
  return globSync(patterns, {cwd: root}).sort()
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const standard = args[0] === '--test-only'
  // Preserve the original npm test scope. Full and focused checks include these packages.
  const extra = ['lg-agent-preflight', 'lg-agent-teams', 'lg-brand', 'lg-literary-team', 'lg-narrative-consistency']
  const entries = standard ? pluginEntries() : await affectedPlugins(args)
  if (!standard) {
    console.log('检查插件', entries.map(e => e.id).join(' '))
    await buildPlugins(entries)
  }
  const suites = standard ? entries.filter(e => !extra.includes(e.id)) : entries
  const options = standard ? args.slice(1) : []
  const result = spawnSync(process.execPath, ['--test', ...options, ...testFiles(suites)], {
    cwd: root, stdio: 'inherit',
    env: {...process.env, LG_TEST_CLIENTS: entries.filter(e => e.source).map(e => e.id).join(',')},
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

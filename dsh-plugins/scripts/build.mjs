import {pluginEntries, root} from './clients.mjs'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
if (import.meta.main) await buildPlugins(pluginEntries(process.argv.slice(2)))

export async function buildPlugins(entries) {
  for (const entry of entries) {
    if (entry.id === 'lg-agent-teams') await buildPricing()
    if (entry.source) await buildClient(entry)
  }
}

async function buildPricing() {
  await build({absWorkingDir:root, entryPoints:['lg-agent-teams/src/context-pricing-entry.js'],
    outfile:'lg-agent-teams/src/context-pricing.js', bundle:true, format:'esm', platform:'node', target:'es2022',
    banner:{js:'// Generated from dsh-context 0.82.1. See ../NOTICE and ../LICENSE-dsh-context.'}, legalComments:'eof'})
}
async function buildClient({id, source}) {
  const plugins = id === 'lg-dashboard' ? [{
    name: 'lg-offline-prices',
    setup(build) {
      build.onResolve({filter:/^lg-offline-prices$/},()=>({path:'prices',namespace:'lg-prices'}))
      build.onLoad({filter:/.*/,namespace:'lg-prices'},async()=>{
        const {providers} = await import('@opencode-ai/models/snapshot')
        const {packPrices} = await import('../lg-dashboard/src/offline-prices.js')
        return {contents: packPrices(providers), loader:'text'}
      })
    },
  }] : []
  if (id === 'lg-storydata') plugins.push({
    name: 'storydata-conversation-css',
    setup(builder) {
      builder.onLoad({filter:/[/\\]lg-storydata[/\\]src[/\\]styles\.css$/}, async ({path}) => {
        const {compile} = await import('@tailwindcss/node')
        const {Scanner} = await import('@tailwindcss/oxide')
        const compiler = await compile(await readFile(path, 'utf8'), {base:dirname(path),onDependency:()=>{}})
        const scanner = new Scanner({sources:compiler.sources})
        return {contents:compiler.build(scanner.scan()),loader:'text'}
      })
    },
  })
  await build({ plugins, ...(id === 'lg-storydata' && {jsx:'automatic'}), absWorkingDir: root, nodePaths: [root + 'node_modules'], entryPoints: [`${id}/${source}`],
    outfile: `${id}/client.js`, bundle: true, format: 'cjs', platform: 'browser',
    target: 'es2022', external: ['react', 'react/jsx-runtime', ...(['lg-storydata','lg-dashboard','lg-chat'].includes(id) ? ['react-dom'] : []), '@deepseek-ai/dsh-client-ui-primitives'], loader: { '.css': 'text', '.png':'dataurl' },
    banner: { js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;` },
    footer: { js: 'return module.exports; } });' }, legalComments: 'eof' })
}

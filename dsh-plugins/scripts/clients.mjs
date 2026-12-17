import {globSync, readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))

// Validate targets before writing any bundles. A host-only plugin has no client source.
export function pluginEntries(targets = []) {
  const paths = globSync('lg-*/package.json', {cwd: root}).sort()
  const ids = paths.map(path => dirname(path))
  for (const target of targets) {
    if (!ids.includes(target)) throw Error(`未知 LG 插件 ${target}。可选插件有 ${ids.join('、')}`)
  }
  return paths.filter(path => !targets.length || targets.includes(dirname(path))).map(path => {
    const id = dirname(path)
    const manifest = JSON.parse(readFileSync(join(root, path), 'utf8'))
    if (manifest.name !== id) throw Error(`${path} 的 name 必须与目录名一致`)
    const client = manifest.exports?.['./client']
    if (!client && !manifest.dsh?.client) return {id}
    if (client !== './client.js' || !manifest.dsh?.client) {
      throw Error(`${path} 需要同时声明 dsh.client 和 "./client": "./client.js"`)
    }
    const sources = globSync('src/client.{js,jsx}', {cwd: join(root, id)})
    if (sources.length !== 1) throw Error(`${id} 需要唯一的 src/client.js 或 src/client.jsx 入口`)
    return {id, source: sources[0]}
  })
}

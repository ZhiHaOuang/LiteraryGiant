import {existsSync, mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {root} from './clients.mjs'

const [id, ...extra] = process.argv.slice(2)
if (extra.length || !/^lg-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
  throw Error('用法 npm run new:panel -- lg-my-panel')
}

// Reserve the directory first. Never merge a template into an existing plugin.
const dir = join(root, id)
if (existsSync(dir)) throw Error(`${id} 已存在，请选择其他插件名。`)
mkdirSync(dir)
mkdirSync(join(dir, 'src'))
const write = (file, text) => writeFileSync(join(dir, file), text, {flag:'wx'})
write('index.js', '// The host entry makes this client discoverable by DSH.\nexport function apply() {}\n')
write('cordis.patch.yml', `- insert:
    - id: ${id}
      name: ${id}
`)
write('src/client.jsx', `import React from 'react'
import {registerPanel} from '../../shared/register-panel.jsx'

export const inject = ['slots']

function Panel() {
  return <main><h1>${id}</h1></main>
}

export function apply(ctx) {
  registerPanel(ctx, {id:'${id}', order:30, title:'${id}', icon:'◇'}, Panel)
}
`)
write('package.json', JSON.stringify({
  name: id, version:'0.1.0', private:true, type:'module',
  exports: {'.':'./index.js', './client':'./client.js', './package.json':'./package.json'},
  files: ['index.js', 'client.js', 'cordis.patch.yml'],
  engines: {dsh:'>=0.2.2-rc.1 <0.2.3-0'},
  peerDependencies: {'@deepseek-ai/cordis':'~4.1.0'},
  dsh: {
    bundle: {patch:'./cordis.patch.yml'},
    client: {platform:'web', inject:['@deepseek-ai/dsh-client-ui-slots']},
  },
}, null, 2) + '\n')
console.log(`已创建 ${id}/src/client.jsx。运行 npm run check -- ${id} 验证面板。`)

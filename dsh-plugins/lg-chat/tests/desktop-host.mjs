// Run against the actual desktop host with a fresh credential-free profile.
// LG_CHAT_UI_TEST_ROOT must be a LitIsLand directory; no existing profile is used.
import assert from 'node:assert/strict'
import {appendFileSync,copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const tests = dirname(fileURLToPath(import.meta.url))
const chat=resolve(tests,'..')
const brand=resolve(tests,'../../lg-brand')
const source = resolve(process.env.LG_SOURCE_ROOT ?? join(brand, '../..'))
assert.ok(process.env.LG_PLAYWRIGHT_MODULE, 'Set LG_PLAYWRIGHT_MODULE to an installed Playwright module')
assert.ok(process.env.LG_CHAT_UI_TEST_ROOT, 'Set LG_CHAT_UI_TEST_ROOT to an isolated LitIsLand directory')
const parent = resolve(process.env.LG_CHAT_UI_TEST_ROOT)
assert.ok(parent.split('/').includes('LitIsLand'), 'Use LitIsLand, never the daily app profile')
export async function startDesktop(preset,scenario=''){
if(preset)assert.ok(['lg','standard'].includes(preset))
mkdirSync(parent, {recursive:true})
const root = mkdtempSync(join(parent, 'desktop-'))
const profile = join(root, 'home/profiles/desktop')
const fixture = join(root, 'fixture')
mkdirSync(profile, {recursive:true})
mkdirSync(fixture)
copyFileSync(join(tests, preset?'planning-fixture.mjs':'session-fixture.mjs'), join(fixture, 'index.js'))
if(scenario==='character'){
 const {createCharacterFixture}=await import('../../lg-agent-teams/tests/character-fixture.mjs')
 createCharacterFixture(join(root,'story'))
}else if(scenario==='trial'){
 const {createBook}=await import('../../lg-books/tests/fixture.mjs')
 const {db}=createBook(join(root,'story'))
 if(process.env.LG_TEST_RETAIN_TRIAL==='1')db.exec("UPDATE documents SET state='archived' WHERE id=5")
 db.close()
}else if(preset){
 const {initializeBook,previewCreation}=await import(join(source,'dsh-plugins/lg-books/src/initialize.js'))
 initializeBook({...previewCreation(join(root,'story'),'守灯人工作室'),operation:'lg-planning-desktop-test'})
}else{
writeFileSync(join(fixture, 'chapter.md'), '# The bridge at dawn\n\n她把钥匙放在窗沿，没有告诉来访者。\n')
mkdirSync(join(fixture,'plans'))
writeFileSync(join(fixture,'plans/outline.md'),'# 第一幕：港口夜访（12–14章）\n任务：借旧钥匙试探来访者，保留身份悬念。\n\n| 章号 | 标题 | 核心事件 |\n| --- | --- | --- |\n| 12 | 旧钥匙 | 主角认出钥匙却不说破，以假地名回试对方。 |\n| 13 | 暗潮 | 来访者离开港口，留下一把用途不明的钥匙。 |\n')
}
writeFileSync(join(fixture, 'package.json'), JSON.stringify({name:'lg-chat-ui-fixture',version:'0.0.0',type:'module',exports:'./index.js',dsh:{bundle:{patch:'./cordis.patch.yml'}}}))
writeFileSync(join(fixture, 'cordis.patch.yml'), '- insert:\n    - id: lg-chat-ui-fixture\n      name: lg-chat-ui-fixture\n')
const dependencies = {
  'dsh-claude-style':'link:'+join(source,'dsh-plugins/dsh-claude-style'),
  'dsh-better-sidebar':'link:'+join(source,'dsh-plugins/dsh-better-sidebar'),
  'lg-brand':'link:'+brand,
  ...preset?{'lg-books':'link:'+join(chat,'../lg-books'),'lg-agent-teams':'link:'+join(chat,'../lg-agent-teams')}:{},
  'lg-chat':'link:'+chat,
  'lg-chat-ui-fixture':'link:'+fixture,
}
for (const pkg of ['ui-layout','ui-conversation','ui-sidebar','ui-workspace']) {
  dependencies['@deepseek-ai/dsh-client-'+pkg]='link:'+join(source,'dsh/packages/client',pkg)
}
// Resolve only already-built local packages; never install or fetch dependencies.
for(const [name,target] of Object.entries(dependencies)){
  const link=join(profile,'node_modules',name)
  mkdirSync(dirname(link),{recursive:true})
  symlinkSync(target.slice('link:'.length),link,'dir')
}
writeFileSync(join(profile,'package.json'),JSON.stringify({name:'dsh-profile-desktop',private:true,dependencies,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','dsh-claude-style','dsh-better-sidebar','lg-brand',...preset?['lg-books','lg-agent-teams']:[],'lg-chat','lg-chat-ui-fixture']}}},null,2))
writeFileSync(join(profile,'cordis.patch.yml'), '- id: locale\n  name: "@deepseek-ai/dsh-client-locale"\n  config:\n    preference: en\n- id: ui-skin-claude-style\n  name: dsh-claude-style\n  config:\n    brandName: LiteraryGiant\n    sodium: on\n')

const env={...process.env,DSH_HOME:join(root,'home')}
if(preset){
 Object.assign(env,{LG_TEST_PRESET:preset,LG_TEST_SCENARIO:scenario,LG_TEST_LOG:join(root,'trace.jsonl'),LG_FIXTURE_BOOK:join(root,'story'),LG_DSH_ROOT:join(source,'dsh')})
 appendFileSync(join(profile,'cordis.patch.yml'),`- id: lg-books
  config:
    projects: [${JSON.stringify(env.LG_FIXTURE_BOOK)}]
- id: ui-settings-account
  name: "@deepseek-ai/dsh-client-ui-settings-account"
  config:
    step: done
    completion: skipped
- id: agent-default-model
  config:
    provider: lg-local-fixture
    model: planning-test
- id: lg-agent-teams
  config:
    provider: lg-local-fixture
    model: planning-test
    budgetMode: usage
`)
}
const {_electron} = await import(process.env.LG_PLAYWRIGHT_MODULE)
const app = await _electron.launch({executablePath:process.env.LG_DESKTOP_EXECUTABLE ?? '/Applications/LiteraryGiant.app/Contents/MacOS/LiteraryGiant',args:['--user-data-dir='+join(root,'userData')],env,timeout:30000})
return {app,root,chat}
}

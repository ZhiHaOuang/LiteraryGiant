import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readBook, describeBook, containedFile } from '../src/read.js'
import { renameBook } from '../src/book-title.js'
import { readManuscript } from '../src/manuscript.js'
import { wordCount } from '../src/summary.js'
import { createBook } from './fixture.mjs'

function setup() { const root = mkdtempSync(join(tmpdir(),'lg-books-test-')); return { root, ...createBook(root) } }
function digest(root) {
  return readdirSync(root,{recursive:true}).filter(name => statSync(join(root,name)).isFile())
    .map(name => [name,createHash('sha256').update(readFileSync(join(root,name))).digest('hex')])
}

test('counts Han, English and digits without treating punctuation as words', () => {
  assert.equal(wordCount('林澈说：“Hello world，2026年！”'), 7)
  assert.equal(wordCount('  …！\n'), 0)
})
test('reads actual legacy schema, excludes candidates and avoids chapter/scene double counting', () => {
  const {root,db}=setup(); db.close()
  const before=digest(root), view=readBook(root)
  assert.equal(view.chapters.length,3)
  assert.equal(view.written,2)
  assert.equal(view.words,wordCount('林澈关上灯。海风停了。潮水上涨，她没有回头。'))
  assert.equal(view.acceptedWords,wordCount('林澈关上灯。海风停了。'))
  assert.equal(view.counts.candidates,1)
  assert.equal(view.characters[0].title,'林澈')
  assert.equal(view.chapters[1].source,'scenes')
  assert.match(view.overview,/守灯人/)
  assert.deepEqual(digest(root),before,'reading must not change or add book files')
})
test('candidate-only active prose is not counted as manuscript', () => {
  const {root,db,document}=setup();document(9,'chapter','候选章','这不是正式正文','candidate');db.close()
  assert.equal(readBook(root).chapters.length,3)
})
test('document and version must both be readable before counting words or showing an overview',()=>{
  const {root,db,document}=setup()
  writeFileSync(join(root,'ReferenceLibrary/bible/book-overview.json'),'{"text":""}')
  document(12,'chapter','候选章','未登记的章节','candidate')
  document(13,'scene','候选场','未登记的场景','candidate',3)
  db.exec("UPDATE document_versions SET state='draft' WHERE id IN (12,13)")
  db.exec("UPDATE document_versions SET state='candidate' WHERE id=7")
  db.close()
  const view=readBook(root)
  assert.deepEqual(view.chapters.map(c=>c.id),[1,3,5])
  assert.equal(view.words,wordCount('林澈关上灯。海风停了。潮水上涨，她没有回头。'))
  assert.ok(!view.overview)
  assert.deepEqual(view.outlines,[])
})

test('an unavailable chapter edition reserves the position and cannot fall back to an obsolete scene',()=>{
  const {root,db}=setup()
  db.exec("UPDATE document_versions SET state='candidate' WHERE id=1")
  db.close()
  const view=readBook(root)
  assert.deepEqual(view.chapters.map(c=>c.id),[1,3,5])
  assert.equal(view.chapters[0].words,0)
  assert.equal(view.chapters[0].version,null)
  assert.equal(view.chapters[0].source,'unavailable')
  assert.equal(view.words,wordCount('潮水上涨，她没有回头。'))
  assert.throws(()=>readManuscript(root,1),/当前正文版本/)
})
test('unreadable current prose reports a state error without exposing it or hiding explicit candidate history', () => {
  const {root,db}=setup()
  const original=readManuscript(root,1)
  const candidate=original.versions.find(v=>v.state==='candidate')
  assert.equal(readManuscript(root,1,candidate.id).selected.content,'候选文本不能计入正式正文')
  for (const table of ['documents','document_versions']) {
    const set=db.prepare(`UPDATE ${table} SET state=? WHERE id=1`)
    for (const state of ['candidate','archived','rejected','unknown']) {
      set.run(state)
      assert.throws(()=>readManuscript(root,1),error=>/当前正文版本.*状态/.test(error.message) && !error.message.includes('关上灯'))
      assert.throws(()=>readManuscript(root,2),/当前正文版本.*状态/)
    }
    for (const state of ['draft','final','accepted']) {
      set.run(state)
      assert.equal(readManuscript(root,1).document.content,original.document.content)
    }
  }
  db.exec('UPDATE documents SET active_version_id=4 WHERE id=1')
  db.close()
  assert.throws(()=>readManuscript(root,1),/请选择具有当前正文版本/)
  assert.throws(()=>readManuscript(root,6),/请选择具有当前正文版本/)
})
test('revoking a scene invalidates a chapter snapshot without reading the blocked text', () => {
  const {root,db}=setup()
  const original=readManuscript(root,1)
  db.exec("UPDATE document_versions SET state='rejected' WHERE id=2")
  const blocked=readManuscript(root,1)
  assert.notEqual(blocked.token,original.token)
  assert.equal(blocked.document.content,original.document.content)
  assert.throws(()=>readManuscript(root,2),/当前正文版本.*状态/)
  db.exec("UPDATE document_versions SET content='已撤回的未公开内容' WHERE id=2")
  assert.equal(readManuscript(root,1).token,blocked.token)
  db.exec('UPDATE documents SET active_version_id=NULL WHERE id=2')
  db.close()
  assert.throws(()=>readManuscript(root,1),/整章快照不完整/)
})
test('refuses a database belonging to another project', () => {
  const {root,db}=setup();db.prepare("UPDATE project_meta SET value='other' WHERE key='project_id'").run();db.close()
  assert.throws(()=>readBook(root),/标识与数据库不一致/)
})
test('refuses an active version owned by a different document', () => {
  const {root,db}=setup();db.prepare('UPDATE documents SET active_version_id=4 WHERE id=1').run();db.close()
  assert.throws(()=>readBook(root),/版本引用损坏/)
})
test('rejects symlinks escaping the selected book', () => {
  const {root,db}=setup();db.close()
  const outside=mkdtempSync(join(tmpdir(),'lg-external-'));writeFileSync(join(outside,'x'),'external')
  symlinkSync(join(outside,'x'),join(root,'escape'))
  assert.throws(()=>containedFile(root,'escape'),/本作品目录内/)
})
test('missing overview falls back to a labelled outline, malformed overview stays visible as warning', () => {
  const {root,db}=setup();db.close()
  writeFileSync(join(root,'ReferenceLibrary/bible/book-overview.json'),'{invalid')
  const view=readBook(root)
  assert.match(view.overview,/来自未来/)
  assert.equal(view.warnings.length,1)
})
test('new content is reflected on refresh; no session or persistent cache is involved', () => {
  const {root,db}=setup();const first=readBook(root)
  db.prepare("UPDATE document_versions SET content='海风' WHERE id=1").run();db.close()
  assert.equal(readBook(root).words,first.words-wordCount('林澈关上灯。海风停了。')+2)
})
test('unrecognized paths cannot create a new database', () => {
  const root=mkdtempSync(join(tmpdir(),'lg-empty-'))
  assert.throws(()=>describeBook(root))
  assert.deepEqual(readdirSync(root),[])
})

test('renaming preserves book identity, chapter versions and unrelated manifest fields', () => {
  const {root,db}=setup(), file=join(root,'.literarygiant/project.json')
  const original=JSON.parse(readFileSync(file,'utf8'))
  writeFileSync(file,JSON.stringify({...original,authorNote:'保留'}))
  const before=readBook(root), input={projectId:before.id,expectedName:before.name,name:'  海上来信  '}
  try {
    for(const name of [' ', '名'.repeat(201)]) assert.throws(()=>renameBook(root,{...input,name}),/作品名称/)
    assert.throws(()=>renameBook(root,{...input,projectId:'other'}),/作品标识/)
    const saved=renameBook(root,input)
    assert.deepEqual(describeBook(root),{id:before.id,path:before.path,name:'海上来信'})
    assert.equal(JSON.parse(readFileSync(file,'utf8')).authorNote,'保留')
    assert.equal(readBook(root).revision,before.revision)
    assert.equal(db.prepare("SELECT value FROM project_meta WHERE key='project_name'").get().value,saved.name)
    assert.throws(()=>renameBook(root,{...input,name:'过期修改'}),/书名已变化/)
    db.prepare("UPDATE project_meta SET value=? WHERE key='project_name'").run(before.name)
    assert.deepEqual(renameBook(root,input),saved)
    assert.equal(db.prepare("SELECT value FROM project_meta WHERE key='project_name'").get().value,saved.name)
  } finally {db.close()}
})

test('a failed SQLite commit restores the original title and a retry succeeds', () => {
  const {root,db}=setup(), before=describeBook(root), file=join(root,'.literarygiant/project.json')
  const original=readFileSync(file,'utf8'), input={projectId:before.id,expectedName:before.name,name:'新书名'}
  try {
    db.exec('PRAGMA journal_mode=DELETE; BEGIN')
    db.prepare('SELECT value FROM project_meta').get()
    assert.throws(()=>renameBook(root,input),/locked|busy/i)
    assert.equal(readFileSync(file,'utf8'),original)
    db.exec('ROLLBACK')
    assert.equal(renameBook(root,input).name,input.name)
  } finally {db.close()}
})

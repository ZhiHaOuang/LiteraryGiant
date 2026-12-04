import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {findInBook,passageMatches} from '../src/reading-search.js'

test('literal searches preserve UTF-16 offsets, ignore case and paginate at the next hit',()=>{
  assert.deepEqual(passageMatches('🪶[A] 与 [a]','[a]').map(h=>[h.start,h.end,h.quote]),[[2,5,'[A]'],[8,11,'[a]']])
  assert.deepEqual(passageMatches('a'.repeat(45),'a',40).map(h=>h.start),[40,41,42,43,44])
})

test('whole-book results use the inspected revision and only the readable prose of other chapters',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE documents(id INTEGER PRIMARY KEY,title,kind,state,active_version_id,sequence,parent_id);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id INTEGER,content TEXT,state);
    INSERT INTO documents VALUES (1,'A','chapter','accepted',11,1,NULL),(2,'B','chapter','draft',22,2,NULL),
    (3,'B1','scene','draft',33,3,2),(4,'A1','scene','accepted',44,4,1),(5,'C','chapter','archived',55,5,NULL);
    INSERT INTO document_versions VALUES(11,1,'old','accepted'),(12,1,'new needle','candidate'),(22,2,'','draft'),
    (33,3,'needle','draft'),(44,4,'needle','accepted'),(55,5,'needle','accepted')`)
  const books={readState:(p,fn)=>{assert.equal(p,'fixture');return fn(db)}}
  const search=(options={})=>findInBook(books,{path:'fixture',document:1,version:12,query:'needle',...options})
  assert.deepEqual(search().items.map(h=>[h.title,h.version]),[['A',12],['B1',33]])
  assert.deepEqual(search({query:'old'}).items,[])
  db.prepare('UPDATE document_versions SET content=? WHERE id=12').run('needle '.repeat(42))
  const one=search(),two=search({cursor:one.next})
  assert.equal(one.items.length,40)
  assert.deepEqual(two.items.map(h=>[h.document,h.start]),[[1,280],[1,287],[3,0]])
  assert.equal(two.next,null)
  assert.throws(()=>search({query:' '}))
})


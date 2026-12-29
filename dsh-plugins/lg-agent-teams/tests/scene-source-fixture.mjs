import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBook} from '../../lg-books/tests/fixture.mjs'
import {accessState} from '../../lg-books/src/state.js'
import {readNarrativeRecords} from '../../lg-books/src/story-data/queries.js'
import {importStoryData} from '../../lg-books/src/story-data/store.js'
import {contractHash,digest} from '../../lg-books/src/story-data/validate.js'

// Chapter 1 owns prose. Chapter 2 relies on scenes 9 then 4, with identical
// first lines and a scene version distinct from its document ID. Chapter 3 is empty.
export function sceneBook({twin=false}={}){
  const path=mkdtempSync(join(tmpdir(),'lg-scene-source-'))
  const {db,document}=createBook(path)
  db.prepare("UPDATE document_versions SET content='林澈的未采用场景。' WHERE id=2").run()
  db.prepare("UPDATE document_versions SET content=? WHERE id=3").run(' \n　')
  document(9,'scene','启航','潮水上涨。\r\n　\r\n  西港封锁，货船禁航。  ','draft',3)
  document(10,'scene','未采用','船工林澈的候选。','candidate',3)
  document(11,'scene','归档','船工林澈的旧稿。','archived',3)
  db.prepare('UPDATE documents SET sequence=2 WHERE id=9').run()
  db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) SELECT 90,9,2,'draft',content,'换版','' FROM document_versions WHERE id=9").run()
  db.prepare("INSERT INTO document_versions(id,document_id,version_number,state,content,reason,created_at) VALUES(40,4,2,'draft',?,'测试','')").run('潮水上涨。\n\n 船工林澈亲眼看见父亲还活着。 ')
  db.prepare('UPDATE documents SET active_version_id=40 WHERE id=4').run()
  const cite=(version_id,paragraph,quote)=>{
    const {content,document_id}=db.prepare('SELECT document_id,content FROM document_versions WHERE id=?').get(version_id)
    return {document_id,version_id,sha256:digest(content),paragraph,quote}
  }
  const first=cite(1,1,'林澈关上灯'),port=cite(9,2,'西港封锁'),boat=cite(40,2,'船工林澈亲眼看见父亲还活着。')
  const waves=[9,40].map(v=>cite(v,1,'潮水上涨。'))
  db.close()
  const entity=(id,alias,proof)=>({expected_revision:null,record:{
    schema_version:'1.0.0',id,type:'entity',title:'林澈',summary:alias+'林澈。',basis:'text',
    scope:{kind:'book',description:'合成样本',targets:[]},story_time:{kind:'unknown',label:'未知',after_event:null,before_event:null},
    evidence:[proof],author_note:'',links:[],payload:{entity_kind:'character',name:'林澈',aliases:[alias],description:alias}
  }})
  const records=[entity('person:lin','守灯人',first)]
  if(twin)records.push(entity('person:boat','船工',boat))
  importStoryData(path,{schema:'lg.story-data.batch.v1',contract_hash:contractHash,book_id:'test-book',branch:'main',
    operation:'scene:test',run:{id:'scene:test',producer:'author',method:'合成回归'},records,
    coverage:[first,port,boat].map(({document_id,version_id,sha256})=>({document_id,version_id,sha256,status:'complete',note:'测试'}))})
  const books={readState:(p,fn)=>accessState(p,false,fn),changeState:(p,fn)=>accessState(p,true,fn),narrativeRecordsAt:readNarrativeRecords}
  return {path,books,boat,waves,edit:sql=>books.changeState(path,db=>db.prepare(sql).run())}
}

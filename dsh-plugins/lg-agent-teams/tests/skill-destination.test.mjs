import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {locateSkill,checkSelection} from '../src/outline-lookup.js'

const agent=text=>({session:{snapshotEvents:()=>[{type:'user/message',data:{
  id:'turn',source:{kind:'user'},content:[{type:'text',text}]
}}]}})

test('a skill phrase cannot borrow a different destination or an embedded write verb',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE project_meta(key,value); INSERT INTO project_meta VALUES('project_id','fixture');
    CREATE TABLE documents(id INTEGER PRIMARY KEY,kind,state,sequence,active_version_id);
    INSERT INTO documents VALUES(1,'chapter','accepted',1,10);
    CREATE TABLE document_versions(id INTEGER PRIMARY KEY,document_id,state,content);
    INSERT INTO document_versions VALUES(10,1,'accepted','沈枝掌心升起火焰，林澈退了一步。');
    PRAGMA query_only=ON;`)
  const records=['沈枝','林澈'].map((name,i)=>({id:'id'+i,type:'entity',
    payload:{entity_kind:'character',name,aliases:[]},approval:'candidate',freshness:'current',
    related_changed:[],evidence:[{document_id:1,version_id:10}]}))
  const books={readState:(_,fn)=>fn(db),narrativeRecordsAt:()=>records}
  function verify(text,allowed){
    const author=agent(text)
    const {selection}=locateSkill(books,'book',author,{name:'沈枝',skill:'控火'})
    assert.equal(selection.outline_target.id,'id0',text)
    assert.equal(selection.author_request.allowed,allowed,text)
    checkSelection(books,'book',author,selection,false)
    if(allowed)checkSelection(books,'book',author,selection,true)
    else assert.throws(()=>checkSelection(books,'book',author,selection,true),/未明确/,text)
  }
  for(const text of [
    '请在林澈的档案里登记沈枝的控火能力。','给林澈更新沈枝的控火能力。',
    '请在林澈的人物档案中把沈枝的控火能力登记。','在草稿中更新沈枝的控火能力。',
    '看一下有没有人更新沈枝的控火能力。','请问能更新沈枝的控火能力',
    '计划明天更新沈枝的控火能力。'
  ])verify(text,false)
  for(const text of [
    '请在沈枝的档案里登记沈枝的控火能力。','请帮我把沈枝的控火能力登记到人物档案。',
    '只登记沈枝的控火能力。','根据原文更新沈枝的控火能力。',
    '请按前一章更新沈枝的控火能力。','请梳理沈枝的控火能力，把核实的变化更新到沈枝的档案。'
  ])verify(text,true)
  for(const [text,member] of [
    ['截至第1章，请更新沈枝的控火能力，只改限制。','limit'],
    ['请更新沈枝的控火能力，只改限制。','limit'],['请只更新沈枝的控火能力的用途。','uses'],
    ['帮我更新沈枝的控火能力。仅改必要条件。','condition'],['更新沈枝控火能力的代价','cost'],
    ['请更新沈枝的控火能力的掌握程度。','level'],['只更新沈枝的控火能力中的表现。','performance'],
    ['请更新沈枝的控火能力的具体表现。','performance'],['请更新沈枝的控火能力，只改已验证用途。','uses']
  ]){
    const author=agent(text)
    const {selection}=locateSkill(books,'book',author,{name:'沈枝',skill:'控火'})
    assert.equal(selection.author_request.skill_member,member,text)
    assert.doesNotThrow(()=>checkSelection(books,'book',author,selection,true))
    const other=structuredClone(selection)
    other.author_request.skill_member=member==='uses'?'limit':'uses'
    assert.throws(()=>checkSelection(books,'book',author,other,true))
    delete other.author_request.skill_member
    assert.throws(()=>checkSelection(books,'book',author,other,true))
  }
  for(const text of [
    '更新沈枝的控火能力，只改限制和代价。','请更新沈枝的控火能力，只改限制。等我确认。',
    '请更新沈枝的控火能力，只改可用的地方。','先不要更新沈枝的控火能力，只改限制。',
    '给林澈更新沈枝的控火能力，只改限制。','请更新沈枝的控火能力，只改限制吗？',
  ])verify(text,false)
})

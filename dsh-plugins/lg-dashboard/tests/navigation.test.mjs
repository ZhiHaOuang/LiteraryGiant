import test from 'node:test'
import assert from 'node:assert/strict'
import {bookSelection,GLOBAL_PANEL,NOVEL_PANEL} from '../src/navigation.js'

test('workspace follows the focused novel in split panes, never the global or conversation target',()=>{
 const handlers=new Set(),seen=[]
 const pages={active:undefined,source:{subscribe(fn){handlers.add(fn);return ()=>handlers.delete(fn)}}}
 const select=(panelId,path)=>{
  pages.active={panelId,target:{path}}
  for(const notify of handlers)notify()
 }
 select(NOVEL_PANEL,'/shelf/one')
 const stop=bookSelection({pages}).subscribe(path=>seen.push(path))
 select(NOVEL_PANEL,'/shelf/two')
 select(GLOBAL_PANEL,'/shelf/two')
 select(null,'/shelf/one')
 select(NOVEL_PANEL,'/shelf/one')
 stop()
 select(NOVEL_PANEL,'/shelf/two')
 assert.deepEqual(seen,['/shelf/one','/shelf/two',undefined,undefined,'/shelf/one'])
 assert.equal(handlers.size,0)
})

test('single-panel hosts publish an already open book and clear it on unmount',()=>{
 const selection=bookSelection({}),seen=[]
 const leave=selection.mount('/shelf/one')
 const stop=selection.subscribe(path=>seen.push(path))
 leave()
 const close=selection.mount('/shelf/two')
 stop()
 close()
 assert.deepEqual(seen,['/shelf/one',undefined,'/shelf/two'])
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {focusStoryCard} from '../src/story-card-motion.js'

function fixture(top,bottom){
 const focused=[],scrolled=[]
 const button={dataset:{section:'world'},focus:options=>focused.push(options),scrollIntoView:options=>scrolled.push(options),
  getBoundingClientRect:()=>({top,bottom})}
 const deck={querySelectorAll:()=>[button],closest:()=>({getBoundingClientRect:()=>({top:40,bottom:500})})}
 return {deck,focused,scrolled}
}
test('a selected story module keeps keyboard focus without moving the canvas when already visible',()=>{
 const f=fixture(70,150)
 focusStoryCard(f.deck,'world')
 assert.deepEqual(f.focused,[{preventScroll:true}])
 assert.deepEqual(f.scrolled,[])
})
test('explicitly opening or closing an offscreen module restores it to the nearest edge',()=>{
 for(const [top,bottom] of [[10,90],[470,550]]){
  const f=fixture(top,bottom)
  focusStoryCard(f.deck,'world')
  assert.deepEqual(f.scrolled,[{block:'nearest',inline:'nearest'}])
 }
})
test('a missing selection does not change focus or scroll',()=>{
 const f=fixture(0,30)
 focusStoryCard(f.deck,'plot')
 assert.deepEqual(f.focused,[])
 assert.deepEqual(f.scrolled,[])
})

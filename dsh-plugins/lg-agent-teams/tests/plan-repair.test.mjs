import assert from 'node:assert/strict'
import test from 'node:test'
import {resumePlanner} from '../src/plan-repair.js'

async function resume(extra){
  let listener,prompt,removed=false
  const agent={id:'owner',inbox:{nextStep:[]}}
  const task={id:'task-B',child:'child-B',role:'planning',option_count:2,correction:'缺少一项取舍',...extra}
  const ctx={on(name,f){
    assert.equal(name,'subagent/end')
    listener=f
    return ()=>{removed=true}
  },subagents:{async sendMessage(parent,child,[message]){
    assert.equal(parent,agent)
    assert.equal(child,task.child)
    prompt=message.text
    listener({parentSessionId:agent.id,id:child,stopReason:'completed'})
  }}}
  const store={update:(id,fields)=>{assert.equal(id,task.id);Object.assign(task,fields)},
    task:()=>({...task,status:'completed',artifact:{options:2}})}
  const outcome=await resumePlanner(ctx,agent,task,store,new AbortController().signal)
  assert.equal(removed,true)
  assert.equal(outcome.continuations,1)
  assert.match(prompt,/继续原任务 task-B.*缺少一项取舍/u)
  return prompt
}

test('a restored planner can reuse a complete on-screen receipt only for the same assignment',async()=>{
  const text=await resume({context_read:true})
  assert.match(text,/task_id.*task-B.*完整.*正文.*题号/u)
  assert.match(text,/lg_planning_submit/u)
  assert.match(text,/否则.*先调用 lg_team_context/u)
})
test('cold, partial or refinement tasks still start with the ordinary context tool',async()=>{
  for(const options of [{},{context_read:false},{context_read:true,option_count:1},{role:'analysis',context_read:true}]){
    const text=await resume(options)
    assert.match(text,/先调用 lg_team_context 核对原任务/u)
    assert.doesNotMatch(text,/lg_planning_submit/u)
  }
})

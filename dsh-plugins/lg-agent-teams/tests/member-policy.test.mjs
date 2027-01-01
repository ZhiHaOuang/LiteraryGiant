import test from 'node:test'
import assert from 'node:assert/strict'
import {analysisPrompt,presetHash} from '../presets/roles.js'
import {taskTools} from '../src/outline.js'
import {usePlanningLow,requestedProgress} from '../src/member-policy.js'

test('Low is confined to an eligible first single proposal',()=>{
  const task={preset:'lg-planning',option_count:1}
  const eligible=(plan,details={},settings='low')=>usePlanningLow({...task,...details},{plan},settings)
  assert.equal(eligible(undefined),true)
  assert.equal(eligible({contract:{cards:{total:1}}}),true)
  for(const plan of [{previous:{selected:'a'}},{authorAnswer:'沿用上一案'},
      {contract:{selection:'expand'}},{contract:{cards:{total:2}}}])assert.equal(eligible(plan),false)
  for(const details of [{option_count:2},{preset:'lg-analysis'},{preset:'lg-writing'},{preset:undefined}])
    assert.equal(eligible(undefined,details),false)
  assert.equal(eligible(undefined,{},'off'),false)
  assert.equal(usePlanningLow(task,{archive_domain:'people'},'low'),false)
})

test('source, author opt-in, correction and remaining lookup scope determine each visible step',()=>{
  const task={role:'planning',preset:'lg-planning',story_access:'chapters'}
  assert.deepEqual(taskTools(task),['lg_team_context'])
  const read={...task,context_read:true}
  assert.deepEqual(taskTools(read),['lg_story_lookup','lg_planning_submit'])
  for(const patch of [{story_reads:[1,2,3,4]},{choiceDraft:{}},{evidenceDraft:{}},{closed_check:true},{trial:{}}])
    assert.deepEqual(taskTools({...read,...patch}),['lg_planning_submit'])
  assert.deepEqual(taskTools({...read,role:'writing',preset:'lg-writing'}),['lg_writing_submit'])
  assert.deepEqual(taskTools({...read,report_progress:true}),['lg_chat_progress','lg_story_lookup','lg_planning_submit'])
  assert.deepEqual(taskTools({role:'planning'}),['lg_chat_progress','lg_team_context','lg_planning_submit'])
  assert.equal(requestedProgress('分析后汇报工作进度'),true)
  for(const line of ['无需汇报进度','汇报进展？','故事情节进展','不要同步工作进度',''])
    assert.equal(requestedProgress(line),false)
})

test('analysis builds only the assigned judgement and fingerprints the actual intervention',()=>{
  const role={objective:'谁知道今晚换岗？'}
  const ordinary={objective:'比较节奏',brief:'人物认知',chapters:[{text:'她知道'}]}
  const text=analysisPrompt(ordinary)
  assert.doesNotMatch(text,/lg_outline_|未知动机不抹去/)
  assert.match(text,/lg_analysis_submit/)
  const special=analysisPrompt(role)
  assert.match(special,/未知动机不抹去已明示的知情/)
  assert.equal(analysisPrompt({...role,focus:'节奏'}),text)
  assert.equal(analysisPrompt({...role,trial:{step:'review'}}),text)
  const archive=analysisPrompt({...role,outline_action:'propose'})
  assert.match(archive,/lg_outline_propose/)
  assert.doesNotMatch(archive,/lg_analysis_submit|未知动机不抹去/)
  assert.notEqual(presetHash('analysis',false,role),presetHash('analysis',false,ordinary))
  assert.equal(presetHash('analysis',false,ordinary),presetHash('analysis'))
})

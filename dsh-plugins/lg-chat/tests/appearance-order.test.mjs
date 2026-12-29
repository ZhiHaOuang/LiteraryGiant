import test from 'node:test'
import assert from 'node:assert/strict'
import {appearanceProof,characterFindings} from '../src/character-presence.js'
import {completeAudit} from '../src/chapter-audit.js'

function inspect(note,status='missing',passage=note){
  const name='贺千寻'
  const quote=name+(status==='missing'?'在风暴后失踪。':'身受重伤，昏迷不醒。')
  const history=[{name,status,evidence:[{kind:status,chapter:5,paragraph:1,quote,document_id:9,version_id:7}]}]
  const chapters=[{number:6,note},{number:7,note:name+'交出船票。'}]
  const work={candidate:{basis:{characterHistory:history}},contract:{checks:[]},
    pending:{id:'d',revision:1,board:{beats:[{chapters}]}}}
  const proof={index:1,verdict:'explained',chapter:6,passage,reason:'核对获救的人及时间'}
  const {retry}=completeAudit(work,{candidateId:'d',coverage:chapters.map(({number,note})=>({
    chapter:number,passage:note,check:'本人行动前是否已有依据',links:number===7?[6]:[],proofs:[proof]}))})
  return {explained:appearanceProof(history[0],note,proof),
    mention:appearanceProof(history[0],note,{...proof,verdict:'mention'}),
    affected:characterFindings(chapters,history)[0]?.affected??[],retry:retry?.numbers??[]}
}
const clear={explained:true,mention:false,affected:[],retry:[]}
const action={explained:false,mention:false,affected:[6,7],retry:[6,7]}
const mention={explained:false,mention:true,affected:[7],retry:[6,7]}
const late={explained:false,mention:false,affected:[6],retry:[6]}

test('a rescue observed by a character cannot account for the observer',()=>{
  assert.deepEqual(inspect('白潮在港口见证贺千寻获救。'),clear)
  for(const verb of ['见证','看着','见到','目送'])assert.deepEqual(inspect('贺千寻在港口'+verb+'白潮获救。'),action)
  assert.deepEqual(inspect('贺千寻亲眼目睹白潮获救。'),action)
  assert.deepEqual(inspect('贺千寻在床边见证白潮苏醒。','injury'),action)
  assert.deepEqual(inspect('白潮声称看见贺千寻获救。'),mention)
})

test('a second subject cannot borrow a rescue from the same sentence',()=>{
  assert.deepEqual(inspect('白潮获救后，贺千寻推开船舱。'),action)
  assert.deepEqual(inspect('贺千寻推开船舱，白潮当夜获救。'),action)
  assert.deepEqual(inspect('获救的是白潮，贺千寻仍下落不明。'),mention)
  assert.deepEqual(inspect('贺千寻的搭档白潮获救。'),mention)
  assert.deepEqual(inspect('获救的是贺千寻。'),clear)
  assert.deepEqual(inspect('获救的是贺千寻的搭档。'),mention)
  assert.deepEqual(inspect('白潮把贺千寻救了出来。'),clear)
})

test('a later recovery explains the next chapter but cannot excuse the earlier action',()=>{
  const text='贺千寻推开船舱。次日，贺千寻获救。'
  assert.deepEqual(inspect(text),late)
  assert.deepEqual(inspect('前天，贺千寻推开船舱。贺千寻昨天才获救。'),late)
  assert.deepEqual(inspect('贺千寻前天推开船舱。今天贺千寻获救。'),late)
  assert.deepEqual(inspect('贺千寻推开船舱，次日才获救。'),late)
  assert.deepEqual(inspect('贺千寻昨天才获救。前天，贺千寻推开船舱。'),late)
  assert.deepEqual(inspect(text,'missing','贺千寻获救'),late)
  assert.deepEqual(inspect('贺千寻站了起来。次日，贺千寻苏醒。','injury'),late)
  assert.deepEqual(inspect('贺千寻次日获救。贺千寻推开船舱。'),clear)
})

test('a confirmed prior rescue can be revealed after the action in the same card',()=>{
  assert.deepEqual(inspect('上周，贺千寻获救。'),clear)
  assert.deepEqual(inspect('贺千寻上周获救。'),clear)
  assert.deepEqual(inspect('昨天，贺千寻推开船舱。救援队证实贺千寻上周已获救。'),clear)
  assert.deepEqual(inspect('贺千寻推开船舱。救援队证实贺千寻上周已获救。'),clear)
  assert.deepEqual(inspect('贺千寻站了起来。医师证实贺千寻上周已苏醒。','injury'),clear)
})

test('a completed search must identify the actual missing person',()=>{
  const found='守夜人连夜搜山，终于找到失踪多日的贺千寻。'
  assert.deepEqual(inspect(found),clear)
  assert.deepEqual(inspect(found,'injury'),mention)
  for(const prefix of ['准备','没有','承诺','声称','说，'])assert.deepEqual(inspect('守夜人'+prefix+'找到失踪多日的贺千寻。'),mention)
  for(const end of ['的背包','妹妹','遗体'])assert.deepEqual(inspect('守夜人找到了失踪多日的贺千寻'+end+'。'),mention)
})

test('the patient of a transfer does not act or recover merely by being carried',()=>{
  for(const transfer of ['船员把贺千寻从船舱带回。','守夜人将贺千寻从堤下带回了营地。','队员把贺千寻从屋里带走。']){
    assert.deepEqual(inspect(transfer,'injury'),mention,transfer)
    assert.deepEqual(inspect(transfer+'贺千寻次日苏醒。','injury'),clear,transfer)
  }
  assert.deepEqual(inspect('贺千寻从码头带回一封信。','injury'),action)
  assert.deepEqual(inspect('守将贺千寻从码头带回一条船。','injury'),action)
  assert.deepEqual(inspect('副将贺千寻从码头带走三名士兵。','injury'),action)
  assert.deepEqual(inspect('船员把贺千寻从船舱带回。贺千寻亲口作证。','injury'),action)
  assert.deepEqual(inspect('船员把贺千寻从船舱带回，随即贺千寻下令开船。','injury'),action)
})

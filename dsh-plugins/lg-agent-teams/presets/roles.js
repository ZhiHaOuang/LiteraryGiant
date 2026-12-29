import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

export const presetIds=Object.freeze({coordinator:'lg',analysis:'lg-analysis',planning:'lg-planning',writing:'lg-writing'})
export const mainPresetTools=Object.freeze(['lg_team_catalog','lg_team_prepare','lg_team_source','lg_team_delegate','lg_team_result','lg_team_cancel','lg_team_outline_find','lg_team_outline_sync','lg_team_outline_commit','lg_chat_read','lg_chat_update','lg_chat_progress','ask_user_question'])
export const memberTools=(role,lookup=false)=>['lg_team_context',...lookup&&['analysis','planning'].includes(role)?['lg_story_lookup']:[],'lg_'+role+'_submit']
export function presetPrompt(role){
  if(!Object.hasOwn(presetIds,role))throw Error('未知文学预设职责')
  return readFileSync(new URL('./prompts/'+role+'.md',import.meta.url),'utf8')
}
export const closedCheckPrompt=readFileSync(new URL('./prompts/closed-check.md',import.meta.url),'utf8')
export const presetHash=(role,closedCheck=false)=>createHash('sha256').update(closedCheck?closedCheckPrompt:presetPrompt(role)).digest('hex')
export const presetCatalog=()=>Object.entries(presetIds).map(([role,preset])=>({id:role,preset,executor:'native',version:'preset-v1',prompt:presetPrompt(role),method:null}))

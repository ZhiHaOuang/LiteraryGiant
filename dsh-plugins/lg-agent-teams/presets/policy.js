import z from '@deepseek-ai/schemastery'
import {presetIds,presetPrompt,closedCheckPrompt,mainPresetTools,memberTools} from './roles.js'

export const name='lg-preset-policy'
export const inject=['tools','systemPrompt','literaryTeams']
export const Config=z.object({role:z.union(Object.keys(presetIds).map(v=>z.const(v))).required()})
/** Preset-scoped persona and capability policy; never a second AgentLoop. */
export function apply(ctx,config){
  const allow=config.role==='coordinator'?mainPresetTools:[...memberTools(config.role,true),'lg_chat_progress',
    ...(config.role==='analysis'?['lg_outline_prior','lg_outline_propose','lg_outline_scan','lg_outline_review']:[])]
  // The host binds the allow-list to agent.ctx after the preset is mounted.
  // Filtering here would also hide preset-local ask_user_question from descendants.
  ctx.effect(()=>ctx.tools.guard(exec=>allow.includes(exec.name)?undefined:'此文学职责没有该工具权限'),'lg-preset: execution guard')
  const defaultText=presetPrompt(config.role)
  function persona({agent}){
    if(config.role==='analysis' && agent && ctx.literaryTeams.store.taskForChild(agent.id)?.closed_check)return closedCheckPrompt
    return defaultText
  }
  ctx.effect(()=>ctx.systemPrompt.section({name:'deployment:persona-prefix',order:ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),interpolate:false,text:persona}),'lg-preset: persona')
  ctx.effect(()=>ctx.systemPrompt.section({name:'deployment:persona-suffix',order:ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX'),text:''}),'lg-preset: suffix')
}

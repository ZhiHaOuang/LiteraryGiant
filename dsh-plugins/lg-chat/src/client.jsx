import {unfinishedChoice} from './planning-handoff.js'
import {authorMessage,isCurrentDecision} from './decision.js'
import React from 'react'
import {ChatWorkspace} from './workspace.jsx'
import {createBoardSource} from './source.js'
import {watchHandoffs} from './handoffs.js'
import css from './workspace.css'
export const inject=['slots','theme','sessions']
export function apply(ctx){
  const sources=new Map()
  const theme={getSnapshot:()=>ctx.theme.getTheme(),subscribe:fn=>ctx.on('theme/change',fn)}
  const sourceFor=id=>{if(!sources.has(id))sources.set(id,createBoardSource(id));return sources.get(id)}
  ctx.effect(()=>{const style=document.createElement('style');style.textContent=css;document.head.append(style);return()=>{style.remove();for(const source of sources.values())source.dispose();sources.clear()}},'lg-chat: styles and sources')
  ctx.slots.inject('main.conversation',()=>ctx.slots.register({name:'main.conversation',priority:-40,
    inject:sessionId=>{const source=sourceFor(sessionId);return {hooks:{board:source,theme},planPainted:source.painted,saveBoard:source.save,refreshBoard:source.refresh,
      saveTrial:source.saveTrial,observeHandoffs:()=>watchHandoffs(sessionId,ctx.sessions.list,ctx.get('sidebarRight'),source.refresh),
      characterStudy:source.characterStudy,
      trialAcceptance:source.trialAcceptance,
      compareTrial:source.compareTrial,
      replyToMain:async(run,answer,requestOptions=false)=>{
        await source.refresh()
        const snapshot=source.getSnapshot()
        const current=run.continueCard?unfinishedChoice(snapshot)?.command===run.continueCard:isCurrentDecision(snapshot,run)
        if(snapshot.error||!current)throw Error('待决定事项已更新或暂时无法读取，请查看最新选项。')
        const text=run.continueCard||authorMessage(run,answer,requestOptions)
        const result=await ctx.sessions.using(sessionId,{source:'controllerOperation'},ref=>ref.binding.session.prompt([{type:'text',text}],'queue'))
        if(!result.ok)throw Error(result.error.message)
        await source.refresh()
      }}},
  },ChatWorkspace))
}

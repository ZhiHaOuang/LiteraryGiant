import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
export const inject=['sessions','sessionPersistence','workspaceRegistry']
export async function apply(ctx){
 const seed=[]; const event=(type,data,surface=false)=>seed.push({seq:seed.length,time:Date.now()+seed.length,type,data,...(surface?{surfaceOp:'append'}:{})})
 event('agent-preset/selected',{agentPreset:'standard'})
 event('session/title',{title:'创作界面 · The bridge at dawn',messageSeqs:[],source:{kind:'user'}})
 for(let turn=1;turn<=2;turn++){
 event('turn/start',{turn});event('step/start',{turn,step:1})
 event('user/message',{id:randomUUID(),role:'user',content:[{type:'text',text:turn===1?'请核对人物的身份与当前认知，保留原文的悬念。':'请把对白归属解释清楚，同时保持克制的表达。'}],source:{kind:'user'}},true)
 const text=turn===1?`## 正文依据 · Narrative evidence

The bridge at dawn holds a quiet promise. 她知道钥匙在哪里，却不知道是谁推开了门。

- **世界事实**：钥匙仍在窗沿。
- **人物认知**：来访者以为钥匙已经遗失。
- **作者要求**：保留误会，不提前揭示身份。

| 层面 | 当前状态 |
| --- | --- |
| Story state | 候选，等待作者判断 |
| Character knowledge | 尚未获知钥匙位置 |

### 需要审查的部分

人物动机需要通过动作体现。参考 [chapter.md:3](./chapter.md:3)，保持原有事实；也可以查看 [创作参考](https://example.com/reference)。`:`### 修改建议 · Revision notes

“I thought you had left,” she said. 门外的人没有回答，只把伞靠在墙边。

补充说话者之后，动作和对白的关系更清楚。当前仍是候选，尚未采纳。

A deliberately long source name tests wrapping: [chapter-with-a-long-name-and-current-character-knowledge.md:23](./chapter.md:3)。

这段示例只用于界面验证，不会调用模型，也不会修改任何作品。`
 event('assistant/message',{turn,step:1,stream:[],message:{id:randomUUID(),role:'assistant',content:[{type:'text',text}],source:{kind:'model',provider:'fixture',model:'offline'}}},true)
 event('step/end',{turn,step:1});event('turn/end',{turn,reason:{kind:'completed'}})
 }
 const cwd=fileURLToPath(new URL('.',import.meta.url))
 const detached=ctx.sessions.prepare('lg-chat-ui-'+randomUUID(),{meta:{cwd}})
 const handle=await ctx.sessionPersistence.create(detached.header)
 await handle.append(seed)
 await handle.close()
 const workspace=await ctx.workspaceRegistry.create(cwd,'Chat UI fixture')
 await workspace.attachSession(detached.id)
}

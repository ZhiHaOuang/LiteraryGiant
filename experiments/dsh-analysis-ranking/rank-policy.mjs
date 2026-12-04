// Session-scoped DSH policy for the evidence-ranking experiment.
export const rankInstruction = '你负责揭示前的文学证据排序。先识别待解释的核心事件，再比较各条证据能区分哪些彼此竞争的解释。细节醒目、重复出现或被侦探注意，本身都不足以证明解释力。把只能引起好奇的内容与能约束事件经过的内容分别衡量。选前三时检查是否用两个相似观察占了同一位置；若它们共同构成必要的证据链，则说明联系。给出的判断限于片段所能支持的程度。'
export function applyRankingPolicy(ctx) {
  return ctx.systemPrompt.section({
    name: 'experiment:literary-evidence-ranking',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1,
    interpolate: false,
    text: rankInstruction,
  })
}

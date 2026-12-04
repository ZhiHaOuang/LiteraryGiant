import { readFileSync } from 'node:fs'

export const name = 'lg-narrative-consistency'
export const inject = ['agentPresets']
export const presetId = name

export async function* apply(ctx, config = {}) {
  const prompt = config.prompt ?? readFileSync(new URL('./prompt.txt', import.meta.url), 'utf8').trim()
  yield await ctx.agentPresets.register({
    id: presetId,
    name: 'LG 叙事一致性审读',
    order: 15,
    description: '核对给定正文中的冲突、合理叙事与条件性疑点。',
    plugins: [
      {
        id: 'persona',
        name: '@deepseek-ai/dsh-persona',
        config: { prefix: prompt, complete: true, includeRuntimeContext: false },
      },
      { id: 'tool-policy', name: new URL('./tools.js', import.meta.url).href },
      { id: 'native-executor', name: '@deepseek-ai/dsh-tool-executor-native' },
    ],
  })
}

export const name = 'lg-consistency-closed-text'
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => ctx.tools.restrict({ allow: [] }), 'closed-text review')
}

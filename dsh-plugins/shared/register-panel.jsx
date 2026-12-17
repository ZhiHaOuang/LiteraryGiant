import React from 'react'

// Cordis owns both slots. Plugin-specific navigation stays in each client's apply().
export function registerPanel(ctx, {id, order, title, icon, zh}, render) {
  const locale = zh ? {locale: id} : {}
  if (zh) ctx.effect(() => ctx.locale.register(id, {
    zh: {title: zh}, en: {title},
  }), `${id}: locale`)
  ctx.slots.inject('main', () => ctx.slots.register({name: 'main', key: id, ...locale}, render))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id, order, label: () => title, ...locale,
  }, () => <span aria-hidden="true">{icon}</span>))
}

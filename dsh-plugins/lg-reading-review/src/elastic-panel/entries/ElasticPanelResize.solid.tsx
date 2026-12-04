import { createEffect, onMount, onCleanup } from 'solid-js'
import type { PanelOptions } from '../ElasticPanelResizeEngine.js'
import { panelLifecycle } from '../motion-runtime'
export function ElasticPanelResize(props: PanelOptions) {
  let host!: HTMLDivElement
  const instance=panelLifecycle()
  createEffect(()=>instance.update({height:props.height,reducedMotion:props.reducedMotion,label:props.label}))
  onMount(()=>instance.mount(host))
  onCleanup(instance.destroy)
  return <div ref={host}/>
}

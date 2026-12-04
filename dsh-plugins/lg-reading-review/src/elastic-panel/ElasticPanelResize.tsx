import React, { useEffect, useRef } from 'react'
import type { PanelOptions } from './ElasticPanelResizeEngine.js'
import { panelLifecycle } from './motion-runtime'

export function ElasticPanelResize({ height, reducedMotion, label }: PanelOptions) {
  const host=useRef<HTMLDivElement>(null)
  const controller=useRef<ReturnType<typeof panelLifecycle> | null>(null)
  useEffect(()=>{
    const instance=panelLifecycle()
    controller.current=instance
    instance.mount(host.current!)
    return ()=>{instance.destroy();controller.current=null}
  },[])
  useEffect(()=>controller.current?.update({height,reducedMotion,label}),[height,reducedMotion,label])
  return <div ref={host}/>
}

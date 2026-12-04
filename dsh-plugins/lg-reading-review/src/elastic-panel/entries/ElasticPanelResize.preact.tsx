/** @jsxImportSource preact */
import { useEffect, useRef } from 'preact/hooks'
import type { PanelOptions } from '../ElasticPanelResizeEngine.js'
import { panelLifecycle } from '../motion-runtime'
export function ElasticPanelResize({height,reducedMotion,label}: PanelOptions) {
  const host=useRef<HTMLDivElement>(null)
  const instance=useRef<ReturnType<typeof panelLifecycle> | null>(null)
  useEffect(()=>{
    const runtime=panelLifecycle()
    instance.current=runtime
    runtime.mount(host.current!)
    return ()=>{runtime.destroy();instance.current=null}
  },[])
  useEffect(()=>instance.current?.update({height,reducedMotion,label}),[height,reducedMotion,label])
  return <div ref={host}/>
}

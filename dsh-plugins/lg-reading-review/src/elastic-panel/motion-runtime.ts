import { mountElasticPanel, type PanelOptions, type PanelInstance } from './ElasticPanelResizeEngine.js'

// Options may arrive before a framework mounts its element.
export function panelLifecycle() {
  let current: PanelInstance | undefined
  let options: PanelOptions = {}
  function destroy() { current?.destroy(); current=undefined }
  return {
    mount(host: HTMLElement) { destroy(); current=mountElasticPanel(host,options) },
    update(next: PanelOptions) { options=next; current?.update(next) },
    destroy
  }
}

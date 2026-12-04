export interface PanelOptions {
  height?: number | string
  reducedMotion?: boolean
  startRatio?: number
  onCommit?: (ratio: number) => void
  label?: string
}
export interface SplitBounds { min: number; initial: number; max: number }
export interface PanelInstance {
  update(options?: PanelOptions): void
  destroy(): void
}
export function mountElasticPanel(host: HTMLElement, options?: PanelOptions): PanelInstance
export function mountElasticDivider(scene: HTMLElement, panel: HTMLElement, options?: PanelOptions, bounds?: SplitBounds): PanelInstance

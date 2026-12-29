// Allow TypeScript (`moduleResolution: bundler`) to type-check root-relative Vite dynamic imports
// used by feature tests via `vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))`.
// Uses a wildcard ambient module because TS treats leading-slash `declare module` names as augmentations.
declare module '*/echarts-mock' {
  type EChartsMockFn = import('vitest').Mock

  export interface EChartsMockInstance {
    setOption: EChartsMockFn
    resize: EChartsMockFn
    dispose: EChartsMockFn
    on: EChartsMockFn
    off: EChartsMockFn
  }

  export const echartsMockInstances: EChartsMockInstance[]
  export function echartsMockInitCalls(): number
  export function resetEChartsMock(): void
  export function init(...args: unknown[]): EChartsMockInstance

  const defaultExport: { init: typeof init }
  export default defaultExport
}

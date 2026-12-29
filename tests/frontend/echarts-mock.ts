import { vi } from 'vitest'

/**
 * Shared ECharts test double for feature slice tests.
 *
 * Usage in a feature test file (exact specifier required so Vite resolves from project root):
 *   vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))
 *
 * Import `{ echartsMockInstances, echartsMockInitCalls, resetEChartsMock }` from this module via
 * a normal relative or tsconfig alias path in test assertions, and call `resetEChartsMock()`
 * in `beforeEach` for isolation. Note: jsdom `clientWidth` is `0` by default — mock it to a
 * positive width (e.g. `vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)`)
 * when testing immediate initialization, because EChart defers init on 0-width containers.
 */
function createMockInstance() {
  return {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  }
}

export type EChartsMockInstance = ReturnType<typeof createMockInstance>

export const echartsMockInstances: EChartsMockInstance[] = []

let initCallCount = 0

export function echartsMockInitCalls(): number {
  return initCallCount
}

export function init(..._args: unknown[]): EChartsMockInstance {
  initCallCount += 1
  const instance = createMockInstance()
  echartsMockInstances.push(instance)
  return instance
}

export function resetEChartsMock(): void {
  for (const instance of echartsMockInstances) {
    instance.setOption.mockClear()
    instance.resize.mockClear()
    instance.dispose.mockClear()
    instance.on.mockClear()
    instance.off.mockClear()
  }
  echartsMockInstances.length = 0
  initCallCount = 0
}

export default { init }

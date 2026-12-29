import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EChart } from '@teacher-desk/ui'
import {
  echartsMockInitCalls,
  echartsMockInstances,
  resetEChartsMock,
} from './echarts-mock'

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

describe('shared echarts-mock module contract', () => {
  beforeEach(() => {
    resetEChartsMock()
  })

  it('can be wired via vi.mock(\'echarts\', () => import(\'/tests/frontend/echarts-mock\'))', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    const { rerender, unmount } = render(<EChart option={{ series: [] }} height={240} />)
    expect(echartsMockInstances).toHaveLength(1)
    expect(echartsMockInitCalls()).toBe(1)
    const instance = echartsMockInstances[0]
    expect(instance.setOption).toHaveBeenCalledTimes(1)
    expect(instance.setOption).toHaveBeenLastCalledWith(
      { series: [] },
      expect.objectContaining({ notMerge: true }),
    )

    rerender(<EChart option={{ series: [{ type: 'bar' }] }} height={240} />)
    expect(echartsMockInstances).toHaveLength(1)
    expect(instance.setOption).toHaveBeenCalledTimes(2)

    unmount()
    expect(instance.dispose).toHaveBeenCalledTimes(1)

    resetEChartsMock()
    expect(echartsMockInstances).toHaveLength(0)
    expect(echartsMockInitCalls()).toBe(0)
  })
})

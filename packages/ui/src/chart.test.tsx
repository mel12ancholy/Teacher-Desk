import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EChartsOption } from 'echarts'
import { EChart } from './index'

const mocks = vi.hoisted(() => {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  }
  return {
    instance,
    init: vi.fn(() => instance),
  }
})

vi.mock('echarts', () => ({
  init: mocks.init,
}))

let clientWidthValue = 800
let capturedObserverCallback: ResizeObserverCallback | undefined
let observerDisconnect: ReturnType<typeof vi.fn>
let observerObserve: ReturnType<typeof vi.fn>

class ControllableResizeObserver implements ResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    capturedObserverCallback = callback
  }
  observe = (target: Element) => {
    observerObserve(target)
  }
  unobserve(): void {}
  disconnect(): void {
    observerDisconnect()
  }
}

function notifyResize(target: Element, width: number): void {
  clientWidthValue = width
  capturedObserverCallback?.(
    [{ target, contentRect: { width, height: 300 } } as unknown as ResizeObserverEntry],
    {} as ResizeObserver,
  )
}

beforeEach(() => {
  clientWidthValue = 800
  capturedObserverCallback = undefined
  observerDisconnect = vi.fn()
  observerObserve = vi.fn()
  mocks.init.mockClear()
  mocks.instance.setOption.mockClear()
  mocks.instance.resize.mockClear()
  mocks.instance.dispose.mockClear()
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => clientWidthValue)
  vi.stubGlobal('ResizeObserver', ControllableResizeObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('EChart', () => {
  it('initializes once, sets option on mount and only re-sets option when option changes, disposes on unmount', () => {
    const option1 = { series: [{ type: 'bar', data: [1, 2] }] } as EChartsOption
    const option2 = { series: [{ type: 'line', data: [3, 4] }] } as EChartsOption

    const { container, rerender, unmount } = render(<EChart option={option1} height={400} className="custom-chart" />)
    const root = container.firstElementChild as HTMLElement
    expect(root).not.toBeNull()
    expect(root.style.height).toBe('400px')
    expect(root.className).toContain('custom-chart')
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.init).toHaveBeenCalledWith(root)
    expect(mocks.instance.setOption).toHaveBeenCalledTimes(1)
    expect(mocks.instance.setOption).toHaveBeenLastCalledWith(
      option1,
      expect.objectContaining({ notMerge: true }),
    )

    rerender(<EChart option={option1} height={400} className="custom-chart" />)
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.instance.setOption).toHaveBeenCalledTimes(1)

    rerender(<EChart option={option2} height="50vh" />)
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.instance.setOption).toHaveBeenCalledTimes(2)
    expect(mocks.instance.setOption).toHaveBeenLastCalledWith(
      option2,
      expect.objectContaining({ notMerge: true }),
    )
    expect(root.style.height).toBe('50vh')

    unmount()
    expect(mocks.instance.dispose).toHaveBeenCalledTimes(1)
  })

  it('resizes on ResizeObserver notifications and window resize fallback and stops after unmount', () => {
    let observerCallback: (() => void) | undefined
    const disconnect = vi.fn()
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observerCallback = () => callback([], this as unknown as ResizeObserver)
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {
        disconnect()
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)

    const { unmount } = render(<EChart option={{}} />)
    expect(typeof observerCallback).toBe('function')

    act(() => {
      observerCallback?.()
    })
    expect(mocks.instance.resize).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(mocks.instance.resize).toHaveBeenCalledTimes(2)

    unmount()
    expect(disconnect).toHaveBeenCalled()
    expect(mocks.instance.dispose).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new Event('resize'))
      observerCallback?.()
    })
    expect(mocks.instance.resize).toHaveBeenCalledTimes(2)
  })

  it('defers init while element clientWidth is 0 until ResizeObserver reports non-zero width and applies latest option once', () => {
    clientWidthValue = 0
    const option1 = { series: [{ type: 'bar', data: [1] }] } as EChartsOption
    const option2 = { series: [{ type: 'line', data: [9, 8] }] } as EChartsOption

    const { container, rerender, unmount } = render(<EChart option={option1} height={300} />)
    const root = container.firstElementChild as HTMLElement
    expect(root).not.toBeNull()
    expect(mocks.init).not.toHaveBeenCalled()
    expect(mocks.instance.setOption).not.toHaveBeenCalled()

    rerender(<EChart option={option2} height={300} />)
    expect(mocks.init).not.toHaveBeenCalled()

    act(() => {
      notifyResize(root, 800)
    })
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.init).toHaveBeenCalledWith(root)
    expect(mocks.instance.setOption).toHaveBeenCalledTimes(1)
    expect(mocks.instance.setOption).toHaveBeenLastCalledWith(
      option2,
      expect.objectContaining({ notMerge: true }),
    )

    act(() => {
      notifyResize(root, 960)
    })
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.instance.resize).toHaveBeenCalledTimes(1)
    expect(mocks.instance.setOption).toHaveBeenCalledTimes(1)

    unmount()
    expect(mocks.instance.dispose).toHaveBeenCalledTimes(1)
  })

  it('cancels deferred init cleanly when unmounted before becoming visible', () => {
    clientWidthValue = 0
    const { container, unmount } = render(<EChart option={{}} />)
    const root = container.firstElementChild as HTMLElement
    expect(mocks.init).not.toHaveBeenCalled()

    unmount()
    expect(observerDisconnect).toHaveBeenCalled()
    expect(mocks.instance.dispose).not.toHaveBeenCalled()

    act(() => {
      notifyResize(root, 800)
    })
    expect(mocks.init).not.toHaveBeenCalled()
    expect(mocks.instance.dispose).not.toHaveBeenCalled()
  })

  it('calls resize when height prop changes without re-initializing the chart', () => {
    const { rerender, unmount } = render(<EChart option={{}} height={300} />)
    expect(mocks.init).toHaveBeenCalledTimes(1)
    expect(mocks.instance.resize).not.toHaveBeenCalled()

    rerender(<EChart option={{}} height={420} />)
    expect(mocks.instance.resize).toHaveBeenCalledTimes(1)
    expect(mocks.init).toHaveBeenCalledTimes(1)

    rerender(<EChart option={{}} height="60vh" />)
    expect(mocks.instance.resize).toHaveBeenCalledTimes(2)
    expect(mocks.init).toHaveBeenCalledTimes(1)

    unmount()
    expect(mocks.instance.dispose).toHaveBeenCalledTimes(1)
  })
})

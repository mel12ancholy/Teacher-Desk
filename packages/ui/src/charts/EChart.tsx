import { useEffect, useRef, type CSSProperties } from 'react'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'
import { cn } from '../lib/utils'

export interface EChartProps {
  option: EChartsOption
  height?: number | string
  className?: string
  style?: CSSProperties
}

export function EChart({ option, height = 300, className, style }: EChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null)
  const optionRef = useRef(option)
  const didRunOptionEffectRef = useRef(false)
  const prevHeightRef = useRef(height)

  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    let disposed = false

    const doInit = () => {
      if (disposed || chartRef.current) return
      const chart = echarts.init(element)
      chartRef.current = chart
      chart.setOption(optionRef.current, { notMerge: true })
    }

    const handleResize = () => {
      if (!disposed && chartRef.current) {
        chartRef.current.resize()
      }
    }

    const hasResizeObserver = typeof ResizeObserver !== 'undefined'
    if (!hasResizeObserver || element.clientWidth > 0) {
      doInit()
    }

    let observer: ResizeObserver | null = null
    if (hasResizeObserver) {
      observer = new ResizeObserver((entries) => {
        if (disposed) return
        if (!chartRef.current) {
          const entryWidth = entries[0]?.contentRect?.width ?? 0
          if (element.clientWidth > 0 || entryWidth > 0) {
            doInit()
          }
          return
        }
        handleResize()
      })
      observer.observe(element)
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize)
    }

    return () => {
      disposed = true
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize)
      }
      observer?.disconnect()
      observer = null
      if (chartRef.current) {
        chartRef.current.dispose()
        chartRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    optionRef.current = option
    if (!didRunOptionEffectRef.current) {
      didRunOptionEffectRef.current = true
      return
    }
    if (chartRef.current) {
      chartRef.current.setOption(option, { notMerge: true })
    }
  }, [option])

  useEffect(() => {
    if (prevHeightRef.current !== height) {
      prevHeightRef.current = height
      chartRef.current?.resize()
    }
  }, [height])

  const resolvedHeight = typeof height === 'number' ? `${height}px` : height

  return (
    <div
      ref={containerRef}
      className={cn('w-full', className)}
      style={{ ...style, height: resolvedHeight }}
    />
  )
}

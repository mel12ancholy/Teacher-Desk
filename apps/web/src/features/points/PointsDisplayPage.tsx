import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Button,
  Card,
  FormField,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import {
  getPointRanking,
  getPointStats,
  listClasses,
} from './api'
import { resolveErrorMessage } from './errorDetail'
import {
  DISPLAY_RANKING_LIMIT,
  REFRESH_INTERVAL_OPTIONS,
  buildPointsUrl,
  parseClassIdParam,
  parseRefreshIntervalSeconds,
} from './pointsLogic'
import type { ClassItem, PointRankingItem, PointStats } from './types'

function formatClock(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date)
}

export default function PointsDisplayPage() {
  const { t, i18n: i18nInstance } = useTranslation('points')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [classId, setClassId] = useState<number | null>(() =>
    parseClassIdParam(searchParams.get('class_id')),
  )
  const [refreshIntervalSec, setRefreshIntervalSec] = useState<number>(() =>
    parseRefreshIntervalSeconds(searchParams.get('interval')),
  )
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [ranking, setRanking] = useState<PointRankingItem[]>([])
  const [stats, setStats] = useState<PointStats | null>(null)
  const [now, setNow] = useState<Date>(() => new Date())
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const classIdRef = useRef<number | null>(classId)
  const mountedRef = useRef(true)
  const openedByPageRef = useRef(false)
  const tRef = useRef(t)
  tRef.current = t
  classIdRef.current = classId

  const loadData = useCallback(async (manual: boolean) => {
    const cid = classIdRef.current
    try {
      const [nextStats, nextRanking] = await Promise.all([
        getPointStats(),
        getPointRanking({ class_id: cid, limit: DISPLAY_RANKING_LIMIT }),
      ])
      if (!mountedRef.current) return
      setStats(nextStats)
      setRanking(Array.isArray(nextRanking) ? nextRanking : [])
      setLoadError(null)
      if (manual) {
        toast.success(tRef.current('dataRefreshed'))
      }
    } catch (error) {
      if (!mountedRef.current) return
      setLoadError(resolveErrorMessage(error, tRef.current('displayLoadFailed')))
    }
  }, [])

  // Mount lifecycle flag and best-effort fullscreen exit on unmount.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Keep fullscreen button state in sync with browser fullscreen changes.
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        openedByPageRef.current = false
      }
      if (!mountedRef.current) return
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
    }
  }, [])

  // Declared after listener cleanup so exitFullscreen event cannot fire setState after unmount.
  useEffect(() => {
    return () => {
      if (
        openedByPageRef.current &&
        typeof document !== 'undefined' &&
        document.fullscreenElement &&
        typeof document.exitFullscreen === 'function'
      ) {
        try {
          const result = document.exitFullscreen()
          if (result && typeof result.catch === 'function') {
            result.catch(() => {})
          }
        } catch {
          // Best-effort cleanup only.
        }
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    listClasses()
      .then((list) => {
        if (!cancelled) setClasses(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        // Global HTTP interceptor already surfaces request failures once.
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Idempotent URL -> state sync for external navigation (back/forward or external navigate).
  useEffect(() => {
    const nextClassId = parseClassIdParam(searchParams.get('class_id'))
    const nextInterval = parseRefreshIntervalSeconds(searchParams.get('interval'))
    if (nextClassId !== classId) {
      classIdRef.current = nextClassId
      setClassId(nextClassId)
    }
    if (nextInterval !== refreshIntervalSec) {
      setRefreshIntervalSec(nextInterval)
    }
  }, [searchParams, classId, refreshIntervalSec])

  // Immediate fetch on mount and class change (not on interval-only changes).
  useEffect(() => {
    void loadData(false)
  }, [classId, loadData])

  // Auto-refresh interval timer: recreated on interval or class change; none in manual mode.
  useEffect(() => {
    if (refreshIntervalSec <= 0) return undefined
    const timer = window.setInterval(() => {
      void loadData(false)
    }, refreshIntervalSec * 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [refreshIntervalSec, classId, loadData])

  // Local clock timer (1s) updates only clock state and never triggers HTTP.
  useEffect(() => {
    const clockTimer = window.setInterval(() => {
      setNow(new Date())
    }, 1000)
    return () => {
      window.clearInterval(clockTimer)
    }
  }, [])

  const handleClassChange = (raw: string) => {
    const next = raw === '' ? null : parseClassIdParam(raw)
    classIdRef.current = next
    setClassId(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next !== null) {
      nextParams.set('class_id', String(next))
    } else {
      nextParams.delete('class_id')
    }
    setSearchParams(nextParams, { replace: true })
  }

  const handleIntervalChange = (raw: string) => {
    const next = parseRefreshIntervalSeconds(raw === '' ? '0' : raw)
    setRefreshIntervalSec(next)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('interval', String(next))
    setSearchParams(nextParams, { replace: true })
  }

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen !== 'function') {
          toast.warning(t('fullscreenUnsupported'))
          return
        }
        await document.exitFullscreen()
        openedByPageRef.current = false
        if (mountedRef.current) {
          setIsFullscreen(Boolean(document.fullscreenElement))
        }
        return
      }

      const rootEl = document.documentElement
      if (!rootEl || typeof rootEl.requestFullscreen !== 'function') {
        toast.warning(t('fullscreenUnsupported'))
        return
      }
      await rootEl.requestFullscreen.call(rootEl)
      openedByPageRef.current = true
      if (mountedRef.current) {
        setIsFullscreen(Boolean(document.fullscreenElement))
      }
    } catch {
      if (mountedRef.current) {
        setIsFullscreen(Boolean(document.fullscreenElement))
      }
      toast.warning(t('fullscreenFailed'))
    }
  }

  const intervalOptions: number[] = REFRESH_INTERVAL_OPTIONS.includes(
    refreshIntervalSec as (typeof REFRESH_INTERVAL_OPTIONS)[number],
  )
    ? [...REFRESH_INTERVAL_OPTIONS]
    : [...REFRESH_INTERVAL_OPTIONS, refreshIntervalSec].sort((a, b) => a - b)

  const topThree = ranking.slice(0, 3)
  const clockText = formatClock(
    now,
    i18nInstance.language === 'en-US' ? 'en-US' : 'zh-CN',
  )

  return (
    <div className="min-h-screen space-y-6 bg-background p-6 text-foreground">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-4xl font-bold tracking-tight text-foreground">
              {t('displayTitle')}
            </h1>
            <Badge variant="default" className="px-3 py-1 text-base">
              {t('displayLiveBadge')}
            </Badge>
          </div>
          <p
            data-testid="display-clock"
            className="text-3xl font-semibold text-foreground tabular-nums"
          >
            {clockText}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <FormField label={t('classFilterLabel')} className="w-48">
            <Select
              value={classId ?? ''}
              onChange={(event) => handleClassChange(event.target.value)}
            >
              <option value="">{t('allClasses')}</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('refreshIntervalLabel')} className="w-64">
            <Select
              value={String(refreshIntervalSec)}
              onChange={(event) => handleIntervalChange(event.target.value)}
            >
              {intervalOptions.map((sec) => (
                <option key={sec} value={sec}>
                  {sec === 0
                    ? t('refreshManual')
                    : t('refreshEverySeconds', { seconds: sec })}
                </option>
              ))}
            </Select>
          </FormField>

          <Button
            type="button"
            variant="outline"
            onClick={() => void loadData(true)}
          >
            {t('manualRefreshButton')}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="fullscreen-button"
            aria-pressed={isFullscreen}
            onClick={() => void handleToggleFullscreen()}
          >
            {isFullscreen ? t('exitFullscreen') : t('enterFullscreen')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => navigate(buildPointsUrl(classId))}
          >
            {t('backToPoints')}
          </Button>
        </div>
      </div>

      {loadError ? <Alert variant="error">{loadError}</Alert> : null}

      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{t('displayStatsScopeHint')}</p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <div className="text-base text-muted-foreground">{t('displayParticipants')}</div>
            <div
              data-testid="display-stat-students"
              className="mt-2 text-4xl font-bold text-foreground tabular-nums"
            >
              {stats?.total_students ?? 0}
            </div>
          </Card>
          <Card>
            <div className="text-base text-muted-foreground">{t('displayPointsIssued')}</div>
            <div className="mt-2 text-4xl font-bold text-foreground tabular-nums">
              {stats?.total_points_distributed ?? 0}
            </div>
          </Card>
          <Card>
            <div className="text-base text-muted-foreground">{t('displayPointsExchanged')}</div>
            <div className="mt-2 text-4xl font-bold text-foreground tabular-nums">
              {stats?.total_points_exchanged ?? 0}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title={t('displayRankingCardTitle')}>
            <Table data-testid="display-ranking-table" className="text-2xl">
              <THead>
                <TR>
                  <TH className="text-xl">{t('rankColumn')}</TH>
                  <TH className="text-xl">{t('studentColumn')}</TH>
                  <TH className="text-xl">{t('classColumn')}</TH>
                  <TH className="text-xl">{t('pointsColumn')}</TH>
                </TR>
              </THead>
              <TBody>
                {ranking.map((row) => (
                  <TR key={row.student_id}>
                    <TD className="text-3xl font-semibold text-foreground">{row.rank}</TD>
                    <TD className="text-3xl font-bold text-foreground">{row.student_name}</TD>
                    <TD className="text-2xl text-muted-foreground">{row.class_name}</TD>
                    <TD className="text-3xl font-bold text-primary">
                      {t('pointsValue', { points: row.total_points })}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        </div>

        <Card title={t('displayTopThreeTitle')}>
          <ol data-testid="top-three-list" className="space-y-5">
            {topThree.map((row) => (
              <li
                key={row.student_id}
                className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/30 p-4"
              >
                <div className="flex items-center gap-3">
                  <span className="text-3xl font-bold text-primary tabular-nums">{row.rank}</span>
                  <span className="text-3xl font-semibold text-foreground">{row.student_name}</span>
                </div>
                <span className="text-3xl font-bold text-foreground tabular-nums">
                  {row.total_points}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  )
}

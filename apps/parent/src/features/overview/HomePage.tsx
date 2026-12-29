import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  Bell,
  BookOpen,
  ClipboardList,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react'
import { Alert, Badge, Button, Card, Empty, LoadingState, Statistic } from '@teacher-desk/ui'
import { getScores, getStats, getStudent } from './api'
import type {
  ParentScoreItem,
  ParentStatsResponse,
  ParentStudentInfo,
} from '../../shared/types'
import {
  HOME_RECENT_SCORES_PAGE_SIZE,
  examTypeMessageKey,
  formatHomeAttendanceDisplay,
  formatHomeAverageDisplay,
  formatRawScoreValue,
  readStorageItem,
  scoreBadgeVariant,
} from '../../shared/domain'

interface QuickMenuItem {
  to: string
  labelNs: string
  icon: LucideIcon
  iconClassName: string
}

const QUICK_MENU: readonly QuickMenuItem[] = [
  { to: '/scores', labelNs: 'parent_shell:navScores', icon: BookOpen, iconClassName: 'text-primary' },
  {
    to: '/notifications',
    labelNs: 'parent_shell:navNotifications',
    icon: Bell,
    iconClassName: 'text-emerald-700',
  },
  {
    to: '/homework',
    labelNs: 'parent_shell:navHomework',
    icon: ClipboardList,
    iconClassName: 'text-amber-700',
  },
]

export default function HomePage() {
  const { t, i18n } = useTranslation('parent')
  const locale = i18n.language || 'zh-CN'
  const parentCode = readStorageItem('parent_code')
  const cachedStudentName = readStorageItem('student_name')
  const cachedClassName = readStorageItem('class_name')

  const [student, setStudent] = useState<ParentStudentInfo | null>(null)
  const [stats, setStats] = useState<ParentStatsResponse | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState(false)
  const [statsReload, setStatsReload] = useState(0)

  const [recentScores, setRecentScores] = useState<ParentScoreItem[]>([])
  const [recentLoading, setRecentLoading] = useState(true)
  const [recentError, setRecentError] = useState(false)
  const [recentReload, setRecentReload] = useState(0)

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false
    getStudent(parentCode)
      .then((data) => {
        if (!cancelled) setStudent(data)
      })
      .catch(() => {
        // Fall back to cached session name/class already shown on the child card.
      })
    return () => {
      cancelled = true
    }
  }, [parentCode])

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false
    setStatsLoading(true)
    setStatsError(false)
    getStats(parentCode)
      .then((data) => {
        if (cancelled) return
        setStats(data)
        setStatsError(false)
      })
      .catch(() => {
        if (cancelled) return
        setStatsError(true)
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [parentCode, statsReload])

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false
    setRecentLoading(true)
    setRecentError(false)
    getScores(parentCode, { page: 1, page_size: HOME_RECENT_SCORES_PAGE_SIZE })
      .then((data) => {
        if (cancelled) return
        setRecentScores(data.scores ?? [])
        setRecentError(false)
      })
      .catch(() => {
        if (cancelled) return
        setRecentScores([])
        setRecentError(true)
      })
      .finally(() => {
        if (!cancelled) setRecentLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [parentCode, recentReload])

  const studentName = student?.student_name || cachedStudentName || t('parent_shell:studentFallback')
  const className = student?.class_name || cachedClassName
  const studentNo = student?.student_no || '-'

  const averageText = formatHomeAverageDisplay(stats, locale)
  const attendanceText = formatHomeAttendanceDisplay(stats?.attendance_rate, locale)

  const examTypeLabel = (type: string | null | undefined): string => {
    const key = examTypeMessageKey(type)
    return key ? t(key) : type || '-'
  }

  return (
    <div className="space-y-4">
      <Card title={t('childCardTitle')}>
        <div className="flex items-start gap-3">
          <div
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground"
          >
            {studentName.trim().charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-base font-semibold text-foreground">
              {t('welcomeChild', { name: studentName })}
            </p>
            {className ? (
              <p className="text-sm text-muted-foreground">{t('classLine', { className })}</p>
            ) : null}
            <p className="text-sm text-muted-foreground">{t('studentNoLine', { studentNo })}</p>
          </div>
        </div>
      </Card>

      {statsLoading ? (
        <LoadingState />
      ) : statsError ? (
        <Card>
          <Alert variant="error" title={t('loadErrorTitle')}>
            {t('loadStatsError')}
          </Alert>
          <div className="mt-3 flex justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => setStatsReload((value) => value + 1)}
            >
              {t('common:retry')}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Statistic title={t('statAverageScore')} value={averageText} />
          <Statistic
            title={t('statAttendanceRate')}
            value={attendanceText}
            suffix={attendanceText === '-' ? undefined : '%'}
          />
          <Statistic title={t('statScoreRecords')} value={stats?.total_exams ?? '-'} />
          <Statistic title={t('statAttendanceDays')} value={stats?.total_attendance_days ?? '-'} />
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        {QUICK_MENU.map((item) => {
          const Icon = item.icon
          const label = t(item.labelNs)
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-label={label}
              className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card px-2 py-4 text-center shadow-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <Icon className={`h-7 w-7 ${item.iconClassName}`} aria-hidden="true" />
              <span className="text-sm font-medium text-foreground">{label}</span>
            </Link>
          )
        })}
      </div>

      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
            {t('recentScoresTitle')}
          </span>
        }
        extra={
          <Link
            to="/scores"
            className="inline-flex min-h-10 items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <span>{t('viewAll')}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      >
        {recentLoading ? (
          <LoadingState />
        ) : recentError ? (
          <div className="space-y-3">
            <Alert variant="error" title={t('loadErrorTitle')}>
              {t('loadScoresError')}
            </Alert>
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                className="min-h-10"
                onClick={() => setRecentReload((value) => value + 1)}
              >
                {t('common:retry')}
              </Button>
            </div>
          </div>
        ) : recentScores.length === 0 ? (
          <Empty description={t('emptyScores')} />
        ) : (
          <div data-testid="recent-scores-list" className="space-y-2">
            {recentScores.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-background px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.subject_name || '-'}
                  </p>
                  <span className="text-xs text-muted-foreground">{examTypeLabel(item.exam_type)}</span>
                </div>
                <Badge variant={scoreBadgeVariant(item.score)} className="px-3 py-1 text-base tabular-nums">
                  {formatRawScoreValue(item.score)}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

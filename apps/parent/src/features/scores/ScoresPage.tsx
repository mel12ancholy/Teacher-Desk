import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  Label,
  LoadingState,
  Pagination,
  Select,
  Statistic,
} from '@teacher-desk/ui'
import { useFormatters } from '@teacher-desk/i18n'
import { getScores } from './api'
import type { ParentScoreItem } from '../../shared/types'
import {
  PARENT_PAGE_SIZE,
  collectDistinctValues,
  collectScoreSemesters,
  computePageAverageScore,
  examTypeMessageKey,
  filterScoresByCriteria,
  formatRawScoreValue,
  readStorageItem,
  scoreBadgeVariant,
} from '../../shared/domain'

const BASE_EXAM_TYPES = ['midterm', 'final', 'quiz', 'exam']
const SCORES_FETCH_PAGE_SIZE = 100
const SCORES_MAX_FETCH_PAGES = 100

function withSelectedOption(options: string[], selected: string): string[] {
  if (selected && !options.includes(selected)) {
    return [selected, ...options]
  }
  return options
}

export default function ScoresPage() {
  const { t } = useTranslation('parent')
  const { formatDate } = useFormatters()
  const navigate = useNavigate()
  const parentCode = readStorageItem('parent_code')

  const [allScores, setAllScores] = useState<ParentScoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [semester, setSemester] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [examTypeFilter, setExamTypeFilter] = useState('')
  const [page, setPage] = useState(1)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false

    setLoading(true)
    setError(false)

    const loadAllScores = async () => {
      const collected: ParentScoreItem[] = []
      let expectedTotal = Number.POSITIVE_INFINITY

      for (let fetchPage = 1; fetchPage <= SCORES_MAX_FETCH_PAGES; fetchPage += 1) {
        const data = await getScores(parentCode, {
          semester,
          page: fetchPage,
          page_size: SCORES_FETCH_PAGE_SIZE,
        })
        if (cancelled) return

        if (fetchPage === 1) {
          expectedTotal =
            typeof data.total === 'number' && Number.isFinite(data.total)
              ? Math.max(0, data.total)
              : Number.POSITIVE_INFINITY
        }

        const items = data.scores ?? []
        if (items.length === 0) break
        collected.push(...items)
        if (collected.length >= expectedTotal) break
      }

      if (cancelled) return
      setAllScores(collected)
      setLoading(false)
    }

    loadAllScores().catch(() => {
      if (cancelled) return
      setAllScores([])
      setError(true)
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [parentCode, semester, reloadToken])

  const semesterOptions = useMemo(
    () => withSelectedOption(collectScoreSemesters(allScores), semester),
    [allScores, semester],
  )
  const subjectOptions = useMemo(
    () =>
      withSelectedOption(
        collectDistinctValues(allScores.map((s) => s.subject_name)),
        subjectFilter,
      ),
    [allScores, subjectFilter],
  )
  const examTypeOptions = useMemo(() => {
    const extras = collectDistinctValues(allScores.map((s) => s.exam_type)).filter(
      (type) => !BASE_EXAM_TYPES.includes(type),
    )
    return [...BASE_EXAM_TYPES, ...extras]
  }, [allScores])

  const filteredScores = useMemo(
    () => filterScoresByCriteria(allScores, { subjectName: subjectFilter, examType: examTypeFilter }),
    [allScores, subjectFilter, examTypeFilter],
  )
  const displayedScores = useMemo(
    () => filteredScores.slice((page - 1) * PARENT_PAGE_SIZE, page * PARENT_PAGE_SIZE),
    [filteredScores, page],
  )

  const examTypeLabel = (type: string | null | undefined): string => {
    const key = examTypeMessageKey(type)
    return key ? t(key) : type || '-'
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t('parent_shell:navScores')}
        </h1>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate('/home')}
          className="min-h-10"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('backToHome')}
        </Button>
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="scores-semester-filter">{t('semesterFilterLabel')}</Label>
            <Select
              id="scores-semester-filter"
              aria-label={t('semesterFilterLabel')}
              value={semester}
              onChange={(event) => {
                setSemester(event.target.value)
                setSubjectFilter('')
                setExamTypeFilter('')
                setPage(1)
              }}
              className="h-11"
            >
              <option value="">{t('allSemesters')}</option>
              {semesterOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="scores-subject-filter">{t('subjectFilterLabel')}</Label>
            <Select
              id="scores-subject-filter"
              aria-label={t('subjectFilterLabel')}
              value={subjectFilter}
              onChange={(event) => {
                setSubjectFilter(event.target.value)
                setPage(1)
              }}
              className="h-11"
            >
              <option value="">{t('allSubjects')}</option>
              {subjectOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="scores-exam-type-filter">{t('examTypeFilterLabel')}</Label>
            <Select
              id="scores-exam-type-filter"
              aria-label={t('examTypeFilterLabel')}
              value={examTypeFilter}
              onChange={(event) => {
                setExamTypeFilter(event.target.value)
                setPage(1)
              }}
              className="h-11"
            >
              <option value="">{t('allExamTypes')}</option>
              {examTypeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {examTypeLabel(opt)}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Statistic title={t('statExamCount')} value={filteredScores.length} />
        <Statistic title={t('statAverageScore')} value={computePageAverageScore(displayedScores)} />
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <Card>
          <Alert variant="error" title={t('loadErrorTitle')}>
            {t('loadScoresError')}
          </Alert>
          <div className="mt-3 flex justify-center">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              {t('common:retry')}
            </Button>
          </div>
        </Card>
      ) : displayedScores.length === 0 ? (
        <Card noPadding>
          <Empty description={t('emptyScores')} />
        </Card>
      ) : (
        <div data-testid="scores-list" className="space-y-3">
          {displayedScores.map((item) => (
            <Card key={item.id} className="p-0" noPadding>
              <div className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-medium text-foreground">
                    {item.subject_name || '-'}
                  </h2>
                  <Badge
                    variant={scoreBadgeVariant(item.score)}
                    className="px-3 py-1 text-xl font-semibold tabular-nums"
                  >
                    {formatRawScoreValue(item.score)}
                  </Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{examTypeLabel(item.exam_type)}</span>
                  <span>{formatDate(item.exam_date) || '-'}</span>
                  <span>{item.semester || '-'}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {!loading && !error && filteredScores.length > 0 ? (
        <Pagination
          page={page}
          pageSize={PARENT_PAGE_SIZE}
          total={filteredScores.length}
          onPageChange={(nextPage) => setPage(nextPage)}
          className="rounded-lg border border-border bg-card p-3"
        />
      ) : null}
    </div>
  )
}

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BarChart3, Download, Plus, Upload } from 'lucide-react'
import { downloadExcel } from '@teacher-desk/shared'
import { useFormatters } from '@teacher-desk/i18n'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
  TBody,
  TD,
  TH,
  THead,
  Table,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import {
  createScore,
  deleteScore,
  listClasses,
  listExamTypeFullScores,
  listGradeAverages,
  listScores,
  listSemesters,
  listStudents,
  listSubjects,
  updateScore,
} from './api'
import {
  COMMON_EXAM_TYPES,
  DEFAULT_PAGE_SIZE,
  FULL_FETCH_PAGE_SIZE,
  MAX_FULL_FETCH_PAGES,
  PAGE_SIZE_OPTIONS,
  STUDENT_DICT_PAGE_SIZE,
} from './constants'
import { extractErrorDetail } from './errorDetail'
import {
  SCORE_EXPORT_SHEET_NAME,
  buildScoreExportRows,
  scoreExportFilename,
} from './excelSchema'
import {
  buildAnalysisUrl,
  buildCreateScorePayload,
  buildExportParams,
  buildScoreListParams,
  buildUpdateScorePayload,
  calculatePageStatistics,
  enrichScoreNames,
  examTypeDisplayLabel,
  filterScoresByExamDate,
  findLatestExamForSubject,
  getScoreBadgeVariant,
  pickGradeAverageForSubject,
} from './logic'
import { useScoreSubjects } from './hooks/useScoreSubjects'
import ScoreFormDialog from './components/ScoreFormDialog'
import ScoreBatchImportDialog from './components/ScoreBatchImportDialog'
import GradeAverageDialog from './components/GradeAverageDialog'
import ScoreBatchDeleteDialog from './components/ScoreBatchDeleteDialog'
import type {
  ClassItem,
  ExamTypeFullScoreItem,
  ScoreFormValues,
  ScoreListParams,
  ScoreRecord,
  SemesterItem,
  StudentItem,
  SubjectOption,
} from './types'

interface GradeAvgCardInfo {
  value: number | null
  label: string
}

type BaseScoreListParams = Omit<ScoreListParams, 'page' | 'page_size'>

/**
 * Backend GET /scores has no exam_date filter: when filtering by examDate we fetch pages
 * with page_size=1000 (never sending exam_date) and filter/paginate locally.
 */
async function fetchAllScoresPages(
  baseParams: BaseScoreListParams,
): Promise<ScoreRecord[]> {
  const collected: ScoreRecord[] = []
  let expectedTotal: number | null = null
  for (let pageNum = 1; pageNum <= MAX_FULL_FETCH_PAGES; pageNum += 1) {
    const resp = await listScores({
      ...baseParams,
      page: pageNum,
      page_size: FULL_FETCH_PAGE_SIZE,
    })
    const items = Array.isArray(resp?.data) ? resp.data : []
    if (typeof resp?.total === 'number' && Number.isFinite(resp.total)) {
      expectedTotal = resp.total
    }
    collected.push(...items)
    if (items.length === 0) break
    if (expectedTotal !== null) {
      if (collected.length >= expectedTotal) break
    } else if (items.length < FULL_FETCH_PAGE_SIZE) {
      break
    }
  }
  return collected
}

export default function ScoresPage() {
  const { t } = useTranslation('scores')
  const { formatDateTime } = useFormatters()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const examTypeListId = useId()

  // Snapshot inbound URL query once on mount so later URL changes never clobber user filters.
  const initialQueryRef = useRef<{ classId: string; semester: string } | null>(null)
  if (initialQueryRef.current === null) {
    initialQueryRef.current = {
      classId: searchParams.get('class_id') ?? '',
      semester: searchParams.get('semester') ?? '',
    }
  }

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [subjects, setSubjects] = useState<SubjectOption[]>([])
  const [semesters, setSemesters] = useState<SemesterItem[]>([])
  const [students, setStudents] = useState<StudentItem[]>([])
  const [examTypeFullScores, setExamTypeFullScores] = useState<ExamTypeFullScoreItem[]>([])
  const [dictsReady, setDictsReady] = useState(false)

  const [scores, setScores] = useState<ScoreRecord[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  const [classId, setClassId] = useState<number | null>(null)
  const [subjectId, setSubjectId] = useState<number | null>(null)
  const [semester, setSemester] = useState('')
  const [examType, setExamType] = useState('')
  const [studentId, setStudentId] = useState<number | null>(null)
  const [examDate, setExamDate] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [reloadToken, setReloadToken] = useState(0)

  const [dialogVisible, setDialogVisible] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editingRow, setEditingRow] = useState<ScoreRecord | null>(null)
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showGradeAvgDialog, setShowGradeAvgDialog] = useState(false)
  const [showBatchDeleteDialog, setShowBatchDeleteDialog] = useState(false)

  const [gradeAvgInfo, setGradeAvgInfo] = useState<GradeAvgCardInfo | null>(null)
  const [gradeAvgReloadToken, setGradeAvgReloadToken] = useState(0)

  const { cache: scoreSubjectCache, ensureClassScoreSubjects } =
    useScoreSubjects(subjects)

  const studentsRef = useRef(students)
  studentsRef.current = students
  const subjectsRef = useRef(subjects)
  subjectsRef.current = subjects
  const listSeqRef = useRef(0)
  const fullListSeqRef = useRef(0)
  const classSwitchSeqRef = useRef(0)

  // Load dictionaries independently so one failed request never blocks score listing.
  // Inbound query class_id/semester are validated and applied BEFORE dictsReady flips true,
  // batched into the same render so the first GET /scores already carries them.
  useEffect(() => {
    let cancelled = false
    let loadedClasses: ClassItem[] = []
    let loadedSemesterNames: string[] = []
    const track = <T,>(
      promise: Promise<T>,
      apply: (value: T) => void,
    ): Promise<void> =>
      promise
        .then((value) => {
          if (!cancelled) apply(value)
        })
        .catch(() => {
          // HTTP interceptor already reported the failure once via toast.
        })

    void Promise.all([
      track(listClasses(), (data) => {
        loadedClasses = (Array.isArray(data) ? data : []).filter((c) => c.id)
        setClasses(loadedClasses)
      }),
      track(listSubjects(), (data) =>
        setSubjects(Array.isArray(data) ? data : []),
      ),
      track(listSemesters(), (data) => {
        const list = Array.isArray(data) ? data : []
        loadedSemesterNames = list.map((s) => s.name)
        setSemesters(list)
      }),
      track(
        listStudents({ page: 1, page_size: STUDENT_DICT_PAGE_SIZE }),
        (data) =>
          setStudents(
            ((data?.data || []) as StudentItem[]).filter((s) => s.id),
          ),
      ),
      track(listExamTypeFullScores(), (data) =>
        setExamTypeFullScores(Array.isArray(data) ? data : []),
      ),
    ]).then(() => {
      if (cancelled) return
      const q = initialQueryRef.current
      let initialClassId: number | null = null
      if (q?.classId && /^[1-9]\d*$/.test(q.classId)) {
        const parsed = Number(q.classId)
        if (
          Number.isSafeInteger(parsed) &&
          loadedClasses.some((c) => c.id === parsed)
        ) {
          initialClassId = parsed
        }
      }
      const initialSemester =
        q?.semester && loadedSemesterNames.includes(q.semester) ? q.semester : ''
      if (initialClassId !== null) {
        setClassId(initialClassId)
        void ensureClassScoreSubjects(initialClassId).catch(() => {
          // Class subject options failure is non-fatal for initial list load.
        })
      }
      if (initialSemester) {
        setSemester(initialSemester)
      }
      setDictsReady(true)
    })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Server-paged listing when examDate filter is empty.
  useEffect(() => {
    if (!dictsReady || examDate) return
    let cancelled = false
    const seq = ++listSeqRef.current
    setLoading(true)

    listScores(
      buildScoreListParams(
        { classId, subjectId, semester, examType, studentId },
        page,
        pageSize,
      ),
    )
      .then((data) => {
        if (cancelled || seq !== listSeqRef.current) return
        const rawRows = Array.isArray(data?.data) ? data.data : []
        setScores(enrichScoreNames(rawRows, studentsRef.current, subjectsRef.current))
        setTotal(typeof data?.total === 'number' ? data.total : rawRows.length)
        setPageError(null)
      })
      .catch((err: unknown) => {
        if (cancelled || seq !== listSeqRef.current) return
        setScores([])
        setTotal(0)
        setPageError(extractErrorDetail(err) ?? t('loadScoresFailed'))
      })
      .finally(() => {
        if (!cancelled && seq === listSeqRef.current) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    dictsReady,
    classId,
    subjectId,
    semester,
    examType,
    studentId,
    examDate,
    page,
    pageSize,
    reloadToken,
    t,
  ])

  // Full-fetch listing when examDate is set (independent of local page/pageSize so paging never refetches).
  useEffect(() => {
    if (!dictsReady || !examDate) return
    let cancelled = false
    const seq = ++fullListSeqRef.current
    setLoading(true)

    fetchAllScoresPages({
      class_id: classId || undefined,
      subject_id: subjectId || undefined,
      student_id: studentId || undefined,
      semester: semester || undefined,
      exam_type: examType || undefined,
    })
      .then((rows) => {
        if (cancelled || seq !== fullListSeqRef.current) return
        setScores(enrichScoreNames(rows, studentsRef.current, subjectsRef.current))
        setPageError(null)
      })
      .catch((err: unknown) => {
        if (cancelled || seq !== fullListSeqRef.current) return
        setScores([])
        setPageError(extractErrorDetail(err) ?? t('loadScoresFailed'))
      })
      .finally(() => {
        if (!cancelled && seq === fullListSeqRef.current) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    dictsReady,
    classId,
    subjectId,
    semester,
    examType,
    studentId,
    examDate,
    reloadToken,
    t,
  ])

  const filteredAllScores = useMemo(
    () => filterScoresByExamDate(scores, examDate),
    [scores, examDate],
  )

  const displayedScores = useMemo(() => {
    if (!examDate) return scores
    return filteredAllScores.slice((page - 1) * pageSize, page * pageSize)
  }, [examDate, filteredAllScores, scores, page, pageSize])

  const displayTotal = examDate ? filteredAllScores.length : total

  const statisticsData = useMemo(
    () => calculatePageStatistics(displayedScores),
    [displayedScores],
  )
  const showGradeAvgCard = Boolean(subjectId)
  const latestExam = useMemo(
    () => findLatestExamForSubject(filteredAllScores, subjectId),
    [filteredAllScores, subjectId],
  )

  useEffect(() => {
    if (!subjectId) {
      setGradeAvgInfo(null)
      return
    }
    if (!latestExam) {
      setGradeAvgInfo({ value: null, label: '' })
      return
    }
    let cancelled = false
    const label = examTypeDisplayLabel(latestExam.exam_type, t)
    listGradeAverages({
      semester: latestExam.semester,
      exam_type: latestExam.exam_type,
      exam_date: latestExam.exam_date,
    })
      .then((list) => {
        if (cancelled) return
        setGradeAvgInfo({
          value: pickGradeAverageForSubject(list, subjectId),
          label,
        })
      })
      .catch(() => {
        if (!cancelled) setGradeAvgInfo({ value: null, label })
      })
    return () => {
      cancelled = true
    }
  }, [
    subjectId,
    latestExam?.semester,
    latestExam?.exam_type,
    latestExam?.exam_date,
    gradeAvgReloadToken,
    t,
  ])

  const filterSubjectOptions = useMemo(() => {
    if (!classId) {
      return subjects.map((s) => ({
        id: s.id,
        name: s.name,
        full_score: s.full_score ?? null,
      }))
    }
    return scoreSubjectCache[String(classId)] ?? []
  }, [classId, subjects, scoreSubjectCache])
  const classScoreSubjects = classId
    ? (scoreSubjectCache[String(classId)] ?? [])
    : []
  const gradeSubjectRows =
    classId && classScoreSubjects.length ? classScoreSubjects : subjects

  const handleClassFilterChange = async (raw: string) => {
    const seq = ++classSwitchSeqRef.current
    const nextClassId = raw ? Number(raw) : null
    if (!nextClassId) {
      setClassId(null)
      setPage(1)
      return
    }
    try {
      const options = await ensureClassScoreSubjects(nextClassId)
      if (seq !== classSwitchSeqRef.current) return
      // Apply classId + pruned subjectId in one render so no new-class + stale-subject GET /scores fires.
      setSubjectId((prev) =>
        prev !== null && !options.some((o) => o.id === prev) ? null : prev,
      )
      setClassId(nextClassId)
      setPage(1)
    } catch (err) {
      if (seq !== classSwitchSeqRef.current) return
      const msg = extractErrorDetail(err) ?? t('loadClassSubjectsFailed')
      setPageError(msg)
      toast.warning(msg)
    }
  }

  const handleAdd = () => {
    setIsEdit(false)
    setEditingRow(null)
    setDialogVisible(true)
  }

  const handleEdit = (row: ScoreRecord) => {
    setIsEdit(true)
    setEditingRow(row)
    setDialogVisible(true)
  }

  const handleDelete = async (row: ScoreRecord) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteScoreConfirm'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    try {
      await deleteScore(row.id)
      toast.success(t('common:deleteSuccess'))
      if (page > 1 && displayedScores.length <= 1) {
        setPage((p) => Math.max(1, p - 1))
      }
      setReloadToken((n) => n + 1)
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('deleteScoreFailed'))
    }
  }

  const handleSubmitScore = async (formData: ScoreFormValues) => {
    if (isEdit && editingRow) {
      const prevDate = editingRow.exam_date
        ? String(editingRow.exam_date).slice(0, 10)
        : ''
      if (prevDate && !formData.exam_date) {
        // Backend update_score ignores exam_date=None (cannot distinguish omit vs clear): block fake success.
        const msg = t('examDateClearUnsupported')
        toast.warning(msg)
        throw Object.assign(new Error(msg), {
          response: { data: { detail: msg } },
        })
      }
      const diff = buildUpdateScorePayload(formData, editingRow)
      const { score: diffScore, ...nonScoreDiff } = diff
      const sessionFieldChanged =
        diff.subject_id !== undefined ||
        diff.exam_type !== undefined ||
        diff.exam_date !== undefined
      if (sessionFieldChanged && diffScore !== undefined) {
        // Backend validates score against current session full_score before applying new session fields:
        // send session change first without score, then score against the updated session.
        await updateScore(editingRow.id, nonScoreDiff)
        await updateScore(editingRow.id, { score: diffScore })
      } else if (Object.keys(diff).length > 0) {
        await updateScore(editingRow.id, diff)
      }
      toast.success(t('updateScoreSuccess'))
    } else {
      await createScore(buildCreateScorePayload(formData, students))
      toast.success(t('createScoreSuccess'))
    }
    setReloadToken((n) => n + 1)
  }

  const handleOpenAnalysis = () => {
    navigate(buildAnalysisUrl({ classId, semester, examType, subjectId, examDate }))
  }

  const openGradeAvgEntry = () => {
    setShowGradeAvgDialog(true)
  }

  const handleExportScores = async () => {
    setExportLoading(true)
    try {
      let rawList: ScoreRecord[]
      if (examDate) {
        const allRows = await fetchAllScoresPages({
          class_id: classId || undefined,
          subject_id: subjectId || undefined,
          student_id: studentId || undefined,
          semester: semester || undefined,
          exam_type: examType || undefined,
        })
        rawList = filterScoresByExamDate(allRows, examDate)
      } else {
        const data = await listScores(
          buildExportParams({
            classId,
            subjectId,
            semester,
            examType,
            studentId,
          }),
        )
        rawList = Array.isArray(data?.data) ? data.data : []
      }
      if (rawList.length === 0) {
        toast.warning(t('noScoresToExport'))
        return
      }
      const exportRows = buildScoreExportRows(
        enrichScoreNames(rawList, students, subjects),
      )
      downloadExcel(exportRows, scoreExportFilename(), SCORE_EXPORT_SHEET_NAME)
      toast.success(t('exportSuccessCount', { count: rawList.length }))
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('exportFailed'))
    } finally {
      setExportLoading(false)
    }
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title={t('pageTitle')}
        actions={
          <>
            <Button type="button" onClick={handleAdd}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('addScoreTitle')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setShowImportDialog(true)}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              {t('batchImportButton')}
            </Button>
            <Button type="button" variant="outline" onClick={handleOpenAnalysis}>
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              {t('analysisButton')}
            </Button>
            <Button type="button" variant="outline" onClick={openGradeAvgEntry}>
              {t('gradeAverageButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              loading={exportLoading}
              onClick={() => void handleExportScores()}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {t('exportScoresButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              onClick={() => setShowBatchDeleteDialog(true)}
            >
              {t('common:batchDelete')}
            </Button>
          </>
        }
      />

      {pageError ? <Alert variant="error">{pageError}</Alert> : null}

      <Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <FormField label={t('classLabel')}>
            <Select
              value={classId ?? ''}
              onChange={(e) => {
                void handleClassFilterChange(e.target.value)
              }}
            >
              <option value="">{t('allOption')}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('subjectLabel')}>
            <Select
              value={subjectId ?? ''}
              onChange={(e) => {
                setSubjectId(e.target.value ? Number(e.target.value) : null)
                setPage(1)
              }}
            >
              <option value="">{t('allOption')}</option>
              {filterSubjectOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('semesterLabel')}>
            <Select
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value)
                setPage(1)
              }}
            >
              <option value="">{t('allOption')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <div>
            <FormField label={t('examTypeLabel')}>
              <Input
                list={examTypeListId}
                value={examType}
                placeholder={t('examTypeInputPlaceholder')}
                onChange={(e) => {
                  setExamType(e.target.value)
                  setPage(1)
                }}
              />
            </FormField>
            <datalist id={examTypeListId}>
              {COMMON_EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {examTypeDisplayLabel(type, t)}
                </option>
              ))}
            </datalist>
          </div>

          <FormField label={t('studentNoFilterLabel')}>
            <Select
              value={studentId ?? ''}
              onChange={(e) => {
                setStudentId(e.target.value ? Number(e.target.value) : null)
                setPage(1)
              }}
            >
              <option value="">{t('allOption')}</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {t('studentFilterOption', {
                    name: s.name,
                    studentNo: s.student_no,
                  })}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('examDateLabel')}>
            <Input
              type="date"
              value={examDate}
              onChange={(e) => {
                setExamDate(e.target.value)
                setPage(1)
              }}
            />
          </FormField>
        </div>
      </Card>

      {statisticsData || showGradeAvgCard ? (
        <div
          data-testid="score-statistics"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {statisticsData ? (
            <>
              <Card className="text-center">
                <div className="text-sm text-muted-foreground">{t('statAverage')}</div>
                <div className="mt-1 text-2xl font-semibold text-primary tabular-nums">
                  {statisticsData.average.toFixed(1)}
                </div>
              </Card>
              <Card className="text-center">
                <div className="text-sm text-muted-foreground">{t('statMax')}</div>
                <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
                  {statisticsData.max}
                </div>
              </Card>
              <Card className="text-center">
                <div className="text-sm text-muted-foreground">{t('statMin')}</div>
                <div className="mt-1 text-2xl font-semibold text-destructive tabular-nums">
                  {statisticsData.min}
                </div>
              </Card>
            </>
          ) : null}

          {showGradeAvgCard ? (
            <Card className="text-center" data-testid="grade-average-card">
              <div className="text-sm text-muted-foreground">
                {t('gradeAvgCardLabel', { label: gradeAvgInfo?.label || '' })}
              </div>
              <div className="mt-1 flex flex-col items-center gap-2">
                {gradeAvgInfo && gradeAvgInfo.value !== null ? (
                  <div
                    data-testid="grade-average-value"
                    className="text-2xl font-semibold text-foreground tabular-nums"
                  >
                    {gradeAvgInfo.value}
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="grade-average-pending"
                    onClick={openGradeAvgEntry}
                    className="text-base text-muted-foreground underline-offset-4 hover:underline"
                  >
                    {t('gradeAvgPendingClick')}
                  </button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="grade-average-quick-entry"
                  onClick={openGradeAvgEntry}
                >
                  {t('enterGradeAverage')}
                </Button>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Card>
        {loading ? (
          <LoadingState text={t('common:loading')} />
        ) : displayedScores.length === 0 ? (
          <Empty description={t('emptyScores')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('colId')}</TH>
                <TH>{t('studentLabel')}</TH>
                <TH>{t('subjectLabel')}</TH>
                <TH>{t('scoreLabel')}</TH>
                <TH>{t('examTypeLabel')}</TH>
                <TH>{t('examDateLabel')}</TH>
                <TH>{t('semesterLabel')}</TH>
                <TH>{t('createdAtLabel')}</TH>
                <TH>{t('common:actions')}</TH>
              </TR>
            </THead>
            <TBody>
              {displayedScores.map((row) => (
                <TR key={row.id} data-testid={`score-row-${row.id}`}>
                  <TD>{row.id}</TD>
                  <TD>{row.student_name || ''}</TD>
                  <TD>{row.subject_name || ''}</TD>
                  <TD>
                    <Badge
                      variant={getScoreBadgeVariant(row.score, row.full_score)}
                      data-testid={`score-value-${row.id}`}
                    >
                      {row.score}
                      {row.full_score && row.full_score !== 100
                        ? t('fullScoreSuffix', { fullScore: row.full_score })
                        : null}
                    </Badge>
                  </TD>
                  <TD>{examTypeDisplayLabel(row.exam_type, t)}</TD>
                  <TD>
                    {row.exam_date ? String(row.exam_date).slice(0, 10) : '-'}
                  </TD>
                  <TD>{row.semester}</TD>
                  <TD>{formatDateTime(row.created_at) || '-'}</TD>
                  <TD>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleEdit(row)}
                      >
                        {t('common:edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void handleDelete(row)}
                      >
                        {t('common:delete')}
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="mt-4">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={displayTotal}
            pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
            onPageChange={(next) => setPage(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </div>
      </Card>

      <ScoreFormDialog
        open={dialogVisible}
        onOpenChange={setDialogVisible}
        isEdit={isEdit}
        editingRow={editingRow}
        students={students}
        subjects={subjects}
        semesters={semesters}
        classes={classes}
        defaultClassId={classId}
        examTypeFullScores={examTypeFullScores}
        sessionScores={filteredAllScores}
        onSubmit={handleSubmitScore}
      />

      <ScoreBatchImportDialog
        open={showImportDialog}
        onOpenChange={setShowImportDialog}
        classes={classes}
        subjects={subjects}
        semesters={semesters}
        onImported={() => setReloadToken((n) => n + 1)}
      />

      <GradeAverageDialog
        open={showGradeAvgDialog}
        onOpenChange={setShowGradeAvgDialog}
        semesters={semesters}
        scoreSubjects={gradeSubjectRows}
        presetSemester={semester}
        presetExamType={examType}
        onSaved={() => setGradeAvgReloadToken((n) => n + 1)}
      />

      <ScoreBatchDeleteDialog
        open={showBatchDeleteDialog}
        onOpenChange={setShowBatchDeleteDialog}
        classes={classes}
        semesters={semesters}
        subjects={subjects}
        onDeleted={() => setReloadToken((n) => n + 1)}
      />
    </div>
  )
}

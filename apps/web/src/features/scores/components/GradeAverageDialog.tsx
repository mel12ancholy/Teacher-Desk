import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  Empty,
  FormField,
  Input,
  InputNumber,
  LoadingState,
  RadioGroup,
  Select,
  TBody,
  TD,
  TH,
  THead,
  Table,
  TR,
  toast,
} from '@teacher-desk/ui'
import {
  deleteGradeAverage,
  listExamDates,
  listGradeAverages,
  saveGradeAverages,
} from '../api'
import { COMMON_EXAM_TYPES } from '../constants'
import { extractErrorDetail } from '../errorDetail'
import {
  buildGradeAverageItems,
  examTypeDisplayLabel,
  hasNegativeGradeAverage,
  hasOutOfRangeGradeAverage,
  normalizeGradeSubjectRows,
  type GradeSubjectInput,
} from '../logic'
import type { GradeAverageEntry, SemesterItem } from '../types'

export interface GradeAverageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  semesters: SemesterItem[]
  scoreSubjects: ReadonlyArray<GradeSubjectInput>
  presetSemester?: string
  presetExamType?: string
  onSaved: () => void
}

interface GradeAvgEditRow {
  subject_id: number
  subject_name: string
  full_score: number | null
  avg_score: number | null
  id?: number
}

function buildRows(subjects: ReadonlyArray<GradeSubjectInput>): GradeAvgEditRow[] {
  return normalizeGradeSubjectRows(subjects).map((row) => ({
    ...row,
    avg_score: null,
  }))
}

function mergeExistingRows(
  baseRows: GradeAvgEditRow[],
  existing: GradeAverageEntry[],
  prevRows?: GradeAvgEditRow[],
  dirtyIds?: ReadonlySet<number>,
): GradeAvgEditRow[] {
  const bySubject = new Map<number, GradeAverageEntry>()
  for (const item of Array.isArray(existing) ? existing : []) {
    bySubject.set(item.subject_id, item)
  }
  return baseRows.map((row) => {
    const hit = bySubject.get(row.subject_id)
    const current = prevRows?.find((p) => p.subject_id === row.subject_id)
    if (dirtyIds && dirtyIds.has(row.subject_id)) {
      return {
        ...row,
        id: hit?.id,
        avg_score: current?.avg_score ?? null,
      }
    }
    return {
      ...row,
      id: hit?.id,
      avg_score:
        hit && hit.avg_score !== null && hit.avg_score !== undefined
          ? hit.avg_score
          : null,
    }
  })
}

export function GradeAverageDialog({
  open,
  onOpenChange,
  semesters,
  scoreSubjects,
  presetSemester = '',
  presetExamType = '',
  onSaved,
}: GradeAverageDialogProps) {
  const { t } = useTranslation('scores')
  const examTypeListId = useId()

  const [semester, setSemester] = useState(
    () => presetSemester || semesters[0]?.name || '',
  )
  const [examType, setExamType] = useState(() => presetExamType || '')
  const [examDate, setExamDate] = useState('')
  const [manualDate, setManualDate] = useState('')
  const [existingDates, setExistingDates] = useState<string[]>([])
  const [rows, setRows] = useState<GradeAvgEditRow[]>(() => buildRows(scoreSubjects))
  const [loadingExisting, setLoadingExisting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)
  const [warningText, setWarningText] = useState<string | null>(null)

  const condSeqRef = useRef(0)
  const loadSeqRef = useRef(0)
  const dirtyIdsRef = useRef<Set<number>>(new Set())
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const semesterRef = useRef(semester)
  const examTypeRef = useRef(examType)
  semesterRef.current = semester
  examTypeRef.current = examType
  const appliedConditionRef = useRef({ semester, examType })
  const propsRef = useRef({ semesters, scoreSubjects, presetSemester, presetExamType })
  propsRef.current = { semesters, scoreSubjects, presetSemester, presetExamType }

  const clearExamTypeDebounce = () => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }

  const loadExistingFor = async (
    sem: string,
    type: string,
    date: string,
    preserveDirty = false,
  ): Promise<void> => {
    const seq = ++loadSeqRef.current
    const baseRows = buildRows(propsRef.current.scoreSubjects)
    if (!preserveDirty) {
      dirtyIdsRef.current = new Set()
      setRows(baseRows)
    }
    if (!sem || !type || !date) {
      return
    }
    setLoadingExisting(true)
    try {
      const existing = await listGradeAverages({
        semester: sem,
        exam_type: type,
        exam_date: date,
      })
      if (seq !== loadSeqRef.current) return
      const dirtyIds = dirtyIdsRef.current
      setRows((prev) =>
        mergeExistingRows(
          baseRows,
          Array.isArray(existing) ? existing : [],
          prev,
          dirtyIds,
        ),
      )
    } catch (err) {
      if (seq !== loadSeqRef.current) return
      setErrorDetail(extractErrorDetail(err) ?? t('loadGradeAvgFailed'))
    } finally {
      if (seq === loadSeqRef.current) setLoadingExisting(false)
    }
  }

  const runConditionChange = async (nextSemester: string, nextExamType: string) => {
    clearExamTypeDebounce()
    appliedConditionRef.current = { semester: nextSemester, examType: nextExamType }
    semesterRef.current = nextSemester
    examTypeRef.current = nextExamType
    const seq = ++condSeqRef.current
    loadSeqRef.current += 1
    dirtyIdsRef.current = new Set()
    setSemester(nextSemester)
    setExamType(nextExamType)
    setExamDate('')
    setManualDate('')
    setExistingDates([])
    setRows(buildRows(propsRef.current.scoreSubjects))
    setErrorDetail(null)
    setWarningText(null)
    setLoadingExisting(false)

    if (!nextSemester || !nextExamType) return
    try {
      const dates = await listExamDates({
        semester: nextSemester,
        exam_type: nextExamType,
      })
      if (seq !== condSeqRef.current) return
      const list = Array.isArray(dates) ? dates : []
      setExistingDates(list)
      if (list.length > 0) {
        const first = list[0]
        setExamDate(first)
        void loadExistingFor(nextSemester, nextExamType, first, true)
      }
    } catch (err) {
      if (seq !== condSeqRef.current) return
      setErrorDetail(extractErrorDetail(err) ?? t('loadExamDatesFailed'))
    }
  }

  const scheduleExamTypeChange = (nextExamType: string) => {
    examTypeRef.current = nextExamType
    setExamType(nextExamType)
    clearExamTypeDebounce()
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null
      const nextSemester = semesterRef.current
      const applied = appliedConditionRef.current
      if (nextSemester === applied.semester && nextExamType === applied.examType) {
        return
      }
      void runConditionChange(nextSemester, nextExamType)
    }, 300)
  }

  const flushExamTypeChange = () => {
    if (debounceTimerRef.current === null) return
    clearExamTypeDebounce()
    const nextSemester = semesterRef.current
    const nextExamType = examTypeRef.current
    const applied = appliedConditionRef.current
    if (nextSemester === applied.semester && nextExamType === applied.examType) return
    void runConditionChange(nextSemester, nextExamType)
  }

  useEffect(() => {
    if (!open) {
      condSeqRef.current += 1
      loadSeqRef.current += 1
      clearExamTypeDebounce()
      return
    }
    clearExamTypeDebounce()
    const p = propsRef.current
    const nextSemester = p.presetSemester || p.semesters[0]?.name || ''
    const nextExamType = p.presetExamType || ''
    setExamDate('')
    setManualDate('')
    setExistingDates([])
    setRows(buildRows(p.scoreSubjects))
    setSaving(false)
    setLoadingExisting(false)
    setErrorDetail(null)
    setWarningText(null)
    void runConditionChange(nextSemester, nextExamType)
    return () => {
      clearExamTypeDebounce()
    }
    // Only re-initialize when dialog opens (avoid clobbering edits on parent rerenders).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const ready = Boolean(semester && examType && examDate)
  const filledCount = rows.filter(
    (r) => r.avg_score !== null && r.avg_score !== undefined,
  ).length

  const handleManualDate = (value: string) => {
    setManualDate(value)
    if (value) {
      setExamDate(value)
      void loadExistingFor(semester, examType, value)
    }
  }

  const handleSave = async () => {
    if (!ready || saving) return
    if (hasNegativeGradeAverage(rows)) {
      const msg = t('gradeAvgNegative')
      setWarningText(msg)
      toast.warning(msg)
      return
    }
    if (hasOutOfRangeGradeAverage(rows, 300)) {
      const msg = t('gradeAvgRangeError')
      setWarningText(msg)
      toast.warning(msg)
      return
    }
    const items = buildGradeAverageItems(rows)
    const toDeleteIds = rows
      .filter((r) => r.id !== undefined && r.id !== null && r.avg_score === null)
      .map((r) => r.id as number)
    setSaving(true)
    setErrorDetail(null)
    setWarningText(null)
    try {
      let saveMessage = ''
      if (items.length > 0) {
        const res = await saveGradeAverages({
          semester,
          exam_type: examType,
          exam_date: examDate,
          items,
        })
        saveMessage = res?.message || ''
      }
      for (const id of toDeleteIds) {
        await deleteGradeAverage(id)
      }
      toast.success(saveMessage || t('common:saveSuccess'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      const realignSeq = ++loadSeqRef.current
      try {
        const latest = await listGradeAverages({
          semester,
          exam_type: examType,
          exam_date: examDate,
        })
        if (realignSeq === loadSeqRef.current) {
          dirtyIdsRef.current = new Set()
          const baseRows = buildRows(propsRef.current.scoreSubjects)
          setRows(mergeExistingRows(baseRows, Array.isArray(latest) ? latest : []))
        }
      } catch {
        // Ignore realign failure and surface the original save/delete error below.
      }
      setErrorDetail(extractErrorDetail(err) ?? t('saveGradeAvgFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('gradeAvgDialogTitle')}
      className="max-w-2xl"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button
            type="button"
            loading={saving}
            disabled={!ready || saving}
            onClick={handleSave}
          >
            {t('saveFilledCount', { count: filledCount })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="info">{t('gradeAvgDialogInfo')}</Alert>

        {errorDetail ? <Alert variant="error">{errorDetail}</Alert> : null}
        {warningText ? <Alert variant="warning">{warningText}</Alert> : null}

        <div className="flex flex-wrap items-end gap-4">
          <FormField label={t('semesterLabel')} className="w-40">
            <Select
              value={semester}
              onChange={(e) => {
                semesterRef.current = e.target.value
                void runConditionChange(e.target.value, examTypeRef.current)
              }}
            >
              <option value="">{t('selectSemesterPlaceholder')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <div className="w-44">
            <FormField label={t('examTypeLabel')}>
              <Input
                list={examTypeListId}
                value={examType}
                placeholder={t('selectExamTypePlaceholder')}
                onChange={(e) => scheduleExamTypeChange(e.target.value)}
                onBlur={flushExamTypeChange}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    flushExamTypeChange()
                  }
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
        </div>

        {semester && examType ? (
          <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
            {existingDates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-muted-foreground">
                  {t('examDateLabel')}
                </span>
                <RadioGroup
                  value={examDate}
                  onValueChange={(value) => {
                    setExamDate(value)
                    void loadExistingFor(semester, examType, value)
                  }}
                  options={existingDates.map((d) => ({ value: d, label: d }))}
                  aria-label={t('examDateLabel')}
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('noExamDatesForCondition')}
              </p>
            )}
            <Input
              type="date"
              aria-label={t('manualDateLabel')}
              value={manualDate}
              className="max-w-xs"
              onChange={(e) => handleManualDate(e.target.value)}
            />
          </div>
        ) : null}

        {loadingExisting ? <LoadingState /> : null}

        {rows.length === 0 ? (
          <Empty
            description={
              ready ? t('gradeAvgNoSubjects') : t('gradeAvgSelectConditionFirst')
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('subjectLabel')}</TH>
                <TH>{t('defaultFullScoreLabel')}</TH>
                <TH>{t('gradeAverageColumnLabel')}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.subject_id} data-testid={`grade-avg-row-${row.subject_id}`}>
                  <TD>{row.subject_name}</TD>
                  <TD>{row.full_score ?? '-'}</TD>
                  <TD>
                    <InputNumber
                      value={row.avg_score}
                      min={0}
                      max={300}
                      step={1}
                      className="w-36"
                      onChange={(value) => {
                        dirtyIdsRef.current.add(row.subject_id)
                        setRows((prev) =>
                          prev.map((item) =>
                            item.subject_id === row.subject_id
                              ? { ...item, avg_score: value }
                              : item,
                          ),
                        )
                      }}
                    />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </Dialog>
  )
}

export default GradeAverageDialog

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  InputNumber,
  Select,
} from '@teacher-desk/ui'
import { listScores } from '../api'
import { COMMON_EXAM_TYPES } from '../constants'
import { extractErrorDetail } from '../errorDetail'
import {
  buildInitialScoreFormValues,
  examTypeDisplayLabel,
  findSessionFullScore,
  resolveEffectiveFullScore,
  validateScoreForm,
} from '../logic'
import type { ScoreFormErrors } from '../logic'
import { useScoreSubjects } from '../hooks/useScoreSubjects'
import type {
  ClassItem,
  ExamTypeFullScoreItem,
  ScoreFormValues,
  ScoreRecord,
  SemesterItem,
  StudentItem,
  SubjectOption,
} from '../types'

export interface ScoreFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isEdit: boolean
  editingRow: ScoreRecord | null
  students: StudentItem[]
  subjects: SubjectOption[]
  semesters: SemesterItem[]
  classes: ClassItem[]
  defaultClassId?: number | null
  examTypeFullScores?: ExamTypeFullScoreItem[]
  sessionScores?: ScoreRecord[]
  onSubmit: (values: ScoreFormValues) => Promise<void> | void
}

export function ScoreFormDialog({
  open,
  onOpenChange,
  isEdit,
  editingRow,
  students,
  subjects,
  semesters,
  classes,
  defaultClassId,
  examTypeFullScores = [],
  sessionScores = [],
  onSubmit,
}: ScoreFormDialogProps) {
  const { t } = useTranslation('scores')
  const datalistId = useId()
  const { ensureClassScoreSubjects } = useScoreSubjects(subjects)

  const [values, setValues] = useState<ScoreFormValues>(() =>
    buildInitialScoreFormValues({ isEdit, editingRow, defaultClassId, classes, semesters }),
  )
  const [fieldErrors, setFieldErrors] = useState<ScoreFormErrors>({})
  const [subjectOptions, setSubjectOptions] = useState<SubjectOption[]>([])
  const [loadingSubjects, setLoadingSubjects] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  const latestPropsRef = useRef({
    isEdit,
    editingRow,
    defaultClassId,
    classes,
    semesters,
  })
  latestPropsRef.current = { isEdit, editingRow, defaultClassId, classes, semesters }

  useEffect(() => {
    if (!open) return
    const p = latestPropsRef.current
    setValues(
      buildInitialScoreFormValues({
        isEdit: p.isEdit,
        editingRow: p.editingRow,
        defaultClassId: p.defaultClassId,
        classes: p.classes,
        semesters: p.semesters,
      }),
    )
    setFieldErrors({})
    setErrorDetail(null)
    setSubmitting(false)
  }, [open])

  const selectedStudent = students.find((s) => s.id === values.student_id)
  const subjectClassId = values.student_id
    ? (selectedStudent?.class_id ?? values.class_id)
    : null

  useEffect(() => {
    if (!open || !subjectClassId) {
      setSubjectOptions([])
      setLoadingSubjects(false)
      return
    }
    let cancelled = false
    setLoadingSubjects(true)
    ensureClassScoreSubjects(subjectClassId)
      .then((options) => {
        if (cancelled) return
        setSubjectOptions(options)
        // Legacy only clears stale subject on student change in create mode, never on edit backfill.
        if (!latestPropsRef.current.isEdit) {
          setValues((prev) =>
            prev.subject_id !== null &&
            prev.subject_id !== undefined &&
            !options.some((o) => o.id === prev.subject_id)
              ? { ...prev, subject_id: null }
              : prev,
          )
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // HTTP failure is not an empty subject list: keep selected subject_id and surface detail.
        setSubjectOptions([])
        setErrorDetail(extractErrorDetail(err) ?? t('loadClassSubjectsFailed'))
      })
      .finally(() => {
        if (!cancelled) setLoadingSubjects(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, subjectClassId, ensureClassScoreSubjects])

  const effectiveClassId = selectedStudent?.class_id ?? values.class_id
  const localSessionFullScore = findSessionFullScore(sessionScores, {
    classId: effectiveClassId,
    subjectId: values.subject_id,
    examType: values.exam_type,
    examDate: values.exam_date,
  })

  const [remoteSessionFullScore, setRemoteSessionFullScore] = useState<number | null>(null)
  const sessionQuerySeqRef = useRef(0)

  useEffect(() => {
    const seq = ++sessionQuerySeqRef.current
    setRemoteSessionFullScore(null)
    if (
      !open ||
      localSessionFullScore !== null ||
      effectiveClassId == null ||
      values.subject_id == null ||
      !values.exam_type ||
      !values.exam_date
    ) {
      return
    }
    let cancelled = false
    listScores({
      class_id: effectiveClassId,
      subject_id: values.subject_id,
      exam_type: values.exam_type,
      page: 1,
      page_size: 1000,
    })
      .then((resp) => {
        if (cancelled || seq !== sessionQuerySeqRef.current) return
        const rows = Array.isArray(resp?.data) ? resp.data : []
        setRemoteSessionFullScore(
          findSessionFullScore(rows, {
            classId: effectiveClassId,
            subjectId: values.subject_id,
            examType: values.exam_type,
            examDate: values.exam_date,
          }),
        )
      })
      .catch(() => {
        if (!cancelled && seq === sessionQuerySeqRef.current) {
          setRemoteSessionFullScore(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [
    open,
    effectiveClassId,
    values.subject_id,
    values.exam_type,
    values.exam_date,
    localSessionFullScore,
  ])

  const sessionFullScore = localSessionFullScore ?? remoteSessionFullScore
  const fullScore = resolveEffectiveFullScore({
    subjectId: values.subject_id,
    examType: values.exam_type,
    subjects,
    examTypeFullScores,
    sessionFullScore,
  })

  const fieldErrorText = (key: string | undefined): string | undefined => {
    if (!key) return undefined
    if (key === 'scoreRangeError') return t('scoreRangeError', { fullScore })
    return t(key)
  }

  const handleStudentChange = (raw: string) => {
    const studentId = raw ? Number(raw) : null
    const student = students.find((s) => s.id === studentId)
    setValues((prev) => ({
      ...prev,
      student_id: studentId,
      class_id: student?.class_id ?? prev.class_id,
    }))
    setFieldErrors((prev) => ({ ...prev, student_id: undefined }))
  }

  const handleFormSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    if (submitting) return
    const errors = validateScoreForm(values, fullScore)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setErrorDetail(null)
    try {
      await onSubmit(values)
      onOpenChange(false)
    } catch (err) {
      setErrorDetail(extractErrorDetail(err) ?? t('saveFailedFallback'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editScoreTitle') : t('addScoreTitle')}
      className="max-w-2xl"
      onSubmit={handleFormSubmit}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" loading={submitting} disabled={submitting}>
            {t('submitConfirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorDetail ? <Alert variant="error">{errorDetail}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label={t('studentLabel')}
            required
            error={fieldErrorText(fieldErrors.student_id)}
          >
            <Select
              value={values.student_id ?? ''}
              disabled={isEdit}
              onChange={(e) => handleStudentChange(e.target.value)}
            >
              <option value="">{t('selectStudentPlaceholder')}</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.class_name
                    ? t('studentOptionWithClass', { name: s.name, className: s.class_name })
                    : s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label={t('subjectLabel')}
            required
            error={fieldErrorText(fieldErrors.subject_id)}
          >
            <Select
              value={values.subject_id ?? ''}
              disabled={!values.student_id || loadingSubjects}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  subject_id: e.target.value ? Number(e.target.value) : null,
                }))
              }
            >
              <option value="">{t('selectSubjectPlaceholder')}</option>
              {values.subject_id !== null &&
              !subjectOptions.some((o) => o.id === values.subject_id) ? (
                <option value={values.subject_id}>
                  {subjects.find((s) => s.id === values.subject_id)?.name ??
                    String(values.subject_id)}
                </option>
              ) : null}
              {subjectOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label={t('scoreLabel')}
            required
            error={fieldErrorText(fieldErrors.score)}
            hint={
              <span data-testid="full-score-hint">
                {t('fullScoreHint', { fullScore })}
              </span>
            }
          >
            <InputNumber
              value={values.score}
              min={0}
              max={fullScore}
              step={0.5}
              onChange={(v) => setValues((prev) => ({ ...prev, score: v }))}
            />
          </FormField>

          <div>
            <FormField label={t('examTypeLabel')}>
              <Input
                list={datalistId}
                value={values.exam_type}
                placeholder={t('examTypeInputPlaceholder')}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, exam_type: e.target.value }))
                }
              />
            </FormField>
            <datalist id={datalistId}>
              {COMMON_EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {examTypeDisplayLabel(type, t)}
                </option>
              ))}
            </datalist>
          </div>

          <FormField label={t('examDateLabel')}>
            <Input
              type="date"
              value={values.exam_date}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, exam_date: e.target.value }))
              }
            />
          </FormField>

          <FormField
            label={t('semesterLabel')}
            required
            error={fieldErrorText(fieldErrors.semester)}
          >
            <Select
              value={values.semester}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, semester: e.target.value }))
              }
            >
              <option value="">{t('selectSemesterPlaceholder')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
      </div>
    </Dialog>
  )
}

export default ScoreFormDialog

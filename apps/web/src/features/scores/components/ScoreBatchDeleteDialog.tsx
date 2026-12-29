import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Dialog, FormField, Input, Select, toast } from '@teacher-desk/ui'
import { batchCountScores, batchDeleteScores } from '../api'
import { COMMON_EXAM_TYPES } from '../constants'
import { extractErrorDetail } from '../errorDetail'
import {
  buildBatchConditionParams,
  canSubmitBatchDelete,
  examTypeDisplayLabel,
} from '../logic'
import type { ClassItem, SemesterItem, SubjectOption } from '../types'

export interface ScoreBatchDeleteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classes: ClassItem[]
  semesters: SemesterItem[]
  subjects: SubjectOption[]
  onDeleted: () => void
}

export function ScoreBatchDeleteDialog({
  open,
  onOpenChange,
  classes,
  semesters,
  subjects,
  onDeleted,
}: ScoreBatchDeleteDialogProps) {
  const { t } = useTranslation('scores')
  const examTypeListId = useId()

  const [classId, setClassId] = useState<number | null>(null)
  const [semester, setSemester] = useState('')
  const [examType, setExamType] = useState('')
  const [examDate, setExamDate] = useState('')
  const [subjectId, setSubjectId] = useState<number | null>(null)
  const [previewCount, setPreviewCount] = useState<number | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setClassId(null)
    setSemester('')
    setExamType('')
    setExamDate('')
    setSubjectId(null)
    setPreviewCount(null)
    setConfirmText('')
    setDeleting(false)
    setErrorDetail(null)
  }, [open])

  useEffect(() => {
    if (!open) return
    setPreviewCount(null)
    setConfirmText('')
    if (!classId) return

    let cancelled = false
    const timer = setTimeout(() => {
      batchCountScores(
        buildBatchConditionParams({
          classId,
          semester,
          subjectId,
          examType,
          examDate,
        }),
      )
        .then((res) => {
          if (cancelled) return
          setPreviewCount(typeof res?.count === 'number' ? res.count : 0)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setPreviewCount(null)
          setErrorDetail(extractErrorDetail(err) ?? t('batchCountFailed'))
        })
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, classId, semester, subjectId, examType, examDate, t])

  const submitAllowed = canSubmitBatchDelete({
    classId,
    previewCount,
    confirmText,
    deleting,
  })

  const handleConfirm = async () => {
    if (
      !canSubmitBatchDelete({ classId, previewCount, confirmText, deleting }) ||
      classId === null
    ) {
      return
    }
    setDeleting(true)
    setErrorDetail(null)
    try {
      const params = buildBatchConditionParams({
        classId,
        semester,
        subjectId,
        examType,
        examDate,
      })
      const res = await batchDeleteScores(params)
      toast.success(res.message)
      onDeleted()
      onOpenChange(false)
    } catch (err) {
      setErrorDetail(extractErrorDetail(err) ?? t('batchDeleteFailed'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('batchDeleteTitle')}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            loading={deleting}
            disabled={!submitAllowed}
            onClick={handleConfirm}
          >
            {t('batchDeleteConfirmButton', { count: previewCount ?? 0 })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning">{t('batchDeleteWarning')}</Alert>
        {errorDetail ? <Alert variant="error">{errorDetail}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('classLabel')} required>
            <Select
              value={classId ?? ''}
              onChange={(e) =>
                setClassId(e.target.value ? Number(e.target.value) : null)
              }
            >
              <option value="">{t('selectClassRequiredPlaceholder')}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('semesterLabel')}>
            <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
              <option value="">{t('unlimitedOption')}</option>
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
                onChange={(e) => setExamType(e.target.value)}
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

          <FormField label={t('examDateLabel')}>
            <Input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
            />
          </FormField>

          <FormField label={t('subjectLabel')}>
            <Select
              value={subjectId ?? ''}
              onChange={(e) =>
                setSubjectId(e.target.value ? Number(e.target.value) : null)
              }
            >
              <option value="">{t('unlimitedOption')}</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        {classId ? (
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
            {previewCount !== null ? (
              <p className="tabular-nums">
                {t('batchDeletePreviewText', { count: previewCount })}
              </p>
            ) : (
              <p>{t('batchDeleteCounting')}</p>
            )}
          </div>
        ) : null}

        {previewCount !== null && previewCount > 0 ? (
          <FormField label={t('confirmInputLabel')} hint={t('confirmInputHint')}>
            <Input
              value={confirmText}
              placeholder={t('confirmInputPlaceholder')}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </FormField>
        ) : null}
      </div>
    </Dialog>
  )
}

export default ScoreBatchDeleteDialog

import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  InputNumber,
  RadioGroup,
  Select,
  Textarea,
} from '@teacher-desk/ui'
import { createConductDetail, updateConductDetail } from '../api'
import {
  normalizeRecordTime,
  nowRecordTimeLocal,
  toDateTimeLocalValue,
  validateConductDetailForm,
  type ConductFormErrorKey,
} from '../conductLogic'
import { resolveErrorMessage } from '../errorDetail'
import type { ConductDetail, StudentItem } from '../types'

interface FormErrorState {
  student?: 'errorStudentRequired'
  score?: ConductFormErrorKey
  record_time?: ConductFormErrorKey
  remark?: ConductFormErrorKey
}

export interface ConductDetailFormDialogProps {
  open: boolean
  mode: 'create' | 'edit'
  detail: ConductDetail | null
  termId: number | null
  defaultStudentId: number | null
  students: readonly StudentItem[]
  onOpenChange: (open: boolean) => void
  onSaved: (mode: 'create' | 'edit', studentId: number) => void
}

export default function ConductDetailFormDialog({
  open,
  mode,
  detail,
  termId,
  defaultStudentId,
  students,
  onOpenChange,
  onSaved,
}: ConductDetailFormDialogProps) {
  const { t } = useTranslation('conduct')
  const [studentId, setStudentId] = useState<number | null>(defaultStudentId)
  const [score, setScore] = useState<number | null>(0)
  const [scoreType, setScoreType] = useState<'add' | 'deduct'>('add')
  const [recordTime, setRecordTime] = useState('')
  const [remark, setRemark] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FormErrorState>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'edit' && detail) {
      setStudentId(detail.student_id)
      setScore(detail.score)
      setScoreType(detail.score < 0 ? 'deduct' : 'add')
      setRecordTime(toDateTimeLocalValue(detail.record_time))
      setRemark(detail.remark ?? '')
    } else {
      setStudentId(defaultStudentId)
      setScore(0)
      setScoreType('add')
      setRecordTime(nowRecordTimeLocal())
      setRemark('')
    }
    setFieldErrors({})
    setSubmitError(null)
  }, [open, mode, detail, defaultStudentId])

  const handleScoreChange = (value: number | null) => {
    setScore(value)
    if (value !== null && value !== 0) {
      setScoreType(value < 0 ? 'deduct' : 'add')
    }
  }

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    const nextErrors: FormErrorState = {}
    if (studentId === null || (mode === 'create' && !students.some((s) => s.id === studentId))) {
      nextErrors.student = 'errorStudentRequired'
    }

    const scoreErrors = validateConductDetailForm({
      score,
      record_time: recordTime,
      remark,
    })
    if (scoreErrors.score) nextErrors.score = scoreErrors.score
    if (scoreErrors.record_time) nextErrors.record_time = scoreErrors.record_time
    if (scoreErrors.remark) nextErrors.remark = scoreErrors.remark

    setFieldErrors(nextErrors)
    setSubmitError(null)
    if (Object.keys(nextErrors).length > 0) return
    if (
      studentId === null ||
      (mode === 'create' && !students.some((s) => s.id === studentId)) ||
      score === null ||
      termId === null
    ) {
      if (termId === null) setSubmitError(t('selectTermFirst'))
      return
    }

    const signedScore = scoreType === 'deduct' ? -Math.abs(score) : Math.abs(score)
    const normalizedTime = normalizeRecordTime(recordTime)
    const trimmedRemark = remark.trim()

    setSubmitting(true)
    try {
      if (mode === 'create') {
        await createConductDetail({
          student_id: studentId,
          term_id: termId,
          score: signedScore,
          remark: trimmedRemark,
          record_time: normalizedTime,
        })
        onSaved('create', studentId)
      } else if (detail) {
        await updateConductDetail(detail.id, {
          score: signedScore,
          remark: trimmedRemark,
          record_time: normalizedTime,
        })
        onSaved('edit', detail.student_id)
      }
    } catch (error) {
      setSubmitError(resolveErrorMessage(error, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={mode === 'create' ? t('createDialogTitle') : t('editDialogTitle')}
      onSubmit={(event) => void handleSubmit(event)}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {t('cancelButton')}
          </Button>
          <Button type="submit" loading={submitting}>
            {t('saveButton')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError ? <Alert variant="error">{submitError}</Alert> : null}

        <FormField
          label={t('studentLabel')}
          error={fieldErrors.student ? t(fieldErrors.student) : undefined}
        >
          <Select
            value={studentId ?? ''}
            disabled={mode === 'edit'}
            onChange={(event) => {
              const raw = event.target.value
              setStudentId(raw === '' ? null : Number(raw))
            }}
          >
            <option value="">{t('selectStudentPlaceholder')}</option>
            {students.map((stu) => (
              <option key={stu.id} value={stu.id}>
                {stu.name}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">{t('scoreTypeLabel')}</p>
          <RadioGroup
            aria-label={t('scoreTypeLabel')}
            value={scoreType}
            onValueChange={(value) => setScoreType(value === 'deduct' ? 'deduct' : 'add')}
            options={[
              { value: 'add', label: t('scoreTypeAdd') },
              { value: 'deduct', label: t('scoreTypeDeduct') },
            ]}
          />
        </div>

        <FormField
          label={t('scoreColumn')}
          error={fieldErrors.score ? t(fieldErrors.score) : undefined}
          hint={t('scoreHint')}
        >
          <InputNumber value={score} onChange={handleScoreChange} />
        </FormField>

        <FormField
          label={t('timeColumn')}
          error={fieldErrors.record_time ? t(fieldErrors.record_time) : undefined}
        >
          <Input
            type="datetime-local"
            value={recordTime}
            onChange={(event) => setRecordTime(event.target.value)}
          />
        </FormField>

        <FormField
          label={t('remarkColumn')}
          error={fieldErrors.remark ? t(fieldErrors.remark) : undefined}
        >
          <Textarea
            rows={2}
            maxLength={200}
            placeholder={t('remarkPlaceholder')}
            value={remark}
            onChange={(event) => setRemark(event.target.value)}
          />
        </FormField>
      </div>
    </Dialog>
  )
}

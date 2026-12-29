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
  toast,
} from '@teacher-desk/ui'
import { addStudentPoints } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import {
  buildAddPointsPayload,
  computeSignedPoints,
  validateAddPointsForm,
  type AddPointsFormErrors,
} from '../pointsLogic'
import type { PointRule, StudentItem } from '../types'

export interface AddPointsDialogProps {
  open: boolean
  presetRule: PointRule | null
  students: readonly StudentItem[]
  rules: readonly PointRule[]
  isStaff: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (studentId: number) => void | Promise<void>
}

export default function AddPointsDialog({
  open,
  presetRule,
  students,
  rules,
  isStaff,
  onOpenChange,
  onSaved,
}: AddPointsDialogProps) {
  const { t } = useTranslation('points')
  const { t: tc } = useTranslation('common')
  const [studentId, setStudentId] = useState<number | null>(null)
  const [ruleId, setRuleId] = useState<number | null>(null)
  const [direction, setDirection] = useState<'add' | 'deduct'>('add')
  const [magnitude, setMagnitude] = useState<number | null>(null)
  const [description, setDescription] = useState('')
  const [fieldErrors, setFieldErrors] = useState<AddPointsFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setStudentId(null)
    setFieldErrors({})
    setSubmitError(null)
    if (presetRule) {
      setRuleId(presetRule.id)
      setDirection(presetRule.points < 0 ? 'deduct' : 'add')
      setMagnitude(Math.abs(presetRule.points))
      setDescription(presetRule.name)
    } else {
      setRuleId(null)
      setDirection('add')
      setMagnitude(null)
      setDescription('')
    }
  }, [open, presetRule])

  const handleRuleChange = (raw: string) => {
    if (raw === '') {
      setRuleId(null)
      return
    }
    const nextId = Number(raw)
    setRuleId(Number.isInteger(nextId) ? nextId : null)
    const rule = rules.find((r) => r.id === nextId)
    if (rule) {
      setDirection(rule.points < 0 ? 'deduct' : 'add')
      setMagnitude(Math.abs(rule.points))
      setDescription(rule.name)
    }
  }

  const handlePointsChange = (value: number | null) => {
    if (value !== null && value < 0) {
      setDirection('deduct')
      setMagnitude(Math.abs(value))
    } else {
      setMagnitude(value)
    }
  }

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isStaff) return
    const signed = computeSignedPoints(direction, magnitude)
    const errors = validateAddPointsForm({
      studentId,
      points: signed,
      description,
    })
    setFieldErrors(errors)
    setSubmitError(null)
    if (Object.keys(errors).length > 0 || studentId === null || signed === null) return

    setSubmitting(true)
    try {
      await addStudentPoints(
        studentId,
        buildAddPointsPayload({
          studentId,
          points: signed,
          description,
          ruleId,
        }),
      )
      toast.success(t('addPointsSuccess'))
      onOpenChange(false)
      await onSaved(studentId)
    } catch (error) {
      setSubmitError(resolveErrorMessage(error, t('addPointsFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('addPointsDialogTitle')}
      onSubmit={(event) => void handleSubmit(event)}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {tc('cancel')}
          </Button>
          <Button type="submit" loading={submitting}>
            {tc('confirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError ? (
          <Alert variant="error" data-testid="add-points-error">
            {submitError}
          </Alert>
        ) : null}

        <FormField
          label={t('addPointsStudentLabel')}
          error={fieldErrors.student ? t(fieldErrors.student) : undefined}
        >
          <Select
            value={studentId ?? ''}
            onChange={(event) =>
              setStudentId(event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">{tc('pleaseSelect')}</option>
            {students.map((stu) => (
              <option key={stu.id} value={stu.id}>
                {stu.class_name
                  ? t('studentOptionLabel', { name: stu.name, className: stu.class_name })
                  : stu.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label={t('addPointsRuleLabel')}>
          <Select value={ruleId ?? ''} onChange={(event) => handleRuleChange(event.target.value)}>
            <option value="">{t('noRuleOption')}</option>
            {rules.map((rule) => (
              <option key={rule.id} value={rule.id}>
                {t('ruleOptionLabel', { name: rule.name, points: rule.points })}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">{t('pointsDirectionLabel')}</p>
          <RadioGroup
            aria-label={t('pointsDirectionLabel')}
            value={direction}
            onValueChange={(value) => setDirection(value === 'deduct' ? 'deduct' : 'add')}
            options={[
              { value: 'add', label: t('directionAdd') },
              { value: 'deduct', label: t('directionDeduct') },
            ]}
          />
        </div>

        <FormField
          label={t('pointsAmountLabel')}
          error={fieldErrors.points ? t(fieldErrors.points) : undefined}
        >
          <InputNumber value={magnitude} onChange={handlePointsChange} />
        </FormField>

        <FormField
          label={t('pointsReasonLabel')}
          error={fieldErrors.description ? t(fieldErrors.description) : undefined}
        >
          <Input
            value={description}
            placeholder={t('pointsReasonPlaceholder')}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>
      </div>
    </Dialog>
  )
}

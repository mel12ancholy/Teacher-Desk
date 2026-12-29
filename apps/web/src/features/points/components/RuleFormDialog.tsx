import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  InputNumber,
  Select,
  toast,
} from '@teacher-desk/ui'
import { createPointRule, updatePointRule } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import {
  POINT_CATEGORIES,
  getCategoryLabelKey,
  validateRuleForm,
  type RuleFormErrors,
} from '../pointsLogic'
import type { PointRule, PointRuleCreateBody } from '../types'

export interface RuleFormDialogProps {
  open: boolean
  rule: PointRule | null
  isAdmin: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void | Promise<void>
}

export default function RuleFormDialog({
  open,
  rule,
  isAdmin,
  onOpenChange,
  onSaved,
}: RuleFormDialogProps) {
  const { t } = useTranslation('points')
  const { t: tc } = useTranslation('common')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [points, setPoints] = useState<number | null>(null)
  const [conditionType, setConditionType] = useState('manual')
  const [conditionValue, setConditionValue] = useState('')
  const [fieldErrors, setFieldErrors] = useState<RuleFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(rule?.name ?? '')
    setDescription(rule?.description ?? '')
    setCategory(rule?.category ?? '')
    setPoints(rule?.points ?? null)
    setConditionType(rule?.condition_type ?? 'manual')
    setConditionValue(rule?.condition_value ?? '')
    setFieldErrors({})
    setSubmitError(null)
  }, [open, rule])

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isAdmin) return
    const errors = validateRuleForm({ name, category, points, conditionType })
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0 || points === null) return

    const baseBody: PointRuleCreateBody = {
      name: name.trim(),
      description: description.trim() === '' ? null : description.trim(),
      category,
      points,
      condition_type: conditionType.trim(),
      condition_value: conditionValue.trim() === '' ? null : conditionValue.trim(),
    }

    setSubmitting(true)
    try {
      if (rule) {
        await updatePointRule(rule.id, { ...baseBody, is_active: rule.is_active })
        toast.success(t('ruleUpdatedSuccess'))
      } else {
        await createPointRule(baseBody)
        toast.success(t('ruleCreatedSuccess'))
      }
      onOpenChange(false)
      try {
        await onSaved()
      } catch {
        // Page reload handles its own errors.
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
      title={rule ? t('editRuleDialogTitle') : t('createRuleDialogTitle')}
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
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError ? (
          <Alert variant="error" data-testid="rule-form-error">
            {submitError}
          </Alert>
        ) : null}

        <FormField
          label={t('ruleNameLabel')}
          error={fieldErrors.name ? t(fieldErrors.name) : undefined}
        >
          <Input
            value={name}
            placeholder={t('ruleNamePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>

        <FormField
          label={t('ruleCategoryLabel')}
          error={fieldErrors.category ? t(fieldErrors.category) : undefined}
        >
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">{tc('pleaseSelect')}</option>
            {POINT_CATEGORIES.map((cat) => {
              const labelKey = getCategoryLabelKey(cat)
              return (
                <option key={cat} value={cat}>
                  {labelKey ? t(labelKey) : cat}
                </option>
              )
            })}
            {category !== '' && !(POINT_CATEGORIES as readonly string[]).includes(category) ? (
              <option value={category}>{category}</option>
            ) : null}
          </Select>
        </FormField>

        <FormField
          label={t('rulePointsLabel')}
          error={fieldErrors.points ? t(fieldErrors.points) : undefined}
        >
          <InputNumber value={points} onChange={setPoints} />
        </FormField>

        <FormField
          label={t('ruleConditionTypeLabel')}
          error={fieldErrors.conditionType ? t(fieldErrors.conditionType) : undefined}
        >
          <Input value={conditionType} onChange={(event) => setConditionType(event.target.value)} />
        </FormField>

        <FormField label={t('ruleConditionValueLabel')}>
          <Input
            value={conditionValue}
            onChange={(event) => setConditionValue(event.target.value)}
          />
        </FormField>

        <FormField label={t('descriptionLabel')}>
          <Input value={description} onChange={(event) => setDescription(event.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}

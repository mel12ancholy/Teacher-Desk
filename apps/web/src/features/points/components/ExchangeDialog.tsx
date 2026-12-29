import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  InputNumber,
  Select,
  toast,
} from '@teacher-desk/ui'
import { exchangePointItem, getStudentPointAccount } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import { buildExchangePayload } from '../pointsLogic'
import type { PointItem, StudentItem, StudentPointAccount } from '../types'

export interface ExchangeDialogProps {
  open: boolean
  item: PointItem | null
  students: readonly StudentItem[]
  isStaff: boolean
  onOpenChange: (open: boolean) => void
  onExchanged: (studentId: number) => void | Promise<void>
}

interface ExchangeFieldErrors {
  student?: string
  quantity?: string
}

export default function ExchangeDialog({
  open,
  item,
  students,
  isStaff,
  onOpenChange,
  onExchanged,
}: ExchangeDialogProps) {
  const { t } = useTranslation('points')
  const { t: tc } = useTranslation('common')
  const [studentId, setStudentId] = useState<number | null>(null)
  const [quantity, setQuantity] = useState<number | null>(1)
  const [account, setAccount] = useState<StudentPointAccount | null>(null)
  const [fieldErrors, setFieldErrors] = useState<ExchangeFieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setStudentId(null)
    setQuantity(1)
    setAccount(null)
    setFieldErrors({})
    setSubmitError(null)
  }, [open, item])

  useEffect(() => {
    if (!open || studentId === null) {
      setAccount(null)
      return
    }
    let cancelled = false
    getStudentPointAccount(studentId)
      .then((acc) => {
        if (!cancelled) setAccount(acc)
      })
      .catch(() => {
        if (!cancelled) setAccount(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, studentId])

  const unitCost = item?.points_cost ?? 0
  const isValidQuantity = quantity !== null && Number.isInteger(quantity) && quantity >= 1
  const requiredPoints = isValidQuantity ? unitCost * quantity : null
  const hasInsufficientPoints =
    requiredPoints !== null && account !== null && account.available_points < requiredPoints
  const hasInsufficientStock =
    item !== null && item.stock !== -1 && isValidQuantity && quantity > item.stock

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isStaff || !item) return
    const errors: ExchangeFieldErrors = {}
    if (studentId === null) errors.student = t('errorStudentRequired')
    if (quantity === null || !Number.isInteger(quantity) || quantity < 1) {
      errors.quantity = t('errorQuantityInvalid')
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0 || studentId === null || quantity === null) return

    setSubmitting(true)
    try {
      await exchangePointItem(
        buildExchangePayload({ itemId: item.id, quantity, studentId }),
      )
      toast.success(t('exchangeSuccess'))
      onOpenChange(false)
      try {
        await onExchanged(studentId)
      } catch {
        // List refresh errors are handled inside page reload callbacks.
      }
    } catch (error) {
      setSubmitError(resolveErrorMessage(error, t('exchangeFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('exchangeDialogTitle')}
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
          <Button type="submit" loading={submitting} disabled={!item}>
            {t('exchangeSubmitButton')}
          </Button>
        </>
      }
    >
      {item ? (
        <div className="space-y-4">
          {submitError ? (
            <Alert variant="error" data-testid="exchange-form-error">
              {submitError}
            </Alert>
          ) : null}

          <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
            <div className="font-medium text-foreground">{item.name}</div>
            <div className="mt-1 text-muted-foreground">
              {t('exchangeUnitCostLabel')}: {unitCost}
            </div>
            <div className="mt-1 text-muted-foreground">
              {item.stock === -1
                ? t('unlimitedStock')
                : t('stockCount', { count: item.stock })}
            </div>
          </div>

          <FormField
            label={t('exchangeStudentLabel')}
            error={fieldErrors.student}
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

          {account ? (
            <p className="text-sm font-medium text-foreground tabular-nums">
              {t('studentAvailablePoints', { available: account.available_points })}
            </p>
          ) : null}

          <FormField
            label={t('exchangeQuantityLabel')}
            error={fieldErrors.quantity}
          >
            <InputNumber value={quantity} onChange={setQuantity} min={1} />
          </FormField>

          <p className="text-sm text-foreground tabular-nums">
            {t('exchangeTotalCostLabel')}: {requiredPoints !== null ? requiredPoints : '—'}
          </p>

          {hasInsufficientPoints && account && requiredPoints !== null ? (
            <Alert variant="warning">
              {t('insufficientPointsHint', {
                available: account.available_points,
                required: requiredPoints,
              })}
            </Alert>
          ) : null}

          {hasInsufficientStock ? (
            <Alert variant="warning">{t('insufficientStockHint')}</Alert>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  )
}

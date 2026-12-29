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
import { createPointItem, updatePointItem } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import { validateItemForm, type ItemFormErrors } from '../pointsLogic'
import type { PointItem, PointItemCreateBody } from '../types'

export interface ItemFormDialogProps {
  open: boolean
  item: PointItem | null
  isAdmin: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void | Promise<void>
}

export default function ItemFormDialog({
  open,
  item,
  isAdmin,
  onOpenChange,
  onSaved,
}: ItemFormDialogProps) {
  const { t } = useTranslation('points')
  const { t: tc } = useTranslation('common')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [itemType, setItemType] = useState('physical')
  const [pointsCost, setPointsCost] = useState<number | null>(null)
  const [stock, setStock] = useState<number | null>(-1)
  const [imageUrl, setImageUrl] = useState('')
  const [fieldErrors, setFieldErrors] = useState<ItemFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(item?.name ?? '')
    setDescription(item?.description ?? '')
    setItemType(item?.item_type ?? 'physical')
    setPointsCost(item?.points_cost ?? null)
    setStock(item?.stock ?? -1)
    setImageUrl(item?.image_url ?? '')
    setFieldErrors({})
    setSubmitError(null)
  }, [open, item])

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isAdmin) return
    const errors = validateItemForm({ name, itemType, pointsCost, stock })
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0 || pointsCost === null || stock === null) return

    const baseBody: PointItemCreateBody = {
      name: name.trim(),
      description: description.trim() === '' ? null : description.trim(),
      item_type: itemType,
      points_cost: pointsCost,
      stock,
      image_url: imageUrl.trim() === '' ? null : imageUrl.trim(),
    }

    setSubmitting(true)
    try {
      if (item) {
        await updatePointItem(item.id, { ...baseBody, is_active: item.is_active })
        toast.success(t('itemUpdatedSuccess'))
      } else {
        await createPointItem(baseBody)
        toast.success(t('itemCreatedSuccess'))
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
      title={item ? t('editItemDialogTitle') : t('createItemDialogTitle')}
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
          <Alert variant="error" data-testid="item-form-error">
            {submitError}
          </Alert>
        ) : null}

        <FormField
          label={t('itemNameLabel')}
          error={fieldErrors.name ? t(fieldErrors.name) : undefined}
        >
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>

        <FormField
          label={t('itemTypeLabel')}
          error={fieldErrors.itemType ? t(fieldErrors.itemType) : undefined}
        >
          <Select value={itemType} onChange={(event) => setItemType(event.target.value)}>
            <option value="physical">{t('itemTypePhysical')}</option>
            <option value="virtual">{t('itemTypeVirtual')}</option>
          </Select>
        </FormField>

        <FormField
          label={t('itemPointsCostLabel')}
          error={fieldErrors.pointsCost ? t(fieldErrors.pointsCost) : undefined}
        >
          <InputNumber value={pointsCost} onChange={setPointsCost} min={0} />
        </FormField>

        <FormField
          label={t('itemStockLabel')}
          error={fieldErrors.stock ? t(fieldErrors.stock) : undefined}
          hint={t('itemStockHint')}
        >
          <InputNumber value={stock} onChange={setStock} min={-1} />
        </FormField>

        <FormField label={t('itemImageUrlLabel')}>
          <Input value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} />
        </FormField>

        <FormField label={t('descriptionLabel')}>
          <Input value={description} onChange={(event) => setDescription(event.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}

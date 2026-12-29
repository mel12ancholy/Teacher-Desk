import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  Select,
  Switch,
  Textarea,
  toast,
} from '@teacher-desk/ui'
import { createNotification, updateNotification } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import {
  buildNotificationCreatePayload,
  buildNotificationUpdatePayload,
} from '../notificationsLogic'
import type { ClassItem, NotificationItem } from '../types'

export interface NotificationFormDialogProps {
  open: boolean
  notification: NotificationItem | null
  classes: readonly ClassItem[]
  isAdmin: boolean
  ownClassId: number | null
  isStaff: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void | Promise<void>
}

export default function NotificationFormDialog({
  open,
  notification,
  classes,
  isAdmin,
  ownClassId,
  isStaff,
  onOpenChange,
  onSaved,
}: NotificationFormDialogProps) {
  const { t } = useTranslation('notifications')
  const { t: tc } = useTranslation('common')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [priority, setPriority] = useState('normal')
  const [isPinned, setIsPinned] = useState(false)
  const [scopeValue, setScopeValue] = useState('')
  const [titleError, setTitleError] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle(notification?.title ?? '')
    setContent(notification?.content ?? '')
    setPriority(notification?.priority ?? 'normal')
    setIsPinned(Boolean(notification?.is_pinned))
    if (!isAdmin) {
      setScopeValue(ownClassId !== null ? String(ownClassId) : '')
    } else {
      setScopeValue(
        notification?.class_id === null || notification?.class_id === undefined
          ? ''
          : String(notification.class_id),
      )
    }
    setTitleError(false)
    setSubmitError(null)
  }, [open, notification, isAdmin, ownClassId])

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isStaff) return
    const formValues = {
      title,
      content,
      priority,
      is_pinned: isPinned,
      classId: scopeValue === '' ? null : Number(scopeValue),
    }
    const result = notification
      ? buildNotificationUpdatePayload(formValues, { isAdmin, ownClassId })
      : buildNotificationCreatePayload(formValues, { isAdmin, ownClassId })

    if (!result.ok) {
      if (result.errorKey === 'errorTitleRequired') {
        setTitleError(true)
      } else {
        setTitleError(false)
        setSubmitError(t(result.errorKey))
      }
      return
    }

    setTitleError(false)
    setSubmitting(true)
    try {
      if (notification) {
        await updateNotification(notification.id, result.body)
        toast.success(t('updateSuccess'))
      } else {
        await createNotification(
          result.body as Parameters<typeof createNotification>[0],
        )
        toast.success(t('createSuccess'))
      }
      onOpenChange(false)
      try {
        await onSaved()
      } catch {
        // Page list reload handles its own errors.
      }
    } catch (error) {
      setSubmitError(resolveErrorMessage(error, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const ownClassName =
    ownClassId !== null
      ? (classes.find((c) => c.id === ownClassId)?.name ?? String(ownClassId))
      : ''

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={notification ? t('editDialogTitle') : t('createDialogTitle')}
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
            {notification ? tc('save') : t('publishSubmitButton')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError ? (
          <Alert variant="error" data-testid="notification-form-error">
            {submitError}
          </Alert>
        ) : null}

        <FormField
          label={t('titleLabel')}
          error={titleError ? t('errorTitleRequired') : undefined}
        >
          <Input
            value={title}
            placeholder={t('titlePlaceholder')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </FormField>

        <FormField
          label={t('scopeLabel')}
          hint={
            !isAdmin
              ? ownClassId !== null
                ? t('ownClassOnlyHint')
                : t('noOwnClassHint')
              : undefined
          }
        >
          <Select
            value={scopeValue}
            disabled={!isAdmin}
            onChange={(event) => setScopeValue(event.target.value)}
          >
            {isAdmin ? (
              <option value="">{t('schoolScopeOption')}</option>
            ) : ownClassId !== null ? (
              <option value={ownClassId}>{ownClassName}</option>
            ) : null}
            {isAdmin
              ? classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))
              : null}
          </Select>
        </FormField>

        <FormField label={t('priorityLabel')}>
          <Select value={priority} onChange={(event) => setPriority(event.target.value)}>
            <option value="normal">{t('priorityNormal')}</option>
            <option value="important">{t('priorityImportant')}</option>
            <option value="urgent">{t('priorityUrgent')}</option>
          </Select>
        </FormField>

        <FormField label={t('pinnedLabel')}>
          <Switch checked={isPinned} onCheckedChange={setIsPinned} />
        </FormField>

        <FormField label={t('contentLabel')}>
          <Textarea
            value={content}
            rows={5}
            placeholder={t('contentPlaceholder')}
            onChange={(event) => setContent(event.target.value)}
          />
        </FormField>
      </div>
    </Dialog>
  )
}

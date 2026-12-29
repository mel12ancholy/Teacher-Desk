import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import {
  Alert,
  Button,
  Card,
  Dialog,
  Empty,
  FormField,
  Input,
  Label,
  RadioGroup,
  Select,
  Switch,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import {
  createClassSubject,
  deleteClassSubject,
  extractErrorDetail,
  updateClassSubject,
} from '../api'
import { ACTIVE_TEACHER_STATUS } from '../constants'
import type {
  ClassSubject,
  ClassSubjectUpdatePayload,
  SchoolClass,
  Subject,
  Teacher,
} from '../types'
import { validateClassSubjectForm } from '../validation'

interface ClassSubjectsPanelProps {
  classes: SchoolClass[]
  subjects: Subject[]
  teachers: Teacher[]
  filterClassId: number | null
  onFilterClassChange: (classId: number | null) => void
  rows: ClassSubject[]
  loading?: boolean
  onRefresh: () => Promise<void> | void
}

interface ClassSubjectFormState {
  subject_id: number | null
  teacher_id: number | null
  is_teaching: boolean
  is_score_related: boolean
}

export function ClassSubjectsPanel({
  classes,
  subjects,
  teachers,
  filterClassId,
  onFilterClassChange,
  rows,
  loading = false,
  onRefresh,
}: ClassSubjectsPanelProps) {
  const { t } = useTranslation('subjects')
  const { formatDateTime } = useFormatters()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ClassSubject | null>(null)
  const [form, setForm] = useState<ClassSubjectFormState>({
    subject_id: null,
    teacher_id: null,
    is_teaching: true,
    is_score_related: true,
  })
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [busyIds, setBusyIds] = useState<number[]>([])

  const activeTeachers = useMemo(
    () => teachers.filter((teacher) => teacher.employment_status === ACTIVE_TEACHER_STATUS),
    [teachers],
  )

  const availableSubjects = useMemo(() => {
    const configured = new Set(rows.map((row) => row.subject_id))
    const list = subjects.filter((subject) => !configured.has(subject.id))
    if (editing) {
      const current = subjects.find((subject) => subject.id === editing.subject_id)
      if (current && !list.some((s) => s.id === current.id)) {
        return [...list, current].sort((a, b) => a.id - b.id)
      }
    }
    return list
  }, [subjects, rows, editing])

  const currentClassName =
    classes.find((c) => c.id === filterClassId)?.name ?? editing?.class_name ?? '-'

  const openCreate = () => {
    setEditing(null)
    setForm({ subject_id: null, teacher_id: null, is_teaching: true, is_score_related: true })
    setDialogError(null)
    setDialogOpen(true)
  }

  const openEdit = (row: ClassSubject) => {
    setEditing(row)
    setForm({
      subject_id: row.subject_id,
      teacher_id: row.teacher_id ?? null,
      is_teaching: row.is_teaching,
      is_score_related: row.is_score_related,
    })
    setDialogError(null)
    setDialogOpen(true)
  }

  const closeDialog = () => {
    setDialogOpen(false)
    setDialogError(null)
  }

  const runRowUpdate = async (
    rowId: number,
    body: ClassSubjectUpdatePayload,
  ) => {
    setBusyIds((prev) => (prev.includes(rowId) ? prev : [...prev, rowId]))
    try {
      await updateClassSubject(rowId, body)
      setPanelError(null)
      await onRefresh()
    } catch (err) {
      setPanelError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== rowId))
    }
  }

  const handleToggleTeaching = (row: ClassSubject, next: boolean) => {
    // is_teaching=false forces backend teacher_id=null; is_score_related stays independent.
    // Turning teaching back on omits teacher_id so backend keeps current value without re-validating a stale binding.
    return runRowUpdate(
      row.id,
      next
        ? { is_teaching: true, is_score_related: row.is_score_related }
        : {
            teacher_id: null,
            is_teaching: false,
            is_score_related: row.is_score_related,
          },
    )
  }

  const handleToggleScoreRelated = (row: ClassSubject, next: boolean) => {
    // Only send is_score_related: backend validates any non-null teacher_id (which breaks resigned bindings).
    return runRowUpdate(row.id, { is_score_related: next })
  }

  const handleInlineTeacher = (row: ClassSubject, rawValue: string) => {
    if (!rawValue) {
      // Backend ignores teacher_id=null while is_teaching=true; clearing via select is unsupported.
      return
    }
    return runRowUpdate(row.id, {
      teacher_id: Number(rawValue),
      is_teaching: row.is_teaching,
      is_score_related: row.is_score_related,
    })
  }

  const handleDelete = async (row: ClassSubject) => {
    const confirmed = await confirmDialog({
      title: t('deleteClassSubjectTitle'),
      message: t('deleteClassSubjectConfirm', {
        className: currentClassName,
        subjectName: row.subject_name ?? '',
      }),
      confirmText: t('common:delete'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    try {
      await deleteClassSubject(row.id)
      setPanelError(null)
      toast.success(t('common:deleteSuccess'))
      await onRefresh()
    } catch (err) {
      setPanelError(extractErrorDetail(err, t('common:operationFailed')))
    }
  }

  const handleDialogSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Non-teaching normalizes teacher_id to null for backend (which also forces teacher_id=null on PUT/POST);
    // this avoids deadlocking on residual teacher_id while keeping validation rules consistent.
    const effectiveTeacherId = form.is_teaching ? form.teacher_id : null
    const check = validateClassSubjectForm({ ...form, teacher_id: effectiveTeacherId })
    if (!check.valid) {
      toast.warning(t(check.reason))
      return
    }
    setDialogError(null)
    setSubmitting(true)
    try {
      if (editing) {
        const body: ClassSubjectUpdatePayload = {
          is_teaching: form.is_teaching,
          is_score_related: form.is_score_related,
        }
        // Only send teacher_id when effectively changed so resigned teacher bindings do not 400.
        if (effectiveTeacherId !== (editing.teacher_id ?? null)) {
          body.teacher_id = effectiveTeacherId
        }
        await updateClassSubject(editing.id, body)
        toast.success(t('classSubjectUpdated'))
      } else {
        await createClassSubject({
          class_id: filterClassId as number,
          subject_id: form.subject_id as number,
          teacher_id: effectiveTeacherId,
          is_teaching: form.is_teaching,
          is_score_related: form.is_score_related,
        })
        toast.success(t('classSubjectCreated'))
      }
      setDialogOpen(false)
      await onRefresh()
    } catch (err) {
      setDialogError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const formatDateTimeSafe = (value?: string | null) => {
    if (!value) return '-'
    return formatDateTime(value) || '-'
  }

  return (
    <Card
      title={t('tabClassSubjects')}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <Select
              aria-label={t('classFilterLabel')}
              value={filterClassId ?? ''}
              placeholder={t('selectClass')}
              onChange={(e) =>
                onFilterClassChange(e.target.value ? Number(e.target.value) : null)
              }
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <Button
            type="button"
            disabled={!filterClassId}
            onClick={openCreate}
          >
            {t('addClassSubject')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {panelError ? <Alert variant="error">{panelError}</Alert> : null}
        {rows.length === 0 && !loading ? (
          <Empty description={t('emptyClassSubjects')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('standardSubjectLabel')}</TH>
                <TH>{t('teacherLabel')}</TH>
                <TH>{t('teacherPhoneLabel')}</TH>
                <TH>{t('isTeaching')}</TH>
                <TH>{t('isScoreRelated')}</TH>
                <TH>{t('configuredAtLabel')}</TH>
                <TH>{t('common:actions')}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((row) => {
                const subjectLabel = row.subject_name ?? ''
                const rowBusy = busyIds.includes(row.id)
                const hasActiveTeacher = activeTeachers.some((tc) => tc.id === row.teacher_id)
                return (
                  <TR key={row.id}>
                    <TD>{row.subject_name ?? '-'}</TD>
                    <TD className="min-w-36">
                      <Select
                        aria-label={t('teacherSelectLabel', { subject: subjectLabel })}
                        value={row.teacher_id ?? ''}
                        disabled={!row.is_teaching || rowBusy}
                        onChange={(e) => void handleInlineTeacher(row, e.target.value)}
                      >
                        {row.teacher_id == null ? (
                          <option value="">{t('selectActiveTeacher')}</option>
                        ) : null}
                        {activeTeachers.map((teacher) => (
                          <option key={teacher.id} value={teacher.id}>
                            {teacher.course
                              ? t('teacherWithCourse', {
                                  name: teacher.teacher_name,
                                  course: teacher.course,
                                })
                              : teacher.teacher_name}
                          </option>
                        ))}
                        {!hasActiveTeacher && row.teacher_id != null ? (
                          <option value={row.teacher_id}>
                            {row.teacher_name ?? String(row.teacher_id)}
                            {t('inactiveTeacherSuffix')}
                          </option>
                        ) : null}
                      </Select>
                    </TD>
                    <TD>{row.teacher_phone ?? '-'}</TD>
                    <TD>
                      <Switch
                        checked={row.is_teaching}
                        disabled={rowBusy}
                        aria-label={t('teachingSwitchLabel', { subject: subjectLabel })}
                        onCheckedChange={(next) => void handleToggleTeaching(row, next)}
                      />
                    </TD>
                    <TD>
                      <Switch
                        checked={row.is_score_related}
                        disabled={rowBusy}
                        aria-label={t('scoreRelatedSwitchLabel', { subject: subjectLabel })}
                        onCheckedChange={(next) => void handleToggleScoreRelated(row, next)}
                      />
                    </TD>
                    <TD>{formatDateTimeSafe(row.created_at)}</TD>
                    <TD>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(row)}
                        >
                          {t('common:edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleDelete(row)}
                        >
                          {t('common:delete')}
                        </Button>
                      </div>
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        title={editing ? t('editClassSubject') : t('addClassSubject')}
        onSubmit={(e) => void handleDialogSubmit(e)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={closeDialog}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {dialogError ? <Alert variant="error">{dialogError}</Alert> : null}
          <FormField label={t('classFilterLabel')}>
            <Input value={currentClassName} disabled readOnly />
          </FormField>
          <FormField label={t('standardSubjectLabel')}>
            <Select
              value={form.subject_id ?? ''}
              disabled={editing !== null}
              placeholder={t('selectStandardSubject')}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  subject_id: e.target.value ? Number(e.target.value) : null,
                }))
              }
            >
              {availableSubjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="space-y-1.5">
            <Label>{t('isTeaching')}</Label>
            <RadioGroup
              aria-label={t('isTeaching')}
              value={form.is_teaching ? 'true' : 'false'}
              onValueChange={(value) =>
                setForm((prev) => ({ ...prev, is_teaching: value === 'true' }))
              }
              options={[
                { value: 'true', label: t('common:yes') },
                { value: 'false', label: t('common:no') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('teacherLabel')}</Label>
            <div className="flex items-center gap-2">
              <Select
                aria-label={t('teacherLabel')}
                value={form.teacher_id ?? ''}
                disabled={!form.is_teaching}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    teacher_id: e.target.value ? Number(e.target.value) : null,
                  }))
                }
              >
                {form.is_teaching ? (
                  <option value="" disabled>
                    {t('selectActiveTeacher')}
                  </option>
                ) : (
                  <option value="">{t('selectActiveTeacher')}</option>
                )}
                {activeTeachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.course
                      ? t('teacherWithCourse', {
                          name: teacher.teacher_name,
                          course: teacher.course,
                        })
                      : teacher.teacher_name}
                  </option>
                ))}
                {editing?.teacher_id != null &&
                !activeTeachers.some((teacher) => teacher.id === editing.teacher_id) ? (
                  <option value={editing.teacher_id}>
                    {editing.teacher_name ??
                      teachers.find((teacher) => teacher.id === editing.teacher_id)?.teacher_name ??
                      String(editing.teacher_id)}
                    {t('inactiveTeacherSuffix')}
                  </option>
                ) : null}
              </Select>
              {!form.is_teaching && form.teacher_id != null ? (
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => setForm((prev) => ({ ...prev, teacher_id: null }))}
                >
                  {t('clearTeacher')}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('isScoreRelated')}</Label>
            <RadioGroup
              aria-label={t('isScoreRelated')}
              value={form.is_score_related ? 'true' : 'false'}
              onValueChange={(value) =>
                setForm((prev) => ({ ...prev, is_score_related: value === 'true' }))
              }
              options={[
                { value: 'true', label: t('common:yes') },
                { value: 'false', label: t('common:no') },
              ]}
            />
          </div>
        </div>
      </Dialog>
    </Card>
  )
}

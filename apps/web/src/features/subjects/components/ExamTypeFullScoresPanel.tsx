import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import {
  Alert,
  Button,
  Card,
  Empty,
  FormField,
  Input,
  InputNumber,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import {
  deleteExamTypeFullScore,
  extractErrorDetail,
  listExamTypeFullScores,
  upsertExamTypeFullScore,
} from '../api'
import { COMMON_EXAM_TYPES, examTypeDisplayLabel } from '../constants'
import type { ExamTypeFullScore, Subject } from '../types'

interface ExamTypeFullScoresPanelProps {
  subjects: Subject[]
  active: boolean
  isAdmin: boolean
}

interface ExamTypeFormState {
  subject_id: number | null
  exam_type: string
  custom_exam_type: string
  full_score: number | null
}

export function ExamTypeFullScoresPanel({
  subjects,
  active,
  isAdmin,
}: ExamTypeFullScoresPanelProps) {
  const { t } = useTranslation('subjects')
  const { formatNumber } = useFormatters()

  const [configs, setConfigs] = useState<ExamTypeFullScore[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [subjectFilter, setSubjectFilter] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<ExamTypeFormState>({
    subject_id: null,
    exam_type: '',
    custom_exam_type: '',
    full_score: 100,
  })

  useEffect(() => {
    setForm((prev) =>
      prev.subject_id == null && subjects.length > 0
        ? { ...prev, subject_id: subjects[0].id }
        : prev,
    )
  }, [subjects])

  const loadConfigs = useCallback(async () => {
    setLoading(true)
    try {
      const list = await listExamTypeFullScores(subjectFilter)
      setConfigs(Array.isArray(list) ? list : [])
      setError(null)
    } catch (err) {
      setConfigs([])
      setError(extractErrorDetail(err, t('listFailed')))
    } finally {
      setLoading(false)
    }
  }, [subjectFilter, t])

  useEffect(() => {
    if (!active) return
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const list = await listExamTypeFullScores(subjectFilter)
        if (cancelled) return
        setConfigs(Array.isArray(list) ? list : [])
        setError(null)
      } catch (err) {
        if (cancelled) return
        setConfigs([])
        setError(extractErrorDetail(err, t('listFailed')))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [active, subjectFilter, t])

  const handleSave = async () => {
    const examType = form.custom_exam_type.trim() || form.exam_type
    if (!form.subject_id || !examType) {
      toast.warning(t('selectSubjectAndExamType'))
      return
    }
    if (
      form.full_score == null ||
      !Number.isFinite(form.full_score) ||
      form.full_score < 1 ||
      form.full_score > 300
    ) {
      toast.warning(t('fullScoreRangeError'))
      return
    }
    setSaving(true)
    try {
      await upsertExamTypeFullScore({
        subject_id: form.subject_id,
        exam_type: examType,
        full_score: form.full_score,
      })
      toast.success(t('examTypeFullScoreSaved'))
      setForm((prev) => ({ ...prev, custom_exam_type: '' }))
      await loadConfigs()
    } catch (err) {
      setError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (row: ExamTypeFullScore) => {
    try {
      await deleteExamTypeFullScore(row.id)
      toast.success(t('examTypeFullScoreDeleted'))
      await loadConfigs()
    } catch (err) {
      setError(extractErrorDetail(err, t('common:operationFailed')))
    }
  }

  const labelExamType = (type: string) => examTypeDisplayLabel(type, (key) => t(key))

  return (
    <Card title={t('tabExamFullScore')}>
      <div className="space-y-4">
        <Alert variant="info">{t('examTypeFullScoreTip')}</Alert>
        <p className="text-xs text-muted-foreground">{t('fallbackHint')}</p>
        {error ? <Alert variant="error">{error}</Alert> : null}

        {isAdmin ? (
          <div className="grid grid-cols-1 gap-3 rounded-md border border-border p-3 md:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <FormField label={t('standardSubjectLabel')}>
              <Select
                value={form.subject_id ?? ''}
                placeholder={t('common:pleaseSelect')}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    subject_id: e.target.value ? Number(e.target.value) : null,
                  }))
                }
              >
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label={t('examTypeLabel')}>
              <Select
                value={form.exam_type}
                placeholder={t('selectOrInputExamType')}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, exam_type: e.target.value }))
                }
              >
                {COMMON_EXAM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {labelExamType(type)}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label={t('customExamTypeLabel')}
              hint={t('customExamTypePlaceholder')}
            >
              <Input
                value={form.custom_exam_type}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, custom_exam_type: e.target.value }))
                }
              />
            </FormField>
            <FormField label={t('fullScoreLabel')}>
              <InputNumber
                value={form.full_score}
                min={1}
                max={300}
                step={10}
                onChange={(value) =>
                  setForm((prev) => ({ ...prev, full_score: value }))
                }
              />
            </FormField>
            <div className="flex items-end">
              <Button type="button" loading={saving} onClick={() => void handleSave()}>
                {t('common:save')}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <FormField label={t('filterBySubject')} className="w-56">
            <Select
              value={subjectFilter ?? ''}
              placeholder={t('allSubjects')}
              onChange={(e) =>
                setSubjectFilter(e.target.value ? Number(e.target.value) : null)
              }
            >
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        {configs.length === 0 && !loading ? (
          <Empty description={t('emptyExamTypeFullScores')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('standardSubjectLabel')}</TH>
                <TH>{t('examTypeLabel')}</TH>
                <TH>{t('fullScoreLabel')}</TH>
                {isAdmin ? <TH>{t('common:actions')}</TH> : null}
              </TR>
            </THead>
            <TBody>
              {configs.map((row) => (
                <TR key={row.id}>
                  <TD>
                    {row.subject_name ??
                      subjects.find((s) => s.id === row.subject_id)?.name ??
                      '-'}
                  </TD>
                  <TD>{labelExamType(row.exam_type)}</TD>
                  <TD>
                    {formatNumber(row.full_score, undefined, { maximumFractionDigits: 2 })}
                  </TD>
                  {isAdmin ? (
                    <TD>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => void handleDelete(row)}
                      >
                        {t('common:delete')}
                      </Button>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </Card>
  )
}

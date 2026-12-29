import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Dialog, FormField, Input, Select, Textarea, toast } from '@teacher-desk/ui'
import { downloadExcel } from '@teacher-desk/shared'
import { batchCreateScores } from '../api'
import { COMMON_EXAM_TYPES, DEFAULT_EXAM_TYPE } from '../constants'
import { extractErrorDetail } from '../errorDetail'
import {
  SCORE_IMPORT_SHEET_NAME,
  buildScoreTemplateRows,
  readScoreImportFile,
  scoreImportTemplateFilename,
  type ParsedScoreRow,
} from '../excelSchema'
import {
  buildBatchImportPayload,
  examTypeDisplayLabel,
  extractBatchRowErrorIndices,
} from '../logic'
import { useScoreSubjects } from '../hooks/useScoreSubjects'
import type {
  BatchImportResponse,
  ClassItem,
  SemesterItem,
  SubjectOption,
} from '../types'

export interface ScoreBatchImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classes: ClassItem[]
  subjects: SubjectOption[]
  semesters: SemesterItem[]
  onImported: (result: BatchImportResponse) => void
}

export function ScoreBatchImportDialog({
  open,
  onOpenChange,
  classes,
  subjects,
  semesters,
  onImported,
}: ScoreBatchImportDialogProps) {
  const { t } = useTranslation('scores')
  const { ensureClassScoreSubjects } = useScoreSubjects(subjects)

  const [classId, setClassId] = useState<number | null>(null)
  const [examType, setExamType] = useState<string>(DEFAULT_EXAM_TYPE)
  const [examDate, setExamDate] = useState('')
  const [semester, setSemester] = useState('')
  const [scoreList, setScoreList] = useState<ParsedScoreRow[]>([])
  const [scoreData, setScoreData] = useState('')
  const [parseSummary, setParseSummary] = useState<string | null>(null)
  const [inlineMessage, setInlineMessage] = useState<string | null>(null)
  const [inlineVariant, setInlineVariant] = useState<'warning' | 'error'>('warning')
  const [importResult, setImportResult] = useState<BatchImportResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const parseSeqRef = useRef(0)
  const latestRef = useRef({ classes })
  latestRef.current = { classes }

  const clearParsed = () => {
    setScoreList([])
    setScoreData('')
    setParseSummary(null)
  }

  const showWarning = (message: string) => {
    setInlineVariant('warning')
    setInlineMessage(message)
    toast.warning(message)
  }

  useEffect(() => {
    if (!open) return
    setClassId(null)
    setExamType(DEFAULT_EXAM_TYPE)
    setExamDate('')
    setSemester('')
    clearParsed()
    setInlineMessage(null)
    setInlineVariant('warning')
    setImportResult(null)
    setLoading(false)
    parseSeqRef.current += 1
    if (inputRef.current) inputRef.current.value = ''
  }, [open])

  const handleClassChange = (raw: string) => {
    const nextClassId = raw ? Number(raw) : null
    setClassId(nextClassId)
    clearParsed()
    setImportResult(null)
    setInlineMessage(null)
    parseSeqRef.current += 1
    if (inputRef.current) inputRef.current.value = ''
    if (nextClassId) {
      void ensureClassScoreSubjects(nextClassId).catch((err: unknown) => {
        setInlineVariant('error')
        setInlineMessage(extractErrorDetail(err) ?? t('loadClassSubjectsFailed'))
      })
    }
  }

  const handleDownloadTemplate = async () => {
    if (!classId) {
      showWarning(t('selectClassForTemplate'))
      return
    }
    try {
      const options = await ensureClassScoreSubjects(classId)
      if (!options.length) {
        showWarning(t('noScoreSubjects'))
        return
      }
      const rows = buildScoreTemplateRows(options)
      const className =
        latestRef.current.classes.find((c) => c.id === classId)?.name || classId
      downloadExcel(
        rows,
        scoreImportTemplateFilename(className),
        SCORE_IMPORT_SHEET_NAME,
      )
    } catch (err) {
      setInlineVariant('error')
      setInlineMessage(extractErrorDetail(err) ?? t('downloadTemplateFailed'))
    }
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const seq = ++parseSeqRef.current
    clearParsed()
    setImportResult(null)

    if (!classId) {
      showWarning(t('selectClassBeforeUpload'))
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    const lower = file.name.toLowerCase()
    if (
      !lower.endsWith('.csv') &&
      !lower.endsWith('.xlsx') &&
      !lower.endsWith('.xls')
    ) {
      showWarning(t('unsupportedFileType'))
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    let options: SubjectOption[]
    try {
      options = await ensureClassScoreSubjects(classId)
    } catch (err) {
      if (seq !== parseSeqRef.current) return
      setInlineVariant('error')
      setInlineMessage(extractErrorDetail(err) ?? t('loadClassSubjectsFailed'))
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    if (seq !== parseSeqRef.current) return
    if (!options.length) {
      showWarning(t('noScoreSubjects'))
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    try {
      const parsed = await readScoreImportFile(file, options)
      if (seq !== parseSeqRef.current) return

      if (!parsed.ok) {
        const reasonKey =
          parsed.reason === 'missing_no_column'
            ? 'missingStudentNoColumn'
            : parsed.reason === 'no_matched_subjects'
              ? 'noMatchedSubjectColumns'
              : 'noDataInFile'
        showWarning(t(reasonKey))
        clearParsed()
        return
      }

      setScoreList(parsed.scoreList)
      setScoreData(parsed.previewText)
      const summary = t('parseSuccess', {
        rows: parsed.rowCount,
        subjects: parsed.matchedSubjectNames.join(t('listSeparator')),
        count: parsed.scoreList.length,
      })
      setParseSummary(summary)
      setInlineMessage(null)
      toast.success(summary)
    } catch (err) {
      if (seq !== parseSeqRef.current) return
      setInlineVariant('error')
      setInlineMessage(
        extractErrorDetail(err) ?? t('parseFailed'),
      )
    }
  }

  const handleImport = async () => {
    if (loading) return
    if (!classId) {
      showWarning(t('pleaseSelectClass'))
      return
    }
    if (!semester) {
      showWarning(t('pleaseSelectSemester'))
      return
    }
    if (!scoreList.length) {
      showWarning(t('pleaseUploadFileFirst'))
      return
    }

    const submitted = scoreList
    setLoading(true)
    setInlineMessage(null)
    setImportResult(null)
    try {
      const body = buildBatchImportPayload({
        rows: submitted,
        classId,
        semester,
        examType,
        examDate,
      })
      const result = await batchCreateScores(body)
      const errors = Array.isArray(result.errors) ? result.errors : []
      const failedCount = result.failed > 0 ? result.failed : errors.length

      if (result.failed > 0 || errors.length > 0) {
        const rowIndices = extractBatchRowErrorIndices(errors)
        setImportResult({ ...result, failed: failedCount, errors })
        onImported(result)

        if (rowIndices !== null) {
          // Pure row-level errors: keep only failed rows (n-1 relative to this submitted snapshot).
          const failedSet = new Set(
            rowIndices.filter((idx) => idx >= 0 && idx < submitted.length),
          )
          const remaining = submitted.filter((_, idx) => failedSet.has(idx))
          setScoreList(remaining)
          const summary = t('importPartialRetrySummary', {
            success: result.success,
            failed: failedCount,
          })
          setInlineVariant('warning')
          setInlineMessage(summary)
          toast.warning(t('importFailedCount', { count: failedCount }))
          return
        }

        // Non-row / batch summary / rollback errors: never trust partial success counters or auto-retry.
        clearParsed()
        if (inputRef.current) inputRef.current.value = ''
        setInlineVariant('warning')
        setInlineMessage(t('importReselectFileRequired'))
        toast.warning(t('importFailedCount', { count: failedCount }))
        return
      }

      setImportResult({ ...result, errors })
      onImported(result)
      if (result.success > 0) {
        toast.success(t('importSuccessCount', { count: result.success }))
      } else {
        toast.warning(t('importNoValidRows'))
      }
      onOpenChange(false)
    } catch (err) {
      setInlineVariant('error')
      setInlineMessage(extractErrorDetail(err) ?? t('importFailedGeneric'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('batchImportTitle')}
      className="max-w-3xl"
      footer={
        <>
          <Button type="button" variant="outline" onClick={handleDownloadTemplate}>
            {t('downloadTemplate')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button
            type="button"
            loading={loading}
            disabled={loading}
            onClick={handleImport}
          >
            {t('common:import')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="info" title={t('importInstructionsTitle')}>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t('importTip1')}</li>
            <li>{t('importTip2')}</li>
            <li>{t('importTip3')}</li>
            <li>{t('importTip4')}</li>
            <li>{t('importTip5')}</li>
            <li>{t('importTipMaterialize')}</li>
          </ol>
        </Alert>

        {inlineMessage ? (
          <Alert variant={inlineVariant}>{inlineMessage}</Alert>
        ) : null}

        {importResult && importResult.errors.length > 0 ? (
          <Alert
            variant="warning"
            title={t('importFailedCount', { count: importResult.failed })}
          >
            <ul className="list-disc space-y-1 pl-5">
              {importResult.errors.map((err, index) => (
                <li key={index}>{err}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('importSelectClassLabel')} required>
            <Select value={classId ?? ''} onChange={(e) => handleClassChange(e.target.value)}>
              <option value="">{t('selectClassPlaceholder')}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('examTypeLabel')}>
            <Select value={examType} onChange={(e) => setExamType(e.target.value)}>
              {COMMON_EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {examTypeDisplayLabel(type, t)}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('examDateLabel')}>
            <Input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
            />
          </FormField>

          <FormField label={t('importSelectSemesterLabel')} required>
            <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
              <option value="">{t('selectSemesterPlaceholder')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <FormField label={t('uploadFileLabel')} hint={t('uploadFileTip')}>
          <Input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
          />
        </FormField>

        {parseSummary ? (
          <p data-testid="parse-summary" className="text-sm text-muted-foreground">
            {parseSummary}
          </p>
        ) : null}

        {scoreData ? (
          <FormField label={t('previewLabel')}>
            <Textarea value={scoreData} readOnly rows={6} />
          </FormField>
        ) : null}
      </div>
    </Dialog>
  )
}

export default ScoreBatchImportDialog

import { useCallback, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FileUpload,
  FormField,
  Label,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import { downloadExcel, readExcelRows } from '@teacher-desk/shared'
import { batchCreateStudents } from '../api'
import {
  STUDENT_IMPORT_SHEET_NAME,
  STUDENT_IMPORT_TEMPLATE_FILENAME,
  STUDENT_IMPORT_TEMPLATE_ROWS,
  buildBatchImportPayload,
  parseExcelObjectRows,
  readCsvImportFile,
  type ParsedImportStudent,
} from '../excelSchema'
import { extractErrorDetail } from '../errorDetail'
import type { ClassItem, ImportResult } from '../types'

export interface StudentBatchImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classes: ClassItem[]
  onImported: (result: ImportResult) => void
}

export function StudentBatchImportDialog({
  open,
  onOpenChange,
  classes,
  onImported,
}: StudentBatchImportDialogProps) {
  const { t } = useTranslation('students')
  const [classId, setClassId] = useState<number | null>(null)
  const [rows, setRows] = useState<ParsedImportStudent[]>([])
  const [errorText, setErrorText] = useState<string | null>(null)
  const [warningText, setWarningText] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

  const resetForm = useCallback(() => {
    setClassId(null)
    setRows([])
    setErrorText(null)
    setWarningText(null)
    setImporting(false)
  }, [])

  useEffect(() => {
    if (open) resetForm()
  }, [open, resetForm])

  const downloadTemplate = () => {
    downloadExcel(
      STUDENT_IMPORT_TEMPLATE_ROWS,
      STUDENT_IMPORT_TEMPLATE_FILENAME,
      STUDENT_IMPORT_SHEET_NAME,
    )
  }

  const fileInputId = useId()

  const handleFileSelect = async (file: File) => {
    setErrorText(null)
    setWarningText(null)
    setRows([])
    try {
      const parsed = /\.csv$/i.test(file.name)
        ? await readCsvImportFile(file)
        : parseExcelObjectRows(await readExcelRows(file))

      if (parsed.missingHeaders.length > 0) {
        const message = t('excelMissingHeaders', {
          headers: parsed.missingHeaders.join(t('listSeparator')),
        })
        setErrorText(message)
        return
      }

      if (parsed.empty || parsed.rows.length === 0) {
        const message = t('excelNoData')
        setWarningText(message)
        toast.warning(message)
        return
      }

      setRows(parsed.rows)

      const emptyNoRows = parsed.rows.filter((item) => !item.student_no)
      if (emptyNoRows.length > 0) {
        const message = t('excelEmptyStudentNo', {
          rows: emptyNoRows.map((item) => item.row).join(t('listSeparator')),
        })
        setWarningText(message)
        toast.warning(message)
      }

      toast.success(t('excelParseSuccess', { count: parsed.rows.length }))
    } catch {
      setRows([])
      setErrorText(t('excelParseFailed'))
    }
  }

  const handleImport = async () => {
    if (importing || !classId || rows.length === 0) return
    setImporting(true)
    setErrorText(null)
    try {
      const result = await batchCreateStudents(
        buildBatchImportPayload(rows, classId),
      )
      if (result.success > 0) {
        toast.success(t('importSuccessToast', { count: result.success }))
      }
      onImported(result)
      onOpenChange(false)
    } catch (err) {
      setErrorText(extractErrorDetail(err) ?? t('batchImportFailed'))
    } finally {
      setImporting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false)
      }}
      title={t('batchImportDialogTitle')}
      className="max-w-4xl"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={downloadTemplate}
          >
            {t('downloadTemplateButton')}
          </Button>
          <Button type="button" variant="outline" onClick={resetForm}>
            {t('common:reset')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('common:cancel')}
          </Button>
          <Button
            type="button"
            loading={importing}
            disabled={!classId || rows.length === 0}
            onClick={() => {
              void handleImport()
            }}
          >
            {t('importSubmitButton', { count: rows.length })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="info" title={t('importInstructionsTitle')}>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            <li>{t('importTipTemplate')}</li>
            <li>{t('importTipFormat')}</li>
            <li>{t('importTipGender')}</li>
            <li>{t('importTipSteps')}</li>
          </ol>
        </Alert>
        <Alert variant="success">{t('excelFormatHint')}</Alert>

        <FormField label={t('importClassLabel')} required>
          <Select
            value={classId ?? ''}
            placeholder={t('importClassPlaceholder')}
            onChange={(e) =>
              setClassId(e.target.value ? Number(e.target.value) : null)
            }
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="space-y-1.5">
          <Label htmlFor={fileInputId}>{t('uploadFileLabel')}</Label>
          <FileUpload
            id={fileInputId}
            accept=".csv,.xlsx"
            buttonText={t('common:chooseFile')}
            onFileSelect={(file) => {
              void handleFileSelect(file)
            }}
          />
        </div>

        {errorText ? <Alert variant="error">{errorText}</Alert> : null}
        {warningText ? (
          <Alert variant="warning">{warningText}</Alert>
        ) : null}

        {rows.length > 0 ? (
          <div className="space-y-2">
            <div className="text-sm font-semibold">
              {t('previewCountTitle', { count: rows.length })}
            </div>
            <div className="max-h-64 overflow-y-auto rounded-md border border-border">
              <Table>
                <THead>
                  <TR>
                    <TH>{t('name')}</TH>
                    <TH>{t('studentNo')}</TH>
                    <TH>{t('gender')}</TH>
                    <TH>{t('phone')}</TH>
                    <TH>{t('parentPhone')}</TH>
                    <TH>{t('address')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((row) => (
                    <TR key={row.row}>
                      <TD>{row.name}</TD>
                      <TD>{row.student_no}</TD>
                      <TD>
                        <Badge
                          variant={
                            row.gender === 'female' ? 'destructive' : 'default'
                          }
                        >
                          {row.gender === 'female'
                            ? t('genderFemale')
                            : t('genderMale')}
                        </Badge>
                      </TD>
                      <TD>{row.phone}</TD>
                      <TD>{row.parent_phone}</TD>
                      <TD>{row.address}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}

export default StudentBatchImportDialog

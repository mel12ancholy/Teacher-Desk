import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Progress,
  Statistic,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import { downloadExcel } from '@teacher-desk/shared'
import {
  STUDENT_FAILED_EXPORT_FILENAME,
  STUDENT_FAILED_EXPORT_SHEET_NAME,
  buildFailedExportRows,
} from '../excelSchema'
import type { ImportResult } from '../types'

export interface ImportResultDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  result: ImportResult | null
}

export function ImportResultDialog({
  open,
  onOpenChange,
  result,
}: ImportResultDialogProps) {
  const { t } = useTranslation('students')
  const failedData = result?.failed_data ?? []
  const total = result?.total ?? 0
  const success = result?.success ?? 0
  const failed = result?.failed ?? 0
  const duplicate = result?.duplicate ?? 0
  const percent = total ? Math.round((success / total) * 100) : 0

  const handleExportFailed = () => {
    if (!result || !result.failed_data || result.failed_data.length === 0) {
      toast.warning(t('noFailedData'))
      return
    }
    downloadExcel(
      buildFailedExportRows(result.failed_data),
      STUDENT_FAILED_EXPORT_FILENAME,
      STUDENT_FAILED_EXPORT_SHEET_NAME,
    )
    toast.success(t('exportFailedDataSuccess'))
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false)
      }}
      onInteractOutside={(event) => {
        event.preventDefault()
      }}
      title={t('importResultTitle')}
      className="max-w-3xl"
      footer={
        <>
          {failedData.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={handleExportFailed}
            >
              {t('exportFailedDataButton')}
            </Button>
          ) : null}
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t('resultConfirmOk')}
          </Button>
        </>
      }
    >
      {result ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Statistic title={t('statTotal')} value={total} />
            <Statistic title={t('statSuccess')} value={success} />
            <Statistic title={t('statFailed')} value={failed} />
            <Statistic title={t('statDuplicate')} value={duplicate} />
          </div>

          <div className="space-y-2">
            <Progress value={percent} />
            <p className="text-sm text-muted-foreground">
              {failed === 0
                ? t('allImportSuccess')
                : t('successRateText', { rate: percent })}
            </p>
          </div>

          {failed > 0 ? (
            <Alert variant="warning">
              {t('importFailedWarning', { count: failed })}
            </Alert>
          ) : null}

          {failedData.length > 0 ? (
            <>
              <div className="max-h-72 overflow-y-auto rounded-md border border-border">
                <Table>
                  <THead>
                    <TR>
                      <TH>{t('rowNumber')}</TH>
                      <TH>{t('name')}</TH>
                      <TH>{t('studentNo')}</TH>
                      <TH>{t('failureReason')}</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {failedData.map((item) => (
                      <TR key={`row-${item.row}`}>
                        <TD>{item.row}</TD>
                        <TD>{item.name}</TD>
                        <TD>{item.student_no}</TD>
                        <TD>
                          <Badge variant="destructive">{item.error}</Badge>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>

              <Alert variant="info">{t('exportFailedHint')}</Alert>
            </>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  )
}

export default ImportResultDialog

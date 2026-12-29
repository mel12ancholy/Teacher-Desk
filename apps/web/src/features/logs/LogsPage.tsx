import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar, FileText } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  FormField,
  Input,
  Label,
  LoadingState,
  Pagination,
  Select,
  Statistic,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@teacher-desk/ui'
import { useFormatters } from '@teacher-desk/i18n'
import { buildLogQueryParams, getLogStats, listLogs, readLogErrorDetail } from './api'
import { formatLogTime } from './format'
import { ACTION_OPTIONS, TARGET_TYPE_OPTIONS, actionBadgeVariant, actionLabelKey, targetTypeLabelKey } from './labels'
import type { LogFilters, OperationLog } from './types'

export default function LogsPage() {
  const { t } = useTranslation('logs')
  const { locale, formatNumber } = useFormatters()

  const [logs, setLogs] = useState<OperationLog[]>([])
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState({ today: 0, total: 0 })

  const [filters, setFilters] = useState<LogFilters>({
    action: '',
    target_type: '',
    start_date: '',
    end_date: '',
  })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const fetchStats = async () => {
      try {
        const res = await getLogStats()
        if (!active || !res) return
        setStats({
          today: typeof res.today === 'number' ? res.today : 0,
          total: typeof res.total === 'number' ? res.total : 0,
        })
      } catch {
        // Global interceptor already surfaced the error toast once; keep zeroed stats like legacy.
      }
    }
    void fetchStats()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setErrorDetail(null)

    listLogs(buildLogQueryParams(filters, page, pageSize))
      .then((res) => {
        if (cancelled) return
        setLogs(res && Array.isArray(res.data) ? res.data : [])
        setTotal(res && typeof res.total === 'number' ? res.total : 0)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLogs([])
        setTotal(0)
        setLoadFailed(true)
        setErrorDetail(readLogErrorDetail(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filters, page, pageSize])

  const handleFilter = () => {
    // Creating a fresh object reference triggers the load effect even when page is already 1 and filters unchanged.
    setPage(1)
    setFilters((prev) => ({ ...prev }))
  }

  const handleDateChange = (field: 'start_date' | 'end_date', value: string) => {
    setPage(1)
    setFilters((prev) => ({ ...prev, [field]: value }))
  }

  const resetFilter = () => {
    setFilters({ action: '', target_type: '', start_date: '', end_date: '' })
    setPage(1)
  }

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage)
  }

  const handleSizeChange = (size: number) => {
    setPageSize(size)
    setPage(1)
  }

  return (
    <div className="space-y-4 p-4">
      <Card title={t('pageTitle')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Statistic
            title={t('todayLogs')}
            value={formatNumber(stats.today)}
            prefix={<Calendar className="h-4 w-4" aria-hidden="true" />}
          />
          <Statistic
            title={t('totalLogs')}
            value={formatNumber(stats.total)}
            prefix={<FileText className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        <div className="my-5 border-t border-border" />

        <div className="mb-5 flex flex-wrap items-end gap-4">
          <FormField label={t('actionType')} className="w-40">
            <Select
              value={filters.action}
              placeholder={t('common:all')}
              onChange={(event) => {
                const value = event.target.value
                setPage(1)
                setFilters((prev) => ({ ...prev, action: value }))
              }}
            >
              {ACTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('targetType')} className="w-40">
            <Select
              value={filters.target_type}
              placeholder={t('common:all')}
              onChange={(event) => {
                const value = event.target.value
                setPage(1)
                setFilters((prev) => ({ ...prev, target_type: value }))
              }}
            >
              {TARGET_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </Select>
          </FormField>

          <div className="space-y-1.5">
            <Label>{t('dateRange')}</Label>
            <div className="flex items-end gap-2">
              <FormField label={t('startDate')}>
                <Input
                  type="date"
                  value={filters.start_date}
                  onChange={(event) => handleDateChange('start_date', event.target.value)}
                />
              </FormField>
              <span className="pb-2 text-sm text-muted-foreground">{t('dateRangeTo')}</span>
              <FormField label={t('endDate')}>
                <Input
                  type="date"
                  value={filters.end_date}
                  onChange={(event) => handleDateChange('end_date', event.target.value)}
                />
              </FormField>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" onClick={handleFilter}>
              {t('query')}
            </Button>
            <Button type="button" variant="outline" onClick={resetFilter}>
              {t('common:reset')}
            </Button>
          </div>
        </div>

        {loadFailed ? (
          <Alert variant="error" title={t('loadLogsFailed')} className="mb-4">
            {errorDetail ?? undefined}
          </Alert>
        ) : null}

        {loading && logs.length === 0 ? (
          <LoadingState />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>ID</TH>
                <TH>{t('logTime')}</TH>
                <TH>{t('operator')}</TH>
                <TH>{t('actionType')}</TH>
                <TH>{t('targetType')}</TH>
                <TH>{t('operationDetail')}</TH>
                <TH>{t('resultColumn')}</TH>
                <TH>{t('ipAddress')}</TH>
              </TR>
            </THead>
            <TBody>
              {logs.length === 0 ? (
                <TR>
                  <TD colSpan={8}>
                    <Empty />
                  </TD>
                </TR>
              ) : (
                logs.map((row) => {
                  const actionKey = actionLabelKey(row.action)
                  const targetKey = targetTypeLabelKey(row.target_type)
                  return (
                    <TR key={row.id}>
                      <TD>{row.id}</TD>
                      <TD className="whitespace-nowrap">{formatLogTime(row.created_at, locale) || '-'}</TD>
                      <TD>
                        <Badge variant="secondary">{row.username || t('systemUser')}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={actionBadgeVariant(row.action)}>
                          {actionKey ? t(actionKey) : row.action}
                        </Badge>
                      </TD>
                      <TD>
                        <Badge variant="outline">
                          {targetKey ? t(targetKey) : row.target_type}
                        </Badge>
                      </TD>
                      <TD>
                        <div className="space-y-1">
                          {row.target_name ? <div className="font-semibold">{row.target_name}</div> : null}
                          {row.details ? (
                            <div className="text-xs text-muted-foreground">{row.details}</div>
                          ) : null}
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={row.result === 'success' ? 'success' : 'destructive'}>
                          {row.result === 'success' ? t('common:success') : t('failedResult')}
                        </Badge>
                      </TD>
                      <TD>
                        <span className="text-xs text-muted-foreground">{row.ip_address || '-'}</span>
                      </TD>
                    </TR>
                  )
                })
              )}
            </TBody>
          </Table>
        )}

        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={handlePageChange}
          onPageSizeChange={handleSizeChange}
          pageSizeOptions={[10, 20, 50, 100]}
          className="mt-5"
        />
      </Card>
    </div>
  )
}

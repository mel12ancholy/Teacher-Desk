import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Lock } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  LoadingState,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import { ROLE_LABEL_KEYS } from '@web/app/navigation'
import { batchUpdatePageAccess, getPageAccessConfigs } from './api'
import { APP_ROLES, buildBatchConfigs, buildPageAccessRows, isProtectedCheckbox, toggleRowVisibility } from './model'
import type { AppRole, PageAccessConfigItem, PageAccessRow } from './types'

export default function PageAccessPage() {
  const { t } = useTranslation('page_access')
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const [rows, setRows] = useState<PageAccessRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadConfigs = useCallback(async () => {
    setLoading(true)
    let configs: PageAccessConfigItem[] = []
    try {
      const res = await getPageAccessConfigs()
      if (Array.isArray(res)) configs = res
    } catch {
      // Global interceptor already toasted the error once; fall back to default visible rows like legacy.
    } finally {
      if (mountedRef.current) {
        setRows(buildPageAccessRows(configs))
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadConfigs()
  }, [loadConfigs])

  const handleToggle = (path: string, role: AppRole, visible: boolean) => {
    setRows((prev) => toggleRowVisibility(prev, path, role, visible))
  }

  const handleReset = () => {
    if (saving) return
    setSaveError(false)
    void loadConfigs()
  }

  const handleSave = async () => {
    if (!isAdmin || saving) return
    setSaving(true)
    setSaveError(false)
    try {
      await batchUpdatePageAccess({ configs: buildBatchConfigs(rows) })
      if (!mountedRef.current) return
      toast.success(t('saveSuccessMessage'))
      // Refresh current user's hidden_pages so sidebar and route guards reflect saved config immediately.
      await useAuthStore.getState().fetchPageAccess()
    } catch {
      // Global interceptor already toasted detail once; surface inline alert on page as well.
      if (mountedRef.current) setSaveError(true)
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  const renderRoleCell = (row: PageAccessRow, role: AppRole) => {
    if (row.adminOnly && role !== 'admin') {
      return (
        <span
          className="inline-flex items-center justify-center text-muted-foreground"
          title={t('adminOnlyTooltip')}
        >
          <Ban className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">{t('adminOnlyTooltip')}</span>
        </span>
      )
    }
    const protectedCell = isProtectedCheckbox(row.path, role)
    return (
      <div className="flex items-center justify-center gap-1.5" title={protectedCell ? t('protectedTooltip') : undefined}>
        <Checkbox
          checked={Boolean(row[role])}
          disabled={protectedCell}
          onChange={(event) => handleToggle(row.path, role, event.target.checked)}
          aria-label={t('checkboxLabel', {
            page: t(row.titleKey),
            role: t(ROLE_LABEL_KEYS[role] ?? 'layout:roleUnknown'),
          })}
        />
        {protectedCell ? <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" /> : null}
      </div>
    )
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title={t('pageTitle')}
        actions={
          <>
            <Button type="button" variant="outline" onClick={handleReset} disabled={saving || loading}>
              {t('common:reset')}
            </Button>
            {isAdmin ? (
              <Button type="button" onClick={() => void handleSave()} loading={saving}>
                {t('saveConfig')}
              </Button>
            ) : null}
          </>
        }
      />

      <Card title={t('cardTitle')}>
        <p className="mb-4 text-xs text-muted-foreground">{t('headerTip')}</p>

        {saveError ? (
          <Alert variant="error" className="mb-4">
            {t('saveFailed')}
          </Alert>
        ) : null}

        {loading && rows.length === 0 ? (
          <LoadingState />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('pageName')}</TH>
                <TH>{t('pagePath')}</TH>
                <TH>{t('common:type')}</TH>
                <TH className="text-center">{t('adminOnlyColumn')}</TH>
                {APP_ROLES.map((role) => (
                  <TH key={role} className="text-center">
                    {t(ROLE_LABEL_KEYS[role] ?? 'layout:roleUnknown')}
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.path}>
                  <TD className="font-medium">{t(row.titleKey)}</TD>
                  <TD className="text-xs text-muted-foreground">{row.path}</TD>
                  <TD>
                    <Badge variant={row.inMenu ? 'default' : 'secondary'}>
                      {row.inMenu ? t('menuPageType') : t('featurePageType')}
                    </Badge>
                  </TD>
                  <TD className="text-center">
                    {row.adminOnly ? (
                      <Badge variant="warning">{t('common:yes')}</Badge>
                    ) : (
                      <span className="text-sm text-muted-foreground">{t('common:no')}</span>
                    )}
                  </TD>
                  {APP_ROLES.map((role) => (
                    <TD key={role} className="text-center">
                      {renderRoleCell(row, role)}
                    </TD>
                  ))}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  )
}

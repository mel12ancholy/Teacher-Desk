import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { formatDateTime } from '@teacher-desk/i18n'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  FormField,
  PageHeader,
  Pagination,
  Select,
  Statistic,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Tabs,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  completePointExchange,
  getPointExchanges,
  getPointItems,
  getPointRanking,
  getPointRules,
  getPointStats,
  getStudentPointAccount,
  getStudentPointRecords,
  listClasses,
  listStudents,
  updatePointItem,
  updatePointRule,
} from './api'
import { resolveErrorMessage } from './errorDetail'
import {
  POINT_CATEGORIES,
  canUseStaffPointsActions,
  canWritePointCatalog,
  formatSignedPoints,
  getCategoryLabelKey,
  getExchangeStatusMeta,
  parseClassIdParam,
  buildPointsDisplayUrl,
} from './pointsLogic'
import type {
  ClassItem,
  PointExchangeItem,
  PointItem,
  PointRankingItem,
  PointRecordItem,
  PointRule,
  PointStats,
  StudentItem,
  StudentPointAccount,
} from './types'
import AddPointsDialog from './components/AddPointsDialog'
import ExchangeDialog from './components/ExchangeDialog'
import RuleFormDialog from './components/RuleFormDialog'
import ItemFormDialog from './components/ItemFormDialog'

type TabKey = 'ranking' | 'rules' | 'shop' | 'exchanges' | 'records'

const PAGE_SIZE = 20
const RANK_LIMIT_OPTIONS = [10, 20, 50, 100] as const
const EXCHANGE_STATUS_FILTERS = [
  { value: 'pending', labelKey: 'statusPending' },
  { value: 'completed', labelKey: 'statusCompleted' },
  { value: 'cancelled', labelKey: 'statusCancelled' },
] as const

export default function PointsPage() {
  const { t } = useTranslation('points')
  const { t: tc } = useTranslation('common')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const isAdmin = useAuthStore((s) => s.isAdmin)
  const isClassTeacher = useAuthStore((s) => s.isClassTeacher)
  const isTeacher = useAuthStore((s) => s.isTeacher)
  const isStaff = canUseStaffPointsActions({ isAdmin, isClassTeacher, isTeacher })
  const canWriteCatalog = canWritePointCatalog(isAdmin)

  const [activeTab, setActiveTab] = useState<TabKey>('ranking')
  const [classId, setClassId] = useState<number | null>(() =>
    parseClassIdParam(searchParams.get('class_id')),
  )
  const [rankLimit, setRankLimit] = useState<number>(50)

  const [stats, setStats] = useState<PointStats | null>(null)
  const [ranking, setRanking] = useState<PointRankingItem[]>([])
  const [rules, setRules] = useState<PointRule[]>([])
  const [items, setItems] = useState<PointItem[]>([])
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [students, setStudents] = useState<StudentItem[]>([])
  const [pageError, setPageError] = useState<string | null>(null)

  const [selectedRuleId, setSelectedRuleId] = useState<number | null>(null)
  const [ruleCategoryFilter, setRuleCategoryFilter] = useState('')
  const [itemTypeFilter, setItemTypeFilter] = useState('')

  const [exchanges, setExchanges] = useState<PointExchangeItem[]>([])
  const [exchangeTotal, setExchangeTotal] = useState(0)
  const [exchangePage, setExchangePage] = useState(1)
  const [exchangeStatusFilter, setExchangeStatusFilter] = useState('')
  const [exchangeItemFilter, setExchangeItemFilter] = useState('')

  const [recordsStudentId, setRecordsStudentId] = useState<number | null>(null)
  const [records, setRecords] = useState<PointRecordItem[]>([])
  const [recordsTotal, setRecordsTotal] = useState(0)
  const [recordsPage, setRecordsPage] = useState(1)
  const [account, setAccount] = useState<StudentPointAccount | null>(null)

  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [presetRule, setPresetRule] = useState<PointRule | null>(null)
  const [exchangeDialogOpen, setExchangeDialogOpen] = useState(false)
  const [activeExchangeItem, setActiveExchangeItem] = useState<PointItem | null>(null)
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<PointRule | null>(null)
  const [itemDialogOpen, setItemDialogOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<PointItem | null>(null)

  const visibleRules = ruleCategoryFilter
    ? rules.filter((r) => r.category === ruleCategoryFilter)
    : rules
  const selectedRule =
    visibleRules.find((r) => r.id === selectedRuleId) ?? visibleRules[0] ?? null

  const mountedRef = useRef(true)
  const rankSeqRef = useRef(0)
  const exchangeSeqRef = useRef(0)
  const statsSeqRef = useRef(0)
  const classIdRef = useRef<number | null>(classId)
  const rankLimitRef = useRef(rankLimit)
  const exchangeStatusRef = useRef(exchangeStatusFilter)
  const exchangePageRef = useRef(exchangePage)
  const recordsStudentIdRef = useRef<number | null>(recordsStudentId)
  const recordsPageRef = useRef(recordsPage)
  classIdRef.current = classId
  rankLimitRef.current = rankLimit
  exchangeStatusRef.current = exchangeStatusFilter
  exchangePageRef.current = exchangePage
  recordsStudentIdRef.current = recordsStudentId
  recordsPageRef.current = recordsPage

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadRanking = useCallback(
    async (cid: number | null, limit: number) => {
      const seq = ++rankSeqRef.current
      try {
        const rows = await getPointRanking({ class_id: cid, limit })
        if (seq !== rankSeqRef.current || !mountedRef.current) return
        setRanking(Array.isArray(rows) ? rows : [])
      } catch (error) {
        if (seq !== rankSeqRef.current || !mountedRef.current) return
        setPageError(resolveErrorMessage(error, t('pageLoadFailed')))
      }
    },
    [t],
  )

  const loadExchanges = useCallback(
    async (
      status: string,
      page: number,
    ): Promise<{ total: number; data: PointExchangeItem[] } | null> => {
      const seq = ++exchangeSeqRef.current
      try {
        const res = await getPointExchanges({
          status: status === '' ? null : status,
          page,
          page_size: PAGE_SIZE,
        })
        const data = Array.isArray(res?.data) ? res.data : []
        const total = typeof res?.total === 'number' ? res.total : 0
        if (seq !== exchangeSeqRef.current || !mountedRef.current) return null
        setExchanges(data)
        setExchangeTotal(total)
        return { total, data }
      } catch (error) {
        if (seq !== exchangeSeqRef.current || !mountedRef.current) return null
        setPageError(resolveErrorMessage(error, t('pageLoadFailed')))
        return null
      }
    },
    [t],
  )

  // Initial bootstrap loads only shared datasets; ranking and exchanges load via their own effects.
  useEffect(() => {
    let cancelled = false
    const initialStatsSeq = ++statsSeqRef.current
    async function bootstrap() {
      const results = await Promise.allSettled([
        getPointStats(),
        getPointRules(null),
        getPointItems(null),
        listClasses(),
        listStudents({ page_size: 1000 }),
      ])
      if (cancelled || !mountedRef.current) return
      const [statsRes, rulesRes, itemsRes, classesRes, studentsRes] = results
      if (statsRes.status === 'fulfilled' && initialStatsSeq === statsSeqRef.current) {
        setStats(statsRes.value)
      }
      if (rulesRes.status === 'fulfilled') {
        const list = Array.isArray(rulesRes.value) ? rulesRes.value : []
        setRules(list)
        setSelectedRuleId(list[0]?.id ?? null)
      }
      if (itemsRes.status === 'fulfilled') {
        setItems(Array.isArray(itemsRes.value) ? itemsRes.value : [])
      }
      if (classesRes.status === 'fulfilled') {
        setClasses(Array.isArray(classesRes.value) ? classesRes.value : [])
      }
      if (studentsRes.status === 'fulfilled') {
        setStudents(Array.isArray(studentsRes.value?.data) ? studentsRes.value.data : [])
      }
      const failed = results.find((r) => r.status === 'rejected')
      if (failed && failed.status === 'rejected') {
        setPageError(resolveErrorMessage(failed.reason, t('pageLoadFailed')))
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    void loadRanking(classId, rankLimit)
  }, [classId, rankLimit, loadRanking])

  useEffect(() => {
    void loadExchanges(exchangeStatusFilter, exchangePage)
  }, [exchangeStatusFilter, exchangePage, loadExchanges])

  useEffect(() => {
    if (activeTab !== 'records' || recordsStudentId === null) return
    let cancelled = false
    Promise.all([
      getStudentPointAccount(recordsStudentId),
      getStudentPointRecords(recordsStudentId, { page: recordsPage, page_size: PAGE_SIZE }),
    ])
      .then(([acc, rec]) => {
        if (cancelled) return
        setAccount(acc)
        setRecords(Array.isArray(rec?.data) ? rec.data : [])
        setRecordsTotal(typeof rec?.total === 'number' ? rec.total : 0)
      })
      .catch((error) => {
        if (cancelled) return
        setPageError(resolveErrorMessage(error, t('recordLoadFailed')))
      })
    return () => {
      cancelled = true
    }
  }, [activeTab, recordsStudentId, recordsPage, t])

  const refreshOverview = useCallback(async () => {
    const seq = ++statsSeqRef.current
    const [st] = await Promise.allSettled([
      getPointStats(),
      loadRanking(classIdRef.current, rankLimitRef.current),
    ])
    if (st.status === 'fulfilled' && seq === statsSeqRef.current && mountedRef.current) {
      setStats(st.value)
    }
  }, [loadRanking])

  const reloadExchangesCurrent = async () => {
    const targetPage = exchangePageRef.current
    const status = exchangeStatusRef.current
    const res = await loadExchanges(status, targetPage)
    if (
      !res ||
      !mountedRef.current ||
      exchangePageRef.current !== targetPage ||
      exchangeStatusRef.current !== status
    ) {
      return
    }
    // Converge exchangePage when total shrinks (e.g. last pending item on last page completed).
    const maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))
    if (targetPage > maxPage) {
      setExchangePage(maxPage)
    } else if (targetPage > 1 && res.data.length === 0 && res.total > 0) {
      setExchangePage(Math.max(1, targetPage - 1))
    }
  }

  const reloadRules = useCallback(async () => {
    const list = await getPointRules(null)
    if (!mountedRef.current) return
    setRules(Array.isArray(list) ? list : [])
  }, [])

  const reloadItems = useCallback(async () => {
    const list = await getPointItems(null)
    if (!mountedRef.current) return
    setItems(Array.isArray(list) ? list : [])
  }, [])

  const handlePointsSaved = async () => {
    await Promise.allSettled([refreshOverview()])
    const recordsStudentId = recordsStudentIdRef.current
    const recordsPage = recordsPageRef.current
    if (recordsStudentId !== null) {
      try {
        const [acc, rec] = await Promise.all([
          getStudentPointAccount(recordsStudentId),
          getStudentPointRecords(recordsStudentId, { page: recordsPage, page_size: PAGE_SIZE }),
        ])
        if (!mountedRef.current || recordsStudentIdRef.current !== recordsStudentId) return
        setAccount(acc)
        setRecords(Array.isArray(rec?.data) ? rec.data : [])
        setRecordsTotal(typeof rec?.total === 'number' ? rec.total : 0)
      } catch {
        // Already surfaced by global interceptor.
      }
    }
  }

  const handleExchanged = async (studentId: number) => {
    await Promise.allSettled([
      reloadItems(),
      refreshOverview(),
      reloadExchangesCurrent(),
    ])
    if (recordsStudentIdRef.current === studentId) {
      await handlePointsSaved()
    }
  }

  const handleDeactivateRule = async (rule: PointRule) => {
    if (!canWriteCatalog) return
    const ok = await confirmDialog({
      title: t('deactivateRuleConfirmTitle'),
      message: t('deactivateRuleConfirmMessage', { name: rule.name }),
      confirmText: tc('confirm'),
      cancelText: tc('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await updatePointRule(rule.id, { is_active: false })
      toast.success(t('ruleDeactivatedSuccess'))
      await reloadRules()
    } catch (error) {
      setPageError(resolveErrorMessage(error, t('saveFailed')))
    }
  }

  const handleDeactivateItem = async (item: PointItem) => {
    if (!canWriteCatalog) return
    const ok = await confirmDialog({
      title: t('deactivateItemConfirmTitle'),
      message: t('deactivateItemConfirmMessage', { name: item.name }),
      confirmText: tc('confirm'),
      cancelText: tc('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await updatePointItem(item.id, { is_active: false })
      toast.success(t('itemDeactivatedSuccess'))
      await reloadItems()
    } catch (error) {
      setPageError(resolveErrorMessage(error, t('saveFailed')))
    }
  }

  const handleCompleteExchange = async (ex: PointExchangeItem) => {
    if (!isStaff || ex.status !== 'pending') return
    try {
      await completePointExchange(ex.id)
      if (!mountedRef.current) return
      toast.success(t('completeExchangeSuccess'))
      await Promise.allSettled([reloadExchangesCurrent(), refreshOverview()])
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('completeExchangeFailed')))
    }
  }

  const visibleItems = itemTypeFilter
    ? items.filter((it) => it.item_type === itemTypeFilter)
    : items
  const visibleExchanges = exchangeItemFilter
    ? exchanges.filter((ex) => String(ex.item_id) === exchangeItemFilter)
    : exchanges

  const rankingContent =
    activeTab === 'ranking' ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <FormField label={t('classFilterLabel')} className="w-56">
            <Select
              value={classId ?? ''}
              onChange={(event) =>
                setClassId(event.target.value === '' ? null : Number(event.target.value))
              }
            >
              <option value="">{t('allClasses')}</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('rankingLimitLabel')} className="w-44">
            <Select
              value={String(rankLimit)}
              onChange={(event) => setRankLimit(Number(event.target.value))}
            >
              {RANK_LIMIT_OPTIONS.map((limit) => (
                <option key={limit} value={limit}>
                  {t('rankLimitOption', { limit })}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        {ranking.length === 0 ? (
          <Empty description={t('emptyRanking')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('rankColumn')}</TH>
                <TH>{t('studentColumn')}</TH>
                <TH>{t('classColumn')}</TH>
                <TH>{t('pointsColumn')}</TH>
                <TH>{tc('actions')}</TH>
              </TR>
            </THead>
            <TBody>
              {ranking.map((row) => (
                <TR key={row.student_id}>
                  <TD>{row.rank}</TD>
                  <TD>{row.student_name}</TD>
                  <TD>{row.class_name}</TD>
                  <TD className="font-semibold">{formatSignedPoints(row.total_points)}</TD>
                  <TD>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRecordsStudentId(row.student_id)
                        setRecordsPage(1)
                        setActiveTab('records')
                      }}
                    >
                      {t('viewRecordsButton')}
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    ) : null

  const rulesContent =
    activeTab === 'rules' ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FormField label={t('categoryFilterLabel')} className="w-56">
            <Select
              value={ruleCategoryFilter}
              onChange={(event) => setRuleCategoryFilter(event.target.value)}
            >
              <option value="">{t('allCategories')}</option>
              {POINT_CATEGORIES.map((cat) => {
                const key = getCategoryLabelKey(cat)
                return (
                  <option key={cat} value={cat}>
                    {key ? t(key) : cat}
                  </option>
                )
              })}
            </Select>
          </FormField>
          <div className="flex flex-wrap items-center gap-2">
            {isStaff ? (
              <Button
                type="button"
                disabled={!selectedRule}
                onClick={() => {
                  if (!isStaff || !selectedRule) return
                  setPresetRule(selectedRule)
                  setAddDialogOpen(true)
                }}
              >
                {t('grantPointsButton')}
              </Button>
            ) : null}
            {canWriteCatalog ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (!canWriteCatalog) return
                    setEditingRule(null)
                    setRuleDialogOpen(true)
                  }}
                >
                  {t('createRuleButton')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!selectedRule}
                  onClick={() => {
                    if (!canWriteCatalog || !selectedRule) return
                    setEditingRule(selectedRule)
                    setRuleDialogOpen(true)
                  }}
                >
                  {tc('edit')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={!selectedRule}
                  onClick={() => {
                    if (selectedRule) void handleDeactivateRule(selectedRule)
                  }}
                >
                  {t('deactivateRuleButton')}
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {visibleRules.length === 0 ? (
          <Empty description={t('emptyRules')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('ruleNameColumn')}</TH>
                <TH>{t('categoryColumn')}</TH>
                <TH>{t('pointsColumn')}</TH>
                <TH>{t('descriptionLabel')}</TH>
                <TH>{t('ruleConditionTypeLabel')}</TH>
              </TR>
            </THead>
            <TBody>
              {visibleRules.map((rule) => {
                const catKey = getCategoryLabelKey(rule.category)
                return (
                  <TR
                    key={rule.id}
                    onClick={() => setSelectedRuleId(rule.id)}
                    className={
                      rule.id === selectedRule?.id ? 'bg-muted/60 cursor-pointer' : 'cursor-pointer'
                    }
                  >
                    <TD>{rule.name}</TD>
                    <TD>{catKey ? t(catKey) : '—'}</TD>
                    <TD>{formatSignedPoints(rule.points)}</TD>
                    <TD>{rule.description ?? '—'}</TD>
                    <TD>{rule.condition_type}</TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
      </div>
    ) : null

  const shopContent =
    activeTab === 'shop' ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FormField label={t('itemTypeFilterLabel')} className="w-56">
            <Select
              value={itemTypeFilter}
              onChange={(event) => setItemTypeFilter(event.target.value)}
            >
              <option value="">{t('allItemTypes')}</option>
              <option value="physical">{t('itemTypePhysical')}</option>
              <option value="virtual">{t('itemTypeVirtual')}</option>
            </Select>
          </FormField>
          {canWriteCatalog ? (
            <Button
              type="button"
              onClick={() => {
                if (!canWriteCatalog) return
                setEditingItem(null)
                setItemDialogOpen(true)
              }}
            >
              {t('createItemButton')}
            </Button>
          ) : null}
        </div>

        {visibleItems.length === 0 ? (
          <Empty description={t('emptyItems')} />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleItems.map((item) => (
              <Card key={item.id} data-testid={`shop-item-${item.id}`} title={item.name}>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {item.item_type === 'virtual' ? t('itemTypeVirtual') : t('itemTypePhysical')}
                    </Badge>
                    {item.stock === 0 ? (
                      <Badge variant="destructive">{t('outOfStock')}</Badge>
                    ) : null}
                  </div>
                  {item.description ? (
                    <p className="text-sm text-muted-foreground">{item.description}</p>
                  ) : null}
                  <p className="text-lg font-semibold text-foreground tabular-nums">
                    {t('pointsValue', { points: item.points_cost })}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {item.stock === -1
                      ? t('unlimitedStock')
                      : t('stockCount', { count: item.stock })}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {isStaff ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          if (!isStaff) return
                          setActiveExchangeItem(item)
                          setExchangeDialogOpen(true)
                        }}
                      >
                        {t('exchangeButton')}
                      </Button>
                    ) : null}
                    {canWriteCatalog ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (!canWriteCatalog) return
                            setEditingItem(item)
                            setItemDialogOpen(true)
                          }}
                        >
                          {tc('edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleDeactivateItem(item)}
                        >
                          {t('deactivateItemButton')}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    ) : null

  const exchangesContent =
    activeTab === 'exchanges' ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <FormField label={t('exchangeStatusFilterLabel')} className="w-56">
            <Select
              value={exchangeStatusFilter}
              onChange={(event) => {
                setExchangeStatusFilter(event.target.value)
                setExchangePage(1)
              }}
            >
              <option value="">{t('allStatuses')}</option>
              {EXCHANGE_STATUS_FILTERS.map((st) => (
                <option key={st.value} value={st.value}>
                  {t(st.labelKey)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('itemNameColumn')} className="w-56">
            <Select
              value={exchangeItemFilter}
              onChange={(event) => setExchangeItemFilter(event.target.value)}
            >
              <option value="">{tc('all')}</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        {visibleExchanges.length === 0 ? (
          <Empty description={t('emptyExchanges')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('studentColumn')}</TH>
                <TH>{t('itemNameColumn')}</TH>
                <TH>{t('pointsSpentColumn')}</TH>
                <TH>{t('exchangeTimeColumn')}</TH>
                <TH>{tc('status')}</TH>
                <TH>{tc('actions')}</TH>
              </TR>
            </THead>
            <TBody>
              {visibleExchanges.map((ex) => {
                const meta = getExchangeStatusMeta(ex.status)
                return (
                  <TR key={ex.id}>
                    <TD>{ex.student_name ?? '—'}</TD>
                    <TD>{`${ex.item_name ?? ''} × ${ex.quantity}`}</TD>
                    <TD>{ex.points_spent}</TD>
                    <TD>{formatDateTime(ex.exchange_time)}</TD>
                    <TD>
                      <Badge variant={meta.variant}>{t(meta.labelKey)}</Badge>
                    </TD>
                    <TD>
                      {isStaff && ex.status === 'pending' ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleCompleteExchange(ex)}
                        >
                          {t('completeExchangeButton')}
                        </Button>
                      ) : null}
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
        <Pagination
          page={exchangePage}
          pageSize={PAGE_SIZE}
          total={exchangeTotal}
          onPageChange={(nextPage) => setExchangePage(nextPage)}
        />
      </div>
    ) : null

  const recordsContent =
    activeTab === 'records' ? (
      <div className="space-y-4">
        <FormField label={t('recordsStudentLabel')} className="max-w-md">
          <Select
            value={recordsStudentId ?? ''}
            onChange={(event) => {
              setRecordsStudentId(event.target.value === '' ? null : Number(event.target.value))
              setRecordsPage(1)
            }}
          >
            <option value="">{t('selectStudentForRecords')}</option>
            {students.map((stu) => (
              <option key={stu.id} value={stu.id}>
                {t('studentOptionLabel', {
                  name: stu.name,
                  className: stu.class_name ?? '',
                })}
              </option>
            ))}
          </Select>
        </FormField>

        {recordsStudentId === null ? (
          <Empty description={t('selectStudentForRecords')} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Statistic title={t('accountTotalPoints')} value={account?.total_points ?? 0} />
              <Statistic
                data-testid="account-available-points"
                title={t('accountAvailablePoints')}
                value={account?.available_points ?? 0}
              />
              <Statistic title={t('accountEarned')} value={account?.total_earned ?? 0} />
              <Statistic title={t('accountSpent')} value={account?.total_spent ?? 0} />
            </div>

            {records.length === 0 ? (
              <Empty description={t('emptyRecords')} />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>{t('recordTimeColumn')}</TH>
                    <TH>{t('recordPointsColumn')}</TH>
                    <TH>{t('balanceAfterColumn')}</TH>
                    <TH>{t('sourceTypeColumn')}</TH>
                    <TH>{t('descriptionLabel')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {records.map((rec) => (
                    <TR key={rec.id}>
                      <TD>{formatDateTime(rec.created_at)}</TD>
                      <TD className="font-medium">{formatSignedPoints(rec.points)}</TD>
                      <TD>{rec.balance_after}</TD>
                      <TD>{rec.source_type}</TD>
                      <TD>{rec.description ?? '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
            <Pagination
              page={recordsPage}
              pageSize={PAGE_SIZE}
              total={recordsTotal}
              onPageChange={(nextPage) => setRecordsPage(nextPage)}
            />
          </>
        )}
      </div>
    ) : null

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          <>
            {isStaff ? (
              <Button
                type="button"
                onClick={() => {
                  if (!isStaff) return
                  setPresetRule(null)
                  setAddDialogOpen(true)
                }}
              >
                {t('adjustPointsButton')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(buildPointsDisplayUrl({ classId }))}
            >
              {t('openDisplayButton')}
            </Button>
          </>
        }
      />

      {pageError ? (
        <Alert variant="error" data-testid="points-page-error">
          {pageError}
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Statistic
          data-testid="stat-total-students"
          title={t('statTotalStudents')}
          value={stats?.total_students ?? 0}
        />
        <Statistic
          data-testid="stat-active-students"
          title={t('statActiveStudents')}
          value={stats?.active_students ?? 0}
        />
        <Statistic
          data-testid="stat-distributed"
          title={t('statDistributed')}
          value={stats?.total_points_distributed ?? 0}
        />
        <Statistic
          data-testid="stat-exchanged"
          title={t('statExchanged')}
          value={stats?.total_points_exchanged ?? 0}
        />
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as TabKey)}
        items={[
          { value: 'ranking', label: t('tabRanking'), content: rankingContent },
          { value: 'rules', label: t('tabRules'), content: rulesContent },
          { value: 'shop', label: t('tabShop'), content: shopContent },
          { value: 'exchanges', label: t('tabExchanges'), content: exchangesContent },
          { value: 'records', label: t('tabRecords'), content: recordsContent },
        ]}
      />

      <AddPointsDialog
        open={addDialogOpen}
        presetRule={presetRule}
        students={students}
        rules={rules}
        isStaff={isStaff}
        onOpenChange={setAddDialogOpen}
        onSaved={handlePointsSaved}
      />

      <ExchangeDialog
        open={exchangeDialogOpen}
        item={activeExchangeItem}
        students={students}
        isStaff={isStaff}
        onOpenChange={setExchangeDialogOpen}
        onExchanged={handleExchanged}
      />

      <RuleFormDialog
        open={ruleDialogOpen}
        rule={editingRule}
        isAdmin={canWriteCatalog}
        onOpenChange={setRuleDialogOpen}
        onSaved={reloadRules}
      />

      <ItemFormDialog
        open={itemDialogOpen}
        item={editingItem}
        isAdmin={canWriteCatalog}
        onOpenChange={setItemDialogOpen}
        onSaved={reloadItems}
      />
    </div>
  )
}

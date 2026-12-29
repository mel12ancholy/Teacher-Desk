import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@web/app/authStore'
import { downloadExcel } from '@teacher-desk/shared'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  promptDialog,
  toast,
} from '@teacher-desk/ui'
import {
  batchGenerateParentCodes,
  createStudent,
  deleteStudent,
  generateParentCode,
  listClasses,
  listStudents,
  revokeParentCode,
  updateStudent,
} from './api'
import { extractErrorDetail } from './errorDetail'
import {
  STUDENT_EXPORT_SHEET_NAME,
  buildStudentExportRows,
  studentExportFilename,
} from './excelSchema'
import { readSavedSearches, writeSavedSearches } from './savedSearches'
import type {
  ClassItem,
  ImportResult,
  SavedStudentSearch,
  Student,
  StudentFilterForm,
  StudentListParams,
  StudentPayload,
} from './types'
import StudentFormDialog from './components/StudentFormDialog'
import StudentBatchEditDialog, {
  type BatchEditDoneResult,
} from './components/StudentBatchEditDialog'
import StudentBatchImportDialog from './components/StudentBatchImportDialog'
import ImportResultDialog from './components/ImportResultDialog'

const DEFAULT_FILTER: StudentFilterForm = {
  class_id: null,
  name: '',
  student_no: '',
  gender: '',
  phone: '',
}

export default function StudentsPage() {
  const { t } = useTranslation('students')
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const isClassTeacher = useAuthStore((state) => state.isClassTeacher)
  const isTeacher = useAuthStore((state) => state.isTeacher)
  const isStaff = isAdmin || isClassTeacher || isTeacher

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [students, setStudents] = useState<Student[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  const [filterForm, setFilterForm] = useState<StudentFilterForm>(DEFAULT_FILTER)
  const [appliedClassId, setAppliedClassId] = useState<number | null>(null)
  const [appliedName, setAppliedName] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false)
  const [savedSearches, setSavedSearches] = useState<SavedStudentSearch[]>(() =>
    readSavedSearches(),
  )
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const [formDialogOpen, setFormDialogOpen] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editingStudent, setEditingStudent] = useState<Student | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [resultOpen, setResultOpen] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [batchEditOpen, setBatchEditOpen] = useState(false)

  const [exportLoading, setExportLoading] = useState(false)
  const [batchCodeLoading, setBatchCodeLoading] = useState(false)
  const [generatingIds, setGeneratingIds] = useState<Set<number>>(new Set())

  const loadStudents = useCallback(
    async (params: StudentListParams) => {
      setLoading(true)
      try {
        const res = await listStudents(params)
        setStudents(res?.data ?? [])
        setTotal(res?.total ?? 0)
        setPageError(null)
      } catch (err) {
        setPageError(extractErrorDetail(err) ?? t('loadStudentsFailed'))
      } finally {
        setLoading(false)
      }
    },
    [t],
  )

  useEffect(() => {
    void loadStudents({ class_id: null, name: '', page: 1, page_size: 20 })
    void (async () => {
      try {
        const list = await listClasses()
        setClasses((Array.isArray(list) ? list : []).filter((c) => Boolean(c?.id)))
      } catch {
        // Global HTTP onError already surfaced toast; keep page usable.
      }
    })()
  }, [loadStudents])

  const reloadCurrentPage = () => {
    void loadStudents({
      class_id: appliedClassId,
      name: appliedName,
      page,
      page_size: pageSize,
    })
  }

  const selectedStudents = students.filter((s) => selectedIds.includes(s.id))
  const selectedCount = selectedStudents.length
  const allPageSelected =
    students.length > 0 && students.every((s) => selectedIds.includes(s.id))

  const activeFilterCount = [
    filterForm.class_id,
    filterForm.name,
    filterForm.student_no,
    filterForm.gender,
    filterForm.phone,
  ].filter(Boolean).length
  const hasFilterCondition = activeFilterCount > 0

  const handleToggleSelectAll = () => {
    if (allPageSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(students.map((s) => s.id))
    }
  }

  const handleToggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const handleApplyFilter = () => {
    setAppliedClassId(filterForm.class_id)
    setAppliedName(filterForm.name)
    setPage(1)
    setSelectedIds([])
    void loadStudents({
      class_id: filterForm.class_id,
      name: filterForm.name,
      page: 1,
      page_size: pageSize,
    })
  }

  const handleResetFilter = () => {
    setFilterForm({ ...DEFAULT_FILTER })
    setAppliedClassId(null)
    setAppliedName('')
    setPage(1)
    setSelectedIds([])
    void loadStudents({
      class_id: null,
      name: '',
      page: 1,
      page_size: pageSize,
    })
  }

  const handleSaveSearchCondition = async () => {
    if (!hasFilterCondition) {
      toast.warning(t('setFilterFirstWarning'))
      return
    }
    const value = await promptDialog({
      title: t('saveFilterTitle'),
      message: t('saveFilterMessage'),
      defaultValue: t('defaultSearchName', { index: savedSearches.length + 1 }),
      confirmText: t('common:save'),
      cancelText: t('common:cancel'),
    })
    if (value === null || value === undefined) return

    const next: SavedStudentSearch[] = [
      ...savedSearches,
      {
        name: value,
        filters: { ...filterForm },
        timestamp: Date.now(),
      },
    ]
    setSavedSearches(next)
    writeSavedSearches(next)
    toast.success(t('filterSaved'))
  }

  const handleLoadSearchCondition = (search: SavedStudentSearch) => {
    const nextFilters: StudentFilterForm = {
      ...DEFAULT_FILTER,
      ...search.filters,
    }
    setFilterForm(nextFilters)
    setAppliedClassId(nextFilters.class_id)
    setAppliedName(nextFilters.name)
    setPage(1)
    setSelectedIds([])
    void loadStudents({
      class_id: nextFilters.class_id,
      name: nextFilters.name,
      page: 1,
      page_size: pageSize,
    })
    toast.success(t('filterLoaded'))
  }

  const handleRemoveSearchCondition = (index: number) => {
    const next = savedSearches.filter((_, i) => i !== index)
    setSavedSearches(next)
    writeSavedSearches(next)
    toast.success(t('filterRemoved'))
  }

  const handleAdd = () => {
    setIsEdit(false)
    setEditingStudent(null)
    setFormDialogOpen(true)
  }

  const handleEdit = (row: Student) => {
    setIsEdit(true)
    setEditingStudent(row)
    setFormDialogOpen(true)
  }

  const handleSubmitForm = async (payload: StudentPayload) => {
    if (isEdit && editingStudent) {
      await updateStudent(editingStudent.id, payload)
      toast.success(t('updateSuccess'))
    } else {
      await createStudent(payload)
      toast.success(t('createSuccess'))
    }
    reloadCurrentPage()
  }

  const copyParentCode = (code: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(code).catch(() => undefined)
      }
      toast.success(t('parentCodeCopied', { code }))
    } catch {
      setPageError(t('generateCodeFailed'))
    }
  }

  const markGenerating = (id: number, active: boolean) => {
    setGeneratingIds((prev) => {
      const next = new Set(prev)
      if (active) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleGenerateParentCode = async (row: Student) => {
    markGenerating(row.id, true)
    try {
      const res = await generateParentCode(row.id)
      toast.success(t('parentCodeGenerated', { code: res.parent_code }))
      reloadCurrentPage()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('generateCodeFailed'))
    } finally {
      markGenerating(row.id, false)
    }
  }

  const handleResetParentCode = async (row: Student) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('resetCodeConfirmMessage'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
    })
    if (!confirmed) return
    markGenerating(row.id, true)
    try {
      const res = await generateParentCode(row.id)
      toast.success(t('parentCodeResetSuccess', { code: res.parent_code }))
      reloadCurrentPage()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('resetCodeFailed'))
    } finally {
      markGenerating(row.id, false)
    }
  }

  const handleRevokeParentCode = async (row: Student) => {
    const confirmed = await confirmDialog({
      title: t('revokeCodeConfirmTitle'),
      message: t('revokeCodeConfirmMessage', { name: row.name }),
      confirmText: t('revokeParentCode'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    try {
      await revokeParentCode(row.id)
      toast.success(t('parentCodeRevoked'))
      reloadCurrentPage()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('revokeCodeFailed'))
    }
  }

  const handleBatchGenerateCodes = async () => {
    if (selectedCount === 0 || batchCodeLoading) return
    setBatchCodeLoading(true)
    try {
      const ids = selectedStudents.map((s) => s.id)
      const res = await batchGenerateParentCodes(ids)
      toast.success(
        t('batchParentCodeGenerated', { count: res.generated_count }),
      )
      setSelectedIds([])
      reloadCurrentPage()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('generateCodeFailed'))
    } finally {
      setBatchCodeLoading(false)
    }
  }

  const handleDelete = async (row: Student) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteConfirmMessage'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    try {
      await deleteStudent(row.id)
      toast.success(t('deleteSuccess'))
      reloadCurrentPage()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('deleteFailed'))
    }
  }

  const handleBatchDelete = async () => {
    if (selectedCount === 0) {
      toast.warning(t('selectToDeleteFirst'))
      return
    }
    const confirmed = await confirmDialog({
      title: t('batchDeleteConfirmTitle'),
      message: t('batchDeleteConfirmMessage', { count: selectedCount }),
      confirmText: t('batchDeleteConfirmOk'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return

    setLoading(true)
    let successCount = 0
    let failCount = 0
    const errorMessages: string[] = []
    for (const student of selectedStudents) {
      try {
        await deleteStudent(student.id)
        successCount += 1
      } catch (err) {
        failCount += 1
        errorMessages.push(
          t('studentErrorItem', {
            name: student.name,
            message: extractErrorDetail(err) ?? t('unknownError'),
          }),
        )
      }
    }
    setSelectedIds([])
    setLoading(false)
    reloadCurrentPage()

    if (failCount === 0) {
      toast.success(t('batchDeleteSuccess', { count: successCount }))
    } else {
      toast.error(
        t('batchDeletePartialError', {
          successCount,
          failCount,
          reasons: errorMessages.join('; '),
        }),
      )
    }
  }

  const handleBatchEditDone = ({
    successCount,
    failCount,
    errorMessages,
  }: BatchEditDoneResult) => {
    setBatchEditOpen(false)
    setSelectedIds([])
    reloadCurrentPage()

    if (failCount === 0) {
      toast.success(t('batchEditSuccess', { count: successCount }))
    } else {
      toast.error(
        t('batchEditPartialError', {
          successCount,
          failCount,
          reasons: errorMessages.join('; '),
        }),
      )
    }
  }

  const handleImported = (result: ImportResult) => {
    setImportResult(result)
    setResultOpen(true)
    reloadCurrentPage()
  }

  const handleExportStudents = async () => {
    if (exportLoading) return
    setExportLoading(true)
    try {
      const data = await listStudents({
        class_id: appliedClassId || undefined,
        page: 1,
        page_size: 1000,
      })
      const list = data?.data ?? []
      if (list.length === 0) {
        toast.warning(t('noStudentsToExport'))
        return
      }
      downloadExcel(
        buildStudentExportRows(list),
        studentExportFilename(),
        STUDENT_EXPORT_SHEET_NAME,
      )
      toast.success(t('exportSuccess', { count: list.length }))
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('exportFailed'))
    } finally {
      setExportLoading(false)
    }
  }

  return (
    <div className="space-y-6 p-4">
      <PageHeader
        title={t('pageTitle')}
        actions={
          <>
            <Button type="button" onClick={handleAdd}>
              {t('addStudent')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setImportOpen(true)}
            >
              {t('batchImportButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={selectedCount === 0}
              onClick={() => setBatchEditOpen(true)}
            >
              {t('batchEditButton', { count: selectedCount })}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={selectedCount === 0}
              onClick={() => {
                void handleBatchDelete()
              }}
            >
              {t('batchDeleteButton', { count: selectedCount })}
            </Button>
            {isStaff ? (
              <Button
                type="button"
                variant="outline"
                loading={batchCodeLoading}
                disabled={selectedCount === 0}
                onClick={() => {
                  void handleBatchGenerateCodes()
                }}
              >
                {t('batchGenerateCodeButton')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              loading={exportLoading}
              onClick={() => {
                void handleExportStudents()
              }}
            >
              {t('exportStudentsButton')}
            </Button>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            aria-expanded={showAdvancedFilter}
            onClick={() => setShowAdvancedFilter((prev) => !prev)}
          >
            {showAdvancedFilter ? t('collapseFilter') : t('expandFilter')}
          </Button>
          {activeFilterCount > 0 ? (
            <Badge variant="default">
              {t('activeFilterCountText', { count: activeFilterCount })}
            </Badge>
          ) : null}
        </div>

        {showAdvancedFilter ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <FormField label={t('className')}>
                <Select
                  value={filterForm.class_id ?? ''}
                  placeholder={t('allClassesPlaceholder')}
                  onChange={(e) =>
                    setFilterForm((prev) => ({
                      ...prev,
                      class_id: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label={t('name')}>
                <Input
                  value={filterForm.name}
                  placeholder={t('namePlaceholder')}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </FormField>

              <FormField label={t('studentNo')}>
                <Input
                  value={filterForm.student_no}
                  placeholder={t('studentNoPlaceholder')}
                  onChange={(e) =>
                    setFilterForm((prev) => ({
                      ...prev,
                      student_no: e.target.value,
                    }))
                  }
                />
              </FormField>

              <FormField label={t('gender')}>
                <Select
                  value={filterForm.gender}
                  placeholder={t('allGenderPlaceholder')}
                  onChange={(e) =>
                    setFilterForm((prev) => ({
                      ...prev,
                      gender: e.target.value,
                    }))
                  }
                >
                  <option value="male">{t('genderMale')}</option>
                  <option value="female">{t('genderFemale')}</option>
                </Select>
              </FormField>

              <FormField label={t('phone')}>
                <Input
                  value={filterForm.phone}
                  placeholder={t('phonePlaceholder')}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, phone: e.target.value }))
                  }
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={handleApplyFilter}>
                {t('applyFilterButton')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilter}
              >
                {t('resetFilterButton')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!hasFilterCondition}
                onClick={() => {
                  void handleSaveSearchCondition()
                }}
              >
                {t('saveFilterButton')}
              </Button>
            </div>
          </div>
        ) : null}

        {savedSearches.length > 0 ? (
          <div className="mt-4 space-y-2 border-t border-border pt-4">
            <div className="text-sm font-medium text-muted-foreground">
              {t('savedSearchesTitle')}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {savedSearches.map((search, index) => {
                const label =
                  search.name ||
                  t('defaultSavedSearchLabel', { index: index + 1 })
                return (
                  <div
                    key={`${search.timestamp}-${index}`}
                    className="inline-flex items-center rounded-md border border-border bg-background"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleLoadSearchCondition(search)}
                    >
                      {label}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('removeSavedFilter', { name: label })}
                      onClick={() => handleRemoveSearchCondition(index)}
                    >
                      ×
                    </Button>
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </Card>

      {pageError ? <Alert variant="error">{pageError}</Alert> : null}

      <div className="rounded-lg border border-border bg-card">
        {loading && students.length === 0 ? <LoadingState /> : null}
        <Table>
          <THead>
            <TR>
              <TH>
                <Checkbox
                  aria-label={t('selectAllPage')}
                  checked={allPageSelected}
                  onChange={handleToggleSelectAll}
                />
              </TH>
              <TH>ID</TH>
              <TH>{t('name')}</TH>
              <TH>{t('studentNo')}</TH>
              <TH>{t('gender')}</TH>
              <TH>{t('className')}</TH>
              <TH>{t('phone')}</TH>
              <TH>{t('parentPhone')}</TH>
              <TH>{t('parentCodeColumn')}</TH>
              <TH>{t('common:actions')}</TH>
            </TR>
          </THead>
          <TBody>
            {students.map((row) => (
              <TR key={row.id}>
                <TD>
                  <Checkbox
                    aria-label={t('selectStudent', { name: row.name })}
                    checked={selectedIds.includes(row.id)}
                    onChange={() => handleToggleSelect(row.id)}
                  />
                </TD>
                <TD>{row.id}</TD>
                <TD>{row.name}</TD>
                <TD>{row.student_no}</TD>
                <TD>
                  {row.gender === 'male'
                    ? t('genderMale')
                    : row.gender === 'female'
                      ? t('genderFemale')
                      : '-'}
                </TD>
                <TD>{row.class_name || '-'}</TD>
                <TD>{row.phone || '-'}</TD>
                <TD>{row.parent_phone || '-'}</TD>
                <TD>
                  {row.parent_code ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => copyParentCode(row.parent_code as string)}
                    >
                      {row.parent_code}
                    </Button>
                  ) : (
                    <Badge variant="secondary">{t('parentCodeNotGenerated')}</Badge>
                  )}
                </TD>
                <TD>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleEdit(row)}
                    >
                      {t('common:edit')}
                    </Button>
                    {isStaff && !row.parent_code ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        loading={generatingIds.has(row.id)}
                        onClick={() => {
                          void handleGenerateParentCode(row)
                        }}
                      >
                        {t('generateParentCode')}
                      </Button>
                    ) : null}
                    {isStaff && row.parent_code ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          loading={generatingIds.has(row.id)}
                          onClick={() => {
                            void handleResetParentCode(row)
                          }}
                        >
                          {t('common:reset')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            void handleRevokeParentCode(row)
                          }}
                        >
                          {t('revokeParentCode')}
                        </Button>
                      </>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        void handleDelete(row)
                      }}
                    >
                      {t('common:delete')}
                    </Button>
                  </div>
                </TD>
              </TR>
            ))}
            {!loading && students.length === 0 ? (
              <TR>
                <TD colSpan={10} className="text-center text-muted-foreground">
                  {t('common:empty')}
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>
        <div className="p-4">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            pageSizeOptions={[10, 20, 50]}
            onPageChange={(nextPage) => {
              setSelectedIds([])
              setPage(nextPage)
              void loadStudents({
                class_id: appliedClassId,
                name: appliedName,
                page: nextPage,
                page_size: pageSize,
              })
            }}
            onPageSizeChange={(nextSize) => {
              setSelectedIds([])
              setPageSize(nextSize)
              setPage(1)
              void loadStudents({
                class_id: appliedClassId,
                name: appliedName,
                page: 1,
                page_size: nextSize,
              })
            }}
          />
        </div>
      </div>

      <StudentFormDialog
        open={formDialogOpen}
        onOpenChange={setFormDialogOpen}
        isEdit={isEdit}
        student={editingStudent}
        classes={classes}
        onSubmit={handleSubmitForm}
      />

      <StudentBatchImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        classes={classes}
        onImported={handleImported}
      />

      <ImportResultDialog
        open={resultOpen}
        onOpenChange={setResultOpen}
        result={importResult}
      />

      <StudentBatchEditDialog
        open={batchEditOpen}
        onOpenChange={setBatchEditOpen}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={handleBatchEditDone}
      />
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, PageHeader, Tabs } from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  extractErrorDetail,
  getClassSubjects,
  listClasses,
  listSubjects,
  listTeachers,
} from './api'
import type { ClassSubject, SchoolClass, Subject, Teacher } from './types'
import { writeClassSubjectsCache } from './useClassSubjects'
import { StandardSubjectsPanel } from './components/StandardSubjectsPanel'
import { ClassSubjectsPanel } from './components/ClassSubjectsPanel'
import { ExamTypeFullScoresPanel } from './components/ExamTypeFullScoresPanel'

function pickDefaultClassId(
  classes: SchoolClass[],
  ownClassId: number | string | null | undefined,
): number | null {
  if (classes.length === 0) return null
  const ownNumeric = ownClassId != null && ownClassId !== '' ? Number(ownClassId) : null
  if (ownNumeric != null && classes.some((c) => c.id === ownNumeric)) {
    return ownNumeric
  }
  return classes[0].id
}

export default function SubjectsPage() {
  const { t } = useTranslation('subjects')
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const [activeTab, setActiveTab] = useState('standard')
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [classes, setClasses] = useState<SchoolClass[]>([])
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [classSubjects, setClassSubjects] = useState<ClassSubject[]>([])
  const [filterClassId, setFilterClassId] = useState<number | null>(null)
  const [classSubjectsLoading, setClassSubjectsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.allSettled([listClasses(), listSubjects(), listTeachers()]).then((results) => {
      if (cancelled) return
      const [classesResult, subjectsResult, teachersResult] = results
      let firstError: string | null = null

      if (classesResult.status === 'fulfilled') {
        const list = Array.isArray(classesResult.value) ? classesResult.value : []
        setClasses(list)
        setFilterClassId((prev) =>
          prev ?? pickDefaultClassId(list, useAuthStore.getState().classId),
        )
      } else {
        firstError = extractErrorDetail(classesResult.reason, t('listFailed'))
      }

      if (subjectsResult.status === 'fulfilled') {
        setSubjects(Array.isArray(subjectsResult.value) ? subjectsResult.value : [])
      } else if (!firstError) {
        firstError = extractErrorDetail(subjectsResult.reason, t('listFailed'))
      }

      if (teachersResult.status === 'fulfilled') {
        setTeachers(Array.isArray(teachersResult.value) ? teachersResult.value : [])
      } else if (!firstError) {
        firstError = extractErrorDetail(teachersResult.reason, t('listFailed'))
      }

      setError(firstError)
    })
    return () => {
      cancelled = true
    }
  }, [t])

  useEffect(() => {
    if (filterClassId == null) {
      setClassSubjects([])
      return
    }
    let cancelled = false
    setClassSubjectsLoading(true)
    void (async () => {
      try {
        const rows = await getClassSubjects(filterClassId)
        if (cancelled) return
        const list = Array.isArray(rows) ? rows : []
        setClassSubjects(list)
        writeClassSubjectsCache(filterClassId, list)
      } catch (err) {
        if (cancelled) return
        setClassSubjects([])
        setError((prev) => prev ?? extractErrorDetail(err, t('listFailed')))
      } finally {
        if (!cancelled) setClassSubjectsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [filterClassId, t])

  const reloadSubjects = useCallback(async () => {
    const list = await listSubjects()
    setSubjects(Array.isArray(list) ? list : [])
  }, [])

  const reloadClassSubjects = useCallback(async () => {
    if (filterClassId == null) {
      setClassSubjects([])
      return
    }
    const list = await getClassSubjects(filterClassId)
    const rows = Array.isArray(list) ? list : []
    setClassSubjects(rows)
    writeClassSubjectsCache(filterClassId, rows)
  }, [filterClassId])

  const handleStandardChanged = useCallback(async () => {
    await Promise.allSettled([
      reloadSubjects().catch((err: unknown) => {
        setError(extractErrorDetail(err, t('listFailed')))
      }),
      reloadClassSubjects().catch((err: unknown) => {
        setError(extractErrorDetail(err, t('listFailed')))
      }),
    ])
  }, [reloadSubjects, reloadClassSubjects, t])

  const handleClassSubjectsRefresh = useCallback(async () => {
    await reloadClassSubjects()
  }, [reloadClassSubjects])

  return (
    <div className="space-y-4">
      <PageHeader title={t('pageTitle')} description={t('pageDescription')} />
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        items={[
          {
            value: 'standard',
            label: t('tabStandard'),
            content: (
              <StandardSubjectsPanel
                subjects={subjects}
                isAdmin={isAdmin}
                onChanged={handleStandardChanged}
              />
            ),
          },
          {
            value: 'class',
            label: t('tabClassSubjects'),
            content: (
              <ClassSubjectsPanel
                classes={classes}
                subjects={subjects}
                teachers={teachers}
                filterClassId={filterClassId}
                onFilterClassChange={setFilterClassId}
                rows={classSubjects}
                loading={classSubjectsLoading}
                onRefresh={handleClassSubjectsRefresh}
              />
            ),
          },
          {
            value: 'exam-full-scores',
            label: t('tabExamFullScore'),
            content: (
              <ExamTypeFullScoresPanel
                subjects={subjects}
                active={activeTab === 'exam-full-scores'}
                isAdmin={isAdmin}
              />
            ),
          },
        ]}
      />
    </div>
  )
}

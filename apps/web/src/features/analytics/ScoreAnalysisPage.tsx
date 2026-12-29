import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import {
  Alert,
  Card,
  Empty,
  LoadingState,
  PageHeader,
  Select,
  Tabs,
} from '@teacher-desk/ui'
import { listClasses, listSemesters, listStudents } from './api'
import { extractErrorDetail } from './errorDetail'
import { isValidIsoDate, parsePositiveInt, parseSelectNumber } from './logic'
import type { ClassItem, SemesterItem, StudentItem } from './types'
import { ExamReport } from './components/ExamReport'
import { StudentAnalysis } from './components/StudentAnalysis'

type TabValue = 'report' | 'student'

export default function ScoreAnalysisPage() {
  const { t } = useTranslation('analytics')
  const location = useLocation()
  const initialSearchRef = useRef(location.search)

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [semesters, setSemesters] = useState<SemesterItem[]>([])
  const [students, setStudents] = useState<StudentItem[]>([])

  const [selectedClass, setSelectedClass] = useState<number | null>(null)
  const [semester, setSemester] = useState('')
  const [activeTab, setActiveTab] = useState<TabValue>('report')

  const [inheritedExamType, setInheritedExamType] = useState('')
  const [inheritedExamDate, setInheritedExamDate] = useState('')
  const [inheritedSubjectId, setInheritedSubjectId] = useState<number | null>(null)

  const [dictReady, setDictReady] = useState(false)
  const [classesError, setClassesError] = useState<string | null>(null)
  const [semestersError, setSemestersError] = useState<string | null>(null)
  const [studentsError, setStudentsError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const query = new URLSearchParams(initialSearchRef.current)

    const classesTask = listClasses()
      .then((data) => ({ ok: true as const, list: Array.isArray(data) ? data : [] }))
      .catch((error: unknown) => ({ ok: false as const, error }))

    const semestersTask = listSemesters()
      .then((data) => ({ ok: true as const, list: Array.isArray(data) ? data : [] }))
      .catch((error: unknown) => ({ ok: false as const, error }))

    void Promise.all([classesTask, semestersTask]).then(([clsRes, semRes]) => {
      if (cancelled) return
      const clsList = clsRes.ok ? clsRes.list : []
      const semList = semRes.ok ? semRes.list : []

      setClasses(clsList)
      setSemesters(semList)
      if (!clsRes.ok) setClassesError(extractErrorDetail(clsRes.error) ?? t('loadClassesFailed'))
      if (!semRes.ok) setSemestersError(extractErrorDetail(semRes.error) ?? t('loadSemestersFailed'))

      let nextClass: number | null = null
      const rawClassId = query.get('class_id') ?? query.get('classId')
      const parsedClassId = parsePositiveInt(rawClassId)
      if (parsedClassId !== null && clsList.some((c) => c.id === parsedClassId)) {
        nextClass = parsedClassId
      }

      let nextSemester = semList[0]?.name ?? ''
      const querySemester = query.get('semester')
      if (querySemester && semList.some((s) => s.name === querySemester)) {
        nextSemester = querySemester
      }

      const nextExamType = query.get('exam_type') ?? ''
      const rawExamDate = query.get('exam_date') ?? query.get('examDate') ?? ''
      const nextExamDate = isValidIsoDate(rawExamDate) ? rawExamDate : ''
      const nextSubjectId = parsePositiveInt(query.get('subject_id') ?? query.get('subjectId'))
      const nextTab: TabValue = query.get('tab') === 'student' ? 'student' : 'report'

      setSelectedClass(nextClass)
      setSemester(nextSemester)
      setInheritedExamType(nextExamType)
      setInheritedExamDate(nextExamDate)
      setInheritedSubjectId(nextSubjectId)
      setActiveTab(nextTab)
      setDictReady(true)
    })

    return () => {
      cancelled = true
    }
    // Read URL query once on mount (matches legacy route.query initialization semantics).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let cancelled = false
    setStudentsError(null)
    if (!selectedClass) {
      setStudents([])
      return
    }

    listStudents({ class_id: selectedClass, page: 1, page_size: 1000 })
      .then((res) => {
        if (cancelled) return
        setStudents(res && Array.isArray(res.data) ? res.data : [])
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setStudents([])
        setStudentsError(extractErrorDetail(err) ?? t('loadStudentsFailed'))
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClass])

  const readyForContent = dictReady && selectedClass !== null && Boolean(semester)

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('pageTitle')}
        actions={
          <>
            <div className="w-44">
              <Select
                aria-label={t('selectClassAria')}
                placeholder={t('selectClassPlaceholder')}
                value={selectedClass ?? ''}
                onChange={(e) => setSelectedClass(parseSelectNumber(e.target.value))}
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-40">
              <Select
                aria-label={t('selectSemesterAria')}
                placeholder={t('selectSemesterPlaceholder')}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
              >
                {semesters.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </>
        }
      />

      {classesError ? <Alert variant="error">{classesError}</Alert> : null}
      {semestersError ? <Alert variant="error">{semestersError}</Alert> : null}
      {studentsError ? <Alert variant="error">{studentsError}</Alert> : null}

      {!dictReady ? <LoadingState /> : null}

      {readyForContent ? (
        <Card>
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v === 'student' ? 'student' : 'report')}
            items={[
              {
                value: 'report',
                label: t('tabReport'),
                content: (
                  <ExamReport
                    classId={selectedClass}
                    semester={semester}
                    defaultExamType={inheritedExamType}
                    defaultExamDate={inheritedExamDate}
                  />
                ),
              },
              {
                value: 'student',
                label: t('tabStudent'),
                content: (
                  <StudentAnalysis
                    students={students}
                    semester={semester}
                    classId={selectedClass}
                    defaultSubjectId={inheritedSubjectId}
                  />
                ),
              },
            ]}
          />
        </Card>
      ) : null}

      {dictReady && !readyForContent ? (
        <Card>
          <Empty description={t('selectClassAndSemesterFirst')} />
        </Card>
      ) : null}
    </div>
  )
}

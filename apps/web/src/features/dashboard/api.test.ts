import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  getClassExams,
  getConductSummary,
  getDashboardStats,
  getExamReport,
  listClasses,
  listRecentHomeworks,
  listSemesters,
} from './api'

describe('dashboard api contracts', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  beforeEach(() => {
    getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('requests semesters and classes without /api prefix', async () => {
    await listSemesters()
    expect(getSpy).toHaveBeenNthCalledWith(1, '/semesters')

    await listClasses()
    expect(getSpy).toHaveBeenNthCalledWith(2, '/classes')
  })

  it('requests dashboard stats with optional semester param', async () => {
    await getDashboardStats({ semester: '2026春季' })
    expect(getSpy).toHaveBeenNthCalledWith(1, '/dashboard/stats', {
      params: { semester: '2026春季' },
    })

    await getDashboardStats({ semester: undefined })
    expect(getSpy).toHaveBeenNthCalledWith(2, '/dashboard/stats', {
      params: { semester: undefined },
    })
  })

  it('requests class exams with optional semester and exam report with required string semester', async () => {
    await getClassExams({ class_id: 2, semester: '2026春季' })
    expect(getSpy).toHaveBeenNthCalledWith(1, '/analytics/exams', {
      params: { class_id: 2, semester: '2026春季' },
    })

    await getClassExams({ class_id: 2, semester: undefined })
    expect(getSpy).toHaveBeenNthCalledWith(2, '/analytics/exams', {
      params: { class_id: 2, semester: undefined },
    })

    await getExamReport({ class_id: 2, semester: '', exam_key: '月考|2026-12-05' })
    expect(getSpy).toHaveBeenNthCalledWith(3, '/analytics/exam-report', {
      params: { class_id: 2, semester: '', exam_key: '月考|2026-12-05' },
    })
  })

  it('requests conduct summary with numeric term_id', async () => {
    getSpy.mockResolvedValueOnce([{ student_id: 1, student_name: 'A', term_id: 9, total_score: 12 }])
    const res = await getConductSummary({ term_id: 9 })
    expect(getSpy).toHaveBeenCalledWith('/conduct/summary', { params: { term_id: 9 } })
    expect(res).toHaveLength(1)
  })

  it('requests unarchived recent homework with pagination params', async () => {
    getSpy.mockResolvedValueOnce({ total: 0, data: [] })
    const res = await listRecentHomeworks({ archived: false, page: 1, page_size: 5 })
    expect(getSpy).toHaveBeenCalledWith('/homeworks', {
      params: { archived: false, page: 1, page_size: 5 },
    })
    expect(res).toEqual({ total: 0, data: [] })
  })

  it('requests a recent homework REST path present in backend api_and_model_baseline.json', async () => {
    getSpy.mockResolvedValueOnce({ total: 0, data: [] })
    await listRecentHomeworks({ archived: false, page: 1, page_size: 5 })

    const calls = getSpy.mock.calls
    const calledUrl = String(calls[calls.length - 1]?.[0] ?? '')
    const fullPath = calledUrl.startsWith('/api') ? calledUrl : `/api${calledUrl}`

    const raw = fs.readFileSync(
      path.resolve(process.cwd(), 'tests/fixtures/api_and_model_baseline.json'),
      'utf-8',
    )
    const baseline = JSON.parse(raw) as { routes: Array<[string, string]> }
    const allApiPaths = new Set(baseline.routes.map(([, routePath]) => routePath))
    const getApiPaths = new Set(
      baseline.routes
        .filter(([method]) => method === 'GET')
        .map(([, routePath]) => routePath),
    )

    expect(fullPath.startsWith('/api/')).toBe(true)
    expect(allApiPaths.has(fullPath)).toBe(true)
    expect(getApiPaths.has(fullPath)).toBe(true)
    expect(fullPath).toBe('/api/homeworks')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  clearSeatingChart,
  getSeatingChart,
  getSeatingDates,
  listClasses,
  listStudents,
  saveSeatingChart,
} from './api'

describe('seating api.ts', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists accessible classes without /api prefix', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await listClasses()
    expect(spy).toHaveBeenCalledWith('/classes')
  })

  it('lists students with exact pagination and class_id params', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] } as never)
    await listStudents({ class_id: 4, page_size: 1000 })
    expect(spy).toHaveBeenCalledWith('/students', { params: { class_id: 4, page_size: 1000 } })
  })

  it('gets today chart without date and specific date chart with date', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue({} as never)
    await getSeatingChart(7)
    expect(spy).toHaveBeenNthCalledWith(1, '/seating', { params: { class_id: 7 } })
    await getSeatingChart(7, '2026-12-01')
    expect(spy).toHaveBeenNthCalledWith(2, '/seating', {
      params: { class_id: 7, date: '2026-12-01' },
    })
  })

  it('saves chart via POST /seating/save with unseated null coordinates preserved', async () => {
    const spy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const body = {
      class_id: 7,
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 1, student_name: 'A', seat_row: 1, seat_column: 1 },
        { student_id: 2, student_name: 'B', seat_row: null, seat_column: null },
      ],
    }
    await saveSeatingChart(body)
    expect(spy).toHaveBeenCalledWith('/seating/save', body)
  })

  it('gets history dates and clears today with class_id query', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({} as never)
    await getSeatingDates(9)
    expect(getSpy).toHaveBeenCalledWith('/seating/dates', { params: { class_id: 9 } })
    await clearSeatingChart(9)
    expect(delSpy).toHaveBeenCalledWith('/seating', { params: { class_id: 9 } })
  })
})

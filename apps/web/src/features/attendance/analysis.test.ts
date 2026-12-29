import { describe, expect, it } from 'vitest'
import { calculateAttendanceAnalysis } from './analysis'
import type { AttendanceRecord } from './types'

function rec(id: number, studentId: number, name: string | null | undefined, date: string, status: string): AttendanceRecord {
  return {
    id,
    student_id: studentId,
    class_id: 1,
    student_name: name,
    date,
    status,
  }
}

describe('calculateAttendanceAnalysis legacy metrics', () => {
  it('returns zero metrics and empty abnormal list for empty input', () => {
    expect(calculateAttendanceAnalysis([], '未知学生')).toEqual({
      attendanceRate: '0.0',
      abnormalCount: 0,
      consecutiveAbsent: 0,
      abnormalStudents: [],
    })
  })

  it('computes 1-decimal present rate, abnormal counts and sorting by absent+late desc', () => {
    const records = [
      rec(1, 1, '张三', '2026-12-01', 'present'),
      rec(2, 1, '张三', '2026-12-02', 'late'),
      rec(3, 2, '李四', '2026-12-01', 'absent'),
      rec(4, 2, '李四', '2026-12-02', 'absent'),
      rec(5, 2, '李四', '2026-12-03', 'late'),
      rec(6, 3, '王五', '2026-12-01', 'present'),
      rec(7, 4, '赵六', '2026-12-01', 'leave'),
    ]
    const result = calculateAttendanceAnalysis(records, '未知学生')
    // 2 present out of 7 records = 28.571... -> '28.6'
    expect(result.attendanceRate).toBe('28.6')
    expect(result.abnormalCount).toBe(3)
    expect(result.abnormalStudents.map((s) => s.student_name)).toEqual(['李四', '张三', '赵六'])
    expect(result.abnormalStudents[0]).toMatchObject({
      student_id: 2,
      absent_count: 2,
      late_count: 1,
      leave_count: 0,
      total: 3,
    })
    expect(result.abnormalStudents[2]).toMatchObject({
      leave_count: 1,
      absent_count: 0,
      late_count: 0,
    })
  })

  it('counts students with repeated absences within <=3 days even when other students interleave dates', () => {
    const records = [
      // Student 1: absent Dec 1 and Dec 3 (2 days apart), interleaved with students 2 and 3 on Dec 1.
      rec(1, 1, '张三', '2026-12-01T00:00:00', 'absent'),
      rec(2, 2, '李四', '2026-12-01T00:00:00', 'present'),
      rec(3, 3, '王五', '2026-12-01T00:00:00', 'present'),
      rec(4, 1, '张三', '2026-12-03T00:00:00', 'absent'),
      // Student 2: absences 4 days apart -> not counted.
      rec(5, 2, '李四', '2026-12-05T00:00:00', 'absent'),
      rec(6, 2, '李四', '2026-12-09T00:00:00', 'absent'),
      // Student 3: absent then late -> not counted.
      rec(7, 3, '王五', '2026-12-02T00:00:00', 'absent'),
      rec(8, 3, '王五', '2026-12-03T00:00:00', 'late'),
    ]
    const result = calculateAttendanceAnalysis(records, '未知学生')
    expect(result.consecutiveAbsent).toBe(1)
  })

  it('uses fallback label for missing student_name and does not crash on null dates', () => {
    const records = [
      rec(1, 9, null, '', 'absent'),
      rec(2, 9, undefined, 'invalid-date', 'absent'),
    ]
    const result = calculateAttendanceAnalysis(records, 'Unknown student')
    expect(result.abnormalStudents).toHaveLength(1)
    expect(result.abnormalStudents[0].student_name).toBe('Unknown student')
  })
})

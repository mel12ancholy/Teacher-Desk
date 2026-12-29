import { extractDateKey } from './calendar'
import type {
  AbnormalStudentStat,
  AttendanceAnalysisSummary,
  AttendanceRecord,
} from './types'

interface MutableStudentBucket extends AbnormalStudentStat {
  absentDayKeys: Set<string>
}

function dayNumberFromKey(key: string): number {
  const year = Number(key.slice(0, 4))
  const month = Number(key.slice(5, 7))
  const day = Number(key.slice(8, 10))
  return Math.round(Date.UTC(year, month - 1, day) / 86400000)
}

export function calculateAttendanceAnalysis(
  records: AttendanceRecord[],
  unknownStudentLabel: string,
): AttendanceAnalysisSummary {
  const list = records ?? []
  const total = list.length
  let presentTotal = 0
  const buckets = new Map<string, MutableStudentBucket>()

  for (const record of list) {
    if (record.status === 'present') presentTotal += 1
    const key = String(record.student_id)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        student_id: typeof record.student_id === 'number' ? record.student_id : null,
        student_name:
          typeof record.student_name === 'string' && record.student_name.trim()
            ? record.student_name.trim()
            : unknownStudentLabel,
        absent_count: 0,
        late_count: 0,
        leave_count: 0,
        present_count: 0,
        total: 0,
        absentDayKeys: new Set<string>(),
      }
      buckets.set(key, bucket)
    } else if (bucket.student_name === unknownStudentLabel && record.student_name?.trim()) {
      bucket.student_name = record.student_name.trim()
    }

    bucket.total += 1
    if (record.status === 'present') bucket.present_count += 1
    else if (record.status === 'absent') {
      bucket.absent_count += 1
      const dateKey = extractDateKey(record.date)
      if (dateKey) bucket.absentDayKeys.add(dateKey)
    } else if (record.status === 'late') bucket.late_count += 1
    else if (record.status === 'leave') bucket.leave_count += 1
  }

  const abnormal = [...buckets.values()].filter(
    (b) => b.absent_count > 0 || b.late_count > 0 || b.leave_count > 0,
  )
  abnormal.sort(
    (a, b) => (b.absent_count + b.late_count) - (a.absent_count + a.late_count),
  )

  let consecutiveAbsent = 0
  for (const bucket of buckets.values()) {
    if (bucket.absentDayKeys.size < 2) continue
    const days = [...bucket.absentDayKeys].sort().map(dayNumberFromKey).sort((a, b) => a - b)
    for (let i = 1; i < days.length; i += 1) {
      const diff = days[i] - days[i - 1]
      if (diff >= 1 && diff <= 3) {
        consecutiveAbsent += 1
        break
      }
    }
  }

  return {
    attendanceRate: total > 0 ? ((presentTotal / total) * 100).toFixed(1) : '0.0',
    abnormalCount: abnormal.length,
    consecutiveAbsent,
    abnormalStudents: abnormal.map(({ absentDayKeys: _ignored, ...stat }) => stat),
  }
}

import type {
  DragSource,
  DropTarget,
  SeatMatrixState,
  SeatedStudent,
  SeatingStudent,
  StudentRef,
} from './types'

export type { DragSource, DropTarget, SeatMatrixState, SeatedStudent, StudentRef }

export const MIN_ROWS = 4
export const MAX_ROWS = 12
export const MIN_COLUMNS = 4
export const MAX_COLUMNS = 16
export const DEFAULT_ROWS = 6
export const DEFAULT_COLUMNS = 8

export const ROW_OPTIONS: readonly number[] = Array.from(
  { length: MAX_ROWS - MIN_ROWS + 1 },
  (_, i) => MIN_ROWS + i,
)
export const COLUMN_OPTIONS: readonly number[] = Array.from(
  { length: MAX_COLUMNS - MIN_COLUMNS + 1 },
  (_, i) => MIN_COLUMNS + i,
)

export function isValidRowCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_ROWS &&
    value <= MAX_ROWS
  )
}

export function isValidColumnCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_COLUMNS &&
    value <= MAX_COLUMNS
  )
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback
  return Math.min(Math.max(value, min), max)
}

export function clampRowCount(value: unknown): number {
  return clampInteger(value, MIN_ROWS, MAX_ROWS, DEFAULT_ROWS)
}

export function clampColumnCount(value: unknown): number {
  return clampInteger(value, MIN_COLUMNS, MAX_COLUMNS, DEFAULT_COLUMNS)
}

export function isValidSeatCoord(
  row: unknown,
  col: unknown,
  rowCount: number,
  columnCount: number,
): boolean {
  return (
    typeof row === 'number' &&
    typeof col === 'number' &&
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    Number.isInteger(rowCount) &&
    Number.isInteger(columnCount) &&
    row >= 1 &&
    col >= 1 &&
    row <= rowCount &&
    col <= columnCount
  )
}

export function studentKey(student: StudentRef): string {
  if (student.student_id !== null && student.student_id !== undefined) {
    return `id:${student.student_id}`
  }
  return `name:${student.student_name.trim()}`
}

function toStudentRef(student: StudentRef): StudentRef {
  return { student_id: student.student_id ?? null, student_name: student.student_name }
}

function isRefInList(list: readonly StudentRef[], student: StudentRef): boolean {
  const key = studentKey(student)
  return list.some((item) => studentKey(item) === key)
}

export function buildSeatMatrixState(
  students: readonly SeatingStudent[],
  rowCount: number,
  columnCount: number,
): SeatMatrixState {
  const rc = clampRowCount(rowCount)
  const cc = clampColumnCount(columnCount)
  const seated: SeatedStudent[] = []
  const unseated: StudentRef[] = []
  const seenStudents = new Set<string>()
  const occupiedSeats = new Set<string>()

  for (const item of students ?? []) {
    if (!item || typeof item.student_name !== 'string') continue
    const ref = toStudentRef(item)
    const key = studentKey(ref)
    if (seenStudents.has(key)) continue
    seenStudents.add(key)

    const sr = item.seat_row
    const sc = item.seat_column
    const seatKey = `${sr}-${sc}`
    if (
      sr != null &&
      sc != null &&
      isValidSeatCoord(sr, sc, rc, cc) &&
      !occupiedSeats.has(seatKey)
    ) {
      occupiedSeats.add(seatKey)
      seated.push({ ...ref, seat_row: sr, seat_column: sc })
    } else {
      unseated.push(ref)
    }
  }

  return { rowCount: rc, columnCount: cc, seated, unseated }
}

export function buildSeatGrid(
  seated: readonly SeatedStudent[],
  rowCount: number,
  columnCount: number,
): (SeatedStudent | null)[][] {
  const safeRows = Math.max(0, Number.isInteger(rowCount) ? rowCount : 0)
  const safeCols = Math.max(0, Number.isInteger(columnCount) ? columnCount : 0)
  const grid: (SeatedStudent | null)[][] = Array.from({ length: safeRows }, () =>
    Array.from({ length: safeCols }, () => null as SeatedStudent | null),
  )
  const seenStudents = new Set<string>()

  for (const item of seated ?? []) {
    if (!item) continue
    const key = studentKey(item)
    if (seenStudents.has(key)) continue
    if (!isValidSeatCoord(item.seat_row, item.seat_column, safeRows, safeCols)) continue
    if (grid[item.seat_row - 1][item.seat_column - 1] !== null) continue
    grid[item.seat_row - 1][item.seat_column - 1] = item
    seenStudents.add(key)
  }
  return grid
}

export function seatAt(state: SeatMatrixState, row: number, col: number): SeatedStudent | null {
  if (!isValidSeatCoord(row, col, state.rowCount, state.columnCount)) return null
  return state.seated.find((s) => s.seat_row === row && s.seat_column === col) ?? null
}

export function applySeatDrop(
  state: SeatMatrixState,
  source: DragSource,
  target: DropTarget,
  options?: { readOnly?: boolean },
): SeatMatrixState {
  if (options?.readOnly) return state
  if (!state || !source || !target) return state

  if (source.from === 'unseated') {
    if (
      !Number.isInteger(source.index) ||
      source.index < 0 ||
      source.index >= state.unseated.length
    ) {
      return state
    }
    if (target.type !== 'seat') return state
    if (!isValidSeatCoord(target.row, target.col, state.rowCount, state.columnCount)) return state

    const stu = state.unseated[source.index]
    if (!stu) return state
    if (isRefInList(state.seated, stu)) return state

    const targetOccupant = seatAt(state, target.row, target.col)
    const remainingPool = state.unseated.filter((_, i) => i !== source.index)
    const nextSeatedEntry: SeatedStudent = {
      ...toStudentRef(stu),
      seat_row: target.row,
      seat_column: target.col,
    }

    if (targetOccupant) {
      return {
        ...state,
        seated: [
          ...state.seated.filter((s) => s !== targetOccupant),
          nextSeatedEntry,
        ],
        unseated: [...remainingPool, toStudentRef(targetOccupant)],
      }
    }

    return {
      ...state,
      seated: [...state.seated, nextSeatedEntry],
      unseated: remainingPool,
    }
  }

  if (source.from === 'seat') {
    if (!isValidSeatCoord(source.row, source.col, state.rowCount, state.columnCount)) {
      return state
    }
    const sourceStu = seatAt(state, source.row, source.col)
    if (!sourceStu) return state

    if (target.type === 'unseated') {
      const ref = toStudentRef(sourceStu)
      return {
        ...state,
        seated: state.seated.filter((s) => s !== sourceStu),
        unseated: isRefInList(state.unseated, ref) ? state.unseated : [...state.unseated, ref],
      }
    }

    if (!isValidSeatCoord(target.row, target.col, state.rowCount, state.columnCount)) {
      return state
    }
    if (source.row === target.row && source.col === target.col) return state

    const targetOccupant = seatAt(state, target.row, target.col)
    const nextSeated = state.seated.map((item) => {
      if (item === sourceStu) {
        return { ...item, seat_row: target.row, seat_column: target.col }
      }
      if (targetOccupant && item === targetOccupant) {
        return { ...item, seat_row: source.row, seat_column: source.col }
      }
      return item
    })

    return { ...state, seated: nextSeated }
  }

  return state
}

export function resizeSeatMatrix(
  state: SeatMatrixState,
  rowCount: number,
  columnCount: number,
): SeatMatrixState {
  if (!isValidRowCount(rowCount) || !isValidColumnCount(columnCount)) return state
  if (state.rowCount === rowCount && state.columnCount === columnCount) return state

  const keep: SeatedStudent[] = []
  const movedOut: StudentRef[] = []
  for (const s of state.seated) {
    if (
      Number.isInteger(s.seat_row) &&
      Number.isInteger(s.seat_column) &&
      s.seat_row >= 1 &&
      s.seat_column >= 1 &&
      s.seat_row <= rowCount &&
      s.seat_column <= columnCount
    ) {
      keep.push(s)
    } else {
      movedOut.push(toStudentRef(s))
    }
  }

  const nextUnseated = [...state.unseated]
  for (const ref of movedOut) {
    if (!isRefInList(nextUnseated, ref)) nextUnseated.push(ref)
  }

  return {
    rowCount,
    columnCount,
    seated: keep,
    unseated: nextUnseated,
  }
}

export interface RandomizeResult {
  ok: boolean
  reason: 'ok' | 'readOnly' | 'empty' | 'notEnoughSeats'
  state: SeatMatrixState
  totalCount: number
  seatCount: number
}

export function randomizeSeating(
  state: SeatMatrixState,
  options?: { readOnly?: boolean; random?: () => number },
): RandomizeResult {
  const all: StudentRef[] = []
  const seen = new Set<string>()
  for (const s of [...state.seated.map(toStudentRef), ...state.unseated.map(toStudentRef)]) {
    const key = studentKey(s)
    if (seen.has(key)) continue
    seen.add(key)
    all.push(s)
  }

  const totalCount = all.length
  const seatCount = state.rowCount * state.columnCount

  if (options?.readOnly) {
    return { ok: false, reason: 'readOnly', state, totalCount, seatCount }
  }
  if (totalCount === 0) {
    return { ok: false, reason: 'empty', state, totalCount, seatCount }
  }
  if (totalCount > seatCount) {
    return { ok: false, reason: 'notEnoughSeats', state, totalCount, seatCount }
  }

  const rng = options?.random ?? Math.random
  for (let i = all.length - 1; i > 0; i--) {
    const raw = rng()
    const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0
    const j = Math.floor(safe * (i + 1))
    const tmp = all[i]
    all[i] = all[j]
    all[j] = tmp
  }

  const nextSeated: SeatedStudent[] = all.map((stu, idx) => ({
    ...stu,
    seat_row: Math.floor(idx / state.columnCount) + 1,
    seat_column: (idx % state.columnCount) + 1,
  }))

  return {
    ok: true,
    reason: 'ok',
    state: { ...state, seated: nextSeated, unseated: [] },
    totalCount,
    seatCount,
  }
}

export function buildSaveStudents(state: SeatMatrixState): SeatingStudent[] {
  return [
    ...state.seated.map((s) => ({
      student_id: s.student_id,
      student_name: s.student_name,
      seat_row: s.seat_row,
      seat_column: s.seat_column,
    })),
    ...state.unseated.map((s) => ({
      student_id: s.student_id,
      student_name: s.student_name,
      seat_row: null,
      seat_column: null,
    })),
  ]
}

export function isSeatMatrixEmpty(state: SeatMatrixState): boolean {
  return state.seated.length + state.unseated.length === 0
}

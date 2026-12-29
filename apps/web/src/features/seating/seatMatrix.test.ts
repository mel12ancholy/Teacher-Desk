import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MIN_ROWS,
  COLUMN_OPTIONS,
  ROW_OPTIONS,
  applySeatDrop,
  buildSaveStudents,
  buildSeatGrid,
  buildSeatMatrixState,
  clampColumnCount,
  clampRowCount,
  isSeatMatrixEmpty,
  isValidRowCount,
  isValidColumnCount,
  isValidSeatCoord,
  randomizeSeating,
  resizeSeatMatrix,
  seatAt,
  studentKey,
} from './seatMatrix'
import type { SeatMatrixState, SeatedStudent, SeatingStudent, StudentRef } from './types'

function makeState(partial?: Partial<SeatMatrixState>): SeatMatrixState {
  return {
    rowCount: 6,
    columnCount: 8,
    seated: [
      { student_id: 1, student_name: 'S1', seat_row: 1, seat_column: 1 },
      { student_id: 2, student_name: 'S2', seat_row: 2, seat_column: 3 },
    ],
    unseated: [
      { student_id: 3, student_name: 'S3' },
      { student_id: 4, student_name: 'S4' },
    ],
    ...partial,
  }
}

function allIds(state: SeatMatrixState): (number | string)[] {
  const keys = [
    ...state.seated.map((s) => studentKey(s)),
    ...state.unseated.map((s) => studentKey(s)),
  ]
  return [...keys].sort()
}

describe('seatMatrix dimension constraints', () => {
  it('exposes brief range constants and option lists 4-12 / 4-16', () => {
    expect([MIN_ROWS, MAX_ROWS, MIN_COLUMNS, MAX_COLUMNS]).toEqual([4, 12, 4, 16])
    expect([DEFAULT_ROWS, DEFAULT_COLUMNS]).toEqual([6, 8])
    expect(ROW_OPTIONS).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(COLUMN_OPTIONS).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  })

  it('validates integer row and column ranges rejecting negatives, zero, floats and non-numbers', () => {
    for (const ok of [4, 8, 12]) expect(isValidRowCount(ok)).toBe(true)
    for (const bad of [3, 13, 0, -1, 6.5, NaN, Infinity, '6', null, undefined]) {
      expect(isValidRowCount(bad)).toBe(false)
    }
    for (const ok of [4, 10, 16]) expect(isValidColumnCount(ok)).toBe(true)
    for (const bad of [3, 17, 0, -2, 8.2, NaN, -Infinity, '8', null, undefined]) {
      expect(isValidColumnCount(bad)).toBe(false)
    }
  })

  it('clamps out-of-range integers and falls back on non-integers for import bounds', () => {
    expect(clampRowCount(1)).toBe(4)
    expect(clampRowCount(30)).toBe(12)
    expect(clampRowCount(9)).toBe(9)
    expect(clampRowCount(NaN)).toBe(DEFAULT_ROWS)
    expect(clampRowCount(6.4)).toBe(DEFAULT_ROWS)
    expect(clampRowCount('8')).toBe(DEFAULT_ROWS)
    expect(clampColumnCount(2)).toBe(4)
    expect(clampColumnCount(40)).toBe(16)
    expect(clampColumnCount(12)).toBe(12)
    expect(clampColumnCount(Number.NaN)).toBe(DEFAULT_COLUMNS)
  })

  it('validates 1-based seat coordinates', () => {
    expect(isValidSeatCoord(1, 1, 4, 4)).toBe(true)
    expect(isValidSeatCoord(4, 4, 4, 4)).toBe(true)
    for (const [r, c] of [
      [0, 1],
      [1, 0],
      [-1, 2],
      [5, 1],
      [1, 5],
      [1.5, 1],
      [1, 2.5],
      [NaN, 1],
    ]) {
      expect(isValidSeatCoord(r, c, 4, 4)).toBe(false)
    }
  })
})

describe('buildSeatMatrixState and buildSeatGrid', () => {
  it('splits backend students into seated and unseated and maps null student_id', () => {
    const apiStudents: SeatingStudent[] = [
      { student_id: 10, student_name: 'A', seat_row: 1, seat_column: 2 },
      { student_id: null, student_name: 'B', seat_row: null, seat_column: null },
      { student_id: 11, student_name: 'C', seat_row: 3, seat_column: null },
    ]
    const state = buildSeatMatrixState(apiStudents, 6, 8)
    expect(state.rowCount).toBe(6)
    expect(state.columnCount).toBe(8)
    expect(state.seated).toEqual([
      { student_id: 10, student_name: 'A', seat_row: 1, seat_column: 2 },
    ])
    expect(state.unseated).toEqual([
      { student_id: null, student_name: 'B' },
      { student_id: 11, student_name: 'C' },
    ])
  })

  it('moves out-of-bounds coordinates to unseated pool without losing students', () => {
    const apiStudents: SeatingStudent[] = [
      { student_id: 1, student_name: 'A', seat_row: 0, seat_column: 1 },
      { student_id: 2, student_name: 'B', seat_row: 2, seat_column: -1 },
      { student_id: 3, student_name: 'C', seat_row: 20, seat_column: 1 },
      { student_id: 4, student_name: 'D', seat_row: 1, seat_column: 30 },
      { student_id: 5, student_name: 'E', seat_row: 1, seat_column: 1 },
    ]
    const state = buildSeatMatrixState(apiStudents, 4, 4)
    expect(state.seated).toHaveLength(1)
    expect(state.unseated.map((s) => s.student_id).sort()).toEqual([1, 2, 3, 4])
  })

  it('guards against duplicate student IDs, duplicate unlinked names and seat collisions', () => {
    const apiStudents: SeatingStudent[] = [
      { student_id: 1, student_name: 'A', seat_row: 1, seat_column: 1 },
      { student_id: 1, student_name: 'A-copy', seat_row: 2, seat_column: 2 },
      { student_id: null, student_name: 'B', seat_row: 1, seat_column: 2 },
      { student_id: null, student_name: 'B', seat_row: null, seat_column: null },
      { student_id: 2, student_name: 'C', seat_row: 1, seat_column: 1 },
    ]
    const state = buildSeatMatrixState(apiStudents, 4, 4)
    expect(allIds(state)).toHaveLength(3)
    expect(state.seated).toEqual([
      { student_id: 1, student_name: 'A', seat_row: 1, seat_column: 1 },
      { student_id: null, student_name: 'B', seat_row: 1, seat_column: 2 },
    ])
    expect(state.unseated).toEqual([{ student_id: 2, student_name: 'C' }])
  })

  it('builds a row-major 2D grid and seatAt lookups ignoring invalid coordinates', () => {
    const seated: SeatedStudent[] = [
      { student_id: 1, student_name: 'A', seat_row: 1, seat_column: 3 },
      { student_id: 2, student_name: 'B', seat_row: 2, seat_column: 1 },
      { student_id: 3, student_name: 'Bad', seat_row: 99, seat_column: 1 },
      { student_id: 4, student_name: 'Neg', seat_row: -1, seat_column: 2 },
    ]
    const grid = buildSeatGrid(seated, 3, 4)
    expect(grid).toHaveLength(3)
    expect(grid[0]).toHaveLength(4)
    expect(grid[0][2]?.student_id).toBe(1)
    expect(grid[1][0]?.student_id).toBe(2)
    expect(grid[0].filter(Boolean)).toHaveLength(1)
    expect(seatAt(makeState(), 2, 3)?.student_name).toBe('S2')
    expect(seatAt(makeState(), 0, 1)).toBeNull()
    expect(seatAt(makeState(), 5, 5)).toBeNull()
    expect(isSeatMatrixEmpty(makeState())).toBe(false)
    expect(isSeatMatrixEmpty(makeState({ seated: [], unseated: [] }))).toBe(true)
  })
})

describe('applySeatDrop branches', () => {
  it('moves pool student to an empty seat (immutably)', () => {
    const state = makeState()
    const snapshot = structuredClone(state)
    const next = applySeatDrop(state, { from: 'unseated', index: 1 }, { type: 'seat', row: 3, col: 4 })
    expect(next).not.toBe(state)
    expect(next.unseated).toEqual([{ student_id: 3, student_name: 'S3' }])
    expect(next.seated).toContainEqual({ student_id: 4, student_name: 'S4', seat_row: 3, seat_column: 4 })
    expect(seatAt(next, 3, 4)?.student_id).toBe(4)
    expect(state).toEqual(snapshot)
  })

  it('pool student onto occupied seat replaces occupant and sends displaced student to pool', () => {
    const state = makeState()
    const next = applySeatDrop(state, { from: 'unseated', index: 0 }, { type: 'seat', row: 2, col: 3 })
    expect(next.seated).toHaveLength(2)
    expect(seatAt(next, 2, 3)?.student_id).toBe(3)
    expect(seatAt(next, 1, 1)?.student_id).toBe(1)
    expect(next.unseated).toEqual([
      { student_id: 4, student_name: 'S4' },
      { student_id: 2, student_name: 'S2' },
    ])
    expect(allIds(next)).toEqual(allIds(state))
  })

  it('moves seat student to an empty seat', () => {
    const state = makeState()
    const next = applySeatDrop(state, { from: 'seat', row: 2, col: 3 }, { type: 'seat', row: 5, col: 8 })
    expect(seatAt(next, 2, 3)).toBeNull()
    expect(seatAt(next, 5, 8)).toEqual({ student_id: 2, student_name: 'S2', seat_row: 5, seat_column: 8 })
    expect(next.unseated).toHaveLength(2)
  })

  it('swaps two occupied seats', () => {
    const state = makeState()
    const next = applySeatDrop(state, { from: 'seat', row: 1, col: 1 }, { type: 'seat', row: 2, col: 3 })
    expect(seatAt(next, 1, 1)?.student_id).toBe(2)
    expect(seatAt(next, 2, 3)?.student_id).toBe(1)
    expect(next.seated).toHaveLength(2)
    expect(next.unseated).toEqual(state.unseated)
  })

  it('moves seat student back to the unseated pool appended at the end', () => {
    const state = makeState()
    const next = applySeatDrop(state, { from: 'seat', row: 1, col: 1 }, { type: 'unseated' })
    expect(seatAt(next, 1, 1)).toBeNull()
    expect(next.seated).toHaveLength(1)
    expect(next.unseated).toEqual([
      { student_id: 3, student_name: 'S3' },
      { student_id: 4, student_name: 'S4' },
      { student_id: 1, student_name: 'S1' },
    ])
    expect('seat_row' in next.unseated[2]).toBe(false)
  })

  it('returns unchanged state for pool-to-pool and same-source-seat drops', () => {
    const state = makeState()
    expect(applySeatDrop(state, { from: 'unseated', index: 0 }, { type: 'unseated' })).toBe(state)
    expect(applySeatDrop(state, { from: 'seat', row: 2, col: 3 }, { type: 'seat', row: 2, col: 3 })).toBe(state)
  })

  it('ignores out-of-range, negative and non-integer source indices without losing students', () => {
    const state = makeState()
    const badIndices = [-1, 2, 10, 1.5, NaN, Infinity]
    for (const index of badIndices) {
      const next = applySeatDrop(state, { from: 'unseated', index }, { type: 'seat', row: 4, col: 4 })
      expect(next).toBe(state)
    }
    const badSeats = [
      [0, 1],
      [-1, 1],
      [7, 1],
      [1, 9],
      [1, -2],
      [1.5, 2],
      [NaN, 2],
      [4, 4],
    ]
    for (const [row, col] of badSeats) {
      const next = applySeatDrop(state, { from: 'seat', row, col }, { type: 'seat', row: 5, col: 5 })
      expect(next).toBe(state)
      expect(applySeatDrop(state, { from: 'seat', row, col }, { type: 'unseated' })).toBe(state)
    }
  })

  it('ignores out-of-bounds, zero, negative and non-integer target seats without losing students', () => {
    const state = makeState()
    const targets = [
      { type: 'seat' as const, row: 0, col: 1 },
      { type: 'seat' as const, row: -3, col: 2 },
      { type: 'seat' as const, row: 7, col: 2 },
      { type: 'seat' as const, row: 1, col: 0 },
      { type: 'seat' as const, row: 1, col: 9 },
      { type: 'seat' as const, row: 1.5, col: 2 },
      { type: 'seat' as const, row: 2, col: NaN },
    ]
    for (const target of targets) {
      const a = applySeatDrop(state, { from: 'unseated', index: 0 }, target)
      const b = applySeatDrop(state, { from: 'seat', row: 1, col: 1 }, target)
      expect(a).toBe(state)
      expect(b).toBe(state)
      expect(allIds(a)).toEqual(allIds(state))
      expect(allIds(b)).toEqual(allIds(state))
    }
  })

  it('prevents duplicate student placement when state was externally corrupted', () => {
    const state = makeState({
      unseated: [
        { student_id: 1, student_name: 'Duplicate-S1' },
        { student_id: 3, student_name: 'S3' },
      ],
    })
    const next = applySeatDrop(state, { from: 'unseated', index: 0 }, { type: 'seat', row: 4, col: 4 })
    expect(next).toBe(state)
  })

  it('blocks every drop branch when readOnly is true', () => {
    const state = makeState()
    expect(
      applySeatDrop(state, { from: 'unseated', index: 0 }, { type: 'seat', row: 3, col: 3 }, { readOnly: true }),
    ).toBe(state)
    expect(
      applySeatDrop(state, { from: 'seat', row: 1, col: 1 }, { type: 'seat', row: 3, col: 3 }, { readOnly: true }),
    ).toBe(state)
    expect(
      applySeatDrop(state, { from: 'seat', row: 1, col: 1 }, { type: 'unseated' }, { readOnly: true }),
    ).toBe(state)
  })
})

describe('resizeSeatMatrix', () => {
  it('keeps in-range seated students and moves overflow students to unseated on row or column shrink', () => {
    const state = makeState({
      seated: [
        { student_id: 1, student_name: 'Keep1', seat_row: 1, seat_column: 1 },
        { student_id: 2, student_name: 'RowOut', seat_row: 5, seat_column: 1 },
        { student_id: 3, student_name: 'ColOut', seat_row: 2, seat_column: 7 },
        { student_id: 4, student_name: 'BothOut', seat_row: 6, seat_column: 8 },
      ],
      unseated: [{ student_id: 5, student_name: 'AlreadyPool' }],
    })
    const shrunk = resizeSeatMatrix(state, 4, 6)
    expect(shrunk.rowCount).toBe(4)
    expect(shrunk.columnCount).toBe(6)
    expect(shrunk.seated.map((s) => s.student_id)).toEqual([1])
    expect(shrunk.unseated.map((s) => s.student_id)).toEqual([5, 2, 3, 4])
    expect(allIds(shrunk)).toEqual(allIds(state))
  })

  it('keeps coordinates unchanged when expanding and rejects invalid dimensions', () => {
    const state = makeState()
    const expanded = resizeSeatMatrix(state, 12, 16)
    expect(expanded.seated).toEqual(state.seated)
    expect(expanded.unseated).toEqual(state.unseated)
    for (const [r, c] of [
      [3, 8],
      [13, 8],
      [6, 3],
      [6, 17],
      [0, 0],
      [-4, 8],
      [6.5, 8],
      [NaN, 8],
    ]) {
      expect(resizeSeatMatrix(state, r, c)).toBe(state)
    }
  })
})

describe('randomizeSeating and buildSaveStudents', () => {
  it('shuffles all seated + unseated students via Fisher-Yates into row-major seats with no loss', () => {
    const state = makeState()
    const result = randomizeSeating(state, { random: () => 0 })
    expect(result.ok).toBe(true)
    expect(result.reason).toBe('ok')
    expect(result.state.unseated).toEqual([])
    expect(result.state.seated).toHaveLength(4)
    expect(result.totalCount).toBe(4)
    expect(result.seatCount).toBe(48)
    expect(allIds(result.state)).toEqual(allIds(state))
    // Deterministic Fisher-Yates with rng=0: [1,2,3,4] -> [2,3,4,1].
    expect(result.state.seated.map((s) => s.student_id)).toEqual([2, 3, 4, 1])
    expect(result.state.seated.map((s) => [s.seat_row, s.seat_column])).toEqual([
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
    ])
  })

  it('assigns row-major coordinates across row boundaries', () => {
    const students: StudentRef[] = Array.from({ length: 7 }, (_, i) => ({
      student_id: i + 1,
      student_name: `P${i + 1}`,
    }))
    const state = makeState({ rowCount: 4, columnCount: 4, seated: [], unseated: students })
    const result = randomizeSeating(state, { random: () => 0.999999 })
    expect(result.ok).toBe(true)
    expect(result.state.seated.map((s) => [s.seat_row, s.seat_column])).toEqual([
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 1],
      [2, 2],
      [2, 3],
    ])
    expect(result.state.seated.every((s) => s.seat_row >= 1 && s.seat_row <= 4)).toBe(true)
  })

  it('refuses when not enough seats, empty or readOnly without mutating state', () => {
    const bigPool = makeState({
      rowCount: 4,
      columnCount: 4,
      seated: [],
      unseated: Array.from({ length: 17 }, (_, i) => ({ student_id: i + 1, student_name: `U${i}` })),
    })
    const notEnough = randomizeSeating(bigPool)
    expect(notEnough.ok).toBe(false)
    expect(notEnough.reason).toBe('notEnoughSeats')
    expect(notEnough.state).toBe(bigPool)
    expect(notEnough.totalCount).toBe(17)
    expect(notEnough.seatCount).toBe(16)

    const empty = makeState({ seated: [], unseated: [] })
    expect(randomizeSeating(empty).reason).toBe('empty')

    const readOnly = randomizeSeating(makeState(), { readOnly: true })
    expect(readOnly.ok).toBe(false)
    expect(readOnly.reason).toBe('readOnly')
  })

  it('builds save payload including unseated students with null seat coordinates', () => {
    const state = makeState()
    const saved = buildSaveStudents(state)
    expect(saved).toHaveLength(4)
    expect(saved[0]).toEqual({ student_id: 1, student_name: 'S1', seat_row: 1, seat_column: 1 })
    expect(saved[2]).toEqual({ student_id: 3, student_name: 'S3', seat_row: null, seat_column: null })
    expect(saved[3]).toEqual({ student_id: 4, student_name: 'S4', seat_row: null, seat_column: null })
  })
})

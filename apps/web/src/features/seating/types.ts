export interface ClassItem {
  id: number
  name: string
  grade?: number
  student_count?: number
  created_at?: string
}

export interface StudentListItem {
  id: number
  name: string
  class_id?: number
  [key: string]: unknown
}

export interface StudentListResponse {
  total: number
  data: StudentListItem[]
}

export interface SeatingStudent {
  student_id: number | null
  student_name: string
  seat_row: number | null
  seat_column: number | null
}

export interface SeatingChartResponse {
  class_id: number
  date: string
  row_count: number
  column_count: number
  students: SeatingStudent[]
}

export interface SeatingSaveRequest {
  class_id: number
  row_count: number
  column_count: number
  students: SeatingStudent[]
}

export interface ClearSeatingResponse {
  message: string
  deleted: number
}

export interface StudentRef {
  student_id: number | null
  student_name: string
}

export interface SeatedStudent extends StudentRef {
  seat_row: number
  seat_column: number
}

export interface SeatMatrixState {
  rowCount: number
  columnCount: number
  seated: SeatedStudent[]
  unseated: StudentRef[]
}

export type DragSource =
  | { from: 'unseated'; index: number }
  | { from: 'seat'; row: number; col: number }

export type DropTarget = { type: 'seat'; row: number; col: number } | { type: 'unseated' }

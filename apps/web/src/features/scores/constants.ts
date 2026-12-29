// Protocol values stored in DB (Chinese exam_type values must match backend records verbatim).
export const DEFAULT_EXAM_TYPE = '期中考试'

export const COMMON_EXAM_TYPES = ['期中考试', '期末考试', '月考', '测验', '模拟考试'] as const

export const EXAM_TYPE_LABEL_KEYS: Record<string, string> = {
  期中考试: 'examTypeMidterm',
  期末考试: 'examTypeFinal',
  月考: 'examTypeMonthly',
  测验: 'examTypeQuiz',
  模拟考试: 'examTypeMock',
}

export const DEFAULT_FULL_SCORE = 100
export const BATCH_DELETE_CONFIRM_TOKEN = 'DELETE'
export const DEFAULT_PAGE_SIZE = 20
export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const
export const EXPORT_PAGE_SIZE = 1000
export const STUDENT_DICT_PAGE_SIZE = 1000
export const FULL_FETCH_PAGE_SIZE = 1000
export const MAX_FULL_FETCH_PAGES = 50

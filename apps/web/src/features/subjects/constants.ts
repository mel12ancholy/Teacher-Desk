export const COMMON_EXAM_TYPES = ['期中考试', '期末考试', '月考', '测验', '模拟考试'] as const

export const ACTIVE_TEACHER_STATUS = '在职'

const EXAM_TYPE_LABEL_KEYS: Record<string, string> = {
  期中考试: 'examTypeMidterm',
  期末考试: 'examTypeFinal',
  月考: 'examTypeMonthly',
  测验: 'examTypeQuiz',
  模拟考试: 'examTypeMock',
}

export function examTypeDisplayLabel(
  examType: string,
  t: (key: string) => string,
): string {
  const key = EXAM_TYPE_LABEL_KEYS[examType]
  return key ? t(key) : examType
}

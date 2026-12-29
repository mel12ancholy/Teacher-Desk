import type { BadgeVariant } from '@teacher-desk/ui'

/**
 * Backend `OperationLog.action` and `target_type` values stored by `LogService` are Chinese protocol strings.
 * Select option `value`s and query params MUST keep these exact DB values; only display labels are translated.
 */
export const ACTION_OPTIONS = [
  { value: '登录', labelKey: 'actionLogin' },
  { value: '创建', labelKey: 'actionCreate' },
  { value: '修改', labelKey: 'actionUpdate' },
  { value: '删除', labelKey: 'actionDelete' },
  { value: '导出', labelKey: 'actionExport' },
] as const

export const TARGET_TYPE_OPTIONS = [
  { value: '用户', labelKey: 'targetUser' },
  { value: '学生', labelKey: 'targetStudent' },
  { value: '成绩', labelKey: 'targetScore' },
  { value: '考勤', labelKey: 'targetAttendance' },
  { value: '班级', labelKey: 'targetClass' },
  { value: '认证', labelKey: 'targetAuth' },
] as const

export function actionLabelKey(action: string): string | undefined {
  return ACTION_OPTIONS.find((option) => option.value === action)?.labelKey
}

export function targetTypeLabelKey(targetType: string): string | undefined {
  return TARGET_TYPE_OPTIONS.find((option) => option.value === targetType)?.labelKey
}

export function actionBadgeVariant(action: string): BadgeVariant {
  switch (action) {
    case '登录':
      return 'success'
    case '创建':
      return 'default'
    case '修改':
      return 'warning'
    case '删除':
      return 'destructive'
    case '导出':
      return 'outline'
    default:
      return 'secondary'
  }
}

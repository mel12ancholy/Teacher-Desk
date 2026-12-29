import type { BadgeVariant } from '@teacher-desk/ui'
import type { ExchangeStatusMeta, PointAddRequest, PointExchangeRequest } from './types'

export const POINT_CATEGORIES = ['attendance', 'score', 'behavior', 'homework', 'competition'] as const

export const CATEGORY_LABEL_KEYS: Record<string, string> = {
  attendance: 'categoryAttendance',
  score: 'categoryScore',
  behavior: 'categoryBehavior',
  homework: 'categoryHomework',
  competition: 'categoryCompetition',
}

const EXCHANGE_STATUS_META: Record<string, ExchangeStatusMeta> = {
  pending: { labelKey: 'statusPending', variant: 'warning' },
  completed: { labelKey: 'statusCompleted', variant: 'success' },
  cancelled: { labelKey: 'statusCancelled', variant: 'secondary' },
}

export const DEFAULT_REFRESH_INTERVAL_SECONDS = 30
export const MAX_REFRESH_INTERVAL_SECONDS = 3600
export const DISPLAY_RANKING_LIMIT = 20
export const REFRESH_INTERVAL_OPTIONS = [0, 15, 30, 60, 120] as const

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

export function getCategoryLabelKey(category: string): string | null {
  return hasOwn(CATEGORY_LABEL_KEYS, category) ? CATEGORY_LABEL_KEYS[category] : null
}

export function getExchangeStatusMeta(status: string): ExchangeStatusMeta {
  if (hasOwn(EXCHANGE_STATUS_META, status)) return EXCHANGE_STATUS_META[status]
  return { labelKey: 'statusUnknown', variant: 'secondary' as BadgeVariant }
}

export function formatSignedPoints(points: number): string {
  return points > 0 ? `+${points}` : String(points)
}

export function computeSignedPoints(
  direction: 'add' | 'deduct',
  magnitude: number | null,
): number | null {
  if (magnitude === null || !Number.isFinite(magnitude)) return null
  return direction === 'deduct' ? -Math.abs(magnitude) : Math.abs(magnitude)
}

export interface AddPointsFormValues {
  studentId: number | null
  points: number | null
  description: string
}

export interface AddPointsFormErrors {
  student?: 'errorStudentRequired'
  points?: 'errorPointsRequired' | 'errorPointsNonZeroInteger'
  description?: 'errorReasonRequired'
}

export function validateAddPointsForm(values: AddPointsFormValues): AddPointsFormErrors {
  const errors: AddPointsFormErrors = {}
  if (values.studentId === null || values.studentId === undefined) {
    errors.student = 'errorStudentRequired'
  }
  if (values.points === null || values.points === undefined || Number.isNaN(values.points)) {
    errors.points = 'errorPointsRequired'
  } else if (!Number.isFinite(values.points) || !Number.isInteger(values.points) || values.points === 0) {
    errors.points = 'errorPointsNonZeroInteger'
  }
  if (!values.description || values.description.trim() === '') {
    errors.description = 'errorReasonRequired'
  }
  return errors
}

export function buildAddPointsPayload(values: {
  studentId: number
  points: number
  description: string
  ruleId?: number | null
}): PointAddRequest {
  const body: PointAddRequest = {
    student_id: values.studentId,
    points: values.points,
    description: values.description.trim(),
    source_type: 'manual',
  }
  if (values.ruleId !== null && values.ruleId !== undefined) {
    body.rule_id = values.ruleId
  }
  return body
}

export function buildExchangePayload(values: {
  itemId: number
  quantity: number
  studentId: number
}): PointExchangeRequest {
  return {
    item_id: values.itemId,
    quantity: values.quantity,
    student_id: values.studentId,
  }
}

export interface RuleFormValues {
  name: string
  category: string
  points: number | null
  conditionType: string
}

export interface RuleFormErrors {
  name?: 'errorRuleNameRequired'
  category?: 'errorRuleCategoryRequired'
  points?: 'errorRulePointsInteger'
  conditionType?: 'errorConditionTypeRequired'
}

export function validateRuleForm(values: RuleFormValues): RuleFormErrors {
  const errors: RuleFormErrors = {}
  if (!values.name.trim()) errors.name = 'errorRuleNameRequired'
  if (!values.category.trim()) errors.category = 'errorRuleCategoryRequired'
  if (values.points === null || !Number.isFinite(values.points) || !Number.isInteger(values.points)) {
    errors.points = 'errorRulePointsInteger'
  }
  if (!values.conditionType.trim()) errors.conditionType = 'errorConditionTypeRequired'
  return errors
}

export interface ItemFormValues {
  name: string
  itemType: string
  pointsCost: number | null
  stock: number | null
}

export interface ItemFormErrors {
  name?: 'errorItemNameRequired'
  itemType?: 'errorItemTypeRequired'
  pointsCost?: 'errorItemCostInvalid'
  stock?: 'errorItemStockInvalid'
}

export function validateItemForm(values: ItemFormValues): ItemFormErrors {
  const errors: ItemFormErrors = {}
  if (!values.name.trim()) errors.name = 'errorItemNameRequired'
  if (!values.itemType.trim()) errors.itemType = 'errorItemTypeRequired'
  if (
    values.pointsCost === null ||
    !Number.isFinite(values.pointsCost) ||
    !Number.isInteger(values.pointsCost) ||
    values.pointsCost < 0
  ) {
    errors.pointsCost = 'errorItemCostInvalid'
  }
  if (
    values.stock === null ||
    !Number.isFinite(values.stock) ||
    !Number.isInteger(values.stock) ||
    values.stock < -1
  ) {
    errors.stock = 'errorItemStockInvalid'
  }
  return errors
}

export function canWritePointCatalog(isAdmin: boolean): boolean {
  return isAdmin
}

export function canUseStaffPointsActions(flags: {
  isAdmin: boolean
  isClassTeacher: boolean
  isTeacher: boolean
}): boolean {
  return flags.isAdmin || flags.isClassTeacher || flags.isTeacher
}

export function parseClassIdParam(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export function parseRefreshIntervalSeconds(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_REFRESH_INTERVAL_SECONDS
  if (!/^\d+$/.test(raw.trim())) return DEFAULT_REFRESH_INTERVAL_SECONDS
  const value = Number(raw.trim())
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_REFRESH_INTERVAL_SECONDS) {
    return DEFAULT_REFRESH_INTERVAL_SECONDS
  }
  return value
}

export function buildPointsDisplayUrl(options?: {
  classId?: number | null
  intervalSeconds?: number | null
}): string {
  const params = new URLSearchParams()
  const classId = options?.classId
  if (classId !== null && classId !== undefined && Number.isInteger(classId) && classId > 0) {
    params.set('class_id', String(classId))
  }
  const interval = options?.intervalSeconds
  if (interval !== null && interval !== undefined && Number.isInteger(interval) && interval >= 0) {
    params.set('interval', String(interval))
  }
  const qs = params.toString()
  return qs ? `/points-display?${qs}` : '/points-display'
}

export function buildPointsUrl(classId?: number | null): string {
  if (classId !== null && classId !== undefined && Number.isInteger(classId) && classId > 0) {
    return `/points?class_id=${classId}`
  }
  return '/points'
}

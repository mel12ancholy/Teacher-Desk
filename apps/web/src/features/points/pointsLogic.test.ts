import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REFRESH_INTERVAL_SECONDS,
  buildAddPointsPayload,
  buildExchangePayload,
  buildPointsDisplayUrl,
  buildPointsUrl,
  canUseStaffPointsActions,
  canWritePointCatalog,
  computeSignedPoints,
  formatSignedPoints,
  getCategoryLabelKey,
  getExchangeStatusMeta,
  parseClassIdParam,
  parseRefreshIntervalSeconds,
  validateAddPointsForm,
  validateItemForm,
  validateRuleForm,
} from './pointsLogic'

describe('pointsLogic pure helpers', () => {
  it('maps known categories and safely falls back to null for unknown category keys', () => {
    expect(getCategoryLabelKey('attendance')).toBe('categoryAttendance')
    expect(getCategoryLabelKey('score')).toBe('categoryScore')
    expect(getCategoryLabelKey('behavior')).toBe('categoryBehavior')
    expect(getCategoryLabelKey('homework')).toBe('categoryHomework')
    expect(getCategoryLabelKey('competition')).toBe('categoryCompetition')
    expect(getCategoryLabelKey('toString')).toBeNull()
    expect(getCategoryLabelKey('custom_new')).toBeNull()
  })

  it('maps exchange statuses with variants and never leaks bare keys for unknown values', () => {
    expect(getExchangeStatusMeta('pending')).toEqual({ labelKey: 'statusPending', variant: 'warning' })
    expect(getExchangeStatusMeta('completed')).toEqual({ labelKey: 'statusCompleted', variant: 'success' })
    expect(getExchangeStatusMeta('cancelled')).toEqual({ labelKey: 'statusCancelled', variant: 'secondary' })
    expect(getExchangeStatusMeta('toString')).toEqual({ labelKey: 'statusUnknown', variant: 'secondary' })
    expect(getExchangeStatusMeta('weird')).toEqual({ labelKey: 'statusUnknown', variant: 'secondary' })
  })

  it('formats signed points and computes signed values from direction + magnitude', () => {
    expect(formatSignedPoints(10)).toBe('+10')
    expect(formatSignedPoints(-5)).toBe('-5')
    expect(formatSignedPoints(0)).toBe('0')
    expect(computeSignedPoints('add', 8)).toBe(8)
    expect(computeSignedPoints('add', -8)).toBe(8)
    expect(computeSignedPoints('deduct', 8)).toBe(-8)
    expect(computeSignedPoints('deduct', -8)).toBe(-8)
    expect(computeSignedPoints('add', null)).toBeNull()
  })

  it('validates add/deduct points form including non-zero integer and required reason', () => {
    expect(validateAddPointsForm({ studentId: null, points: 10, description: '好' })).toEqual({
      student: 'errorStudentRequired',
    })
    expect(validateAddPointsForm({ studentId: 3, points: null, description: '好' })).toEqual({
      points: 'errorPointsRequired',
    })
    expect(validateAddPointsForm({ studentId: 3, points: 0, description: '好' })).toEqual({
      points: 'errorPointsNonZeroInteger',
    })
    expect(validateAddPointsForm({ studentId: 3, points: 2.5, description: '好' })).toEqual({
      points: 'errorPointsNonZeroInteger',
    })
    expect(validateAddPointsForm({ studentId: 3, points: -5, description: '   ' })).toEqual({
      description: 'errorReasonRequired',
    })
    expect(validateAddPointsForm({ studentId: 3, points: -5, description: '迟到扣分' })).toEqual({})
  })

  it('builds exact backend payloads for add points and exchange', () => {
    expect(
      buildAddPointsPayload({ studentId: 7, points: -12, description: '  违纪扣分  ', ruleId: null }),
    ).toEqual({
      student_id: 7,
      points: -12,
      description: '违纪扣分',
      source_type: 'manual',
    })
    expect(
      buildAddPointsPayload({ studentId: 7, points: 10, description: '回答积极', ruleId: 4 }),
    ).toEqual({
      student_id: 7,
      points: 10,
      description: '回答积极',
      source_type: 'manual',
      rule_id: 4,
    })
    expect(buildExchangePayload({ itemId: 9, quantity: 2, studentId: 7 })).toEqual({
      item_id: 9,
      quantity: 2,
      student_id: 7,
    })
  })

  it('validates rule and item forms against backend schema constraints', () => {
    expect(validateRuleForm({ name: ' ', category: '', points: null, conditionType: '' })).toEqual({
      name: 'errorRuleNameRequired',
      category: 'errorRuleCategoryRequired',
      points: 'errorRulePointsInteger',
      conditionType: 'errorConditionTypeRequired',
    })
    expect(validateRuleForm({ name: '全勤', category: 'attendance', points: 1.5, conditionType: 'manual' })).toEqual({
      points: 'errorRulePointsInteger',
    })
    expect(validateRuleForm({ name: '全勤', category: 'attendance', points: -5, conditionType: 'manual' })).toEqual({})

    expect(validateItemForm({ name: ' ', itemType: '', pointsCost: -1, stock: -2 })).toEqual({
      name: 'errorItemNameRequired',
      itemType: 'errorItemTypeRequired',
      pointsCost: 'errorItemCostInvalid',
      stock: 'errorItemStockInvalid',
    })
    expect(validateItemForm({ name: '文具', itemType: 'physical', pointsCost: 10, stock: -1 })).toEqual({})
    expect(validateItemForm({ name: '文具', itemType: 'physical', pointsCost: 0, stock: 5 })).toEqual({})
    expect(validateItemForm({ name: '文具', itemType: 'physical', pointsCost: 10.5, stock: 5 })).toEqual({
      pointsCost: 'errorItemCostInvalid',
    })
  })

  it('enforces admin-only catalog writes and staff-only points actions', () => {
    expect(canWritePointCatalog(true)).toBe(true)
    expect(canWritePointCatalog(false)).toBe(false)
    expect(canUseStaffPointsActions({ isAdmin: true, isClassTeacher: false, isTeacher: false })).toBe(true)
    expect(canUseStaffPointsActions({ isAdmin: false, isClassTeacher: true, isTeacher: false })).toBe(true)
    expect(canUseStaffPointsActions({ isAdmin: false, isClassTeacher: false, isTeacher: true })).toBe(true)
    expect(canUseStaffPointsActions({ isAdmin: false, isClassTeacher: false, isTeacher: false })).toBe(false)
  })

  it('parses URL query params for class_id and refresh interval safely', () => {
    expect(DEFAULT_REFRESH_INTERVAL_SECONDS).toBe(30)
    expect(parseClassIdParam('12')).toBe(12)
    expect(parseClassIdParam('0')).toBeNull()
    expect(parseClassIdParam('-3')).toBeNull()
    expect(parseClassIdParam('abc')).toBeNull()
    expect(parseClassIdParam('1.5')).toBeNull()
    expect(parseClassIdParam(null)).toBeNull()

    expect(parseRefreshIntervalSeconds(null)).toBe(30)
    expect(parseRefreshIntervalSeconds('')).toBe(30)
    expect(parseRefreshIntervalSeconds('0')).toBe(0)
    expect(parseRefreshIntervalSeconds('15')).toBe(15)
    expect(parseRefreshIntervalSeconds('abc')).toBe(30)
    expect(parseRefreshIntervalSeconds('-10')).toBe(30)
    expect(parseRefreshIntervalSeconds('99999')).toBe(30)
  })

  it('builds closed-loop URLs between /points and /points-display', () => {
    expect(buildPointsDisplayUrl()).toBe('/points-display')
    expect(buildPointsDisplayUrl({ classId: null })).toBe('/points-display')
    expect(buildPointsDisplayUrl({ classId: 5 })).toBe('/points-display?class_id=5')
    expect(buildPointsDisplayUrl({ classId: 5, intervalSeconds: 0 })).toBe(
      '/points-display?class_id=5&interval=0',
    )
    expect(buildPointsDisplayUrl({ classId: 5, intervalSeconds: 60 })).toBe(
      '/points-display?class_id=5&interval=60',
    )
    expect(buildPointsUrl()).toBe('/points')
    expect(buildPointsUrl(null)).toBe('/points')
    expect(buildPointsUrl(8)).toBe('/points?class_id=8')
  })
})

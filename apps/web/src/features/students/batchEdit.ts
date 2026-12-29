import type { StudentUpdatePayload } from './types'

export interface BatchEditFormValues {
  class_id: number | null
  phone: string
  parent_phone: string
  address: string
}

/**
 * Mirrors legacy StudentBatchEditDialog rules:
 * - class_id only when truthy
 * - phone / parent_phone / address only when !== '' (whitespace is kept)
 */
export function buildBatchUpdatePayload(
  form: BatchEditFormValues,
): StudentUpdatePayload {
  const payload: StudentUpdatePayload = {}
  if (form.class_id) payload.class_id = form.class_id
  if (form.phone !== '') payload.phone = form.phone
  if (form.parent_phone !== '') payload.parent_phone = form.parent_phone
  if (form.address !== '') payload.address = form.address
  return payload
}

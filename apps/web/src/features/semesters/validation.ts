export interface SemesterFormInput {
  name: string
  year: number | null
}

export type SemesterFormValidation =
  | { valid: true }
  | { valid: false; field: 'name' | 'year' }

export const MIN_SEMESTER_YEAR = 2020
export const MAX_SEMESTER_YEAR = 2030

export function validateSemesterForm(input: SemesterFormInput): SemesterFormValidation {
  if (input.name.trim().length === 0) {
    return { valid: false, field: 'name' }
  }
  if (
    input.year == null ||
    !Number.isInteger(input.year) ||
    input.year < MIN_SEMESTER_YEAR ||
    input.year > MAX_SEMESTER_YEAR
  ) {
    return { valid: false, field: 'year' }
  }
  return { valid: true }
}

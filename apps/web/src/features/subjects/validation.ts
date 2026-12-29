export interface SubjectFormInput {
  name: string
  full_score: number | null
}

export type SubjectFormValidation =
  | { valid: true }
  | { valid: false; field: 'name' | 'full_score' }

export function validateSubjectForm(input: SubjectFormInput): SubjectFormValidation {
  if (input.name.trim().length === 0) {
    return { valid: false, field: 'name' }
  }
  if (
    input.full_score == null ||
    !Number.isFinite(input.full_score) ||
    input.full_score < 1 ||
    input.full_score > 300
  ) {
    return { valid: false, field: 'full_score' }
  }
  return { valid: true }
}

export interface ClassSubjectFormInput {
  subject_id: number | null
  teacher_id: number | null
  is_teaching: boolean
}

export type ClassSubjectValidationReason = 'subjectRequired' | 'teacherRequiredWhenTeaching' | 'teacherWhenNotTeaching'

export type ClassSubjectFormValidation =
  | { valid: true }
  | { valid: false; reason: ClassSubjectValidationReason }

export function validateClassSubjectForm(
  input: ClassSubjectFormInput,
): ClassSubjectFormValidation {
  if (!input.subject_id) {
    return { valid: false, reason: 'subjectRequired' }
  }
  if (input.is_teaching && input.teacher_id == null) {
    return { valid: false, reason: 'teacherRequiredWhenTeaching' }
  }
  if (!input.is_teaching && input.teacher_id != null) {
    return { valid: false, reason: 'teacherWhenNotTeaching' }
  }
  return { valid: true }
}

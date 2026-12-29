export type StudentFormErrorKey =
  | 'nameRequired'
  | 'studentNoRequired'
  | 'classRequired'

export interface StudentFormErrorKeys {
  name?: StudentFormErrorKey
  student_no?: StudentFormErrorKey
  class_id?: StudentFormErrorKey
}

export function validateStudentForm(values: {
  name: string
  student_no: string
  class_id: number | null
}): StudentFormErrorKeys {
  const errors: StudentFormErrorKeys = {}
  if (!values.name || values.name.trim() === '') {
    errors.name = 'nameRequired'
  }
  if (!values.student_no || values.student_no.trim() === '') {
    errors.student_no = 'studentNoRequired'
  }
  if (!values.class_id) {
    errors.class_id = 'classRequired'
  }
  return errors
}

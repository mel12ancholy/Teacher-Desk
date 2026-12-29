export type UserRole = 'admin' | 'class_teacher' | 'teacher'

export interface ManagedUser {
  id: number
  username: string
  real_name: string
  role: string
  class_id: number | null
  is_active: boolean
  created_at?: string
  phone?: string | null
}

export interface UserCreatePayload {
  username: string
  password: string
  real_name: string
  role: string
  class_id: number | null
}

export interface UserUpdatePayload {
  real_name?: string
  role?: string
  class_id?: number | null
  is_active?: boolean
  password?: string
  username?: string
}

export interface ClassOption {
  id: number
  name: string
  grade?: number
}

export interface ResetPasswordResponse {
  message: string
  new_password: string
}

export interface UserFormValues {
  username: string
  password: string
  real_name: string
  role: string
  class_id: number | null
  is_active: boolean
}

export interface UserFormErrors {
  username?: string
  password?: string
  real_name?: string
  role?: string
}

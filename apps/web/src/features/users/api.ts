import { apiClient } from '@web/app/apiClient'
import type {
  ClassOption,
  ManagedUser,
  ResetPasswordResponse,
  UserCreatePayload,
  UserUpdatePayload,
} from './types'

export function listUsers(params?: { role?: string; class_id?: number }): Promise<ManagedUser[]> {
  if (params && Object.keys(params).length > 0) {
    return apiClient.get<ManagedUser[]>('/users', { params })
  }
  return apiClient.get<ManagedUser[]>('/users')
}

export function getUser(id: number): Promise<ManagedUser> {
  return apiClient.get<ManagedUser>(`/users/${id}`)
}

export function createUser(payload: UserCreatePayload): Promise<ManagedUser> {
  return apiClient.post<ManagedUser>('/users', payload)
}

export function updateUser(id: number, payload: UserUpdatePayload): Promise<ManagedUser> {
  return apiClient.put<ManagedUser>(`/users/${id}`, payload)
}

export function deleteUser(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/users/${id}`)
}

export function resetUserPassword(id: number): Promise<ResetPasswordResponse> {
  return apiClient.put<ResetPasswordResponse>(`/users/${id}/reset-password`)
}

export function listClasses(): Promise<ClassOption[]> {
  return apiClient.get<ClassOption[]>('/classes')
}

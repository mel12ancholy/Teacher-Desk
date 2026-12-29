import type { UserFormErrors, UserFormValues } from './types'

/**
 * Validates user create/edit form values and returns `users` namespace i18n keys for errors.
 * - username and real_name are always required (trimmed check).
 * - password is required on create (non-empty only; matches legacy create rules and backend UserCreate).
 * - password is optional on edit (blank = unchanged); a non-empty edit password must be >= 6 characters.
 */
export function validateUserForm(
  values: Pick<UserFormValues, 'username' | 'password' | 'real_name' | 'role'>,
  isEdit: boolean,
): UserFormErrors {
  const errors: UserFormErrors = {}

  if (!values.username.trim()) {
    errors.username = 'usernameRequired'
  }
  if (!isEdit && !values.password) {
    errors.password = 'passwordRequired'
  } else if (isEdit && values.password && values.password.length < 6) {
    errors.password = 'passwordTooShort'
  }
  if (!values.real_name.trim()) {
    errors.real_name = 'realNameRequired'
  }
  if (!values.role) {
    errors.role = 'roleRequired'
  }

  return errors
}

import { Fragment, cloneElement, isValidElement, useId, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { Label } from './Label'

export interface FormFieldProps {
  label?: ReactNode
  required?: boolean
  error?: ReactNode
  hint?: ReactNode
  children: ReactNode
  htmlFor?: string
  className?: string
}

interface FormControlChildProps {
  id?: string
  required?: boolean
  'aria-invalid'?: boolean | 'false' | 'true' | 'grammar' | 'spelling'
  'aria-describedby'?: string
  'aria-required'?: boolean | 'false' | 'true'
}

function mergeDescribedBy(...values: Array<string | undefined>): string | undefined {
  const tokens = values
    .flatMap((value) => (value ? value.split(/\s+/) : []))
    .filter((token) => token.length > 0)
  const unique = [...new Set(tokens)]
  return unique.length > 0 ? unique.join(' ') : undefined
}

export function FormField({
  label,
  required,
  error,
  hint,
  children,
  htmlFor,
  className,
}: FormFieldProps) {
  const generatedId = useId()
  const hasError = Boolean(error)
  const hasHint = Boolean(hint)

  let controlId = htmlFor ?? generatedId
  let control: ReactNode = children

  if (isValidElement<FormControlChildProps>(children) && children.type !== Fragment) {
    const childProps = children.props
    const childExplicitId = typeof childProps.id === 'string' && childProps.id !== '' ? childProps.id : undefined
    controlId = childExplicitId ?? htmlFor ?? generatedId
    const describedBy = mergeDescribedBy(
      childProps['aria-describedby'],
      hasHint ? `${controlId}-hint` : undefined,
      hasError ? `${controlId}-error` : undefined,
    )

    const injected: FormControlChildProps = {
      id: controlId,
      'aria-invalid': hasError,
      'aria-describedby': describedBy,
    }
    if (required) {
      injected['aria-required'] = true
      if (typeof children.type === 'string') {
        injected.required = true
      }
    }
    control = cloneElement(children, injected)
  }

  const errorId = `${controlId}-error`
  const hintId = `${controlId}-hint`

  return (
    <div className={cn('space-y-1.5', className)}>
      {label !== undefined && label !== null ? (
        <div className="flex items-center gap-1">
          <Label htmlFor={controlId}>{label}</Label>
          {required ? (
            <span className="text-sm text-destructive" aria-hidden="true">
              *
            </span>
          ) : null}
        </div>
      ) : null}
      {control}
      {hasError ? (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {hasHint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

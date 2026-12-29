import { useId, useRef, type ChangeEvent, type ReactNode } from 'react'
import { Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'
import { Button } from './Button'

export interface FileUploadProps {
  id?: string
  name?: string
  accept?: string
  onFileSelect: (file: File) => void
  hint?: ReactNode
  buttonText?: ReactNode
  disabled?: boolean
  className?: string
}

export function FileUpload({
  id,
  name,
  accept,
  onFileSelect,
  hint,
  buttonText,
  disabled,
  className,
}: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const generatedId = useId()
  const inputId = id ?? generatedId
  const { t } = useTranslation('common')

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      onFileSelect(file)
    }
    event.target.value = ''
  }

  return (
    <div className={cn('flex flex-col items-start gap-2', className)}>
      <input
        ref={inputRef}
        id={inputId}
        name={name}
        type="file"
        accept={accept}
        disabled={disabled}
        tabIndex={-1}
        aria-label={buttonText !== undefined && typeof buttonText === 'string' ? buttonText : t('chooseFile')}
        onChange={handleChange}
        className="sr-only"
      />
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-controls={inputId}
        onClick={() => inputRef.current?.click()}
      >
        <Upload className="h-4 w-4" aria-hidden="true" />
        <span>{buttonText ?? t('chooseFile')}</span>
      </Button>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

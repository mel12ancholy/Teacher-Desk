import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Toaster, toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/Button'
import { Dialog } from '../components/Dialog'
import { Input } from '../components/Input'

export { toast }

export interface ConfirmDialogOptions {
  title: string
  message: ReactNode
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export interface AlertDialogOptions {
  title: string
  message: ReactNode
  confirmText?: string
}

export interface PromptDialogOptions {
  title: string
  message?: ReactNode
  defaultValue?: string
  placeholder?: string
  confirmText?: string
  cancelText?: string
}

type DialogKind = 'confirm' | 'alert' | 'prompt'

interface DialogRequest {
  id: number
  kind: DialogKind
  options: ConfirmDialogOptions | AlertDialogOptions | PromptDialogOptions
  resolve: (value: unknown) => void
}

const queue: DialogRequest[] = []
const listeners = new Set<() => void>()
let nextRequestId = 1
let nextHostId = 1
const mountedHostIds: number[] = []
const hostListeners = new Set<() => void>()
let hostGeneration = 0

function subscribeHosts(listener: () => void): () => void {
  hostListeners.add(listener)
  return () => {
    hostListeners.delete(listener)
  }
}

function getPrimaryHostId(): number {
  return mountedHostIds[0] ?? 0
}

function notifyHosts(): void {
  for (const listener of [...hostListeners]) {
    listener()
  }
}

function cancelValueFor(kind: DialogKind): unknown {
  if (kind === 'confirm') return false
  if (kind === 'prompt') return null
  return undefined
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): DialogRequest | null {
  return queue[0] ?? null
}

function notify(): void {
  for (const listener of [...listeners]) {
    listener()
  }
}

function enqueueRequest(
  kind: DialogKind,
  options: ConfirmDialogOptions | AlertDialogOptions | PromptDialogOptions,
): Promise<unknown> {
  return new Promise<unknown>((resolve) => {
    queue.push({ id: nextRequestId++, kind, options, resolve })
    notify()
  })
}

function settleRequest(id: number, value: unknown): void {
  const index = queue.findIndex((request) => request.id === id)
  if (index === -1) return
  const [request] = queue.splice(index, 1)
  request.resolve(value)
  notify()
}

export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return enqueueRequest('confirm', options) as Promise<boolean>
}

export function alertDialog(options: AlertDialogOptions): Promise<void> {
  return enqueueRequest('alert', options) as Promise<void>
}

export function promptDialog(options: PromptDialogOptions): Promise<string | null> {
  return enqueueRequest('prompt', options) as Promise<string | null>
}

function RequestDialog({ request }: { request: DialogRequest }) {
  const { t } = useTranslation('common')
  const promptInputId = useId()
  const { kind, options } = request
  const [promptValue, setPromptValue] = useState(() =>
    kind === 'prompt' ? ((options as PromptDialogOptions).defaultValue ?? '') : '',
  )

  const cancelText =
    ('cancelText' in options && options.cancelText ? options.cancelText : undefined) ?? t('cancel')
  const confirmText =
    (options.confirmText !== undefined && options.confirmText !== ''
      ? options.confirmText
      : undefined) ?? t('confirm')

  const dismiss = () => settleRequest(request.id, cancelValueFor(kind))

  let footer: ReactNode
  if (kind === 'alert') {
    footer = (
      <Button type="button" onClick={() => settleRequest(request.id, undefined)}>
        {confirmText}
      </Button>
    )
  } else if (kind === 'prompt') {
    footer = (
      <>
        <Button type="button" variant="outline" onClick={() => settleRequest(request.id, null)}>
          {cancelText}
        </Button>
        <Button type="button" onClick={() => settleRequest(request.id, promptValue)}>
          {confirmText}
        </Button>
      </>
    )
  } else {
    footer = (
      <>
        <Button type="button" variant="outline" onClick={() => settleRequest(request.id, false)}>
          {cancelText}
        </Button>
        <Button
          type="button"
          variant={(options as ConfirmDialogOptions).danger ? 'destructive' : 'default'}
          onClick={() => settleRequest(request.id, true)}
        >
          {confirmText}
        </Button>
      </>
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open) dismiss() }}
      title={options.title}
      description={kind === 'prompt' ? options.message : undefined}
      footer={footer}
    >
      {kind === 'prompt' ? (
        <Input
          id={promptInputId}
          aria-label={(options as PromptDialogOptions).placeholder || options.title}
          value={promptValue}
          placeholder={(options as PromptDialogOptions).placeholder}
          onChange={(event) => setPromptValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              settleRequest(request.id, promptValue)
            }
          }}
        />
      ) : (
        <div className="text-sm text-muted-foreground">{options.message}</div>
      )}
    </Dialog>
  )
}

/**
 * Mount once near the app root. Renders sonner Toaster plus the global Promise dialog queue.
 * Requests made before mount are buffered and replayed FIFO. If the last host unmounts while
 * requests are pending, every pending promise settles with its cancel value on a microtask.
 */
export function FeedbackHost() {
  const [hostId] = useState(() => ++nextHostId)
  const currentRequest = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const primaryHostId = useSyncExternalStore(subscribeHosts, getPrimaryHostId, getPrimaryHostId)

  useEffect(() => {
    mountedHostIds.push(hostId)
    hostGeneration += 1
    notifyHosts()
    return () => {
      const index = mountedHostIds.indexOf(hostId)
      if (index !== -1) {
        mountedHostIds.splice(index, 1)
      }
      const generation = ++hostGeneration
      notifyHosts()
      queueMicrotask(() => {
        if (mountedHostIds.length > 0 || generation !== hostGeneration) return
        if (queue.length === 0) return
        const pending = queue.splice(0, queue.length)
        for (const item of pending) {
          item.resolve(cancelValueFor(item.kind))
        }
        notify()
      })
    }
  }, [hostId])

  const isPrimary = primaryHostId === hostId

  if (!isPrimary) {
    return null
  }

  return (
    <>
      <Toaster richColors position="top-center" />
      {currentRequest ? <RequestDialog key={currentRequest.id} request={currentRequest} /> : null}
    </>
  )
}

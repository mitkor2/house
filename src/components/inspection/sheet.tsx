'use client'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { Icon } from '@/components/icons'

/** Modal: from the bottom edge on a phone, centred on a tablet. Native dialog gives focus handling and Esc. */
export function Sheet({ title, onClose, children, footer, full }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; full?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    const opener = document.activeElement
    if (d && !d.open) d.showModal()
    return () => {
      d?.close()
      // The dialog is already out of the page here, so the browser cannot hand the focus back itself.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className={cx(
        'fixed m-0 flex max-w-none flex-col bg-white p-0 text-ink backdrop:bg-navy/60',
        full ? 'inset-0 h-dvh max-h-none w-screen' : 'inset-x-0 bottom-0 top-auto max-h-[88dvh] w-full rounded-t-xl sm:inset-0 sm:m-auto sm:h-fit sm:w-[34rem] sm:rounded-xl',
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line py-1 pl-4 pr-1">
        <h2 id={id} className="text-lg">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Затвори" className="grid size-12 place-items-center text-navy"><Icon name="close" /></button>
      </div>
      <div className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain', !full && 'space-y-4 p-4')}>{children}</div>
      {footer && <div className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
    </dialog>
  )
}

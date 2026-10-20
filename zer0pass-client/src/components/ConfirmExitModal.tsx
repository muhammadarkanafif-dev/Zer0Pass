import { useEffect } from 'react'
import { AlertTriangle, ShieldAlert, X } from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface ConfirmExitModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  t: TranslationSchema['confirmExitModal']
}

export function ConfirmExitModal({ isOpen, onClose, onConfirm, t }: ConfirmExitModalProps) {
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-[2px] animate-mode-snap p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-exit-modal-title"
    >
      <div
        className="bg-white border border-red-600 shadow-lg text-zinc-900 dark:bg-zinc-950 dark:border-red-500/60 dark:shadow-[0_0_30px_rgba(239,68,68,0.25)] dark:text-zinc-100 p-4 sm:p-6 w-full max-w-[92vw] sm:max-w-md max-h-[90dvh] overflow-y-auto relative font-mono min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Retikulum Militer 4 Sudut Merah Taktis */}
        <span className="absolute -top-[1px] -left-[1px] w-3 h-3 border-t-2 border-l-2 border-red-600 dark:border-red-500 pointer-events-none" />
        <span className="absolute -top-[1px] -right-[1px] w-3 h-3 border-t-2 border-r-2 border-red-600 dark:border-red-500 pointer-events-none" />
        <span className="absolute -bottom-[1px] -left-[1px] w-3 h-3 border-b-2 border-l-2 border-red-600 dark:border-red-500 pointer-events-none" />
        <span className="absolute -bottom-[1px] -right-[1px] w-3 h-3 border-b-2 border-r-2 border-red-600 dark:border-red-500 pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-red-600/20 dark:border-red-500/20 pb-3 mb-4">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-400 min-w-0">
            <ShieldAlert size={16} strokeWidth={1.75} className="text-red-700 dark:text-red-400 animate-pulse shrink-0" />
            <h2 id="confirm-exit-modal-title" className="text-xs font-bold tracking-widest text-red-700 dark:text-red-400 uppercase truncate">
              {t.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-red-700 dark:text-zinc-500 dark:hover:text-red-400 p-1 cursor-pointer transition-colors duration-100 shrink-0"
            aria-label={t.closeAria}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-4 mb-5 sm:mb-6">
          <div className="p-3 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-900/60 rounded-sm text-xs text-zinc-800 dark:text-zinc-300 leading-relaxed flex items-start gap-2.5">
            <AlertTriangle size={16} strokeWidth={1.75} className="text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
            <span className="break-words">{t.message}</span>
          </div>
        </div>

        {/* Action Buttons: flex-col-reverse sm:flex-row gap-2 w-full */}
        <div className="flex flex-col-reverse sm:flex-row items-center gap-2 w-full min-w-0">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full sm:flex-1 min-h-[42px] px-3 py-2.5 rounded-sm text-xs font-bold border border-red-600/70 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white dark:border-red-500/70 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-500 dark:hover:text-zinc-950 dark:hover:border-red-400 hover:shadow-xs dark:hover:shadow-[0_0_14px_rgba(239,68,68,0.45)] transition-all duration-100 cursor-pointer flex items-center justify-center gap-2 uppercase tracking-wider text-center leading-tight break-words min-w-0"
          >
            <span>{t.btnExit}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:flex-1 min-h-[42px] px-3 py-2.5 rounded-sm text-xs font-semibold border border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200 hover:border-emerald-600/50 hover:text-emerald-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:border-emerald-500/50 dark:hover:text-emerald-400 hover:shadow-xs dark:hover:shadow-[0_0_14px_rgba(16,185,129,0.3)] transition-all duration-100 cursor-pointer flex items-center justify-center gap-1.5 uppercase tracking-wider text-center leading-tight break-words min-w-0"
          >
            <span>{t.btnResume}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

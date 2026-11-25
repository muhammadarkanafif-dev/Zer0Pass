import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-mode-snap"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-exit-modal-title"
    >
      <div
        className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-red-900/60 rounded-xl shadow-2xl dark:shadow-[0_0_35px_-5px_rgba(239,68,68,0.22),0_20px_50px_rgba(0,0,0,0.85)] text-zinc-900 dark:text-zinc-100 p-5 sm:p-6 w-full max-w-sm max-h-[90dvh] overflow-y-auto relative font-sans min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800/80 mb-4">
          <div className="flex items-center gap-2 min-w-0 text-red-600 dark:text-red-400">
            <AlertTriangle size={18} className="shrink-0" />
            <h2 id="confirm-exit-modal-title" className="text-sm sm:text-base font-semibold break-words">
              {t.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={t.closeAria}
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="mb-6">
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {t.message}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col-reverse sm:flex-row items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:flex-1 h-11 px-4 rounded-lg text-xs sm:text-sm font-medium border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer flex items-center justify-center"
          >
            <span>{t.btnResume}</span>
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="w-full sm:flex-1 h-11 px-4 rounded-lg text-xs sm:text-sm font-medium bg-red-600 hover:bg-red-500 text-white transition-all cursor-pointer flex items-center justify-center shadow-[0_2px_10px_rgba(239,68,68,0.35)] dark:shadow-[0_0_16px_rgba(239,68,68,0.4)] active:scale-[0.99]"
          >
            <span>{t.btnExit}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

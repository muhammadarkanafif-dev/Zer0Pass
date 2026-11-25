import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface ClearQueueModalProps {
  isOpen: boolean
  onClose: () => void
  onClear: (filter: 'COMPLETED' | 'INTERRUPTED_FAILED' | 'ALL') => void
  scope: 'NORMAL' | 'VAULT'
  counts: {
    completed: number
    interruptedFailed: number
    all: number
  }
  t?: TranslationSchema['modeB']['clearQueueModal']
}

export function ClearQueueModal({
  isOpen,
  onClose,
  onClear,
  scope,
  counts,
  t,
}: ClearQueueModalProps) {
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

  const hasAnyClearable = counts.all > 0

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs transition-opacity duration-200 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-queue-modal-title"
    >
      <div
        className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 sm:p-6 overflow-hidden transition-transform duration-200 scale-100 min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              scope === 'VAULT'
                ? 'bg-amber-100/70 border-amber-300/80 text-amber-700 dark:bg-amber-950/50 dark:border-amber-600/40 dark:text-amber-400'
                : 'bg-emerald-100/70 border-emerald-300/80 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-600/40 dark:text-emerald-400'
            }`}>
              <Trash2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2
                id="clear-queue-modal-title"
                className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 break-words"
              >
                {t?.title ?? 'Bersihkan Antrean Transfer'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words leading-snug">
                {t?.subtitle ?? 'Pilih kategori file yang ingin dibersihkan dari daftar:'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Options List */}
        <div className="space-y-2.5 my-4">
          {/* Option 1: Selesai (Completed) */}
          <button
            type="button"
            disabled={counts.completed === 0}
            onClick={() => {
              onClear('COMPLETED')
              onClose()
            }}
            className={`w-full text-left p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all min-h-[56px] ${
              counts.completed > 0
                ? 'bg-zinc-50 hover:bg-emerald-50/50 dark:bg-zinc-800/40 dark:hover:bg-emerald-950/20 border-zinc-200 dark:border-zinc-700/80 hover:border-emerald-300 dark:hover:border-emerald-600/60 cursor-pointer active:scale-[0.99]'
                : 'opacity-50 cursor-not-allowed bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 break-words">
                  {t?.optCompletedTitle ?? 'Bersihkan yang Selesai'}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug mt-0.5">
                  {t?.optCompletedDesc ?? 'Hapus riwayat file yang telah sukses terkirim dan tersimpan.'}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300 shrink-0">
              {counts.completed}
            </span>
          </button>

          {/* Option 2: Terputus & Gagal (Interrupted & Failed) */}
          <button
            type="button"
            disabled={counts.interruptedFailed === 0}
            onClick={() => {
              onClear('INTERRUPTED_FAILED')
              onClose()
            }}
            className={`w-full text-left p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all min-h-[56px] ${
              counts.interruptedFailed > 0
                ? 'bg-zinc-50 hover:bg-amber-50/50 dark:bg-zinc-800/40 dark:hover:bg-amber-950/20 border-zinc-200 dark:border-zinc-700/80 hover:border-amber-300 dark:hover:border-amber-600/60 cursor-pointer active:scale-[0.99]'
                : 'opacity-50 cursor-not-allowed bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-200 dark:border-amber-800">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 break-words">
                  {t?.optInterruptedTitle ?? 'Bersihkan Terputus & Gagal'}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug mt-0.5">
                  {t?.optInterruptedDesc ?? 'Hapus file yang terputus atau macet akibat jaringan atau rekan keluar.'}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300 shrink-0">
              {counts.interruptedFailed}
            </span>
          </button>

          {/* Option 3: Bersihkan Semua (All except transferring) */}
          <button
            type="button"
            disabled={!hasAnyClearable}
            onClick={() => {
              onClear('ALL')
              onClose()
            }}
            className={`w-full text-left p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all min-h-[56px] ${
              hasAnyClearable
                ? 'bg-zinc-50 hover:bg-red-50/50 dark:bg-zinc-800/40 dark:hover:bg-red-950/20 border-zinc-200 dark:border-zinc-700/80 hover:border-red-300 dark:hover:border-red-600/60 cursor-pointer active:scale-[0.99]'
                : 'opacity-50 cursor-not-allowed bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400 flex items-center justify-center shrink-0 border border-red-200 dark:border-red-800">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 break-words">
                  {t?.optAllTitle ?? 'Bersihkan Semua'}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug mt-0.5">
                  {t?.optAllDesc ?? 'Hapus semua berkas kecuali yang saat ini sedang aktif mentransfer.'}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300 shrink-0">
              {counts.all}
            </span>
          </button>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {t?.btnCancel ?? 'Batal'}
          </button>
        </div>
      </div>
    </div>
  )
}


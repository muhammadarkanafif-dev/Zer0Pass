import { useEffect } from 'react'
import { QrCode, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { TranslationSchema } from '../locales/dictionary'

export interface QrModalProps {
  isOpen: boolean
  roomToken: string
  joinUrl: string
  onClose: () => void
  t: TranslationSchema['qrModal']
}

export function QrModal({ isOpen, roomToken, joinUrl, onClose, t }: QrModalProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-[2px] animate-mode-snap p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div
        className="bg-white border border-emerald-600 shadow-lg text-zinc-900 dark:bg-zinc-950 dark:border-emerald-500/60 dark:shadow-[0_0_30px_rgba(16,185,129,0.25)] dark:text-zinc-100 p-4 sm:p-6 w-full max-w-[92vw] sm:max-w-md max-h-[90dvh] overflow-y-auto relative font-mono min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Retikulum Militer 4 Sudut */}
        <span className="absolute -top-[1px] -left-[1px] w-3 h-3 border-t-2 border-l-2 border-emerald-600 dark:border-emerald-400 pointer-events-none" />
        <span className="absolute -top-[1px] -right-[1px] w-3 h-3 border-t-2 border-r-2 border-emerald-600 dark:border-emerald-400 pointer-events-none" />
        <span className="absolute -bottom-[1px] -left-[1px] w-3 h-3 border-b-2 border-l-2 border-emerald-600 dark:border-emerald-400 pointer-events-none" />
        <span className="absolute -bottom-[1px] -right-[1px] w-3 h-3 border-b-2 border-r-2 border-emerald-600 dark:border-emerald-400 pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-emerald-600/20 dark:border-emerald-500/20 pb-3 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode size={16} strokeWidth={1.75} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h2 id="qr-modal-title" className="text-xs font-bold tracking-widest text-zinc-900 dark:text-zinc-100 uppercase truncate">
              {t.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-emerald-700 dark:text-zinc-500 dark:hover:text-emerald-400 p-1 cursor-pointer transition-colors duration-100 shrink-0"
            aria-label={t.closeAria}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Tactical Subtitle */}
        <div className="text-[10px] text-zinc-600 dark:text-zinc-400 mb-3 tracking-wide">
          {t.subtitle}
        </div>

        {/* QR Code Tactical Frame */}
        <div className="w-full max-w-[200px] sm:max-w-[224px] aspect-square mx-auto flex items-center justify-center p-2.5 sm:p-3 my-3 bg-zinc-100 rounded-sm border border-emerald-600/40 shadow-xs dark:border-emerald-500/40 dark:shadow-[0_0_20px_rgba(16,185,129,0.2)]">
          <QRCodeSVG
            value={joinUrl}
            size={180}
            level="M"
            includeMargin={true}
            bgColor="#F4F4F5"
            fgColor="#09090B"
            className="w-full h-full max-w-full max-h-full"
          />
        </div>

        {/* Footer Info & Target Node */}
        <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800/90 space-y-2 text-[10px]">
          <div className="flex justify-between items-center bg-zinc-50 border border-zinc-200 dark:bg-zinc-900/80 dark:border-zinc-800 px-2.5 py-1.5 rounded-sm">
            <span className="text-zinc-500 uppercase tracking-wider">{t.targetNode}</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-bold tracking-widest">{roomToken}</span>
          </div>
          <div className="text-[11px] text-zinc-600 dark:text-zinc-400 break-all text-center px-2 py-1 bg-zinc-50 dark:bg-zinc-900/50 rounded-sm border border-zinc-200/60 dark:border-zinc-800/60">
            {joinUrl}
          </div>
          <div className="text-[9px] text-zinc-500 dark:text-zinc-500 text-center tracking-wider uppercase pt-0.5">
            {t.dismissHint}
          </div>
        </div>
      </div>
    </div>
  )
}

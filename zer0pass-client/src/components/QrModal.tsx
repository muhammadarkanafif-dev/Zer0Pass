import { useEffect, useState } from 'react'
import { Check, Copy, QrCode, Wifi, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { TranslationSchema } from '../locales/dictionary'

export interface QrModalProps {
  isOpen: boolean
  roomToken: string
  joinUrl: string
  serverLanIp?: string | null
  serverLanIps?: string[]
  selectedLanIp?: string | null
  onSelectLanIp?: (ip: string) => void
  onClose: () => void
  t: TranslationSchema['qrModal']
}

export function QrModal({
  isOpen,
  roomToken,
  joinUrl,
  serverLanIp,
  serverLanIps = [],
  selectedLanIp,
  onSelectLanIp,
  onClose,
  t,
}: QrModalProps) {
  const [copied, setCopied] = useState(false)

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

  const activeIp = selectedLanIp || serverLanIp

  const handleCopy = () => {
    navigator.clipboard.writeText(joinUrl).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-mode-snap"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div
        className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-emerald-500/35 rounded-xl shadow-2xl dark:shadow-[0_0_40px_-5px_rgba(16,185,129,0.22),0_20px_50px_rgba(0,0,0,0.85)] text-zinc-900 dark:text-zinc-100 p-5 sm:p-6 w-full max-w-sm max-h-[90dvh] overflow-y-auto relative font-sans min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800/80 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-5 h-5 text-emerald-500 shrink-0" />
            <h2 id="qr-modal-title" className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 break-words">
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

        {/* Subtitle */}
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4 leading-relaxed">
          {t.subtitle}
        </p>

        {/* Smart LAN Bridge Indicator */}
        {activeIp && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300 mb-4">
            <div className="flex items-center gap-1.5 min-w-0">
              <Wifi size={14} strokeWidth={1.75} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="break-words font-medium leading-tight">{t.smartLanBridge ?? 'Local Wi-Fi / LAN Network'}</span>
            </div>
            <span className="font-mono tabular-nums text-xs font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-700/60 shrink-0">
              {activeIp}
            </span>
          </div>
        )}

        {/* QR Code Container */}
        <div className="w-48 h-48 sm:w-56 sm:h-56 mx-auto flex items-center justify-center p-3 rounded-xl bg-white border border-zinc-200 dark:border-zinc-800 shadow-sm my-2">
          <QRCodeSVG
            value={joinUrl}
            size={200}
            level="M"
            includeMargin={true}
            bgColor="#FFFFFF"
            fgColor="#09090B"
            className="w-full h-full max-w-full max-h-full rounded-lg"
          />
        </div>

        {/* Multi-Interface Selector */}
        {serverLanIps.length > 1 && (
          <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-medium block">
              {t.networkInterfaces ?? 'Active IP Addresses:'}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {serverLanIps.map((ip) => {
                const isCurrent = ip === activeIp
                return (
                  <button
                    key={ip}
                    type="button"
                    onClick={() => onSelectLanIp?.(ip)}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-lg transition-all cursor-pointer ${
                      isCurrent
                        ? 'border border-emerald-500 bg-emerald-500 text-white font-medium shadow-xs'
                        : 'border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100'
                    }`}
                  >
                    {ip}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Footer Info & Target Node */}
        <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
          <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/60 text-xs">
            <span className="text-zinc-500">{t.targetNode}</span>
            <span className="font-mono tabular-nums text-xs font-semibold text-emerald-600 dark:text-emerald-400">{roomToken}</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 font-mono text-xs text-zinc-600 dark:text-zinc-400 truncate px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/60">
              {joinUrl}
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="h-9 px-3 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center gap-1 text-xs font-medium cursor-pointer transition-colors shrink-0"
              title="Copy URL"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} strokeWidth={1.75} />}
            </button>
          </div>

          <p className="text-[11px] text-zinc-400 text-center pt-1">
            {t.dismissHint}
          </p>
        </div>
      </div>
    </div>
  )
}

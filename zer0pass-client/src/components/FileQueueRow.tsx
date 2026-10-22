import { useEffect, useRef, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FolderArchive,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface FileQueueRowProps {
  id?: string
  fileId?: string
  fileName: string
  fileSize: number
  progress: number
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED' | 'QUARANTINED' | 'INTERRUPTED' | 'PAUSED'
  direction: 'OUTBOUND' | 'INBOUND'
  crc32?: string
  expectedCrc32?: string
  receivedBytes?: number
  totalBytes?: number
  quarantineReason?: 'DANGEROUS_FILE' | 'INTEGRITY_MISMATCH'
  isForceSaved?: boolean
  isDiscarded?: boolean
  isFolderBundle?: boolean
  bundleFileCount?: number
  isResumed?: boolean
  resumedFromOffset?: number
  onAllowSave?: () => void
  onDiscard?: () => void
  onForceSave?: () => void
  onRetry?: () => void
  onPause?: () => void
  onResume?: () => void
  t?: TranslationSchema['modeB']['queue']
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function FileQueueRow({
  fileName,
  fileSize,
  progress,
  status,
  direction,
  crc32,
  expectedCrc32,
  receivedBytes,
  totalBytes,
  quarantineReason,
  isForceSaved,
  isDiscarded,
  isFolderBundle,
  bundleFileCount,
  isResumed,
  resumedFromOffset,
  onAllowSave,
  onDiscard,
  onForceSave,
  onRetry,
  onPause,
  onResume,
  t,
}: FileQueueRowProps) {
  const isOutbound = direction === 'OUTBOUND'
  // Trigger tactical-inject flash on mount: start false, schedule true→false via timeout
  const [injecting, setInjecting] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // Schedule async so the initial render paints first, then flash
    const startTimer = setTimeout(() => {
      setInjecting(true)
      timerRef.current = setTimeout(() => setInjecting(false), 220)
    }, 0)
    return () => {
      clearTimeout(startTimer)
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const isFolder = isFolderBundle || fileName.endsWith('_RAW_Bundle.zip')

  const progressColor =
    status === 'FAILED'
      ? 'bg-red-600 dark:bg-red-500'
      : status === 'QUARANTINED'
      ? quarantineReason === 'DANGEROUS_FILE'
        ? 'bg-amber-500'
        : 'bg-red-500'
      : status === 'INTERRUPTED'
      ? 'bg-amber-500 dark:bg-amber-400 animate-pulse'
      : status === 'PAUSED'
      ? 'bg-zinc-400 dark:bg-zinc-600'
      : status === 'COMPLETED'
      ? 'bg-emerald-600 dark:bg-emerald-400'
      : 'bg-emerald-600 dark:bg-emerald-500'

  return (
    <div
      className={[
        'bg-zinc-50 border rounded-sm p-3 sm:p-3.5 space-y-2 dark:bg-zinc-900/80 min-w-0 w-full',
        'transition-all duration-100 ease-out',
        injecting ? 'animate-tactical-inject' : '',
        status === 'QUARANTINED'
          ? quarantineReason === 'DANGEROUS_FILE'
            ? 'border-amber-500/80 shadow-[0_0_12px_rgba(245,158,11,0.15)]'
            : 'border-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.15)]'
          : status === 'INTERRUPTED'
          ? 'border-amber-500/70 bg-amber-50/20 dark:bg-amber-950/20 shadow-[0_0_12px_rgba(245,158,11,0.1)]'
          : 'border-zinc-200 dark:border-zinc-800',
      ].join(' ')}
    >
      {/* ── Tier 1: Header (Filename & Size with Status Icon) ─────────── */}
      <div className="flex items-start justify-between gap-2 min-w-0 w-full">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          {isOutbound ? (
            <ArrowUpRight
              size={16}
              strokeWidth={2}
              className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5"
              aria-label={t?.ariaOutbound ?? 'Outbound transmission'}
            />
          ) : (
            <ArrowDownLeft
              size={16}
              strokeWidth={2}
              className="text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5"
              aria-label={t?.ariaInbound ?? 'Inbound reception'}
            />
          )}
          <span
            className="flex-1 min-w-0 font-mono text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 break-all line-clamp-2 leading-snug"
            title={fileName}
          >
            {fileName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          <span className={`text-xs font-mono font-semibold ${status === 'COMPLETED' ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-600 dark:text-zinc-400'}`}>
            {formatBytes(fileSize)}
          </span>
          {status === 'COMPLETED' && !isForceSaved && (
            <CheckCircle2 size={15} strokeWidth={2} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          {status === 'COMPLETED' && isForceSaved && (
            <AlertTriangle size={15} strokeWidth={2} className="text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          {status === 'FAILED' && (
            <AlertTriangle size={15} strokeWidth={2} className="text-red-600 dark:text-red-400 shrink-0" />
          )}
          {status === 'INTERRUPTED' && (
            <WifiOff size={14} strokeWidth={2} className="text-amber-600 dark:text-amber-400 shrink-0 animate-pulse" />
          )}
          {status === 'TRANSFERRING' && (
            <Loader2 size={13} strokeWidth={2} className="animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
        </div>
      </div>

      {/* ── Tier 2: Tactical Badges (Wrapping Anti-Truncation) ───────── */}
      {(isFolder || isResumed || (crc32 && status === 'COMPLETED') || status === 'QUEUED') && (
        <div className="flex flex-wrap items-center gap-1.5 mt-1 max-w-full">
          {isFolder && (
            <span className="text-[9px] font-mono border border-cyan-600/50 bg-cyan-50/70 text-cyan-800 dark:border-cyan-500/50 dark:bg-cyan-950/60 dark:text-cyan-300 px-2 py-0.5 rounded-none flex items-center gap-1 font-bold shadow-xs">
              <FolderArchive size={11} className="shrink-0" />
              <span className="hidden sm:inline">
                {(t?.badgeRawFolder ?? 'RAW FOLDER // {count} FILES // 0% COMPRESSION').replace('{count}', String(bundleFileCount || 'DIR'))}
              </span>
              <span className="sm:hidden">
                {(t?.badgeRawFolderShort ?? 'RAW // {count} FILES').replace('{count}', String(bundleFileCount || 'DIR'))}
              </span>
            </span>
          )}

          {crc32 && status === 'COMPLETED' && (
            <span className="text-[9px] font-mono border border-emerald-600/50 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 rounded-none flex items-center gap-1 font-bold shadow-xs">
              <ShieldCheck size={11} className="shrink-0" />
              {(t?.badgeRawVerified ?? '100% RAW // 0% COMPRESSION // CRC32 #{hash}').replace('{hash}', crc32)}
            </span>
          )}

          {isResumed && (
            <span className="text-[9px] font-mono border border-amber-600/50 bg-amber-50/70 text-amber-800 dark:border-amber-500/50 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-none flex items-center gap-1 font-bold shadow-xs">
              <RotateCcw size={11} className="shrink-0" />
              <span className="hidden sm:inline">
                {(t?.badgeAutoResumed ?? 'AUTO-RESUMED @ {percent}%').replace(
                  '{percent}',
                  String(Math.min(99, Math.max(1, Math.round(((resumedFromOffset || 0) / (fileSize || 1)) * 100))))
                )}
              </span>
              <span className="sm:hidden">
                {(t?.badgeAutoResumedShort ?? 'RESUMED {percent}%').replace(
                  '{percent}',
                  String(Math.min(99, Math.max(1, Math.round(((resumedFromOffset || 0) / (fileSize || 1)) * 100))))
                )}
              </span>
            </span>
          )}

          {status === 'QUEUED' && (
            <span className="text-[9px] font-mono text-amber-700 bg-amber-50/60 border border-amber-600/40 px-2 py-0.5 rounded-none tracking-widest dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-500/40 font-bold">
              {t?.badgeQueued ?? 'QUEUED'}
            </span>
          )}
        </div>
      )}

      {/* ── Tier 3: Progress Bar & Transparent Status & Controls ──────── */}
      <div
        className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-none overflow-hidden mt-1.5"
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full transition-all duration-150 ease-out ${progressColor}`}
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0 pt-0.5">
        <span className={`text-[10px] sm:text-[11px] leading-tight font-mono ${
          status === 'COMPLETED' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' :
          status === 'FAILED' ? 'text-red-700 dark:text-red-400 font-semibold' :
          status === 'QUARANTINED' ? (quarantineReason === 'DANGEROUS_FILE' ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-red-700 dark:text-red-400 font-semibold') :
          status === 'INTERRUPTED' ? 'text-amber-700 dark:text-amber-400 font-bold' :
          status === 'PAUSED' ? 'text-zinc-500 dark:text-zinc-400' :
          status === 'TRANSFERRING' ? 'text-zinc-600 dark:text-zinc-400' : 'text-amber-700 dark:text-amber-400'
        }`}>
          {status === 'COMPLETED'
            ? isForceSaved
              ? (t?.statusSavedUnverified ?? 'SAVED (UNVERIFIED // FORCE SAVE)')
              : (t?.statusCompletedVerified ?? 'VERIFIED 100% RAW (UNCOMPRESSED BIT-PERFECT) // IDENTICAL SIZE')
            : status === 'FAILED'
            ? isDiscarded
              ? (t?.statusDiscarded ?? 'PURGED // DISCARDED FROM RAM')
              : (t?.statusFailed ?? 'FAILED // TRANSFER_ERROR')
            : status === 'QUARANTINED'
            ? quarantineReason === 'DANGEROUS_FILE'
              ? (t?.statusQuarantinedExe ?? 'HOLD // EXECUTABLE QUARANTINED')
              : (t?.statusQuarantinedCorrupt ?? 'INTEGRITY ALERT // HASH MISMATCH')
            : status === 'INTERRUPTED'
            ? (
                <>
                  <span className="hidden sm:inline">
                    {(t?.statusInterrupted ?? 'PAUSED (SIGNAL LOST) — AWAITING AUTO-RESUME @ {percent}%').replace('{percent}', String(progress))}
                  </span>
                  <span className="sm:hidden">
                    {(t?.statusInterruptedShort ?? 'AUTO-RESUMING @ {percent}%').replace('{percent}', String(progress))}
                  </span>
                </>
              )
            : status === 'PAUSED'
            ? (t?.statusPaused ?? 'PAUSED BY USER')
            : status === 'TRANSFERRING'
            ? `${t?.statusTransferring ?? 'TRANSFERRING'} ${progress}%`
            : (t?.statusQueued ?? 'QUEUED // PENDING_TRANSFER')}
        </span>

        {/* Action Controls for Pause / Resume / Sender Retry */}
        <div className="flex items-center gap-1.5 shrink-0">
          {status === 'TRANSFERRING' && onPause && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onPause()
              }}
              className="px-2 py-1 text-[10px] font-mono border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-none flex items-center gap-1 cursor-pointer transition-all active:scale-95"
            >
              <Pause size={10} />
              <span>{t?.btnPause ?? 'PAUSE'}</span>
            </button>
          )}

          {status === 'PAUSED' && onResume && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onResume()
              }}
              className="px-2 py-1 text-[10px] font-mono border border-emerald-600/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-500/50 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white rounded-none flex items-center gap-1 cursor-pointer transition-all active:scale-95"
            >
              <Play size={10} />
              <span>{t?.btnResume ?? 'RESUME'}</span>
            </button>
          )}

          {(status === 'FAILED' || status === 'INTERRUPTED') && isOutbound && onRetry && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRetry()
              }}
              className="min-h-[34px] px-3 py-1 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white rounded-none flex items-center gap-1 cursor-pointer shadow-xs active:scale-95"
            >
              <RotateCcw size={12} strokeWidth={2} />
              <span>{t?.btnRetry ?? 'CONTINUE TO 100% RAW'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ── Quarantine Guard: Dangerous Executable ─────────────────────── */}
      {status === 'QUARANTINED' && quarantineReason === 'DANGEROUS_FILE' && (
        <div className="mt-2.5 p-3 sm:p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-none space-y-2.5 font-mono text-[10px] sm:text-[11px]">
          <div className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300 font-semibold leading-tight break-words">
            <ShieldAlert size={15} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>{t?.quarantineExeWarning ?? 'POTENTIALLY HAZARDOUS EXECUTABLE DETECTED. AUTO-DOWNLOAD SUSPENDED.'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onAllowSave?.()
              }}
              className="min-h-[38px] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white rounded-none transition-all duration-100 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
            >
              <Download size={13} strokeWidth={2} />
              <span>{t?.btnAllowSave ?? 'ALLOW SAVE'}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDiscard?.()
              }}
              className="min-h-[38px] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-none transition-all duration-100 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
            >
              <Trash2 size={13} strokeWidth={2} />
              <span>{t?.btnDiscard ?? 'DISCARD'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Quarantine Guard: Integrity Mismatch Transparent Box ─────── */}
      {status === 'QUARANTINED' && quarantineReason === 'INTEGRITY_MISMATCH' && (
        <div className="mt-2.5 p-3 sm:p-3.5 bg-red-50/90 dark:bg-red-950/50 border border-red-400 dark:border-red-700 rounded-none space-y-2.5 font-mono text-[10px] sm:text-[11px] shadow-sm">
          <div className="flex items-start gap-2 text-red-900 dark:text-red-200 font-bold leading-snug">
            <AlertOctagon size={16} className="shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
            <span>{t?.integrityAlertTitle ?? 'PERINGATAN INTEGRITAS: DATA TIDAK 100% IDENTIK (0% KOMPRESI, NAMUN ADA SELISIH PAKET JARINGAN)'}</span>
          </div>

          <div className="p-2.5 bg-white/80 dark:bg-zinc-900/80 border border-red-200 dark:border-red-900/60 rounded-none space-y-1.5 text-zinc-800 dark:text-zinc-200">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span>
                {(t?.integrityAlertReceived ?? 'Ukuran Diterima: {received} dari {total} ({percent}% Utuh)')
                  .replace('{received}', formatBytes(receivedBytes ?? 0))
                  .replace('{total}', formatBytes(totalBytes ?? fileSize))
                  .replace('{percent}', String(Math.min(100, Math.round(((receivedBytes ?? 0) / (totalBytes || fileSize || 1)) * 100))))}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap font-semibold text-red-700 dark:text-red-400">
              <span>
                {(t?.integrityAlertCrc ?? 'Cek CRC32: Pengirim [#{expected}] vs Penerima [#{computed}]')
                  .replace('{expected}', expectedCrc32 || 'UNKNOWN')
                  .replace('{computed}', crc32 || 'UNKNOWN')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!isOutbound && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onForceSave?.()
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-amber-600 hover:bg-amber-500 text-white rounded-none transition-all duration-100 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                >
                  <Download size={13} strokeWidth={2} />
                  <span>{t?.btnForceSave ?? 'TETAP SIMPAN'}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDiscard?.()
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-red-600 hover:bg-red-500 text-white rounded-none transition-all duration-100 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                >
                  <Trash2 size={13} strokeWidth={2} />
                  <span>{t?.btnDiscard ?? 'HAPUS DARI RAM'}</span>
                </button>
              </>
            )}

            {isOutbound && onRetry && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onRetry?.()
                }}
                className="min-h-[38px] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white rounded-none transition-all duration-100 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
              >
                <RotateCcw size={13} strokeWidth={2} />
                <span>{t?.btnRetry ?? 'CONTINUE TO 100% RAW'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

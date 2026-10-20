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
  fileName: string
  fileSize: number
  progress: number
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED' | 'QUARANTINED' | 'INTERRUPTED' | 'PAUSED'
  direction: 'OUTBOUND' | 'INBOUND'
  crc32?: string
  expectedCrc32?: string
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
        'bg-zinc-50 border rounded-sm p-2.5 sm:p-3 space-y-2 dark:bg-zinc-900/80 min-w-0',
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
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isOutbound ? (
            <ArrowUpRight
              size={14}
              strokeWidth={1.75}
              className="text-emerald-700 dark:text-emerald-400 shrink-0"
              aria-label={t?.ariaOutbound ?? 'Outbound transmission'}
            />
          ) : (
            <ArrowDownLeft
              size={14}
              strokeWidth={1.75}
              className="text-zinc-500 dark:text-zinc-400 shrink-0"
              aria-label={t?.ariaInbound ?? 'Inbound reception'}
            />
          )}
          <span className="text-[11px] text-zinc-800 dark:text-zinc-200 truncate font-mono">{fileName}</span>
        </div>
        <div className="flex items-center flex-wrap gap-1.5 shrink-0 justify-end">
          {isFolder && (
            <span className="text-[9px] font-mono border border-cyan-600/50 bg-cyan-50/60 text-cyan-800 dark:border-cyan-500/50 dark:bg-cyan-950/50 dark:text-cyan-300 px-1.5 py-0.5 rounded-none shrink-0 flex items-center gap-1 font-bold">
              <FolderArchive size={10} className="shrink-0" />
              {(t?.badgeRawFolder ?? 'RAW FOLDER // {count} FILES // 0% COMPRESSION').replace('{count}', String(bundleFileCount || 'DIR'))}
            </span>
          )}
          {isResumed && (
            <span className="text-[9px] font-mono border border-emerald-600/50 bg-emerald-50/60 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-950/50 dark:text-emerald-300 px-1.5 py-0.5 rounded-none shrink-0 flex items-center gap-1 font-bold">
              <RotateCcw size={10} className="shrink-0" />
              {(t?.badgeAutoResumed ?? 'AUTO-RESUMED @ {percent}%').replace(
                '{percent}',
                String(Math.min(99, Math.max(1, Math.round(((resumedFromOffset || 0) / (fileSize || 1)) * 100))))
              )}
            </span>
          )}
          {crc32 && status === 'COMPLETED' && (
            <span className="text-[9px] font-mono border border-emerald-600/50 text-emerald-700 dark:border-emerald-500/50 dark:text-emerald-400 px-1 py-0.2 rounded-none shrink-0 flex items-center gap-1">
              <ShieldCheck size={10} className="shrink-0" />
              CRC32 #{crc32}
            </span>
          )}
          <span className={`text-[10px] ${status === 'COMPLETED' ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-500'}`}>
            {formatBytes(fileSize)}
          </span>
          {status === 'COMPLETED' && !isForceSaved && (
            <CheckCircle2 size={14} strokeWidth={1.75} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
          )}
          {status === 'COMPLETED' && isForceSaved && (
            <AlertTriangle size={14} strokeWidth={1.75} className="text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          {status === 'FAILED' && (
            <AlertTriangle size={14} strokeWidth={1.75} className="text-red-700 dark:text-red-400 shrink-0" />
          )}
          {status === 'INTERRUPTED' && (
            <WifiOff size={13} strokeWidth={1.75} className="text-amber-600 dark:text-amber-400 shrink-0 animate-pulse" />
          )}
          {status === 'QUEUED' && (
            <span className="text-[9px] text-amber-700 border border-amber-600/40 px-1 py-0.5 rounded-none tracking-widest dark:text-amber-400 dark:border-amber-500/40 shrink-0">
              {t?.badgeQueued ?? 'QUEUED'}
            </span>
          )}
        </div>
      </div>

      <div
        className="w-full h-1 bg-zinc-200 dark:bg-zinc-800 rounded-none overflow-hidden"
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

      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
        <span className={`text-[10px] truncate ${
          status === 'COMPLETED' ? 'text-emerald-700 dark:text-emerald-400' :
          status === 'FAILED' ? 'text-red-700 dark:text-red-400' :
          status === 'QUARANTINED' ? (quarantineReason === 'DANGEROUS_FILE' ? 'text-amber-700 dark:text-amber-400' : 'text-red-700 dark:text-red-400') :
          status === 'INTERRUPTED' ? 'text-amber-700 dark:text-amber-400 font-bold' :
          status === 'PAUSED' ? 'text-zinc-500 dark:text-zinc-400' :
          status === 'TRANSFERRING' ? 'text-zinc-600 dark:text-zinc-400' : 'text-amber-700 dark:text-amber-400'
        }`}>
          {status === 'COMPLETED'
            ? isForceSaved
              ? (t?.statusSavedUnverified ?? 'SAVED (UNVERIFIED // FORCE SAVE)')
              : (t?.statusCompleted ?? 'COMPLETED // SAVED_TO_DISK')
            : status === 'FAILED'
            ? isDiscarded
              ? (t?.statusDiscarded ?? 'PURGED // DISCARDED FROM RAM')
              : (t?.statusFailed ?? 'FAILED // TRANSFER_ERROR')
            : status === 'QUARANTINED'
            ? quarantineReason === 'DANGEROUS_FILE'
              ? (t?.statusQuarantinedExe ?? 'HOLD // EXECUTABLE QUARANTINED')
              : (t?.statusQuarantinedCorrupt ?? 'INTEGRITY ALERT // HASH MISMATCH')
            : status === 'INTERRUPTED'
            ? (t?.statusInterrupted ?? 'PAUSED (SIGNAL LOST) — AWAITING AUTO-RESUME @ {percent}%').replace('{percent}', String(progress))
            : status === 'PAUSED'
            ? (t?.statusPaused ?? 'PAUSED BY USER')
            : status === 'TRANSFERRING'
            ? `${t?.statusTransferring ?? 'TRANSFERRING'} ${progress}%`
            : (t?.statusQueued ?? 'QUEUED // PENDING_TRANSFER')}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {status === 'TRANSFERRING' && onPause && (
            <button
              type="button"
              onClick={onPause}
              className="px-2 py-0.5 text-[9px] font-mono border border-zinc-400 text-zinc-700 hover:bg-zinc-200 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800 rounded-none flex items-center gap-1 cursor-pointer transition-colors"
              title={t?.btnPause ?? 'PAUSE'}
            >
              <Pause size={10} />
              <span>{t?.btnPause ?? 'PAUSE'}</span>
            </button>
          )}
          {(status === 'PAUSED' || status === 'INTERRUPTED') && onResume && (
            <button
              type="button"
              onClick={onResume}
              className="px-2 py-0.5 text-[9px] font-mono border border-emerald-600 text-emerald-800 bg-emerald-50 hover:bg-emerald-600 hover:text-white dark:border-emerald-500 dark:text-emerald-300 dark:bg-emerald-950/40 dark:hover:bg-emerald-500 dark:hover:text-zinc-950 rounded-none flex items-center gap-1 cursor-pointer transition-colors font-bold"
              title={t?.btnResume ?? 'RESUME'}
            >
              <Play size={10} />
              <span>{t?.btnResume ?? 'RESUME'}</span>
            </button>
          )}
          {status === 'TRANSFERRING' && (
            <Loader2 size={12} strokeWidth={1.75} className="animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
          )}
        </div>
      </div>

      {/* Quarantine Guard Action Boxes */}
      {status === 'QUARANTINED' && quarantineReason === 'DANGEROUS_FILE' && (
        <div className="mt-2 p-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-none space-y-2 font-mono text-[10px]">
          <div className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300 font-semibold leading-tight">
            <ShieldAlert size={14} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>{t?.quarantineExeWarning ?? 'POTENTIALLY HAZARDOUS EXECUTABLE DETECTED. AUTO-DOWNLOAD SUSPENDED.'}</span>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onAllowSave}
              className="px-2.5 py-1 text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-none transition-all duration-100 flex items-center gap-1 cursor-pointer"
            >
              <Download size={11} strokeWidth={2} />
              {t?.btnAllowSave ?? 'ALLOW SAVE'}
            </button>
            <button
              type="button"
              onClick={onDiscard}
              className="px-2.5 py-1 text-[10px] font-semibold bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-none transition-all duration-100 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 size={11} strokeWidth={2} />
              {t?.btnDiscard ?? 'DISCARD'}
            </button>
          </div>
        </div>
      )}

      {status === 'QUARANTINED' && quarantineReason === 'INTEGRITY_MISMATCH' && (
        <div className="mt-2 p-2 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-700/80 rounded-none space-y-2 font-mono text-[10px]">
          <div className="flex items-start gap-1.5 text-red-800 dark:text-red-300 font-semibold leading-tight">
            <AlertOctagon size={14} className="shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
            <span>
              {(t?.quarantineCorruptWarning ?? 'EXPECTED: #{expected} | COMPUTED: #{computed} (DATA MUTATION DETECTED)')
                .replace('{expected}', expectedCrc32 || 'UNKNOWN')
                .replace('{computed}', crc32 || 'UNKNOWN')}
            </span>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onDiscard}
              className="px-2.5 py-1 text-[10px] font-semibold bg-red-600 hover:bg-red-500 text-white rounded-none transition-all duration-100 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 size={11} strokeWidth={2} />
              {t?.btnDiscard ?? 'DISCARD'}
            </button>
            <button
              type="button"
              onClick={onForceSave}
              className="px-2.5 py-1 text-[10px] font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-none transition-all duration-100 flex items-center gap-1 cursor-pointer"
            >
              <Download size={11} strokeWidth={2} />
              {t?.btnForceSave ?? 'FORCE SAVE'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

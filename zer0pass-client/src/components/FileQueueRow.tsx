import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Eye,
  Flame,
  FolderArchive,
  Loader2,
  Lock,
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
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED' | 'QUARANTINED' | 'INTERRUPTED' | 'PAUSED' | 'INCINERATED'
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
  isBurnVault?: boolean
  burnDuration?: number
  peerLabel?: string
  onAllowSave?: () => void
  onDiscard?: () => void
  onForceSave?: () => void
  onRetry?: () => void
  onPause?: () => void
  onResume?: () => void
  onOpenBurnVault?: () => void
  onIncinerateBurnVault?: () => void
  onRemove?: () => void
  t?: TranslationSchema['modeB']['queue']
  techDetailsT?: TranslationSchema['modeB']['techDetails']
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
  isBurnVault,
  burnDuration,
  peerLabel,
  onAllowSave,
  onDiscard,
  onForceSave,
  onRetry,
  onPause,
  onResume,
  onOpenBurnVault,
  onIncinerateBurnVault,
  onRemove,
  t,
  techDetailsT,
}: FileQueueRowProps) {
  const isOutbound = direction === 'OUTBOUND'
  const [showTechDetails, setShowTechDetails] = useState(false)
  const [injecting, setInjecting] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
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
      ? 'bg-red-500'
      : status === 'INCINERATED'
      ? 'bg-zinc-500'
      : status === 'QUARANTINED'
      ? quarantineReason === 'DANGEROUS_FILE'
        ? 'bg-amber-500'
        : 'bg-red-500'
      : status === 'INTERRUPTED'
      ? 'bg-amber-500 animate-pulse'
      : status === 'PAUSED'
      ? 'bg-zinc-400 dark:bg-zinc-600'
      : status === 'COMPLETED'
      ? isBurnVault
        ? 'bg-amber-500'
        : 'bg-emerald-500'
      : 'bg-emerald-500'

  return (
    <div
      className={[
        'bg-white dark:bg-zinc-900/90 border rounded-xl p-3.5 sm:p-4 transition-all duration-150 min-w-0 w-full',
        injecting ? 'animate-tactical-inject' : '',
        status === 'INCINERATED'
          ? 'border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-950/40 opacity-70'
          : isBurnVault && status === 'COMPLETED'
          ? 'border-amber-300 dark:border-amber-600/50 bg-amber-50/20 dark:bg-amber-950/20'
          : status === 'QUARANTINED'
          ? quarantineReason === 'DANGEROUS_FILE'
            ? 'border-amber-400 dark:border-amber-600/60 bg-amber-50/30 dark:bg-amber-950/20'
            : 'border-red-400 dark:border-red-600/60 bg-red-50/30 dark:bg-red-950/20'
          : status === 'INTERRUPTED'
          ? 'border-amber-300 dark:border-amber-600/50 bg-amber-50/20 dark:bg-amber-950/20'
          : status === 'PAUSED'
          ? 'border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/60'
          : 'border-zinc-200 dark:border-zinc-800 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700',
      ].join(' ')}
    >
      {/* ── TINGKAT 1: Ikon + Nama Berkas + Aksi Kontekstual ── */}
      <div className="flex items-center justify-between gap-2.5 min-w-0 w-full">
        {/* Kiri: Kotak Ikon Vektor + Nama Berkas */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
            isBurnVault
              ? 'bg-amber-100/70 border-amber-300/80 text-amber-700 dark:bg-amber-950/50 dark:border-amber-600/40 dark:text-amber-400'
              : isOutbound
              ? 'bg-emerald-100/70 border-emerald-300/80 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-600/40 dark:text-emerald-400'
              : 'bg-zinc-100 border-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300'
          }`}>
            {isBurnVault ? (
              <Flame className="w-4 h-4" />
            ) : isOutbound ? (
              <ArrowUpRight className="w-4 h-4" />
            ) : (
              <ArrowDownLeft className="w-4 h-4" />
            )}
          </div>

          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isFolder && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-cyan-100 dark:bg-cyan-950/60 border border-cyan-300 dark:border-cyan-700/60 text-cyan-700 dark:text-cyan-400 text-[10px] font-mono tabular-nums shrink-0">
                <FolderArchive className="w-3 h-3" />
                {bundleFileCount ? <span>{bundleFileCount}</span> : null}
              </span>
            )}
            <span
              className={`text-xs sm:text-sm font-medium truncate min-w-0 leading-snug ${
                status === 'INCINERATED'
                  ? 'line-through text-zinc-400 dark:text-zinc-600'
                  : 'text-zinc-900 dark:text-zinc-100'
              }`}
              title={fileName}
            >
              {fileName}
            </span>
          </div>
        </div>

        {/* Kanan: Tombol Aksi Kontekstual & Toggle Detail Teknis */}
        <div className="flex items-center gap-1.5 shrink-0 ml-1">
          {/* Status Indicator Icon */}
          {status === 'COMPLETED' && !isBurnVault && (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          )}
          {status === 'TRANSFERRING' && (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-500 shrink-0" />
          )}
          {status === 'INTERRUPTED' && (
            <WifiOff className="w-4 h-4 text-amber-500 shrink-0 animate-pulse" />
          )}
          {status === 'PAUSED' && !onResume && (
            <Pause className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
          )}

          {/* Burn Vault Action: View Content */}
          {!isOutbound && isBurnVault && status === 'COMPLETED' && onOpenBurnVault && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenBurnVault()
              }}
              className="min-h-[34px] sm:min-h-[28px] h-8 sm:h-7 px-3 sm:px-2.5 rounded-lg sm:rounded-md text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
              title={t?.btnOpenVault ?? 'View Content'}
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="text-xs font-medium">{t?.btnOpenVault ?? 'View Content'}</span>
            </button>
          )}

          {!isOutbound && isBurnVault && status === 'COMPLETED' && onIncinerateBurnVault && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onIncinerateBurnVault()
              }}
              className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] h-8 w-8 sm:h-7 sm:w-7 rounded-lg sm:rounded-md text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-300 dark:border-red-800 flex items-center justify-center cursor-pointer transition-all active:scale-95"
              title={t?.btnIncinerateNow ?? 'Destroy Now'}
            >
              <Flame className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Transfer Pause / Resume Controls */}
          {status === 'TRANSFERRING' && onPause && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onPause()
              }}
              className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] h-8 w-8 sm:h-7 sm:w-7 text-xs rounded-lg sm:rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer transition-all active:scale-95"
              title={t?.btnPause ?? 'Pause'}
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
          )}

          {status === 'PAUSED' && onResume && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onResume()
              }}
              className="min-h-[34px] sm:min-h-[28px] h-8 sm:h-7 px-3 sm:px-2.5 text-xs font-semibold rounded-lg sm:rounded-md border border-emerald-400 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/80 flex items-center gap-1.5 cursor-pointer transition-all shadow-xs active:scale-95"
              title={t?.btnResume ?? 'Resume'}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{t?.btnResume ?? 'Resume'}</span>
            </button>
          )}

          {/* Outbound Retry when interrupted */}
          {(status === 'FAILED' || status === 'INTERRUPTED') && isOutbound && onRetry && !quarantineReason && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRetry()
              }}
              className="min-h-[34px] sm:min-h-[28px] h-8 sm:h-7 px-3 sm:px-2.5 rounded-lg sm:rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="text-xs font-medium">{t?.btnRetry ?? 'Resume'}</span>
            </button>
          )}

          {/* Remove / Delete File Item from queue */}
          {onRemove && (status === 'COMPLETED' || status === 'FAILED' || status === 'INTERRUPTED' || status === 'PAUSED' || status === 'INCINERATED') && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRemove()
              }}
              className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] h-8 w-8 sm:h-7 sm:w-7 rounded-lg sm:rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-transparent hover:border-red-200 dark:hover:border-red-900/60 flex items-center justify-center cursor-pointer transition-all active:scale-95"
              title={t?.btnRemoveItem ?? 'Hapus dari antrean'}
              aria-label={t?.btnRemoveItem ?? 'Hapus dari antrean'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Technical Details Toggle */}
          <button
            type="button"
            onClick={() => setShowTechDetails((prev) => !prev)}
            className="min-h-[34px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] h-8 sm:h-7 px-1.5 rounded-lg sm:rounded-md text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors flex items-center justify-center cursor-pointer"
            title={showTechDetails ? (techDetailsT?.btnHide ?? 'Hide Details') : (techDetailsT?.btnShow ?? 'Technical Details')}
          >
            {showTechDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* ── TINGKAT 2: Progress Bar & Info Metrik (Ukuran + Status + Peer Label) ── */}
      <div className="mt-2.5 w-full">
        <div
          className="w-full h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full transition-all duration-150 ease-out rounded-full ${progressColor}`}
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
            {status === 'TRANSFERRING' && (
              <>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{progress}%</span>
                <span className="text-zinc-300 dark:text-zinc-700">•</span>
                <span>{formatBytes(receivedBytes ?? Math.round((progress / 100) * fileSize))} / {formatBytes(fileSize)}</span>
              </>
            )}
            {status === 'COMPLETED' && (
              <>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {isBurnVault
                    ? (t?.badgeBurnVault ?? 'Sekali Lihat • {duration}s').replace('{duration}', String(burnDuration || 30))
                    : isForceSaved
                    ? (t?.statusSavedUnverified ?? 'Tersimpan (Simpan Paksa)')
                    : (t?.statusCompletedVerified ?? 'Selesai 100% • Kualitas Asli')}
                </span>
                <span className="text-zinc-300 dark:text-zinc-700">•</span>
                <span>{formatBytes(fileSize)}</span>
              </>
            )}
            {status === 'PAUSED' && (
              <span className="text-zinc-600 dark:text-zinc-400 font-medium">
                {(t?.statusPaused ?? 'Terjeda di {percent}% • Klik Lanjut untuk menyambung').replace('{percent}', String(progress))}
              </span>
            )}
            {status === 'INTERRUPTED' && (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                {(t?.statusInterrupted ?? 'Terputus di {percent}% • Klik Lanjut untuk menyambung').replace('{percent}', String(progress))}
              </span>
            )}
            {status === 'FAILED' && (
              <span className="text-red-600 dark:text-red-400 font-medium">
                {isDiscarded ? (t?.statusDiscarded ?? 'Dibuang dari memori') : (t?.statusFailed ?? 'Transfer Gagal')}
              </span>
            )}
            {status === 'QUARANTINED' && (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                {quarantineReason === 'DANGEROUS_FILE'
                  ? (t?.statusQuarantinedExe ?? 'Tertahan • File executable dibatasi')
                  : (t?.statusQuarantinedCorrupt ?? 'Peringatan Integritas • Data tidak cocok')}
              </span>
            )}
            {status === 'INCINERATED' && (
              <span className="text-zinc-500 font-medium">
                {t?.statusIncinerated ?? 'Hangus • 0 Byte di RAM'}
              </span>
            )}
            {status === 'QUEUED' && (
              <span className="text-zinc-500 font-medium">
                {t?.statusQueued ?? 'Dalam Antrean'}
              </span>
            )}
          </div>

          {peerLabel && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700/80 shrink-0">
              {isOutbound
                ? (t?.targetPrefix ? t.targetPrefix.replace('{name}', peerLabel) : `Ke: ${peerLabel}`)
                : (t?.senderPrefix ? t.senderPrefix.replace('{name}', peerLabel) : `Dari: ${peerLabel}`)}
            </span>
          )}
        </div>
      </div>

      {/* ── PANEL DETAIL & AUDIT (4-Grid Desktop / 2x2 Mobile) ── */}
      {showTechDetails && (
        <div className="mt-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/80 text-xs">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {/* Card 1: Integritas Data */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{techDetailsT?.integrityLabel ?? 'Integritas Data'}</span>
              </div>
              <div className="text-[11px] font-mono font-semibold text-zinc-800 dark:text-zinc-200 break-all leading-tight">
                {crc32 || expectedCrc32 ? (
                  (techDetailsT?.integrityMatched ?? 'CRC32 Cocok (#{hash})').replace(
                    '{hash}',
                    (crc32 || expectedCrc32 || '').slice(0, 8)
                  )
                ) : (
                  <span className="text-zinc-400 font-normal">
                    {techDetailsT?.integrityPending ?? 'Menunggu...'}
                  </span>
                )}
              </div>
            </div>

            {/* Card 2: Mode Kualitas */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{techDetailsT?.qualityLabel ?? 'Mode Kualitas'}</span>
              </div>
              <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 leading-tight">
                {techDetailsT?.qualityValue ?? '100% Asli (Tanpa Kompresi)'}
              </div>
            </div>

            {/* Card 3: Posisi Byte */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
                <Cpu className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                <span>{techDetailsT?.bytePosLabel ?? 'Posisi Byte'}</span>
              </div>
              <div className="text-[11px] font-mono text-zinc-800 dark:text-zinc-200 leading-tight">
                {status === 'COMPLETED' ? (
                  `${formatBytes(fileSize)} / ${formatBytes(fileSize)}`
                ) : (
                  `${formatBytes(receivedBytes ?? Math.round((progress / 100) * fileSize))} / ${formatBytes(fileSize)}`
                )}
                <div className="text-[10px] text-zinc-400 font-normal">
                  {isResumed && resumedFromOffset !== undefined && resumedFromOffset > 0 ? (
                    `Lanjut dari ${formatBytes(resumedFromOffset)}`
                  ) : (
                    `(${(receivedBytes ?? Math.round((progress / 100) * fileSize)).toLocaleString()} B)`
                  )}
                </div>
              </div>
            </div>

            {/* Card 4: Jalur P2P */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
                <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{techDetailsT?.p2pPathLabel ?? 'Jalur P2P'}</span>
              </div>
              <div className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 leading-tight">
                {techDetailsT?.p2pPathValue ?? 'WebRTC Langsung (RAM-Safe)'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PANEL PERINGATAN / DARURAT: DANGEROUS_FILE ── */}
      {status === 'QUARANTINED' && quarantineReason === 'DANGEROUS_FILE' && (
        <div className="mt-3 p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-xl space-y-3">
          <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300 text-xs font-medium">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>{t?.quarantineExeWarning ?? 'Executable file detected. Manual confirmation required before saving.'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onAllowSave?.()
              }}
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t?.btnAllowSave ?? 'Save File'}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDiscard?.()
              }}
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t?.btnDiscard ?? 'Discard'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── PANEL PERINGATAN / DARURAT: INTEGRITY_MISMATCH ── */}
      {status === 'QUARANTINED' && quarantineReason === 'INTEGRITY_MISMATCH' && (
        <div className="mt-3 p-3.5 bg-red-50/90 dark:bg-red-950/50 border border-red-300 dark:border-red-800 rounded-xl space-y-3">
          <div className="flex items-start gap-2 text-red-900 dark:text-red-200 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
            <span>{t?.integrityAlertTitle ?? 'Integrity Alert: Data discrepancy detected during transfer'}</span>
          </div>

          <div className="p-2.5 bg-white/90 dark:bg-zinc-900/90 border border-red-200 dark:border-red-900/60 rounded-lg space-y-1 text-xs text-zinc-700 dark:text-zinc-300 min-w-0 break-words">
            <div className="font-mono text-[11px] break-words leading-snug">
              {(t?.integrityAlertReceived ?? 'Received: {received} of {total} ({percent}% Complete)')
                .replace('{received}', formatBytes(receivedBytes ?? 0))
                .replace('{total}', formatBytes(totalBytes ?? fileSize))
                .replace('{percent}', String(Math.min(100, Math.round(((receivedBytes ?? 0) / (totalBytes || fileSize || 1)) * 100))))}
            </div>
            <div className="font-mono text-[11px] font-medium text-red-600 dark:text-red-400 break-all min-w-0">
              {(t?.integrityAlertCrc ?? 'CRC32 Check: Sender [{expected}] vs Receiver [{computed}]')
                .replace('{expected}', expectedCrc32 || 'UNKNOWN')
                .replace('{computed}', crc32 || 'UNKNOWN')}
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
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t?.btnForceSave ?? 'Keep & Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDiscard?.()
                  }}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-red-600 hover:bg-red-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t?.btnDiscard ?? 'Discard'}</span>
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
                className="h-9 px-3.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t?.btnRetry ?? 'Resume to 100% RAW'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

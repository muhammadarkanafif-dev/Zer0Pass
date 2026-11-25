import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Clock,
  Eye,
  Flame,
  Lock,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface BurnVaultModalProps {
  isOpen: boolean
  fileId: string
  fileName: string
  fileType: string
  blob: Blob | null
  roomId: string
  burnDuration: number // seconds: 15, 30, 60, 180
  onIncinerate: (fileId: string) => void
  onClose: () => void
  t?: TranslationSchema['modeB']['burnVault']
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function BurnVaultModal({
  isOpen,
  fileId,
  fileName,
  fileType,
  blob,
  roomId,
  burnDuration,
  onIncinerate,
  onClose,
  t,
}: BurnVaultModalProps) {
  const [timeLeft, setTimeLeft] = useState<number>(burnDuration)
  const [isShielded, setIsShielded] = useState<boolean>(false)
  const [isHoldingReveal, setIsHoldingReveal] = useState<boolean>(false)
  const [isMultiTouchBlocked, setIsMultiTouchBlocked] = useState<boolean>(false)
  const [isKeyBlocked, setIsKeyBlocked] = useState<boolean>(false)
  const [isVideoMuted, setIsVideoMuted] = useState<boolean>(true)
  const [textContent, setTextContent] = useState<string | null>(null)
  const [liveTimestamp, setLiveTimestamp] = useState<string>(() =>
    new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  )

  // Device check for default Spotlight Mode: active on desktop, optional on mobile
  const isMobile = useMemo(() => {
    if (typeof navigator === 'undefined') return false
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  }, [])

  const [isSpotlightMode, setIsSpotlightMode] = useState<boolean>(() => !isMobile)
  const [spotlightPos, setSpotlightPos] = useState<{ x: number; y: number }>({ x: 200, y: 200 })

  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Determine media category
  const lowerName = fileName.toLowerCase()
  const isImage = fileType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(lowerName)
  const isText =
    fileType.startsWith('text/') ||
    fileType === 'application/json' ||
    /\.(txt|json|md|js|ts|tsx|jsx|html|css|py|env|sql|sh|yml|yaml|csv|xml|log|toml)$/i.test(lowerName)
  const isPdf = fileType === 'application/pdf' || lowerName.endsWith('.pdf')
  const isVideo = fileType.startsWith('video/') || /\.(mp4|webm|ogg|mov)$/i.test(lowerName)
  const isAudio = fileType.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(lowerName)

  // In-memory ObjectURL with automatic cleanup
  const objectUrl = useMemo(() => {
    if (!isOpen || !blob) return null
    return URL.createObjectURL(blob)
  }, [isOpen, blob])

  // Forensic RAM Sanitization Helper (Overwrites volatile buffers with zeros)
  const sanitizeVolatileMemory = useCallback(() => {
    // 1. Wipe Canvas image data in RAM
    const canvas = canvasRef.current
    if (canvas) {
      try {
        const ctx = canvas.getContext('2d')
        if (ctx && canvas.width > 0 && canvas.height > 0) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          imgData.data.fill(0)
          ctx.putImageData(imgData, 0, 0)
        }
      } catch {
        // ignore context loss
      }
      canvas.width = 0
      canvas.height = 0
    }
    // 2. Clear RAM text buffer
    setTextContent('')
    // 3. Zero out underlying array buffer if accessible from blob
    if (blob) {
      blob.arrayBuffer().then((buf) => {
        new Uint8Array(buf).fill(0)
      }).catch(() => {})
    }
  }, [blob])

  useEffect(() => {
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
      sanitizeVolatileMemory()
    }
  }, [objectUrl, sanitizeVolatileMemory])

  // Viewer platform fingerprint for watermark
  const platformInfo = useMemo(() => {
    if (typeof navigator === 'undefined') return 'UNKNOWN'
    const ua = navigator.userAgent
    if (/android/i.test(ua)) return 'ANDROID_MOBILE'
    if (/iphone|ipad|ipod/i.test(ua)) return 'IOS_MOBILE'
    if (/windows/i.test(ua)) return 'WINDOWS_DESKTOP'
    if (/macintosh/i.test(ua)) return 'MACOS_DESKTOP'
    if (/linux/i.test(ua)) return 'LINUX_DESKTOP'
    return 'EPHEMERAL_NODE'
  }, [])

  const watermarkString = useMemo(() => {
    return (t?.watermarkText ?? 'ZER0PASS FORENSIC WATERMARK // ROOM: {roomId} // VIEWER: {viewer} // {timestamp} // DO NOT CAPTURE')
      .replace('{roomId}', roomId || 'UNKNOWN')
      .replace('{viewer}', platformInfo)
      .replace('{timestamp}', liveTimestamp)
  }, [t, roomId, platformInfo, liveTimestamp])

  // ── Pertahanan 3: Canvas Pixel Burn-In Watermark (Khusus Foto) ────────────
  useEffect(() => {
    if (!isImage || !blob) return
    const img = new Image()
    const url = URL.createObjectURL(blob)
    img.src = url
    img.onload = () => {
      const canvas = canvasRef.current
      if (!canvas) {
        URL.revokeObjectURL(url)
        return
      }
      canvas.width = img.naturalWidth || 800
      canvas.height = img.naturalHeight || 600
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        return
      }

      // Draw base image pixels
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)

      // Burn in forensic watermark directly into pixel buffer
      ctx.save()
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((-25 * Math.PI) / 180)
      ctx.font = 'bold 18px monospace'
      ctx.fillStyle = 'rgba(239, 68, 68, 0.42)'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'

      const step = 80
      const bound = Math.ceil(Math.max(canvas.width, canvas.height))
      for (let y = -bound; y <= bound; y += step) {
        ctx.fillText(watermarkString, 0, y)
      }
      ctx.restore()
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
    }
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [isImage, blob, watermarkString])

  // Read text file asynchronously into RAM
  useEffect(() => {
    if (!isOpen || !blob || !isText) {
      return
    }
    let isCancelled = false
    blob.text().then((txt) => {
      if (!isCancelled) setTextContent(txt)
    }).catch(() => {
      if (!isCancelled) setTextContent('[ERROR_READING_RAM_TEXT]')
    })
    return () => {
      isCancelled = true
    }
  }, [isOpen, blob, isText])

  // Immediate incineration handler
  const handleSelfDestruct = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
    sanitizeVolatileMemory()
    onIncinerate(fileId)
    onClose()
  }, [fileId, onIncinerate, onClose, objectUrl, sanitizeVolatileMemory])

  // Countdown timer & live watermark clock
  useEffect(() => {
    if (!isOpen) return

    timerRef.current = setInterval(() => {
      setLiveTimestamp(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC')
      setTimeLeft((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current)
          handleSelfDestruct()
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [isOpen, handleSelfDestruct])

  // ── Pertahanan 1: Active Anti-Screenshot & Focus Sensor ───────────────────
  useEffect(() => {
    if (!isOpen) return

    const handleGlobalBlur = () => {
      setIsHoldingReveal(false)
      setIsShielded(true)
    }

    const handleGlobalFocus = () => {
      setIsShielded(false)
      setIsKeyBlocked(false)
    }

    const handleVisibility = () => {
      if (document.hidden) {
        setIsHoldingReveal(false)
        setIsShielded(true)
      } else {
        setIsShielded(false)
        setIsKeyBlocked(false)
      }
    }

    const handleKeyDownCapture = (e: KeyboardEvent) => {
      // Laptop trap: any modifier or screenshot shortcut instantly locks content
      if (
        e.key === 'PrintScreen' ||
        e.key === 'Meta' ||
        e.key === 'Alt' ||
        e.key === 'Control' ||
        e.key === 'Shift' ||
        e.key === 'F12' ||
        (e.ctrlKey && (e.key === 'p' || e.key === 's' || e.key === 'c')) ||
        (e.metaKey && (e.key === 'p' || e.key === 's' || e.key === 'c')) ||
        (e.metaKey && e.shiftKey && (e.key === '3' || e.key === '4' || e.key === 's'))
      ) {
        setIsHoldingReveal(false)
        setIsKeyBlocked(true)
        setIsShielded(true)
      }
    }

    window.addEventListener('blur', handleGlobalBlur)
    window.addEventListener('focus', handleGlobalFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('keydown', handleKeyDownCapture, { capture: true })

    return () => {
      window.removeEventListener('blur', handleGlobalBlur)
      window.removeEventListener('focus', handleGlobalFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('keydown', handleKeyDownCapture, { capture: true })
    }
  }, [isOpen])

  // Video play/pause sync when holding reveal
  useEffect(() => {
    const video = videoRef.current
    if (!video || !isVideo) return
    if (isHoldingReveal && !isShielded && !isMultiTouchBlocked && !isKeyBlocked) {
      video.play().catch(() => {})
    } else {
      video.pause()
    }
  }, [isHoldingReveal, isShielded, isMultiTouchBlocked, isKeyBlocked, isVideo])

  // ── Pointer & Touch Handlers (Hold-to-Reveal + Multi-Touch Trap) ─────────
  const updateSpotlightFromCoords = (clientX: number, clientY: number) => {
    if (!stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    setSpotlightPos({
      x: Math.max(0, Math.min(rect.width, clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, clientY - rect.top)),
    })
  }

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    setIsHoldingReveal(true)
    setIsMultiTouchBlocked(false)
    setIsKeyBlocked(false)
    updateSpotlightFromCoords(e.clientX, e.clientY)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isHoldingReveal) {
      updateSpotlightFromCoords(e.clientX, e.clientY)
    }
  }

  const handlePointerUp = () => {
    setIsHoldingReveal(false)
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    // Multi-Touch Trap: 2 or more fingers (screenshot gesture / pinch) = instant 0ms lock!
    if (e.touches.length > 1) {
      setIsHoldingReveal(false)
      setIsMultiTouchBlocked(true)
      return
    }
    setIsHoldingReveal(true)
    setIsMultiTouchBlocked(false)
    setIsKeyBlocked(false)
    const touch = e.touches[0]
    if (touch) {
      updateSpotlightFromCoords(touch.clientX, touch.clientY)
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length > 1) {
      setIsHoldingReveal(false)
      setIsMultiTouchBlocked(true)
      return
    }
    const touch = e.touches[0]
    if (touch && isHoldingReveal) {
      updateSpotlightFromCoords(touch.clientX, touch.clientY)
    }
  }

  const handleTouchEnd = () => {
    setIsHoldingReveal(false)
    setIsMultiTouchBlocked(false)
  }

  if (!isOpen || !blob) return null

  const progressPercent = Math.max(0, Math.min(100, (timeLeft / (burnDuration || 1)) * 100))
  const timerColor =
    progressPercent > 50
      ? 'bg-emerald-500 text-emerald-400'
      : progressPercent > 20
      ? 'bg-amber-500 text-amber-400'
      : 'bg-red-500 text-red-400'

  const isContentVisible = isHoldingReveal && !isShielded && !isMultiTouchBlocked && !isKeyBlocked

  const spotlightStyle = isSpotlightMode && isContentVisible
    ? { clipPath: `circle(115px at ${spotlightPos.x}px ${spotlightPos.y}px)` }
    : undefined

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t?.modalTitle ?? 'BURN-AFTER-READ SECURE VAULT'}
      className="fixed inset-0 z-50 flex flex-col bg-zinc-100 dark:bg-zinc-950 font-mono text-zinc-900 dark:text-zinc-100 select-none overflow-hidden"
    >
      {/* ── 1. Header Ringkas (Simetris & Rapi di Mobile/Desktop) ────────── */}
      <header className="shrink-0 px-3 py-2 sm:px-6 sm:py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 z-20 font-sans backdrop-blur-sm">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/80 dark:border-amber-500/60 dark:text-amber-400 text-xs font-semibold rounded-lg flex items-center gap-1.5 shrink-0">
            <Flame size={13} className="text-amber-500" />
            <span>{t?.badgeViewOnce ?? 'Sekali Lihat'}</span>
          </span>
          <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-200 truncate max-w-[140px] sm:max-w-xs md:max-w-md" title={fileName}>
            {fileName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto flex-wrap">
          {/* Spotlight Mode Toggle Button */}
          <button
            type="button"
            onClick={() => setIsSpotlightMode((prev) => !prev)}
            className={`h-8 px-2 sm:px-2.5 text-xs font-medium border rounded-lg flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
              isSpotlightMode
                ? 'border-amber-500/80 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
                : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
            title="Toggle spotlight mode"
          >
            <Sparkles size={13} className={isSpotlightMode ? 'text-amber-500' : 'text-zinc-400'} />
            <span className="hidden xs:inline">
              {isSpotlightMode ? (t?.spotlightMode ?? 'Mode Sorot') : (t?.fullMode ?? 'Mode Penuh')}
            </span>
          </button>

          {/* Video / Audio Sound Toggle in Top Navbar */}
          {(isVideo || isAudio) && (
            <button
              type="button"
              onClick={() => setIsVideoMuted((prev) => !prev)}
              className={`h-8 px-2 sm:px-2.5 text-xs font-medium border rounded-lg flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                !isVideoMuted
                  ? 'border-emerald-500/80 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-semibold shadow-xs'
                  : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
              title={isVideoMuted ? (t?.btnUnmute ?? 'Bunyikan') : (t?.btnMute ?? 'Bisukan')}
            >
              {isVideoMuted ? (
                <VolumeX size={13} className="text-red-500 shrink-0" />
              ) : (
                <Volume2 size={13} className="text-emerald-500 shrink-0" />
              )}
              <span className="hidden xs:inline">
                {isVideoMuted ? (t?.btnUnmute ?? 'Suara') : (t?.btnMute ?? 'Bisu')}
              </span>
            </button>
          )}

          {/* Countdown Timer Badge */}
          <div className="flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
            <Clock size={13} className="text-amber-500" />
            <span className={`tracking-wider ${timerColor.split(' ')[1]}`}>
              {formatDuration(timeLeft)}
            </span>
          </div>

          {/* Incinerate / Destroy Now Button */}
          <button
            type="button"
            onClick={handleSelfDestruct}
            className="h-8 px-2.5 sm:px-3 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg flex items-center gap-1.5 cursor-pointer transition-all touch-manipulation active:scale-95 shadow-xs"
            title="Immediately shred from memory"
          >
            <Flame size={13} />
            <span className="hidden sm:inline">{t?.btnIncinerateNow ?? 'Hapus Sekarang'}</span>
          </button>

          {/* Close button */}
          <button
            type="button"
            onClick={handleSelfDestruct}
            className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-800 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label={t?.closeVaultAria ?? 'Close vault'}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* ── Incineration Shrinking Progress Bar ──────────────────────────── */}
      <div className="w-full h-1 bg-zinc-200 dark:bg-zinc-900 border-b border-red-500/20 shrink-0">
        <div
          className={`h-full transition-all duration-1000 ease-linear ${timerColor.split(' ')[0]}`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* ── 2. Panggung Utama Media (Foto, Video, Dokumen) ────────────────── */}
      <main
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="flex-1 min-h-0 w-full flex items-center justify-center p-3 sm:p-6 overflow-hidden relative select-none bg-black cursor-pointer font-sans"
      >
        {/* Anti-Capture Shield / Multi-Touch Trap Screen */}
        {isMultiTouchBlocked && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center p-6 bg-black/95 backdrop-blur-3xl text-center space-y-3 animate-tactical-inject">
            <ShieldAlert size={52} className="text-red-500 animate-pulse" />
            <span className="text-xs sm:text-sm font-semibold text-red-400 max-w-md">
              {t?.multiTouchDetected ?? 'Multi-sentuhan terdeteksi — Layar disamarkan untuk keamanan'}
            </span>
            <span className="text-xs text-zinc-400">
              Gunakan hanya satu jari untuk menahan layar.
            </span>
          </div>
        )}

        {isKeyBlocked && !isMultiTouchBlocked && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center p-6 bg-black/95 backdrop-blur-3xl text-center space-y-3 animate-tactical-inject">
            <ShieldAlert size={52} className="text-red-500 animate-pulse" />
            <span className="text-xs sm:text-sm font-semibold text-red-400 max-w-md">
              {t?.keyboardTrapDetected ?? 'Pintasan papan ketik terdeteksi — Layar disamarkan'}
            </span>
            <span className="text-xs text-zinc-400">
              Tangkapan layar diblokir untuk keamanan privasi.
            </span>
          </div>
        )}

        {isShielded && !isMultiTouchBlocked && !isKeyBlocked && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center p-6 bg-black/95 backdrop-blur-3xl text-center space-y-3 animate-tactical-inject">
            <ShieldAlert size={52} className="text-red-500 animate-pulse" />
            <span className="text-xs sm:text-sm font-semibold text-red-400 max-w-md">
              {t?.shieldActive ?? 'Perlindungan Layar Aktif — Kembali ke jendela untuk melanjutkan melihat'}
            </span>
            <span className="text-xs text-zinc-400">
              Waktu tersisa: <strong className="text-red-400 font-mono">{formatDuration(timeLeft)}</strong>
            </span>
          </div>
        )}

        {/* Lock Overlay when user is not pressing / holding */}
        {!isContentVisible && !isMultiTouchBlocked && !isKeyBlocked && !isShielded && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 bg-zinc-100/90 dark:bg-zinc-950/80 backdrop-blur-2xl text-center space-y-2 pointer-events-none">
            <Lock size={36} className="text-amber-500/80 animate-pulse" />
            <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-200">
              {t?.contentLockedHint ?? 'Konten Terkunci — Tahan tombol di bawah untuk melihat'}
            </span>
            <span className="text-xs text-zinc-500 font-mono">
              {fileName} ({formatDuration(timeLeft)} tersisa)
            </span>
          </div>
        )}

        {/* Media Container with Dynamic Spotlight and Forensic Watermark */}
        <div className="relative w-full h-full flex items-center justify-center max-w-5xl">
          {/* Blurred Background Base Silhouette (Visible underneath spotlight) */}
          {isSpotlightMode && isContentVisible && (
            <div className="absolute inset-0 flex items-center justify-center filter blur-xl opacity-20 pointer-events-none select-none">
              {isImage && (
                <div className="w-full h-full max-h-[65vh] bg-red-950/40 rounded-xl" />
              )}
            </div>
          )}

          {/* Crisp Viewport (with clip-path applied in Spotlight Mode) */}
          <div
            style={spotlightStyle}
            className="w-full h-full flex items-center justify-center transition-all duration-75 relative z-10"
          >
            {/* Foto: Render via HTML Canvas with Pixel Burn-In Watermark */}
            {isImage && (
              <div className="flex items-center justify-center w-full h-full p-2">
                <canvas
                  ref={canvasRef}
                  className="max-h-[62vh] sm:max-h-[70vh] max-w-full w-auto h-auto object-contain rounded-xl border border-zinc-300 dark:border-zinc-800 shadow-2xl pointer-events-none select-none"
                />
              </div>
            )}

            {/* Video: Proportional Player with Play-on-Hold Sync and Mute Switch */}
            {isVideo && objectUrl && (
              <div className="relative flex flex-col items-center justify-center max-h-[62vh] sm:max-h-[70vh] max-w-full w-full h-full p-2">
                <div className="relative rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-800 bg-black flex items-center justify-center max-h-full max-w-full shadow-2xl">
                  <video
                    ref={videoRef}
                    src={objectUrl}
                    playsInline
                    muted={isVideoMuted}
                    loop
                    controls={false}
                    className="max-h-[60vh] sm:max-h-[68vh] max-w-full object-contain pointer-events-none select-none"
                  />
                  {/* Forensic Watermark Overlay over video */}
                  <div className="absolute inset-0 pointer-events-none select-none opacity-25 flex flex-col justify-around rotate-[-25deg] scale-125">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="whitespace-nowrap font-mono text-[9px] sm:text-xs font-black text-red-500/80 tracking-widest text-center uppercase">
                        {watermarkString}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Dokumen Teks / Kode / Env / JSON */}
            {isText && textContent !== null && (
              <div className="w-full max-w-3xl h-full max-h-[65vh] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 p-4 sm:p-6 overflow-y-auto industrial-scrollbar relative shadow-xl">
                {/* Forensic Watermark Overlay */}
                <div className="absolute inset-0 pointer-events-none select-none opacity-20 flex flex-col justify-around rotate-[-25deg] scale-125">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="whitespace-nowrap font-mono text-[10px] font-black text-red-500/70 tracking-widest text-center uppercase">
                      {watermarkString}
                    </div>
                  ))}
                </div>
                <pre className="whitespace-pre-wrap break-all select-none font-mono text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed relative z-10">
                  <code>{textContent}</code>
                </pre>
              </div>
            )}

            {/* PDF Media Viewport */}
            {isPdf && objectUrl && (
              <div className="w-full max-w-3xl h-[65vh] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden relative shadow-xl">
                <iframe
                  src={`${objectUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                  title={fileName}
                  className="w-full h-full border-0 pointer-events-auto select-none"
                />
                <div className="absolute inset-0 pointer-events-none select-none opacity-25 flex flex-col justify-around rotate-[-25deg] scale-125">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="whitespace-nowrap font-mono text-[10px] font-black text-red-500/80 tracking-widest text-center uppercase">
                      {watermarkString}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Audio Files */}
            {isAudio && objectUrl && (
              <div className="p-8 text-center max-w-md space-y-4 bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl">
                <Volume2 size={36} className="text-emerald-500 mx-auto animate-pulse" />
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-200 block truncate">{fileName}</span>
                <audio
                  src={objectUrl}
                  controls
                  controlsList="nodownload"
                  className="w-full max-w-md"
                />
              </div>
            )}

            {!isImage && !isText && !isPdf && !isVideo && !isAudio && (
              <div className="p-8 text-center max-w-md space-y-3 bg-white dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl">
                <AlertTriangle size={32} className="text-amber-500 mx-auto" />
                <span className="text-xs font-mono text-zinc-800 dark:text-zinc-300 block font-semibold">
                  {t?.unsupportedFormat ?? 'PREVIEW NOT SUPPORTED DIRECTLY IN RAM — MEDIA CANNOT BE SAVED TO DISK'}
                </span>
                <span className="text-[10px] text-zinc-500 block font-mono tabular-nums">
                  FILE: {fileName} ({fileType || 'binary/raw'}) • DESTROYS IN {timeLeft}s
                </span>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* ── 3. Footer Kontrol Tahan (Touch-Friendly & Thumb-Optimized) ───── */}
      <footer className="shrink-0 p-3 sm:p-4 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/90 flex flex-col items-center justify-center gap-1.5 z-20 backdrop-blur-sm">
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`w-full max-w-md h-12 rounded-xl font-medium text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-75 select-none touch-none shadow-lg active:scale-[0.98] ${
            isHoldingReveal
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30'
              : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900 border border-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-100 dark:border-zinc-700 shadow-sm'
          }`}
        >
          <Eye size={18} className={isHoldingReveal ? 'text-emerald-200 animate-pulse' : 'text-zinc-500 dark:text-zinc-400'} />
          <span>
            {isVideo
              ? (t?.holdToWatchVideo ?? 'Tahan untuk Memutar Video')
              : (t?.holdToRevealHint ?? 'Tahan untuk Melihat Isi Brankas')}
          </span>
        </button>
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-sans text-center mt-0.5">
          {t?.releaseToLockSubtext ?? 'Lepas sentuhan atau klik untuk mengunci layar blur secara instan'}
        </span>
      </footer>
    </div>
  )
}

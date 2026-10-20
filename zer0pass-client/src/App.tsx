import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Cpu,
  FileX2,
  Flame,
  FolderArchive,
  FolderOpen,
  HardDrive,
  Link,
  Loader2,
  Lock,
  Network,
  QrCode,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Terminal,
  Unplug,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react'
import { ActionButton } from './components/ActionButton'
import { TokenInput } from './components/TokenInput'
import { FileQueueRow } from './components/FileQueueRow'
import { ChatTerminalBox, type ChatMessage } from './components/ChatTerminalBox'
import { QrModal } from './components/QrModal'
import { ConfirmExitModal } from './components/ConfirmExitModal'
import { dictionary, type Language, type TranslationSchema } from './locales/dictionary'
import {
  createCrc32State,
  finalizeCrc32,
  isPotentiallyDangerousFile,
  updateCrc32,
} from './utils/integrity'
import {
  createUncompressedFolderBundle,
  extractFilesFromDataTransfer,
  extractFilesFromDirectoryInput,
} from './utils/folderArchive'

// ─── Types ────────────────────────────────────────────────────────────────────

type Role = 'TRANSMITTER' | 'RECEIVER'
type ConnectionPhase =
  | 'IDLE'        // Mode A – waiting for user action
  | 'WAITING'     // Transmitter waiting for peer
  | 'HANDSHAKE'   // ICE / SDP negotiation
  | 'CONNECTED'   // DataChannel open – Mode B
  | 'ERROR'
  | 'DISCONNECTED'

interface FileQueueItem {
  fileId: string
  fileName: string
  fileSize: number
  fileType: string
  progress: number
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED' | 'QUARANTINED' | 'INTERRUPTED' | 'PAUSED'
  direction: 'OUTBOUND' | 'INBOUND'
  file?: File // only for OUTBOUND
  fingerprint?: string
  crc32?: string
  expectedCrc32?: string
  quarantineReason?: 'DANGEROUS_FILE' | 'INTEGRITY_MISMATCH'
  isForceSaved?: boolean
  isDiscarded?: boolean
  isFolderBundle?: boolean
  bundleFileCount?: number
  isResumed?: boolean
  resumedFromOffset?: number
}

type ErrorKey = keyof TranslationSchema['errors']

type ErrorDescriptor =
  | { key: ErrorKey; param?: string }
  | { raw: string }

function renderErrorMessage(desc: ErrorDescriptor, t: TranslationSchema): string {
  if ('raw' in desc) return desc.raw
  const tmpl = t.errors[desc.key]
  if (desc.param) {
    return tmpl
      .replace('{url}', desc.param)
      .replace('{token}', desc.param)
      .replace('{fileName}', desc.param)
  }
  return tmpl
}

// ─── Constants ────────────────────────────────────────────────────────────────

function getSignalingUrl(): string {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SIGNALING_URL) {
    return import.meta.env.VITE_SIGNALING_URL
  }
  if (typeof window !== 'undefined') {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsHost = window.location.hostname || 'localhost'
    return `${wsProtocol}//${wsHost}:8888`
  }
  return 'ws://localhost:8888'
}

const SIGNALING_URL = getSignalingUrl()
const STUN_SERVER = 'stun:stun.l.google.com:19302'
const CHUNK_SIZE = 65536 // 64 KB
const BUFFER_HIGH = CHUNK_SIZE * 8
const MAX_FILE_SIZE = 1_073_741_824 // 1 GB
const THROTTLE_INTERVAL_MS = 120 // 120 ms throttle for smooth 60 FPS UI

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function copyToClipboardSafe(text: string): Promise<boolean> {
  // Try modern navigator.clipboard API if available in secure/localhost context
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below
    }
  }

  // Fallback for non-HTTPS / LAN IP contexts (http://192.168.x.x)
  try {
    const textArea = document.createElement('textarea')
    textArea.value = text
    textArea.style.position = 'fixed'
    textArea.style.left = '-999999px'
    textArea.style.top = '-999999px'
    textArea.style.opacity = '0'
    textArea.setAttribute('readonly', '')
    document.body.appendChild(textArea)
    textArea.focus()
    textArea.select()
    const successful = document.execCommand('copy')
    document.body.removeChild(textArea)
    return successful
  } catch {
    return false
  }
}

function genRoomId() {
  return `ZP-${Math.floor(1000 + Math.random() * 9000)}`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function getInitialDeepLink(): { token: string; isReady: boolean } {
  if (typeof window === 'undefined') return { token: '', isReady: false }
  try {
    const params = new URLSearchParams(window.location.search)
    const rawParam = params.get('room') || params.get('join')
    if (rawParam) {
      let token = rawParam.trim().toUpperCase()
      if (/^\d{4}$/.test(token)) {
        token = `ZP-${token}`
      }
      if (/^ZP-\d{4}$/.test(token)) {
        return { token, isReady: true }
      }
    }

    // Recover session token if page was unexpectedly reloaded (e.g. Safari address bar reload)
    const saved = sessionStorage.getItem('zp_active_session')
    if (saved) {
      const parsed = JSON.parse(saved)
      if (parsed?.roomId && /^ZP-\d{4}$/.test(parsed.roomId)) {
        return { token: parsed.roomId, isReady: true }
      }
    }
  } catch {
    // ignore parsing errors
  }
  return { token: '', isReady: false }
}

// ─── Payload Metrics Bar Component ───────────────────────────────────────────

interface PayloadMetricsProps {
  fileQueue: FileQueueItem[]
  t: TranslationSchema['modeB']['metrics']
}

function PayloadMetricsBar({ fileQueue, t }: PayloadMetricsProps) {
  const outbound = fileQueue.filter((q) => q.direction === 'OUTBOUND')
  const inbound = fileQueue.filter((q) => q.direction === 'INBOUND')
  const outTotal = outbound.reduce((a, b) => a + b.fileSize, 0)
  const inTotal = inbound.reduce((a, b) => a + b.fileSize, 0)
  const sessionTotal = outTotal + inTotal
  const sessionCount = outbound.length + inbound.length

  // Combined progress: average of all non-queued items
  const transferring = fileQueue.filter((q) => q.status !== 'QUEUED')
  const combinedProgress = transferring.length > 0
    ? Math.round(transferring.reduce((a, b) => a + b.progress, 0) / transferring.length)
    : 0

  if (fileQueue.length === 0) return null

  const formatCount = (count: number) => {
    return t.filesCount
      .replace('{count}', String(count))
      .replace('{plural}', count !== 1 ? 's' : '')
  }

  return (
    <div className="border border-zinc-200 bg-zinc-50 dark:border-zinc-700/90 dark:bg-zinc-900/60 rounded-sm divide-y divide-zinc-200 dark:divide-zinc-800 min-w-0 w-full">
      {/* Header */}
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 min-w-0 flex-wrap">
        <span className="text-[9px] font-bold tracking-widest text-emerald-700 dark:text-emerald-400 uppercase truncate">{t.sessionTelemetry}</span>
        <span className="text-[9px] text-zinc-500 uppercase truncate">{sessionCount} {formatCount(sessionCount)} · {formatBytes(sessionTotal)}</span>
      </div>
      {/* Metrics Grid: 2 cols on mobile, 4 cols on sm+ */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 min-w-0">
        <div className="p-2 bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800/80 rounded-sm min-w-0">
          <div className="flex items-center gap-1 mb-0.5 min-w-0">
            <ArrowUpRight size={11} strokeWidth={2} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="text-[9px] text-zinc-500 tracking-widest uppercase truncate">{t.outbound}</span>
          </div>
          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 leading-tight truncate">{formatCount(outbound.length)}</div>
          <div className="text-[9px] text-zinc-500 truncate">{formatBytes(outTotal)}</div>
        </div>
        <div className="p-2 bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800/80 rounded-sm min-w-0">
          <div className="flex items-center gap-1 mb-0.5 min-w-0">
            <ArrowDownLeft size={11} strokeWidth={2} className="text-zinc-500 dark:text-zinc-400 shrink-0" />
            <span className="text-[9px] text-zinc-500 tracking-widest uppercase truncate">{t.inbound}</span>
          </div>
          <div className="text-[11px] font-bold text-zinc-800 dark:text-zinc-300 leading-tight truncate">{formatCount(inbound.length)}</div>
          <div className="text-[9px] text-zinc-500 truncate">{formatBytes(inTotal)}</div>
        </div>
        <div className="p-2 bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800/80 rounded-sm min-w-0">
          <div className="flex items-center gap-1 mb-0.5 min-w-0">
            <Network size={11} strokeWidth={2} className="text-amber-700 dark:text-amber-400 shrink-0" />
            <span className="text-[9px] text-zinc-500 tracking-widest uppercase truncate">{t.sessionVol}</span>
          </div>
          <div className="text-[11px] font-bold text-zinc-900 dark:text-zinc-100 leading-tight truncate">{formatBytes(sessionTotal)}</div>
          <div className="text-[9px] text-zinc-500 truncate">{sessionCount} {formatCount(sessionCount)}</div>
        </div>
        <div className="p-2 bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800/80 rounded-sm min-w-0 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 mb-0.5 min-w-0">
            <span className="text-[9px] text-zinc-500 tracking-widest uppercase truncate">PROGRESS</span>
            <span className="text-[9px] font-bold text-amber-700 dark:text-amber-400 shrink-0">{combinedProgress}%</span>
          </div>
          <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-none overflow-hidden mt-1">
            <div
              className="h-full bg-amber-600 dark:bg-amber-400 transition-all duration-150 ease-out"
              style={{ width: `${combinedProgress}%` }}
            />
          </div>
          <div className="text-[9px] text-zinc-500 truncate mt-1">PIPE_SYNC</div>
        </div>
      </div>
    </div>
  )
}

// ─── App ─────────────────────────────────────────────────────────────────────

export default function App() {
  // ── Theme State with localStorage Persistence & HTML class sync ───────────
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('zp_theme')
      if (saved === 'light') return 'light'
    }
    return 'dark'
  })

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
    try {
      localStorage.setItem('zp_theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  // ── Localization State with localStorage Persistence ──────────────────────
  const [lang, setLang] = useState<Language>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('zp_lang')
      if (saved === 'ID') return 'ID'
    }
    return 'EN'
  })

  const toggleLang = useCallback((nextLang: Language) => {
    setLang(nextLang)
    try {
      localStorage.setItem('zp_lang', nextLang)
    } catch {
      // ignore
    }
  }, [])

  const t = dictionary[lang]

  // ── Signaling state ──────────────────────────────────────────────────────
  const wsRef = useRef<WebSocket | null>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const dcRef = useRef<RTCDataChannel | null>(null)
  const roleRef = useRef<Role | null>(null)
  const roomIdRef = useRef<string | null>(null)
  const iceCandidatesQueueRef = useRef<RTCIceCandidateInit[]>([])
  const phaseRef = useRef<ConnectionPhase>('IDLE')
  const pendingJoinRoomRef = useRef<string | null>(null)
  const connectWsRef = useRef<(() => void) | null>(null)

  // ── Render role state (synchronized with roleRef to satisfy react-hooks/refs)
  const [role, setRole] = useState<Role | null>(null)

  const updateRole = useCallback((newRole: Role | null) => {
    roleRef.current = newRole
    setRole(newRole)
  }, [])

  // ── File transfer state ───────────────────────────────────────────────────
  const inboundChunksRef = useRef<ArrayBuffer[]>([])
  const inboundMetaRef = useRef<{
    fileId: string
    fingerprint?: string
    fileName: string
    fileSize: number
    fileType: string
    isFolderBundle?: boolean
    bundleFileCount?: number
  } | null>(null)
  const inboundReceivedRef = useRef(0)
  const outboundQueueRef = useRef<FileQueueItem[]>([])
  const isSendingRef = useRef(false)
  const outboundCrcRef = useRef<number>(createCrc32State())
  const inboundCrcRef = useRef<number>(createCrc32State())
  const quarantinedBlobsRef = useRef<Map<string, { blob: Blob; fileName: string }>>(new Map())

  // ── Wave 2: Active Sender & Partial Receiver Retention Maps ───────────────
  const activeSenderFilesRef = useRef<Map<string, {
    file: File
    transferId: string
    isFolderBundle?: boolean
    bundleFileCount?: number
  }>>(new Map())

  const partialReceiverBuffersRef = useRef<Map<string, {
    chunks: ArrayBuffer[]
    receivedBytes: number
    crcState: number
    totalBytes: number
    fileName: string
    fileType: string
    transferId: string
    isFolderBundle?: boolean
    bundleFileCount?: number
  }>>(new Map())

  const isExplicitDisconnectRef = useRef(false)
  const isNetworkInterruptedRef = useRef(false)
  const [isNetworkInterrupted, setIsNetworkInterrupted] = useState(false)
  const pausedFileIdsRef = useRef<Set<string>>(new Set())

  // ── Wave 2: RAW Folder Bundling State ─────────────────────────────────────
  const [isBundlingFolder, setIsBundlingFolder] = useState(false)
  const [bundlingCount, setBundlingCount] = useState(0)

  // ── Throttling timestamp refs ─────────────────────────────────────────────
  const lastOutboundUpdateRef = useRef<number>(0)
  const lastInboundUpdateRef = useRef<number>(0)

  // ── UI state ─────────────────────────────────────────────────────────────
  const [signalingOnline, setSignalingOnline] = useState(false)
  const [phase, setPhase] = useState<ConnectionPhase>('IDLE')
  const [activeError, setActiveError] = useState<ErrorDescriptor | null>(null)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [initialDeepLink] = useState(getInitialDeepLink)
  const [joinInput, setJoinInput] = useState(initialDeepLink.token)
  const [copiedPin, setCopiedPin] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [isConfirmExitOpen, setIsConfirmExitOpen] = useState(false)
  const [isDeepLinkReady, setIsDeepLinkReady] = useState(initialDeepLink.isReady)
  const [fileQueue, setFileQueue] = useState<FileQueueItem[]>([])
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [bufferUsage, setBufferUsage] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const fileQueueEndRef = useRef<HTMLDivElement>(null)

  // Reactive translated error message
  const errorMsg = useMemo(() => {
    if (!activeError) return null
    return renderErrorMessage(activeError, t)
  }, [activeError, t])

  // ── Dynamic URL for Trinitas Akses (?room=ZP-XXXX) ────────────────────────
  const joinUrl = useMemo(() => {
    if (!roomId || typeof window === 'undefined') return ''
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`
  }, [roomId])

  // ── Receiver Join Handler (Safe for Auto-Join & Manual Form) ──────────────
  const handleJoinRoom = useCallback(
    (targetToken: string) => {
      let token = targetToken.trim().toUpperCase()
      if (!token) return
      if (/^\d{4}$/.test(token)) {
        token = `ZP-${token}`
      }

      if (!/^ZP-\d{4}$/.test(token)) {
        setActiveError({ key: 'invalidToken', param: token })
        setPhase('ERROR')
        phaseRef.current = 'ERROR'
        return
      }

      // Clean query parameter from address bar upon user-initiated connection
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', window.location.pathname)
      }
      setIsDeepLinkReady(false)

      roomIdRef.current = token
      updateRole('RECEIVER')
      setRoomId(token)
      setJoinInput(token)
      setActiveError(null)
      setPhase('HANDSHAKE')
      phaseRef.current = 'HANDSHAKE'

      // If WebSocket is open, send JOIN_ROOM immediately
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'JOIN_ROOM', roomId: token }))
      } else {
        // Queue token for when ws.onopen fires
        pendingJoinRoomRef.current = token
        // If WebSocket is not currently connected, trigger connect
        if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
          connectWsRef.current?.()
        }
      }
    },
    [updateRole]
  )

  // ── Auto-scroll file queue when new files added ───────────────────────────
  useEffect(() => {
    fileQueueEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [fileQueue.length])

  // ── Sabuk Pengaman Anti-Refresh (beforeunload + Safari pagehide + reload guard) ───
  const isSessionActive = Boolean(roomId) || phase === 'WAITING' || phase === 'HANDSHAKE' || phase === 'CONNECTED' || fileQueue.some((q) => q.status === 'TRANSFERRING' || q.status === 'QUEUED')

  const confirmExitTextRef = useRef(t.confirmExit)
  useEffect(() => {
    confirmExitTextRef.current = t.confirmExit
  }, [t.confirmExit])

  // ── Session persistence for recovery against mobile/Safari unexpected reload ──
  useEffect(() => {
    if (roomId && isSessionActive) {
      try {
        sessionStorage.setItem('zp_active_session', JSON.stringify({ roomId, role }))
      } catch {
        // ignore
      }
    }
  }, [roomId, role, isSessionActive])

  useEffect(() => {
    if (!isSessionActive) return

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      const message = confirmExitTextRef.current || 'Active session in progress. Leave and terminate connection?'
      e.returnValue = message
      return message
    }

    // Safari iOS frequently ignores beforeunload when tab is closed/swiped away, firing pagehide instead
    const handlePageHide = () => {
      if (dcRef.current && dcRef.current.readyState === 'open') {
        try {
          dcRef.current.send(JSON.stringify({ type: 'PEER_ABORT' }))
        } catch {
          // ignore send error on teardown
        }
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'LEAVE_ROOM', roomId: roomIdRef.current }))
        } catch {
          // ignore send error on teardown
        }
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F5' ||
        e.keyCode === 116 ||
        ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R' || e.keyCode === 82))
      ) {
        e.preventDefault()
        e.stopPropagation()
        setIsConfirmExitOpen(true)
      }
    }

    // Prevent iOS Safari pull-to-refresh gesture when at the top of the viewport
    let touchStartY = 0
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        touchStartY = e.touches[0].clientY
      }
    }
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const touchY = e.touches[0].clientY
        if (touchY > touchStartY && (window.scrollY <= 0 || document.documentElement.scrollTop <= 0)) {
          e.preventDefault()
        }
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload, { capture: true })
    window.onbeforeunload = handleBeforeUnload
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    document.addEventListener('keydown', handleKeyDown, { capture: true })
    window.addEventListener('touchstart', handleTouchStart, { passive: true })
    window.addEventListener('touchmove', handleTouchMove, { passive: false })

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload, { capture: true })
      window.onbeforeunload = null
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
      document.removeEventListener('keydown', handleKeyDown, { capture: true })
      window.removeEventListener('touchstart', handleTouchStart)
      window.removeEventListener('touchmove', handleTouchMove)
    }
  }, [isSessionActive])

  // ─────────────────────────────────────────────────────────────────────────
  //  Reset / Cleanup & Interruption Handler
  // ─────────────────────────────────────────────────────────────────────────

  const getFileFingerprint = useCallback((file: { name: string; size: number; lastModified?: number }) => {
    return `${file.name}_${file.size}_${file.lastModified || 0}`
  }, [])

  const fullReset = useCallback((keepError?: ErrorDescriptor | null) => {
    isExplicitDisconnectRef.current = true
    dcRef.current?.close()
    dcRef.current = null
    pcRef.current?.close()
    pcRef.current = null
    roomIdRef.current = null
    iceCandidatesQueueRef.current = []
    inboundChunksRef.current = []
    inboundMetaRef.current = null
    inboundReceivedRef.current = 0
    outboundQueueRef.current = []
    isSendingRef.current = false
    lastOutboundUpdateRef.current = 0
    lastInboundUpdateRef.current = 0
    quarantinedBlobsRef.current.clear()
    activeSenderFilesRef.current.clear()
    partialReceiverBuffersRef.current.clear()
    pausedFileIdsRef.current.clear()
    isNetworkInterruptedRef.current = false
    setIsNetworkInterrupted(false)
    outboundCrcRef.current = createCrc32State()
    inboundCrcRef.current = createCrc32State()

    updateRole(null)
    setPhase(keepError ? 'ERROR' : 'IDLE')
    phaseRef.current = keepError ? 'ERROR' : 'IDLE'
    setRoomId(null)
    pendingJoinRoomRef.current = null
    setJoinInput('')
    setIsDeepLinkReady(false)
    setCopiedPin(false)
    setCopiedLink(false)
    setIsQrModalOpen(false)
    setIsConfirmExitOpen(false)
    setFileQueue([])
    setChatMessages([])
    setBufferUsage(0)

    try {
      sessionStorage.removeItem('zp_active_session')
    } catch {
      // ignore
    }

    if (keepError) setActiveError(keepError)
    else setActiveError(null)
  }, [updateRole])

  const handleNetworkInterrupted = useCallback(() => {
    if (isExplicitDisconnectRef.current) return
    if (isNetworkInterruptedRef.current) return
    isNetworkInterruptedRef.current = true
    setIsNetworkInterrupted(true)

    // Halt sending loop
    isSendingRef.current = false

    // Mark active transferring files in fileQueue as INTERRUPTED
    setFileQueue((prev) =>
      prev.map((q) =>
        q.status === 'TRANSFERRING' ? { ...q, status: 'INTERRUPTED' } : q
      )
    )
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  //  User Disconnect & Session Termination Handler
  // ─────────────────────────────────────────────────────────────────────────

  const handleDisconnect = useCallback(() => {
    isExplicitDisconnectRef.current = true
    // 1. Send instant abort signal to peer via DataChannel
    if (dcRef.current && dcRef.current.readyState === 'open') {
      try {
        dcRef.current.send(JSON.stringify({ type: 'PEER_ABORT' }))
      } catch {
        // ignore send error on teardown
      }
    }

    // 2. Notify signaling server to purge room and alert remaining peer
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'LEAVE_ROOM', roomId: roomIdRef.current }))
      } catch {
        // ignore send error on teardown
      }
    }

    fullReset()
  }, [fullReset])

  const requestDisconnect = useCallback(() => {
    if (isSessionActive) {
      setIsConfirmExitOpen(true)
    } else {
      isExplicitDisconnectRef.current = true
      handleDisconnect()
    }
  }, [isSessionActive, handleDisconnect])

  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  // ── Screen Wake Lock API Guard ──────────────────────────────────────────
  useEffect(() => {
    if (!isSessionActive || typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return
    }

    let released = false

    const requestWakeLock = async () => {
      try {
        if (!released && navigator.wakeLock) {
          const sentinel = await navigator.wakeLock.request('screen')
          if (released) {
            await sentinel.release()
          } else {
            wakeLockRef.current = sentinel
            sentinel.onrelease = () => {
              if (wakeLockRef.current === sentinel) {
                wakeLockRef.current = null
              }
            }
          }
        }
      } catch {
        // Silently ignore in compliance with Zero-Log policy (e.g. non-HTTPS LAN)
      }
    }

    requestWakeLock()

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isSessionActive) {
        requestWakeLock()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      released = true
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {})
        wakeLockRef.current = null
      }
    }
  }, [isSessionActive])

  // ── Mobile Back-Button / Swipe-Back Guard (popstate) ───────────────────
  useEffect(() => {
    if (!isSessionActive) return

    window.history.pushState({ zer0passGuard: true }, '', window.location.href)

    const handlePopState = () => {
      // Re-push immediately to keep user on current page & neutralize back action
      window.history.pushState({ zer0passGuard: true }, '', window.location.href)
      // Open in-app unblockable tactical confirmation modal
      setIsConfirmExitOpen(true)
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [isSessionActive])

  // ─────────────────────────────────────────────────────────────────────────
  //  DataChannel send logic (sequential, backpressure-safe, throttled)
  // ─────────────────────────────────────────────────────────────────────────

  const sendNextChunkRef = useRef<((item: FileQueueItem, offset: number, resolve: () => void) => void) | null>(null)

  const sendNextChunk = useCallback(
    (item: FileQueueItem, offset: number, resolve: () => void) => {
      const dc = dcRef.current
      if (!dc || dc.readyState !== 'open' || !item.file) {
        if (!isExplicitDisconnectRef.current && offset < item.fileSize) {
          item.resumedFromOffset = offset
          item.status = 'INTERRUPTED'
          setFileQueue((prev) =>
            prev.map((q) =>
              q.fileId === item.fileId ? { ...q, status: 'INTERRUPTED', resumedFromOffset: offset } : q
            )
          )
        }
        resolve()
        return
      }

      if (isNetworkInterruptedRef.current || pausedFileIdsRef.current.has(item.fileId)) {
        item.resumedFromOffset = offset
        resolve()
        return
      }

      if (offset >= item.fileSize) { resolve(); return }

      const waitForDrain = (cb: () => void) => {
        if (dc.bufferedAmount <= BUFFER_HIGH) { cb(); return }
        dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; cb() }
      }

      waitForDrain(() => {
        if (!dcRef.current || dcRef.current.readyState !== 'open' || isNetworkInterruptedRef.current || pausedFileIdsRef.current.has(item.fileId)) {
          resolve()
          return
        }

        const slice = item.file!.slice(offset, offset + CHUNK_SIZE)
        slice.arrayBuffer().then((buf) => {
          if (!dcRef.current || dcRef.current.readyState !== 'open' || isNetworkInterruptedRef.current || pausedFileIdsRef.current.has(item.fileId)) {
            resolve()
            return
          }

          // Incremental CRC-32 update on outbound slice
          outboundCrcRef.current = updateCrc32(outboundCrcRef.current, new Uint8Array(buf))

          dcRef.current.send(buf)
          const sent = Math.min(offset + CHUNK_SIZE, item.fileSize)
          const progress = Math.round((sent / item.fileSize) * 100)
          const isLastChunk = sent >= item.fileSize
          const now = performance.now()

          item.resumedFromOffset = sent

          // Throttled UI state update (BYPASS on last chunk to guarantee accurate 100%)
          if (isLastChunk || now - lastOutboundUpdateRef.current >= THROTTLE_INTERVAL_MS) {
            lastOutboundUpdateRef.current = now
            setBufferUsage(dcRef.current.bufferedAmount)
            setFileQueue((prev) =>
              prev.map((q) =>
                q.fileId === item.fileId ? { ...q, progress, status: 'TRANSFERRING', resumedFromOffset: sent } : q
              )
            )
          }

          sendNextChunkRef.current?.(item, offset + CHUNK_SIZE, resolve)
        }).catch(() => resolve())
      })
    },
    []
  )

  useEffect(() => {
    sendNextChunkRef.current = sendNextChunk
  }, [sendNextChunk])

  const processSendQueue = useCallback(async () => {
    if (isSendingRef.current) return
    const dc = dcRef.current
    if (!dc || dc.readyState !== 'open') return

    isSendingRef.current = true
    dc.bufferedAmountLowThreshold = BUFFER_HIGH

    while (outboundQueueRef.current.length > 0) {
      if (!dcRef.current || dcRef.current.readyState !== 'open' || isNetworkInterruptedRef.current) {
        break
      }

      const item = outboundQueueRef.current[0]
      if (!item.file) { outboundQueueRef.current.shift(); continue }

      if (pausedFileIdsRef.current.has(item.fileId)) {
        break
      }

      const fingerprint = item.fingerprint || getFileFingerprint(item.file)
      activeSenderFilesRef.current.set(fingerprint, {
        file: item.file,
        transferId: item.fileId,
        isFolderBundle: item.isFolderBundle,
        bundleFileCount: item.bundleFileCount,
      })

      const startOffset = item.resumedFromOffset || 0

      // Fast-forward or initialize CRC32 state
      if (startOffset === 0) {
        outboundCrcRef.current = createCrc32State()
      } else {
        let crc = createCrc32State()
        const headSlice = item.file.slice(0, startOffset)
        const headBuf = await headSlice.arrayBuffer()
        crc = updateCrc32(crc, new Uint8Array(headBuf))
        outboundCrcRef.current = crc
      }

      dc.send(JSON.stringify({
        type: startOffset > 0 ? 'FILE_RESUME' : 'FILE_START',
        fileId: item.fileId,
        fingerprint,
        fileName: item.fileName,
        fileSize: item.fileSize,
        fileType: item.fileType,
        isFolderBundle: item.isFolderBundle,
        bundleFileCount: item.bundleFileCount,
        offsetBytes: startOffset,
      }))

      await new Promise<void>((resolve) => sendNextChunk(item, startOffset, resolve))

      if (isNetworkInterruptedRef.current || pausedFileIdsRef.current.has(item.fileId)) {
        break
      }

      const expectedHash = finalizeCrc32(outboundCrcRef.current)

      if (dcRef.current && dcRef.current.readyState === 'open') {
        dc.send(JSON.stringify({
          type: 'FILE_END',
          fileId: item.fileId,
          fingerprint,
          expectedHash,
          totalBytes: item.fileSize,
        }))
      }

      // BYPASS throttle: strictly set progress to 100%, status COMPLETED, and record computed CRC32
      setFileQueue((prev) =>
        prev.map((q) =>
          q.fileId === item.fileId ? { ...q, progress: 100, status: 'COMPLETED', crc32: expectedHash } : q
        )
      )
      lastOutboundUpdateRef.current = 0
      activeSenderFilesRef.current.delete(fingerprint)
      outboundQueueRef.current.shift()
    }

    isSendingRef.current = false
    setBufferUsage(0)
  }, [sendNextChunk, getFileFingerprint])

  // ─────────────────────────────────────────────────────────────────────────
  //  DataChannel setup (shared for both roles)
  // ─────────────────────────────────────────────────────────────────────────

  const setupDataChannel = useCallback(
    (dc: RTCDataChannel) => {
      dcRef.current = dc
      dc.binaryType = 'arraybuffer'

      dc.onopen = () => {
        setIsQrModalOpen(false)
        setPhase('CONNECTED')
        phaseRef.current = 'CONNECTED'
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false

        // ── Wave 2 Zero-Touch Auto-Resume Trigger for Transmitter ──────────
        if (roleRef.current === 'TRANSMITTER') {
          const interrupted = outboundQueueRef.current.find(
            (q) => q.status === 'INTERRUPTED' || q.status === 'TRANSFERRING'
          )
          if (interrupted && interrupted.file) {
            const fingerprint = interrupted.fingerprint || getFileFingerprint(interrupted.file)
            dc.send(JSON.stringify({
              type: 'FILE_META',
              fileId: interrupted.fileId,
              fingerprint,
              fileName: interrupted.fileName,
              fileSize: interrupted.fileSize,
              fileType: interrupted.fileType,
              isFolderBundle: interrupted.isFolderBundle,
              bundleFileCount: interrupted.bundleFileCount,
            }))
          } else {
            processSendQueue()
          }
        }
      }

      dc.onclose = () => {
        if (isExplicitDisconnectRef.current) {
          fullReset()
          return
        }
        if (phaseRef.current === 'CONNECTED' || phaseRef.current === 'HANDSHAKE') {
          handleNetworkInterrupted()
        }
      }

      dc.onerror = () => {
        if (isExplicitDisconnectRef.current) {
          fullReset({ key: 'dcError' })
          return
        }
        if (phaseRef.current === 'CONNECTED' || phaseRef.current === 'HANDSHAKE') {
          handleNetworkInterrupted()
        }
      }

      dc.onmessage = (ev) => {
        // ── Binary chunk ────────────────────────────────────────────────
        if (ev.data instanceof ArrayBuffer) {
          if (!inboundMetaRef.current) return
          // Incremental CRC32 update on inbound chunk (zero extra RAM overhead)
          inboundCrcRef.current = updateCrc32(inboundCrcRef.current, new Uint8Array(ev.data))
          inboundChunksRef.current.push(ev.data)
          inboundReceivedRef.current += ev.data.byteLength
          const meta = inboundMetaRef.current

          // Store in partialReceiverBuffersRef for auto-resume
          if (meta.fingerprint) {
            partialReceiverBuffersRef.current.set(meta.fingerprint, {
              chunks: inboundChunksRef.current,
              receivedBytes: inboundReceivedRef.current,
              crcState: inboundCrcRef.current,
              totalBytes: meta.fileSize,
              fileName: meta.fileName,
              fileType: meta.fileType,
              transferId: meta.fileId,
              isFolderBundle: meta.isFolderBundle,
              bundleFileCount: meta.bundleFileCount,
            })
          }

          const progress = Math.min(
            100,
            Math.round((inboundReceivedRef.current / meta.fileSize) * 100)
          )

          const now = performance.now()
          // Throttled UI update for inbound transfer
          if (now - lastInboundUpdateRef.current >= THROTTLE_INTERVAL_MS) {
            lastInboundUpdateRef.current = now
            setFileQueue((prev) =>
              prev.map((q) =>
                q.fileId === meta.fileId ? { ...q, progress, status: 'TRANSFERRING' } : q
              )
            )
          }
          return
        }

        // ── JSON control messages ───────────────────────────────────────
        if (typeof ev.data !== 'string') return
        let msg: Record<string, unknown>
        try { msg = JSON.parse(ev.data) } catch { return }

        const { type } = msg as { type: string }

        // ── PEER_ABORT: instant disconnect signal from remote peer
        if (type === 'PEER_ABORT') {
          fullReset({ key: 'peerDisconnected' })
          return
        }

        // ── QUEUE_ANNOUNCEMENT: pre-populate inbound queue with QUEUED status
        if (type === 'QUEUE_ANNOUNCEMENT') {
          const { files } = msg as {
            files: Array<{
              fileId: string
              fileName: string
              fileSize: number
              fileType: string
              isFolderBundle?: boolean
              bundleFileCount?: number
            }>
          }
          setFileQueue((prev) => {
            const existingIds = new Set(prev.map((q) => q.fileId))
            const newItems: FileQueueItem[] = files
              .filter((f) => !existingIds.has(f.fileId))
              .map((f) => ({
                fileId: f.fileId,
                fileName: f.fileName,
                fileSize: f.fileSize,
                fileType: f.fileType,
                progress: 0,
                status: 'QUEUED',
                direction: 'INBOUND',
                isFolderBundle: f.isFolderBundle,
                bundleFileCount: f.bundleFileCount,
              }))
            return [...prev, ...newItems]
          })
          return
        }

        if (type === 'FILE_START') {
          const { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount } = msg as {
            fileId: string
            fingerprint?: string
            fileName: string
            fileSize: number
            fileType: string
            isFolderBundle?: boolean
            bundleFileCount?: number
          }
          inboundChunksRef.current = []
          inboundReceivedRef.current = 0
          inboundCrcRef.current = createCrc32State()
          inboundMetaRef.current = { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount }
          lastInboundUpdateRef.current = 0

          if (fingerprint) {
            partialReceiverBuffersRef.current.delete(fingerprint)
          }

          // Update existing QUEUED item to TRANSFERRING, or add if not announced
          setFileQueue((prev) => {
            const exists = prev.find((q) => q.fileId === fileId)
            if (exists) {
              return prev.map((q) =>
                q.fileId === fileId ? { ...q, progress: 0, status: 'TRANSFERRING', isFolderBundle, bundleFileCount } : q
              )
            }
            return [
              ...prev,
              { fileId, fileName, fileSize, fileType, progress: 0, status: 'TRANSFERRING', direction: 'INBOUND', isFolderBundle, bundleFileCount, fingerprint },
            ]
          })
          return
        }

        if (type === 'FILE_RESUME') {
          const { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount, offsetBytes } = msg as {
            fileId: string
            fingerprint?: string
            fileName: string
            fileSize: number
            fileType: string
            isFolderBundle?: boolean
            bundleFileCount?: number
            offsetBytes: number
          }
          const saved = fingerprint ? partialReceiverBuffersRef.current.get(fingerprint) : null
          if (saved) {
            inboundChunksRef.current = saved.chunks
            inboundReceivedRef.current = saved.receivedBytes
            inboundCrcRef.current = saved.crcState
          } else {
            inboundChunksRef.current = []
            inboundReceivedRef.current = 0
            inboundCrcRef.current = createCrc32State()
          }
          inboundMetaRef.current = { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount }
          lastInboundUpdateRef.current = 0

          const progress = Math.min(100, Math.round(((offsetBytes || 0) / fileSize) * 100))

          setFileQueue((prev) => {
            const exists = prev.find((q) => q.fileId === fileId)
            if (exists) {
              return prev.map((q) =>
                q.fileId === fileId ? {
                  ...q,
                  progress,
                  status: 'TRANSFERRING',
                  isResumed: (offsetBytes || 0) > 0,
                  resumedFromOffset: offsetBytes,
                  isFolderBundle,
                  bundleFileCount,
                } : q
              )
            }
            return [
              ...prev,
              { fileId, fileName, fileSize, fileType, progress, status: 'TRANSFERRING', direction: 'INBOUND', isResumed: (offsetBytes || 0) > 0, resumedFromOffset: offsetBytes, isFolderBundle, bundleFileCount, fingerprint },
            ]
          })
          return
        }

        if (type === 'FILE_META') {
          const { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount } = msg as {
            fileId: string
            fingerprint: string
            fileName: string
            fileSize: number
            fileType: string
            isFolderBundle?: boolean
            bundleFileCount?: number
          }
          const saved = partialReceiverBuffersRef.current.get(fingerprint)
          const offsetBytes = (saved && saved.receivedBytes > 0 && saved.receivedBytes < fileSize)
            ? saved.receivedBytes
            : 0

          if (saved && offsetBytes > 0) {
            inboundChunksRef.current = saved.chunks
            inboundReceivedRef.current = saved.receivedBytes
            inboundCrcRef.current = saved.crcState
            inboundMetaRef.current = { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount }
          }

          if (dcRef.current && dcRef.current.readyState === 'open') {
            dcRef.current.send(JSON.stringify({
              type: 'FILE_OFFSET_ACK',
              fileId,
              fingerprint,
              offsetBytes,
            }))
          }
          return
        }

        if (type === 'FILE_OFFSET_ACK') {
          const { fileId, offsetBytes } = msg as { fileId: string; fingerprint: string; offsetBytes: number }
          const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
          if (item) {
            item.resumedFromOffset = offsetBytes
            item.isResumed = offsetBytes > 0
            item.status = 'TRANSFERRING'
          }
          setFileQueue((prev) =>
            prev.map((q) =>
              q.fileId === fileId
                ? {
                    ...q,
                    status: 'TRANSFERRING',
                    isResumed: offsetBytes > 0,
                    resumedFromOffset: offsetBytes,
                    progress: Math.round((offsetBytes / q.fileSize) * 100),
                  }
                : q
            )
          )
          processSendQueue()
          return
        }

        if (type === 'FILE_PAUSE') {
          const { fileId } = msg as { fileId: string }
          pausedFileIdsRef.current.add(fileId)
          setFileQueue((prev) =>
            prev.map((q) => (q.fileId === fileId ? { ...q, status: 'PAUSED' } : q))
          )
          return
        }

        if (type === 'FILE_RESUME_REQUEST') {
          const { fileId } = msg as { fileId: string }
          pausedFileIdsRef.current.delete(fileId)
          if (roleRef.current === 'TRANSMITTER') {
            const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
            if (item && item.file && dcRef.current && dcRef.current.readyState === 'open') {
              const fingerprint = item.fingerprint || getFileFingerprint(item.file)
              dcRef.current.send(JSON.stringify({
                type: 'FILE_META',
                fileId: item.fileId,
                fingerprint,
                fileName: item.fileName,
                fileSize: item.fileSize,
                fileType: item.fileType,
                isFolderBundle: item.isFolderBundle,
                bundleFileCount: item.bundleFileCount,
              }))
            }
          }
          return
        }

        if (type === 'FILE_END') {
          const { fileId, expectedHash, totalBytes } = msg as {
            fileId: string; expectedHash?: string; totalBytes?: number
          }
          const meta = inboundMetaRef.current
          if (!meta || meta.fileId !== fileId) return

          const computedHash = finalizeCrc32(inboundCrcRef.current)
          const blob = new Blob(inboundChunksRef.current, { type: meta.fileType || 'application/octet-stream' })

          const hashMatches = !expectedHash || computedHash === expectedHash
          const sizeMatches = typeof totalBytes === 'undefined' || inboundReceivedRef.current === totalBytes
          const isIntegrityOk = hashMatches && sizeMatches
          const isDangerous = isPotentiallyDangerousFile(meta.fileName)

          if (isIntegrityOk && !isDangerous) {
            // KONDISI 1 — 100% Cocok & Ekstensi Aman -> Langsung Auto-Download
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = meta.fileName
            a.click()
            URL.revokeObjectURL(url)

            setFileQueue((prev) =>
              prev.map((q) =>
                q.fileId === meta.fileId
                  ? { ...q, progress: 100, status: 'COMPLETED', crc32: computedHash }
                  : q
              )
            )
          } else if (isIntegrityOk && isDangerous) {
            // KONDISI 2 — Cocok 100% TAPI Ekstensi Berbahaya -> Tahan di Karantina
            quarantinedBlobsRef.current.set(meta.fileId, { blob, fileName: meta.fileName })
            setFileQueue((prev) =>
              prev.map((q) =>
                q.fileId === meta.fileId
                  ? {
                      ...q,
                      progress: 100,
                      status: 'QUARANTINED',
                      quarantineReason: 'DANGEROUS_FILE',
                      crc32: computedHash,
                      expectedCrc32: expectedHash,
                    }
                  : q
              )
            )
          } else {
            // KONDISI 3 — Tidak Cocok / Mutasi Biner -> Tahan di Karantina (Alert Mismatch)
            quarantinedBlobsRef.current.set(meta.fileId, { blob, fileName: meta.fileName })
            setFileQueue((prev) =>
              prev.map((q) =>
                q.fileId === meta.fileId
                  ? {
                      ...q,
                      progress: 100,
                      status: 'QUARANTINED',
                      quarantineReason: 'INTEGRITY_MISMATCH',
                      crc32: computedHash,
                      expectedCrc32: expectedHash,
                    }
                  : q
              )
            )
          }

          // Clean up partial buffer from retention map upon completion
          if (meta.fingerprint) {
            partialReceiverBuffersRef.current.delete(meta.fingerprint)
          }

          // Free inbound chunks array from RAM
          inboundChunksRef.current = []
          inboundMetaRef.current = null
          inboundReceivedRef.current = 0
          lastInboundUpdateRef.current = 0
          return
        }

        if (type === 'CHAT_MSG') {
          const { id, text, timestamp } = msg as { id: string; text: string; timestamp: number }
          setChatMessages((prev) => [...prev, { id, sender: 'PEER', text, timestamp, type: 'STANDARD' }])
          return
        }

        if (type === 'SECRET_BEAM') {
          const { id, payload, timestamp } = msg as { id: string; payload: string; timestamp: number }
          setChatMessages((prev) => [
            ...prev,
            { id, sender: 'PEER', text: payload, timestamp, type: 'SECRET_BEAM', isShredded: false },
          ])
          return
        }

        if (type === 'SECRET_SHREDDED') {
          const { id } = msg as { id: string }
          setChatMessages((prev) =>
            prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
          )
          return
        }
      }
    },
    [fullReset, getFileFingerprint, handleNetworkInterrupted, processSendQueue]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  RTCPeerConnection setup
  // ─────────────────────────────────────────────────────────────────────────

  const createPeerConnection = useCallback(() => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: STUN_SERVER }],
    })
    pcRef.current = pc

    pc.onicecandidate = ({ candidate }) => {
      if (candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: 'ICE_CANDIDATE',
          roomId: roomIdRef.current,
          candidate: candidate.toJSON(),
        }))
      }
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (isExplicitDisconnectRef.current) {
          fullReset({ key: 'remotePeerConnClosed' })
          return
        }
        if (phaseRef.current === 'CONNECTED' || phaseRef.current === 'HANDSHAKE') {
          handleNetworkInterrupted()
        }
      } else if (pc.connectionState === 'connected') {
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
      }
    }

    return pc
  }, [fullReset, handleNetworkInterrupted])

  const drainIceCandidateQueue = useCallback(async (pc: RTCPeerConnection) => {
    const queue = iceCandidatesQueueRef.current
    iceCandidatesQueueRef.current = []
    for (const c of queue) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)) } catch { /* ignore stale */ }
    }
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  //  Signaling message handler (uses roleRef to prevent stale closure)
  // ─────────────────────────────────────────────────────────────────────────

  const handleSignalingMessage = useCallback(
    async (raw: string) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(raw) } catch { return }

      const { type } = msg as { type: string }

      // ── PEER_JOINED ────────────────────────────────────────────────────
      if (type === 'PEER_JOINED') {
        setPhase('HANDSHAKE')
        phaseRef.current = 'HANDSHAKE'
        if (roleRef.current === 'TRANSMITTER') {
          const pc = createPeerConnection()
          const dc = pc.createDataChannel('zer0pass-pipe', { ordered: true })
          setupDataChannel(dc)
          const offer = await pc.createOffer()
          await pc.setLocalDescription(offer)
          wsRef.current?.send(JSON.stringify({
            type: 'SDP_OFFER',
            roomId: roomIdRef.current,
            sdp: pc.localDescription,
          }))
        } else if (roleRef.current === 'RECEIVER') {
          const pc = createPeerConnection()
          pc.ondatachannel = ({ channel }) => { setupDataChannel(channel) }
        }
        return
      }

      // ── PEER_CONNECTION_INTERRUPTED (Wave 2 Grace Period Notification) ─
      if (type === 'PEER_CONNECTION_INTERRUPTED') {
        handleNetworkInterrupted()
        return
      }

      // ── PEER_REJOINED (Wave 2 Auto-Renegotiate WebRTC) ─────────────────
      if (type === 'PEER_REJOINED') {
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
        if (roleRef.current === 'TRANSMITTER') {
          pcRef.current?.close()
          const pc = createPeerConnection()
          const dc = pc.createDataChannel('zer0pass-pipe', { ordered: true })
          setupDataChannel(dc)
          const offer = await pc.createOffer()
          await pc.setLocalDescription(offer)
          wsRef.current?.send(JSON.stringify({
            type: 'SDP_OFFER',
            roomId: roomIdRef.current,
            sdp: pc.localDescription,
          }))
        } else if (roleRef.current === 'RECEIVER') {
          pcRef.current?.close()
          const pc = createPeerConnection()
          pc.ondatachannel = ({ channel }) => { setupDataChannel(channel) }
        }
        return
      }

      // ── REJOIN_SUCCESS (Wave 2 Successfully Reconnected) ───────────────
      if (type === 'REJOIN_SUCCESS') {
        setPhase('CONNECTED')
        phaseRef.current = 'CONNECTED'
        return
      }

      // ── SDP_OFFER (Receiver handles) ───────────────────────────────────
      if (type === 'SDP_OFFER' && roleRef.current === 'RECEIVER') {
        const { sdp } = msg as { sdp: RTCSessionDescriptionInit }
        let pc = pcRef.current
        if (!pc) {
          pc = createPeerConnection()
          pc.ondatachannel = ({ channel }) => { setupDataChannel(channel) }
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp))
        await drainIceCandidateQueue(pc)
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        wsRef.current?.send(JSON.stringify({
          type: 'SDP_ANSWER',
          roomId: roomIdRef.current,
          sdp: pc.localDescription,
        }))
        return
      }

      // ── SDP_ANSWER (Transmitter handles) ──────────────────────────────
      if (type === 'SDP_ANSWER' && roleRef.current === 'TRANSMITTER') {
        const { sdp } = msg as { sdp: RTCSessionDescriptionInit }
        await pcRef.current?.setRemoteDescription(new RTCSessionDescription(sdp))
        if (pcRef.current) await drainIceCandidateQueue(pcRef.current)
        return
      }

      // ── ICE_CANDIDATE ──────────────────────────────────────────────────
      if (type === 'ICE_CANDIDATE') {
        const { candidate } = msg as { candidate: RTCIceCandidateInit }
        const pc = pcRef.current
        if (pc && pc.remoteDescription) {
          try { await pc.addIceCandidate(new RTCIceCandidate(candidate)) } catch { /* ignore */ }
        } else {
          iceCandidatesQueueRef.current.push(candidate)
        }
        return
      }

      // ── PEER_DISCONNECTED (Remote peer left or closed connection) ──────
      if (type === 'PEER_DISCONNECTED') {
        const { code } = msg as { code?: string }
        if (code === 'GRACE_PERIOD_EXPIRED') {
          fullReset({ key: 'graceExpired' })
        } else {
          fullReset({ key: 'peerDisconnected' })
        }
        return
      }

      // ── ERROR from signaling server ────────────────────────────────────
      if (type === 'ERROR') {
        const { code, message } = msg as { code: string; message: string }
        if (code === 'PEER_DISCONNECTED') {
          fullReset({ key: 'peerDisconnected' })
        } else {
          // Gracefully reset handshake state on room error
          pcRef.current?.close()
          pcRef.current = null
          dcRef.current?.close()
          dcRef.current = null
          roomIdRef.current = null
          pendingJoinRoomRef.current = null
          updateRole(null)
          setRoomId(null)
          setPhase('ERROR')
          phaseRef.current = 'ERROR'
          if (code === 'ROOM_NOT_FOUND') {
            setActiveError({ key: 'roomNotFound' })
          } else if (code === 'ROOM_FULL') {
            setActiveError({ key: 'roomFull' })
          } else if (code === 'RATE_LIMITED') {
            setActiveError({ key: 'rateLimited' })
          } else {
            setActiveError({ raw: message || code })
          }
        }
        return
      }
    },
    [createPeerConnection, setupDataChannel, drainIceCandidateQueue, fullReset, updateRole, handleNetworkInterrupted]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  WebSocket connection (auto-connect + auto-reconnect every 2.5s)
  // ─────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    let unmounted = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    const connect = () => {
      if (unmounted) return
      try {
        const ws = new WebSocket(SIGNALING_URL)
        wsRef.current = ws

        ws.onopen = () => {
          if (!unmounted) {
            setSignalingOnline(true)

            // Wave 2: Zero-touch auto-reconnect if returning from signal loss
            if (roomIdRef.current && (phaseRef.current === 'CONNECTED' || isNetworkInterruptedRef.current) && !isExplicitDisconnectRef.current) {
              ws.send(JSON.stringify({
                type: 'REJOIN_ROOM',
                roomId: roomIdRef.current,
                role: roleRef.current,
              }))
              return
            }

            if (pendingJoinRoomRef.current) {
              const target = pendingJoinRoomRef.current
              pendingJoinRoomRef.current = null
              ws.send(JSON.stringify({ type: 'JOIN_ROOM', roomId: target }))
            }
          }
        }

        ws.onmessage = (ev) => { handleSignalingMessage(ev.data) }

        ws.onclose = () => {
          if (!unmounted) {
            setSignalingOnline(false)
            if (phaseRef.current === 'CONNECTED' && !isExplicitDisconnectRef.current) {
              handleNetworkInterrupted()
            } else if (roleRef.current === 'RECEIVER' && phaseRef.current === 'HANDSHAKE') {
              setPhase('ERROR')
              phaseRef.current = 'ERROR'
              setActiveError({ key: 'signalingConnFailed', param: SIGNALING_URL })
              pendingJoinRoomRef.current = null
              updateRole(null)
              setRoomId(null)
              roomIdRef.current = null
            }
            retryTimer = setTimeout(connect, 2500)
          }
        }

        ws.onerror = () => { ws.close() }
      } catch {
        if (!unmounted) {
          setSignalingOnline(false)
          retryTimer = setTimeout(connect, 2500)
        }
      }
    }

    connectWsRef.current = connect
    connect()

    return () => {
      unmounted = true
      connectWsRef.current = null
      if (retryTimer) clearTimeout(retryTimer)
      wsRef.current?.close()
    }
  }, [handleSignalingMessage, updateRole, handleNetworkInterrupted])

  // ─────────────────────────────────────────────────────────────────────────
  //  User actions
  // ─────────────────────────────────────────────────────────────────────────

  const handleInitializeRoom = () => {
    if (!signalingOnline) return
    if (wsRef.current?.readyState === WebSocket.OPEN && roomIdRef.current) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'LEAVE_ROOM', roomId: roomIdRef.current }))
      } catch {
        // ignore
      }
    }
    const id = genRoomId()
    roomIdRef.current = id
    updateRole('TRANSMITTER')
    setRoomId(id)
    setCopiedPin(false)
    setCopiedLink(false)
    setActiveError(null)
    setPhase('WAITING')
    phaseRef.current = 'WAITING'
    wsRef.current?.send(JSON.stringify({ type: 'CREATE_ROOM', roomId: id }))
  }

  const handleCopyPin = async () => {
    if (!roomId) return
    const success = await copyToClipboardSafe(roomId)
    if (success) {
      setCopiedPin(true)
      setTimeout(() => setCopiedPin(false), 1500)
    }
  }

  const handleCopyLink = async () => {
    if (!joinUrl) return
    const success = await copyToClipboardSafe(joinUrl)
    if (success) {
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 1500)
    }
  }

  const handleEstablishLink = (e?: React.FormEvent) => {
    e?.preventDefault()
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname)
    }
    setIsDeepLinkReady(false)
    handleJoinRoom(joinInput)
  }

  const handleFilesAdd = useCallback(
    (itemsToAdd: { file: File; isFolderBundle?: boolean; bundleFileCount?: number }[]) => {
      if (!dcRef.current || itemsToAdd.length === 0) return
      const toAdd: FileQueueItem[] = []
      const oversizedFiles: string[] = []

      itemsToAdd.forEach(({ file, isFolderBundle, bundleFileCount }) => {
        if (file.size > MAX_FILE_SIZE) {
          oversizedFiles.push(file.name)
          return
        }
        const fileId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
        const fingerprint = getFileFingerprint(file)

        // Retain in activeSenderFilesRef for zero-touch auto-resume
        activeSenderFilesRef.current.set(fingerprint, {
          file,
          transferId: fileId,
          isFolderBundle,
          bundleFileCount,
        })

        const item: FileQueueItem = {
          fileId,
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
          progress: 0,
          status: 'QUEUED',
          direction: 'OUTBOUND',
          file,
          fingerprint,
          isFolderBundle,
          bundleFileCount,
        }
        toAdd.push(item)
        outboundQueueRef.current.push(item)
      })

      if (oversizedFiles.length) {
        setActiveError({ key: 'maxCapacityExceeded', param: oversizedFiles.join(', ') })
      }
      if (toAdd.length) {
        setFileQueue((prev) => [...prev, ...toAdd])

        // ── Send QUEUE_ANNOUNCEMENT to peer so receiver sees QUEUED items instantly
        const dc = dcRef.current
        if (dc && dc.readyState === 'open') {
          dc.send(JSON.stringify({
            type: 'QUEUE_ANNOUNCEMENT',
            files: toAdd.map(({ fileId, fileName, fileSize, fileType, isFolderBundle, bundleFileCount }) => ({
              fileId, fileName, fileSize, fileType, isFolderBundle, bundleFileCount,
            })),
          }))
        }

        processSendQueue()
      }
    },
    [getFileFingerprint, processSendQueue]
  )

  const handleFileSelect = (files: FileList | null) => {
    if (!files || !dcRef.current) return
    const items = Array.from(files).map((file) => ({ file }))
    handleFilesAdd(items)
  }

  const handleFolderSelect = async (files: FileList | null) => {
    if (!files || files.length === 0 || !dcRef.current) return
    try {
      setIsBundlingFolder(true)
      setBundlingCount(files.length)
      const { entries, folderName } = extractFilesFromDirectoryInput(files)
      if (entries.length === 0) {
        setIsBundlingFolder(false)
        return
      }
      const bundle = await createUncompressedFolderBundle(folderName, entries)
      setIsBundlingFolder(false)
      handleFilesAdd([{
        file: bundle.bundleFile,
        isFolderBundle: true,
        bundleFileCount: bundle.fileCount,
      }])
    } catch (err) {
      console.error('[FOLDER_BUNDLE] Failed to bundle folder:', err)
      setIsBundlingFolder(false)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (!dcRef.current) return

    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      try {
        const { entries, hasDirectory, topFolderName } = await extractFilesFromDataTransfer(e.dataTransfer.items)
        if (hasDirectory) {
          if (entries.length === 0) return
          setIsBundlingFolder(true)
          setBundlingCount(entries.length)
          const folderName = topFolderName || 'Folder'
          const bundle = await createUncompressedFolderBundle(folderName, entries)
          setIsBundlingFolder(false)
          handleFilesAdd([{
            file: bundle.bundleFile,
            isFolderBundle: true,
            bundleFileCount: bundle.fileCount,
          }])
          return
        } else if (entries.length > 0) {
          handleFilesAdd(entries.map((item) => ({ file: item.file })))
          return
        }
      } catch (err) {
        console.error('[DROP_HANDLER] Error extracting entries:', err)
        setIsBundlingFolder(false)
      }
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelect(e.dataTransfer.files)
    }
  }

  const handlePause = useCallback((fileId: string) => {
    pausedFileIdsRef.current.add(fileId)
    setFileQueue((prev) =>
      prev.map((q) => (q.fileId === fileId ? { ...q, status: 'PAUSED' } : q))
    )
    if (dcRef.current && dcRef.current.readyState === 'open') {
      dcRef.current.send(JSON.stringify({ type: 'FILE_PAUSE', fileId }))
    }
  }, [])

  const handleResume = useCallback((fileId: string) => {
    pausedFileIdsRef.current.delete(fileId)
    setFileQueue((prev) =>
      prev.map((q) => (q.fileId === fileId ? { ...q, status: 'TRANSFERRING' } : q))
    )
    if (roleRef.current === 'TRANSMITTER') {
      const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
      if (item && item.file && dcRef.current && dcRef.current.readyState === 'open') {
        const fingerprint = item.fingerprint || getFileFingerprint(item.file)
        dcRef.current.send(JSON.stringify({
          type: 'FILE_META',
          fileId: item.fileId,
          fingerprint,
          fileName: item.fileName,
          fileSize: item.fileSize,
          fileType: item.fileType,
          isFolderBundle: item.isFolderBundle,
          bundleFileCount: item.bundleFileCount,
        }))
      } else {
        processSendQueue()
      }
    } else if (roleRef.current === 'RECEIVER') {
      if (dcRef.current && dcRef.current.readyState === 'open') {
        dcRef.current.send(JSON.stringify({ type: 'FILE_RESUME_REQUEST', fileId }))
      }
    }
  }, [getFileFingerprint, processSendQueue])

  const handleAllowSave = useCallback((fileId: string) => {
    const quarantined = quarantinedBlobsRef.current.get(fileId)
    if (!quarantined) return
    const url = URL.createObjectURL(quarantined.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = quarantined.fileName
    a.click()
    URL.revokeObjectURL(url)
    quarantinedBlobsRef.current.delete(fileId)

    setFileQueue((prev) =>
      prev.map((q) =>
        q.fileId === fileId ? { ...q, status: 'COMPLETED' } : q
      )
    )
  }, [])

  const handleDiscard = useCallback((fileId: string) => {
    quarantinedBlobsRef.current.delete(fileId)
    setFileQueue((prev) =>
      prev.map((q) =>
        q.fileId === fileId ? { ...q, status: 'FAILED', isDiscarded: true } : q
      )
    )
  }, [])

  const handleForceSave = useCallback((fileId: string) => {
    const quarantined = quarantinedBlobsRef.current.get(fileId)
    if (!quarantined) return
    const url = URL.createObjectURL(quarantined.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = quarantined.fileName
    a.click()
    URL.revokeObjectURL(url)
    quarantinedBlobsRef.current.delete(fileId)

    setFileQueue((prev) =>
      prev.map((q) =>
        q.fileId === fileId ? { ...q, status: 'COMPLETED', isForceSaved: true } : q
      )
    )
  }, [])

  const handleSendMessage = useCallback(
    (text: string, mode: 'STANDARD' | 'SECRET_BEAM' = 'STANDARD') => {
      if (!text || !dcRef.current || dcRef.current.readyState !== 'open') return
      const timestamp = Date.now()

      if (mode === 'SECRET_BEAM') {
        const id = `sb-${timestamp}-${Math.random().toString(36).slice(2, 7)}`
        dcRef.current.send(JSON.stringify({ type: 'SECRET_BEAM', id, payload: text, timestamp }))
        setChatMessages((prev) => [
          ...prev,
          { id, sender: 'SELF', text, timestamp, type: 'SECRET_BEAM', isShredded: false },
        ])
      } else {
        const id = `${timestamp}-${Math.random().toString(36).slice(2)}`
        dcRef.current.send(JSON.stringify({ type: 'CHAT_MSG', id, text, timestamp }))
        setChatMessages((prev) => [
          ...prev,
          { id, sender: 'SELF', text, timestamp, type: 'STANDARD' },
        ])
      }
    },
    []
  )

  const handleBeamClipboard = useCallback(async () => {
    if (!dcRef.current || dcRef.current.readyState !== 'open') return
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clipText = await navigator.clipboard.readText()
        if (clipText && clipText.trim()) {
          const timestamp = Date.now()
          const id = `sb-${timestamp}-${Math.random().toString(36).slice(2, 7)}`
          dcRef.current.send(JSON.stringify({ type: 'SECRET_BEAM', id, payload: clipText, timestamp }))
          setChatMessages((prev) => [
            ...prev,
            { id, sender: 'SELF', text: clipText, timestamp, type: 'SECRET_BEAM', isShredded: false },
          ])
          return
        }
      }
    } catch {
      // clipboard access blocked
    }
    setActiveError({ raw: t.modeB.chat.clipboardEmptyOrDenied })
  }, [t])

  const handleCopyAndShred = useCallback(async (id: string, text: string) => {
    await copyToClipboardSafe(text)
    if (dcRef.current && dcRef.current.readyState === 'open') {
      dcRef.current.send(JSON.stringify({ type: 'SECRET_SHREDDED', id }))
    }
    setChatMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
    )
  }, [])

  const handleShred = useCallback((id: string) => {
    if (dcRef.current && dcRef.current.readyState === 'open') {
      dcRef.current.send(JSON.stringify({ type: 'SECRET_SHREDDED', id }))
    }
    setChatMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
    )
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  //  Derived state
  // ─────────────────────────────────────────────────────────────────────────

  const isConnected = phase === 'CONNECTED'
  const isIdle = phase === 'IDLE' || phase === 'ERROR' || phase === 'DISCONNECTED'

  const bufferDisplay = useMemo(() => formatBytes(bufferUsage), [bufferUsage])

  // ─────────────────────────────────────────────────────────────────────────
  //  Render
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-dvh w-full flex flex-col justify-start lg:justify-center items-center p-2.5 sm:p-5 lg:p-8 pb-10 sm:pb-8 antialiased selection:bg-emerald-500 selection:text-zinc-950 bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-300 font-mono">
      {/* ── Main Control Panel Container ──────────────────────────────── */}
      <div className="w-full max-w-4xl border border-zinc-300 bg-white dark:border-zinc-700/90 dark:bg-zinc-950 rounded-sm shadow-sm dark:shadow-[0_0_25px_rgba(0,0,0,0.85)] flex flex-col min-w-0">

        {/* ── Top System Bar ─────────────────────────────────────────── */}
        <header className="border-b border-zinc-200 dark:border-emerald-500/20 px-3 py-2.5 sm:px-5 sm:py-3.5 bg-zinc-50 dark:bg-zinc-900/60 flex flex-wrap items-center justify-between gap-y-2 gap-x-2 select-none min-w-0 w-full">
          <div className="flex items-center gap-2 min-w-0 shrink">
            <div className="w-6 h-6 rounded-none bg-zinc-100 border border-emerald-600/40 text-emerald-700 dark:bg-zinc-900 dark:border-emerald-500/40 flex items-center justify-center dark:text-emerald-400 shadow-xs dark:shadow-[0_0_8px_rgba(16,185,129,0.2)] shrink-0">
              <Shield size={14} strokeWidth={1.75} />
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="text-xs font-bold tracking-widest text-zinc-900 dark:text-zinc-100 truncate">{t.header.title}</span>
              <span className="text-emerald-600/40 dark:text-emerald-500/40 shrink-0">//</span>
              <span className="text-[10px] sm:text-[11px] text-zinc-500 tracking-wider shrink-0">{t.header.version}</span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 sm:gap-3 text-[11px] shrink-0 justify-end">
            <div className="flex items-center gap-1.5 min-w-0">
              {signalingOnline
                ? <Radio size={14} strokeWidth={1.75} className="text-emerald-700 dark:text-emerald-400 animate-pulse shrink-0" />
                : <WifiOff size={14} strokeWidth={1.75} className="text-red-600 dark:text-red-500 shrink-0" />
              }
              <span className="text-zinc-500 hidden md:inline">{t.header.netStatus}</span>
              <span className={`font-bold tracking-wider text-[10px] sm:text-[11px] ${signalingOnline ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-500'}`}>
                {signalingOnline ? t.header.activeMesh : t.header.signalingOffline}
              </span>
            </div>
            <span className="text-zinc-300 dark:text-zinc-700 hidden sm:inline">|</span>
            <div className="items-center gap-1 hidden sm:flex">
              <Lock size={12} strokeWidth={1.75} className="text-emerald-700/70 dark:text-emerald-500/60 shrink-0" />
              <span className="text-zinc-600 dark:text-zinc-400 tracking-wider text-[10px] sm:text-[11px]">{t.header.tlsDirect}</span>
            </div>
            <span className="text-zinc-300 dark:text-zinc-700">|</span>

            {/* Tactical HUD Visual Mode Toggle [ LIGHT | DARK ] */}
            <div className="flex items-center gap-1 text-[11px] tracking-wider font-mono">
              <span className="text-zinc-400 dark:text-zinc-600">[</span>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`transition-colors cursor-pointer py-1 ${
                  theme === 'light' ? 'text-emerald-700 font-bold' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-300'
                }`}
                title={t.header.themeToggleTitle}
                aria-label={t.header.themeToggleTitle}
              >
                {t.header.themeLight}
              </button>
              <span className="text-zinc-300 dark:text-zinc-700">|</span>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`transition-colors cursor-pointer py-1 ${
                  theme === 'dark' ? 'text-emerald-400 font-bold' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-300'
                }`}
                title={t.header.themeToggleTitle}
                aria-label={t.header.themeToggleTitle}
              >
                {t.header.themeDark}
              </button>
              <span className="text-zinc-400 dark:text-zinc-600">]</span>
            </div>
            <span className="text-zinc-300 dark:text-zinc-700">|</span>

            {/* Terminal Localization Toggle (EN | ID) */}
            <div className="flex items-center gap-1 text-[11px] tracking-wider font-mono">
              <span className="text-zinc-400 dark:text-zinc-600">[</span>
              <button
                type="button"
                onClick={() => toggleLang('EN')}
                className={`transition-colors cursor-pointer py-1 ${
                  lang === 'EN' ? 'text-emerald-700 font-bold dark:text-emerald-400' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-300'
                }`}
                aria-label="Switch language to English"
              >
                EN
              </button>
              <span className="text-zinc-300 dark:text-zinc-700">|</span>
              <button
                type="button"
                onClick={() => toggleLang('ID')}
                className={`transition-colors cursor-pointer py-1 ${
                  lang === 'ID' ? 'text-emerald-700 font-bold dark:text-emerald-400' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-300'
                }`}
                aria-label="Ganti bahasa ke Bahasa Indonesia"
              >
                ID
              </button>
              <span className="text-zinc-400 dark:text-zinc-600">]</span>
            </div>
          </div>
        </header>

        {/* ── Error Banner ───────────────────────────────────────────── */}
        {errorMsg && (
          <div className="border-b border-red-300 bg-red-50 dark:border-red-800/60 dark:bg-red-950/30 px-3.5 py-2.5 sm:px-5 flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400 text-[11px] min-w-0">
              <AlertTriangle size={14} strokeWidth={1.75} className="shrink-0" />
              <span className="break-words min-w-0">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveError(null)}
              className="text-red-600 hover:text-red-800 dark:text-red-600 dark:hover:text-red-400 cursor-pointer p-0.5 transition-colors duration-100 shrink-0"
              aria-label={t.errors.closeErrorBannerAria}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* ── Offline Warning ────────────────────────────────────────── */}
        {!signalingOnline && (
          <div className="border-b border-zinc-200 bg-zinc-100 dark:border-zinc-700/90 dark:bg-zinc-900/60 px-3.5 py-2.5 sm:px-5 flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 min-w-0">
            <Loader2 size={12} strokeWidth={1.75} className="animate-spin text-zinc-500 shrink-0" />
            <span className="break-words min-w-0">{t.offlineBanner.waiting.replace('{url}', SIGNALING_URL)}</span>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODE A: Handshake & Pairing View
        ══════════════════════════════════════════════════════════════ */}
        {!isConnected && (
          <main className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200 dark:divide-zinc-700/90 animate-mode-snap min-w-0 w-full">

            {/* Kolom Kiri: 01 // OUTBOUND_NODE */}
            <section className="p-4 sm:p-6 lg:p-7 flex flex-col justify-between bg-white dark:bg-zinc-950/60 min-w-0">
              <div className="min-w-0">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-emerald-500/20 pb-3 mb-4 sm:mb-5 gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wider text-emerald-700 dark:text-emerald-400 truncate">{t.modeA.transmitterTitle}</div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 font-medium truncate">{t.modeA.transmitterSubtitle}</div>
                  </div>
                  <span className="text-[10px] text-emerald-700 border border-emerald-600/30 dark:text-emerald-500/60 dark:border-emerald-500/20 px-1.5 py-0.5 rounded-none uppercase tracking-widest shrink-0">{t.modeA.badgeTx}</span>
                </div>

                <div className="space-y-3 mb-6">
                  {[
                    { icon: ShieldCheck, label: t.modeA.features.cryptoTitle, desc: t.modeA.features.cryptoDesc },
                    { icon: Zap, label: t.modeA.features.pipeTitle, desc: t.modeA.features.pipeDesc },
                    { icon: Flame, label: t.modeA.features.lifecycleTitle, desc: t.modeA.features.lifecycleDesc },
                  ].map(({ icon: Icon, label, desc }) => (
                    <div key={label} className="flex items-start gap-3 min-w-0">
                      <Icon size={14} strokeWidth={1.75} className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-zinc-900 dark:text-zinc-200 font-semibold text-[11px] truncate">{label}</div>
                        <div className="text-zinc-600 dark:text-zinc-500 text-[11px] leading-relaxed break-words">{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 min-w-0">
                {isIdle ? (
                  <ActionButton
                    label={t.modeA.btnInitRoom}
                    icon={Cpu}
                    variant="primary"
                    disabled={!signalingOnline}
                    onClick={handleInitializeRoom}
                    className="w-full min-w-0"
                  />
                ) : (
                  <div className="border border-emerald-600/40 bg-emerald-50/40 dark:border-emerald-500/40 dark:bg-zinc-900/90 rounded-sm p-3.5 sm:p-4 space-y-3 shadow-xs dark:shadow-[0_0_14px_rgba(16,185,129,0.1)] min-w-0">
                    <div className="flex items-center justify-between text-[11px] gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold tracking-wider truncate">
                        {phase === 'WAITING' ? (
                          <><span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-ping shrink-0" /><span className="truncate">{t.modeA.awaitingPeer}</span></>
                        ) : (
                          <><Loader2 size={12} strokeWidth={1.75} className="animate-spin shrink-0" /><span className="truncate">{t.modeA.handshakeProgress}</span></>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={requestDisconnect}
                        className="text-zinc-400 hover:text-zinc-700 dark:text-zinc-600 dark:hover:text-zinc-300 p-0.5 transition-all duration-100 cursor-pointer shrink-0"
                        title={t.modeA.terminateSession}
                        aria-label={t.modeA.terminateSession}
                      >
                        <X size={14} strokeWidth={1.75} />
                      </button>
                    </div>

                    {/* TRINITAS AKSES 1: Clickable Tactical PIN Card */}
                    <div
                      onClick={handleCopyPin}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleCopyPin() }}
                      className="group cursor-pointer bg-white border border-zinc-300 hover:border-emerald-600/70 dark:bg-zinc-950 dark:border-zinc-700/90 dark:hover:border-emerald-500/70 p-3.5 sm:p-4 rounded-sm transition-all duration-150 flex flex-col items-center justify-center text-center shadow-xs dark:shadow-[0_0_14px_rgba(0,0,0,0.5)] min-w-0"
                      title={t.modeA.clickToCopyPin}
                    >
                      <div className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1 group-hover:text-zinc-700 dark:group-hover:text-zinc-400 transition-colors">
                        {t.modeA.sessionToken}
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-emerald-700 dark:text-emerald-400 tracking-wider font-mono select-all whitespace-nowrap py-0.5">
                        {roomId}
                      </div>
                      <div className="mt-1 text-[11px] flex items-center justify-center gap-1.5 transition-colors">
                        {copiedPin ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1 bg-emerald-100 dark:bg-emerald-500/10 px-2.5 py-0.5 rounded-sm border border-emerald-600/30 dark:border-emerald-500/30">
                            <Check size={13} strokeWidth={2} /> {t.modeA.pinCopied}
                          </span>
                        ) : (
                          <span className="text-zinc-500 group-hover:text-emerald-700 dark:text-zinc-500 dark:group-hover:text-emerald-400 flex items-center gap-1">
                            <Copy size={13} strokeWidth={1.75} /> {t.modeA.clickablePinHint}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* TRINITAS AKSES 2 & 3: Copy Link & Tactical QR Buttons */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className={[
                          'w-full min-h-[42px] px-3 py-2.5 rounded-sm text-xs font-semibold border flex items-center justify-center gap-2',
                          'transition-all duration-150 cursor-pointer uppercase tracking-wider min-w-0',
                          copiedLink
                            ? 'bg-emerald-100 border-emerald-600/60 text-emerald-800 shadow-xs dark:bg-emerald-500/20 dark:border-emerald-500/60 dark:text-emerald-300 dark:shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                            : 'bg-zinc-100 border-zinc-300 text-zinc-800 hover:bg-zinc-200 hover:border-emerald-600/50 hover:text-emerald-700 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:border-emerald-500/50 dark:hover:text-emerald-400',
                        ].join(' ')}
                      >
                        {copiedLink ? (
                          <>
                            <Check size={14} strokeWidth={2} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                            <span className="truncate">{t.modeA.linkCopied}</span>
                          </>
                        ) : (
                          <>
                            <Link size={14} strokeWidth={1.75} className="shrink-0" />
                            <span className="truncate">{t.modeA.btnCopyLink}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsQrModalOpen(true)}
                        className="w-full min-h-[42px] px-3.5 py-2.5 rounded-sm text-xs font-semibold border bg-zinc-100 border-zinc-300 text-zinc-800 hover:bg-zinc-200 hover:border-emerald-600/50 hover:text-emerald-700 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:border-emerald-500/50 dark:hover:text-emerald-400 transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 uppercase tracking-wider shadow-xs min-w-0"
                        title={t.modeA.openQrModal}
                        aria-label={t.modeA.openQrModal}
                      >
                        <QrCode size={14} strokeWidth={1.75} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{t.modeA.btnQr}</span>
                      </button>
                    </div>

                    <div className="text-[10px] text-zinc-500 flex items-center justify-between gap-2 min-w-0">
                      <span className="truncate">{t.modeA.transmissionReady}</span>
                      <button
                        type="button"
                        onClick={handleInitializeRoom}
                        className="text-zinc-500 hover:text-emerald-700 dark:text-zinc-500 dark:hover:text-emerald-400 flex items-center gap-1 cursor-pointer transition-colors duration-100 uppercase shrink-0"
                      >
                        <RefreshCw size={10} strokeWidth={1.75} />{t.modeA.btnNewToken}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Kolom Kanan: 02 // INBOUND_NODE */}
            <section className="p-4 sm:p-6 lg:p-7 flex flex-col justify-between bg-white dark:bg-zinc-950/60 min-w-0">
              <div className="min-w-0">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-700/90 pb-3 mb-4 sm:mb-5 gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wider text-zinc-800 dark:text-zinc-300 truncate">{t.modeA.receiverTitle}</div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 font-medium truncate">{t.modeA.receiverSubtitle}</div>
                  </div>
                  <span className="text-[10px] text-zinc-500 border border-zinc-300 dark:text-zinc-600 dark:border-zinc-700/60 px-1.5 py-0.5 rounded-none uppercase tracking-widest shrink-0">{t.modeA.badgeRx}</span>
                </div>

                {/* One-Tap Deep-Link Handshake Detected Banner */}
                {isDeepLinkReady && (
                  <div className="p-3 bg-emerald-50 border border-emerald-600/50 dark:bg-emerald-950/30 dark:border-emerald-500/50 rounded-sm text-xs text-emerald-800 dark:text-emerald-300 font-bold mb-4 flex items-center gap-2.5 animate-pulse min-w-0">
                    <Zap size={15} strokeWidth={2} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="break-words min-w-0">{t.modeA.linkDetectedBanner}</span>
                  </div>
                )}

                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed mb-4 break-words">
                  {t.modeA.receiverDesc}
                </p>
                <div className="p-2.5 bg-zinc-50 border border-zinc-200 dark:bg-zinc-900/50 dark:border-zinc-700/90 rounded-sm text-[11px] text-zinc-500 space-y-1 mb-6 min-w-0">
                  <div className="flex justify-between items-center gap-2 min-w-0">
                    <span className="truncate">{t.modeA.handshakeProtocolLabel}</span>
                    <span className="text-zinc-800 dark:text-zinc-300 shrink-0">{t.modeA.handshakeProtocolValue}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2 min-w-0">
                    <span className="truncate">{t.modeA.bufferCapacityLabel}</span>
                    <span className="text-zinc-800 dark:text-zinc-300 shrink-0">{t.modeA.bufferCapacityValue}</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 min-w-0">
                {isIdle ? (
                  <form onSubmit={handleEstablishLink} className="space-y-3 min-w-0">
                    <div>
                      <label htmlFor="inbound-token-input" className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                        {t.modeA.inputTokenLabel}
                      </label>
                      <TokenInput
                        id="inbound-token-input"
                        value={joinInput}
                        onChange={(val) => setJoinInput(val.toUpperCase())}
                        placeholder={t.modeA.inputTokenPlaceholder}
                        prefixIcon={Terminal}
                        disabled={!signalingOnline}
                        maxLength={12}
                        ariaLabel={t.modeA.inputTokenAria}
                      />
                    </div>
                    <ActionButton
                      label={t.modeA.btnEstablishLink}
                      icon={ArrowRight}
                      variant="secondary"
                      disabled={!joinInput.trim() || !signalingOnline}
                      type="submit"
                      className={`w-full min-w-0 ${isDeepLinkReady ? 'ring-2 ring-emerald-500/60 shadow-xs dark:shadow-[0_0_12px_rgba(16,185,129,0.25)]' : ''}`}
                    />
                  </form>
                ) : (
                  <div className="border border-zinc-300 bg-zinc-50 dark:border-zinc-700/90 dark:bg-zinc-900/90 rounded-sm p-4 flex items-center justify-between gap-3 text-[11px] text-zinc-600 dark:text-zinc-400 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Loader2 size={14} strokeWidth={1.75} className="animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">{t.modeA.negotiatingHandshake} <span className="text-emerald-700 dark:text-emerald-400 font-bold">{roomId}</span></span>
                    </div>
                    <button
                      type="button"
                      onClick={requestDisconnect}
                      className="text-zinc-400 hover:text-zinc-700 dark:text-zinc-600 dark:hover:text-zinc-300 p-0.5 transition-all duration-100 cursor-pointer shrink-0"
                      title={t.modeA.abortHandshake}
                      aria-label={t.modeA.abortHandshake}
                    >
                      <X size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                )}
              </div>
            </section>
          </main>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODE B: Active Tactical Workspace (CONNECTED)
        ══════════════════════════════════════════════════════════════ */}
        {isConnected && (
          <main className="flex flex-col animate-mode-snap min-w-0 w-full">
            {/* 2-Column Tactical Workspaces */}
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200 dark:divide-zinc-700/90 min-w-0 w-full flex-1">

              {/* Panel Kiri: DATA_PIPELINE — File Transfer */}
              <section className="lg:col-span-6 p-4 sm:p-6 lg:p-7 flex flex-col gap-3.5 sm:gap-4 bg-white dark:bg-zinc-950/60 min-w-0">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-emerald-500/20 pb-3 flex-wrap gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wider text-emerald-700 dark:text-emerald-400 truncate">{t.modeB.dispatchTitle}</div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 font-medium truncate">{t.modeB.dispatchSubtitle}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-pulse shadow-[0_0_6px_rgba(16,185,129,0.6)]" />
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold tracking-wider">{t.modeB.badgeSynced}</span>
                    <span className="text-zinc-300 dark:text-zinc-700">|</span>
                    <span className="text-[10px] text-zinc-500 font-mono">{roomId}</span>
                  </div>
                </div>

                {/* Payload Metrics Bar */}
                <PayloadMetricsBar fileQueue={fileQueue} t={t.modeB.metrics} />

                {/* Network Interruption Alert */}
                {isNetworkInterrupted && (
                  <div className="border border-amber-500/60 bg-amber-500/10 dark:bg-amber-500/15 p-2.5 rounded-sm flex items-center justify-between gap-2.5 animate-pulse min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <WifiOff size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 truncate">
                        {t.modeB.networkInterrupted}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-amber-600 dark:text-amber-300 uppercase tracking-widest shrink-0">
                      {t.modeB.reconnectingMesh}
                    </span>
                  </div>
                )}

                {/* Bundling Progress Banner */}
                {isBundlingFolder && (
                  <div className="border border-cyan-500/60 bg-cyan-500/10 dark:bg-cyan-500/15 p-2.5 rounded-sm flex items-center justify-between gap-2.5 animate-pulse min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderArchive size={15} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
                      <span className="text-[11px] font-mono font-bold text-cyan-700 dark:text-cyan-400 truncate">
                        {t.modeB.bundlingFolder}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-cyan-600 dark:text-cyan-300 uppercase tracking-widest shrink-0">
                      {bundlingCount} FILES
                    </span>
                  </div>
                )}

                {/* Drop zone */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={t.modeB.dropzone.ariaLabel}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click() }}
                  className={[
                    'border border-dashed border-zinc-300 dark:border-zinc-700 rounded-sm p-4 sm:p-5',
                    'flex flex-col items-center justify-center gap-2 text-center cursor-pointer min-w-0',
                    'transition-all duration-100 ease-out group',
                    'hover:border-emerald-600/50 hover:bg-emerald-50/40 hover:shadow-xs dark:hover:border-emerald-500/50 dark:hover:shadow-[0_0_14px_rgba(16,185,129,0.15)] dark:hover:bg-emerald-500/5',
                  ].join(' ')}
                >
                  <FolderOpen size={18} strokeWidth={1.75} className="text-zinc-400 group-hover:text-emerald-700 dark:text-zinc-600 dark:group-hover:text-emerald-400 transition-colors duration-100 shrink-0" />
                  <span className="text-[11px] text-zinc-600 group-hover:text-zinc-900 dark:text-zinc-500 dark:group-hover:text-zinc-300 transition-colors duration-100 break-words">
                    {t.modeB.dropzone.title} <span className="text-zinc-400 dark:text-zinc-600">{t.modeB.dropzone.orClick}</span>
                  </span>
                  <span className="text-[10px] text-zinc-400 dark:text-zinc-600">{t.modeB.dropzone.maxFileSize}</span>

                  {/* Dual Action Tactical Buttons: + FILES & + FOLDER */}
                  <div className="flex items-center gap-2 mt-1 w-full max-w-xs justify-center" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-1 px-2.5 text-[10px] font-mono font-bold uppercase tracking-wider border border-zinc-300 bg-white hover:border-emerald-600 hover:text-emerald-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400 rounded-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <HardDrive size={11} />
                      <span>{t.modeB.dropzone.btnSelectFiles}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="flex-1 py-1 px-2.5 text-[10px] font-mono font-bold uppercase tracking-wider border border-cyan-500/60 bg-cyan-50/50 hover:border-cyan-600 hover:text-cyan-800 text-cyan-700 dark:border-cyan-500/40 dark:bg-cyan-950/30 dark:text-cyan-400 dark:hover:border-cyan-400 rounded-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <FolderArchive size={11} />
                      <span>{t.modeB.dropzone.btnSelectFolder}</span>
                    </button>
                  </div>
                </div>

                {/* Hidden standard file picker */}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleFileSelect(e.target.files)
                    e.target.value = ''
                  }}
                />

                {/* Hidden directory picker input */}
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  // @ts-expect-error webkitdirectory is standard in WebKit/Blink/Gecko but non-standard in TS types
                  webkitdirectory=""
                  directory=""
                  className="hidden"
                  onChange={(e) => {
                    handleFolderSelect(e.target.files)
                    e.target.value = ''
                  }}
                />

                {/* File queue list with Industrial Scrollbar + auto-scroll */}
                <div className="industrial-scrollbar flex-1 space-y-2 min-h-[90px] max-h-[260px] sm:max-h-[320px] overflow-y-auto min-w-0">
                  {fileQueue.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center py-6">
                      <FileX2 size={20} strokeWidth={1.75} className="text-zinc-400 dark:text-zinc-700 mb-2" />
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-600">{t.modeB.queue.emptyNotice}</span>
                    </div>
                  ) : (
                    fileQueue.map((item) => (
                      <FileQueueRow
                        key={item.fileId}
                        fileName={item.fileName}
                        fileSize={item.fileSize}
                        progress={item.progress}
                        status={item.status}
                        direction={item.direction}
                        crc32={item.crc32}
                        expectedCrc32={item.expectedCrc32}
                        quarantineReason={item.quarantineReason}
                        isForceSaved={item.isForceSaved}
                        isDiscarded={item.isDiscarded}
                        isFolderBundle={item.isFolderBundle}
                        bundleFileCount={item.bundleFileCount}
                        isResumed={item.isResumed}
                        resumedFromOffset={item.resumedFromOffset}
                        onAllowSave={() => handleAllowSave(item.fileId)}
                        onDiscard={() => handleDiscard(item.fileId)}
                        onForceSave={() => handleForceSave(item.fileId)}
                        onPause={() => handlePause(item.fileId)}
                        onResume={() => handleResume(item.fileId)}
                        t={t.modeB.queue}
                      />
                    ))
                  )}
                  <div ref={fileQueueEndRef} />
                </div>
              </section>

              {/* Panel Kanan: TERMINAL_COMMS — Ephemeral Chat */}
              <section className="lg:col-span-6 p-4 sm:p-6 lg:p-7 flex flex-col gap-3.5 sm:gap-4 bg-white dark:bg-zinc-950/60 min-w-0">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-700/90 pb-3 flex-wrap gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wider text-zinc-800 dark:text-zinc-300 truncate">{t.modeB.terminalTitle}</div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 font-medium truncate">{t.modeB.terminalSubtitle}</div>
                  </div>
                  <span className="text-[10px] text-zinc-500 border border-zinc-300 dark:text-zinc-600 dark:border-zinc-700/60 px-1.5 py-0.5 rounded-none uppercase tracking-widest shrink-0">{t.modeB.badgeMsg}</span>
                </div>

                {/* Modular Chat Terminal Box */}
                <ChatTerminalBox
                  messages={chatMessages}
                  onSendMessage={handleSendMessage}
                  onBeamClipboard={handleBeamClipboard}
                  onCopyAndShred={handleCopyAndShred}
                  onShred={handleShred}
                  isConnected={isConnected}
                  t={t.modeB.chat}
                />
              </section>
            </div>

            {/* ── Unified Tactical Session Bar (Full Width across Mode B) ── */}
            <div className="border-t border-zinc-200 dark:border-zinc-700/90 bg-zinc-50/90 dark:bg-zinc-900/60 px-4 py-3 sm:px-6 sm:py-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] text-zinc-500 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-pulse shadow-[0_0_6px_rgba(16,185,129,0.7)] shrink-0" />
                  <span className="uppercase tracking-wider text-zinc-500">{t.modeB.sessionInfo.activePeerLink}</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-bold truncate font-mono">{roomId}</span>
                </div>
                <span className="text-zinc-300 dark:text-zinc-700 hidden sm:inline">|</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <Lock size={12} strokeWidth={1.75} className="text-emerald-700/80 dark:text-emerald-400/80 shrink-0" />
                  <span className="text-zinc-600 dark:text-zinc-400 font-semibold truncate tracking-wider">{t.modeB.sessionInfo.netStatus}</span>
                </div>
                <span className="text-zinc-300 dark:text-zinc-700 hidden sm:inline">|</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="uppercase tracking-wider text-zinc-500">{t.modeB.sessionInfo.roleLabel}</span>
                  <span className="text-zinc-800 dark:text-zinc-300 font-semibold uppercase tracking-wider px-1.5 py-0.5 border border-zinc-300 dark:border-zinc-700 rounded-none text-[9px] sm:text-[10px]">
                    {role === 'TRANSMITTER' ? t.modeB.sessionInfo.roleTransmitter : role === 'RECEIVER' ? t.modeB.sessionInfo.roleReceiver : '—'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end shrink-0">
                <button
                  type="button"
                  onClick={requestDisconnect}
                  className="w-full sm:w-auto min-h-[38px] sm:min-h-[34px] px-4 py-1.5 text-[11px] font-bold font-mono border border-red-600/70 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white dark:border-red-500/60 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-500 dark:hover:text-zinc-950 rounded-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-150 uppercase tracking-wider shadow-xs dark:shadow-[0_0_12px_rgba(239,68,68,0.2)] active:scale-[0.99]"
                  title={t.modeB.btnDisconnect}
                  aria-label={t.modeB.btnDisconnect}
                >
                  <Unplug size={13} strokeWidth={1.75} className="shrink-0" />
                  <span>{t.modeB.btnDisconnect}</span>
                </button>
              </div>
            </div>
          </main>
        )}

        {/* ── Integrated Telemetry Footer ──────────────────────────────── */}
        <footer className="border-t border-zinc-200 bg-zinc-50 dark:border-zinc-700/90 dark:bg-zinc-900/50 grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-700/90 min-w-0 w-full">
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-2.5 min-w-0">
            <Network size={14} strokeWidth={1.75} className="text-zinc-400 dark:text-zinc-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500 dark:text-zinc-600 truncate">{t.footer.architectureLabel}</div>
              <div className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-300 truncate">{t.footer.architectureValue}</div>
            </div>
          </div>
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-2.5 min-w-0">
            <Lock size={14} strokeWidth={1.75} className="text-emerald-700/70 dark:text-emerald-500/60 shrink-0" />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500 dark:text-zinc-600 truncate">{t.footer.cipherLabel}</div>
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 truncate">{t.footer.cipherValue}</div>
            </div>
          </div>
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-2.5 min-w-0">
            <HardDrive size={14} strokeWidth={1.75} className="text-zinc-400 dark:text-zinc-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500 dark:text-zinc-600 truncate">{t.footer.bufferLabel}</div>
              <div className={`text-[11px] font-semibold truncate ${bufferUsage > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-500'}`}>
                {bufferUsage > 0 ? bufferDisplay : t.footer.bufferIdle}
              </div>
            </div>
          </div>
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-2.5 min-w-0">
            <Wifi size={14} strokeWidth={1.75} className={`shrink-0 ${isConnected ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-400 dark:text-zinc-500'}`} />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500 dark:text-zinc-600 truncate">{t.footer.tunnelLabel}</div>
              <div className={`text-[11px] font-bold truncate ${
                isConnected ? 'text-emerald-700 dark:text-emerald-400' :
                phase === 'WAITING' || phase === 'HANDSHAKE' ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-500'
              }`}>
                {isConnected ? t.footer.statusEngaged :
                 phase === 'WAITING' ? t.footer.statusAwaiting :
                 phase === 'HANDSHAKE' ? t.footer.statusHandshaking : t.footer.statusStandby}
              </div>
            </div>
          </div>
        </footer>

      </div>

      {/* ── Tactical HUD QR Modal ────────────────────────────────────── */}
      <QrModal
        isOpen={isQrModalOpen && phase !== 'CONNECTED'}
        roomToken={roomId ?? ''}
        joinUrl={joinUrl}
        onClose={() => setIsQrModalOpen(false)}
        t={t.qrModal}
      />

      {/* ── Tactical Exit Confirmation Modal (Anti-Back & Anti-Reload Guard) ── */}
      <ConfirmExitModal
        isOpen={isConfirmExitOpen}
        onClose={() => setIsConfirmExitOpen(false)}
        onConfirm={() => {
          setIsConfirmExitOpen(false)
          handleDisconnect()
        }}
        t={t.confirmExitModal}
      />
    </div>
  )
}

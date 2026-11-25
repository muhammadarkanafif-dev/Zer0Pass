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
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Crosshair,
  FileUp,
  FileX2,
  Flame,
  FolderArchive,
  FolderUp,
  Laptop,
  Link,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Network,
  Pause,
  Pencil,
  Play,
  QrCode,
  Radar,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Users,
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
import { BurnVaultModal } from './components/BurnVaultModal'
import { ClearQueueModal } from './components/ClearQueueModal'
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
import {
  calculateTransferProgress,
  decodeMultiplexedChunk,
  encodeMultiplexedChunkPrecomputed,
  formatBytes,
} from './utils/protocol'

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
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED' | 'QUARANTINED' | 'INTERRUPTED' | 'PAUSED' | 'INCINERATED'
  direction: 'OUTBOUND' | 'INBOUND'
  file?: File // only for OUTBOUND
  fingerprint?: string
  crc32?: string
  expectedCrc32?: string
  receivedBytes?: number
  totalBytes?: number
  isResumeAttempt?: boolean
  quarantineReason?: 'DANGEROUS_FILE' | 'INTEGRITY_MISMATCH'
  isForceSaved?: boolean
  isDiscarded?: boolean
  isFolderBundle?: boolean
  bundleFileCount?: number
  isResumed?: boolean
  resumedFromOffset?: number
  isBurnVault?: boolean
  burnDuration?: number
  targetPeerId?: string | 'ALL'
  senderPeerId?: string
  peerLabel?: string
}

export interface QuarantinedBlobItem {
  blob: Blob
  fileName: string
  fileId: string
  fingerprint?: string
}

/**
 * Robust cross-browser and mobile-friendly file downloader.
 * Appends link to document body, triggers click, and defers object URL
 * revocation by 60 seconds to ensure mobile Safari, Chrome Android, and
 * Windows Explorer finish writing the blob to disk.
 */
function triggerDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.style.display = 'none'
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    try {
      if (a.parentNode) {
        a.parentNode.removeChild(a)
      }
      URL.revokeObjectURL(url)
    } catch {
      // ignore cleanup errors
    }
  }, 60000)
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

// ─── Multi-Peer Presence & Radar Types ───────────────────────────────────────

export interface RemotePeerNode {
  peerId: string
  deviceName: string
  deviceType: 'mobile' | 'desktop'
  role?: 'TRANSMITTER' | 'RECEIVER' | 'PEER'
  connected: boolean
}

function getLocalDeviceInfo(): { peerId: string; deviceName: string; deviceType: 'mobile' | 'desktop'; callsign: string } {
  let peerId: string
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const saved =
      window.sessionStorage.getItem('zer0pass_session_peer_id') ||
      window.sessionStorage.getItem('zer0pass_peer_id')
    if (saved) {
      peerId = saved
    } else {
      peerId = 'peer-' + Math.random().toString(36).slice(2, 10)
      window.sessionStorage.setItem('zer0pass_session_peer_id', peerId)
      window.sessionStorage.setItem('zer0pass_peer_id', peerId)
    }
  } else {
    peerId = 'peer-' + Math.random().toString(36).slice(2, 10)
  }

  const callsign = peerId.slice(-4).toUpperCase()

  let customName = ''
  if (typeof window !== 'undefined' && window.localStorage) {
    customName = (window.localStorage.getItem('zer0pass_custom_device_name') || '').trim()
  }

  if (typeof navigator === 'undefined') {
    const devName = customName ? `${customName} • ${callsign}` : `Node • ${callsign}`
    return { peerId, deviceName: devName, deviceType: 'desktop', callsign }
  }
  const ua = navigator.userAgent
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua)
  const isAndroid = /android/i.test(ua)
  const isIOS = /iphone|ipad|ipod/i.test(ua)
  const isMac = /macintosh|mac os/i.test(ua)
  const isWindows = /windows/i.test(ua)
  const isLinux = /linux/i.test(ua)

  let osLabel = 'Device'
  if (isAndroid) osLabel = 'Android'
  else if (isIOS) osLabel = 'iOS'
  else if (isWindows) osLabel = 'Windows'
  else if (isMac) osLabel = 'macOS'
  else if (isLinux) osLabel = 'Linux'

  const deviceType: 'mobile' | 'desktop' = isMobile ? 'mobile' : 'desktop'
  const deviceName = customName ? `${customName} • ${callsign}` : `${osLabel} • ${callsign}`

  return {
    peerId,
    deviceName,
    deviceType,
    callsign,
  }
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
const RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

const CHUNK_PAYLOAD_SIZE = 64 * 1024 // 64 KB payload per multiplexed binary packet (SCTP safe)
const READ_WINDOW_SIZE = 1024 * 1024 // 1 MB Macro-slice disk read window
const BUFFER_LOW = 128 * 1024 // 128 KB Low-Water Mark threshold for bufferedamountlow (Mobile-Safe)
const HIGH_WATER_MARK = 1024 * 1024 // 1 MB High-Water Mark adaptive backpressure ceiling
const CHUNK_CONSOLIDATION_THRESHOLD = 16 * 1024 * 1024 // 16 MB Periodic Consolidation (Anti-OOM in mobile)
const MAX_CONCURRENT_STREAMS = 3 // Up to 3 parallel concurrent file transfer streams
const MAX_FILE_SIZE = 1_073_741_824 // 1 GB
const THROTTLE_INTERVAL_MS = 120 // 120 ms UI render cap (anti CPU freeze)
const PING_INTERVAL_MS = 3000 // 3s application-level heartbeat

// ─── Binary Framing Helpers imported from ./utils/protocol ───────────────────

const textEncoder = new TextEncoder()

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
  const [isMobileExpanded, setIsMobileExpanded] = useState(false)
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
    <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 rounded-xl divide-y divide-zinc-100 dark:divide-zinc-800/80 min-w-0 w-full shadow-xs">
      {/* Header */}
      <div className="px-3.5 py-2 flex items-center justify-between gap-2 min-w-0 flex-wrap text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight leading-snug">{t.sessionTelemetry}</span>
          <span className="text-zinc-400 font-mono tabular-nums text-[11px] leading-snug">
            {sessionCount} {formatCount(sessionCount)} · {formatBytes(sessionTotal)}
          </span>
        </div>

        {/* Mobile quick metrics strip + expand button */}
        <div className="sm:hidden flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{combinedProgress}%</span>
          </div>
          <button
            type="button"
            onClick={() => setIsMobileExpanded((prev) => !prev)}
            className="p-1 rounded text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors cursor-pointer"
            aria-label={isMobileExpanded ? 'Sembunyikan detail' : 'Tampilkan detail'}
          >
            {isMobileExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Metrics Grid: Hidden on mobile unless expanded; always visible on desktop (sm:grid) */}
      <div className={`${isMobileExpanded ? 'grid' : 'hidden sm:grid'} grid-cols-2 sm:grid-cols-4 gap-2.5 p-2.5 min-w-0 animate-mode-snap`}>
        <div className="p-2.5 bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 rounded-lg min-w-0">
          <div className="flex items-center gap-1.5 mb-1 min-w-0">
            <ArrowUpRight size={13} strokeWidth={1.75} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 font-medium leading-snug">{t.outbound}</span>
          </div>
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 leading-tight">{formatCount(outbound.length)}</div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 leading-snug">{formatBytes(outTotal)}</div>
        </div>
        <div className="p-2.5 bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 rounded-lg min-w-0">
          <div className="flex items-center gap-1.5 mb-1 min-w-0">
            <ArrowDownLeft size={13} strokeWidth={1.75} className="text-zinc-500 dark:text-zinc-400 shrink-0" />
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 font-medium leading-snug">{t.inbound}</span>
          </div>
          <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 leading-tight">{formatCount(inbound.length)}</div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 leading-snug">{formatBytes(inTotal)}</div>
        </div>
        <div className="p-2.5 bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 rounded-lg min-w-0">
          <div className="flex items-center gap-1.5 mb-1 min-w-0">
            <Network size={13} strokeWidth={1.75} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 font-medium leading-snug">{t.sessionVol}</span>
          </div>
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-tight font-mono tabular-nums">{formatBytes(sessionTotal)}</div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 leading-snug">{sessionCount} {formatCount(sessionCount)}</div>
        </div>
        <div className="p-2.5 bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 rounded-lg min-w-0 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 mb-1 min-w-0">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 font-medium leading-snug">STATUS</span>
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">{combinedProgress}%</span>
          </div>
          <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-700 rounded-full overflow-hidden mt-1">
            <div
              className="h-full bg-emerald-500 transition-all duration-150 ease-out rounded-full"
              style={{ width: `${combinedProgress}%` }}
            />
          </div>
          <div className="text-[10px] font-mono text-zinc-400 mt-1 leading-snug">Direct WebRTC</div>
        </div>
      </div>
    </div>
  )
}

// ─── Receiver Multi-Stream State Interface ───────────────────────────────────

interface ReceiverStreamState {
  fileId: string
  fingerprint?: string
  fileName: string
  fileSize: number
  fileType: string
  isFolderBundle?: boolean
  bundleFileCount?: number
  blobParts: Blob[]
  pendingChunks: Uint8Array[]
  pendingBytes: number
  receivedBytes: number
  crcState: number
  isBurnVault?: boolean
  burnDuration?: number
  targetPeerId?: string | 'ALL'
  senderPeerId?: string
  peerLabel?: string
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
  const iceCandidatesMapRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())
  const phaseRef = useRef<ConnectionPhase>('IDLE')
  const pendingJoinRoomRef = useRef<string | null>(null)
  const connectWsRef = useRef<(() => void) | null>(null)

  // ── Render role state (synchronized with roleRef to satisfy react-hooks/refs)
  const [role, setRole] = useState<Role | null>(null)

  const updateRole = useCallback((newRole: Role | null) => {
    roleRef.current = newRole
    setRole(newRole)
  }, [])

  // ── Multi-Stream File Transfer State ──────────────────────────────────────
  const outboundQueueRef = useRef<FileQueueItem[]>([])
  const activeSendingStreamsRef = useRef<Set<string>>(new Set())
  const inFlightTransfersRef = useRef<Set<string>>(new Set())
  const activeTransferAbortRef = useRef<Map<string, AbortController>>(new Map())
  const senderCheckpointsRef = useRef<Map<string, Map<number, number>>>(new Map())
  const receiverStreamsRef = useRef<Map<string, ReceiverStreamState>>(new Map())
  const quarantinedBlobsRef = useRef<Map<string, QuarantinedBlobItem>>(new Map())
  const messageQueueRef = useRef<Promise<void>>(Promise.resolve())

  // Wave 2 & Turbo: Active Sender & Partial Receiver Retention Maps
  const activeSenderFilesRef = useRef<Map<string, {
    file: File
    transferId: string
    isFolderBundle?: boolean
    bundleFileCount?: number
  }>>(new Map())

  const partialReceiverBuffersRef = useRef<Map<string, {
    blobParts: Blob[]
    pendingChunks: Uint8Array[]
    pendingBytes: number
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
  const iceDisconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const transferEpochRef = useRef(0)
  const lastRejoinTimestampRef = useRef<number>(0)
  const handlePauseTransferRef = useRef<(fileId: string) => void>(() => {})
  const handleResumeTransferRef = useRef<(fileId: string) => void>(() => {})
  // Completed File Receipt Registry (Persists across chunk cleanup for instant resume reconciliation)
  const completedReceiptsRef = useRef<Map<string, { receivedBytes: number; crc32?: string; timestamp: number }>>(new Map())

  // Wave 2: RAW Folder Bundling State
  const [isBundlingFolder, setIsBundlingFolder] = useState(false)
  const [bundlingCount, setBundlingCount] = useState(0)

  // ── UI Telemetry Throttling Refs (120ms Render Cap — Anti CPU Freeze) ──────
  const fileProgressRef = useRef<Map<string, { progress: number; sent: number; status: FileQueueItem['status'] }>>(new Map())
  const uiSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Multi-Peer Presence & Node Radar Targeting State ──────────────────────
  const [localDevice, setLocalDevice] = useState(() => getLocalDeviceInfo())
  const localDeviceRef = useRef(localDevice)
  useEffect(() => {
    localDeviceRef.current = localDevice
  }, [localDevice])
  const myPeerIdRef = useRef<string>(localDevice.peerId)
  const [isRenameModalOpen, setIsRenameModalOpen] = useState(false)
  const [renameInput, setRenameInput] = useState('')
  const [remotePeers, setRemotePeers] = useState<RemotePeerNode[]>([])
  const remotePeersRef = useRef<RemotePeerNode[]>([])
  useEffect(() => {
    remotePeersRef.current = remotePeers
  }, [remotePeers])

  const [selectedTargetId, setSelectedTargetId] = useState<string | 'ALL'>('ALL')
  const selectedTargetIdRef = useRef<string | 'ALL'>('ALL')
  useEffect(() => {
    selectedTargetIdRef.current = selectedTargetId
  }, [selectedTargetId])

  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map())
  const dataChannelsRef = useRef<Map<string, RTCDataChannel>>(new Map())

  const getTargetDataChannels = useCallback((targetId?: string | 'ALL'): RTCDataChannel[] => {
    const target = targetId || selectedTargetIdRef.current
    if (target && target !== 'ALL') {
      const specific = dataChannelsRef.current.get(target)
      if (specific && specific.readyState === 'open') {
        return [specific]
      }
    }
    const openChannels = Array.from(dataChannelsRef.current.values()).filter((dc) => dc.readyState === 'open')
    if (openChannels.length > 0) return openChannels
    if (dcRef.current && dcRef.current.readyState === 'open') return [dcRef.current]
    return []
  }, [])

  // ── Dual-Path Express Signal Delivery (DataChannel + WebSocket Fallback Relay) ──
  const sendDualPathSignal = useCallback(
    (payload: Record<string, unknown>, targetPeerId?: string) => {
      const jsonStr = JSON.stringify(payload)
      const targetChannels = getTargetDataChannels(targetPeerId || selectedTargetIdRef.current)
      // 1. Send via active WebRTC DataChannel(s)
      for (const dc of targetChannels) {
        if (dc.readyState === 'open') {
          try {
            dc.send(jsonStr)
          } catch {
            // ignore DC send error
          }
        }
      }
      // 2. Secondary fallback path: WebSocket in-memory relay via server
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: 'SIGNAL_FILE_CONTROL',
              roomId: roomIdRef.current,
              targetPeerId: targetPeerId || selectedTargetIdRef.current || 'ALL',
              fromPeerId: myPeerIdRef.current,
              payload,
            })
          )
        } catch {
          // ignore WS send error
        }
      }
    },
    [getTargetDataChannels]
  )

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
  const [clearQueueModalType, setClearQueueModalType] = useState<'NORMAL' | 'VAULT' | null>(null)
  const [isDeepLinkReady, setIsDeepLinkReady] = useState(initialDeepLink.isReady)
  const [fileQueue, setFileQueue] = useState<FileQueueItem[]>([])
  const fileQueueRef = useRef<FileQueueItem[]>([])
  useEffect(() => {
    fileQueueRef.current = fileQueue
  }, [fileQueue])
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [bufferUsage, setBufferUsage] = useState(0)
  const [standbyNotice, setStandbyNotice] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const fileQueueEndRef = useRef<HTMLDivElement>(null)

  // ── Wave 3: Burn-After-Read Vault State (RAM-Only Volatile Ingestion) ──────
  const [burnVaultDuration, setBurnVaultDuration] = useState<number>(30)
  const burnVaultBlobsRef = useRef<Map<string, { blob: Blob; fileName: string; fileType: string; burnDuration: number }>>(new Map())
  const [activeBurnVaultFile, setActiveBurnVaultFile] = useState<{ fileId: string; blob: Blob; fileName: string; fileType: string; burnDuration: number } | null>(null)
  const vaultFileInputRef = useRef<HTMLInputElement>(null)

  // ── 2-Tab Workflow Architecture State (Quick Drop vs Stealth Vault) ────────
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'DROP' | 'VAULT'>('DROP')
  const activeWorkspaceTabRef = useRef<'DROP' | 'VAULT'>('DROP')
  const [unreadDropCount, setUnreadDropCount] = useState<number>(0)
  const [unreadVaultCount, setUnreadVaultCount] = useState<number>(0)

  const switchTab = useCallback((tab: 'DROP' | 'VAULT') => {
    activeWorkspaceTabRef.current = tab
    setActiveWorkspaceTab(tab)
    if (tab === 'DROP') {
      setUnreadDropCount(0)
    } else {
      setUnreadVaultCount(0)
    }
  }, [])

  // ── Responsive Mobile Sub-Switchers (Zero-Regression UI/UX) ────────────────
  const [userSelectedLobbyTab, setUserSelectedLobbyTab] = useState<'SEND' | 'RECEIVE' | null>(null)
  const mobileLobbyTab: 'SEND' | 'RECEIVE' =
    phase === 'WAITING' || role === 'TRANSMITTER'
      ? 'SEND'
      : userSelectedLobbyTab ?? (isDeepLinkReady || Boolean(initialDeepLink.token) || joinInput.trim().length > 0 ? 'RECEIVE' : 'SEND')

  // ── Interactive Spec Tooltip Popover State (Educational Hover & Tap) ─────────
  const [activeTooltipBadge, setActiveTooltipBadge] = useState<string | null>(null)
  useEffect(() => {
    if (!activeTooltipBadge) return
    const handleClickOutside = () => setActiveTooltipBadge(null)
    window.addEventListener('click', handleClickOutside)
    return () => window.removeEventListener('click', handleClickOutside)
  }, [activeTooltipBadge])

  // ── Smart LAN Bridge State (Real-Time Wi-Fi/Ethernet IP for Mobile QR & Link) ──
  const [serverLanIp, setServerLanIp] = useState<string | null>(null)
  const [serverLanIps, setServerLanIps] = useState<string[]>([])
  const [selectedLanIp, setSelectedLanIp] = useState<string | null>(null)

  // ── Wave 3 & Hotfix: Fast-Lane Dual-Path Seen IDs (0ms Latency Chat) ──────
  const seenMessageIdsRef = useRef<Set<string>>(new Set())

  // Reactive translated error message
  const errorMsg = useMemo(() => {
    if (!activeError) return null
    return renderErrorMessage(activeError, t)
  }, [activeError, t])

  // ── Dynamic Smart URL for Trinitas Akses (?room=ZP-XXXX) ───────────────────
  const getShareableRoomUrl = useCallback(
    (roomCode: string, overrideIp?: string | null): string => {
      if (!roomCode || typeof window === 'undefined') return ''
      try {
        const url = new URL(window.location.href)
        const isLocalHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
        const targetIp = overrideIp || selectedLanIp || serverLanIp

        // If accessed via localhost/127.0.0.1 on Laptop, replace hostname with real LAN IP for mobile
        if (isLocalHost && targetIp) {
          url.hostname = targetIp
        }

        url.searchParams.set('room', roomCode)
        return url.toString()
      } catch {
        const fallbackHost = overrideIp || selectedLanIp || serverLanIp || window.location.host
        return `http://${fallbackHost}/?room=${encodeURIComponent(roomCode)}`
      }
    },
    [selectedLanIp, serverLanIp]
  )

  const joinUrl = useMemo(() => {
    if (!roomId) return ''
    return getShareableRoomUrl(roomId, selectedLanIp)
  }, [roomId, getShareableRoomUrl, selectedLanIp])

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

      // Guard: Cannot join own room that user is already hosting!
      if (roomIdRef.current && token === roomIdRef.current && roleRef.current === 'TRANSMITTER') {
        setActiveError({ key: 'selfJoinForbidden' })
        setPhase('WAITING')
        phaseRef.current = 'WAITING'
        return
      }

      // Clean query parameter from address bar upon user-initiated connection
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', window.location.pathname)
      }
      setIsDeepLinkReady(false)

      isExplicitDisconnectRef.current = false
      roomIdRef.current = token
      updateRole('RECEIVER')
      setRoomId(token)
      setJoinInput(token)
      setActiveError(null)
      setPhase('HANDSHAKE')
      phaseRef.current = 'HANDSHAKE'

      // If WebSocket is open, send JOIN_ROOM immediately
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: 'JOIN_ROOM',
          roomId: token,
          peerId: myPeerIdRef.current,
          deviceName: localDevice.deviceName,
          deviceType: localDevice.deviceType,
        }))
      } else {
        // Queue token for when ws.onopen fires
        pendingJoinRoomRef.current = token
        // If WebSocket is not currently connected, trigger connect
        if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
          connectWsRef.current?.()
        }
      }
    },
    [updateRole, localDevice.deviceName, localDevice.deviceType]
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
      const leavePayload = JSON.stringify({ type: 'PEER_LEFT', peerId: myPeerIdRef.current })
      for (const dc of dataChannelsRef.current.values()) {
        if (dc.readyState === 'open') {
          try {
            dc.send(leavePayload)
          } catch {
            // ignore send error on teardown
          }
        }
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
        try {
          wsRef.current.send(JSON.stringify({
            type: 'LEAVE_ROOM',
            roomId: roomIdRef.current,
            peerId: myPeerIdRef.current,
          }))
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

  // ── UI Telemetry Throttler (120ms Render Cap — Anti CPU Freeze) ───────────
  const scheduleUiSync = useCallback((forceImmediate = false) => {
    const syncToState = () => {
      if (fileProgressRef.current.size === 0) return
      setFileQueue((prev) => {
        let changed = false
        const updated = prev.map((item) => {
          const prog = fileProgressRef.current.get(item.fileId)
          if (!prog) return item
          if (
            item.progress !== prog.progress ||
            item.status !== prog.status
          ) {
            changed = true
            return {
              ...item,
              progress: prog.progress,
              status: prog.status,
            }
          }
          return item
        })
        return changed ? updated : prev
      })
      if (dcRef.current) {
        setBufferUsage(dcRef.current.bufferedAmount)
      }
    }

    if (forceImmediate) {
      if (uiSyncTimerRef.current) {
        clearTimeout(uiSyncTimerRef.current)
        uiSyncTimerRef.current = null
      }
      syncToState()
      return
    }

    if (!uiSyncTimerRef.current) {
      uiSyncTimerRef.current = setTimeout(() => {
        uiSyncTimerRef.current = null
        syncToState()
      }, THROTTLE_INTERVAL_MS)
    }
  }, [])

  const teardownWebRtc = useCallback(() => {
    if (iceDisconnectTimerRef.current) {
      clearTimeout(iceDisconnectTimerRef.current)
      iceDisconnectTimerRef.current = null
    }
    messageQueueRef.current = Promise.resolve()
    inFlightTransfersRef.current.clear()
    if (dcRef.current) {
      const oldDc = dcRef.current
      dcRef.current = null
      oldDc.onopen = null
      oldDc.onclose = null
      oldDc.onerror = null
      oldDc.onmessage = null
      try {
        oldDc.close()
      } catch {
        // ignore
      }
    }
    dataChannelsRef.current.forEach((channel) => {
      channel.onopen = null
      channel.onclose = null
      channel.onerror = null
      channel.onmessage = null
      try { channel.close() } catch { /* ignore */ }
    })
    dataChannelsRef.current.clear()

    if (pcRef.current) {
      const oldPc = pcRef.current
      pcRef.current = null
      oldPc.onconnectionstatechange = null
      oldPc.oniceconnectionstatechange = null
      oldPc.onicecandidate = null
      oldPc.ondatachannel = null
      try {
        oldPc.close()
      } catch {
        // ignore
      }
    }
    peerConnectionsRef.current.forEach((pc) => {
      pc.onconnectionstatechange = null
      pc.oniceconnectionstatechange = null
      pc.onicecandidate = null
      pc.ondatachannel = null
      try { pc.close() } catch { /* ignore */ }
    })
    peerConnectionsRef.current.clear()
  }, [])

  const fullReset = useCallback((keepError?: ErrorDescriptor | null) => {
    isExplicitDisconnectRef.current = true
    if (uiSyncTimerRef.current) {
      clearTimeout(uiSyncTimerRef.current)
      uiSyncTimerRef.current = null
    }

    // Abort and clear all active sending streams
    activeTransferAbortRef.current.forEach((ctrl) => ctrl.abort())
    activeTransferAbortRef.current.clear()
    activeSendingStreamsRef.current.clear()
    inFlightTransfersRef.current.clear()
    senderCheckpointsRef.current.clear()
    receiverStreamsRef.current.clear()
    fileProgressRef.current.clear()

    teardownWebRtc()
    roomIdRef.current = null
    iceCandidatesQueueRef.current = []
    iceCandidatesMapRef.current.clear()
    remotePeersRef.current = []
    setRemotePeers([])
    selectedTargetIdRef.current = 'ALL'
    setSelectedTargetId('ALL')
    outboundQueueRef.current = []
    quarantinedBlobsRef.current.clear()
    messageQueueRef.current = Promise.resolve()
    activeSenderFilesRef.current.clear()
    partialReceiverBuffersRef.current.clear()
    transferEpochRef.current++
    isNetworkInterruptedRef.current = false
    setIsNetworkInterrupted(false)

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

    // Reset 2-Tab Workflow
    activeWorkspaceTabRef.current = 'DROP'
    setActiveWorkspaceTab('DROP')
    setUnreadDropCount(0)
    setUnreadVaultCount(0)

    // Clean up Burn-After-Read Vault RAM Blobs
    burnVaultBlobsRef.current.clear()
    setActiveBurnVaultFile(null)
    seenMessageIdsRef.current.clear()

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
  }, [teardownWebRtc, updateRole])

  const handleNetworkInterrupted = useCallback(() => {
    if (isExplicitDisconnectRef.current) return
    if (isNetworkInterruptedRef.current) return
    isNetworkInterruptedRef.current = true
    setIsNetworkInterrupted(true)

    // Abort all in-flight streams immediately to prevent deadlock
    activeTransferAbortRef.current.forEach((ctrl) => ctrl.abort())
    activeTransferAbortRef.current.clear()
    activeSendingStreamsRef.current.clear()
    transferEpochRef.current++

    // Mark active transferring items in outbound queue as INTERRUPTED
    outboundQueueRef.current.forEach((item) => {
      if (item.status === 'TRANSFERRING') {
        item.status = 'INTERRUPTED'
        fileProgressRef.current.set(item.fileId, {
          progress: item.progress,
          sent: item.resumedFromOffset || 0,
          status: 'INTERRUPTED',
        })
      }
    })

    // Mark in fileQueue state
    setFileQueue((prev) =>
      prev.map((q) =>
        q.status === 'TRANSFERRING' ? { ...q, status: 'INTERRUPTED' } : q
      )
    )
    scheduleUiSync(true)

    // PROACTIVE AUTO-RECONNECT: If signaling is alive, ask server to renegotiate WebRTC (throttled to 1000ms)
    const now = Date.now()
    if (now - lastRejoinTimestampRef.current >= 1000) {
      lastRejoinTimestampRef.current = now
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
        try {
          wsRef.current.send(JSON.stringify({
            type: 'REJOIN_ROOM',
            roomId: roomIdRef.current,
            role: roleRef.current,
            peerId: myPeerIdRef.current,
            deviceName: localDevice.deviceName,
            deviceType: localDevice.deviceType,
          }))
        } catch {
          // ignore
        }
      }
    }
  }, [scheduleUiSync, localDevice.deviceName, localDevice.deviceType])

  // ─────────────────────────────────────────────────────────────────────────
  //  Multi-Peer Remote Peer Isolation & Healing Handler
  // ─────────────────────────────────────────────────────────────────────────

  const handleRemotePeerLeft = useCallback((departingPeerId: string) => {
    if (!departingPeerId) return

    // 1. Close and clean DataChannel for departing peer
    const dc = dataChannelsRef.current.get(departingPeerId)
    if (dc) {
      dc.onopen = null
      dc.onclose = null
      dc.onerror = null
      dc.onmessage = null
      try { dc.close() } catch { /* ignore */ }
      dataChannelsRef.current.delete(departingPeerId)
    }

    // 2. Close and clean RTCPeerConnection for departing peer
    const pc = peerConnectionsRef.current.get(departingPeerId)
    if (pc) {
      pc.onconnectionstatechange = null
      pc.oniceconnectionstatechange = null
      pc.onicecandidate = null
      pc.ondatachannel = null
      try { pc.close() } catch { /* ignore */ }
      peerConnectionsRef.current.delete(departingPeerId)
    }

    // 3. Update remote peers state & ref
    setRemotePeers((prev) => prev.filter((p) => p.peerId !== departingPeerId))
    remotePeersRef.current = remotePeersRef.current.filter((p) => p.peerId !== departingPeerId)

    // 4. Repoint dcRef.current if it belonged to departing peer
    let remainingOpenDc: RTCDataChannel | null = null
    for (const openDc of dataChannelsRef.current.values()) {
      if (openDc.readyState === 'open') {
        remainingOpenDc = openDc
        break
      }
    }
    dcRef.current = remainingOpenDc

    // 5. Auto-Target Healing: If current target is departing peer, revert to 'ALL'
    if (selectedTargetIdRef.current === departingPeerId) {
      selectedTargetIdRef.current = 'ALL'
      setSelectedTargetId('ALL')
    }

    // 6. Isolate File Transfers targeted to departing peer
    activeTransferAbortRef.current.forEach((abortCtrl, fileId) => {
      const qItem = outboundQueueRef.current.find((q) => q.fileId === fileId)
      if (qItem && qItem.targetPeerId === departingPeerId) {
        abortCtrl.abort()
        activeSendingStreamsRef.current.delete(fileId)
        inFlightTransfersRef.current.delete(fileId)
      }
    })

    outboundQueueRef.current.forEach((item) => {
      if (item.targetPeerId === departingPeerId && item.status === 'TRANSFERRING') {
        item.status = 'INTERRUPTED'
      }
    })

    setFileQueue((prev) =>
      prev.map((item) =>
        (item.targetPeerId === departingPeerId || item.direction === 'INBOUND') && item.status === 'TRANSFERRING'
          ? { ...item, status: 'INTERRUPTED' }
          : item
      )
    )

    scheduleUiSync(true)
  }, [scheduleUiSync])

  // ─────────────────────────────────────────────────────────────────────────
  //  User Disconnect & Session Termination Handler
  // ─────────────────────────────────────────────────────────────────────────

  const handleDisconnect = useCallback(() => {
    isExplicitDisconnectRef.current = true
    // 1. Send deliberate peer left signal across open DataChannels
    const leavePayload = JSON.stringify({ type: 'PEER_LEFT', peerId: myPeerIdRef.current })
    for (const dc of dataChannelsRef.current.values()) {
      if (dc.readyState === 'open') {
        try {
          dc.send(leavePayload)
        } catch {
          // ignore send error on teardown
        }
      }
    }

    // 2. Notify signaling server with explicit peerId so server leaves other room members intact
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
      try {
        wsRef.current.send(JSON.stringify({
          type: 'LEAVE_ROOM',
          roomId: roomIdRef.current,
          peerId: myPeerIdRef.current,
        }))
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

  const handleSaveRename = useCallback((customName: string) => {
    const clean = customName.trim().slice(0, 24)
    if (typeof window !== 'undefined' && window.localStorage) {
      if (clean) {
        window.localStorage.setItem('zer0pass_custom_device_name', clean)
      } else {
        window.localStorage.removeItem('zer0pass_custom_device_name')
      }
    }
    const updated = getLocalDeviceInfo()
    setLocalDevice(updated)
    localDeviceRef.current = updated
    if (roomIdRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'RENAME_PEER',
          roomId: roomIdRef.current,
          peerId: myPeerIdRef.current,
          deviceName: updated.deviceName,
        })
      )
    }
    setIsRenameModalOpen(false)
  }, [])

  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const noSleepVideoRef = useRef<HTMLVideoElement | null>(null)

  // ── Universal Screen Lock Keep-Awake Guard (Dual Engine: WakeLock API + Silent Video Loop)
  useEffect(() => {
    if (!isSessionActive) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {})
        wakeLockRef.current = null
      }
      if (noSleepVideoRef.current) {
        noSleepVideoRef.current.pause()
      }
      return
    }

    let isDisposed = false

    // 1. Silent Video Loop (Universal bypass for iOS Safari, Android Chrome, and non-HTTPS LAN)
    const BLANK_MP4_URI =
      'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAACrQYF//+//8m+P5OXfBeLGOfKE3xkODvFZuBflHv/+VwJIta6cbpIo4ABLoKBaYTkTAAAC7m1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+//wAAADFhdmNDAWQACv/hABhnZAAKrNlCjfkhAAADAAEAAAMAAg8SJZYBAAZo6+JLIsAAAAAYc3R0cwAAAAAAAAABAAAAAQAAQAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAFHN0c3oAAAAAAAAC5QAAAAEAAAAUc3RjbwAAAAAAAAABAAAAMAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNTguMTIuMTAw'

    if (!noSleepVideoRef.current) {
      const vid = document.createElement('video')
      vid.setAttribute('playsinline', '')
      vid.setAttribute('webkit-playsinline', '')
      vid.setAttribute('muted', '')
      vid.setAttribute('loop', '')
      vid.muted = true
      vid.loop = true
      vid.playsInline = true
      vid.style.position = 'fixed'
      vid.style.top = '-9999px'
      vid.style.left = '-9999px'
      vid.style.width = '1px'
      vid.style.height = '1px'
      vid.style.opacity = '0'
      vid.style.pointerEvents = 'none'
      vid.src = BLANK_MP4_URI
      document.body.appendChild(vid)
      noSleepVideoRef.current = vid
    }

    const acquireScreenLock = async () => {
      if (isDisposed) return

      // Play video loop (works across iOS Safari & Android on HTTP and HTTPS)
      if (noSleepVideoRef.current) {
        try {
          if (noSleepVideoRef.current.paused) {
            await noSleepVideoRef.current.play()
          }
        } catch {
          // Will be auto-played on touch/gesture below
        }
      }

      // Native Screen Wake Lock API (where supported in secure contexts)
      if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && navigator.wakeLock) {
        try {
          if (!wakeLockRef.current) {
            const sentinel = await navigator.wakeLock.request('screen')
            if (isDisposed) {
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
          // Fallback handled by video loop
        }
      }
    }

    acquireScreenLock()

    // Re-acquire on user touch/click (essential for iOS Safari gesture policy)
    const handleUserInteraction = () => {
      if (isSessionActive) {
        acquireScreenLock()
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isSessionActive) {
        acquireScreenLock()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('touchstart', handleUserInteraction, { passive: true })
    window.addEventListener('touchend', handleUserInteraction, { passive: true })
    window.addEventListener('click', handleUserInteraction, { passive: true })

    return () => {
      isDisposed = true
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('touchstart', handleUserInteraction)
      window.removeEventListener('touchend', handleUserInteraction)
      window.removeEventListener('click', handleUserInteraction)
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {})
        wakeLockRef.current = null
      }
      if (noSleepVideoRef.current) {
        noSleepVideoRef.current.pause()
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
  //  Multi-Stream Turbo Sender Engine (2MB Macro-Read + 4MB Backpressure)
  // ─────────────────────────────────────────────────────────────────────────

  const processSendQueueRef = useRef<(() => void) | null>(null)

  const waitForDcDrain = useCallback(
    (dc: RTCDataChannel, abortSignal?: AbortSignal): Promise<void> => {
      const threshold = dc.bufferedAmountLowThreshold || BUFFER_LOW
      if (dc.bufferedAmount <= threshold || abortSignal?.aborted || dc.readyState !== 'open') {
        return Promise.resolve()
      }
      return new Promise<void>((resolve) => {
        let done = false

        // Safety fallback timer (250ms) to prevent deadlock on mobile if bufferedamountlow is dropped by OS
        const fallbackTimer = setTimeout(() => {
          if (!done) {
            onDrain()
          }
        }, 250)

        const cleanup = () => {
          done = true
          clearTimeout(fallbackTimer)
          dc.removeEventListener('bufferedamountlow', onDrain)
          dc.removeEventListener('close', onDrain)
          dc.removeEventListener('error', onDrain)
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort)
        }

        const onDrain = () => {
          if (done) return
          cleanup()
          resolve()
        }

        const onAbort = () => {
          if (done) return
          cleanup()
          resolve()
        }

        dc.addEventListener('bufferedamountlow', onDrain)
        dc.addEventListener('close', onDrain)
        dc.addEventListener('error', onDrain)
        if (abortSignal) abortSignal.addEventListener('abort', onAbort)

        if (dc.bufferedAmount <= threshold || dc.readyState !== 'open') {
          onDrain()
        }
      })
    },
    []
  )

  const startFileStream = useCallback(
    async (item: FileQueueItem, abortSignal: AbortSignal) => {
      // ── Strict Single-Flight Transfer Lock ──
      if (inFlightTransfersRef.current.has(item.fileId)) {
        return
      }
      inFlightTransfersRef.current.add(item.fileId)

      const targetChannels = getTargetDataChannels(item.targetPeerId || selectedTargetIdRef.current)
      if (targetChannels.length === 0 || !item.file || abortSignal.aborted) {
        inFlightTransfersRef.current.delete(item.fileId)
        activeSendingStreamsRef.current.delete(item.fileId)
        activeTransferAbortRef.current.delete(item.fileId)
        if (!abortSignal.aborted) {
          item.status = 'QUEUED'
          scheduleUiSync(true)
        }
        return
      }

      // If DataChannel is open, ensure network interrupted flag is cleared
      if (isNetworkInterruptedRef.current) {
        isNetworkInterruptedRef.current = false
        setIsNetworkInterrupted(false)
      }

      const file = item.file
      const fileId = item.fileId
      const idBytes = textEncoder.encode(fileId) // Precompute once per stream
      const fingerprint = item.fingerprint || getFileFingerprint(file)

      // Ensure checkpoints map exists for this file
      if (!senderCheckpointsRef.current.has(fileId)) {
        senderCheckpointsRef.current.set(fileId, new Map([[0, createCrc32State()]]))
      }
      const checkpointMap = senderCheckpointsRef.current.get(fileId)!

      // Deterministic Resume: only resume if explicitly flagged from interrupted/paused state with > 0 bytes
      const isResume = Boolean((item.isResumeAttempt || item.isResumed) && (item.resumedFromOffset || 0) > 0)
      const startOffset = isResume ? (item.resumedFromOffset || 0) : 0
      item.isResumed = isResume
      item.resumedFromOffset = startOffset
      item.isResumeAttempt = false // Guard consumed

      let currentCrc: number

      try {
        // ── Instant Zero-Delay CRC32 Lookup from Checkpoint (< 1ms) ──
        if (startOffset === 0) {
          currentCrc = createCrc32State()
          checkpointMap.set(0, currentCrc)
        } else if (checkpointMap.has(startOffset)) {
          currentCrc = checkpointMap.get(startOffset)!
        } else {
          // Fallback fast scan if checkpoint was not retained (e.g. fresh reload)
          currentCrc = createCrc32State()
          let scanOffset = 0
          while (scanOffset < startOffset && !abortSignal.aborted) {
            const scanEnd = Math.min(scanOffset + READ_WINDOW_SIZE, startOffset)
            const sliceBuf = await file.slice(scanOffset, scanEnd).arrayBuffer()
            currentCrc = updateCrc32(currentCrc, new Uint8Array(sliceBuf))
            scanOffset = scanEnd
            checkpointMap.set(scanOffset, currentCrc)
          }
        }
      } catch {
        inFlightTransfersRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)
        activeTransferAbortRef.current.delete(fileId)
        return
      }

      const activeInitialDcs = targetChannels.filter((d) => d.readyState === 'open')
      if (abortSignal.aborted || activeInitialDcs.length === 0) {
        inFlightTransfersRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)
        activeTransferAbortRef.current.delete(fileId)
        if (!abortSignal.aborted) {
          item.status = 'QUEUED'
          scheduleUiSync(true)
        }
        return
      }

      // Notify peer that streaming for this fileId has started/resumed
      const startPayload = JSON.stringify({
        type: isResume ? 'FILE_RESUME' : 'FILE_START',
        fileId,
        fingerprint,
        fileName: item.fileName,
        fileSize: item.fileSize,
        fileType: item.fileType,
        isFolderBundle: item.isFolderBundle,
        bundleFileCount: item.bundleFileCount,
        offsetBytes: startOffset,
        isBurnVault: item.isBurnVault,
        burnDuration: item.burnDuration,
        targetPeerId: item.targetPeerId || selectedTargetIdRef.current,
      })

      let atLeastOneDcSent = false
      for (const tdc of activeInitialDcs) {
        try {
          tdc.send(startPayload)
          atLeastOneDcSent = true
        } catch {
          // ignore individual DC send error
        }
      }

      if (!atLeastOneDcSent) {
        inFlightTransfersRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)
        activeTransferAbortRef.current.delete(fileId)
        if (!abortSignal.aborted) {
          item.status = 'QUEUED'
          scheduleUiSync(true)
        }
        return
      }

      fileProgressRef.current.set(fileId, {
        progress: calculateTransferProgress(startOffset, item.fileSize),
        sent: startOffset,
        status: 'TRANSFERRING',
      })
      item.status = 'TRANSFERRING'
      scheduleUiSync(true)

      // ── 1MB Macro-Buffer Read Loop with In-Place Send Retry ──
      let windowStart = startOffset
      let transferFailed = false
      let currentBytesSent = startOffset

      try {
        while (windowStart < file.size && !abortSignal.aborted) {
          const currentOpenDcs = targetChannels.filter((d) => d.readyState === 'open')
          if (currentOpenDcs.length === 0) {
            transferFailed = true
            break
          }

          const windowEnd = Math.min(windowStart + READ_WINDOW_SIZE, file.size)
          // SINGLE ASYNC DISK READ PER 1 MB MACRO-BLOCK
          const windowBuffer = await file.slice(windowStart, windowEnd).arrayBuffer()
          const windowBytes = new Uint8Array(windowBuffer)
          let inWindowOffset = 0

          while (inWindowOffset < windowBytes.byteLength && !abortSignal.aborted) {
            const chunkEnd = Math.min(inWindowOffset + CHUNK_PAYLOAD_SIZE, windowBytes.byteLength)
            const payload = windowBytes.subarray(inWindowOffset, chunkEnd)
            const packet = encodeMultiplexedChunkPrecomputed(idBytes, payload)

            // Smooth Adaptive Backpressure Check per chunk iteration across target channels
            for (const currentDc of targetChannels) {
              if (currentDc.readyState === 'open') {
                if (currentDc.bufferedAmount > HIGH_WATER_MARK) {
                  await waitForDcDrain(currentDc, abortSignal)
                }
              }
            }

            // In-Place Send Retry (absorbs up to 25 glitches / ~5s without breaking loop)
            let sentOk = false
            let sendRetries = 0
            const MAX_SEND_RETRIES = 25

            while (!sentOk && sendRetries < MAX_SEND_RETRIES && !abortSignal.aborted) {
              const activeOpenDcs = targetChannels.filter((d) => d.readyState === 'open')
              if (activeOpenDcs.length === 0) {
                break
              }

              try {
                for (const tdc of activeOpenDcs) {
                  tdc.send(packet.buffer as ArrayBuffer)
                }
                sentOk = true
              } catch {
                sendRetries++
                for (const tdc of activeOpenDcs) {
                  await waitForDcDrain(tdc, abortSignal)
                }
              }
            }

            if (!sentOk) {
              transferFailed = true
              break
            }

            // Synchronous in-memory CRC32 update only AFTER successful transmission
            currentCrc = updateCrc32(currentCrc, payload)
            const currentAbsoluteOffset = windowStart + inWindowOffset + payload.byteLength

            // Record rolling checkpoint for instantaneous zero-delay auto-resume
            checkpointMap.set(currentAbsoluteOffset, currentCrc)

            inWindowOffset += payload.byteLength
            currentBytesSent = currentAbsoluteOffset

            const progress = calculateTransferProgress(currentBytesSent, item.fileSize)
            fileProgressRef.current.set(fileId, {
              progress,
              sent: currentBytesSent,
              status: 'TRANSFERRING',
            })

            // Throttled UI Telemetry (120ms Render Cap)
            scheduleUiSync(false)
          }

          if (transferFailed) break
          windowStart = windowEnd
        }
      } catch {
        transferFailed = true
      }

      inFlightTransfersRef.current.delete(fileId)
      activeSendingStreamsRef.current.delete(fileId)
      activeTransferAbortRef.current.delete(fileId)

      // Deliberate user pause: keep PAUSED status, do NOT convert to INTERRUPTED or trigger network alert
      const isManualPause = abortSignal.reason === 'PAUSE' || fileProgressRef.current.get(fileId)?.status === 'PAUSED'
      if (isManualPause) {
        item.status = 'PAUSED'
        item.isResumeAttempt = true
        item.resumedFromOffset = currentBytesSent
        item.isResumed = false
        checkpointMap.set(currentBytesSent, currentCrc)
        fileProgressRef.current.set(fileId, {
          progress: calculateTransferProgress(currentBytesSent, item.fileSize, 99),
          sent: currentBytesSent,
          status: 'PAUSED',
        })
        scheduleUiSync(true)
        return
      }

      // Network loss / Disconnect Guard: Incomplete transfer set to INTERRUPTED (Never FAILED)
      if (abortSignal.aborted || transferFailed || currentBytesSent < item.fileSize) {
        item.status = 'INTERRUPTED'
        item.isResumeAttempt = true
        item.resumedFromOffset = currentBytesSent
        item.isResumed = false
        checkpointMap.set(currentBytesSent, currentCrc)
        fileProgressRef.current.set(fileId, {
          progress: calculateTransferProgress(currentBytesSent, item.fileSize, 99),
          sent: currentBytesSent,
          status: 'INTERRUPTED',
        })
        scheduleUiSync(true)
        return
      }

      // ── Transfer Completed Successfully ──
      for (const tdc of targetChannels) {
        if (tdc.readyState === 'open' && tdc.bufferedAmount > BUFFER_LOW) {
          await waitForDcDrain(tdc, abortSignal)
        }
      }

      const expectedHash = finalizeCrc32(currentCrc)
      const endPayload = {
        type: 'FILE_END',
        fileId,
        fingerprint,
        expectedHash,
        totalBytes: item.fileSize,
        targetPeerId: item.targetPeerId || selectedTargetIdRef.current,
      }
      sendDualPathSignal(endPayload, item.targetPeerId || selectedTargetIdRef.current)

      item.status = 'COMPLETED'
      item.progress = 100
      item.crc32 = expectedHash
      item.isResumeAttempt = false

      fileProgressRef.current.set(fileId, {
        progress: 100,
        sent: item.fileSize,
        status: 'COMPLETED',
      })
      scheduleUiSync(true)

      // Retain item in outboundQueueRef and activeSenderFilesRef until FILE_COMPLETE_ACK is received
      // to ensure self-healing resume and state reconciliation if ACK packet was delayed/lost!

      // Schedule next streams from queue immediately
      processSendQueueRef.current?.()
    },
    [getFileFingerprint, getTargetDataChannels, scheduleUiSync, sendDualPathSignal, waitForDcDrain]
  )

  // ── Concurrent Multi-Stream Scheduler (Up to 3 Concurrent Active Streams) ──
  const processSendQueue = useCallback(() => {
    const openChannels = getTargetDataChannels('ALL')
    if (openChannels.length === 0) return

    // If DataChannel is open, ensure network interrupted flag is cleared
    if (isNetworkInterruptedRef.current) {
      isNetworkInterruptedRef.current = false
      setIsNetworkInterrupted(false)
    }

    openChannels.forEach((ch) => {
      ch.bufferedAmountLowThreshold = BUFFER_LOW
    })

    // Sanitize activeSendingStreamsRef to remove any ghost or stale IDs
    const activeValidIds = new Set(
      outboundQueueRef.current
        .filter((q) => q.status === 'TRANSFERRING')
        .map((q) => q.fileId)
    )
    for (const streamId of Array.from(activeSendingStreamsRef.current)) {
      if (!activeValidIds.has(streamId)) {
        activeSendingStreamsRef.current.delete(streamId)
        inFlightTransfersRef.current.delete(streamId)
        activeTransferAbortRef.current.get(streamId)?.abort()
        activeTransferAbortRef.current.delete(streamId)
      }
    }

    const availableSlots = MAX_CONCURRENT_STREAMS - activeSendingStreamsRef.current.size
    if (availableSlots <= 0) return

    const candidates = outboundQueueRef.current.filter(
      (item) =>
        item.file &&
        (item.status === 'QUEUED' || item.status === 'INTERRUPTED') &&
        !activeSendingStreamsRef.current.has(item.fileId) &&
        !inFlightTransfersRef.current.has(item.fileId)
    )

    const toStart = candidates.slice(0, availableSlots)
    for (const item of toStart) {
      const targetChannels = getTargetDataChannels(item.targetPeerId || selectedTargetIdRef.current)
      if (targetChannels.length === 0) continue

      if (item.status === 'INTERRUPTED' || item.isResumeAttempt || (item.resumedFromOffset && item.resumedFromOffset > 0)) {
        item.isResumeAttempt = true
        const fingerprint = item.fingerprint || getFileFingerprint(item.file!)
        const metaPayload = JSON.stringify({
          type: 'FILE_META',
          fileId: item.fileId,
          fingerprint,
          fileName: item.fileName,
          fileSize: item.fileSize,
          fileType: item.fileType,
          isFolderBundle: item.isFolderBundle,
          bundleFileCount: item.bundleFileCount,
          isResumeAttempt: true,
          isBurnVault: item.isBurnVault,
          burnDuration: item.burnDuration,
        })
        for (const tdc of targetChannels) {
          if (tdc.readyState === 'open') {
            try {
              tdc.send(metaPayload)
            } catch {
              // ignore
            }
          }
        }
        continue
      }

      // Brand new file: start from 0 immediately without waiting for any offset ACK
      item.status = 'TRANSFERRING'
      item.isResumeAttempt = false
      item.isResumed = false
      item.resumedFromOffset = 0
      activeSendingStreamsRef.current.add(item.fileId)
      fileProgressRef.current.set(item.fileId, {
        progress: item.progress || 0,
        sent: 0,
        status: 'TRANSFERRING',
      })
      const abortCtrl = new AbortController()
      activeTransferAbortRef.current.set(item.fileId, abortCtrl)
      startFileStream(item, abortCtrl.signal)
    }

    if (toStart.length > 0) {
      scheduleUiSync(true)
    }
  }, [getFileFingerprint, getTargetDataChannels, scheduleUiSync, startFileStream])

  useEffect(() => {
    processSendQueueRef.current = processSendQueue
  }, [processSendQueue])

  // ── 1500ms Active Auto-Resume Watchdog (Zero-Touch Append / Anti-Drop) ────
  useEffect(() => {
    const watchdogInterval = setInterval(() => {
      if (isExplicitDisconnectRef.current || !roomIdRef.current) return

      const interruptedItems = outboundQueueRef.current.filter((item) => {
        if (!item.file) return false
        if (item.status === 'PAUSED' || item.status === 'COMPLETED') return false
        if (inFlightTransfersRef.current.has(item.fileId)) return false
        const prog = fileProgressRef.current.get(item.fileId)
        const isFinished = prog?.status === 'COMPLETED' || (prog?.sent && prog.sent >= item.fileSize)
        if (isFinished) return false
        return item.status === 'INTERRUPTED' || (item.status === 'TRANSFERRING' && !activeSendingStreamsRef.current.has(item.fileId))
      })

      if (interruptedItems.length === 0) return

      const dc = dcRef.current
      const isDcOpen = dc && dc.readyState === 'open'
      const isPcBroken = !pcRef.current || pcRef.current.iceConnectionState === 'disconnected' || pcRef.current.iceConnectionState === 'failed'

      if (dc && isDcOpen && !isPcBroken) {
        for (const item of interruptedItems) {
          item.isResumeAttempt = true
          const fingerprint = item.fingerprint || getFileFingerprint(item.file!)
          try {
            dc.send(
              JSON.stringify({
                type: 'FILE_META',
                fileId: item.fileId,
                fingerprint,
                fileName: item.fileName,
                fileSize: item.fileSize,
                fileType: item.fileType,
                isFolderBundle: item.isFolderBundle,
                bundleFileCount: item.bundleFileCount,
                isResumeAttempt: true,
              })
            )
          } catch {
            // ignore
          }
        }
      } else {
        const now = Date.now()
        if (now - lastRejoinTimestampRef.current >= 1500) {
          lastRejoinTimestampRef.current = now
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
            try {
              wsRef.current.send(
                JSON.stringify({
                  type: 'REJOIN_ROOM',
                  roomId: roomIdRef.current,
                  role: roleRef.current,
                  peerId: myPeerIdRef.current,
                  deviceName: localDevice.deviceName,
                  deviceType: localDevice.deviceType,
                })
              )
            } catch {
              // ignore
            }
          }
        }
      }
    }, 1500)

    return () => clearInterval(watchdogInterval)
  }, [getFileFingerprint, localDevice.deviceName, localDevice.deviceType])

  // ── Multi-Peer ICE Candidate Drainer ──────────────────────────────────────
  const drainIceCandidateQueue = useCallback(async (pc: RTCPeerConnection, peerId?: string) => {
    const targetId = peerId || 'default'
    const queue = iceCandidatesMapRef.current.get(targetId) || []
    iceCandidatesMapRef.current.delete(targetId)
    for (const c of queue) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)) } catch { /* ignore stale */ }
    }
    const legacyQueue = iceCandidatesQueueRef.current
    iceCandidatesQueueRef.current = []
    for (const c of legacyQueue) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)) } catch { /* ignore stale */ }
    }
  }, [])

  // ── Multi-Peer Targeted Ephemeral Message Delivery (DC + WebSocket Relay) ──
  const sendDualPathMessage = useCallback((packet: Record<string, unknown>, targetId?: string | 'ALL') => {
    if (remotePeersRef.current.length === 0) {
      setStandbyNotice(t.modeB.nodeRadar.noPeersNotice)
      setTimeout(() => setStandbyNotice(null), 5000)
    }

    const effTarget = targetId ?? selectedTargetIdRef.current
    const targetChannels = getTargetDataChannels(effTarget)
    const jsonStr = JSON.stringify(packet)

    for (const dc of targetChannels) {
      if (dc.readyState === 'open') {
        try {
          dc.send(jsonStr)
        } catch {
          // ignore DC send error
        }
      }
    }

    // Secondary express path: WebSocket in-memory relay
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
      try {
        wsRef.current.send(JSON.stringify({
          type: 'SIGNAL_CHAT_RELAY',
          roomId: roomIdRef.current,
          targetPeerId: effTarget,
          fromPeerId: myPeerIdRef.current,
          payload: packet,
        }))
      } catch {
        // ignore WS send error
      }
    }
  }, [getTargetDataChannels, t.modeB.nodeRadar.noPeersNotice])

  // ── Wave 3 & Hotfix: Fast-Lane Chat & Secret Beam Handler (0ms Latency) ───
  const handleInboundChatMessage = useCallback((msg: Record<string, unknown>) => {
    const { id, type, targetPeerId } = msg as {
      id: string
      type: string
      targetPeerId?: string | 'ALL'
    }
    if (!id || seenMessageIdsRef.current.has(id)) return

    // If targeted to a specific peer that is not this peer, ignore
    if (targetPeerId && targetPeerId !== 'ALL' && targetPeerId !== myPeerIdRef.current) {
      return
    }

    seenMessageIdsRef.current.add(id)

    if (type === 'CHAT_MSG' || type === 'CHAT') {
      const { text, timestamp, senderPeerId, senderName, senderDeviceType, targetName } = msg as {
        text?: string
        timestamp?: number
        senderPeerId?: string
        senderName?: string
        senderDeviceType?: 'desktop' | 'mobile'
        targetName?: string
      }
      setChatMessages((prev) => [
        ...prev,
        {
          id,
          sender: 'PEER',
          text: text || '',
          timestamp: timestamp || Date.now(),
          type: 'STANDARD',
          senderPeerId,
          senderName: senderName || 'Rekan',
          senderDeviceType: senderDeviceType || 'desktop',
          targetPeerId: targetPeerId || 'ALL',
          targetName,
        },
      ])
      if (activeWorkspaceTabRef.current === 'DROP') {
        setUnreadVaultCount((prev) => prev + 1)
      }
    } else if (type === 'SECRET_BEAM') {
      const { payload, timestamp, senderPeerId, senderName, senderDeviceType, targetName } = msg as {
        payload?: string
        timestamp?: number
        senderPeerId?: string
        senderName?: string
        senderDeviceType?: 'desktop' | 'mobile'
        targetName?: string
      }
      setChatMessages((prev) => [
        ...prev,
        {
          id,
          sender: 'PEER',
          text: payload || '',
          timestamp: timestamp || Date.now(),
          type: 'SECRET_BEAM',
          isShredded: false,
          senderPeerId,
          senderName: senderName || 'Rekan',
          senderDeviceType: senderDeviceType || 'desktop',
          targetPeerId: targetPeerId || 'ALL',
          targetName,
        },
      ])
      if (activeWorkspaceTabRef.current === 'DROP') {
        setUnreadVaultCount((prev) => prev + 1)
      }
    } else if (type === 'SECRET_SHREDDED') {
      setChatMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
      )
    }
  }, [])

  // ── Wave 3: Burn-After-Read Vault Signals (Open & Incinerate) ─────────────
  const handleVaultSignal = useCallback((msg: Record<string, unknown>) => {
    const { type, fileId } = msg as { type: string; fileId: string }
    if (type === 'VAULT_INCINERATED') {
      burnVaultBlobsRef.current.delete(fileId)
      setActiveBurnVaultFile((curr) => (curr?.fileId === fileId ? null : curr))
      fileProgressRef.current.set(fileId, {
        progress: 100,
        sent: 0,
        status: 'INCINERATED',
      })
      setFileQueue((prev) =>
        prev.map((item) => (item.fileId === fileId ? { ...item, status: 'INCINERATED' } : item))
      )
      scheduleUiSync(true)
    }
  }, [scheduleUiSync])

  const handleOpenBurnVault = useCallback((fileId: string) => {
    const vaultItem = burnVaultBlobsRef.current.get(fileId)
    if (!vaultItem) return
    setActiveBurnVaultFile({
      fileId,
      blob: vaultItem.blob,
      fileName: vaultItem.fileName,
      fileType: vaultItem.fileType,
      burnDuration: vaultItem.burnDuration,
    })
    sendDualPathMessage({ type: 'VAULT_OPENED', fileId, roomId: roomIdRef.current })
  }, [sendDualPathMessage])

  const handleIncinerateBurnVault = useCallback((fileId: string) => {
    const vaultItem = burnVaultBlobsRef.current.get(fileId)
    if (vaultItem && vaultItem.blob) {
      vaultItem.blob.arrayBuffer().then((buf) => {
        new Uint8Array(buf).fill(0)
      }).catch(() => {})
    }
    burnVaultBlobsRef.current.delete(fileId)
    setActiveBurnVaultFile((curr) => (curr?.fileId === fileId ? null : curr))
    sendDualPathMessage({ type: 'VAULT_INCINERATED', fileId, roomId: roomIdRef.current })
    fileProgressRef.current.set(fileId, {
      progress: 100,
      sent: 0,
      status: 'INCINERATED',
    })
    setFileQueue((prev) =>
      prev.map((item) => (item.fileId === fileId ? { ...item, status: 'INCINERATED' } : item))
    )
    scheduleUiSync(true)
  }, [sendDualPathMessage, scheduleUiSync])

  // ── Unified File Control Protocol (Dual-Path Synced: DC + WS) ─────────────
  const handleInboundFileControlMessage = useCallback(
    (msg: Record<string, unknown>, remotePeerId?: string) => {
      const { type } = msg as { type?: string }
      if (!type) return

      // ── 1. FILE_COMPLETE_ACK / FILE_SUCCESS_ACK ──────────────────────────
      if (type === 'FILE_COMPLETE_ACK' || type === 'FILE_SUCCESS_ACK') {
        const { fileId, crc32, receivedBytes } = msg as { fileId: string; crc32?: string; receivedBytes?: number }
        if (!fileId) return

        const abortCtrl = activeTransferAbortRef.current.get(fileId)
        if (abortCtrl) {
          abortCtrl.abort()
          activeTransferAbortRef.current.delete(fileId)
        }
        inFlightTransfersRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)
        senderCheckpointsRef.current.delete(fileId)

        let resolvedSize = receivedBytes
        const qIdx = outboundQueueRef.current.findIndex((q) => q.fileId === fileId)
        if (qIdx !== -1) {
          const finished = outboundQueueRef.current[qIdx]
          resolvedSize = resolvedSize || finished.fileSize
          if (finished.fingerprint) {
            activeSenderFilesRef.current.delete(finished.fingerprint)
          }
          outboundQueueRef.current.splice(qIdx, 1)
        }

        const queueItem = fileQueueRef.current.find((q) => q.fileId === fileId)
        resolvedSize = resolvedSize || queueItem?.fileSize || 100

        fileProgressRef.current.set(fileId, {
          progress: 100,
          sent: resolvedSize,
          status: 'COMPLETED',
        })

        setFileQueue((prev) => {
          const updated = prev.map((q) =>
            q.fileId === fileId
              ? {
                  ...q,
                  status: 'COMPLETED' as const,
                  progress: 100,
                  crc32: crc32 || q.crc32,
                  receivedBytes: resolvedSize,
                  totalBytes: resolvedSize,
                }
              : q
          )
          const stillActive = updated.some(
            (item) => item.status === 'TRANSFERRING' || item.status === 'INTERRUPTED'
          )
          if (!stillActive) {
            setIsNetworkInterrupted(false)
            isNetworkInterruptedRef.current = false
          }
          return updated
        })

        scheduleUiSync(true)
        processSendQueueRef.current?.()
        return
      }

      // ── 2. FILE_RESUME_QUERY & FILE_RESUME_REQUEST ────────────────────────
      if (type === 'FILE_RESUME_QUERY' || type === 'FILE_RESUME_REQUEST') {
        const { fileId } = msg as { fileId: string }
        if (!fileId) return

        // 2a. Priority Check: Completed File Receipt Registry (anti-desynchronization guarantee)
        const receipt = completedReceiptsRef.current.get(fileId)
        if (receipt) {
          sendDualPathSignal(
            {
              type: 'FILE_COMPLETE_ACK',
              fileId,
              receivedBytes: receipt.receivedBytes,
              crc32: receipt.crc32,
            },
            remotePeerId
          )
          return
        }

        // 2b. Secondary Check: fileQueue completed items
        const completedItem = fileQueueRef.current.find(
          (q) => q.fileId === fileId && q.status === 'COMPLETED'
        )
        if (completedItem) {
          sendDualPathSignal(
            {
              type: 'FILE_COMPLETE_ACK',
              fileId,
              receivedBytes: completedItem.fileSize,
              crc32: completedItem.crc32,
            },
            remotePeerId
          )
          return
        }

        // 2c. If receiver has partial buffer in memory, reply with exact offset!
        const stream = receiverStreamsRef.current.get(fileId)
        const saved =
          partialReceiverBuffersRef.current.get(fileId) ||
          (stream && stream.receivedBytes > 0 ? stream : null)

        if (saved && saved.receivedBytes > 0) {
          sendDualPathSignal(
            {
              type: 'FILE_OFFSET_ACK',
              fileId,
              offsetBytes: saved.receivedBytes,
              receiverCrcState: saved.crcState,
            },
            remotePeerId
          )
          return
        }

        // 2d. Brand new / not started yet:
        sendDualPathSignal(
          {
            type: 'FILE_OFFSET_ACK',
            fileId,
            offsetBytes: 0,
            receiverCrcState: 0,
          },
          remotePeerId
        )
        return
      }

      // ── 3. FILE_OFFSET_ACK ────────────────────────────────────────────────
      if (type === 'FILE_OFFSET_ACK') {
        const { fileId, offsetBytes, receiverCrcState } = msg as {
          fileId: string
          offsetBytes: number
          receiverCrcState?: number
        }
        if (!fileId) return

        const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
        if (!item || !item.file) return

        item.isResumeAttempt = false
        const effectiveOffset = Math.max(offsetBytes || 0, item.resumedFromOffset || 0)
        item.resumedFromOffset = effectiveOffset
        item.isResumed = effectiveOffset > 0

        if (typeof receiverCrcState === 'number' && offsetBytes > 0) {
          let checkpointMap = senderCheckpointsRef.current.get(fileId)
          if (!checkpointMap) {
            checkpointMap = new Map<number, number>()
            senderCheckpointsRef.current.set(fileId, checkpointMap)
          }
          checkpointMap.set(offsetBytes, receiverCrcState)
        }

        const progress = calculateTransferProgress(effectiveOffset, item.fileSize, 99)
        fileProgressRef.current.set(fileId, {
          progress,
          sent: effectiveOffset,
          status: 'TRANSFERRING',
        })

        inFlightTransfersRef.current.delete(fileId)

        if (!activeSendingStreamsRef.current.has(fileId)) {
          if (activeSendingStreamsRef.current.size < MAX_CONCURRENT_STREAMS) {
            item.status = 'TRANSFERRING'
            activeSendingStreamsRef.current.add(fileId)
            const abortCtrl = new AbortController()
            activeTransferAbortRef.current.set(fileId, abortCtrl)
            startFileStream(item, abortCtrl.signal)
          } else {
            item.status = 'INTERRUPTED'
          }
        }
        scheduleUiSync(true)
        processSendQueueRef.current?.()
        return
      }

      // ── 4. FILE_RESUME_REQUEST (Receiver requests Sender to stream from offset) ──
      if (type === 'FILE_RESUME_REQUEST') {
        const { fileId, offsetBytes, receiverCrcState } = msg as {
          fileId: string
          offsetBytes: number
          receiverCrcState?: number
        }
        if (!fileId) return

        const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
        if (!item || !item.file) {
          console.warn('[RESUME] Outbound item not found for resume request:', fileId)
          return
        }

        const effectiveOffset = Math.max(0, offsetBytes || 0)
        item.resumedFromOffset = effectiveOffset
        item.isResumed = effectiveOffset > 0
        item.isResumeAttempt = false

        if (typeof receiverCrcState === 'number' && effectiveOffset > 0) {
          let checkpointMap = senderCheckpointsRef.current.get(fileId)
          if (!checkpointMap) {
            checkpointMap = new Map<number, number>()
            senderCheckpointsRef.current.set(fileId, checkpointMap)
          }
          checkpointMap.set(effectiveOffset, receiverCrcState)
        }

        const progress = calculateTransferProgress(effectiveOffset, item.fileSize, 99)
        fileProgressRef.current.set(fileId, {
          progress,
          sent: effectiveOffset,
          status: 'TRANSFERRING',
        })

        inFlightTransfersRef.current.delete(fileId)

        const existingAbort = activeTransferAbortRef.current.get(fileId)
        if (existingAbort) {
          existingAbort.abort()
          activeTransferAbortRef.current.delete(fileId)
        }
        activeSendingStreamsRef.current.delete(fileId)

        item.status = 'TRANSFERRING'
        activeSendingStreamsRef.current.add(fileId)
        const abortCtrl = new AbortController()
        activeTransferAbortRef.current.set(fileId, abortCtrl)

        setFileQueue((prev) =>
          prev.map((q) =>
            q.fileId === fileId
              ? {
                  ...q,
                  status: 'TRANSFERRING',
                  progress,
                  resumedFromOffset: effectiveOffset,
                  isResumed: effectiveOffset > 0,
                }
              : q
          )
        )
        scheduleUiSync(true)
        startFileStream(item, abortCtrl.signal)
        return
      }
    },
    [sendDualPathSignal, scheduleUiSync, startFileStream]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  DataChannel setup (shared for both roles)
  // ─────────────────────────────────────────────────────────────────────────

  const setupDataChannel = useCallback(
    (dc: RTCDataChannel, remotePeerId?: string) => {
      dcRef.current = dc
      if (remotePeerId) {
        dataChannelsRef.current.set(remotePeerId, dc)
      }
      dc.binaryType = 'arraybuffer'
      dc.bufferedAmountLowThreshold = BUFFER_LOW

      const handleOpen = () => {
        setIsQrModalOpen(false)
        setPhase('CONNECTED')
        phaseRef.current = 'CONNECTED'
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
        transferEpochRef.current++

        if (remotePeerId) {
          dataChannelsRef.current.set(remotePeerId, dc)
          setRemotePeers((prev) =>
            prev.map((p) => (p.peerId === remotePeerId ? { ...p, connected: true } : p))
          )
        }

        // Clear any old in-flight streams and reset active stream tracking
        activeTransferAbortRef.current.forEach((ctrl) => ctrl.abort())
        activeTransferAbortRef.current.clear()
        activeSendingStreamsRef.current.clear()
        inFlightTransfersRef.current.clear()

        // Zero-Touch Resume Handshake: strictly for genuinely INTERRUPTED / PAUSED files
        const interruptedFiles = outboundQueueRef.current.filter(
          (item) => item.status === 'INTERRUPTED' && item.file
        )
        for (const item of interruptedFiles) {
          item.isResumeAttempt = true
          const fingerprint = item.fingerprint || getFileFingerprint(item.file!)

          // 1. Send FILE_RESUME_QUERY via dual path to check if receiver already finished 100%
          sendDualPathSignal(
            {
              type: 'FILE_RESUME_QUERY',
              fileId: item.fileId,
              fingerprint,
            },
            remotePeerId
          )

          // 2. Broadcast FILE_META with isResumeAttempt: true
          sendDualPathSignal(
            {
              type: 'FILE_META',
              fileId: item.fileId,
              fingerprint,
              fileName: item.fileName,
              fileSize: item.fileSize,
              fileType: item.fileType,
              isFolderBundle: item.isFolderBundle,
              bundleFileCount: item.bundleFileCount,
              isResumeAttempt: true,
              isBurnVault: item.isBurnVault,
              burnDuration: item.burnDuration,
            },
            remotePeerId
          )
        }

        // Process queue: fresh files start immediately from 0; interrupted files await FILE_OFFSET_ACK
        processSendQueue()
      }

      dc.onopen = handleOpen
      if (dc.readyState === 'open') {
        handleOpen()
      }

      dc.onclose = () => {
        if (remotePeerId) {
          dataChannelsRef.current.delete(remotePeerId)
          setRemotePeers((prev) =>
            prev.map((p) => (p.peerId === remotePeerId ? { ...p, connected: false } : p))
          )
        }
        if (isExplicitDisconnectRef.current) {
          fullReset()
          return
        }
        let hasOpenDc = false
        for (const openDc of dataChannelsRef.current.values()) {
          if (openDc.readyState === 'open') {
            dcRef.current = openDc
            hasOpenDc = true
            break
          }
        }
        if (!hasOpenDc) {
          dcRef.current = null
        }
      }

      dc.onerror = () => {
        if (remotePeerId) {
          dataChannelsRef.current.delete(remotePeerId)
          setRemotePeers((prev) =>
            prev.map((p) => (p.peerId === remotePeerId ? { ...p, connected: false } : p))
          )
        }
        if (isExplicitDisconnectRef.current) {
          fullReset({ key: 'dcError' })
          return
        }
        let hasOpenDc = false
        for (const openDc of dataChannelsRef.current.values()) {
          if (openDc.readyState === 'open') {
            dcRef.current = openDc
            hasOpenDc = true
            break
          }
        }
        if (!hasOpenDc) {
          dcRef.current = null
        }
      }

      // ── Fast Synchronous Binary Dispatch (Zero Promise Lag & Anti-CPU Freeze) ──
      const processBinaryChunk = (data: ArrayBuffer) => {
        const decoded = decodeMultiplexedChunk(data)
        if (!decoded) return
        const { transferId, payload } = decoded

        const stream = receiverStreamsRef.current.get(transferId)
        if (!stream) return

        // Incremental CRC32 update on inbound payload chunk
        stream.crcState = updateCrc32(stream.crcState, payload)
        stream.pendingChunks.push(payload)
        stream.pendingBytes += payload.byteLength
        stream.receivedBytes += payload.byteLength

        // Anti-OOM: Periodically consolidate temporary Uint8Array chunks into a single native Blob
        if (stream.pendingBytes >= CHUNK_CONSOLIDATION_THRESHOLD) {
          const consolidatedBlob = new Blob(stream.pendingChunks as unknown as BlobPart[])
          stream.blobParts.push(consolidatedBlob)
          stream.pendingChunks = []
          stream.pendingBytes = 0
        }

        // Retain in partialReceiverBuffersRef for instant auto-resume (in-place mutation, 0 GC churn)
        if (stream.fingerprint) {
          const saved = partialReceiverBuffersRef.current.get(stream.fingerprint)
          if (saved) {
            saved.blobParts = stream.blobParts
            saved.pendingChunks = stream.pendingChunks
            saved.pendingBytes = stream.pendingBytes
            saved.receivedBytes = stream.receivedBytes
            saved.crcState = stream.crcState
          } else {
            partialReceiverBuffersRef.current.set(stream.fingerprint, {
              blobParts: stream.blobParts,
              pendingChunks: stream.pendingChunks,
              pendingBytes: stream.pendingBytes,
              receivedBytes: stream.receivedBytes,
              crcState: stream.crcState,
              totalBytes: stream.fileSize,
              fileName: stream.fileName,
              fileType: stream.fileType,
              transferId: stream.fileId,
              isFolderBundle: stream.isFolderBundle,
              bundleFileCount: stream.bundleFileCount,
            })
          }
        }

        const progress = calculateTransferProgress(stream.receivedBytes, stream.fileSize)
        fileProgressRef.current.set(stream.fileId, {
          progress,
          sent: stream.receivedBytes,
          status: 'TRANSFERRING',
        })

        scheduleUiSync(false)
      }

      dc.onmessage = (ev) => {
        const rawData = ev.data

        // Serial Inbound Pipeline: Binary Chunks (ArrayBuffer & Blob) queued in messageQueueRef
        // to guarantee strict FIFO ordering and prevent race conditions with FILE_EOF / FILE_END
        if (rawData instanceof ArrayBuffer) {
          messageQueueRef.current = messageQueueRef.current
            .catch(() => {})
            .then(() => {
              processBinaryChunk(rawData)
            })
          return
        }

        if (typeof Blob !== 'undefined' && rawData instanceof Blob) {
          messageQueueRef.current = messageQueueRef.current
            .catch(() => {})
            .then(async () => {
              const buffer = await rawData.arrayBuffer()
              processBinaryChunk(buffer)
            })
          return
        }

        if (typeof rawData !== 'string') return

        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(rawData)
        } catch {
          return
        }

        const { type } = msg as { type: string }

        // FAST-PATH 2: Instant Chat, Secret Beam, & Vault Signal Dispatch (0ms Latency — Bypasses File Transfer Queue)
        if (type === 'CHAT_MSG' || type === 'CHAT' || type === 'SECRET_BEAM' || type === 'SECRET_SHREDDED') {
          handleInboundChatMessage(msg)
          return
        }

        if (type === 'VAULT_OPENED' || type === 'VAULT_INCINERATED') {
          handleVaultSignal(msg)
          return
        }

        // PEER_LEFT / PEER_ABORT: remote peer has left the room deliberately
        if (type === 'PEER_LEFT' || type === 'PEER_ABORT') {
          const departingId = (msg as { peerId?: string }).peerId || remotePeerId
          if (departingId) {
            handleRemotePeerLeft(departingId)
          }
          return
        }

        // SLOW-PATH 3: Sequential File Control Messages (Ordered State Transitions)
        messageQueueRef.current = messageQueueRef.current
          .catch(() => {})
          .then(async () => {

            // QUEUE_ANNOUNCEMENT: pre-populate inbound queue with QUEUED status
            if (type === 'QUEUE_ANNOUNCEMENT') {
              const { files, senderName } = msg as {
                files: Array<{
                  fileId: string
                  fileName: string
                  fileSize: number
                  fileType: string
                  isFolderBundle?: boolean
                  bundleFileCount?: number
                  fingerprint?: string
                  isBurnVault?: boolean
                  burnDuration?: number
                }>
                senderName?: string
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
                    fingerprint: f.fingerprint,
                    isBurnVault: f.isBurnVault,
                    burnDuration: f.burnDuration,
                    peerLabel: senderName || 'Rekan',
                  }))

                const normalCount = newItems.filter((item) => !item.isBurnVault).length
                const vaultCount = newItems.filter((item) => item.isBurnVault).length
                if (normalCount > 0 && activeWorkspaceTabRef.current === 'VAULT') {
                  setUnreadDropCount((c) => c + normalCount)
                }
                if (vaultCount > 0 && activeWorkspaceTabRef.current === 'DROP') {
                  setUnreadVaultCount((c) => c + vaultCount)
                }

                return [...prev, ...newItems]
              })
              return
            }

            if (type === 'FILE_START') {
              const { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount, isBurnVault, burnDuration } = msg as {
                fileId: string
                fingerprint?: string
                fileName: string
                fileSize: number
                fileType: string
                isFolderBundle?: boolean
                bundleFileCount?: number
                isBurnVault?: boolean
                burnDuration?: number
              }

              receiverStreamsRef.current.set(fileId, {
                fileId,
                fingerprint,
                fileName,
                fileSize,
                fileType,
                isFolderBundle,
                bundleFileCount,
                blobParts: [],
                pendingChunks: [],
                pendingBytes: 0,
                receivedBytes: 0,
                crcState: createCrc32State(),
                isBurnVault,
                burnDuration,
              })

              if (fingerprint) {
                partialReceiverBuffersRef.current.delete(fingerprint)
              }

              fileProgressRef.current.set(fileId, { progress: 0, sent: 0, status: 'TRANSFERRING' })

              setFileQueue((prev) => {
                const exists = prev.find((q) => q.fileId === fileId)
                if (exists) {
                  return prev.map((q) =>
                    q.fileId === fileId ? { ...q, progress: 0, status: 'TRANSFERRING', isFolderBundle, bundleFileCount, isBurnVault, burnDuration } : q
                  )
                }
                if (!isBurnVault && activeWorkspaceTabRef.current === 'VAULT') {
                  setUnreadDropCount((c) => c + 1)
                } else if (isBurnVault && activeWorkspaceTabRef.current === 'DROP') {
                  setUnreadVaultCount((c) => c + 1)
                }
                return [
                  ...prev,
                  { fileId, fileName, fileSize, fileType, progress: 0, status: 'TRANSFERRING', direction: 'INBOUND', isFolderBundle, bundleFileCount, fingerprint, isBurnVault, burnDuration },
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
              let initBlobParts: Blob[] = []
              let initPendingChunks: Uint8Array[] = []
              let initPendingBytes = 0
              let initReceived = 0
              let initCrc = createCrc32State()

              if (saved && saved.receivedBytes === offsetBytes && offsetBytes > 0) {
                initBlobParts = [...saved.blobParts]
                initPendingChunks = [...saved.pendingChunks]
                initPendingBytes = saved.pendingBytes
                initReceived = saved.receivedBytes
                initCrc = saved.crcState
              } else if (offsetBytes === 0) {
                if (fingerprint) {
                  partialReceiverBuffersRef.current.delete(fingerprint)
                }
              } else if (saved && saved.receivedBytes > 0) {
                // Strict offset alignment: prevent missing gap or duplicate bytes
                if (dcRef.current && dcRef.current.readyState === 'open') {
                  try {
                    dcRef.current.send(JSON.stringify({
                      type: 'FILE_OFFSET_ACK',
                      fileId,
                      fingerprint: fingerprint || '',
                      offsetBytes: saved.receivedBytes,
                      receiverCrcState: saved.crcState,
                    }))
                  } catch {
                    // ignore
                  }
                }
                initBlobParts = [...saved.blobParts]
                initPendingChunks = [...saved.pendingChunks]
                initPendingBytes = saved.pendingBytes
                initReceived = saved.receivedBytes
                initCrc = saved.crcState
              }

              receiverStreamsRef.current.set(fileId, {
                fileId,
                fingerprint,
                fileName,
                fileSize,
                fileType,
                isFolderBundle,
                bundleFileCount,
                blobParts: initBlobParts,
                pendingChunks: initPendingChunks,
                pendingBytes: initPendingBytes,
                receivedBytes: initReceived,
                crcState: initCrc,
              })

              const progress = calculateTransferProgress(offsetBytes || 0, fileSize)
              fileProgressRef.current.set(fileId, {
                progress,
                sent: offsetBytes || 0,
                status: 'TRANSFERRING',
              })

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

            if (type === 'TRANSFER_PAUSED') {
              const { fileId, offset } = msg as { fileId: string; offset?: number }
              const curProg = fileProgressRef.current.get(fileId)
              fileProgressRef.current.set(fileId, {
                progress: curProg?.progress || 0,
                sent: offset !== undefined ? offset : (curProg?.sent || 0),
                status: 'PAUSED',
              })
              // Preserve receiver stream buffer so resuming doesn't start from 0
              const currentStream = receiverStreamsRef.current.get(fileId)
              if (currentStream && currentStream.receivedBytes > 0) {
                const bufferRecord = {
                  blobParts: [...currentStream.blobParts],
                  pendingChunks: [...currentStream.pendingChunks],
                  pendingBytes: currentStream.pendingBytes,
                  receivedBytes: currentStream.receivedBytes,
                  crcState: currentStream.crcState,
                  totalBytes: currentStream.fileSize,
                  fileName: currentStream.fileName,
                  fileType: currentStream.fileType,
                  transferId: currentStream.fileId,
                  isFolderBundle: currentStream.isFolderBundle,
                  bundleFileCount: currentStream.bundleFileCount,
                }
                if (currentStream.fingerprint) {
                  partialReceiverBuffersRef.current.set(currentStream.fingerprint, bufferRecord)
                }
                partialReceiverBuffersRef.current.set(fileId, bufferRecord)
              }
              setFileQueue((prev) =>
                prev.map((q) =>
                  q.fileId === fileId
                    ? { ...q, status: 'PAUSED', ...(offset !== undefined ? { resumedFromOffset: offset } : {}) }
                    : q
                )
              )
              scheduleUiSync(true)
              return
            }

            if (type === 'TRANSFER_RESUMED') {
              const { fileId } = msg as { fileId: string }
              setFileQueue((prev) =>
                prev.map((q) =>
                  q.fileId === fileId ? { ...q, status: 'TRANSFERRING' } : q
                )
              )
              scheduleUiSync(true)
              return
            }

            if (type === 'TRANSFER_PAUSE_REQUEST') {
              const { fileId } = msg as { fileId: string }
              handlePauseTransferRef.current(fileId)
              return
            }

            if (type === 'TRANSFER_RESUME_REQUEST') {
              const { fileId } = msg as { fileId: string }
              handleResumeTransferRef.current(fileId)
              return
            }

            if (type === 'FILE_META') {
              const { fileId, fingerprint, fileName, fileSize, fileType, isFolderBundle, bundleFileCount, isResumeAttempt, isBurnVault, burnDuration, senderName } = msg as {
                fileId: string
                fingerprint: string
                fileName: string
                fileSize: number
                fileType: string
                isFolderBundle?: boolean
                bundleFileCount?: number
                isResumeAttempt?: boolean
                isBurnVault?: boolean
                burnDuration?: number
                senderName?: string
              }
              // 1. If receiver already completed this file 100%, immediately send FILE_COMPLETE_ACK!
              const receipt = completedReceiptsRef.current.get(fileId)
              if (receipt) {
                sendDualPathSignal(
                  {
                    type: 'FILE_COMPLETE_ACK',
                    fileId,
                    receivedBytes: receipt.receivedBytes,
                    crc32: receipt.crc32,
                  },
                  remotePeerId
                )
                return
              }

              const completedItem = fileQueueRef.current.find(
                (q) => q.fileId === fileId && q.status === 'COMPLETED'
              )
              if (completedItem) {
                sendDualPathSignal(
                  {
                    type: 'FILE_COMPLETE_ACK',
                    fileId,
                    receivedBytes: completedItem.fileSize,
                    crc32: completedItem.crc32,
                  },
                  remotePeerId
                )
                return
              }

              const existingStream = receiverStreamsRef.current.get(fileId)
              const saved = (fingerprint ? partialReceiverBuffersRef.current.get(fingerprint) : null)
                || partialReceiverBuffersRef.current.get(fileId)
                || (existingStream && existingStream.receivedBytes > 0 ? existingStream : null)

              const offsetBytes = (saved && saved.receivedBytes > 0 && saved.receivedBytes < fileSize)
                ? saved.receivedBytes
                : 0
              const receiverCrcState = (saved && offsetBytes > 0) ? saved.crcState : 0

              if (saved && offsetBytes > 0) {
                receiverStreamsRef.current.set(fileId, {
                  fileId,
                  fingerprint,
                  fileName,
                  fileSize,
                  fileType,
                  isFolderBundle,
                  bundleFileCount,
                  blobParts: [...saved.blobParts],
                  pendingChunks: [...(saved.pendingChunks || [])],
                  pendingBytes: saved.pendingBytes || 0,
                  receivedBytes: saved.receivedBytes,
                  crcState: saved.crcState,
                  isBurnVault,
                  burnDuration,
                })
              } else {
                receiverStreamsRef.current.set(fileId, {
                  fileId,
                  fingerprint,
                  fileName,
                  fileSize,
                  fileType,
                  isFolderBundle,
                  bundleFileCount,
                  blobParts: [],
                  pendingChunks: [],
                  pendingBytes: 0,
                  receivedBytes: 0,
                  crcState: createCrc32State(),
                  isBurnVault,
                  burnDuration,
                })
              }

              // Send FILE_OFFSET_ACK via dual paths (DataChannel + WebSocket fallback relay)
              if (isResumeAttempt || offsetBytes > 0) {
                sendDualPathSignal(
                  {
                    type: 'FILE_OFFSET_ACK',
                    fileId,
                    fingerprint,
                    offsetBytes,
                    receiverCrcState,
                  },
                  remotePeerId
                )
              }

              const progress = calculateTransferProgress(offsetBytes || 0, fileSize)
              fileProgressRef.current.set(fileId, {
                progress,
                sent: offsetBytes,
                status: 'TRANSFERRING',
              })

              setFileQueue((prev) => {
                const exists = prev.find((q) => q.fileId === fileId)
                if (exists) {
                  return prev.map((q) =>
                    q.fileId === fileId
                      ? {
                          ...q,
                          progress,
                          status: 'TRANSFERRING',
                          isResumed: isResumeAttempt === true && offsetBytes > 0,
                          resumedFromOffset: offsetBytes,
                          isFolderBundle,
                          bundleFileCount,
                          peerLabel: senderName || q.peerLabel || 'Rekan',
                        }
                      : q
                  )
                }
                return [
                  ...prev,
                  {
                    fileId,
                    fileName,
                    fileSize,
                    fileType,
                    progress,
                    status: 'TRANSFERRING',
                    direction: 'INBOUND',
                    isResumed: isResumeAttempt === true && offsetBytes > 0,
                    resumedFromOffset: offsetBytes,
                    isFolderBundle,
                    bundleFileCount,
                    fingerprint,
                    peerLabel: senderName || 'Rekan',
                  },
                ]
              })
              return
            }

            if (type === 'FILE_OFFSET_ACK') {
              handleInboundFileControlMessage(msg, remotePeerId)
              return
            }

            // Both FILE_END and FILE_EOF supported seamlessly
            if (type === 'FILE_END' || type === 'FILE_EOF') {
              const { fileId, expectedHash, totalBytes } = msg as {
                fileId: string; expectedHash?: string; totalBytes?: number
              }
              const stream = receiverStreamsRef.current.get(fileId)
              if (!stream) return

              // PENTING: Jika Penerima menerima FILE_END padahal receivedBytes < totalBytes (file belum 100% lengkap karena gangguan jaringan),
              // DILARANG KERAS menandai file sebagai HASH_MISMATCH! Sebaliknya, pertahankan status INTERRUPTED dan langsung kirim balik
              // { type: 'FILE_OFFSET_ACK', fileId, fingerprint, offsetBytes: receivedBytes, receiverCrcState: stream.crcState }
              const expectedTotal = typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize
              if (stream.receivedBytes < expectedTotal) {
                if (stream.fingerprint) {
                  partialReceiverBuffersRef.current.set(stream.fingerprint, {
                    blobParts: stream.blobParts,
                    pendingChunks: stream.pendingChunks,
                    pendingBytes: stream.pendingBytes,
                    receivedBytes: stream.receivedBytes,
                    crcState: stream.crcState,
                    totalBytes: expectedTotal,
                    fileName: stream.fileName,
                    fileType: stream.fileType,
                    transferId: stream.fileId,
                    isFolderBundle: stream.isFolderBundle,
                    bundleFileCount: stream.bundleFileCount,
                  })
                }
                const partialProg = calculateTransferProgress(stream.receivedBytes, expectedTotal, 99)
                fileProgressRef.current.set(fileId, {
                  progress: partialProg,
                  sent: stream.receivedBytes,
                  status: 'INTERRUPTED',
                })
                setFileQueue((prev) =>
                  prev.map((q) =>
                    q.fileId === fileId
                      ? {
                          ...q,
                          progress: partialProg,
                          status: 'INTERRUPTED',
                          receivedBytes: stream.receivedBytes,
                          totalBytes: expectedTotal,
                        }
                      : q
                  )
                )
                scheduleUiSync(true)

                sendDualPathSignal(
                  {
                    type: 'FILE_OFFSET_ACK',
                    fileId,
                    fingerprint: stream.fingerprint || '',
                    offsetBytes: stream.receivedBytes,
                    receiverCrcState: stream.crcState,
                  },
                  stream.senderPeerId || remotePeerId
                )
                return
              }

              const computedHash = finalizeCrc32(stream.crcState)
              const blob = new Blob([...stream.blobParts, ...stream.pendingChunks] as unknown as BlobPart[], {
                type: stream.fileType || 'application/octet-stream',
              })

              const hashMatches = !expectedHash || computedHash === expectedHash
              const sizeMatches = stream.receivedBytes === expectedTotal
              const isIntegrityOk = hashMatches && sizeMatches
              const isDangerous = isPotentiallyDangerousFile(stream.fileName)

              if (isIntegrityOk && !isDangerous) {
                if (stream.isBurnVault) {
                  // KONDISI 1A — Burn-After-Read Vault: RAM-Only Volatile Ingestion (Zero Disk Trace)
                  burnVaultBlobsRef.current.set(stream.fileId, {
                    blob,
                    fileName: stream.fileName,
                    fileType: stream.fileType,
                    burnDuration: stream.burnDuration || 30,
                  })

                  fileProgressRef.current.set(fileId, { progress: 100, sent: stream.fileSize, status: 'COMPLETED' })
                  setFileQueue((prev) =>
                    prev.map((q) =>
                      q.fileId === stream.fileId
                        ? {
                            ...q,
                            progress: 100,
                            status: 'COMPLETED',
                            crc32: computedHash,
                            expectedCrc32: expectedHash,
                            quarantineReason: undefined,
                            receivedBytes: stream.receivedBytes,
                            totalBytes: typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize,
                            isBurnVault: true,
                            burnDuration: stream.burnDuration || 30,
                          }
                        : q
                    )
                  )
                } else {
                  // KONDISI 1B — 100% Cocok & Ekstensi Aman -> Langsung Auto-Download
                  triggerDownload(blob, stream.fileName)

                  fileProgressRef.current.set(fileId, { progress: 100, sent: stream.fileSize, status: 'COMPLETED' })
                  setFileQueue((prev) =>
                    prev.map((q) =>
                      q.fileId === stream.fileId
                        ? {
                            ...q,
                            progress: 100,
                            status: 'COMPLETED',
                            crc32: computedHash,
                            expectedCrc32: expectedHash,
                            quarantineReason: undefined,
                            receivedBytes: stream.receivedBytes,
                            totalBytes: typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize,
                          }
                        : q
                    )
                  )
                }

                // Store into Completed File Receipt Registry for instant resume reconciliation
                completedReceiptsRef.current.set(stream.fileId, {
                  receivedBytes: stream.receivedBytes,
                  crc32: computedHash,
                  timestamp: Date.now(),
                })

                // Send explicit completion confirmation via dual paths (DataChannel + WebSocket fallback relay)
                sendDualPathSignal(
                  {
                    type: 'FILE_COMPLETE_ACK',
                    fileId: stream.fileId,
                    receivedBytes: stream.receivedBytes,
                    crc32: computedHash,
                  },
                  stream.senderPeerId || remotePeerId
                )
              } else if (isIntegrityOk && isDangerous) {
                // KONDISI 2 — Cocok 100% TAPI Ekstensi Berbahaya -> Tahan di Karantina (Dual-key indexing)
                const entry: QuarantinedBlobItem = {
                  blob,
                  fileName: stream.fileName,
                  fileId: stream.fileId,
                  fingerprint: stream.fingerprint,
                }
                quarantinedBlobsRef.current.set(stream.fileId, entry)
                if (stream.fingerprint) {
                  quarantinedBlobsRef.current.set(stream.fingerprint, entry)
                }
                fileProgressRef.current.set(fileId, { progress: 100, sent: stream.fileSize, status: 'QUARANTINED' })
                setFileQueue((prev) =>
                  prev.map((q) =>
                    q.fileId === stream.fileId
                      ? {
                          ...q,
                          progress: 100,
                          status: 'QUARANTINED',
                          quarantineReason: 'DANGEROUS_FILE',
                          crc32: computedHash,
                          expectedCrc32: expectedHash,
                          receivedBytes: stream.receivedBytes,
                          totalBytes: typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize,
                        }
                      : q
                  )
                )

                // Store verified receipt
                completedReceiptsRef.current.set(stream.fileId, {
                  receivedBytes: stream.receivedBytes,
                  crc32: computedHash,
                  timestamp: Date.now(),
                })

                // Send completion ACK for quarantined verified file so sender locks at 100%
                sendDualPathSignal(
                  {
                    type: 'FILE_COMPLETE_ACK',
                    fileId: stream.fileId,
                    receivedBytes: stream.receivedBytes,
                    crc32: computedHash,
                  },
                  stream.senderPeerId || remotePeerId
                )
              } else {
                // KONDISI 3 — Tidak Cocok / Mutasi Biner -> Tahan di Karantina (Dual-key indexing)
                const entry: QuarantinedBlobItem = {
                  blob,
                  fileName: stream.fileName,
                  fileId: stream.fileId,
                  fingerprint: stream.fingerprint,
                }
                quarantinedBlobsRef.current.set(stream.fileId, entry)
                if (stream.fingerprint) {
                  quarantinedBlobsRef.current.set(stream.fingerprint, entry)
                }
                fileProgressRef.current.set(fileId, { progress: 100, sent: stream.fileSize, status: 'QUARANTINED' })
                setFileQueue((prev) =>
                  prev.map((q) =>
                    q.fileId === stream.fileId
                      ? {
                          ...q,
                          progress: 100,
                          status: 'QUARANTINED',
                          quarantineReason: 'INTEGRITY_MISMATCH',
                          crc32: computedHash,
                          expectedCrc32: expectedHash,
                          receivedBytes: stream.receivedBytes,
                          totalBytes: typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize,
                        }
                      : q
                  )
                )

                // Transmit Integrity Alert to sender so sender displays full diagnostics and Retry button
                const alertChannel = (dc && dc.readyState === 'open') ? dc : (dcRef.current && dcRef.current.readyState === 'open' ? dcRef.current : null)
                if (alertChannel) {
                  try {
                    alertChannel.send(
                      JSON.stringify({
                        type: 'FILE_INTEGRITY_ALERT',
                        fileId,
                        fingerprint: stream.fingerprint,
                        expectedHash,
                        computedHash,
                        receivedBytes: stream.receivedBytes,
                        totalBytes: typeof totalBytes !== 'undefined' ? totalBytes : stream.fileSize,
                      })
                    )
                  } catch {
                    // ignore
                  }
                }
              }

              // Clean up partial buffer and receiver stream
              if (stream.fingerprint) {
                partialReceiverBuffersRef.current.delete(stream.fingerprint)
              }
              receiverStreamsRef.current.delete(fileId)
              scheduleUiSync(true)
              return
            }

            if (type === 'FILE_SUCCESS_ACK' || type === 'FILE_COMPLETE_ACK') {
              handleInboundFileControlMessage(msg, remotePeerId)
              return
            }

            if (type === 'FILE_RESUME_QUERY') {
              handleInboundFileControlMessage(msg, remotePeerId)
              return
            }

            if (type === 'FILE_INTEGRITY_ALERT') {
              const { fileId, expectedHash, computedHash, receivedBytes, totalBytes } = msg as {
                fileId: string
                expectedHash?: string
                computedHash?: string
                receivedBytes?: number
                totalBytes?: number
              }
              setFileQueue((prev) =>
                prev.map((q) =>
                  q.fileId === fileId
                    ? {
                        ...q,
                        status: 'FAILED',
                        quarantineReason: 'INTEGRITY_MISMATCH',
                        crc32: computedHash,
                        expectedCrc32: expectedHash,
                        receivedBytes,
                        totalBytes,
                      }
                    : q
                )
              )
              fileProgressRef.current.set(fileId, {
                progress: totalBytes ? Math.min(100, Math.round(((receivedBytes || 0) / totalBytes) * 100)) : 100,
                sent: receivedBytes || 0,
                status: 'FAILED',
              })
              scheduleUiSync(true)
              return
            }

            if (type === 'FILE_RESET') {
              const { fileId, fingerprint } = msg as { fileId: string; fingerprint?: string }
              receiverStreamsRef.current.delete(fileId)
              if (fingerprint) {
                partialReceiverBuffersRef.current.delete(fingerprint)
                quarantinedBlobsRef.current.delete(fingerprint)
              }
              quarantinedBlobsRef.current.delete(fileId)
              setFileQueue((prev) =>
                prev.map((q) =>
                  q.fileId === fileId
                    ? {
                        ...q,
                        progress: 0,
                        status: 'QUEUED',
                        quarantineReason: undefined,
                        crc32: undefined,
                        expectedCrc32: undefined,
                        receivedBytes: undefined,
                        totalBytes: undefined,
                        isResumed: false,
                        resumedFromOffset: 0,
                      }
                    : q
                )
              )
              fileProgressRef.current.set(fileId, { progress: 0, sent: 0, status: 'QUEUED' })
              scheduleUiSync(true)
              return
            }


          })
          .catch((err) => {
            console.error('[DC_ONMESSAGE] Error processing packet in sequential queue:', err)
          })
      }
    },
    [
      fullReset,
      getFileFingerprint,
      handleInboundChatMessage,
      handleInboundFileControlMessage,
      handleRemotePeerLeft,
      handleVaultSignal,
      processSendQueue,
      scheduleUiSync,
      sendDualPathSignal,
    ]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  RTCPeerConnection setup
  // ─────────────────────────────────────────────────────────────────────────

  const createPeerConnection = useCallback((remotePeerId?: string) => {
    const pc = new RTCPeerConnection({
      iceServers: RTC_ICE_SERVERS,
    })
    pcRef.current = pc
    if (remotePeerId) {
      peerConnectionsRef.current.set(remotePeerId, pc)
    }

    pc.onicecandidate = ({ candidate }) => {
      if (candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: 'ICE_CANDIDATE',
          roomId: roomIdRef.current,
          candidate: candidate.toJSON(),
          targetPeerId: remotePeerId,
          fromPeerId: myPeerIdRef.current,
        }))
      }
    }

    const handleConnStateChange = () => {
      const state = pc.connectionState
      const iceState = pc.iceConnectionState

      // If connection returned to healthy state, clear any pending disconnect timer & interrupted flag
      if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
        if (iceDisconnectTimerRef.current) {
          clearTimeout(iceDisconnectTimerRef.current)
          iceDisconnectTimerRef.current = null
        }
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
        if (remotePeerId) {
          setRemotePeers((prev) =>
            prev.map((p) => (p.peerId === remotePeerId ? { ...p, connected: true } : p))
          )
        }
        return
      }

      // If user explicitly terminated session via leave modal, do nothing here (handleDisconnect handles fullReset)
      if (isExplicitDisconnectRef.current) {
        return
      }

      // Transient or failed WebRTC connection (e.g. mobile switching network, screen dim, packet drop):
      // NEVER trigger fullReset({ key: 'remotePeerConnClosed' })!
      // Instead, gracefully mark active transfers as INTERRUPTED so byte progress is preserved without infinite spinners.
      if (state === 'disconnected' || iceState === 'disconnected' || state === 'failed' || iceState === 'failed') {
        handleNetworkInterrupted()
        if (remotePeerId) {
          setRemotePeers((prev) =>
            prev.map((p) => (p.peerId === remotePeerId ? { ...p, connected: false } : p))
          )
        }

        // Arm a 60-second grace window holding the room and session
        if (!iceDisconnectTimerRef.current) {
          iceDisconnectTimerRef.current = setTimeout(() => {
            iceDisconnectTimerRef.current = null
          }, 60000)
        }
      }
    }

    pc.onconnectionstatechange = handleConnStateChange
    pc.oniceconnectionstatechange = handleConnStateChange

    return pc
  }, [handleNetworkInterrupted])

  // ── Self-Healing WebRTC Reconnection (Zero-Touch Peer Self-Healing) ────────
  const ensureHealthyPeerChannel = useCallback(
    async (targetPeerId?: string) => {
      const targets =
        targetPeerId && targetPeerId !== 'ALL'
          ? [targetPeerId]
          : remotePeersRef.current.map((p) => p.peerId).filter(Boolean)

      if (targets.length === 0) {
        const fallbackTarget = selectedTargetIdRef.current || remotePeersRef.current[0]?.peerId
        if (fallbackTarget && fallbackTarget !== 'ALL') {
          targets.push(fallbackTarget)
        }
      }
      if (targets.length === 0) return

      for (const effTarget of targets) {
        const existingPc = peerConnectionsRef.current.get(effTarget)
        const existingDc = dataChannelsRef.current.get(effTarget)

        const isZombie =
          !existingPc ||
          !existingDc ||
          existingDc.readyState !== 'open' ||
          existingPc.iceConnectionState === 'disconnected' ||
          existingPc.iceConnectionState === 'failed' ||
          existingPc.connectionState === 'disconnected' ||
          existingPc.connectionState === 'failed' ||
          existingDc.bufferedAmount > 512 * 1024

        if (!isZombie && existingPc && existingDc) {
          continue
        }

        // 1. Try In-Place ICE Restart First if PC is still active in browser
        if (
          existingPc &&
          existingPc.signalingState !== 'closed' &&
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN &&
          roomIdRef.current
        ) {
          try {
            const offer = await existingPc.createOffer({ iceRestart: true })
            await existingPc.setLocalDescription(offer)
            wsRef.current.send(
              JSON.stringify({
                type: 'SDP_OFFER',
                roomId: roomIdRef.current,
                targetPeerId: effTarget,
                fromPeerId: myPeerIdRef.current,
                sdp: existingPc.localDescription,
              })
            )
            // Allow 350ms for renegotiation round-trip
            await new Promise<void>((r) => setTimeout(r, 350))
            const recoveredDc = dataChannelsRef.current.get(effTarget)
            if (
              (existingPc.connectionState === 'connected' || existingPc.iceConnectionState === 'connected') &&
              recoveredDc &&
              recoveredDc.readyState === 'open'
            ) {
              continue
            }
          } catch {
            // In-place ICE restart failed, proceed to recreate peer connection cleanly
          }
        }

        // 2. Clean teardown of zombie connection
        if (existingPc) {
          try {
            existingPc.close()
          } catch {
            // ignore
          }
          peerConnectionsRef.current.delete(effTarget)
        }
        if (existingDc) {
          dataChannelsRef.current.delete(effTarget)
        }

        // 3. Re-create healthy RTCPeerConnection and RTCDataChannel
        const pc = createPeerConnection(effTarget)
        const dc = pc.createDataChannel('zer0pass-pipe-' + effTarget, { ordered: true })
        setupDataChannel(dc, effTarget)

        // Send SDP_OFFER via active WebSocket signaling with iceRestart: true
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
          try {
            const offer = await pc.createOffer({ iceRestart: true })
            await pc.setLocalDescription(offer)
            wsRef.current.send(
              JSON.stringify({
                type: 'SDP_OFFER',
                roomId: roomIdRef.current,
                targetPeerId: effTarget,
                fromPeerId: myPeerIdRef.current,
                sdp: pc.localDescription,
              })
            )
          } catch (err) {
            console.error('[SELF_HEALING] Error creating renegotiation offer for ' + effTarget, err)
          }
        }
      }
    },
    [createPeerConnection, setupDataChannel]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  Signaling message handler (uses roleRef to prevent stale closure)
  // ─────────────────────────────────────────────────────────────────────────

  const handleSignalingMessage = useCallback(
    async (raw: string) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(raw) } catch { return }

      const { type } = msg as { type: string }

      // ── SIGNAL_FILE_CONTROL (Dual-Path Fallback Delivery) ─────────────
      if (type === 'SIGNAL_FILE_CONTROL') {
        const { payload, fromPeerId } = msg as { payload?: Record<string, unknown>; fromPeerId?: string }
        if (payload) {
          handleInboundFileControlMessage(payload, fromPeerId)
        }
        return
      }

      // ── SIGNAL_CHAT_RELAY (Dual-Path Fallback Delivery) ────────────────
      if (type === 'SIGNAL_CHAT_RELAY') {
        const { payload } = msg as { payload?: Record<string, unknown> }
        if (payload) {
          const pType = payload.type as string
          if (pType === 'CHAT_MSG' || pType === 'CHAT' || pType === 'SECRET_BEAM' || pType === 'SECRET_SHREDDED') {
            handleInboundChatMessage(payload)
          } else if (pType === 'VAULT_OPENED' || pType === 'VAULT_INCINERATED') {
            handleVaultSignal(payload)
          }
        }
        return
      }

      // ── SERVER_INFO (Smart LAN Bridge Real-Time IP Discovery) ──────────
      if (type === 'SERVER_INFO') {
        const { lanIp, lanIps } = msg as { lanIp?: string; lanIps?: string[] }
        if (lanIp) {
          setServerLanIp(lanIp)
          setSelectedLanIp((prev) => prev || lanIp)
        }
        if (Array.isArray(lanIps)) {
          setServerLanIps(lanIps)
        }
        return
      }

      // ── PEER_LIST (Multi-Peer Presence & Anti-Glare Tie-Breaker Initiation) ─
      if (type === 'PEER_LIST') {
        const { peers } = msg as {
          peers: Array<{ peerId: string; deviceName: string; deviceType: 'mobile' | 'desktop'; isHost?: boolean }>
        }
        if (!Array.isArray(peers)) return

        // Check if Host status migrated to us
        const myEntry = peers.find((p) => p.peerId === myPeerIdRef.current)
        if (myEntry?.isHost && roleRef.current !== 'TRANSMITTER') {
          updateRole('TRANSMITTER')
        }

        const otherPeers = peers.filter((p) => p.peerId !== myPeerIdRef.current)

        // Clean up connections for any peers that departed from room
        const otherPeerIds = new Set(otherPeers.map((p) => p.peerId))
        for (const [existingId, pc] of peerConnectionsRef.current.entries()) {
          if (!otherPeerIds.has(existingId)) {
            try { pc.close() } catch { /* ignore */ }
            peerConnectionsRef.current.delete(existingId)
          }
        }
        for (const [existingId, dc] of dataChannelsRef.current.entries()) {
          if (!otherPeerIds.has(existingId)) {
            try { dc.close() } catch { /* ignore */ }
            dataChannelsRef.current.delete(existingId)
          }
        }

        setRemotePeers((prev) => {
          const prevMap = new Map(prev.map((p) => [p.peerId, p]))
          return otherPeers.map((p) => ({
            peerId: p.peerId,
            deviceName: p.deviceName || 'Node',
            deviceType: p.deviceType || 'desktop',
            connected: prevMap.get(p.peerId)?.connected || dataChannelsRef.current.get(p.peerId)?.readyState === 'open',
          }))
        })
        remotePeersRef.current = otherPeers.map((p) => ({
          peerId: p.peerId,
          deviceName: p.deviceName || 'Node',
          deviceType: p.deviceType || 'desktop',
          connected: dataChannelsRef.current.get(p.peerId)?.readyState === 'open',
        }))

        // Auto-heal selectedTargetId if target left
        if (selectedTargetIdRef.current !== 'ALL' && !otherPeerIds.has(selectedTargetIdRef.current)) {
          selectedTargetIdRef.current = 'ALL'
          setSelectedTargetId('ALL')
        }

        // Anti-Glare Mesh Initiation:
        // Lexicographical tie-breaker: Only node with smaller peerId initiates offer
        for (const remotePeer of otherPeers) {
          const existingPc = peerConnectionsRef.current.get(remotePeer.peerId)
          const existingDc = dataChannelsRef.current.get(remotePeer.peerId)
          if (
            existingPc &&
            (existingPc.connectionState === 'connected' || existingPc.connectionState === 'connecting') &&
            existingDc?.readyState === 'open'
          ) {
            continue
          }

          if (myPeerIdRef.current < remotePeer.peerId) {
            if (phaseRef.current !== 'CONNECTED') {
              setPhase('HANDSHAKE')
              phaseRef.current = 'HANDSHAKE'
            }
            const pc = createPeerConnection(remotePeer.peerId)
            const dc = pc.createDataChannel('zer0pass-pipe-' + remotePeer.peerId, { ordered: true })
            setupDataChannel(dc, remotePeer.peerId)

            try {
              const offer = await pc.createOffer()
              await pc.setLocalDescription(offer)
              wsRef.current?.send(
                JSON.stringify({
                  type: 'SDP_OFFER',
                  roomId: roomIdRef.current,
                  targetPeerId: remotePeer.peerId,
                  fromPeerId: myPeerIdRef.current,
                  sdp: pc.localDescription,
                })
              )
            } catch (err) {
              console.error('[ANTI_GLARE] Failed to create offer for peer:', remotePeer.peerId, err)
            }
          }
        }
        return
      }

      // ── PEER_JOINED (Fallback for Single-Peer Legacy Mode) ──────────────
      if (type === 'PEER_JOINED') {
        if (phaseRef.current !== 'CONNECTED') {
          setPhase('HANDSHAKE')
          phaseRef.current = 'HANDSHAKE'
        }
        return
      }

      // ── PEER_CONNECTION_INTERRUPTED (Wave 2 Grace Period Notification) ─
      if (type === 'PEER_CONNECTION_INTERRUPTED') {
        const { peerId } = msg as { peerId?: string }
        if (peerId) {
          handleRemotePeerLeft(peerId)
        }
        return
      }

      // ── PEER_REJOINED (Wave 2 & Turbo: Auto-Renegotiate WebRTC) ────────
      if (type === 'PEER_REJOINED') {
        const { peerId } = msg as { peerId?: string }
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
        if (peerId) {
          ensureHealthyPeerChannel(peerId)
        } else {
          ensureHealthyPeerChannel()
        }
        return
      }

      // ── PONG (Signaling Heartbeat Response) ────────────────────────────
      if (type === 'PONG') {
        return
      }

      // ── REJOIN_SUCCESS (Wave 2 Successfully Reconnected) ───────────────
      if (type === 'REJOIN_SUCCESS') {
        setPhase('CONNECTED')
        phaseRef.current = 'CONNECTED'
        setIsNetworkInterrupted(false)
        isNetworkInterruptedRef.current = false
        ensureHealthyPeerChannel()
        return
      }

      // ── SDP_OFFER (Targeted Receiver handles) ──────────────────────────
      if (type === 'SDP_OFFER') {
        const { sdp, fromPeerId } = msg as { sdp: RTCSessionDescriptionInit; fromPeerId?: string }
        const peerId = fromPeerId || 'default'
        if (phaseRef.current !== 'CONNECTED') {
          setPhase('HANDSHAKE')
          phaseRef.current = 'HANDSHAKE'
        }

        let pc = peerConnectionsRef.current.get(peerId)
        if (!pc || pc.connectionState === 'closed' || pc.connectionState === 'failed' || pc.signalingState !== 'stable') {
          if (pc) {
            try { pc.close() } catch { /* ignore */ }
            peerConnectionsRef.current.delete(peerId)
          }
          pc = createPeerConnection(peerId)
        }
        pc.ondatachannel = ({ channel }) => {
          setupDataChannel(channel, peerId)
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp))
          await drainIceCandidateQueue(pc, peerId)
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)
          wsRef.current?.send(
            JSON.stringify({
              type: 'SDP_ANSWER',
              roomId: roomIdRef.current,
              targetPeerId: peerId,
              fromPeerId: myPeerIdRef.current,
              sdp: pc.localDescription,
            })
          )
        } catch (err) {
          console.error('[SDP_OFFER] Error handling offer from peer:', peerId, err)
        }
        return
      }

      // ── SDP_ANSWER (Targeted Initiator handles) ────────────────────────
      if (type === 'SDP_ANSWER') {
        const { sdp, fromPeerId } = msg as { sdp: RTCSessionDescriptionInit; fromPeerId?: string }
        const peerId = fromPeerId || 'default'
        const pc = peerConnectionsRef.current.get(peerId) || pcRef.current
        if (pc) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp))
            await drainIceCandidateQueue(pc, peerId)
          } catch (err) {
            console.error('[SDP_ANSWER] Error setting remote description from peer:', peerId, err)
          }
        }
        return
      }

      // ── ICE_CANDIDATE (Targeted Candidate Routing) ─────────────────────
      if (type === 'ICE_CANDIDATE') {
        const { candidate, fromPeerId } = msg as { candidate: RTCIceCandidateInit; fromPeerId?: string }
        const peerId = fromPeerId || 'default'
        const pc = peerConnectionsRef.current.get(peerId) || pcRef.current
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate))
          } catch {
            /* ignore stale */
          }
        } else {
          const q = iceCandidatesMapRef.current.get(peerId) || []
          q.push(candidate)
          iceCandidatesMapRef.current.set(peerId, q)
        }
        return
      }

      // ── PEER_DISCONNECTED (Remote peer left or closed connection) ──────
      if (type === 'PEER_DISCONNECTED') {
        const { code, peerId, fromPeerId, newHostPeerId } = msg as {
          code?: string
          peerId?: string
          fromPeerId?: string
          reason?: 'LEFT' | 'DROPPED'
          newHostPeerId?: string | null
        }
        const targetId = peerId || fromPeerId
        if (targetId) {
          handleRemotePeerLeft(targetId)
        }

        // Host Migration: if server elected us as new Host
        if (newHostPeerId && newHostPeerId === myPeerIdRef.current && roleRef.current !== 'TRANSMITTER') {
          updateRole('TRANSMITTER')
        }

        if (code === 'GRACE_PERIOD_EXPIRED') {
          fullReset({ key: 'graceExpired' })
        }
        return
      }

      // ── ERROR from signaling server ────────────────────────────────────
      if (type === 'ERROR') {
        const { code, message } = msg as { code: string; message?: string }
        if (code === 'PEER_DISCONNECTED') {
          // Legacy server error message: do NOT fullReset!
          return
        } else {
          // Gracefully reset handshake state on room error
          teardownWebRtc()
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
          } else if (code === 'ALREADY_IN_ROOM') {
            setActiveError({ key: 'alreadyInRoom' })
          } else {
            setActiveError({ raw: message || code })
          }
        }
        return
      }
    },
    [
      createPeerConnection,
      drainIceCandidateQueue,
      ensureHealthyPeerChannel,
      fullReset,
      handleInboundChatMessage,
      handleInboundFileControlMessage,
      handleRemotePeerLeft,
      handleVaultSignal,
      setupDataChannel,
      teardownWebRtc,
      updateRole,
    ]
  )

  // ─────────────────────────────────────────────────────────────────────────
  //  WebSocket connection (auto-connect, instant online recovery + 3s ping)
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

            // Wave 2 & Turbo: Instant zero-touch auto-reconnect if returning from signal loss
            if (roomIdRef.current && (phaseRef.current === 'CONNECTED' || isNetworkInterruptedRef.current) && !isExplicitDisconnectRef.current) {
              lastRejoinTimestampRef.current = Date.now()
              ws.send(JSON.stringify({
                type: 'REJOIN_ROOM',
                roomId: roomIdRef.current,
                role: roleRef.current,
                peerId: myPeerIdRef.current,
                deviceName: localDevice.deviceName,
                deviceType: localDevice.deviceType,
              }))
              return
            }

            if (pendingJoinRoomRef.current) {
              const target = pendingJoinRoomRef.current
              pendingJoinRoomRef.current = null
              ws.send(JSON.stringify({
                type: 'JOIN_ROOM',
                roomId: target,
                peerId: myPeerIdRef.current,
                deviceName: localDevice.deviceName,
                deviceType: localDevice.deviceType,
              }))
            }
          }
        }

        ws.onmessage = (ev) => { handleSignalingMessage(ev.data) }

        ws.onclose = () => {
          if (!unmounted) {
            setSignalingOnline(false)
            // Only trigger network interruption if WebRTC DataChannel is NOT open!
            // Direct P2P data streaming does not depend on WebSocket once established.
            const isDcOpen = dcRef.current?.readyState === 'open'
            if (!isDcOpen && phaseRef.current === 'CONNECTED' && !isExplicitDisconnectRef.current) {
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

    // ── Instant Network Recovery Sensor (0ms delay upon Wi-Fi/Data or Visibility Restore) ──
    const triggerInstantReconnect = () => {
      if (isExplicitDisconnectRef.current) return
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED || wsRef.current.readyState === WebSocket.CLOSING) {
        if (retryTimer) {
          clearTimeout(retryTimer)
          retryTimer = null
        }
        connect()
      } else if (
        wsRef.current.readyState === WebSocket.OPEN &&
        roomIdRef.current &&
        (phaseRef.current === 'CONNECTED' || isNetworkInterruptedRef.current)
      ) {
        const now = Date.now()
        if (now - lastRejoinTimestampRef.current >= 1000) {
          lastRejoinTimestampRef.current = now
          wsRef.current.send(JSON.stringify({
            type: 'REJOIN_ROOM',
            roomId: roomIdRef.current,
            role: roleRef.current,
            peerId: myPeerIdRef.current,
            deviceName: localDevice.deviceName,
            deviceType: localDevice.deviceType,
          }))
        }
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        // Clear any transient ICE disconnect timer armed while tab was backgrounded (e.g. mobile photo picker)
        if (iceDisconnectTimerRef.current) {
          clearTimeout(iceDisconnectTimerRef.current)
          iceDisconnectTimerRef.current = null
        }
        triggerInstantReconnect()
      }
    }

    window.addEventListener('online', triggerInstantReconnect)
    window.addEventListener('offline', handleNetworkInterrupted)
    document.addEventListener('visibilitychange', handleVisibility)

    // ── 3-Second Application-Level Ping Heartbeat ──
    const pingTimer = setInterval(() => {
      if (unmounted) return
      if (
        wsRef.current?.readyState === WebSocket.OPEN &&
        roomIdRef.current &&
        (phaseRef.current === 'CONNECTED' || isNetworkInterruptedRef.current)
      ) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'PING' }))
        } catch {
          // ignore send error
        }
      }
    }, PING_INTERVAL_MS)

    return () => {
      unmounted = true
      connectWsRef.current = null
      clearInterval(pingTimer)
      window.removeEventListener('online', triggerInstantReconnect)
      window.removeEventListener('offline', handleNetworkInterrupted)
      document.removeEventListener('visibilitychange', handleVisibility)
      if (retryTimer) clearTimeout(retryTimer)
      wsRef.current?.close()
    }
  }, [handleSignalingMessage, updateRole, handleNetworkInterrupted, localDevice.deviceName, localDevice.deviceType])

  // ─────────────────────────────────────────────────────────────────────────
  //  User actions
  // ─────────────────────────────────────────────────────────────────────────

  const handleInitializeRoom = () => {
    if (!signalingOnline) return
    isExplicitDisconnectRef.current = false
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
    wsRef.current?.send(JSON.stringify({
      type: 'CREATE_ROOM',
      roomId: id,
      peerId: myPeerIdRef.current,
      deviceName: localDevice.deviceName,
      deviceType: localDevice.deviceType,
    }))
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
    isExplicitDisconnectRef.current = false
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname)
    }
    setIsDeepLinkReady(false)
    const clean = joinInput.trim().toUpperCase()
    if (roomId && (clean === roomId.trim().toUpperCase() || clean === roomId.replace('ZP-', '').trim().toUpperCase())) {
      setActiveError({ key: 'selfJoinForbidden' })
      return
    }
    handleJoinRoom(joinInput)
  }

  const handleFilesAdd = useCallback(
    (
      itemsToAdd: { file: File; isFolderBundle?: boolean; bundleFileCount?: number }[],
      options?: { isBurnVault?: boolean; burnDuration?: number }
    ) => {
      if (itemsToAdd.length === 0) return
      if (remotePeersRef.current.length === 0) {
        setStandbyNotice(t.modeB.nodeRadar.noPeersNotice)
        setTimeout(() => setStandbyNotice(null), 5000)
      }
      const toAdd: FileQueueItem[] = []
      const oversizedFiles: string[] = []

      // Strict Tab State Locking:
      // If tab is 'DROP', isBurnVault is strictly false.
      // If tab is 'VAULT', isBurnVault is strictly true.
      const isVaultTab = activeWorkspaceTabRef.current === 'VAULT'
      const forcedBurnVault = isVaultTab
      const forcedBurnDuration = isVaultTab ? (options?.burnDuration ?? burnVaultDuration) : undefined

      const effTargetId = selectedTargetIdRef.current
      let targetLabel = 'Semua Perangkat'
      if (effTargetId && effTargetId !== 'ALL') {
        const p = remotePeersRef.current.find((rp) => rp.peerId === effTargetId)
        targetLabel = p?.deviceName || 'Perangkat'
      }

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
          isBurnVault: forcedBurnVault,
          burnDuration: forcedBurnDuration,
          targetPeerId: effTargetId,
          peerLabel: targetLabel,
        }
        toAdd.push(item)
        outboundQueueRef.current.push(item)
      })

      if (oversizedFiles.length) {
        setActiveError({ key: 'maxCapacityExceeded', param: oversizedFiles.join(', ') })
      }
      if (toAdd.length) {
        // Ensure network interrupted flag is cleared if DataChannel is healthy
        if (dcRef.current && dcRef.current.readyState === 'open') {
          isNetworkInterruptedRef.current = false
          setIsNetworkInterrupted(false)
        }

        setFileQueue((prev) => [...prev, ...toAdd])

        // ── Send QUEUE_ANNOUNCEMENT to target peer(s) so receiver sees QUEUED items instantly
        const targetChannels = getTargetDataChannels(selectedTargetIdRef.current)
        const announcementPayload = JSON.stringify({
          type: 'QUEUE_ANNOUNCEMENT',
          targetPeerId: selectedTargetIdRef.current,
          fromPeerId: myPeerIdRef.current,
          senderName: localDeviceRef.current.deviceName,
          files: toAdd.map(({ fileId, fileName, fileSize, fileType, isFolderBundle, bundleFileCount, fingerprint, isBurnVault, burnDuration, targetPeerId }) => ({
            fileId, fileName, fileSize, fileType, isFolderBundle, bundleFileCount, fingerprint, isBurnVault, burnDuration, targetPeerId,
          })),
        })
        for (const targetDc of targetChannels) {
          if (targetDc.readyState === 'open') {
            try {
              targetDc.send(announcementPayload)
            } catch {
              // ignore
            }
          }
        }

        processSendQueue()
      }
    },
    [getFileFingerprint, burnVaultDuration, processSendQueue, getTargetDataChannels, t.modeB.nodeRadar.noPeersNotice]
  )

  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const items = Array.from(files).map((file) => ({ file }))
    if (items.length === 0) return
    handleFilesAdd(items, { isBurnVault: false })
  }

  const handleVaultFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const items = Array.from(files).map((file) => ({ file }))
    if (items.length === 0) return
    handleFilesAdd(items, { isBurnVault: true, burnDuration: burnVaultDuration })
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
      }], { isBurnVault: false })
    } catch (err) {
      console.error('[FOLDER_BUNDLE] Failed to bundle folder:', err)
      setIsBundlingFolder(false)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>, isVault?: boolean) => {
    e.preventDefault()
    if (!dcRef.current) return

    const isVaultMode = isVault !== undefined ? isVault : (activeWorkspaceTabRef.current === 'VAULT')
    if (isVaultMode && activeWorkspaceTabRef.current !== 'VAULT') {
      activeWorkspaceTabRef.current = 'VAULT'
      setActiveWorkspaceTab('VAULT')
    } else if (!isVaultMode && activeWorkspaceTabRef.current !== 'DROP') {
      activeWorkspaceTabRef.current = 'DROP'
      setActiveWorkspaceTab('DROP')
    }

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
          }], { isBurnVault: isVaultMode, burnDuration: burnVaultDuration })
          return
        } else if (entries.length > 0) {
          handleFilesAdd(entries.map((item) => ({ file: item.file })), { isBurnVault: isVaultMode, burnDuration: burnVaultDuration })
          return
        }
      } catch (err) {
        console.error('[DROP_HANDLER] Error extracting entries:', err)
        setIsBundlingFolder(false)
      }
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (isVaultMode) {
        handleVaultFileSelect(e.dataTransfer.files)
      } else {
        handleFileSelect(e.dataTransfer.files)
      }
    }
  }

  const handleAllowSave = useCallback(
    (idOrFingerprint: string) => {
      let quarantined = quarantinedBlobsRef.current.get(idOrFingerprint)
      if (!quarantined) {
        for (const val of quarantinedBlobsRef.current.values()) {
          if (val.fileId === idOrFingerprint || (val.fingerprint && val.fingerprint === idOrFingerprint)) {
            quarantined = val
            break
          }
        }
      }

      const queueItem = fileQueue.find(
        (q) => q.fileId === idOrFingerprint || (q.fingerprint && q.fingerprint === idOrFingerprint)
      )

      if (!quarantined) {
        const saved = (queueItem?.fingerprint && partialReceiverBuffersRef.current.get(queueItem.fingerprint))
          || partialReceiverBuffersRef.current.get(idOrFingerprint)
        if (saved && (saved.blobParts.length > 0 || saved.pendingChunks.length > 0)) {
          const fallbackBlob = new Blob([...saved.blobParts, ...saved.pendingChunks] as unknown as BlobPart[], {
            type: saved.fileType || 'application/octet-stream',
          })
          quarantined = {
            blob: fallbackBlob,
            fileName: saved.fileName || queueItem?.fileName || 'download',
            fileId: saved.transferId || queueItem?.fileId || idOrFingerprint,
            fingerprint: queueItem?.fingerprint,
          }
        }
      }

      if (!quarantined) {
        const stream = receiverStreamsRef.current.get(idOrFingerprint)
        if (stream && (stream.blobParts.length > 0 || stream.pendingChunks.length > 0)) {
          const fallbackBlob = new Blob([...stream.blobParts, ...stream.pendingChunks] as unknown as BlobPart[], {
            type: stream.fileType || 'application/octet-stream',
          })
          quarantined = {
            blob: fallbackBlob,
            fileName: stream.fileName || queueItem?.fileName || 'download',
            fileId: stream.fileId,
            fingerprint: stream.fingerprint,
          }
        }
      }

      if (quarantined) {
        triggerDownload(quarantined.blob, quarantined.fileName)
        quarantinedBlobsRef.current.delete(quarantined.fileId)
        if (quarantined.fingerprint) {
          quarantinedBlobsRef.current.delete(quarantined.fingerprint)
          partialReceiverBuffersRef.current.delete(quarantined.fingerprint)
        }
      }

      quarantinedBlobsRef.current.delete(idOrFingerprint)
      partialReceiverBuffersRef.current.delete(idOrFingerprint)
      if (queueItem?.fingerprint) {
        quarantinedBlobsRef.current.delete(queueItem.fingerprint)
        partialReceiverBuffersRef.current.delete(queueItem.fingerprint)
      }

      setFileQueue((prev) =>
        prev.map((q) =>
          q.fileId === idOrFingerprint ||
          (q.fingerprint && q.fingerprint === idOrFingerprint) ||
          (quarantined && q.fileId === quarantined.fileId)
            ? { ...q, status: 'COMPLETED', quarantineReason: undefined, progress: 100 }
            : q
        )
      )
    },
    [fileQueue]
  )

  const handleDiscard = useCallback(
    (idOrFingerprint: string) => {
      const queueItem = fileQueue.find(
        (q) => q.fileId === idOrFingerprint || (q.fingerprint && q.fingerprint === idOrFingerprint)
      )
      const quarantined = quarantinedBlobsRef.current.get(idOrFingerprint)

      quarantinedBlobsRef.current.delete(idOrFingerprint)
      if (queueItem?.fingerprint) {
        quarantinedBlobsRef.current.delete(queueItem.fingerprint)
        partialReceiverBuffersRef.current.delete(queueItem.fingerprint)
      }
      if (quarantined?.fingerprint) {
        quarantinedBlobsRef.current.delete(quarantined.fingerprint)
        partialReceiverBuffersRef.current.delete(quarantined.fingerprint)
      }
      partialReceiverBuffersRef.current.delete(idOrFingerprint)
      receiverStreamsRef.current.delete(idOrFingerprint)

      setFileQueue((prev) =>
        prev.map((q) =>
          q.fileId === idOrFingerprint ||
          (q.fingerprint && q.fingerprint === idOrFingerprint) ||
          (quarantined && q.fileId === quarantined.fileId)
            ? { ...q, status: 'FAILED', isDiscarded: true, quarantineReason: undefined }
            : q
        )
      )
    },
    [fileQueue]
  )

  const handleForceSave = useCallback(
    (idOrFingerprint: string) => {
      let quarantined = quarantinedBlobsRef.current.get(idOrFingerprint)
      if (!quarantined) {
        for (const val of quarantinedBlobsRef.current.values()) {
          if (val.fileId === idOrFingerprint || (val.fingerprint && val.fingerprint === idOrFingerprint)) {
            quarantined = val
            break
          }
        }
      }

      const queueItem = fileQueue.find(
        (q) => q.fileId === idOrFingerprint || (q.fingerprint && q.fingerprint === idOrFingerprint)
      )

      if (!quarantined) {
        const saved = (queueItem?.fingerprint && partialReceiverBuffersRef.current.get(queueItem.fingerprint))
          || partialReceiverBuffersRef.current.get(idOrFingerprint)
        if (saved && (saved.blobParts.length > 0 || saved.pendingChunks.length > 0)) {
          const fallbackBlob = new Blob([...saved.blobParts, ...saved.pendingChunks] as unknown as BlobPart[], {
            type: saved.fileType || 'application/octet-stream',
          })
          quarantined = {
            blob: fallbackBlob,
            fileName: saved.fileName || queueItem?.fileName || 'download',
            fileId: saved.transferId || queueItem?.fileId || idOrFingerprint,
            fingerprint: queueItem?.fingerprint,
          }
        }
      }

      if (!quarantined) {
        const stream = receiverStreamsRef.current.get(idOrFingerprint)
        if (stream && (stream.blobParts.length > 0 || stream.pendingChunks.length > 0)) {
          const fallbackBlob = new Blob([...stream.blobParts, ...stream.pendingChunks] as unknown as BlobPart[], {
            type: stream.fileType || 'application/octet-stream',
          })
          quarantined = {
            blob: fallbackBlob,
            fileName: stream.fileName || queueItem?.fileName || 'download',
            fileId: stream.fileId,
            fingerprint: stream.fingerprint,
          }
        }
      }

      if (quarantined) {
        triggerDownload(quarantined.blob, quarantined.fileName)
        quarantinedBlobsRef.current.delete(quarantined.fileId)
        if (quarantined.fingerprint) {
          quarantinedBlobsRef.current.delete(quarantined.fingerprint)
          partialReceiverBuffersRef.current.delete(quarantined.fingerprint)
        }
      }

      quarantinedBlobsRef.current.delete(idOrFingerprint)
      partialReceiverBuffersRef.current.delete(idOrFingerprint)
      if (queueItem?.fingerprint) {
        quarantinedBlobsRef.current.delete(queueItem.fingerprint)
        partialReceiverBuffersRef.current.delete(queueItem.fingerprint)
      }

      setFileQueue((prev) =>
        prev.map((q) =>
          q.fileId === idOrFingerprint ||
          (q.fingerprint && q.fingerprint === idOrFingerprint) ||
          (quarantined && q.fileId === quarantined.fileId)
            ? { ...q, status: 'COMPLETED', isForceSaved: true, quarantineReason: undefined, progress: 100 }
            : q
        )
      )
    },
    [fileQueue]
  )

  const handleRetryTransfer = useCallback(
    (fileId: string) => {
      // Abort active stream if any
      activeTransferAbortRef.current.get(fileId)?.abort()
      activeTransferAbortRef.current.delete(fileId)
      activeSendingStreamsRef.current.delete(fileId)
      inFlightTransfersRef.current.delete(fileId)

      const item = outboundQueueRef.current.find((q) => q.fileId === fileId)
      if (item) {
        const targetFingerprint = item.fingerprint || (item.file ? getFileFingerprint(item.file) : '')
        item.status = 'INTERRUPTED'
        item.isResumeAttempt = true
        item.crc32 = undefined
        item.expectedCrc32 = undefined
        item.quarantineReason = undefined
        item.isForceSaved = false
        item.isDiscarded = false

        const currentProg = fileProgressRef.current.get(fileId)
        const sent = item.resumedFromOffset || currentProg?.sent || 0
        const progress = currentProg?.progress || (item.fileSize > 0 ? Math.min(99, Math.round((sent / item.fileSize) * 100)) : 0)

        fileProgressRef.current.set(fileId, { progress, sent, status: 'INTERRUPTED' })

        setFileQueue((prev) =>
          prev.map((q) =>
            q.fileId === fileId
              ? {
                  ...q,
                  status: 'INTERRUPTED',
                  isResumeAttempt: true,
                  quarantineReason: undefined,
                  crc32: undefined,
                  expectedCrc32: undefined,
                  isForceSaved: false,
                  isDiscarded: false,
                }
              : q
          )
        )

        // NEVER send FILE_RESET! Query receiver for byte position and CRC state to append to 100% RAW
        if (dcRef.current && dcRef.current.readyState === 'open') {
          try {
            dcRef.current.send(
              JSON.stringify({
                type: 'FILE_META',
                fileId: item.fileId,
                fingerprint: targetFingerprint,
                fileName: item.fileName,
                fileSize: item.fileSize,
                fileType: item.fileType,
                isFolderBundle: item.isFolderBundle,
                bundleFileCount: item.bundleFileCount,
                isResumeAttempt: true,
              })
            )
          } catch {
            // ignore
          }
        }
      } else {
        // Inbound / Receiver side retry: request missing bytes from sender
        const queueItem = fileQueue.find((q) => q.fileId === fileId)
        const fingerprint = queueItem?.fingerprint || ''
        const saved = fingerprint ? partialReceiverBuffersRef.current.get(fingerprint) : null
        const offsetBytes = saved ? saved.receivedBytes : 0
        const receiverCrcState = saved ? saved.crcState : 0

        quarantinedBlobsRef.current.delete(fileId)
        if (fingerprint) {
          quarantinedBlobsRef.current.delete(fingerprint)
        }

        setFileQueue((prev) =>
          prev.map((q) =>
            q.fileId === fileId
              ? {
                  ...q,
                  status: 'INTERRUPTED',
                  quarantineReason: undefined,
                  crc32: undefined,
                  expectedCrc32: undefined,
                  isForceSaved: false,
                  isDiscarded: false,
                }
              : q
          )
        )

        if (dcRef.current && dcRef.current.readyState === 'open') {
          try {
            dcRef.current.send(
              JSON.stringify({
                type: 'FILE_OFFSET_ACK',
                fileId,
                fingerprint,
                offsetBytes,
                receiverCrcState,
              })
            )
          } catch {
            // ignore
          }
        }
      }

      scheduleUiSync(true)
      processSendQueueRef.current?.()
    },
    [getFileFingerprint, scheduleUiSync, fileQueue]
  )

  const handlePauseTransfer = useCallback(
    (fileId: string) => {
      // 1. Outbound file pause
      const outItem = outboundQueueRef.current.find((q) => q.fileId === fileId)
      if (outItem && outItem.status === 'TRANSFERRING') {
        activeTransferAbortRef.current.get(fileId)?.abort('PAUSE')
        activeTransferAbortRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)
        inFlightTransfersRef.current.delete(fileId)

        const currentProg = fileProgressRef.current.get(fileId)
        const sent = currentProg?.sent || outItem.resumedFromOffset || 0
        const progress = currentProg?.progress || 0

        outItem.status = 'PAUSED'
        outItem.isResumeAttempt = true
        outItem.resumedFromOffset = sent
        fileProgressRef.current.set(fileId, { progress, sent, status: 'PAUSED' })

        // Notify remote peers that this transfer is paused deliberately by sender
        const pauseMsg = JSON.stringify({ type: 'TRANSFER_PAUSED', fileId, offset: sent })
        dataChannelsRef.current.forEach((ch) => {
          if (ch.readyState === 'open') {
            try { ch.send(pauseMsg) } catch { /* ignore */ }
          }
        })
        if (dcRef.current && dcRef.current.readyState === 'open') {
          try { dcRef.current.send(pauseMsg) } catch { /* ignore */ }
        }

        setFileQueue((prev) =>
          prev.map((q) =>
            q.fileId === fileId
              ? { ...q, status: 'PAUSED', resumedFromOffset: sent }
              : q
          )
        )
        scheduleUiSync(true)
        processSendQueueRef.current?.()
        return
      }

      // 2. Inbound file pause (receiver initiated)
      const inItem = fileQueue.find((q) => q.fileId === fileId && q.direction === 'INBOUND')
      if (inItem && inItem.status === 'TRANSFERRING') {
        const pauseReq = JSON.stringify({ type: 'TRANSFER_PAUSE_REQUEST', fileId })
        dataChannelsRef.current.forEach((ch) => {
          if (ch.readyState === 'open') {
            try { ch.send(pauseReq) } catch { /* ignore */ }
          }
        })
        if (dcRef.current && dcRef.current.readyState === 'open') {
          try { dcRef.current.send(pauseReq) } catch { /* ignore */ }
        }
        const currentStream = receiverStreamsRef.current.get(fileId)
        if (currentStream && currentStream.receivedBytes > 0) {
          const bufferRecord = {
            blobParts: [...currentStream.blobParts],
            pendingChunks: [...currentStream.pendingChunks],
            pendingBytes: currentStream.pendingBytes,
            receivedBytes: currentStream.receivedBytes,
            crcState: currentStream.crcState,
            totalBytes: currentStream.fileSize,
            fileName: currentStream.fileName,
            fileType: currentStream.fileType,
            transferId: currentStream.fileId,
            isFolderBundle: currentStream.isFolderBundle,
            bundleFileCount: currentStream.bundleFileCount,
          }
          if (currentStream.fingerprint) {
            partialReceiverBuffersRef.current.set(currentStream.fingerprint, bufferRecord)
          }
          partialReceiverBuffersRef.current.set(fileId, bufferRecord)
        }
        fileProgressRef.current.set(fileId, {
          progress: inItem.progress,
          sent: inItem.receivedBytes || 0,
          status: 'PAUSED',
        })
        setFileQueue((prev) =>
          prev.map((q) => (q.fileId === fileId ? { ...q, status: 'PAUSED' } : q))
        )
        scheduleUiSync(true)
      }
    },
    [scheduleUiSync, fileQueue]
  )

  const handleResumeTransfer = useCallback(
    async (fileId: string) => {
      // 1. Outbound file resume
      const outItem = outboundQueueRef.current.find((q) => q.fileId === fileId)
      if (outItem) {
        const fingerprint = outItem.fingerprint || (outItem.file ? getFileFingerprint(outItem.file) : '')

        // Send FILE_RESUME_QUERY via WebSocket Relay FIRST (bypasses potential zombie DataChannel)
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: 'SIGNAL_FILE_CONTROL',
                roomId: roomIdRef.current,
                targetPeerId: outItem.targetPeerId || selectedTargetIdRef.current || 'ALL',
                fromPeerId: myPeerIdRef.current,
                payload: {
                  type: 'FILE_RESUME_QUERY',
                  fileId: outItem.fileId,
                  fingerprint,
                },
              })
            )
          } catch {
            // ignore WS send error
          }
        }

        await ensureHealthyPeerChannel(outItem.targetPeerId)

        outItem.status = 'QUEUED'
        outItem.isResumeAttempt = true
        inFlightTransfersRef.current.delete(fileId)
        activeSendingStreamsRef.current.delete(fileId)

        // Send FILE_RESUME_QUERY via dual-path to reconcile state with receiver
        sendDualPathSignal(
          {
            type: 'FILE_RESUME_QUERY',
            fileId: outItem.fileId,
            fingerprint,
          },
          outItem.targetPeerId
        )

        // Broadcast FILE_META with isResumeAttempt: true
        sendDualPathSignal(
          {
            type: 'FILE_META',
            fileId: outItem.fileId,
            fingerprint,
            fileName: outItem.fileName,
            fileSize: outItem.fileSize,
            fileType: outItem.fileType,
            isFolderBundle: outItem.isFolderBundle,
            bundleFileCount: outItem.bundleFileCount,
            isResumeAttempt: true,
            isBurnVault: outItem.isBurnVault,
            burnDuration: outItem.burnDuration,
          },
          outItem.targetPeerId
        )

        setFileQueue((prev) =>
          prev.map((q) =>
            q.fileId === fileId
              ? { ...q, status: 'QUEUED' }
              : q
          )
        )
        scheduleUiSync(true)
        processSendQueueRef.current?.()
        return
      }

      // 2. Inbound file resume (receiver initiated)
      const inItem = fileQueueRef.current.find((q) => q.fileId === fileId && q.direction === 'INBOUND')
      if (inItem) {
        // If receiver already completed 100% or is registered in Completed File Receipts, immediately send FILE_COMPLETE_ACK!
        const receipt = completedReceiptsRef.current.get(fileId)
        if (receipt || inItem.status === 'COMPLETED' || inItem.progress === 100) {
          sendDualPathSignal(
            {
              type: 'FILE_COMPLETE_ACK',
              fileId,
              receivedBytes: receipt?.receivedBytes || inItem.fileSize,
              crc32: receipt?.crc32 || inItem.crc32,
            },
            inItem.senderPeerId
          )
          return
        }

        const stream = receiverStreamsRef.current.get(fileId)
        const saved = partialReceiverBuffersRef.current.get(fileId) || stream
        const currentOffset = saved?.receivedBytes ?? inItem.receivedBytes ?? 0
        const currentCrc = saved?.crcState ?? 0

        // Send FILE_RESUME_REQUEST via WebSocket Relay FIRST (bypasses potential zombie DataChannel)
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && roomIdRef.current) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: 'SIGNAL_FILE_CONTROL',
                roomId: roomIdRef.current,
                targetPeerId: inItem.senderPeerId || 'ALL',
                fromPeerId: myPeerIdRef.current,
                payload: {
                  type: 'FILE_RESUME_REQUEST',
                  fileId,
                  offsetBytes: currentOffset,
                  receiverCrcState: currentCrc,
                },
              })
            )
          } catch {
            // ignore WS send error
          }
        }

        await ensureHealthyPeerChannel(inItem.senderPeerId)

        // Send explicit resume request with offset and CRC state to sender via dual-path
        sendDualPathSignal(
          {
            type: 'FILE_RESUME_REQUEST',
            fileId,
            offsetBytes: currentOffset,
            receiverCrcState: currentCrc,
          },
          inItem.senderPeerId
        )

        setFileQueue((prev) =>
          prev.map((q) => (q.fileId === fileId ? { ...q, status: 'TRANSFERRING', isResumeAttempt: true } : q))
        )
        scheduleUiSync(true)
      }
    },
    [ensureHealthyPeerChannel, getFileFingerprint, scheduleUiSync, sendDualPathSignal]
  )

  useEffect(() => {
    handlePauseTransferRef.current = handlePauseTransfer
    handleResumeTransferRef.current = handleResumeTransfer
  }, [handlePauseTransfer, handleResumeTransfer])

  const handleRemoveQueueItem = useCallback(
    (fileId: string) => {
      // 1. Abort any active transfer
      activeTransferAbortRef.current.get(fileId)?.abort('USER_REMOVED')
      activeTransferAbortRef.current.delete(fileId)
      activeSendingStreamsRef.current.delete(fileId)
      inFlightTransfersRef.current.delete(fileId)
      receiverStreamsRef.current.delete(fileId)
      partialReceiverBuffersRef.current.delete(fileId)
      fileProgressRef.current.delete(fileId)
      burnVaultBlobsRef.current.delete(fileId)

      // 2. Remove from outbound queue
      outboundQueueRef.current = outboundQueueRef.current.filter((item) => item.fileId !== fileId)

      // 3. Remove from UI fileQueue
      setFileQueue((prev) => prev.filter((item) => item.fileId !== fileId))
      scheduleUiSync(true)
    },
    [scheduleUiSync]
  )

  const handleClearQueue = useCallback(
    (scope: 'NORMAL' | 'VAULT', filter: 'COMPLETED' | 'INTERRUPTED_FAILED' | 'ALL') => {
      setFileQueue((prev) => {
        return prev.filter((item) => {
          const isTargetScope = scope === 'VAULT' ? item.isBurnVault : !item.isBurnVault
          if (!isTargetScope) return true // keep files in the other tab

          // Never remove files actively streaming
          if (item.status === 'TRANSFERRING') return true

          const isCompleted = item.status === 'COMPLETED' || item.status === 'INCINERATED'
          const isInterruptedOrFailed = item.status === 'INTERRUPTED' || item.status === 'FAILED'

          let shouldRemove = false
          if (filter === 'COMPLETED') {
            shouldRemove = isCompleted
          } else if (filter === 'INTERRUPTED_FAILED') {
            shouldRemove = isInterruptedOrFailed
          } else if (filter === 'ALL') {
            shouldRemove = true
          }

          if (shouldRemove) {
            // Clean up all references
            activeTransferAbortRef.current.get(item.fileId)?.abort('USER_CLEARED')
            activeTransferAbortRef.current.delete(item.fileId)
            activeSendingStreamsRef.current.delete(item.fileId)
            inFlightTransfersRef.current.delete(item.fileId)
            receiverStreamsRef.current.delete(item.fileId)
            partialReceiverBuffersRef.current.delete(item.fileId)
            fileProgressRef.current.delete(item.fileId)
            burnVaultBlobsRef.current.delete(item.fileId)
            outboundQueueRef.current = outboundQueueRef.current.filter((q) => q.fileId !== item.fileId)
            return false
          }
          return true
        })
      })
      scheduleUiSync(true)
    },
    [scheduleUiSync]
  )

  const getQueueCounts = useCallback(
    (scope: 'NORMAL' | 'VAULT') => {
      const targetFiles = fileQueue.filter((item) =>
        scope === 'VAULT' ? item.isBurnVault : !item.isBurnVault
      )
      const completed = targetFiles.filter(
        (item) => item.status === 'COMPLETED' || item.status === 'INCINERATED'
      ).length
      const interruptedFailed = targetFiles.filter(
        (item) => item.status === 'INTERRUPTED' || item.status === 'FAILED'
      ).length
      const all = targetFiles.filter((item) => item.status !== 'TRANSFERRING').length
      return { completed, interruptedFailed, all }
    },
    [fileQueue]
  )

  const handleSendMessage = useCallback(
    (text: string, mode: 'STANDARD' | 'SECRET_BEAM' = 'STANDARD') => {
      const cleanText = text.trim()
      if (!cleanText) return
      const isDcOpen = (dcRef.current && dcRef.current.readyState === 'open') ||
        Array.from(dataChannelsRef.current.values()).some((dc) => dc.readyState === 'open')
      const isWsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN
      if (!isDcOpen && !isWsOpen) {
        setActiveError({ key: 'dcError' })
        return
      }
      const timestamp = Date.now()
      const effTarget = selectedTargetIdRef.current || 'ALL'
      const targetPeer = effTarget !== 'ALL' ? remotePeersRef.current.find((p) => p.peerId === effTarget) : null
      const targetName = targetPeer ? targetPeer.deviceName : 'Semua Perangkat'

      if (mode === 'SECRET_BEAM') {
        const id = `sb-${timestamp}-${Math.random().toString(36).slice(2, 7)}`
        seenMessageIdsRef.current.add(id)
        sendDualPathMessage({
          type: 'SECRET_BEAM',
          id,
          payload: cleanText,
          timestamp,
          roomId: roomIdRef.current,
          senderPeerId: myPeerIdRef.current,
          senderName: localDeviceRef.current.deviceName,
          senderDeviceType: localDeviceRef.current.deviceType,
          targetPeerId: effTarget,
          targetName,
        }, effTarget)
        setChatMessages((prev) => [
          ...prev,
          {
            id,
            sender: 'SELF',
            text: cleanText,
            timestamp,
            type: 'SECRET_BEAM',
            isShredded: false,
            senderPeerId: myPeerIdRef.current,
            senderName: localDeviceRef.current.deviceName,
            senderDeviceType: localDeviceRef.current.deviceType,
            targetPeerId: effTarget,
            targetName,
          },
        ])
      } else {
        const id = `${timestamp}-${Math.random().toString(36).slice(2)}`
        seenMessageIdsRef.current.add(id)
        sendDualPathMessage({
          type: 'CHAT_MSG',
          id,
          text: cleanText,
          timestamp,
          roomId: roomIdRef.current,
          senderPeerId: myPeerIdRef.current,
          senderName: localDeviceRef.current.deviceName,
          senderDeviceType: localDeviceRef.current.deviceType,
          targetPeerId: effTarget,
          targetName,
        }, effTarget)
        setChatMessages((prev) => [
          ...prev,
          {
            id,
            sender: 'SELF',
            text: cleanText,
            timestamp,
            type: 'STANDARD',
            senderPeerId: myPeerIdRef.current,
            senderName: localDeviceRef.current.deviceName,
            senderDeviceType: localDeviceRef.current.deviceType,
            targetPeerId: effTarget,
            targetName,
          },
        ])
      }
    },
    [sendDualPathMessage]
  )

  const handleBeamClipboard = useCallback(async () => {
    const isDcOpen = (dcRef.current && dcRef.current.readyState === 'open') ||
      Array.from(dataChannelsRef.current.values()).some((dc) => dc.readyState === 'open')
    const isWsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN
    if (!isDcOpen && !isWsOpen) return
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clipText = await navigator.clipboard.readText()
        if (clipText && clipText.trim()) {
          const timestamp = Date.now()
          const id = `sb-${timestamp}-${Math.random().toString(36).slice(2, 7)}`
          seenMessageIdsRef.current.add(id)
          const effTarget = selectedTargetIdRef.current || 'ALL'
          const targetPeer = effTarget !== 'ALL' ? remotePeersRef.current.find((p) => p.peerId === effTarget) : null
          const targetName = targetPeer ? targetPeer.deviceName : 'Semua Perangkat'

          sendDualPathMessage({
            type: 'SECRET_BEAM',
            id,
            payload: clipText,
            timestamp,
            roomId: roomIdRef.current,
            senderPeerId: myPeerIdRef.current,
            senderName: localDeviceRef.current.deviceName,
            senderDeviceType: localDeviceRef.current.deviceType,
            targetPeerId: effTarget,
            targetName,
          }, effTarget)
          setChatMessages((prev) => [
            ...prev,
            {
              id,
              sender: 'SELF',
              text: clipText,
              timestamp,
              type: 'SECRET_BEAM',
              isShredded: false,
              senderPeerId: myPeerIdRef.current,
              senderName: localDeviceRef.current.deviceName,
              senderDeviceType: localDeviceRef.current.deviceType,
              targetPeerId: effTarget,
              targetName,
            },
          ])
          return
        }
      }
    } catch {
      // clipboard access blocked
    }
    setActiveError({ raw: t.modeB.chat.clipboardEmptyOrDenied })
  }, [t, sendDualPathMessage])

  const handleCopyAndShred = useCallback(async (id: string, text: string) => {
    await copyToClipboardSafe(text)
    sendDualPathMessage({ type: 'SECRET_SHREDDED', id, roomId: roomIdRef.current })
    setChatMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
    )
  }, [sendDualPathMessage])

  const handleShred = useCallback((id: string) => {
    sendDualPathMessage({ type: 'SECRET_SHREDDED', id, roomId: roomIdRef.current })
    setChatMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text: '', isShredded: true } : m))
    )
  }, [sendDualPathMessage])

  // ─────────────────────────────────────────────────────────────────────────
  //  Derived state
  // ─────────────────────────────────────────────────────────────────────────

  const isConnected = phase === 'CONNECTED'
  const isIdle = phase === 'IDLE' || phase === 'ERROR' || phase === 'DISCONNECTED'

  const bufferDisplay = useMemo(() => formatBytes(bufferUsage), [bufferUsage])
  const normalFiles = useMemo(() => fileQueue.filter((item) => !item.isBurnVault), [fileQueue])
  const vaultFiles = useMemo(() => fileQueue.filter((item) => item.isBurnVault), [fileQueue])
  const pausedCount = useMemo(() => fileQueue.filter((q) => q.status === 'PAUSED').length, [fileQueue])
  const [showPausedReminder, setShowPausedReminder] = useState(false)

  // ── 1-Minute Periodic Reminder for Deliberately Paused Transfers ──────────
  useEffect(() => {
    if (pausedCount === 0) return
    const interval = setInterval(() => {
      setShowPausedReminder(true)
    }, 60000)

    return () => clearInterval(interval)
  }, [pausedCount])

  useEffect(() => {
    if (!showPausedReminder) return
    const dismissTimer = setTimeout(() => {
      setShowPausedReminder(false)
    }, 8000)
    return () => clearTimeout(dismissTimer)
  }, [showPausedReminder])

  const handleResumeAllPaused = useCallback(() => {
    const paused = fileQueue.filter((q) => q.status === 'PAUSED')
    paused.forEach((item) => {
      handleResumeTransfer(item.fileId)
    })
    setShowPausedReminder(false)
  }, [fileQueue, handleResumeTransfer])

  // ─────────────────────────────────────────────────────────────────────────
  //  Render
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-dvh w-full flex flex-col justify-start lg:justify-center items-center p-2.5 sm:p-5 lg:p-8 pb-8 sm:pb-8 antialiased selection:bg-emerald-500 selection:text-white bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 font-sans">
      {/* ── 1-Minute Periodic Reminder for Deliberately Paused Transfers ── */}
      {isConnected && showPausedReminder && pausedCount > 0 && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-full max-w-md px-4 animate-mode-snap pointer-events-auto">
          <div className="bg-white/95 dark:bg-zinc-900/95 border border-amber-300 dark:border-amber-600/60 shadow-[0_12px_36px_rgba(245,158,11,0.22)] rounded-xl p-3 flex items-center justify-between gap-3 text-xs backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 flex items-center justify-center shrink-0">
                <Pause size={15} className="text-amber-600 dark:text-amber-400" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-zinc-900 dark:text-zinc-100 break-words">
                  {t.modeB.pausedReminder.title}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  {t.modeB.pausedReminder.desc.replace('{count}', String(pausedCount))}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleResumeAllPaused}
                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1 text-xs cursor-pointer shadow-xs active:scale-95 transition-all"
              >
                <Play size={12} className="fill-current" />
                <span>{t.modeB.pausedReminder.btnResumeAll}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPausedReminder(false)}
                className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={t.modeB.pausedReminder.btnDismiss}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Main Control Panel Container ──────────────────────────────── */}
      <div className="w-full max-w-5xl border border-zinc-200/90 dark:border-emerald-500/35 bg-white dark:bg-zinc-950 rounded-xl sm:rounded-2xl shadow-[0_12px_36px_-8px_rgba(0,0,0,0.18),0_2px_10px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.04)] sm:shadow-[0_22px_60px_-15px_rgba(0,0,0,0.22),0_4px_16px_rgba(0,0,0,0.08),0_0_1px_1px_rgba(0,0,0,0.05)] dark:shadow-[0_0_35px_-5px_rgba(16,185,129,0.22),0_0_15px_-2px_rgba(16,185,129,0.18),0_20px_50px_-15px_rgba(0,0,0,0.9)] sm:dark:shadow-[0_0_60px_-10px_rgba(16,185,129,0.25),0_0_20px_-3px_rgba(16,185,129,0.20),0_30px_70px_-20px_rgba(0,0,0,0.95)] flex flex-col min-w-0 overflow-hidden transition-[box-shadow,border-color] duration-300">

        {/* ── Top Header Bar (Desktop: md and up) ───────────────────────── */}
        <header className="hidden md:flex items-center justify-between px-6 py-3.5 bg-white/80 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 select-none min-w-0 w-full backdrop-blur-sm">
          {/* Kiri: Brand & Status Titik */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-xs">
              <Shield size={16} strokeWidth={1.75} />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base sm:text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                {t.header.title}
              </span>
              <span className="text-xs text-zinc-400 font-mono font-medium shrink-0">{t.header.version}</span>
            </div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800/80 text-xs">
              <span className={`w-2 h-2 rounded-full ${signalingOnline ? 'bg-emerald-500' : 'bg-red-500'} shrink-0`} />
              <span className={`text-xs font-medium ${signalingOnline ? 'text-zinc-700 dark:text-zinc-200' : 'text-red-600 dark:text-red-400'}`}>
                {signalingOnline ? t.header.activeMesh : t.header.signalingOffline}
              </span>
            </div>
          </div>

          {/* Kanan: Pill Kode Ruangan, Identitas Perangkat, Tombol Tema, dan Bahasa */}
          <div className="flex items-center gap-2 text-xs shrink-0">
            {/* Pill Identitas Perangkat Lokal */}
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs shadow-xs min-h-[36px]">
              {localDevice.deviceType === 'mobile' ? (
                <Smartphone size={13} className="text-emerald-500 shrink-0" />
              ) : (
                <Laptop size={13} className="text-emerald-500 shrink-0" />
              )}
              <span className="font-mono text-xs truncate max-w-[130px] font-medium">{localDevice.deviceName}</span>
              <button
                type="button"
                onClick={() => {
                  setRenameInput(window.localStorage?.getItem('zer0pass_custom_device_name') || '')
                  setIsRenameModalOpen(true)
                }}
                className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded cursor-pointer transition-colors"
                title={t.modeB.nodeRadar.editNameTooltip || 'Ubah Nama Perangkat'}
                aria-label={t.modeB.nodeRadar.editNameTooltip || 'Ubah Nama Perangkat'}
              >
                <Pencil size={12} />
              </button>
            </div>

            {/* Pill Kode Ruangan & Keluar — Hanya Tampil Saat Sudah Terhubung ke Ruangan (Mode B / isConnected) */}
            {isConnected && roomId && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs shadow-xs min-h-[36px]">
                <span className="font-mono tabular-nums font-semibold tracking-wide text-emerald-600 dark:text-emerald-400">{roomId}</span>
                <button
                  type="button"
                  onClick={handleCopyPin}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded-md cursor-pointer transition-colors"
                  title={t.modeA.clickToCopyPin}
                >
                  {copiedPin ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} strokeWidth={1.75} />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsQrModalOpen(true)}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded-md cursor-pointer transition-colors"
                  title={t.modeA.btnQr}
                  aria-label={t.modeA.btnQr}
                >
                  <QrCode size={14} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={requestDisconnect}
                  className="w-7 h-7 flex items-center justify-center text-red-500 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer transition-colors"
                  title={t.modeB.btnDisconnect}
                  aria-label={t.modeB.btnDisconnect}
                >
                  <LogOut size={13} strokeWidth={1.75} />
                </button>
              </div>
            )}

            {/* Tombol Pengubah Tema */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="min-h-[36px] min-w-[36px] h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center cursor-pointer shadow-xs active:scale-95"
              title={t.header.themeToggleTitle}
              aria-label={t.header.themeToggleTitle}
            >
              {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
            </button>

            {/* Tombol Pengubah Bahasa */}
            <button
              type="button"
              onClick={() => toggleLang(lang === 'EN' ? 'ID' : 'EN')}
              className="min-h-[36px] px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-mono text-xs font-semibold transition-colors cursor-pointer shadow-xs active:scale-95"
              title="Switch language"
            >
              {lang}
            </button>
          </div>
        </header>

        {/* ── Top Header Bar (Mobile: < md) — 2-Tier Ergonomic Industrial Architecture ── */}
        <header className="md:hidden flex flex-col select-none min-w-0 w-full backdrop-blur-sm border-b border-zinc-200 dark:border-zinc-800">
          {/* Baris 1: Brand di Kiri, Light/Dark Mode + Bahasa + Tombol Keluar di Kanan (Selalu Terlihat) */}
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-white/90 dark:bg-zinc-900/80 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-2xs">
                <Shield size={14} strokeWidth={1.75} />
              </div>
              <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                {t.header.title}
              </span>
              <span className={`w-2 h-2 rounded-full ${signalingOnline ? 'bg-emerald-500' : 'bg-red-500'} shrink-0 ml-0.5`} />
            </div>

            {/* Kontrol Utama: Tema, Bahasa & Tombol Keluar */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Tombol Light / Dark Mode — Selalu Muncul di Ruangan Maupun Lobby */}
              <button
                type="button"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="w-8.5 h-8.5 min-w-[34px] min-h-[34px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors flex items-center justify-center cursor-pointer shadow-2xs active:scale-95"
                title={t.header.themeToggleTitle}
                aria-label={t.header.themeToggleTitle}
              >
                {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
              </button>

              {/* Tombol Bahasa */}
              <button
                type="button"
                onClick={() => toggleLang(lang === 'EN' ? 'ID' : 'EN')}
                className="h-8.5 min-h-[34px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 font-mono text-xs font-semibold transition-colors cursor-pointer shadow-2xs active:scale-95"
                title="Switch language"
              >
                {lang}
              </button>

              {/* Tombol Keluar Cepat (Hanya muncul saat sudah berada di dalam ruangan / isConnected) */}
              {isConnected && roomId && (
                <button
                  type="button"
                  onClick={requestDisconnect}
                  className="w-8.5 h-8.5 min-w-[34px] min-h-[34px] rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white transition-colors flex items-center justify-center cursor-pointer shadow-2xs active:scale-95"
                  title={t.modeB.btnDisconnect}
                  aria-label={t.modeB.btnDisconnect}
                >
                  <LogOut size={14} strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>

          {/* Baris 2: Konteks Sesi (Nama Perangkat di Kiri, Kode Ruangan / Status di Kanan) */}
          <div className="flex items-center justify-between px-3.5 py-1.5 border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-950/50 text-xs min-w-0">
            {/* Identitas Perangkat Lokal */}
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 font-medium shrink-0 shadow-2xs">
              {localDevice.deviceType === 'mobile' ? (
                <Smartphone size={12} className="text-emerald-500 shrink-0" />
              ) : (
                <Laptop size={12} className="text-emerald-500 shrink-0" />
              )}
              <span className="font-mono text-[11px] truncate max-w-[125px]">{localDevice.deviceName}</span>
              <button
                type="button"
                onClick={() => {
                  setRenameInput(window.localStorage?.getItem('zer0pass_custom_device_name') || '')
                  setIsRenameModalOpen(true)
                }}
                className="p-0.5 text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                title={t.modeB.nodeRadar.editNameTooltip || 'Ubah Nama Perangkat'}
                aria-label={t.modeB.nodeRadar.editNameTooltip || 'Ubah Nama Perangkat'}
              >
                <Pencil size={11} />
              </button>
            </div>

            {/* Kode Ruangan (dengan Copy & QR) hanya saat sudah berada di dalam ruangan / isConnected */}
            {isConnected && roomId ? (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs shadow-2xs shrink-0">
                <span className="font-mono tabular-nums font-semibold tracking-wide text-emerald-600 dark:text-emerald-400">{roomId}</span>
                <button
                  type="button"
                  onClick={handleCopyPin}
                  className="p-1 text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                  title={t.modeA.clickToCopyPin}
                >
                  {copiedPin ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} strokeWidth={1.75} />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsQrModalOpen(true)}
                  className="p-1 text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                  title={t.modeA.btnQr}
                  aria-label={t.modeA.btnQr}
                >
                  <QrCode size={13} strokeWidth={1.75} />
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 leading-snug">
                {signalingOnline ? t.header.activeMesh : t.header.signalingOffline}
              </span>
            )}
          </div>
        </header>

        {/* ── Error Banner ───────────────────────────────────────────── */}
        {errorMsg && (
          <div className="border-b border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 px-4 py-3 flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400 text-xs min-w-0">
              <AlertTriangle size={15} className="shrink-0" />
              <span className="break-words min-w-0">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveError(null)}
              className="text-red-500 hover:text-red-700 dark:hover:text-red-300 cursor-pointer p-1 transition-colors shrink-0"
              aria-label={t.errors.closeErrorBannerAria}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* ── Offline Warning ────────────────────────────────────────── */}
        {!signalingOnline && (
          <div className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/50 px-4 py-2.5 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 min-w-0">
            <Loader2 size={13} className="animate-spin text-zinc-500 shrink-0" />
            <span className="break-words min-w-0">{t.offlineBanner.waiting.replace('{url}', SIGNALING_URL)}</span>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════
            MODE A: Handshake & Pairing View (Lobby)
        ══════════════════════════════════════════════════════════════ */}
        {!isConnected && (
          <main className="animate-mode-snap min-w-0 w-full">
            {/* Mobile-Only Segmented Switcher (< md) */}
            <div className="md:hidden p-3 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200 dark:border-zinc-700/60">
                <button
                  type="button"
                  onClick={() => setUserSelectedLobbyTab('SEND')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    mobileLobbyTab === 'SEND'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <ArrowUpRight size={14} className="text-emerald-500" />
                  <span>{t.modeA.transmitterTitle}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUserSelectedLobbyTab('RECEIVE')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    mobileLobbyTab === 'RECEIVE'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <ArrowDownLeft size={14} className="text-zinc-400" />
                  <span>{t.modeA.receiverTitle}</span>
                </button>
              </div>
            </div>

            {/* Grid Container: On Mobile shows active tab; On Desktop (md+) shows 2-col side-by-side */}
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-zinc-200 dark:divide-zinc-800 min-w-0 w-full">
              {/* Kolom Kiri: Kirim File (Transmitter) */}
              <section className={`${mobileLobbyTab === 'SEND' ? 'flex' : 'hidden md:flex'} p-4 sm:p-6 flex-col justify-between bg-white dark:bg-zinc-950/60 min-w-0`}>
                <div className="min-w-0 space-y-3">
                  <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3 gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 break-words flex items-center gap-2">
                        <ArrowUpRight size={17} strokeWidth={2} className="text-emerald-500" />
                        <span>{t.modeA.transmitterTitle}</span>
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">{t.modeA.transmitterSubtitle}</div>
                    </div>
                  </div>

                  {/* High-Tech Spec Badges with Interactive Tooltip Popovers (Hover & Tap) */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                    {/* Badge 1: E2E Encryption */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('E2E')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'E2E' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'E2E' ? null : 'E2E'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'E2E'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'E2E'}
                      >
                        <ShieldCheck size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.e2eTitle}</span>
                      </button>

                      {activeTooltipBadge === 'E2E' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 left-0 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.e2eTitle}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.e2eTag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.e2eDesc}
                          </p>
                          <div className="absolute -top-1 left-5 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>

                    {/* Badge 2: WebRTC Direct */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('WEBRTC')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'WEBRTC' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'WEBRTC' ? null : 'WEBRTC'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'WEBRTC'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'WEBRTC'}
                      >
                        <Zap size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.webrtcTitle}</span>
                      </button>

                      {activeTooltipBadge === 'WEBRTC' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Zap size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.webrtcTitle}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.webrtcTag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.webrtcDesc}
                          </p>
                          <div className="absolute -top-1 left-6 sm:left-1/2 sm:-translate-x-1/2 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>

                    {/* Badge 3: 0% Cloud */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('ZERO_CLOUD')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'ZERO_CLOUD' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'ZERO_CLOUD' ? null : 'ZERO_CLOUD'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'ZERO_CLOUD'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'ZERO_CLOUD'}
                      >
                        <Flame size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.zeroCloudTitle}</span>
                      </button>

                      {activeTooltipBadge === 'ZERO_CLOUD' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 right-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Flame size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.zeroCloudTitle}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.zeroCloudTag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.zeroCloudDesc}
                          </p>
                          <div className="absolute -top-1 right-6 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-5 min-w-0">
                  {isIdle || role !== 'TRANSMITTER' ? (
                    <ActionButton
                      label={t.modeA.btnInitRoom}
                      icon={Cpu}
                      variant="primary"
                      disabled={!signalingOnline}
                      onClick={handleInitializeRoom}
                      className="w-full h-12 text-sm font-semibold min-w-0"
                    />
                ) : (
                  <div className="border border-emerald-300/80 dark:border-emerald-500/40 bg-emerald-50/40 dark:bg-zinc-900/90 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-[0_4px_20px_-2px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_0_28px_-4px_rgba(16,185,129,0.22)] min-w-0">
                    <div className="flex items-center justify-between text-xs gap-2 min-w-0">
                      <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-medium break-words leading-snug">
                        {phase === 'WAITING' ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                            <span>{t.modeA.awaitingPeer}</span>
                          </>
                        ) : (
                          <>
                            <Loader2 size={13} className="animate-spin shrink-0" />
                            <span>{t.modeA.handshakeProgress}</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={requestDisconnect}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 transition-colors cursor-pointer shrink-0"
                        title={t.modeA.terminateSession}
                        aria-label={t.modeA.terminateSession}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    {/* Room Code Card */}
                    <div
                      onClick={handleCopyPin}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleCopyPin() }}
                      className="group cursor-pointer bg-white border border-zinc-200/90 hover:border-emerald-500 dark:bg-zinc-950 dark:border-zinc-800 dark:hover:border-emerald-500/70 p-4 rounded-xl transition-all flex flex-col items-center justify-center text-center shadow-[0_2px_10px_rgba(0,0,0,0.05)] dark:shadow-[0_0_18px_-3px_rgba(16,185,129,0.2)] hover:shadow-md min-w-0"
                      title={t.modeA.clickToCopyPin}
                    >
                      <div className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider mb-1 font-medium">
                        {t.modeA.sessionToken}
                      </div>
                      <div className="text-3xl sm:text-4xl font-bold text-emerald-600 dark:text-emerald-400 tracking-widest font-mono tabular-nums select-all py-1">
                        {roomId || '••••••'}
                      </div>
                      <div className="mt-1 text-xs flex items-center justify-center gap-1.5 text-zinc-500 dark:text-zinc-400">
                        {copiedPin ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <Check size={13} /> {t.modeA.pinCopied}
                          </span>
                        ) : (
                          <span className="group-hover:text-emerald-600 dark:group-hover:text-emerald-400 flex items-center gap-1">
                            <Copy size={13} strokeWidth={1.75} /> {t.modeA.clickablePinHint}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Copy Link & QR Buttons */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs dark:shadow-[0_2px_6px_rgba(0,0,0,0.3)] hover:shadow-sm min-w-0 active:scale-95"
                      >
                        {copiedLink ? (
                          <>
                            <Check size={14} className="text-emerald-500 shrink-0" />
                            <span>{t.modeA.linkCopied}</span>
                          </>
                        ) : (
                          <>
                            <Link size={14} strokeWidth={1.75} className="shrink-0" />
                            <span>{t.modeA.btnCopyLink}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsQrModalOpen(true)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-all cursor-pointer flex items-center justify-center gap-2 shadow-xs dark:shadow-[0_2px_6px_rgba(0,0,0,0.3)] hover:shadow-sm min-w-0 active:scale-95"
                        title={t.modeA.openQrModal}
                        aria-label={t.modeA.openQrModal}
                      >
                        <QrCode size={14} strokeWidth={1.75} className="shrink-0" />
                        <span>{t.modeA.btnQr}</span>
                      </button>
                    </div>

                    <div className="text-xs text-zinc-400 flex items-center justify-between gap-2 min-w-0 pt-1">
                      <span className="break-words leading-snug">{t.modeA.transmissionReady}</span>
                      <button
                        type="button"
                        onClick={handleInitializeRoom}
                        className="text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1 cursor-pointer transition-colors shrink-0 text-xs font-medium"
                      >
                        <RefreshCw size={12} strokeWidth={1.75} />
                        <span>{t.modeA.btnNewToken}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Kolom Kanan: Terima File (Receiver) */}
            <section className={`${mobileLobbyTab === 'RECEIVE' ? 'flex' : 'hidden md:flex'} p-4 sm:p-6 flex-col justify-between bg-white dark:bg-zinc-950/60 min-w-0`}>
              <div className="min-w-0">
                <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3 mb-5 gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words flex items-center gap-1.5">
                      <ArrowDownLeft size={16} strokeWidth={1.75} className="text-zinc-500 dark:text-zinc-400" />
                      <span>{t.modeA.receiverTitle}</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">{t.modeA.receiverSubtitle}</div>
                  </div>
                </div>

                {/* Deep-Link Detected Banner */}
                {isDeepLinkReady && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 font-medium mb-4 flex items-center gap-2.5 animate-pulse min-w-0">
                    <Zap size={15} strokeWidth={1.75} className="text-emerald-600 shrink-0" />
                    <span className="break-words min-w-0">{t.modeA.linkDetectedBanner}</span>
                  </div>
                )}

                  {/* High-Tech Spec Badges with Interactive Tooltip Popovers (Hover & Tap) */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                    {/* Badge 4: Direct Mesh */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('DIRECT_MESH')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'DIRECT_MESH' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'DIRECT_MESH' ? null : 'DIRECT_MESH'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'DIRECT_MESH'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'DIRECT_MESH'}
                      >
                        <Network size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.directMeshTitle}</span>
                      </button>

                      {activeTooltipBadge === 'DIRECT_MESH' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 left-0 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Network size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.directMeshTitle}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.directMeshTag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.directMeshDesc}
                          </p>
                          <div className="absolute -top-1 left-5 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>

                    {/* Badge 5: Auto-Resume */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('AUTO_RESUME')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'AUTO_RESUME' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'AUTO_RESUME' ? null : 'AUTO_RESUME'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'AUTO_RESUME'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'AUTO_RESUME'}
                      >
                        <RotateCcw size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.autoResumeTitle}</span>
                      </button>

                      {activeTooltipBadge === 'AUTO_RESUME' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <RotateCcw size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.autoResumeTitle}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.autoResumeTag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.autoResumeDesc}
                          </p>
                          <div className="absolute -top-1 left-6 sm:left-1/2 sm:-translate-x-1/2 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>

                    {/* Badge 6: CRC32 Verified */}
                    <div
                      className="relative inline-block"
                      onMouseEnter={() => setActiveTooltipBadge('CRC32')}
                      onMouseLeave={() => setActiveTooltipBadge((prev) => (prev === 'CRC32' ? null : prev))}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTooltipBadge((prev) => (prev === 'CRC32' ? null : 'CRC32'))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer select-none border ${
                          activeTooltipBadge === 'CRC32'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/40 dark:hover:border-emerald-500/40'
                        }`}
                        aria-expanded={activeTooltipBadge === 'CRC32'}
                      >
                        <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
                        <span>{t.modeA.techBadges.crc32Title}</span>
                      </button>

                      {activeTooltipBadge === 'CRC32' && (
                        <div
                          role="tooltip"
                          className="absolute z-40 right-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] p-3 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-zinc-700/80 shadow-[0_12px_32px_-4px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_0_25px_-5px_rgba(16,185,129,0.2),0_15px_35px_rgba(0,0,0,0.7)] animate-mode-snap font-sans"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">{t.modeA.techBadges.crc32Title}</span>
                            </div>
                            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60 shrink-0">
                              {t.modeA.techBadges.crc32Tag}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300 font-normal">
                            {t.modeA.techBadges.crc32Desc}
                          </p>
                          <div className="absolute -top-1 right-6 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 w-2 h-2 bg-white dark:bg-zinc-900 border-l border-t border-zinc-200/90 dark:border-zinc-700/80 rotate-45" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-5 min-w-0">
                  {isIdle && !(role === 'TRANSMITTER' && Boolean(roomId)) ? (
                    <form onSubmit={handleEstablishLink} className="space-y-3 min-w-0">
                      <div>
                        <label htmlFor="inbound-token-input" className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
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
                        className={`w-full h-12 text-sm font-semibold min-w-0 ${isDeepLinkReady ? 'ring-2 ring-emerald-500/50 shadow-md shadow-emerald-500/20' : ''}`}
                      />
                    </form>
                  ) : (role === 'TRANSMITTER' && Boolean(roomId)) || phase === 'WAITING' ? (
                    <div className="space-y-3 min-w-0 opacity-50 pointer-events-none select-none">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label htmlFor="inbound-token-input" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                            {t.modeA.inputTokenLabel}
                          </label>
                          <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60">
                            Host Aktif • {roomId || 'ZP-XXXX'}
                          </span>
                        </div>
                        <TokenInput
                          id="inbound-token-input"
                          value=""
                          onChange={() => {}}
                          placeholder={roomId || 'ZP-XXXX'}
                          prefixIcon={Terminal}
                          disabled={true}
                          ariaLabel={t.modeA.inputTokenAria}
                        />
                      </div>
                      <ActionButton
                        label={t.modeA.btnEstablishLink}
                        icon={ArrowRight}
                        variant="secondary"
                        disabled={true}
                        type="button"
                        className="w-full h-12 text-sm font-semibold min-w-0"
                      />
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/80 text-xs text-amber-800 dark:text-amber-300 leading-snug">
                        {t.modeA.hostingActiveNotice.replace('{roomId}', roomId || '')}
                      </div>
                    </div>
                  ) : (
                  <div className="border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/90 rounded-lg p-4 flex items-center justify-between gap-3 text-xs text-zinc-600 dark:text-zinc-400 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Loader2 size={15} className="animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="break-words leading-snug">{t.modeA.negotiatingHandshake} <span className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums font-semibold">{roomId}</span></span>
                    </div>
                    <button
                      type="button"
                      onClick={requestDisconnect}
                      className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 transition-colors cursor-pointer shrink-0"
                      title={t.modeA.abortHandshake}
                      aria-label={t.modeA.abortHandshake}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        </main>
      )}

        {/* ══════════════════════════════════════════════════════════════
            MODE B: Active Tactical Workspace (CONNECTED)
        ══════════════════════════════════════════════════════════════ */}
        {isConnected && (
          <main className="flex flex-col animate-mode-snap min-w-0 w-full">
            {/* ── Node Radar (Target Perangkat) Panel ── */}
            <div className="px-4 py-3 bg-white dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center shrink-0">
                  <Radar className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      {t.modeB.nodeRadar.title}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                      {remotePeers.length === 0
                        ? t.modeB.nodeRadar.standbyWaiting
                        : `${remotePeers.length} Rekan Terhubung`}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug">
                    {selectedTargetId === 'ALL'
                      ? t.modeB.nodeRadar.broadcastHint
                      : t.modeB.nodeRadar.targetedHint.replace('{name}', remotePeers.find((p) => p.peerId === selectedTargetId)?.deviceName || 'Device')}
                  </div>
                </div>
              </div>

              {/* Node Selection Pills */}
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 min-w-0"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                {remotePeers.length === 0 ? (
                  <div className="h-8 px-2.5 sm:px-3 rounded-lg text-xs inline-flex items-center gap-2 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 shrink-0 shadow-xs">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    <span className="text-[11px] font-medium whitespace-nowrap">
                      {t.modeB.nodeRadar.standbyWaiting}
                    </span>
                    <div className="flex items-center gap-1 ml-0.5 border-l border-zinc-200 dark:border-zinc-700 pl-1.5 sm:pl-2">
                      <button
                        type="button"
                        onClick={() => setIsQrModalOpen(true)}
                        className="h-6 px-1.5 sm:px-2 rounded-md text-[10px] font-medium font-mono inline-flex items-center gap-1 bg-white dark:bg-zinc-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-zinc-700 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 border border-zinc-200 dark:border-zinc-700 cursor-pointer transition-colors shadow-2xs"
                        title={t.modeA.btnQr}
                      >
                        <QrCode className="w-3 h-3" />
                        <span className="hidden xs:inline">{t.modeB.nodeRadar.btnShowQr}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="h-6 px-1.5 sm:px-2 rounded-md text-[10px] font-medium font-mono inline-flex items-center gap-1 bg-white dark:bg-zinc-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-zinc-700 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 border border-zinc-200 dark:border-zinc-700 cursor-pointer transition-colors shadow-2xs"
                        title={t.modeA.clickToCopyPin}
                      >
                        {copiedLink ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span className="hidden xs:inline">{copiedLink ? t.modeB.nodeRadar.copied : t.modeB.nodeRadar.btnCopyLink}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Tombol Broadcast (Semua Perangkat) */}
                    <button
                      type="button"
                      onClick={() => setSelectedTargetId('ALL')}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                        selectedTargetId === 'ALL'
                          ? 'bg-zinc-900 text-white border border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100 shadow-xs font-semibold'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/80'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>{t.modeB.nodeRadar.allDevices}</span>
                      <span className="text-[10px] font-mono tabular-nums opacity-80">({remotePeers.length})</span>
                      {selectedTargetId === 'ALL' && <Crosshair className="w-3 h-3 text-emerald-400 dark:text-emerald-600 ml-0.5" />}
                    </button>

                    {/* Mapping Daftar remotePeers */}
                    {remotePeers.map((peer) => {
                      const isSelected = selectedTargetId === peer.peerId
                      return (
                        <button
                          key={peer.peerId}
                          type="button"
                          onClick={() => setSelectedTargetId(peer.peerId)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-zinc-900 text-white border border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100 shadow-xs font-semibold'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/80'
                          }`}
                        >
                          {peer.deviceType === 'mobile' ? (
                            <Smartphone className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-400 dark:text-emerald-600' : 'text-emerald-600 dark:text-emerald-400'}`} />
                          ) : (
                            <Laptop className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-400 dark:text-emerald-600' : 'text-emerald-600 dark:text-emerald-400'}`} />
                          )}
                          <span className="truncate max-w-[120px] font-mono">{peer.deviceName}</span>
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              peer.connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                            }`}
                            title={peer.connected ? t.modeB.nodeRadar.statusReady : t.modeB.nodeRadar.statusConnecting}
                          />
                          {isSelected && <Crosshair className="w-3 h-3 text-emerald-400 dark:text-emerald-600 ml-0.5" />}
                        </button>
                      )
                    })}
                  </>
                )}
              </div>
            </div>

            {/* Standby Alert Notice when user attempts actions without peers */}
            {standbyNotice && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between gap-2 animate-mode-snap">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="break-words leading-snug">{standbyNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStandbyNotice(null)}
                  className="text-amber-500 hover:text-amber-700 dark:hover:text-amber-200 p-0.5 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* ── Network Interruption Alert with Self-Healing Force Reconnect ── */}
            {isNetworkInterrupted && (
              <div className="mx-4 mt-3 p-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2.5 animate-pulse min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <WifiOff size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xs font-medium text-amber-800 dark:text-amber-300 leading-snug">
                    {t.modeB.networkInterrupted}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                    {t.modeB.reconnectingMesh}
                  </span>
                  <button
                    type="button"
                    onClick={() => ensureHealthyPeerChannel()}
                    className="min-h-[32px] px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.modeB.btnForceReconnect ?? 'Sambung Paksa'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* ── Segmented Tab Navigation Bar (Linear / Vercel Aesthetic) ── */}
            <div className="p-3 sm:p-4 bg-zinc-50/80 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/80 shadow-xs">
                {/* Tab 1: Quick Drop */}
                <button
                  type="button"
                  onClick={() => switchTab('DROP')}
                  className={`relative min-h-[44px] py-2 px-3 rounded-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer ${
                    activeWorkspaceTab === 'DROP'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs font-semibold'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium'
                  }`}
                >
                  <FolderUp size={16} strokeWidth={1.75} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="text-left min-w-0">
                    <div className="text-xs sm:text-sm font-semibold whitespace-nowrap leading-tight">{t.modeB.tabs.quickDrop}</div>
                    <div className="hidden sm:block text-[11px] text-zinc-400 font-normal leading-snug mt-0.5">{t.modeB.tabs.quickDropSubtitle}</div>
                  </div>
                  {unreadDropCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-500 text-white font-mono tabular-nums font-semibold text-[11px] flex items-center justify-center shadow-xs ml-auto">
                      {unreadDropCount}
                    </span>
                  )}
                </button>

                {/* Tab 2: Stealth Vault */}
                <button
                  type="button"
                  onClick={() => switchTab('VAULT')}
                  className={`relative min-h-[44px] py-2 px-3 rounded-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer ${
                    activeWorkspaceTab === 'VAULT'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs font-semibold'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium'
                  }`}
                >
                  <Lock size={16} strokeWidth={1.75} className="text-amber-500 shrink-0" />
                  <div className="text-left min-w-0">
                    <div className="text-xs sm:text-sm font-semibold whitespace-nowrap leading-tight">{t.modeB.tabs.stealthVault}</div>
                    <div className="hidden sm:block text-[11px] text-zinc-400 font-normal leading-snug mt-0.5">{t.modeB.tabs.stealthVaultSubtitle}</div>
                  </div>
                  {unreadVaultCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white font-mono tabular-nums font-semibold text-[11px] flex items-center justify-center shadow-xs ml-auto">
                      {unreadVaultCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* ── EXPLICIT CONDITIONAL TABS: QUICK DROP vs STEALTH VAULT ── */}
            {activeWorkspaceTab === 'DROP' ? (
              <div className="p-3.5 sm:p-6 lg:p-7 flex flex-col gap-4 bg-white dark:bg-zinc-950/60 min-w-0">
                {/* Telemetry Metrics Bar (Only visible when active payloads exist) */}
                {normalFiles.length > 0 && <PayloadMetricsBar fileQueue={normalFiles} t={t.modeB.metrics} />}

                {/* Bundling Progress Banner */}
                {isBundlingFolder && (
                  <div className="border border-cyan-300 dark:border-cyan-700 bg-cyan-50 dark:bg-cyan-950/30 p-3 rounded-xl flex items-center justify-between gap-2.5 animate-pulse min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderArchive size={15} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
                      <span className="text-xs font-medium text-cyan-800 dark:text-cyan-300 leading-snug">
                        {t.modeB.bundlingFolder}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-medium text-cyan-600 dark:text-cyan-400 shrink-0">
                      {bundlingCount} FILES
                    </span>
                  </div>
                )}

                {/* Adaptive Dropzone: Spacious when queue is empty, Compact Action Bar when queue has items */}
                {normalFiles.length === 0 ? (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={t.modeB.dropzone.ariaLabel}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDrop(e, false)}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click() }}
                    className="border-2 border-dashed border-zinc-200 dark:border-zinc-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/60 rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center gap-3 text-center cursor-pointer min-w-0 transition-colors bg-zinc-50/50 dark:bg-zinc-900/30 group shadow-xs"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors shadow-xs">
                      <Upload size={24} strokeWidth={1.75} />
                    </div>
                    <div>
                      <div className="text-base sm:text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        {t.modeB.tabs.dropzoneTitle}
                      </div>
                      <div className="text-xs sm:text-sm max-w-md mx-auto mt-1 text-zinc-500 dark:text-zinc-400">
                        {t.modeB.tabs.dropzoneSubtitle}
                      </div>
                    </div>

                    {/* Dual Action Proportional Buttons */}
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-3 mt-4 w-full max-w-xs sm:max-w-none" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full sm:w-auto min-w-[140px] min-h-[42px] px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer transition-all active:scale-95"
                      >
                        <FileUp size={16} strokeWidth={1.75} />
                        <span>{t.modeB.tabs.btnSelectFiles}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="w-full sm:w-auto min-w-[140px] min-h-[42px] px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 shadow-xs cursor-pointer transition-all active:scale-95"
                      >
                        <FolderUp size={16} strokeWidth={1.75} />
                        <span>{t.modeB.tabs.btnSelectFolder}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={t.modeB.dropzone.ariaLabel}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDrop(e, false)}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click() }}
                    className="px-4 py-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-emerald-500/60 dark:hover:border-emerald-500/60 bg-zinc-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors shadow-2xs group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Upload size={16} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-words">
                          {t.modeB.tabs.dropzoneTitle}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug">
                          {t.modeB.tabs.dropzoneSubtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer transition-all active:scale-95"
                      >
                        <FileUp size={14} strokeWidth={1.75} />
                        <span>{t.modeB.tabs.btnSelectFiles}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 shadow-xs cursor-pointer transition-all active:scale-95"
                      >
                        <FolderUp size={14} strokeWidth={1.75} />
                        <span>{t.modeB.tabs.btnSelectFolder}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Queue Header with Clear Queue Button */}
                {normalFiles.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                      {t.modeB.tabs.emptyDropTitle} ({normalFiles.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setClearQueueModalType('NORMAL')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-zinc-200 dark:border-zinc-700/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition-all cursor-pointer active:scale-95"
                    >
                      <Trash2 size={12} />
                      <span>{t.modeB.clearQueueModal.btnClearQueue ?? 'Bersihkan'}</span>
                    </button>
                  </div>
                )}

                {/* Filtered Normal File Queue */}
                <div
                  className="industrial-scrollbar flex-1 space-y-2.5 min-h-[140px] max-h-[500px] overflow-y-auto min-w-0"
                  style={{ WebkitOverflowScrolling: 'touch' }}
                >
                  {normalFiles.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center py-10 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50/50 dark:bg-zinc-900/30">
                      <FileX2 size={24} strokeWidth={1.5} className="text-zinc-400 dark:text-zinc-500 mb-2" />
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{t.modeB.tabs.emptyDropTitle}</span>
                      <span className="text-xs text-zinc-400 dark:text-zinc-500 mt-0.5">{t.modeB.tabs.emptyDropSubtitle}</span>
                    </div>
                  ) : (
                    normalFiles.map((item) => (
                      <FileQueueRow
                        key={item.fileId}
                        id={item.fileId}
                        fileName={item.fileName}
                        fileSize={item.fileSize}
                        progress={item.progress}
                        status={item.status}
                        direction={item.direction}
                        crc32={item.crc32}
                        expectedCrc32={item.expectedCrc32}
                        receivedBytes={item.receivedBytes}
                        totalBytes={item.totalBytes}
                        quarantineReason={item.quarantineReason}
                        isForceSaved={item.isForceSaved}
                        isDiscarded={item.isDiscarded}
                        isFolderBundle={item.isFolderBundle}
                        bundleFileCount={item.bundleFileCount}
                        isResumed={item.isResumed}
                        resumedFromOffset={item.resumedFromOffset}
                        isBurnVault={false}
                        peerLabel={item.peerLabel}
                        onAllowSave={() => handleAllowSave(item.fileId)}
                        onDiscard={() => handleDiscard(item.fileId)}
                        onForceSave={() => handleForceSave(item.fileId)}
                        onRetry={() => handleRetryTransfer(item.fileId)}
                        onPause={() => handlePauseTransfer(item.fileId)}
                        onResume={() => handleResumeTransfer(item.fileId)}
                        onRemove={() => handleRemoveQueueItem(item.fileId)}
                        t={t.modeB.queue}
                        techDetailsT={t.modeB.techDetails}
                      />
                    ))
                  )}
                  <div ref={fileQueueEndRef} />
                </div>
              </div>
            ) : (
              /* ── TAB 2: STEALTH VAULT & INSTANT TEXT (100% PARITY ON MOBILE & DESKTOP) ── */
              <div className="p-3.5 sm:p-6 lg:p-7 bg-white dark:bg-zinc-950/60 min-w-0">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch min-w-0">
                  {/* ── Kolom Kiri (lg:col-span-6): Burn-After-Read Vault ── */}
                  <section className="flex lg:col-span-6 flex-col gap-4 min-w-0">
                  <div className="flex items-center justify-between border-b border-amber-200 dark:border-amber-800/60 pb-3 flex-wrap gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 break-words flex items-center gap-1.5">
                        <Flame size={14} strokeWidth={1.75} className="text-amber-500" />
                        <span>{t.modeB.tabs.vaultDropTitle}</span>
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words leading-snug">
                        {t.modeB.tabs.vaultDropSubtitle}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                      RAM ONLY
                    </span>
                  </div>

                  {/* Dropzone Khusus Burn Vault */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={t.modeB.tabs.vaultDropTitle}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDrop(e, true)}
                    onClick={() => vaultFileInputRef.current?.click()}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') vaultFileInputRef.current?.click() }}
                    className="border-2 border-dashed border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20 hover:border-amber-400 dark:hover:border-amber-600 rounded-xl p-5 sm:p-6 flex flex-col items-center justify-center gap-3 text-center cursor-pointer min-w-0 transition-colors group shadow-xs"
                  >
                    <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-xs">
                      <Flame size={24} strokeWidth={1.75} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                        {t.modeB.tabs.vaultDropTitle}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mt-1">
                        {t.modeB.tabs.vaultDropSubtitle}
                      </div>
                    </div>

                    {/* TTL Selector: 15s | 30s | 60s | 180s in 4-button grid */}
                    <div
                      className="grid grid-cols-4 gap-1.5 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs mt-1 w-full max-w-[280px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {[15, 30, 60, 180].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setBurnVaultDuration(sec)}
                          className={`min-h-[32px] px-2 py-1 rounded-md text-xs font-mono tabular-nums font-medium cursor-pointer transition-all flex items-center justify-center ${
                            burnVaultDuration === sec
                              ? 'bg-amber-500 text-white shadow-xs'
                              : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>

                    {/* Tombol Pilih Berkas Brankas */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        vaultFileInputRef.current?.click()
                      }}
                      className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-500 text-white shadow-xs cursor-pointer transition-all active:scale-95 mt-1"
                    >
                      <FileUp size={16} strokeWidth={1.75} />
                      <span>{t.modeB.tabs.btnSelectFiles}</span>
                    </button>
                  </div>

                  {/* Queue Header with Clear Queue Button */}
                  {vaultFiles.length > 0 && (
                    <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {t.modeB.tabs.vaultDropTitle} ({vaultFiles.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setClearQueueModalType('VAULT')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-amber-300/70 dark:border-amber-700/70 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 hover:text-red-600 dark:hover:text-red-400 transition-all cursor-pointer active:scale-95"
                      >
                        <Trash2 size={12} />
                        <span>{t.modeB.clearQueueModal.btnClearQueue ?? 'Bersihkan'}</span>
                      </button>
                    </div>
                  )}

                  {/* Filtered Vault Queue (item.isBurnVault === true) */}
                  <div
                    className="industrial-scrollbar flex-1 space-y-2.5 min-h-[120px] max-h-[340px] sm:max-h-[380px] overflow-y-auto min-w-0"
                    style={{ WebkitOverflowScrolling: 'touch' }}
                  >
                    {vaultFiles.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center py-8 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50/50 dark:bg-zinc-900/30">
                        <Flame size={22} className="text-zinc-400 dark:text-zinc-500 mb-2" />
                        <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{t.modeB.tabs.emptyVaultTitle}</span>
                        <span className="text-xs text-zinc-400 dark:text-zinc-500 mt-0.5">{t.modeB.tabs.emptyVaultSubtitle}</span>
                      </div>
                    ) : (
                      vaultFiles.map((item) => (
                          <FileQueueRow
                            key={item.fileId}
                            id={item.fileId}
                            fileName={item.fileName}
                            fileSize={item.fileSize}
                            progress={item.progress}
                            status={item.status}
                            direction={item.direction}
                            crc32={item.crc32}
                            expectedCrc32={item.expectedCrc32}
                            receivedBytes={item.receivedBytes}
                            totalBytes={item.totalBytes}
                            quarantineReason={item.quarantineReason}
                            isForceSaved={item.isForceSaved}
                            isDiscarded={item.isDiscarded}
                            isFolderBundle={item.isFolderBundle}
                            bundleFileCount={item.bundleFileCount}
                            isResumed={item.isResumed}
                            resumedFromOffset={item.resumedFromOffset}
                            isBurnVault={true}
                            burnDuration={item.burnDuration}
                            peerLabel={item.peerLabel}
                            onAllowSave={() => handleAllowSave(item.fileId)}
                            onDiscard={() => handleDiscard(item.fileId)}
                            onForceSave={() => handleForceSave(item.fileId)}
                            onRetry={() => handleRetryTransfer(item.fileId)}
                            onPause={() => handlePauseTransfer(item.fileId)}
                            onResume={() => handleResumeTransfer(item.fileId)}
                            onOpenBurnVault={() => handleOpenBurnVault(item.fileId)}
                            onIncinerateBurnVault={() => handleIncinerateBurnVault(item.fileId)}
                            onRemove={() => handleRemoveQueueItem(item.fileId)}
                            t={t.modeB.queue}
                            techDetailsT={t.modeB.techDetails}
                          />
                        ))
                    )}
                  </div>
                </section>

                {/* ── Kolom Kanan (lg:col-span-6): Instant Text, Link & Secret Beam ── */}
                <section className="flex lg:col-span-6 flex-col gap-4 min-w-0">
                  <ChatTerminalBox
                    messages={chatMessages}
                    onSendMessage={handleSendMessage}
                    onBeamClipboard={handleBeamClipboard}
                    onCopyAndShred={handleCopyAndShred}
                    onShred={handleShred}
                    isConnected={isConnected}
                    currentTargetId={selectedTargetId}
                    currentTargetName={
                      selectedTargetId === 'ALL'
                        ? t.modeB.nodeRadar.allDevices
                        : remotePeers.find((p) => p.peerId === selectedTargetId)?.deviceName || 'Perangkat'
                    }
                    t={t.modeB.chat}
                  />
                </section>
              </div>
            </div>
          )}

            {/* Hidden standard file picker */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = e.target.files
                if (files && files.length > 0) {
                  handleFileSelect(files)
                }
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
                const files = e.target.files
                if (files && files.length > 0) {
                  handleFolderSelect(files)
                }
                e.target.value = ''
              }}
            />

            {/* Hidden Vault file picker */}
            <input
              ref={vaultFileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = e.target.files
                if (files && files.length > 0) {
                  handleVaultFileSelect(files)
                }
                e.target.value = ''
              }}
            />

          </main>
        )}

        {/* ── Integrated Industrial Status Strip ───────────────────────── */}
        <footer className="border-t border-zinc-200 dark:border-zinc-800 px-3.5 sm:px-6 py-2.5 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 select-none min-w-0 w-full">
          <div className="flex items-center gap-2 min-w-0">
            <Shield size={13} className="text-emerald-500 shrink-0" />
            <span className="break-words leading-snug">WebRTC Mesh • AES-GCM-256 • {bufferUsage > 0 ? `Buffer ${bufferDisplay}` : '64KB Chunk'}</span>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${
                isConnected ? 'bg-emerald-500' :
                phase === 'WAITING' || phase === 'HANDSHAKE' ? 'bg-amber-500 animate-pulse' : 'bg-zinc-400'
              }`} />
              <span className="text-zinc-700 dark:text-zinc-300 font-medium">
                {isConnected ? t.footer.statusEngaged :
                 phase === 'WAITING' ? t.footer.statusAwaiting :
                 phase === 'HANDSHAKE' ? t.footer.statusHandshaking : t.footer.statusStandby}
              </span>
            </div>
          </div>
        </footer>

      </div>

      {/* ── Tactical HUD QR Modal ────────────────────────────────────── */}
      <QrModal
        isOpen={isQrModalOpen}
        roomToken={roomId ?? ''}
        joinUrl={joinUrl}
        serverLanIp={serverLanIp}
        serverLanIps={serverLanIps}
        selectedLanIp={selectedLanIp}
        onSelectLanIp={(ip) => setSelectedLanIp(ip)}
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

      {/* ── Tactical Clear Queue Modal (Quick Drop & Stealth Vault) ── */}
      {clearQueueModalType && (
        <ClearQueueModal
          isOpen={true}
          scope={clearQueueModalType}
          onClose={() => setClearQueueModalType(null)}
          onClear={(filter) => handleClearQueue(clearQueueModalType, filter)}
          counts={getQueueCounts(clearQueueModalType)}
          t={t.modeB.clearQueueModal}
        />
      )}

      {/* ── Tactical Burn-After-Read Vault Modal (RAM-Only Volatile Ingestion) ── */}
      {activeBurnVaultFile && (
        <BurnVaultModal
          isOpen={true}
          fileId={activeBurnVaultFile.fileId}
          fileName={activeBurnVaultFile.fileName}
          fileType={activeBurnVaultFile.fileType}
          blob={activeBurnVaultFile.blob}
          burnDuration={activeBurnVaultFile.burnDuration}
          roomId={roomId ?? 'ROOM'}
          onClose={() => handleIncinerateBurnVault(activeBurnVaultFile.fileId)}
          onIncinerate={(fileId) => handleIncinerateBurnVault(fileId)}
          t={t.modeB.burnVault}
        />
      )}

      {/* ── Tactical Callsign / Device Alias Modal ────────────────────── */}
      {isRenameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-mode-snap"
          onClick={() => setIsRenameModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-zinc-200/90 dark:border-emerald-500/35 bg-white dark:bg-zinc-900 p-5 shadow-2xl dark:shadow-[0_0_35px_-5px_rgba(16,185,129,0.22),0_20px_50px_rgba(0,0,0,0.85)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-zinc-900 dark:text-zinc-100 font-semibold text-sm">
                <Pencil className="w-4 h-4 text-emerald-500" />
                <span>{t.modeB.nodeRadar.editNameModalTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsRenameModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                Nama Panggilan Perangkat:
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  placeholder={t.modeB.nodeRadar.editNamePlaceholder}
                  maxLength={24}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleSaveRename(renameInput)
                    }
                  }}
                  className="w-full h-10 px-3 pr-20 text-xs sm:text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 outline-none focus:border-emerald-500 dark:focus:border-emerald-400"
                />
                <span className="absolute right-3 text-[11px] font-mono font-semibold text-zinc-400 pointer-events-none">
                  • {localDevice.callsign}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                Callsign <span className="font-mono font-semibold text-emerald-500">{localDevice.callsign}</span> akan tetap disematkan agar perangkat Anda selalu teridentifikasi secara unik di ruangan.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setIsRenameModalOpen(false)}
                className="h-9 px-3.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {t.modeB.nodeRadar.btnCancel}
              </button>
              <button
                type="button"
                onClick={() => handleSaveRename(renameInput)}
                className="h-9 px-4 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-zinc-950 shadow-[0_2px_10px_rgba(16,185,129,0.35)] dark:shadow-[0_0_16px_rgba(16,185,129,0.45)] cursor-pointer transition-all duration-150 active:scale-[0.99]"
              >
                {t.modeB.nodeRadar.btnSave}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

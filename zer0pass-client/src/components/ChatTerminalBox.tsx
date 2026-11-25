import { useEffect, useRef, useState } from 'react'
import {
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Laptop,
  Lock,
  MessageSquare,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface ChatMessage {
  id: string
  sender: 'SELF' | 'PEER'
  text: string
  timestamp: number
  type?: 'STANDARD' | 'SECRET_BEAM'
  isShredded?: boolean
  senderPeerId?: string
  senderName?: string
  senderDeviceType?: 'desktop' | 'mobile'
  targetPeerId?: string | 'ALL'
  targetName?: string
}

export interface ChatTerminalBoxProps {
  messages: ChatMessage[]
  onSendMessage: (text: string, type?: 'STANDARD' | 'SECRET_BEAM') => void
  onBeamClipboard: () => Promise<void>
  onCopyAndShred: (id: string, text: string) => void
  onShred: (id: string) => void
  isConnected: boolean
  currentTargetId?: string | 'ALL'
  currentTargetName?: string
  t?: TranslationSchema['modeB']['chat']
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

const injectedIds = new Set<string>()

function ChatBubble({
  msg,
  onCopyAndShred,
  onShred,
  t,
}: {
  msg: ChatMessage
  onCopyAndShred?: (id: string, text: string) => void
  onShred?: (id: string) => void
  t?: TranslationSchema['modeB']['chat']
}) {
  const [injecting, setInjecting] = useState(false)
  const [isPeeking, setIsPeeking] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!injectedIds.has(msg.id)) {
      injectedIds.add(msg.id)
      const startTimer = setTimeout(() => {
        setInjecting(true)
        timerRef.current = setTimeout(() => setInjecting(false), 220)
      }, 0)
      return () => {
        clearTimeout(startTimer)
        if (timerRef.current) clearTimeout(timerRef.current)
      }
    }
  }, [msg.id])

  const isSelf = msg.sender === 'SELF'
  const isSecret = msg.type === 'SECRET_BEAM'

  // Destroyed secret message (Clean, minimal line)
  if (isSecret && msg.isShredded) {
    return (
      <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'} ${injecting ? 'animate-tactical-inject' : ''}`}>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/60 text-[11px] text-zinc-400 dark:text-zinc-500 italic">
          <Flame className="w-3 h-3 text-zinc-400 shrink-0" />
          <span className="line-through">{t?.secretShreddedBadge ?? 'Pesan telah terhapus'}</span>
          <span className="text-[10px] opacity-70 font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
        </div>
      </div>
    )
  }

  // Active secret message (Compact, sleek amber card)
  if (isSecret) {
    return (
      <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'} ${injecting ? 'animate-tactical-inject' : ''}`}>
        <div className="max-w-[92%] sm:max-w-[78%] rounded-xl p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 shadow-xs space-y-1.5 min-w-[200px]">
          {/* Top row: Label + Sender + Time */}
          <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
              <Lock className="w-3 h-3" />
              <span>{t?.secretBadge ?? 'Sekali Baca'}</span>
            </span>
            <div className="flex items-center gap-1 text-zinc-400 dark:text-zinc-500 tabular-nums">
              <span>{isSelf ? (t?.senderYou ?? 'Anda') : (msg.senderName || t?.senderPeer || 'Rekan')}</span>
              <span>•</span>
              <span>{formatTime(msg.timestamp)}</span>
            </div>
          </div>

          {/* Masked / Revealed Content */}
          <div className="text-xs font-mono break-all py-0.5">
            {isPeeking ? (
              <span className="text-amber-950 dark:text-amber-200 select-all font-semibold">
                {msg.text}
              </span>
            ) : (
              <span className="text-amber-700/60 dark:text-amber-400/60 tracking-widest select-none font-bold">
                ••••••••••••••••
              </span>
            )}
          </div>

          {/* Action Buttons Row */}
          <div className="flex items-center justify-end gap-1 pt-1 border-t border-amber-200/60 dark:border-amber-800/60">
            <button
              type="button"
              onMouseDown={() => setIsPeeking(true)}
              onMouseUp={() => setIsPeeking(false)}
              onMouseLeave={() => setIsPeeking(false)}
              onTouchStart={() => setIsPeeking(true)}
              onTouchEnd={() => setIsPeeking(false)}
              className="h-6 px-2 text-[11px] font-medium bg-amber-100 hover:bg-amber-200 text-amber-900 dark:bg-amber-900/60 dark:hover:bg-amber-900 dark:text-amber-200 rounded-md flex items-center gap-1 cursor-pointer select-none transition-colors"
            >
              {isPeeking ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>{t?.btnHoldToPeek ?? 'Tahan'}</span>
            </button>

            {!isSelf && (
              <button
                type="button"
                onClick={() => onCopyAndShred?.(msg.id, msg.text)}
                className="h-6 px-2 text-[11px] font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-md flex items-center gap-1 cursor-pointer shadow-xs transition-colors"
              >
                <Copy className="w-3 h-3" />
                <span>{t?.btnCopyAndShred ?? 'Salin'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onShred?.(msg.id)}
              className="h-6 w-6 rounded-md text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer transition-colors"
              title={t?.btnShred ?? 'Hapus'}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Standard message bubble (Clean Telegram/WhatsApp style)
  return (
    <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'} ${injecting ? 'animate-tactical-inject' : ''}`}>
      <div
        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3 py-1.5 text-xs sm:text-sm leading-relaxed break-words [overflow-wrap:anywhere] shadow-xs ${
          isSelf
            ? 'bg-emerald-600 text-white rounded-br-xs'
            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-bl-xs border border-zinc-200/70 dark:border-zinc-700/60'
        }`}
      >
        {/* Peer name header only on incoming message */}
        {!isSelf && (
          <div className="flex items-center gap-1 pb-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
            {msg.senderDeviceType === 'mobile' ? (
              <Smartphone className="w-3 h-3 shrink-0" />
            ) : (
              <Laptop className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate max-w-[130px]">{msg.senderName || t?.senderPeer || 'Rekan'}</span>
            {msg.targetPeerId && msg.targetPeerId !== 'ALL' && (
              <span className="px-1 py-0.2 rounded text-[9px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-700/60">
                {t?.badgeDirect ?? 'Pribadi'}
              </span>
            )}
          </div>
        )}

        {/* Message body + Inline timestamp */}
        <div className="flex items-end gap-2 justify-between">
          <p className="select-text whitespace-pre-wrap flex-1">{msg.text}</p>
          <span
            className={`text-[10px] font-mono tabular-nums shrink-0 self-end ${
              isSelf ? 'text-emerald-100/80' : 'text-zinc-400 dark:text-zinc-500'
            }`}
          >
            {formatTime(msg.timestamp)}
          </span>
        </div>
      </div>
    </div>
  )
}

export function ChatTerminalBox({
  messages,
  onSendMessage,
  onBeamClipboard,
  onCopyAndShred,
  onShred,
  isConnected,
  currentTargetId = 'ALL',
  currentTargetName,
  t,
}: ChatTerminalBoxProps) {
  const [inputText, setInputText] = useState('')
  const [chatMode, setChatMode] = useState<'STANDARD' | 'SECRET_BEAM'>('STANDARD')
  const chatListRef = useRef<HTMLDivElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed || !isConnected) return
    onSendMessage(trimmed, chatMode)
    setInputText('')
    setTimeout(() => {
      if (chatListRef.current) {
        chatListRef.current.scrollTop = chatListRef.current.scrollHeight
      }
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, 30)
  }

  const isPrivateTarget = currentTargetId !== 'ALL' && Boolean(currentTargetName)

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-3 sm:p-4 flex flex-col min-w-0 w-full shadow-xs">
      {/* Header Panel: Judul, Target Pill, dan Segmented Switch */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200 dark:border-zinc-800 min-w-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words">
            {t?.modeStandard === 'Standard' ? 'Instant Chat' : 'Pesan Instan'}
          </span>
          {/* Subtle Target Pill */}
          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 border ${
            isPrivateTarget
              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:border-amber-800'
              : 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700'
          }`}>
            <Users className="w-3 h-3 shrink-0" />
            <span className="truncate max-w-[100px] sm:max-w-[140px]">
              {isPrivateTarget ? currentTargetName : (t?.badgeBroadcast ?? 'Publik')}
            </span>
          </span>
        </div>

        {/* Compact Mode Switch */}
        <div className="flex items-center p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/80 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setChatMode('STANDARD')}
            className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer ${
              chatMode === 'STANDARD'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <span>{t?.modeStandard ?? 'Teks'}</span>
          </button>
          <button
            type="button"
            onClick={() => setChatMode('SECRET_BEAM')}
            className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer ${
              chatMode === 'SECRET_BEAM'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <Lock className="w-2.5 h-2.5" />
            <span>{t?.modeSecretBeam ?? 'Sekali Baca'}</span>
          </button>
        </div>
      </div>

      {/* Area Daftar Pesan */}
      <div
        ref={chatListRef}
        className="industrial-scrollbar flex-1 min-h-[160px] max-h-[260px] sm:max-h-[300px] overflow-y-auto space-y-2 my-2.5 pr-1 min-w-0 overscroll-contain"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center py-8">
            <span className="text-xs text-zinc-400 dark:text-zinc-500 max-w-xs">
              {t?.emptyNotice ?? 'Belum ada pesan. Ketik pesan atau tempel tautan di bawah.'}
            </span>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatBubble
              key={msg.id}
              msg={msg}
              onCopyAndShred={onCopyAndShred}
              onShred={onShred}
              t={t}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Baris Input Form (Ramping, Ergonomis, & Responsif) */}
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5 sm:gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 min-w-0 w-full">
        {/* Quick Paste Button */}
        <button
          type="button"
          disabled={!isConnected}
          onClick={onBeamClipboard}
          className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition-colors flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          title={t?.btnBeamClipboard ?? 'Tempel Cepat'}
        >
          <Clipboard className="w-3.5 h-3.5" />
        </button>

        {/* Clean Text Input */}
        <div className="flex-1 min-w-0 relative">
          <input
            id="chat-input-text"
            type={chatMode === 'SECRET_BEAM' ? 'password' : 'text'}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit()
              }
            }}
            placeholder={
              chatMode === 'SECRET_BEAM'
                ? (t?.secretBeamPlaceholder ?? 'Ketik pesan rahasia...')
                : isPrivateTarget
                ? `Ketik pesan ke ${currentTargetName}...`
                : (t?.inputPlaceholder ?? 'Ketik pesan atau tempel tautan...')
            }
            enterKeyHint="send"
            autoCapitalize="sentences"
            autoComplete="off"
            disabled={!isConnected}
            className={`w-full h-9 rounded-lg px-3 text-xs sm:text-sm border transition-colors outline-none ${
              chatMode === 'SECRET_BEAM'
                ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 placeholder:text-amber-600/60 dark:placeholder:text-amber-400/50 focus:border-amber-500'
                : 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 dark:focus:border-emerald-400'
            }`}
          />
        </div>

        {/* Send Button */}
        <button
          type="submit"
          disabled={!inputText.trim() || !isConnected}
          className={`h-9 px-3 sm:px-3.5 rounded-lg font-medium inline-flex items-center justify-center gap-1.5 shrink-0 text-xs text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            chatMode === 'SECRET_BEAM'
              ? 'bg-amber-600 hover:bg-amber-500 shadow-xs'
              : 'bg-emerald-600 hover:bg-emerald-500 shadow-xs'
          }`}
          aria-label={t?.sendAria ?? 'Kirim pesan'}
        >
          <Send className="w-3.5 h-3.5" />
          <span className="hidden sm:inline font-semibold">{t?.btnSend ?? 'Kirim'}</span>
        </button>
      </form>
    </div>
  )
}

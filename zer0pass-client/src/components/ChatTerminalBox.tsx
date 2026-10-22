import { useEffect, useRef, useState } from 'react'
import {
  ClipboardCopy,
  Eye,
  EyeOff,
  Lock,
  Send,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react'
import type { TranslationSchema } from '../locales/dictionary'

export interface ChatMessage {
  id: string
  sender: 'SELF' | 'PEER'
  text: string
  timestamp: number
  type?: 'STANDARD' | 'SECRET_BEAM'
  isShredded?: boolean
}

export interface ChatTerminalBoxProps {
  messages: ChatMessage[]
  onSendMessage: (text: string, type?: 'STANDARD' | 'SECRET_BEAM') => void
  onBeamClipboard: () => Promise<void>
  onCopyAndShred: (id: string, text: string) => void
  onShred: (id: string) => void
  isConnected: boolean
  t?: TranslationSchema['modeB']['chat']
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

// Track which message IDs have already fired their inject animation
const injectedIds = new Set<string>()

function ChatLine({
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
      // Schedule async so the initial render paints first, then flash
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

  const senderLabel = msg.sender === 'SELF' ? (t?.senderSelf ?? 'SELF') : (t?.senderPeer ?? 'PEER')
  const isSecret = msg.type === 'SECRET_BEAM'

  if (isSecret) {
    if (msg.isShredded) {
      return (
        <div
          className={[
            'text-[11px] leading-relaxed break-words px-2.5 py-1 rounded-none min-w-0 border border-zinc-200 dark:border-zinc-800 bg-zinc-100/60 dark:bg-zinc-950/40 text-zinc-400 dark:text-zinc-600 font-mono',
            injecting ? 'animate-tactical-inject' : '',
          ].join(' ')}
        >
          <span className="text-zinc-400 dark:text-zinc-600 select-none">[{formatTime(msg.timestamp)}] </span>
          <span className="font-semibold text-zinc-500">&lt;{senderLabel}&gt;</span>{' '}
          <span className="italic line-through tracking-wider text-[10px]">
            [{t?.secretShreddedBadge ?? 'SECRET SHREDDED FROM RAM // DATA DESTROYED'}]
          </span>
        </div>
      )
    }

    return (
      <div
        className={[
          'text-[11px] leading-relaxed break-words px-2.5 py-1.5 rounded-none min-w-0 border',
          'bg-emerald-50/60 border-emerald-600/40 dark:bg-emerald-950/20 dark:border-emerald-500/40',
          injecting ? 'animate-tactical-inject' : '',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap pb-1">
          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <span className="text-zinc-400 dark:text-zinc-600 select-none">[{formatTime(msg.timestamp)}]</span>
            <span className={msg.sender === 'SELF' ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-zinc-600 dark:text-zinc-400 font-bold'}>
              &lt;{senderLabel}&gt;
            </span>
            <span className="px-1.5 py-0.2 bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 border border-emerald-600/40 rounded-none text-[9px] font-mono tracking-wider flex items-center gap-1">
              <Lock size={10} />
              {t?.secretBadge ?? 'SECRET BEAM // RAM-ONLY'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Hold to Peek Button */}
            <button
              type="button"
              onMouseDown={() => setIsPeeking(true)}
              onMouseUp={() => setIsPeeking(false)}
              onMouseLeave={() => setIsPeeking(false)}
              onTouchStart={() => setIsPeeking(true)}
              onTouchEnd={() => setIsPeeking(false)}
              className="px-2 py-0.5 text-[9px] font-mono font-semibold bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-400/50 dark:border-zinc-700 flex items-center gap-1 cursor-pointer select-none"
              title="Hold to reveal text"
            >
              {isPeeking ? <EyeOff size={10} /> : <Eye size={10} />}
              {t?.btnHoldToPeek ?? 'HOLD TO PEEK'}
            </button>

            {/* Copy & Shred Button (Only for Receiver) */}
            {msg.sender === 'PEER' && (
              <button
                type="button"
                onClick={() => onCopyAndShred?.(msg.id, msg.text)}
                className="px-2 py-0.5 text-[9px] font-mono font-semibold bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500 flex items-center gap-1 cursor-pointer"
                title="Copy to clipboard and shred from memory"
              >
                <ClipboardCopy size={10} />
                {t?.btnCopyAndShred ?? 'COPY & SHRED'}
              </button>
            )}

            {/* Shred button */}
            <button
              type="button"
              onClick={() => onShred?.(msg.id)}
              className="px-2 py-0.5 text-[9px] font-mono font-semibold bg-red-100 hover:bg-red-600 text-red-700 hover:text-white dark:bg-red-950/40 dark:text-red-300 dark:hover:text-white border border-red-500/40 flex items-center gap-1 cursor-pointer"
              title="Shred from memory"
            >
              <Trash2 size={10} />
              {t?.btnShred ?? 'SHRED'}
            </button>
          </div>
        </div>

        {/* Secret Content */}
        <div className="font-mono text-[11px] pt-1">
          {isPeeking ? (
            <span className="text-emerald-800 dark:text-emerald-300 bg-emerald-100/60 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded-none break-all select-all font-semibold">
              {msg.text}
            </span>
          ) : (
            <span className="tracking-[0.25em] text-zinc-400 dark:text-zinc-500 select-none">
              ••••••••••••••••••••
            </span>
          )}
        </div>
      </div>
    )
  }

  // Standard message
  return (
    <div
      className={[
        'text-[11px] leading-relaxed break-words [overflow-wrap:anywhere] px-1 py-0.5 rounded-none min-w-0',
        'transition-all duration-100 ease-out',
        injecting ? 'animate-tactical-inject' : '',
        msg.sender === 'SELF' ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-800 dark:text-zinc-300',
      ].join(' ')}
    >
      <span className="text-zinc-400 dark:text-zinc-600 select-none">[{formatTime(msg.timestamp)}] </span>
      <span
        className={`font-semibold ${
          msg.sender === 'SELF' ? 'text-emerald-700 dark:text-emerald-500' : 'text-zinc-500 dark:text-zinc-500'
        }`}
      >
        &lt;{senderLabel}&gt;
      </span>{' '}
      <span className="break-words [overflow-wrap:anywhere]">{msg.text}</span>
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
  t,
}: ChatTerminalBoxProps) {
  const [inputText, setInputText] = useState('')
  const [chatMode, setChatMode] = useState<'STANDARD' | 'SECRET_BEAM'>('STANDARD')
  const chatEndRef = useRef<HTMLDivElement>(null)

  // Auto-scroll on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed || !isConnected) return
    onSendMessage(trimmed, chatMode)
    setInputText('')
    setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, 50)
  }

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3 h-[320px] sm:h-[380px] lg:h-[460px] xl:h-[520px] max-h-[75vh] min-w-0 w-full">
      {/* Scrollable Message History — Industrial Scrollbar */}
      <div
        className="industrial-scrollbar flex-1 overflow-y-auto overflow-x-hidden font-mono text-xs bg-zinc-50 border border-zinc-200 dark:bg-zinc-900/40 dark:border-zinc-700/90 rounded-sm p-2.5 sm:p-3 space-y-2 min-w-0 overscroll-contain"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center py-8">
            <span className="text-[11px] text-zinc-400 dark:text-zinc-600">
              {t?.emptyNotice ?? 'ENCRYPTED_CHANNEL_OPEN // NO MESSAGES YET'}
            </span>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatLine
              key={msg.id}
              msg={msg}
              onCopyAndShred={onCopyAndShred}
              onShred={onShred}
              t={t}
            />
          ))
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Secret Beam Mode & Clipboard Bar */}
      <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5 text-[10px] font-mono flex-wrap">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setChatMode(chatMode === 'STANDARD' ? 'SECRET_BEAM' : 'STANDARD')}
            className={`px-2.5 py-1.5 rounded-none border transition-all duration-100 flex items-center gap-1.5 cursor-pointer font-mono min-h-[34px] ${
              chatMode === 'SECRET_BEAM'
                ? 'bg-amber-100 border-amber-500 text-amber-800 dark:bg-amber-950/60 dark:border-amber-400 dark:text-amber-300 font-bold'
                : 'bg-zinc-100 border-zinc-300 text-zinc-600 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 hover:border-zinc-400'
            }`}
          >
            {chatMode === 'SECRET_BEAM' ? <Lock size={12} /> : <Terminal size={12} />}
            {chatMode === 'SECRET_BEAM' ? (t?.modeSecretBeam ?? 'MODE: SECRET BEAM') : (t?.modeStandard ?? 'MODE: STANDARD')}
          </button>
        </div>

        <button
          type="button"
          disabled={!isConnected}
          onClick={onBeamClipboard}
          className="px-3 py-1.5 rounded-none border border-emerald-600/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-500/50 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white dark:hover:bg-emerald-500 dark:hover:text-zinc-950 transition-all duration-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed font-mono font-semibold min-h-[34px]"
          title="Instant Beam from Clipboard"
        >
          <Zap size={12} />
          {t?.btnBeamClipboard ?? 'BEAM CLIPBOARD'}
        </button>
      </div>

      {/* Input Message Form */}
      <form onSubmit={handleSubmit} className="flex items-stretch gap-2 w-full min-w-0">
        <div className="flex-1 relative min-w-0">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-400 dark:text-zinc-600">
            {chatMode === 'SECRET_BEAM' ? (
              <Lock size={14} strokeWidth={1.75} className="text-amber-500" />
            ) : (
              <Terminal size={14} strokeWidth={1.75} />
            )}
          </div>
          <input
            id="chat-terminal-input"
            type={chatMode === 'SECRET_BEAM' ? 'password' : 'text'}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit()
              }
            }}
            onFocus={() => {
              setTimeout(() => {
                chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
              }, 150)
            }}
            enterKeyHint="send"
            autoCapitalize="sentences"
            autoComplete="off"
            disabled={!isConnected}
            placeholder={
              chatMode === 'SECRET_BEAM'
                ? (t?.secretBeamPlaceholder ?? 'TYPE SECRET PAYLOAD — MASKED IN MEMORY')
                : (t?.inputPlaceholder ?? 'TYPE MESSAGE — PRESS ENTER TO SEND')
            }
            className={[
              'w-full min-w-0 pl-9 pr-3 py-2.5',
              chatMode === 'SECRET_BEAM'
                ? 'bg-amber-50/40 border border-amber-400/80 text-amber-950 placeholder:text-amber-600/70 dark:bg-amber-950/20 dark:border-amber-500/60 dark:text-amber-200 dark:placeholder:text-amber-400/50'
                : 'bg-white border border-zinc-300 text-zinc-900 placeholder:text-zinc-400 dark:bg-zinc-900/80 dark:border-zinc-700 dark:text-zinc-100 dark:placeholder:text-zinc-600',
              'rounded-sm text-base sm:text-xs font-mono',
              'focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-400',
              'focus:shadow-[0_0_10px_rgba(16,185,129,0.2)] dark:focus:shadow-[0_0_12px_rgba(16,185,129,0.3)] focus:ring-1 focus:ring-emerald-500/30',
              'transition-all duration-100 ease-out',
              'disabled:opacity-40 disabled:cursor-not-allowed',
            ].join(' ')}
          />
        </div>
        <button
          type="submit"
          disabled={!inputText.trim() || !isConnected}
          className={[
            'min-h-[42px] px-4 py-2.5 rounded-sm text-xs font-medium border shrink-0',
            'transition-all duration-100 ease-out',
            'flex items-center justify-center gap-1.5',
            inputText.trim() && isConnected
              ? [
                  chatMode === 'SECRET_BEAM'
                    ? 'bg-amber-600 border-amber-500 text-white hover:bg-amber-500'
                    : 'bg-zinc-100 border-emerald-600/60 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:bg-zinc-900 dark:border-emerald-500/50 dark:text-emerald-400 dark:hover:bg-emerald-500 dark:hover:text-zinc-950',
                  'hover:shadow-[0_0_12px_rgba(16,185,129,0.25)] dark:hover:shadow-[0_0_14px_rgba(16,185,129,0.45)]',
                  'active:translate-y-[1px] cursor-pointer',
                ].join(' ')
              : 'bg-zinc-100 border-zinc-200 text-zinc-400 dark:bg-zinc-900/30 dark:border-zinc-800/80 dark:text-zinc-600 cursor-not-allowed',
          ].join(' ')}
          aria-label={t?.sendAria ?? 'Send message'}
        >
          <Send size={14} strokeWidth={1.75} />
        </button>
      </form>
    </div>
  )
}

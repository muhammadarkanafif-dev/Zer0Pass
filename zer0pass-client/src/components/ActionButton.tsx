import type { LucideIcon } from 'lucide-react'
import { Loader2 } from 'lucide-react'

export interface ActionButtonProps {
  label: string
  icon: LucideIcon
  variant: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  isLoading?: boolean
  onClick?: () => void
  type?: 'button' | 'submit' | 'reset'
  className?: string
}

export function ActionButton({
  label,
  icon: Icon,
  variant,
  disabled = false,
  isLoading = false,
  onClick,
  type = 'button',
  className = '',
}: ActionButtonProps) {
  const isDisabled = disabled || isLoading

  // ── Variant styles — tactical hard-glow hover system (Light & Dark) ────
  const variantStyles: Record<string, string> = {
    primary: isDisabled
      ? 'bg-zinc-200 text-zinc-400 border border-zinc-300 dark:bg-zinc-800 dark:text-zinc-600 dark:border-zinc-700/50 opacity-40 cursor-not-allowed'
      : [
        'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-zinc-950 font-bold',
        'border border-emerald-700 dark:border-emerald-400',
        'hover:bg-emerald-500 hover:text-white dark:hover:bg-emerald-400 dark:hover:text-black dark:hover:border-emerald-200',
        'shadow-sm hover:shadow-[0_0_12px_rgba(16,185,129,0.35)] dark:hover:shadow-[0_0_16px_rgba(16,185,129,0.55)]',
        'active:translate-y-[1px] active:shadow-[0_0_8px_rgba(16,185,129,0.35)]',
        'cursor-pointer',
      ].join(' '),
    secondary: isDisabled
      ? 'bg-zinc-100 text-zinc-400 border border-zinc-300 dark:bg-zinc-900/30 dark:text-zinc-600 dark:border-zinc-800/80 opacity-40 cursor-not-allowed'
      : [
        'bg-zinc-100 text-emerald-800 dark:bg-zinc-900 dark:text-emerald-400',
        'border border-emerald-600/60 dark:border-emerald-500/50',
        'hover:bg-emerald-600 hover:text-white dark:hover:bg-emerald-500 dark:hover:text-zinc-950 dark:hover:border-emerald-300',
        'shadow-xs hover:shadow-[0_0_12px_rgba(16,185,129,0.25)] dark:hover:shadow-[0_0_14px_rgba(16,185,129,0.45)]',
        'active:translate-y-[1px] active:shadow-[0_0_8px_rgba(16,185,129,0.25)]',
        'cursor-pointer',
      ].join(' '),
    danger: isDisabled
      ? 'bg-zinc-100 text-zinc-400 border border-zinc-300 dark:bg-zinc-900/30 dark:text-zinc-600 dark:border-zinc-800/80 opacity-40 cursor-not-allowed'
      : [
        'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400',
        'border border-red-400/80 dark:border-red-500/60',
        'hover:bg-red-600 hover:text-white dark:hover:bg-red-500 dark:hover:text-zinc-950 dark:hover:border-red-300',
        'shadow-xs hover:shadow-[0_0_12px_rgba(239,68,68,0.3)] dark:hover:shadow-[0_0_16px_rgba(239,68,68,0.55)]',
        'active:translate-y-[1px] active:shadow-[0_0_8px_rgba(239,68,68,0.3)]',
        'cursor-pointer',
      ].join(' '),
  }

  return (
    <button
      type={type}
      disabled={isDisabled}
      onClick={onClick}
      className={[
        'min-h-[42px] py-2.5 px-3 sm:px-4 rounded-sm font-semibold text-xs tracking-wider uppercase',
        'text-center leading-tight break-words min-w-0',
        'transition-all duration-100 ease-out',
        'flex items-center justify-center gap-2',
        variantStyles[variant],
        className,
      ].join(' ')}
    >
      {isLoading ? (
        <Loader2 size={16} strokeWidth={1.75} className="animate-spin shrink-0" />
      ) : (
        <Icon size={16} strokeWidth={1.75} className="shrink-0" />
      )}
      <span className="text-center leading-tight break-words">{label}</span>
    </button>
  )
}

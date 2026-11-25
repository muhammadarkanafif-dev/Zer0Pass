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

  const variantStyles: Record<string, string> = {
    primary: isDisabled
      ? 'bg-zinc-200 text-zinc-400 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-600 dark:border-zinc-700/50 cursor-not-allowed'
      : [
        'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-zinc-950 font-semibold',
        'border border-emerald-500 dark:border-emerald-400',
        'hover:bg-emerald-500 dark:hover:bg-emerald-400',
        'shadow-[0_4px_14px_0_rgba(16,185,129,0.38),0_2px_4px_rgba(0,0,0,0.08)]',
        'hover:shadow-[0_6px_20px_rgba(16,185,129,0.48),0_4px_8px_rgba(0,0,0,0.12)]',
        'dark:shadow-[0_0_24px_rgba(16,185,129,0.45),0_4px_12px_rgba(0,0,0,0.5)]',
        'dark:hover:shadow-[0_0_32px_rgba(16,185,129,0.65),0_6px_16px_rgba(0,0,0,0.7)]',
        'active:scale-[0.99] cursor-pointer transition-all duration-150',
      ].join(' '),
    secondary: isDisabled
      ? 'bg-zinc-100 text-zinc-400 border border-zinc-200 dark:bg-zinc-900/40 dark:text-zinc-600 dark:border-zinc-800 cursor-not-allowed'
      : [
        'bg-white text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100 font-medium',
        'border border-zinc-300 dark:border-zinc-700',
        'hover:bg-zinc-50 dark:hover:bg-zinc-700/80 hover:border-zinc-400 dark:hover:border-zinc-600',
        'shadow-xs dark:shadow-[0_2px_8px_rgba(0,0,0,0.35)] hover:shadow-sm',
        'active:scale-[0.99] cursor-pointer transition-all duration-150',
      ].join(' '),
    danger: isDisabled
      ? 'bg-zinc-100 text-zinc-400 border border-zinc-200 dark:bg-zinc-900/40 dark:text-zinc-600 dark:border-zinc-800 cursor-not-allowed'
      : [
        'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400 font-medium',
        'border border-red-200 dark:border-red-900/60',
        'hover:bg-red-600 hover:text-white dark:hover:bg-red-500 dark:hover:text-zinc-950',
        'shadow-xs hover:shadow-[0_4px_14px_rgba(239,68,68,0.3)] dark:shadow-[0_0_16px_rgba(239,68,68,0.35)] dark:hover:shadow-[0_0_24px_rgba(239,68,68,0.5)] active:scale-[0.99] cursor-pointer transition-all duration-150',
      ].join(' '),
  }

  return (
    <button
      type={type}
      disabled={isDisabled}
      onClick={onClick}
      className={[
        'min-h-[42px] py-2 px-4 rounded-lg text-xs sm:text-sm font-medium tracking-tight',
        'transition-all duration-150 ease-out',
        'inline-flex items-center justify-center gap-2 select-none',
        variantStyles[variant],
        className,
      ].join(' ')}
    >
      {isLoading ? (
        <Loader2 size={15} strokeWidth={1.75} className="animate-spin shrink-0" />
      ) : (
        <Icon size={15} strokeWidth={1.75} className="shrink-0" />
      )}
      <span>{label}</span>
    </button>
  )
}

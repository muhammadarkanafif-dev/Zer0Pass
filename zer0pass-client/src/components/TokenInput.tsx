import type { LucideIcon } from 'lucide-react'

export interface TokenInputProps {
  id?: string
  value: string
  onChange: (val: string) => void
  placeholder: string
  prefixIcon: LucideIcon
  error?: string
  disabled?: boolean
  maxLength?: number
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void
  className?: string
  ariaLabel?: string
}

export function TokenInput({
  id,
  value,
  onChange,
  placeholder,
  prefixIcon: PrefixIcon,
  error,
  disabled = false,
  maxLength,
  onKeyDown,
  className = '',
  ariaLabel,
}: TokenInputProps) {
  const focusClasses = error
    ? 'border-red-500 text-red-600 dark:text-red-400 focus:border-red-500 focus:shadow-[0_0_10px_rgba(239,68,68,0.25)]'
    : 'border-zinc-300 text-zinc-900 focus:border-emerald-600 focus:shadow-[0_0_10px_rgba(16,185,129,0.2)] dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-emerald-400 dark:focus:shadow-[0_0_12px_rgba(16,185,129,0.3)]'

  return (
    <div className={`relative w-full min-w-0 ${className}`}>
      <div className={`absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none ${error ? 'text-red-500 dark:text-red-400' : 'text-zinc-400 dark:text-zinc-500'}`}>
        <PrefixIcon size={16} strokeWidth={1.75} />
      </div>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        onKeyDown={onKeyDown}
        aria-label={ariaLabel}
        className={[
          'w-full min-w-0 pl-9 pr-3 py-2.5',
          'bg-zinc-50 dark:bg-zinc-900/80 border rounded-sm',
          'text-base sm:text-sm font-mono tracking-widest',
          'placeholder:text-zinc-400 dark:placeholder:text-zinc-600',
          'focus:outline-none focus:ring-1 focus:ring-emerald-500/30',
          'transition-all duration-100 ease-out',
          disabled ? 'opacity-40 cursor-not-allowed' : '',
          focusClasses,
        ].join(' ')}
      />
      {error && (
        <span className="block mt-1 text-[10px] text-red-600 dark:text-red-400">{error}</span>
      )}
    </div>
  )
}

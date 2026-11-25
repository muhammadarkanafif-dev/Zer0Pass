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
    ? 'border-red-500 text-red-600 dark:text-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20'
    : 'border-zinc-200 text-zinc-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-emerald-500'

  return (
    <div className={`relative w-full min-w-0 ${className}`}>
      <div className={`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none ${error ? 'text-red-500 dark:text-red-400' : 'text-zinc-400 dark:text-zinc-500'}`}>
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
          'w-full min-w-0 pl-10 pr-3.5 py-2.5 h-11',
          'bg-zinc-50 dark:bg-zinc-800/60 border rounded-lg',
          'text-base sm:text-sm font-mono tabular-nums tracking-widest uppercase',
          'placeholder:text-zinc-400 dark:placeholder:text-zinc-500 placeholder:normal-case placeholder:tracking-normal',
          'focus:outline-none transition-all duration-150',
          disabled ? 'opacity-40 cursor-not-allowed' : '',
          focusClasses,
        ].join(' ')}
      />
      {error && (
        <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}
    </div>
  )
}

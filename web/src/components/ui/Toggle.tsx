'use client'

import { cn } from '@/lib/utils'

/** 自绘开关（禁原生 checkbox 外观）。 */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[28px] w-[46px] shrink-0 items-center rounded-full transition-colors',
        checked ? 'bg-[var(--brand)]' : 'bg-[var(--ios-fill)]',
        disabled && 'opacity-50',
      )}
    >
      <span
        className={cn(
          'inline-block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-[20px]' : 'translate-x-[2px]',
        )}
      />
    </button>
  )
}

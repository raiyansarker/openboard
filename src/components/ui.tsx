import type { ComponentProps } from 'react'
import { twMerge } from 'tailwind-merge'

const variants = {
  primary:
    'bg-charcoal bg-[linear-gradient(165deg,#ffffff1c,transparent_60%,#0001)] text-white shadow-xs inset-ring-1 inset-ring-black/5 enabled:hover:bg-ink',
  secondary:
    'border border-line bg-white bg-[linear-gradient(165deg,#fff9,transparent_60%,#25252308)] text-ink shadow-xs enabled:hover:bg-soft aria-expanded:border-accent/30 aria-expanded:bg-accent/5 aria-expanded:text-accent',
  destructive: 'bg-danger text-white enabled:hover:bg-red-800',
  text: 'min-h-0 p-0 text-[13px] text-accent enabled:hover:underline',
  icon: 'size-8 rounded-lg p-0 text-muted enabled:hover:bg-ink/5 enabled:hover:text-ink',
  danger: 'size-8 rounded-lg p-0 text-muted enabled:hover:bg-rose-50 enabled:hover:text-danger',
}

export function buttonStyle(variant: keyof typeof variants = 'primary', extra?: string) {
  return twMerge(
    'inline-flex min-h-8.5 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition-colors',
    variants[variant],
    ['primary', 'secondary', 'destructive'].includes(variant) &&
      'pressable pointer-coarse:min-h-10',
    (variant === 'icon' || variant === 'danger') && 'min-h-0',
    extra,
  )
}

export function Button({
  variant,
  className,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & {
  variant?: keyof typeof variants
}) {
  return <button type={type} className={buttonStyle(variant, className)} {...rest} />
}

export function PanelForm({ className, ...rest }: ComponentProps<'form'>) {
  return <form className={twMerge('flex flex-col gap-5', className)} {...rest} />
}

export function CenterPage({ children }: ComponentProps<'main'>) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center [&>h1]:font-display [&>h1]:text-2xl [&>h1]:font-semibold [&>p]:text-muted">
      {children}
    </main>
  )
}

export function Hint({ children }: ComponentProps<'p'>) {
  return <p className="text-sm leading-relaxed text-muted wrap-anywhere">{children}</p>
}

export function CheckLine({ children, ...input }: ComponentProps<'input'>) {
  return (
    <label className="flex-row items-center gap-2.5 font-medium">
      <input type="checkbox" {...input} />
      {children}
    </label>
  )
}

import type { ComponentProps } from 'react'
import { twMerge } from 'tailwind-merge'
import { Search } from './icons'

export const controlSizes = {
  // For controls nested inside a larger field, such as the guest invitation row.
  embedded: 'min-h-8 py-1 leading-5',
  sm: 'min-h-9 py-1.5 leading-5 pointer-coarse:min-h-10',
  md: 'min-h-10 py-2 leading-5',
}
export type ControlSize = keyof typeof controlSizes

type InputProps = ComponentProps<'input'> & { controlSize?: ControlSize }

export function Input({ controlSize = 'md', className, ...props }: InputProps) {
  return (
    <input
      className={twMerge(
        controlSizes[controlSize],
        'max-w-full aria-invalid:border-danger',
        className,
      )}
      {...props}
    />
  )
}

export function SearchInput({ className, ...props }: Omit<InputProps, 'type'>) {
  return (
    <label className={twMerge('relative min-w-0', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
      <Input {...props} type="search" className="rounded-full pl-10 shadow-card" />
    </label>
  )
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea className={twMerge('max-w-full aria-invalid:border-danger', className)} {...props} />
  )
}

export function Checkbox(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <input {...props} type="checkbox" />
}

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

export function buttonStyle(
  variant: keyof typeof variants = 'primary',
  extra?: string,
  controlSize: ControlSize = 'md',
) {
  return twMerge(
    'inline-flex max-w-full items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition-colors',
    variants[variant],
    ['primary', 'secondary', 'destructive'].includes(variant) && [
      'pressable',
      controlSizes[controlSize],
    ],
    (variant === 'icon' || variant === 'danger') && 'min-h-0 shrink-0',
    extra,
  )
}

export function Button({
  variant,
  controlSize,
  className,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & {
  controlSize?: ControlSize
  variant?: keyof typeof variants
}) {
  return <button type={type} className={buttonStyle(variant, className, controlSize)} {...rest} />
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
      <Checkbox {...input} />
      {children}
    </label>
  )
}

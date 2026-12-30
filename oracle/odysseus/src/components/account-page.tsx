import type { ReactNode } from 'react'
import { boardSurface } from './board-design'
import { Calendar, Check, Empty, Half, Message, MoreHorizontal, Plus } from './icons'

export function AccountPage({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <main className="grid min-h-dvh bg-white p-4 font-account tracking-[-0.012em] lg:grid-cols-[46fr_54fr]">
      <section className="flex items-center justify-center px-2 py-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 text-center">
            <img src="/favicon.svg" alt="" width="52" height="52" className="mx-auto mb-6" />
            <h1 className="text-[clamp(1.375rem,6.5vw,1.875rem)] leading-tight font-[670] tracking-[-0.025em] [font-stretch:106%]">
              {title}
            </h1>
            <p className="mt-2 text-[15px] text-muted wrap-anywhere">{subtitle}</p>
          </div>
          {children}
        </div>
      </section>
      <BoardPreview />
    </main>
  )
}

function BoardPreview() {
  return (
    <div
      aria-hidden="true"
      style={boardSurface('dots', 'lilac')}
      className="hidden select-none items-center justify-center overflow-hidden rounded-3xl lg:flex"
    >
      <div className="grid w-[85%] max-w-[580px] grid-cols-2 gap-[4%] py-16 text-sm font-semibold tracking-[-0.01em]">
        <div className="space-y-3">
          <div className="flex items-center gap-2 px-2 pb-1">
            <Empty size={19} className="text-stone-500" />
            To do <span className="text-xs text-muted">2</span>
            <MoreHorizontal className="ml-auto" />
            <Plus />
          </div>
          <div className="card-surface overflow-hidden">
            <img className="aspect-[2.2] w-full object-cover" src="/covers/summit.svg" alt="" />
            <div className="space-y-3 p-4">
              <span className="block w-fit rounded-md bg-rose-100 px-2 py-1 text-xs text-rose-800">
                Design
              </span>
              <p>Campaign artwork</p>
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                <Calendar /> May 12 <Message className="ml-auto" />3
              </div>
            </div>
          </div>
          <div className="card-surface space-y-3 p-4">
            <span className="block w-fit rounded-md bg-sky-100 px-2 py-1 text-xs text-sky-800">
              Content
            </span>
            <p>Write launch email</p>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex items-center gap-2 px-2 pb-1">
            <Half size={19} className="text-accent" />
            In progress <span className="text-xs text-muted">2</span>
            <MoreHorizontal className="ml-auto" />
            <Plus />
          </div>
          <div className="card-surface space-y-3 p-4">
            <p>Launch checklist</p>
            <div className="h-1.5 rounded-full bg-stone-100">
              <div className="h-full w-2/3 rounded-full bg-accent" />
            </div>
            {['Review copy', 'Export assets', 'Schedule posts'].map((item, i) => (
              <div key={item} className="flex items-center gap-2 text-sm font-medium">
                {i < 2 ? (
                  <Check className="rounded bg-accent text-white" strokeWidth={2} />
                ) : (
                  <span className="size-4 rounded border border-stone-300" />
                )}
                <span className={i < 2 ? 'text-muted line-through' : undefined}>{item}</span>
              </div>
            ))}
          </div>
          <div className="relative top-5 -left-4 rotate-[5deg] space-y-3 rounded-xl border border-accent/50 bg-white p-4 shadow-panel">
            <span className="block w-fit rounded-md bg-violet-100 px-2 py-1 text-xs text-violet-800">
              Product
            </span>
            <p>Update landing page</p>
            <div className="flex items-center gap-1.5 text-xs text-muted">
              <Message /> 5
            </div>
            <div className="absolute top-[78%] left-[62%] -rotate-[5deg] text-[#714bdd]">
              <svg
                width="27"
                height="30"
                viewBox="0 0 27 30"
                className="drop-shadow-sm"
                aria-hidden="true"
              >
                <path
                  d="M2 4Q1 1 4 2L24 16Q26 18 23 19L14 20L9 28Q7 30 6 26Z"
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="2"
                />
              </svg>
              <span className="ml-5 block rounded-full rounded-tl-sm bg-current px-3 py-1 text-[13px] shadow-sm">
                <span className="text-white">Maya</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

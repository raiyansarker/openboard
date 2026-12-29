import { Outlet, useMatches, useRouteContext } from '@tanstack/react-router'
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BoardActions,
  BoardPill,
  type BoardTools,
  HomeActions,
  type HomeTools,
  ShareBoard,
} from './navigation-actions'
import { SettingsGuard } from './settings-draft'
import { ToolRail } from './tool-rail'
import { WorkspaceMenus } from './workspace-menus'

type Navigation = {
  setBoardTools: (tools: BoardTools | null) => void
  homeTools: { current: HomeTools | null }
  header: HTMLElement | null
  home: { current: (() => void) | null }
}

const NavigationContext = createContext<Navigation | null>(null)

// The rail renders on the server. Routes attach their handlers after hydration.
// The live header uses a portal so its picker can read the board context.
export function useNavigationSlots() {
  const slots = useContext(NavigationContext)
  if (!slots) throw new Error('Missing workspace layout')
  return {
    home: slots.home,
    homeTools: slots.homeTools,
    setBoardTools: slots.setBoardTools,
    header: (children: ReactNode) => slots.header && createPortal(children, slots.header),
  }
}

export function WorkspaceLayout() {
  const { viewer } = useRouteContext({ from: '__root__' })
  // Use the displayed match so pending loaders leave the current tools in place.
  const path = useMatches({
    select: (matches) => matches.at(-1)?.pathname.replace(/\/$/, '') || '/',
  })
  if (!viewer || path.startsWith('/invitations/')) return <Outlet />
  return (
    <SettingsGuard>
      <NavigationFrame path={path} />
    </SettingsGuard>
  )
}

function NavigationFrame({ path }: { path: string }) {
  const board = /^\/b\/[^/]+\/?$/.test(path)
  const initialBoard = useMatches({
    select: (matches) => {
      const match = matches.at(-1)
      if (match?.routeId !== '/b/$boardId') return
      const data = match.loaderData
      return data && 'board' in data ? { id: data.board.id, title: data.board.title } : undefined
    },
  })
  const [header, setHeader] = useState<HTMLElement | null>(null)
  const [boardTools, setBoardTools] = useState<BoardTools | null>(null)
  const homeTools = useRef<HomeTools | null>(null)
  const home = useRef<(() => void) | null>(null)
  const [openPath, setOpenPath] = useState<string>()
  const close = () => setOpenPath(undefined)
  const content = useRef<HTMLDivElement>(null)
  const previousPath = useRef(path)
  useLayoutEffect(() => {
    if (path === previousPath.current) return
    previousPath.current = path
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = content.current?.animate([{ opacity: 0.55 }, { opacity: 1 }], {
      duration: 190,
      easing: 'ease-out',
    })
    return () => animation?.cancel()
  }, [path])
  return (
    <NavigationContext value={{ header, setBoardTools, home, homeTools }}>
      <header
        ref={setHeader}
        className="workspace-header relative z-20 grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3.5 font-account md:h-19 md:px-5"
      >
        <ToolRail
          scope={board ? 'Board' : 'Workspace'}
          onHome={() => home.current?.()}
          mobileOpen={openPath === path}
          setMobileOpen={(open) => setOpenPath(open ? path : undefined)}
          path={path}
        >
          {path === '/' && <HomeActions tools={homeTools} close={close} />}
          {initialBoard && (
            <BoardActions boardId={initialBoard.id} tools={boardTools} close={close} />
          )}
        </ToolRail>
        {board ? (
          !header &&
          initialBoard && (
            <>
              <BoardPill title={initialBoard.title} />
              <div className="justify-self-end">
                <ShareBoard />
              </div>
            </>
          )
        ) : (
          <WorkspaceMenus path={path} />
        )}
      </header>
      <div ref={content} className={board ? '-mt-16 md:-mt-19' : path === '/' ? '' : 'md:px-16'}>
        <Outlet />
      </div>
    </NavigationContext>
  )
}

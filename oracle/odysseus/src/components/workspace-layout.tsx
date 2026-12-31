import { Outlet, useMatches, useRouteContext } from '@tanstack/react-router'
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  BoardActions,
  BoardPill,
  type BoardTools,
  ChatTrigger,
  HomeActions,
  type HomeTools,
  ShareBoard,
} from './navigation-actions'
import { DisplayDensity } from './display-density'
import { SettingsGuard } from './settings-draft'
import { ToolRail } from './tool-rail'
import { WorkspaceMenus } from './workspace-menus'

type Navigation = {
  setBoardTools: (tools: BoardTools | null) => void
  homeTools: { current: HomeTools | null }
  sidebar: HTMLDivElement | null
  actions: HTMLDivElement | null
  home: { current: (() => void) | null }
}

const NavigationContext = createContext<Navigation | null>(null)

// The rail and switcher stay mounted from the server render. Only the controls
// that need the live board context (presence, chat and sharing) use the portal.
export function useNavigationSlots() {
  const slots = useContext(NavigationContext)
  if (!slots) throw new Error('Missing workspace layout')
  return {
    home: slots.home,
    homeTools: slots.homeTools,
    setBoardTools: slots.setBoardTools,
    sidebar: (children: ReactNode) => slots.sidebar && createPortal(children, slots.sidebar),
    actions: (children: ReactNode) => slots.actions && createPortal(children, slots.actions),
  }
}

export function WorkspaceLayout() {
  const { viewer, navigation } = useRouteContext({ from: '__root__' })
  // Use the displayed match so pending loaders leave the current tools in place.
  const path = useMatches({
    select: (matches) => matches.at(-1)?.pathname.replace(/\/$/, '') || '/',
  })
  if (!viewer || !navigation || path.startsWith('/invitations/') || path === '/agents/authorize')
    return <Outlet />
  return (
    <SettingsGuard>
      <DisplayDensity
        enabled={path !== '/'}
        key={navigation.account.id}
        accountId={navigation.account.id}
      >
        <NavigationFrame path={path} />
      </DisplayDensity>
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
  const [sidebar, setSidebar] = useState<HTMLDivElement | null>(null)
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [boardTools, setBoardTools] = useState<BoardTools | null>(null)
  // While changing boards, keep the pill mounted with the destination's
  // title. Never reuse the previous board's actions or picker.
  const tools = boardTools?.boardId === initialBoard?.id ? boardTools : null
  const homeTools = useRef<HomeTools | null>(null)
  const home = useRef<(() => void) | null>(null)
  const slots = useMemo(
    () => ({ actions, sidebar, setBoardTools, home, homeTools }),
    [actions, sidebar],
  )
  const [openPath, setOpenPath] = useState<string>()
  const close = () => setOpenPath(undefined)
  const content = useRef<HTMLDivElement>(null)
  const previousPath = useRef(path)
  useLayoutEffect(() => {
    if (path === previousPath.current) return
    const fromBoard = /^\/b\/[^/]+$/.test(previousPath.current)
    previousPath.current = path
    if (fromBoard && board) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = content.current?.animate([{ opacity: 0.55 }, { opacity: 1 }], {
      duration: 190,
      easing: 'ease-out',
    })
    return () => animation?.cancel()
  }, [path, board])
  return (
    <NavigationContext value={slots}>
      <div className={board ? 'board-frame flex h-dvh overflow-hidden' : 'contents'}>
        <div className={board ? 'board-pane min-w-0 flex-1' : 'contents'}>
          <header className="workspace-header relative z-20 grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3.5 font-account md:h-19 md:px-5">
            <ToolRail
              scope={board ? 'Board' : 'Workspace'}
              onHome={() => home.current?.()}
              mobileOpen={openPath === path}
              setMobileOpen={(open) => setOpenPath(open ? path : undefined)}
              path={path}
            >
              {path === '/' && <HomeActions tools={homeTools} close={close} />}
              {initialBoard && (
                <BoardActions boardId={initialBoard.id} tools={tools} close={close} />
              )}
            </ToolRail>
            {board ? (
              initialBoard && (
                <>
                  {(!actions || boardTools) && (
                    <BoardPill initialTitle={initialBoard.title} tools={tools} />
                  )}
                  <div
                    ref={setActions}
                    className="col-start-3 flex items-center gap-2 justify-self-end sm:gap-4"
                  >
                    {!actions && (
                      <>
                        <span role="status" data-status="connecting" />
                        <ChatTrigger />
                        <ShareBoard />
                      </>
                    )}
                  </div>
                </>
              )
            ) : (
              <WorkspaceMenus path={path} />
            )}
          </header>
          <div
            ref={content}
            className={
              board ? '@container -mt-16 overflow-clip md:-mt-19' : path === '/' ? '' : 'md:px-16'
            }
          >
            <Outlet />
          </div>
        </div>
        {board && <div ref={setSidebar} className="shrink-0" />}
      </div>
    </NavigationContext>
  )
}

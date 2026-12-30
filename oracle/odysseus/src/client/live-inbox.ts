import { workspaceSocket, type LiveSocket } from './workspace-socket'
// One visible tab owns the membership's inbox socket. Other tabs only
// exchange invalidations, never notification content or credentials.
export function liveInbox(member: string, refresh: () => void) {
  const name = 'openboard:inbox:' + member
  const channel =
    typeof BroadcastChannel === 'function' && navigator.locks ? new BroadcastChannel(name) : null
  let stop: (() => void) | undefined
  let watchdog: number | undefined
  function announce(event: 'changed' | 'alive') {
    // BroadcastChannel has no targetOrigin argument.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel?.postMessage(event)
  }
  function changed() {
    refresh()
    announce('changed')
  }
  function heartbeat() {
    clearTimeout(watchdog)
    watchdog = window.setTimeout(() => {
      refresh()
      heartbeat()
    }, 45000)
  }
  channel?.addEventListener('message', ({ data }) => {
    if (document.hidden) return
    if (data === 'changed') refresh()
    heartbeat()
  })

  function connect(signal: AbortSignal) {
    if (signal.aborted) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let socket: LiveSocket | undefined
      let retry: number | undefined
      let interval: number | undefined
      let delay = 1000
      function clear() {
        clearTimeout(retry)
        clearInterval(interval)
        const previous = socket
        socket = undefined
        previous?.close()
      }
      function reconnect() {
        clear()
        if (signal.aborted) return
        retry = window.setTimeout(start, delay + Math.random() * 500)
        delay = Math.min(delay * 2, 30000)
      }
      function start() {
        if (signal.aborted) return
        const url = new URL('/api/inbox/live', location.href)
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        url.searchParams.set('member', member)
        let ws: LiveSocket
        try {
          ws = workspaceSocket(url, member)
        } catch {
          reconnect()
          return
        }
        socket = ws
        retry = window.setTimeout(reconnect, 12000)
        let last = Date.now()
        ws.addEventListener('open', () => {
          if (socket !== ws) return
          clearTimeout(retry)
          delay = 1000
          last = Date.now()
          heartbeat()
          changed()
          interval = window.setInterval(() => {
            if (Date.now() - last > 40000 || ws.readyState !== WebSocket.OPEN) reconnect()
            else ws.send('ping')
          }, 18000)
        })
        ws.addEventListener('message', ({ data }) => {
          if (socket !== ws) return
          last = Date.now()
          heartbeat()
          if (data === 'changed') changed()
          else if (data === 'pong') announce('alive')
        })
        ws.addEventListener('close', () => {
          if (socket === ws) reconnect()
        })
      }
      signal.addEventListener(
        'abort',
        () => {
          clear()
          resolve()
        },
        { once: true },
      )
      start()
    })
  }
  function pause() {
    stop?.()
    stop = undefined
    clearTimeout(watchdog)
  }
  function resume() {
    if (document.hidden) {
      pause()
      return
    }
    if (stop) return
    const owner = new AbortController()
    stop = () => owner.abort()
    const { signal } = owner
    heartbeat()
    if (channel) {
      void navigator.locks
        .request(name, { signal }, () => connect(signal))
        .catch(() => {
          if (!signal.aborted) void connect(signal)
        })
    } else void connect(signal)
  }
  resume()
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', pause)
  return () => {
    pause()
    channel?.close()
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('pagehide', pause)
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', pause)
  }
}

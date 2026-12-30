import workerUrl from './workspace-worker.ts?sharedworker&url'

export interface LiveSocket {
  readonly readyState: number
  send(data: string): void
  close(): void
  addEventListener<K extends 'open' | 'close' | 'message'>(
    name: K,
    handler: (event: WebSocketEventMap[K]) => void,
  ): void
}

let shared = true
export function workspaceSocket(
  url: URL,
  member: string | undefined,
  board: string | null = null,
): LiveSocket {
  if (!shared || !member || typeof SharedWorker === 'undefined') return new WebSocket(url)
  try {
    const worker = new SharedWorker(workerUrl, { name: 'openboard:' + member, type: 'module' })
    const { port } = worker
    const events = new EventTarget()
    let state: number = WebSocket.CONNECTING
    function post(frame: unknown) {
      // A MessagePort sends only to the worker at the other end.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      port.postMessage(frame)
    }
    // A blocked worker may never emit an error. Let the normal reconnect
    // path fall back to a direct room connection before its handshake expires.
    const watchdog = window.setTimeout(() => {
      if (state !== WebSocket.CONNECTING) return
      shared = false
      post({ type: 'close' })
      finish(1011)
    }, 8500)
    function finish(code: number) {
      clearTimeout(watchdog)
      if (state === WebSocket.CLOSED) return
      state = WebSocket.CLOSED
      port.close()
      events.dispatchEvent(new CloseEvent('close', { code }))
    }
    worker.addEventListener('error', () => {
      shared = false
      finish(1011)
    })
    port.addEventListener('message', ({ data }) => {
      if (state === WebSocket.CLOSED) return
      if (data.type === 'open') {
        clearTimeout(watchdog)
        state = WebSocket.OPEN
        events.dispatchEvent(new Event('open'))
      } else if (data.type === 'message')
        events.dispatchEvent(new MessageEvent('message', { data: data.data }))
      else if (data.type === 'close') {
        if (state === WebSocket.CONNECTING && data.code !== 1008) shared = false
        finish(data.code)
      }
    })
    port.start()
    post({ type: 'subscribe', member, board, since: Number(url.searchParams.get('since') ?? 0) })
    return {
      get readyState() {
        return state
      },
      addEventListener(name, handler) {
        events.addEventListener(name, handler as EventListener)
      },
      send(data) {
        if (state === WebSocket.OPEN) post({ type: 'send', data })
      },
      close() {
        if (state === WebSocket.CLOSED) return
        post({ type: 'close' })
        finish(1000)
      },
    }
  } catch {
    shared = false
    return new WebSocket(url)
  }
}

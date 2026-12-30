// Each port represents one logical subscription. The worker is named by
// membership, so switching workspaces cannot reuse the old connection.
const ports = new Map<string, { port: MessagePort; last: number; subscribe: string }>()
let live: WebSocket | undefined

function notify(port: MessagePort, event: unknown) {
  // MessagePort is a private channel with no targetOrigin parameter.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  port.postMessage(event)
}

function release(key: string, code: number) {
  const item = ports.get(key)
  if (!item) return
  ports.delete(key)
  notify(item.port, { type: 'close', code })
  item.port.close()
  if (!ports.size) {
    live?.close()
    live = undefined
  }
}

function start(member: string) {
  const url = new URL('/api/workspace/live', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('member', member)
  const socket = new WebSocket(url)
  live = socket
  socket.addEventListener('open', () => {
    if (live !== socket) return
    for (const item of ports.values()) socket.send(item.subscribe)
  })
  socket.addEventListener('message', (event) => {
    if (live !== socket) return
    const message = JSON.parse(event.data)
    const item = ports.get(message.key)
    if (!item) return
    if (message.type === 'close') release(message.key, message.code)
    else notify(item.port, message)
  })
  socket.addEventListener('close', (event) => {
    if (live !== socket) return
    live = undefined
    for (const key of ports.keys()) release(key, event.code)
  })
}
function unsubscribe(key: string) {
  if (live?.readyState === WebSocket.OPEN) live.send(JSON.stringify({ type: 'close', key }))
  release(key, 1000)
}
self.addEventListener('connect', (event: Event) => {
  const port = (event as MessageEvent).ports[0]
  if (!port) return
  const key = crypto.randomUUID()
  port.addEventListener('message', ({ data }) => {
    if (data.type === 'subscribe' && !ports.has(key)) {
      const subscribe = JSON.stringify({
        type: 'subscribe',
        key,
        board: data.board,
        since: data.since,
      })
      ports.set(key, { port, last: Date.now(), subscribe })
      if (!live) start(data.member)
      else if (live.readyState === WebSocket.OPEN) live.send(subscribe)
      return
    }
    const item = ports.get(key)
    if (!item) return
    item.last = Date.now()
    if (data.type === 'close') unsubscribe(key)
    else if (live?.readyState === WebSocket.OPEN)
      live.send(JSON.stringify({ type: 'send', key, data: data.data }))
  })
  port.start()
})
// A crashed tab never sends its closing message.
setInterval(() => {
  for (const [key, item] of ports) if (Date.now() - item.last > 120000) unsubscribe(key)
}, 30000)

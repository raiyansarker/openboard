// One visible tab polls the inbox and tells its siblings, so a browser with
// many tabs still makes one request per interval. Tabs only exchange
// invalidations, never notification content or credentials.
const interval = 20_000

export function inboxWatch(member: string, refresh: () => void) {
  const name = 'openboard:inbox:' + member
  const channel =
    typeof BroadcastChannel === 'function' && navigator.locks ? new BroadcastChannel(name) : null
  let stop: (() => void) | undefined
  function changed() {
    refresh()
    // BroadcastChannel has no targetOrigin argument.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel?.postMessage('changed')
  }
  channel?.addEventListener('message', ({ data }) => {
    if (document.hidden || data !== 'changed') return
    refresh()
  })

  // Elected tabs read once immediately and then once per interval. Holding the
  // Web Lock for the life of the tab keeps everyone else from polling too.
  function poll(signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      let timer: number | undefined
      function tick() {
        if (signal.aborted) return
        changed()
        timer = window.setTimeout(tick, interval)
      }
      tick()
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })
  }
  function pause() {
    stop?.()
    stop = undefined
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
    if (channel) {
      void navigator.locks
        .request(name, { signal }, () => poll(signal))
        .catch(() => {
          if (!signal.aborted) void poll(signal)
        })
    } else void poll(signal)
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

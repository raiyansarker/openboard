import { request } from './http'

// How often the leading tab asks whether the inbox changed. The board socket
// already carries board edits, so this only has to notice notifications, and a
// notification a few seconds late is not worth a permanent connection per tab.
const interval = 20_000

// One visible tab owns the membership's inbox check. Other tabs only exchange
// invalidations, never notification content or credentials.
//
// The check is the unread count: it moves when a notice arrives, is read in
// another tab, or disappears with its card, so one small request covers every
// way the inbox changes.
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
      // The count this tab last acted on. Until a first read lands there is
      // nothing to compare against, so the opening read only sets the
      // baseline: the screen that mounted this already has fresh data.
      let seen: number | undefined
      let timer: number | undefined
      function schedule() {
        clearTimeout(timer)
        if (signal.aborted) return
        timer = window.setTimeout(poll, interval)
      }
      function poll() {
        if (signal.aborted) return
        if (document.hidden) {
          // A hidden tab stops asking; resuming polls once immediately.
          schedule()
          return
        }
        void request<number>('/api/notifications/unread?member=' + encodeURIComponent(member))
          .then((count) => {
            if (signal.aborted) return
            heartbeat()
            if (seen === undefined) seen = count
            else if (seen !== count) {
              seen = count
              changed()
            }
          })
          // A failed check is not worth reporting: the next one retries, and
          // an offline browser says so in the screen it already shows.
          .catch(() => {})
          .finally(schedule)
      }
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
      poll()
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

import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { api, type Snapshot, Unauthorized } from './api'

export function useBoardLive(
  id: string | undefined,
  setView: Dispatch<SetStateAction<Snapshot | undefined>>,
) {
  useEffect(() => {
    if (!id) return
    let disposed = false
    let retry: number | undefined
    let delay = 500
    let socket: WebSocket
    const path = 'boards/' + id
    function connect() {
      const url = new URL('/api/' + path + '/live', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const current = new WebSocket(url)
      socket = current
      current.onmessage = async (event) => {
        if (JSON.parse(event.data).type !== 'revision') return
        try {
          const next = await api<Snapshot>(path)
          if (disposed || socket !== current) return
          delay = 500
          setView((view) =>
            view && view.board.id === id && next.board.revision > view.board.revision ? next : view,
          )
        } catch (error) {
          if (disposed || socket !== current) return
          if (error instanceof Unauthorized) location.reload()
          current.close()
        }
      }
      current.onclose = (event) => {
        if (disposed) return
        if (event.code === 1008) return location.reload()
        retry = window.setTimeout(connect, delay)
        delay = Math.min(15000, delay * 2)
      }
    }
    connect()
    return () => {
      disposed = true
      window.clearTimeout(retry)
      socket.close()
    }
  }, [id, setView])
}

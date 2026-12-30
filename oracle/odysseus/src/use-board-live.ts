import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { api, type Role, type Snapshot } from './api'
import {
  applyEvent,
  type BoardCommand,
  type BoardEvent,
  type Participant,
  type RoomMessage,
} from './board-events'

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline'

export function useBoardLive(id: string) {
  const cache = useQueryClient()
  const path = 'boards/' + encodeURIComponent(id)
  const [people, setPeople] = useState<Participant[]>([])
  const [access, setAccess] = useState<{ memberId: string; role: Role }>()
  const [status, setStatus] = useState<Connection>('connecting')
  const board = useQuery({
    queryKey: ['board', id],
    queryFn: () => api<Snapshot>(path),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
  })
  const loaded = board.error ? undefined : board.data?.board.id
  const merge = useCallback(
    (event: BoardEvent) => {
      const key = ['board', id]
      const current = cache.getQueryData<Snapshot>(key)
      if (!current) return true
      const next = applyEvent(current, event)
      if (!next) return false
      if (next !== current) {
        cache.setQueryData(key, next)
        void cache.invalidateQueries({ queryKey: ['boards'] })
      }
      return true
    },
    [cache, id],
  )

  useEffect(() => {
    if (!loaded) return
    const key = ['board', id]
    const latest = () => cache.getQueryData<Snapshot>(key)?.board.revision
    let socket: WebSocket | undefined
    let retry: number | undefined
    let watchdog: number | undefined
    let failures = 0
    let disposed = false

    function disconnect() {
      clearTimeout(retry)
      clearTimeout(watchdog)
      const closing = socket
      socket = undefined
      closing?.close()
      setPeople([])
      setAccess(undefined)
    }

    async function reconnect(refresh = false) {
      disconnect()
      if (disposed) return
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      setStatus('reconnecting')
      if (refresh || ++failures % 3 === 0) {
        await cache.refetchQueries({ queryKey: key, exact: true })
        if (disposed || socket) return
        const error = cache.getQueryState(key)?.error
        if (error) return
      }
      retry = window.setTimeout(
        connect,
        refresh ? 0 : Math.min(15000, 400 * 2 ** Math.min(failures, 6)) + Math.random() * 200,
      )
    }

    function connect() {
      const since = latest()
      if (disposed || socket || since === undefined) return
      clearTimeout(retry)
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      const url = new URL('/api/' + path + '/live', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('since', String(since))
      const current = new WebSocket(url)
      socket = current
      function arm() {
        clearTimeout(watchdog)
        watchdog = window.setTimeout(() => {
          if (socket === current) void reconnect()
        }, 50000)
      }
      arm()
      current.onmessage = (event) => {
        if (socket !== current || disposed) return
        arm()
        let message: RoomMessage
        try {
          message = JSON.parse(event.data)
        } catch {
          void reconnect(true)
          return
        }
        switch (message.type) {
          case 'access':
            setAccess(message)
            break
          case 'presence':
            setPeople(message.people)
            break
          case 'change':
            if (!merge(message)) void reconnect(true)
            break
          case 'refresh':
            void reconnect(true)
            break
          case 'ready':
            if ((latest() ?? -1) < message.revision) {
              void reconnect(true)
              break
            }
            failures = 0
            setStatus('live')
        }
      }
      current.onclose = (event) => {
        if (socket !== current || disposed) return
        void reconnect(event.code === 1008)
      }
    }
    function pause() {
      disconnect()
      setStatus('offline')
    }
    connect()
    window.addEventListener('offline', pause)
    window.addEventListener('online', connect)
    window.addEventListener('pagehide', pause)
    window.addEventListener('pageshow', connect)
    return () => {
      disposed = true
      disconnect()
      window.removeEventListener('offline', pause)
      window.removeEventListener('online', connect)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('pageshow', connect)
    }
  }, [cache, id, loaded, merge, path])

  async function submit(command: BoardCommand) {
    const change = await api<BoardEvent>(path, command)
    if (!merge(change)) await cache.refetchQueries({ queryKey: ['board', id], exact: true })
    return change
  }
  return { board, submit, people, status, access }
}

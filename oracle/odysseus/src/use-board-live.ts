import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type Snapshot } from './api'
import {
  applyEvent,
  type BoardCommand,
  type BoardEvent,
  type Participant,
  type RoomMessage,
} from './board-events'

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline'

function denied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status)
}

export function useBoardLive(id: string) {
  const cache = useQueryClient()
  const path = 'boards/' + encodeURIComponent(id)
  const [people, setPeople] = useState<Participant[]>([])
  const [status, setStatus] = useState<Connection>('connecting')
  const board = useQuery({
    queryKey: ['board', id],
    queryFn: async () => {
      const next = await api<Snapshot>(path)
      // A newer acknowledgment may already have landed while this snapshot was in flight.
      const current = cache.getQueryData<Snapshot>(['board', id])
      return current && current.board.revision > next.board.revision
        ? { ...current, access: next.access }
        : next
    },
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
  })
  const view = denied(board.error) ? undefined : board.data
  const loaded = view?.board.id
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
    }

    async function reconnect(refresh = false) {
      disconnect()
      if (disposed) return
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      setStatus('reconnecting')
      failures++
      if (refresh || failures % 3 === 0) {
        await cache.refetchQueries({ queryKey: key, exact: true })
        if (disposed || socket) return
        const error = cache.getQueryState(key)?.error
        if (denied(error)) return
        if (error) refresh = false
      }
      retry = window.setTimeout(
        connect,
        refresh && failures === 1
          ? 0
          : Math.min(15000, 400 * 2 ** Math.min(failures, 6)) + Math.random() * 200,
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
          case 'access': {
            const snapshot = cache.getQueryData<Snapshot>(key)
            if (!snapshot) break
            const { memberId, role, can } = message
            if (snapshot.access.role !== role || snapshot.access.id !== memberId) {
              void cache.invalidateQueries({ queryKey: ['organizations'] })
              void cache.invalidateQueries({ queryKey: ['members', snapshot.organizationId] })
            }
            cache.setQueryData(key, { ...snapshot, access: { id: memberId, role, can } })
            break
          }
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
    const refresh = () => cache.refetchQueries({ queryKey: ['board', id], exact: true })
    try {
      const change = await api<BoardEvent>(path, command)
      if (change.change.kind === 'board.delete') {
        void cache.invalidateQueries({ queryKey: ['boards'] })
      } else if (!merge(change)) await refresh()
      return change
    } catch (error) {
      if (error instanceof ApiError && [403, 404, 409].includes(error.status)) await refresh()
      throw error
    }
  }
  return { board, view, submit, people, status }
}

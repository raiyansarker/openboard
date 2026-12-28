import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command } from '../domain/commands'
import type { BoardEvent, RoomMessage, Snapshot } from '../domain/model'
import { applyEvent } from '../domain/sync'
import { ApiError, api, type PhotoFiles } from './api'

export function useBoard(initial: Snapshot) {
  const [state, setState] = useState(initial)
  const latest = useRef(initial)
  const deleted = useRef(false)
  const [online, setOnline] = useState(0)
  const [status, setStatus] = useState<'connecting' | 'live' | 'offline' | 'deleted'>('connecting')
  const boardId = initial.board.id
  const reconnect = useRef<() => void>(() => {})

  const receive = useCallback((event: BoardEvent) => {
    const next = applyEvent(latest.current, event)
    if (next === 'deleted') {
      deleted.current = true
      setStatus('deleted')
    } else if (next === 'gap') reconnect.current()
    else if (next !== latest.current) {
      latest.current = next
      setState(next)
    }
  }, [])

  useEffect(() => {
    let stopped = false
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout>
    let pulse: ReturnType<typeof setInterval>
    let attempts = 0
    let lastActivity = Date.now()

    function disconnect() {
      clearTimeout(retry)
      clearInterval(pulse)
      const previous = socket
      socket = undefined
      previous?.close()
    }

    function retryLater() {
      disconnect()
      if (stopped || deleted.current) return
      setStatus('offline')
      const wait = Math.min(15000, 400 * 2 ** attempts++) + Math.random() * 350
      retry = setTimeout(connect, wait)
    }

    async function refresh(client: WebSocket, backoff = false) {
      try {
        const snapshot = await api.read(boardId)
        if (client !== socket) return
        if (snapshot.board.revision >= latest.current.board.revision) {
          latest.current = snapshot
          setState(snapshot)
        }
        // Connect from the snapshot's revision to catch writes during the read.
        if (backoff) retryLater()
        else connect()
      } catch (error) {
        if (client !== socket) return
        if (error instanceof ApiError && error.status === 404) {
          disconnect()
          deleted.current = true
          setStatus('deleted')
        } else retryLater()
      }
    }

    function connect() {
      disconnect()
      if (stopped || deleted.current) return
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      const url = new URL(`/api/boards/${boardId}/live`, window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('since', String(latest.current.board.revision))
      const client = new WebSocket(url)
      socket = client
      client.onopen = () => {
        if (client !== socket) return
        lastActivity = Date.now()
        pulse = setInterval(() => {
          if (Date.now() - lastActivity > 50000) return retryLater()
          if (client.readyState === WebSocket.OPEN) client.send('ping')
        }, 20000)
      }
      client.onmessage = ({ data }) => {
        if (socket !== client) return
        lastActivity = Date.now()
        if (data === 'pong') return
        const message: RoomMessage = JSON.parse(data)
        switch (message.type) {
          case 'change':
            receive(message)
            if (message.change.kind === 'board.delete') disconnect()
            break
          case 'presence':
            setOnline(message.count)
            break
          case 'ready':
            if (message.revision > latest.current.board.revision) return void refresh(client)
            attempts = 0
            setStatus('live')
            break
          case 'refresh':
            void refresh(client)
            break
        }
      }
      client.onclose = () => {
        if (socket !== client) return
        // A board can be deleted while this tab is offline. A failed upgrade
        // doesn't expose its HTTP status to the browser.
        if (attempts % 3 === 1) void refresh(client, true)
        else retryLater()
      }
    }

    function resume(event: Event) {
      if (event instanceof PageTransitionEvent && !event.persisted) return
      if (
        document.visibilityState === 'visible' &&
        socket?.readyState !== WebSocket.CONNECTING &&
        (socket?.readyState !== WebSocket.OPEN || Date.now() - lastActivity > 50000)
      )
        connect()
    }

    function offline() {
      if (deleted.current) return
      disconnect()
      setStatus('offline')
    }

    reconnect.current = connect
    // Defer the handshake until React has committed the mounted page. This
    // avoids opening an orphan socket during Strict Mode's effect rehearsal.
    retry = setTimeout(connect, 0)
    window.addEventListener('online', connect)
    window.addEventListener('offline', offline)
    window.addEventListener('pagehide', disconnect)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      stopped = true
      disconnect()
      window.removeEventListener('online', connect)
      window.removeEventListener('offline', offline)
      window.removeEventListener('pagehide', disconnect)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [boardId, receive])

  useEffect(() => {
    document.title = `${state.board.title} · OpenBoard`
  }, [state.board.title])

  const submit = useCallback(
    async (command: Command, files?: PhotoFiles) => {
      const event = await api.change(boardId, command, files)
      receive(event)
      return event
    },
    [boardId, receive],
  )

  return { ...state, submit, status, online }
}

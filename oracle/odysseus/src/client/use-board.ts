import { avatarColor } from '../domain/model'
import { useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command } from '../domain/commands'
import type {
  BoardEvent,
  ChatMention,
  ChatMessage,
  Participant,
  RoomMessage,
  Snapshot,
} from '../domain/model'
import { can } from '../domain/permissions'
import { applyEvent } from '../domain/sync'
import { ApiError, api, type PhotoFiles } from './api'
import { useBoardRoster } from './use-board-roster'

function chatEntry(entry: ChatMessage): ChatMessage {
  return { ...entry, color: avatarColor(entry.memberId) }
}

export type BoardEnd = 'deleted' | 'signed-out' | 'unavailable'

export function useBoard(
  initial: Snapshot,
  viewer: { id: string; role: string } | null | undefined,
) {
  const router = useRouter()
  const role = viewer?.role
  const memberId = viewer?.id
  const [state, setState] = useState(initial)
  const latest = useRef(initial)
  const ended = useRef(false)
  const [people, setPeople] = useState<Participant[]>([])
  const [chat, setChat] = useState<ChatMessage[]>([])
  // The effect owns the socket, so sending goes through the ref it keeps current.
  const channel = useRef<WebSocket>(undefined)
  const [status, setStatus] = useState<'connecting' | 'live' | 'offline' | BoardEnd>('connecting')
  const boardId = initial.board.id
  const roster = useBoardRoster(boardId, state.cards)
  const reconnect = useRef<() => void>(() => {})

  const receive = useCallback((event: BoardEvent) => {
    const next = applyEvent(latest.current, event)
    if (next === 'deleted') {
      ended.current = true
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
    let handshake: ReturnType<typeof setTimeout>
    let attempts = 0
    let lastActivity = Date.now()

    function disconnect() {
      clearTimeout(retry)
      clearTimeout(handshake)
      clearInterval(pulse)
      const previous = socket
      socket = undefined
      channel.current = undefined
      previous?.close()
    }

    function retryLater() {
      disconnect()
      if (stopped || ended.current) return
      setStatus('offline')
      const wait = Math.min(15000, 400 * 2 ** attempts++) + Math.random() * 350
      retry = setTimeout(connect, wait)
    }

    async function refresh(client: WebSocket, backoff = false) {
      try {
        const snapshot = await api.read(boardId)
        if (client !== socket) return
        const fresh = snapshot.board.revision >= latest.current.board.revision
        if (fresh) {
          latest.current = snapshot
          setState(snapshot)
        }
        // Connect from the snapshot's revision to catch writes during the read.
        // A snapshot that is not newer means the server is behind (a restored
        // backup or a recreated board): back off instead of reconnecting in a
        // tight loop that can never advance.
        if (backoff || !fresh) retryLater()
        else connect()
      } catch (error) {
        if (client !== socket) return
        // A 404 can mean a different active team, a revoked membership,
        // or a removed board. Only an explicit delete event proves deletion.
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          disconnect()
          ended.current = true
          setStatus(error.status === 401 ? 'signed-out' : 'unavailable')
        } else retryLater()
      }
    }

    function connect() {
      disconnect()
      if (stopped || ended.current) return
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      const url = new URL(`/api/boards/${boardId}/live`, window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('since', String(latest.current.board.revision))
      const client = new WebSocket(url)
      socket = client
      channel.current = client
      // A stalled upgrade can sit in CONNECTING without ever firing open or
      // close, so nothing else would retry. Arm a watchdog per handshake.
      handshake = setTimeout(() => {
        if (client !== socket || client.readyState !== WebSocket.CONNECTING) return
        retryLater()
      }, 10000)
      client.addEventListener('open', () => {
        if (client !== socket) return
        clearTimeout(handshake)
        lastActivity = Date.now()
        pulse = setInterval(() => {
          if (Date.now() - lastActivity > 50000) return retryLater()
          if (client.readyState === WebSocket.OPEN) client.send('ping')
        }, 20000)
      })
      client.addEventListener('message', ({ data }) => {
        if (socket !== client) return
        lastActivity = Date.now()
        if (data === 'pong') return
        const message: RoomMessage = JSON.parse(data)
        switch (message.type) {
          case 'change':
            receive(message)
            if (message.change.kind === 'board.delete') disconnect()
            break
          case 'access':
            if (message.role !== role || message.memberId !== memberId) void router.invalidate()
            break
          case 'presence':
            setPeople(
              message.people.map((person) => ({ ...person, color: avatarColor(person.id) })),
            )
            break
          case 'chat':
            if ('messages' in message) setChat(message.messages.map(chatEntry))
            else
              setChat((current) =>
                current.some((entry) => entry.id === message.message.id)
                  ? current
                  : [...current.slice(-59), chatEntry(message.message)],
              )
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
      })
      client.addEventListener('close', (event) => {
        if (socket !== client) return
        clearTimeout(handshake)
        // A board can be deleted while this tab is offline. A failed upgrade
        // doesn't expose its HTTP status to the browser.
        if (event.code === 1008 || attempts % 3 === 1) void refresh(client, true)
        else retryLater()
      })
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
      if (ended.current) return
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
  }, [boardId, receive, memberId, role, router])

  const submit = useCallback(
    async (command: Command, files?: PhotoFiles) => {
      if (!can(role, command.type)) throw new Error('You do not have permission for this action.')
      try {
        const event = await api.change(boardId, command, files)
        receive(event)
        return event
      } catch (error) {
        // Recheck the snapshot rather than assuming a missing card means
        // the entire board is gone.
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) reconnect.current()
        throw error
      }
    },
    [boardId, receive, role],
  )

  // Chat rides the same socket: no socket, no message, and the panel says so.
  const sendChat = useCallback((text: string, mentions: ChatMention[]) => {
    const socket = channel.current
    if (!text.trim() || socket?.readyState !== WebSocket.OPEN) return false
    socket.send(
      JSON.stringify({ type: 'chat', text, mentions: mentions.length ? mentions : undefined }),
    )
    return true
  }, [])

  const end =
    status === 'deleted' || status === 'signed-out' || status === 'unavailable' ? status : undefined
  return { ...state, submit, status, people, chat, sendChat, end, roster }
}

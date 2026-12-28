import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command } from '../domain/commands'
import {
  avatarColors,
  type BoardEvent,
  type ListColor,
  type Participant,
  type RoomMessage,
  type Snapshot,
} from '../domain/model'
import { applyEvent } from '../domain/sync'
import { ApiError, api, type PhotoFiles } from './api'

const names = [
  'Ada',
  'Grace',
  'Alan',
  'Linus',
  'Margaret',
  'Ken',
  'Barbara',
  'Dennis',
  'Radia',
  'Edsger',
]

// A stable hue per browser, derived from its id so a profile keeps its colour
// across reloads and after migrating away from a palette that has since gone.
export function avatarColor(seed: string) {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return avatarColors[hash % avatarColors.length] ?? 'plum'
}

export function isAvatarColor(color: ListColor) {
  return (avatarColors as readonly ListColor[]).includes(color)
}

function saveProfile(profile: Participant) {
  try {
    localStorage.setItem('openboard:profile', JSON.stringify(profile))
  } catch {
    // A private-mode browser still gets a name for this session.
  }
}

// There are no accounts, so a person is a browser: a random name and a palette
// colour kept in local storage, shared by that browser's tabs.
export function localProfile(): Participant {
  try {
    const stored = JSON.parse(
      localStorage.getItem('openboard:profile') ?? 'null',
    ) as Participant | null
    if (stored?.id && stored.name && stored.color) {
      // Profiles saved before the avatar palette existed hold a pale list tint
      // that white initials cannot sit on, so re-pick one and keep it.
      if (isAvatarColor(stored.color)) return stored
      const profile = { ...stored, color: avatarColor(stored.id) }
      saveProfile(profile)
      return profile
    }
  } catch {
    // Fall through to a fresh profile when storage is unavailable.
  }
  const profile: Participant = {
    id: crypto.randomUUID(),
    name: names[Math.floor(Math.random() * names.length)] ?? 'Guest',
    color: avatarColors[Math.floor(Math.random() * avatarColors.length)] ?? 'plum',
  }
  saveProfile(profile)
  return profile
}

export function useBoard(initial: Snapshot) {
  const [state, setState] = useState(initial)
  const latest = useRef(initial)
  const deleted = useRef(false)
  const [people, setPeople] = useState<Participant[]>([])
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
    let handshake: ReturnType<typeof setTimeout>
    let attempts = 0
    let lastActivity = Date.now()

    function disconnect() {
      clearTimeout(retry)
      clearTimeout(handshake)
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
      const profile = localProfile()
      url.searchParams.set('id', profile.id)
      url.searchParams.set('name', profile.name)
      url.searchParams.set('color', profile.color)
      const client = new WebSocket(url)
      socket = client
      // A stalled upgrade can sit in CONNECTING without ever firing open or
      // close, so nothing else would retry. Arm a watchdog per handshake.
      handshake = setTimeout(() => {
        if (client !== socket || client.readyState !== WebSocket.CONNECTING) return
        retryLater()
      }, 10000)
      client.onopen = () => {
        if (client !== socket) return
        clearTimeout(handshake)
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
            setPeople(message.people)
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
        clearTimeout(handshake)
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

  return { ...state, submit, status, people }
}

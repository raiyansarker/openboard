export interface LiveSocket {
  readonly readyState: number
  send(data: string): void
  close(): void
  addEventListener<K extends 'open' | 'close' | 'message'>(
    name: K,
    handler: (event: WebSocketEventMap[K]) => void,
  ): void
}

// One board, one socket.
//
// The Worker version multiplexed several boards over a single shared connection
// per browser, which saved sockets at an edge that bills for them. Agamemnon
// serves one board per socket and authorizes each upgrade against that board,
// so a shared connection would add a multiplexing layer whose only job is to
// undo that check. Opening the board's own socket keeps the authorization
// answer in one place.
export function workspaceSocket(url: URL): LiveSocket {
  return new WebSocket(url) as LiveSocket
}

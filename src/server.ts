import handler from '@tanstack/react-start/server-entry'

export { BoardRoom } from './server/board-room'

export default {
  fetch(request: Request) {
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>

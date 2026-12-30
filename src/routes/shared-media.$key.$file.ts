import { createFileRoute } from '@tanstack/react-router'
import { publicMedia } from '../server/photos'

export const Route = createFileRoute('/shared-media/$key/$file')({
  server: {
    handlers: { GET: ({ params, request }) => publicMedia(params.key, params.file, request) },
  },
})
